/**
 * Layer 3 · Render & Compute Web Worker (OffscreenCanvas).
 *
 * Primary path: WebGPU (`navigator.gpu`) with:
 *   1. Native WGSL `@compute @workgroup_size(64)` shader updating 4,096 orbital
 *      star/dust particles with gravitational-lensing radial deflection in GPU memory.
 *   2. WGSL render pipeline drawing live camera-relative bodies straight from Layer 4
 *      (`SharedArrayBuffer` or zero-copy transferable ping-pong buffer) with
 *      SpaceEngine-style logarithmic depth.
 *
 * Automatic fallback: WebGL2 (GLSL ES 3.00) inside the exact same OffscreenCanvas
 * worker whenever WebGPU is unavailable or disabled.
 */

import {
  attachEngineViews,
  BODY_F32_STRIDE,
  ENGINE_MAX_BODIES,
  EngineSharedViews,
  HDR_BODY_COUNT,
  MemoryTransportMode,
  readWithSeqlock,
} from './sharedMemoryBridge';

interface InitMsg {
  type: 'init';
  canvas: OffscreenCanvas;
  buffer: ArrayBufferLike;
  mode: MemoryTransportMode;
  width: number;
  height: number;
  dpr: number;
}

interface ResizeMsg {
  type: 'resize';
  width: number;
  height: number;
  dpr: number;
}

interface ViewMsg {
  type: 'view';
  yaw: number;
  pitch: number;
  distUnits: number;
}

interface FrameBufferMsg {
  type: 'frame-buffer';
  buffer: ArrayBuffer;
}

interface DisposeMsg {
  type: 'dispose';
}

type RenderInbound = InitMsg | ResizeMsg | ViewMsg | FrameBufferMsg | DisposeMsg;

export type RenderBackendKind = 'webgpu-wgsl' | 'webgl2-glsl' | 'unavailable';

const PARTICLE_COUNT = 4096;

// Minimal WGSL types (keeps TS strict without requiring @webgpu/types)
type GpuDeviceAny = Record<string, any>;
type GpuContextAny = Record<string, any>;

let views: EngineSharedViews | null = null;
let canvas: OffscreenCanvas | null = null;
let width = 800;
let height = 450;
let dpr = 1;
let yaw = 0.55;
let pitch = 0.42;
let distUnits = 115;

let backend: RenderBackendKind = 'unavailable';
let computeActive = false;
let rafId = 0;
let disposed = false;
let startMs = performance.now();
let lastFrameMs = startMs;
let smoothFps = 60;
let frameCounter = 0;

// Reusable scratch arrays (zero per-frame heap allocations)
const bodyPositionsScratch = new Float32Array(ENGINE_MAX_BODIES * 4);
const bodyColorsScratch = new Float32Array(ENGINE_MAX_BODIES * 4);
const projMatScratch = new Float32Array(16);
const viewMatScratch = new Float32Array(16);
const mvpScratch = new Float32Array(16);

function mat4Perspective(out: Float32Array, fovyRad: number, aspect: number, near: number, far: number): void {
  const f = 1.0 / Math.tan(fovyRad * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(0.1, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
}

function mat4LookAt(
  out: Float32Array,
  ex: number, ey: number, ez: number,
  cx: number, cy: number, cz: number,
  ux: number, uy: number, uz: number
): void {
  let zx = ex - cx, zy = ey - cy, zz = ez - cz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = uy * zz - uz * zy, xy = uz * zx - ux * zz, xz = ux * zy - uy * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * ex + xy * ey + xz * ez);
  out[13] = -(yx * ex + yy * ey + yz * ez);
  out[14] = -(zx * ex + zy * ey + zz * ez);
  out[15] = 1;
}

function mat4Multiply(out: Float32Array, a: Float32Array, b: Float32Array): void {
  for (let col = 0; col < 4; col++) {
    const c4 = col * 4;
    const b0 = b[c4], b1 = b[c4 + 1], b2 = b[c4 + 2], b3 = b[c4 + 3];
    out[c4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
}

function pickBodyColor(idx: number, out: Float32Array, off: number): void {
  const palette: ReadonlyArray<[number, number, number]> = [
    [1.0, 0.80, 0.36], // Sun
    [0.72, 0.68, 0.64], // Mercury
    [0.92, 0.78, 0.56], // Venus
    [0.32, 0.68, 1.0], // Earth
    [0.88, 0.44, 0.28], // Mars
    [0.86, 0.68, 0.46], // Jupiter
    [0.90, 0.82, 0.58], // Saturn
    [0.52, 0.84, 0.94], // Uranus
    [0.34, 0.52, 0.98], // Neptune
  ];
  const c = idx < palette.length ? palette[idx] : [0.58, 0.76, 0.96];
  out[off + 0] = c[0];
  out[off + 1] = c[1];
  out[off + 2] = c[2];
  out[off + 3] = idx === 0 ? 1.0 : 0.92;
}

function updateMatrices(): void {
  const aspect = Math.max(0.2, width / Math.max(1, height));
  const ex = Math.cos(pitch) * Math.sin(yaw) * distUnits;
  const ey = Math.sin(pitch) * distUnits;
  const ez = Math.cos(pitch) * Math.cos(yaw) * distUnits;
  mat4Perspective(projMatScratch, (46 * Math.PI) / 180, aspect, 0.1, 40000);
  mat4LookAt(viewMatScratch, ex, ey, ez, 0, 0, 0, 0, 1, 0);
  mat4Multiply(mvpScratch, projMatScratch, viewMatScratch);
}

function extractBodySlots(): number {
  if (!views) return 0;
  let count = 0;
  readWithSeqlock(views, (v) => {
    const n = Math.min(ENGINE_MAX_BODIES, Math.max(0, v.header[HDR_BODY_COUNT]));
    count = n;
    // Shift camera-relative slots relative to Sun (slot 0) for crisp lab framing while
    // keeping true Float64->Float32 subtracted coordinates from Layer 2.
    const sunX = n > 0 ? v.bodiesF32[0] : 0;
    const sunY = n > 0 ? v.bodiesF32[1] : 0;
    const sunZ = n > 0 ? v.bodiesF32[2] : 0;
    for (let i = 0; i < n; i++) {
      const o = i * BODY_F32_STRIDE;
      const b4 = i * 4;
      bodyPositionsScratch[b4 + 0] = v.bodiesF32[o + 0] - sunX;
      bodyPositionsScratch[b4 + 1] = v.bodiesF32[o + 1] - sunY;
      bodyPositionsScratch[b4 + 2] = v.bodiesF32[o + 2] - sunZ;
      const logMass = v.bodiesF32[o + 7];
      // Visual radius scaled legibly while preserving relative mass hierarchy
      bodyPositionsScratch[b4 + 3] = i === 0 ? 32.0 : Math.max(4.5, Math.min(20.0, (logMass - 18.5) * 1.9));
      pickBodyColor(i, bodyColorsScratch, b4);
    }
  });
  return count;
}

// ============================================================================
// WEBGPU (WGSL Compute + Render) BACKEND
// ============================================================================
const WGSL_COMPUTE_PARTICLES = /* wgsl */ `
struct SimParams {
  dt: f32,
  time: f32,
  lensingStrength: f32,
  pad: f32,
};

struct Particle {
  posRad: vec4<f32>,   // xyz = orbital position, w = point scale
  velPhase: vec4<f32>, // x = angular speed, y = inclination, z = color seed, w = radius
};

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= arrayLength(&particles)) { return; }
  var p = particles[idx];
  let r = max(4.0, p.velPhase.w);
  let omega = p.velPhase.x;
  let incl = p.velPhase.y;
  let theta = atan2(p.posRad.z, p.posRad.x) + omega * params.dt;

  // Subtle gravitational-lensing shimmer & spiral breathing near the core
  let lensBoost = 1.0 + params.lensingStrength / (r + 12.0);
  let yWave = sin(theta * 2.0 + p.velPhase.z * 6.28318 + params.time * 0.6) * incl * r;

  p.posRad.x = cos(theta) * r * lensBoost;
  p.posRad.z = sin(theta) * r * lensBoost;
  p.posRad.y = yWave;
  particles[idx] = p;
}
`;

const WGSL_RENDER_PARTICLES = /* wgsl */ `
struct Uniforms {
  mvp: mat4x4<f32>,
  viewport: vec4<f32>, // xy = width/height, z = logDepthC, w = farPlane
};
struct Particle {
  posRad: vec4<f32>,
  velPhase: vec4<f32>,
};
struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) color: vec3<f32>,
  @location(1) uv: vec2<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

const QUAD = array<vec2<f32>, 6>(
  vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(-1.0, 1.0),
  vec2<f32>(-1.0, 1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0)
);

@vertex
fn vsMain(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let p = particles[ii];
  let corner = QUAD[vi];
  var clip = u.mvp * vec4<f32>(p.posRad.xyz, 1.0);
  let pxSize = p.posRad.w * 2.4;
  clip.x += (corner.x * pxSize / max(1.0, u.viewport.x)) * clip.w;
  clip.y += (corner.y * pxSize / max(1.0, u.viewport.y)) * clip.w;
  // SpaceEngine logarithmic depth encoding
  let logZ = log2(max(1.0, clip.w + 1.0)) * u.viewport.z;
  clip.z = clamp(logZ, 0.0, 0.9999) * clip.w;

  var out: VsOut;
  out.pos = clip;
  let t = p.velPhase.z;
  out.color = mix(vec3<f32>(0.32, 0.68, 1.0), vec3<f32>(1.0, 0.80, 0.44), t * t);
  out.uv = corner;
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let d2 = dot(in.uv, in.uv);
  if (d2 > 1.0) { discard; }
  let falloff = pow(1.0 - d2, 2.2);
  return vec4<f32>(in.color * (0.45 + 0.55 * falloff), falloff * 0.72);
}
`;

const WGSL_RENDER_BODIES = /* wgsl */ `
struct Uniforms {
  mvp: mat4x4<f32>,
  viewport: vec4<f32>,
};
struct Body {
  posSize: vec4<f32>,
  color: vec4<f32>,
};
struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) color: vec4<f32>,
  @location(1) uv: vec2<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> bodies: array<Body>;

const QUAD = array<vec2<f32>, 6>(
  vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(-1.0, 1.0),
  vec2<f32>(-1.0, 1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0)
);

@vertex
fn vsMain(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  let b = bodies[ii];
  let corner = QUAD[vi];
  var clip = u.mvp * vec4<f32>(b.posSize.xyz, 1.0);
  let pxSize = b.posSize.w;
  clip.x += (corner.x * pxSize / max(1.0, u.viewport.x)) * clip.w;
  clip.y += (corner.y * pxSize / max(1.0, u.viewport.y)) * clip.w;
  let logZ = log2(max(1.0, clip.w + 1.0)) * u.viewport.z;
  clip.z = clamp(logZ, 0.0, 0.9999) * clip.w;

  var out: VsOut;
  out.pos = clip;
  out.color = b.color;
  out.uv = corner;
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let d = length(in.uv);
  if (d > 1.0) { discard; }
  let core = smoothstep(0.55, 0.0, d);
  let halo = pow(max(0.0, 1.0 - d), 2.6);
  let rgb = mix(in.color.rgb, vec3<f32>(1.0, 0.98, 0.94), core * 0.55);
  return vec4<f32>(rgb, clamp(halo * 0.9 + core * 0.6, 0.0, 1.0) * in.color.a);
}
`;

function seedParticles(): Float32Array {
  const data = new Float32Array(PARTICLE_COUNT * 8);
  let seed = 0x4f9a2b13;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const u = rng();
    const r = 8 + Math.pow(u, 0.72) * 180;
    const angle = rng() * Math.PI * 2;
    const incl = (rng() - 0.5) * 0.14;
    const omega = 1.6 / Math.pow(r, 0.85);
    const o = i * 8;
    data[o + 0] = Math.cos(angle) * r;
    data[o + 1] = Math.sin(angle * 2) * incl * r;
    data[o + 2] = Math.sin(angle) * r;
    data[o + 3] = 0.7 + rng() * 1.4;
    data[o + 4] = omega;
    data[o + 5] = incl;
    data[o + 6] = rng();
    data[o + 7] = r;
  }
  return data;
}

async function tryInitWebGpu(offscreen: OffscreenCanvas): Promise<(() => void) | null> {
  const nav = self.navigator as unknown as { gpu?: { requestAdapter: () => Promise<any> } };
  if (!nav?.gpu) return null;
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return null;
    const device: GpuDeviceAny = await adapter.requestDevice();
    const ctx: GpuContextAny | null = offscreen.getContext('webgpu') as unknown as GpuContextAny;
    if (!ctx) return null;

    const format = (nav.gpu as any).getPreferredCanvasFormat
      ? (nav.gpu as any).getPreferredCanvasFormat()
      : 'bgra8unorm';
    ctx.configure({ device, format, alphaMode: 'opaque' });

    const GPUBufferUsage = (globalThis as any).GPUBufferUsage;
    const particleInit = seedParticles();
    const particleBuffer = device.createBuffer({
      size: particleInit.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(particleBuffer, 0, particleInit);

    const simUniformBuf = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const renderUniformBuf = device.createBuffer({
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bodyStorageBuf = device.createBuffer({
      size: ENGINE_MAX_BODIES * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const computePipeline = device.createComputePipeline({
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ code: WGSL_COMPUTE_PARTICLES }),
        entryPoint: 'main',
      },
    });
    const computeBindGroup = device.createBindGroup({
      layout: computePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: simUniformBuf } },
        { binding: 1, resource: { buffer: particleBuffer } },
      ],
    });

    const blendAdditive = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };

    const particlePipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: device.createShaderModule({ code: WGSL_RENDER_PARTICLES }), entryPoint: 'vsMain' },
      fragment: {
        module: device.createShaderModule({ code: WGSL_RENDER_PARTICLES }),
        entryPoint: 'fsMain',
        targets: [{ format, blend: blendAdditive }],
      },
      primitive: { topology: 'triangle-list' },
    });
    const particleBindGroup = device.createBindGroup({
      layout: particlePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: renderUniformBuf } },
        { binding: 1, resource: { buffer: particleBuffer } },
      ],
    });

    const bodyPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: device.createShaderModule({ code: WGSL_RENDER_BODIES }), entryPoint: 'vsMain' },
      fragment: {
        module: device.createShaderModule({ code: WGSL_RENDER_BODIES }),
        entryPoint: 'fsMain',
        targets: [{ format, blend: blendAdditive }],
      },
      primitive: { topology: 'triangle-list' },
    });
    const bodyBindGroup = device.createBindGroup({
      layout: bodyPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: renderUniformBuf } },
        { binding: 1, resource: { buffer: bodyStorageBuf } },
      ],
    });

    const simUniforms = new Float32Array(4);
    const renderUniforms = new Float32Array(20);
    const bodyPacked = new Float32Array(ENGINE_MAX_BODIES * 8);

    backend = 'webgpu-wgsl';
    computeActive = true;

    return () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
      lastFrameMs = now;
      smoothFps = smoothFps * 0.9 + (1 / dt) * 0.1;

      updateMatrices();
      const count = extractBodySlots();
      for (let i = 0; i < count; i++) {
        const b4 = i * 4;
        const b8 = i * 8;
        bodyPacked[b8 + 0] = bodyPositionsScratch[b4 + 0];
        bodyPacked[b8 + 1] = bodyPositionsScratch[b4 + 1];
        bodyPacked[b8 + 2] = bodyPositionsScratch[b4 + 2];
        bodyPacked[b8 + 3] = bodyPositionsScratch[b4 + 3] * dpr;
        bodyPacked[b8 + 4] = bodyColorsScratch[b4 + 0];
        bodyPacked[b8 + 5] = bodyColorsScratch[b4 + 1];
        bodyPacked[b8 + 6] = bodyColorsScratch[b4 + 2];
        bodyPacked[b8 + 7] = bodyColorsScratch[b4 + 3];
      }

      simUniforms[0] = dt;
      simUniforms[1] = (now - startMs) * 0.001;
      simUniforms[2] = 0.8;
      simUniforms[3] = 0;

      renderUniforms.set(mvpScratch, 0);
      renderUniforms[16] = Math.max(1, width * dpr);
      renderUniforms[17] = Math.max(1, height * dpr);
      renderUniforms[18] = 1.0 / Math.log2(40001.0);
      renderUniforms[19] = 40000;

      device.queue.writeBuffer(simUniformBuf, 0, simUniforms);
      device.queue.writeBuffer(renderUniformBuf, 0, renderUniforms);
      if (count > 0) {
        device.queue.writeBuffer(bodyStorageBuf, 0, bodyPacked.subarray(0, count * 8));
      }

      const encoder = device.createCommandEncoder();
      const cPass = encoder.beginComputePass();
      cPass.setPipeline(computePipeline);
      cPass.setBindGroup(0, computeBindGroup);
      cPass.dispatchWorkgroups(Math.ceil(PARTICLE_COUNT / 64));
      cPass.end();

      const view = ctx.getCurrentTexture().createView();
      const rPass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view,
            clearValue: { r: 0.02, g: 0.03, b: 0.055, a: 1.0 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      rPass.setPipeline(particlePipeline);
      rPass.setBindGroup(0, particleBindGroup);
      rPass.draw(6, PARTICLE_COUNT, 0, 0);
      if (count > 0) {
        rPass.setPipeline(bodyPipeline);
        rPass.setBindGroup(0, bodyBindGroup);
        rPass.draw(6, count, 0, 0);
      }
      rPass.end();
      device.queue.submit([encoder.finish()]);
    };
  } catch {
    return null;
  }
}

// ============================================================================
// WEBGL2 (GLSL ES 3.00) FALLBACK BACKEND (SAME OFFSCREENCANVAS WORKER)
// ============================================================================
function tryInitWebGl2(offscreen: OffscreenCanvas): (() => void) | null {
  const gl = offscreen.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  }) as WebGL2RenderingContext | null;
  if (!gl) return null;

  const compile = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  const vs = compile(
    gl.VERTEX_SHADER,
    `#version 300 es
    precision highp float;
    layout(location=0) in vec4 aPosSize;
    layout(location=1) in vec4 aColor;
    uniform mat4 uMvp;
    uniform float uLogC;
    out vec4 vColor;
    void main() {
      vec4 clip = uMvp * vec4(aPosSize.xyz, 1.0);
      float logZ = log2(max(1.0, clip.w + 1.0)) * uLogC;
      clip.z = clamp(logZ * 2.0 - 1.0, -0.9999, 0.9999) * clip.w;
      gl_Position = clip;
      gl_PointSize = aPosSize.w;
      vColor = aColor;
    }`
  );
  const fs = compile(
    gl.FRAGMENT_SHADER,
    `#version 300 es
    precision mediump float;
    in vec4 vColor;
    out vec4 outColor;
    void main() {
      vec2 uv = gl_PointCoord * 2.0 - 1.0;
      float d = length(uv);
      if (d > 1.0) discard;
      float core = smoothstep(0.55, 0.0, d);
      float halo = pow(max(0.0, 1.0 - d), 2.5);
      vec3 rgb = mix(vColor.rgb, vec3(1.0, 0.98, 0.94), core * 0.5);
      outColor = vec4(rgb, clamp(halo * 0.88 + core * 0.65, 0.0, 1.0) * vColor.a);
    }`
  );
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);

  const uMvp = gl.getUniformLocation(prog, 'uMvp');
  const uLogC = gl.getUniformLocation(prog, 'uLogC');

  const pData = seedParticles();
  const glParticlePos = new Float32Array(PARTICLE_COUNT * 4);
  const glParticleCol = new Float32Array(PARTICLE_COUNT * 4);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 8;
    const t = pData[o + 6];
    glParticleCol[i * 4 + 0] = 0.32 + (1.0 - 0.32) * t * t;
    glParticleCol[i * 4 + 1] = 0.68 + (0.80 - 0.68) * t * t;
    glParticleCol[i * 4 + 2] = 1.0 + (0.44 - 1.0) * t * t;
    glParticleCol[i * 4 + 3] = 0.65;
  }

  const maxVerts = PARTICLE_COUNT + ENGINE_MAX_BODIES;
  const posAll = new Float32Array(maxVerts * 4);
  const colAll = new Float32Array(maxVerts * 4);
  const posBuf = gl.createBuffer();
  const colBuf = gl.createBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, posAll.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
  gl.bufferData(gl.ARRAY_BUFFER, colAll.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  backend = 'webgl2-glsl';
  computeActive = false;

  return () => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    smoothFps = smoothFps * 0.9 + (1 / dt) * 0.1;

    const wPx = Math.max(1, Math.round(width * dpr));
    const hPx = Math.max(1, Math.round(height * dpr));
    gl.viewport(0, 0, wPx, hPx);
    gl.clearColor(0.02, 0.03, 0.055, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const tSec = (now - startMs) * 0.001;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const o = i * 8;
      const r = pData[o + 7];
      const theta = Math.atan2(pData[o + 2], pData[o + 0]) + pData[o + 4] * dt;
      const nx = Math.cos(theta) * r;
      const nz = Math.sin(theta) * r;
      pData[o + 0] = nx;
      pData[o + 2] = nz;
      const ny = Math.sin(theta * 2.0 + pData[o + 6] * 6.28318 + tSec * 0.6) * pData[o + 5] * r;
      const p4 = i * 4;
      glParticlePos[p4 + 0] = nx;
      glParticlePos[p4 + 1] = ny;
      glParticlePos[p4 + 2] = nz;
      glParticlePos[p4 + 3] = pData[o + 3] * dpr * 1.9;
    }

    updateMatrices();
    const bodyCount = extractBodySlots();
    posAll.set(glParticlePos, 0);
    colAll.set(glParticleCol, 0);
    if (bodyCount > 0) {
      for (let i = 0; i < bodyCount; i++) {
        const dst = (PARTICLE_COUNT + i) * 4;
        const src = i * 4;
        posAll[dst + 0] = bodyPositionsScratch[src + 0];
        posAll[dst + 1] = bodyPositionsScratch[src + 1];
        posAll[dst + 2] = bodyPositionsScratch[src + 2];
        posAll[dst + 3] = bodyPositionsScratch[src + 3] * dpr;
        colAll[dst + 0] = bodyColorsScratch[src + 0];
        colAll[dst + 1] = bodyColorsScratch[src + 1];
        colAll[dst + 2] = bodyColorsScratch[src + 2];
        colAll[dst + 3] = bodyColorsScratch[src + 3];
      }
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posAll.subarray(0, (PARTICLE_COUNT + bodyCount) * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, colAll.subarray(0, (PARTICLE_COUNT + bodyCount) * 4));

    gl.useProgram(prog);
    gl.uniformMatrix4fv(uMvp, false, mvpScratch);
    gl.uniform1f(uLogC, 1.0 / Math.log2(40001.0));
    gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT + bodyCount);
  };
}

let drawFrame: (() => void) | null = null;

function loop(): void {
  if (disposed) return;
  drawFrame?.();
  frameCounter++;
  if (frameCounter % 20 === 0) {
    self.postMessage({
      type: 'render-telemetry',
      backend,
      computeActive,
      fps: smoothFps,
      particleCount: PARTICLE_COUNT,
    });
  }
  rafId = requestAnimationFrame(loop);
}

self.onmessage = async (ev: MessageEvent<RenderInbound>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    canvas = msg.canvas;
    width = msg.width;
    height = msg.height;
    dpr = msg.dpr;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    views = attachEngineViews(msg.buffer, msg.mode);

    drawFrame = (await tryInitWebGpu(canvas)) ?? tryInitWebGl2(canvas);
    self.postMessage({
      type: 'ready',
      backend,
      computeActive,
      particleCount: PARTICLE_COUNT,
    });
    if (drawFrame) {
      lastFrameMs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  } else if (msg.type === 'resize') {
    width = msg.width;
    height = msg.height;
    dpr = msg.dpr;
    if (canvas) {
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    }
  } else if (msg.type === 'view') {
    yaw = msg.yaw;
    pitch = Math.max(-1.45, Math.min(1.45, msg.pitch));
    distUnits = Math.max(16, Math.min(480, msg.distUnits));
  } else if (msg.type === 'frame-buffer') {
    if (views && views.mode === 'transferable-ping-pong') {
      const prev = views.buffer as ArrayBuffer;
      views = attachEngineViews(msg.buffer, 'transferable-ping-pong');
      self.postMessage(
        { type: 'recycle-buffer', buffer: prev },
        [prev] as unknown as WindowPostMessageOptions
      );
    }
  } else if (msg.type === 'dispose') {
    disposed = true;
    cancelAnimationFrame(rafId);
    self.close();
  }
};
