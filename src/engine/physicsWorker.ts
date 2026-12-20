/**
 * Layer 2 · Physics & World Web Worker.
 *
 * Loads the compiled zero-GC WebAssembly kernel (`/wasm/helios_physics.wasm`,
 * IEEE-754 Float64 N-body Verlet + 64-bit floating-origin camera subtraction +
 * collision detection) on a dedicated CPU core, writes directly into Layer 4
 * (`SharedArrayBuffer` or transferable ping-pong `ArrayBuffer`), and never
 * blocks the React UI thread or WebGPU/WebGL2 render loop.
 */

import {
  attachEngineViews,
  BODIES_F32_BYTES,
  BODIES_F64_BYTES,
  BODY_F32_STRIDE,
  BODY_F64_STRIDE,
  CAM_F64_BYTES,
  ENGINE_MAX_BODIES,
  EngineSharedViews,
  HDR_BACKEND_FLAGS,
  HDR_BODY_COUNT,
  HDR_COLLISION_COUNT,
  HDR_FRAME_ID,
  HDR_PHYSICS_HZ_X10,
  HDR_TICK,
  HEADER_BYTES,
  MemoryTransportMode,
  ReferenceFrameId,
  selectReferenceFrameWithHysteresis,
  writeWithSeqlock,
} from './sharedMemoryBridge';

const AU_M = 149_597_870_700;
const G_CONST = 6.67430e-11;

interface WasmExports {
  memory: WebAssembly.Memory;
  configureAbi: (
    headerPtr: number,
    camPtr: number,
    bodiesF64Ptr: number,
    bodiesF32Ptr: number,
    capacity: number
  ) => void;
  stepNBodyVerlet: (bodyCount: number, dtSec: number) => number;
  packCameraRelativeSlots: (bodyCount: number, metersPerUnit: number) => void;
  computeLogDepthCoeff: (farPlaneUnits: number) => number;
  computeTotalEnergy: (bodyCount: number) => number;
  recenterWorldOrigin?: (dx: number, dy: number, dz: number, bodyCount: number) => void;
}

interface InitMsg {
  type: 'init';
  buffer: ArrayBufferLike;
  mode: MemoryTransportMode;
  wasmUrl: string;
}

interface CameraMsg {
  type: 'camera';
  camX: number;
  camY: number;
  camZ: number;
  metersPerUnit: number;
  simRate: number;
}

interface RecenterMsg {
  type: 'recenter';
  dx: number;
  dy: number;
  dz: number;
}

interface RecycleMsg {
  type: 'recycle-buffer';
  buffer: ArrayBuffer;
}

interface PauseMsg {
  type: 'pause';
  paused: boolean;
}

interface DisposeMsg {
  type: 'dispose';
}

type WorkerInbound = InitMsg | CameraMsg | RecenterMsg | RecycleMsg | PauseMsg | DisposeMsg;

let views: EngineSharedViews | null = null;
let wasm: WasmExports | null = null;
let wasmLoaded = false;
let wasmError: string | null = null;
let wasmBaseOffset = 64 * 1024; // Reserve first 64 KB for AssemblyScript static/stack
let wasmMemBytes = 0;

// Cached TypedArray views into Wasm linear memory (zero per-tick allocations)
let cachedWasmBuffer: ArrayBuffer | null = null;
let wasmCamView: Float64Array | null = null;
let wasmF64View: Float64Array | null = null;
let wasmF32View: Float32Array | null = null;

function ensureWasmViews(): boolean {
  if (!wasm || !wasmLoaded) return false;
  const buf = wasm.memory.buffer;
  if (buf !== cachedWasmBuffer || !wasmCamView || !wasmF64View || !wasmF32View) {
    const camPtr = wasmBaseOffset + HEADER_BYTES;
    const f64Ptr = camPtr + CAM_F64_BYTES;
    const f32Ptr = f64Ptr + BODIES_F64_BYTES;
    wasmCamView = new Float64Array(buf, camPtr, 8);
    wasmF64View = new Float64Array(buf, f64Ptr, ENGINE_MAX_BODIES * BODY_F64_STRIDE);
    wasmF32View = new Float32Array(buf, f32Ptr, ENGINE_MAX_BODIES * BODY_F32_STRIDE);
    cachedWasmBuffer = buf;
  }
  return true;
}

let bodyCount = 0;
let tick = 0;
let paused = false;
let simRate = 1; // multiplier on 1 day / sec demo speed
let camX = 0;
let camY = 1.9 * AU_M;
let camZ = 4.6 * AU_M;
let metersPerUnit = AU_M / 18; // 1 AU = 18 scene units in lab view
let currentFrame: ReferenceFrameId = 1;
let lastEnergyJ = 0;
let initialEnergyJ = 0;
let timerId: ReturnType<typeof setInterval> | null = null;
let lastStepMs = performance.now();
let smoothHz = 60;
let recycleQueue: ArrayBuffer[] = [];

// Seed an authentic Solar System N-body ensemble (Sun + 8 planets + 16 belt planetesimals)
function seedSolarNBody(targetF64: Float64Array, targetCam: Float64Array): number {
  const bodies: Array<[number, number, number]> = [
    // [semiMajorAU, massKg, radiusM]
    [0.0, 1.98847e30, 6.9634e8],       // Sun
    [0.387098, 3.3011e23, 2.4397e6],   // Mercury
    [0.723332, 4.8675e24, 6.0518e6],   // Venus
    [1.0, 5.97217e24, 6.371e6],        // Earth
    [1.523679, 6.4171e23, 3.3895e6],   // Mars
    [5.2044, 1.8982e27, 6.9911e7],     // Jupiter
    [9.5826, 5.6834e26, 5.8232e7],     // Saturn
    [19.2184, 8.681e25, 2.5362e7],     // Uranus
    [30.11, 1.02413e26, 2.4622e7],     // Neptune
  ];

  const mSun = bodies[0][1];
  let idx = 0;
  for (let i = 0; i < bodies.length; i++) {
    const [aAu, mass, rad] = bodies[i];
    const r = aAu * AU_M;
    const angle = i === 0 ? 0 : i * 0.78 + 0.4;
    const incl = i === 0 ? 0 : ((i % 3) - 1) * 0.032;
    const vOrb = i === 0 ? 0 : Math.sqrt((G_CONST * mSun) / r);
    const o = idx * BODY_F64_STRIDE;
    targetF64[o + 0] = r * Math.cos(angle);
    targetF64[o + 1] = r * Math.sin(angle) * Math.sin(incl);
    targetF64[o + 2] = -r * Math.sin(angle) * Math.cos(incl);
    targetF64[o + 3] = -vOrb * Math.sin(angle);
    targetF64[o + 4] = 0;
    targetF64[o + 5] = -vOrb * Math.cos(angle);
    targetF64[o + 6] = mass;
    targetF64[o + 7] = rad;
    idx++;
  }

  // Add 15 lightweight resonant test bodies between 2.2 AU and 3.4 AU
  for (let k = 0; k < 15 && idx < ENGINE_MAX_BODIES; k++) {
    const aAu = 2.2 + (k / 15) * 1.2;
    const r = aAu * AU_M;
    const angle = k * 0.418879;
    const vOrb = Math.sqrt((G_CONST * mSun) / r);
    const o = idx * BODY_F64_STRIDE;
    targetF64[o + 0] = r * Math.cos(angle);
    targetF64[o + 1] = Math.sin(k * 1.3) * 0.09 * r;
    targetF64[o + 2] = -r * Math.sin(angle);
    targetF64[o + 3] = -vOrb * Math.sin(angle);
    targetF64[o + 4] = 0;
    targetF64[o + 5] = -vOrb * Math.cos(angle);
    targetF64[o + 6] = 1.0e20;
    targetF64[o + 7] = 1.2e5;
    idx++;
  }

  targetCam[0] = camX;
  targetCam[1] = camY;
  targetCam[2] = camZ;
  targetCam[3] = 0;
  targetCam[4] = 0;
  targetCam[5] = 0;
  targetCam[6] = 2461400.5;
  targetCam[7] = metersPerUnit;

  return idx;
}

function stepJsFallback(bodiesF64: Float64Array, n: number, dtSec: number): number {
  const halfDt = 0.5 * dtSec;
  const softSq = 1.0e12;
  for (let i = 0; i < n; i++) {
    const o = i * BODY_F64_STRIDE;
    let ax = 0, ay = 0, az = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const oj = j * BODY_F64_STRIDE;
      const dx = bodiesF64[oj] - bodiesF64[o];
      const dy = bodiesF64[oj + 1] - bodiesF64[o + 1];
      const dz = bodiesF64[oj + 2] - bodiesF64[o + 2];
      const d2 = dx * dx + dy * dy + dz * dz + softSq;
      const invD = 1 / Math.sqrt(d2);
      const s = G_CONST * bodiesF64[oj + 6] * invD * invD * invD;
      ax += dx * s; ay += dy * s; az += dz * s;
    }
    bodiesF64[o + 3] += ax * halfDt;
    bodiesF64[o + 4] += ay * halfDt;
    bodiesF64[o + 5] += az * halfDt;
    bodiesF64[o + 0] += bodiesF64[o + 3] * dtSec;
    bodiesF64[o + 1] += bodiesF64[o + 4] * dtSec;
    bodiesF64[o + 2] += bodiesF64[o + 5] * dtSec;
  }
  let collisions = 0;
  for (let i = 0; i < n; i++) {
    const o = i * BODY_F64_STRIDE;
    let ax = 0, ay = 0, az = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const oj = j * BODY_F64_STRIDE;
      const dx = bodiesF64[oj] - bodiesF64[o];
      const dy = bodiesF64[oj + 1] - bodiesF64[o + 1];
      const dz = bodiesF64[oj + 2] - bodiesF64[o + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      const rs = bodiesF64[o + 7] + bodiesF64[oj + 7];
      if (j > i && d2 <= rs * rs) collisions++;
      const invD = 1 / Math.sqrt(d2 + softSq);
      const s = G_CONST * bodiesF64[oj + 6] * invD * invD * invD;
      ax += dx * s; ay += dy * s; az += dz * s;
    }
    bodiesF64[o + 3] += ax * halfDt;
    bodiesF64[o + 4] += ay * halfDt;
    bodiesF64[o + 5] += az * halfDt;
  }
  return collisions;
}

function packJsFallback(
  bodiesF64: Float64Array,
  bodiesF32: Float32Array,
  n: number,
  invScale: number
): void {
  for (let i = 0; i < n; i++) {
    const o64 = i * BODY_F64_STRIDE;
    const o32 = i * BODY_F32_STRIDE;
    bodiesF32[o32 + 0] = (bodiesF64[o64 + 0] - camX) * invScale;
    bodiesF32[o32 + 1] = (bodiesF64[o64 + 1] - camY) * invScale;
    bodiesF32[o32 + 2] = (bodiesF64[o64 + 2] - camZ) * invScale;
    bodiesF32[o32 + 3] = bodiesF64[o64 + 7] * invScale;
    bodiesF32[o32 + 4] = bodiesF64[o64 + 3] * invScale;
    bodiesF32[o32 + 5] = bodiesF64[o64 + 4] * invScale;
    bodiesF32[o32 + 6] = bodiesF64[o64 + 5] * invScale;
    const m = bodiesF64[o64 + 6];
    bodiesF32[o32 + 7] = m > 1 ? Math.log10(m) : 0;
  }
}

async function initWasm(wasmUrl: string): Promise<void> {
  const imports: WebAssembly.Imports = {
    env: {
      abort: () => {
        /* trapped gracefully inside worker */
      },
    },
  };
  try {
    let instance: WebAssembly.Instance;
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        const res = await fetch(wasmUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${wasmUrl}`);
        const streamed = await WebAssembly.instantiateStreaming(res.clone(), imports).catch(
          async () => {
            const bytes = await res.arrayBuffer();
            return WebAssembly.instantiate(bytes, imports);
          }
        );
        instance = streamed.instance;
      } catch (streamErr) {
        const fallbackRes = await fetch(wasmUrl);
        if (!fallbackRes.ok) throw streamErr;
        const bytes = await fallbackRes.arrayBuffer();
        instance = (await WebAssembly.instantiate(bytes, imports)).instance;
      }
    } else {
      const resp = await fetch(wasmUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching ${wasmUrl}`);
      const bytes = await resp.arrayBuffer();
      instance = (await WebAssembly.instantiate(bytes, imports)).instance;
    }

    const exp = instance.exports as unknown as WasmExports;
    const requiredBytes =
      wasmBaseOffset + HEADER_BYTES + CAM_F64_BYTES + BODIES_F64_BYTES + BODIES_F32_BYTES;
    const currentBytes = exp.memory.buffer.byteLength;
    if (currentBytes < requiredBytes) {
      const growPages = Math.ceil((requiredBytes - currentBytes) / 65536);
      exp.memory.grow(growPages);
    }
    wasmMemBytes = exp.memory.buffer.byteLength;
    const headerPtr = wasmBaseOffset;
    const camPtr = headerPtr + HEADER_BYTES;
    const f64Ptr = camPtr + CAM_F64_BYTES;
    const f32Ptr = f64Ptr + BODIES_F64_BYTES;
    exp.configureAbi(headerPtr, camPtr, f64Ptr, f32Ptr, ENGINE_MAX_BODIES);
    wasm = exp;
    wasmLoaded = true;
    wasmError = null;
    cachedWasmBuffer = null;
    ensureWasmViews();
  } catch (err) {
    wasm = null;
    wasmLoaded = false;
    wasmError = err instanceof Error ? err.message : String(err);
    cachedWasmBuffer = null;
    wasmCamView = null;
    wasmF64View = null;
    wasmF32View = null;
  }
}

function runPhysicsTick(): void {
  if (!views || bodyCount === 0) return;

  const now = performance.now();
  const realDt = Math.min(0.05, Math.max(0.001, (now - lastStepMs) / 1000));
  lastStepMs = now;
  const instHz = 1 / realDt;
  smoothHz = smoothHz * 0.88 + instHz * 0.12;

  const camDist = Math.hypot(camX, camY, camZ);
  currentFrame = selectReferenceFrameWithHysteresis(camDist, currentFrame);

  // Adaptive symplectic sub-stepping: cap each Verlet kick-drift-kick step at <= 4 hours
  // so 20x simulation rate preserves Mercury perihelion and energy stability.
  const dtTotalSec = paused ? 0 : realDt * 86400 * Math.max(0.01, simRate) * 2.5;
  const subSteps = paused ? 0 : Math.max(4, Math.min(32, Math.ceil(dtTotalSec / 14400)));
  const subDt = subSteps > 0 ? dtTotalSec / subSteps : 0;
  let collisions = 0;

  if (wasm && wasmLoaded && ensureWasmViews() && wasmCamView && wasmF64View && wasmF32View) {
    wasmCamView[0] = camX;
    wasmCamView[1] = camY;
    wasmCamView[2] = camZ;
    wasmCamView[7] = metersPerUnit;

    if (!paused) {
      for (let s = 0; s < subSteps; s++) {
        const hits = wasm.stepNBodyVerlet(bodyCount, subDt);
        if (hits > collisions) collisions = hits;
      }
      lastEnergyJ = wasm.computeTotalEnergy(bodyCount);
    }
    wasm.packCameraRelativeSlots(bodyCount, metersPerUnit);

    const activeF64Len = bodyCount * BODY_F64_STRIDE;
    const activeF32Len = bodyCount * BODY_F32_STRIDE;

    writeWithSeqlock(views, (v) => {
      v.cameraF64[0] = camX;
      v.cameraF64[1] = camY;
      v.cameraF64[2] = camZ;
      v.cameraF64[6] += dtTotalSec / 86400;
      v.cameraF64[7] = metersPerUnit;
      v.bodiesF64.set(wasmF64View!.subarray(0, activeF64Len), 0);
      v.bodiesF32.set(wasmF32View!.subarray(0, activeF32Len), 0);
      v.header[HDR_BODY_COUNT] = bodyCount;
      v.header[HDR_TICK] = ++tick;
      v.header[HDR_FRAME_ID] = currentFrame;
      v.header[HDR_COLLISION_COUNT] = collisions;
      v.header[HDR_PHYSICS_HZ_X10] = Math.round(smoothHz * 10);
      let flags = 1; // bit0 = wasmLoaded
      if (v.mode === 'shared-array-buffer') flags |= 1 << 1;
      v.header[HDR_BACKEND_FLAGS] = flags;
    });
  } else {
    writeWithSeqlock(views, (v) => {
      if (!paused) {
        for (let s = 0; s < subSteps; s++) {
          const hits = stepJsFallback(v.bodiesF64, bodyCount, subDt);
          if (hits > collisions) collisions = hits;
        }
      }
      v.cameraF64[0] = camX;
      v.cameraF64[1] = camY;
      v.cameraF64[2] = camZ;
      v.cameraF64[6] += dtTotalSec / 86400;
      v.cameraF64[7] = metersPerUnit;
      packJsFallback(v.bodiesF64, v.bodiesF32, bodyCount, 1 / metersPerUnit);
      v.header[HDR_BODY_COUNT] = bodyCount;
      v.header[HDR_TICK] = ++tick;
      v.header[HDR_FRAME_ID] = currentFrame;
      v.header[HDR_COLLISION_COUNT] = collisions;
      v.header[HDR_PHYSICS_HZ_X10] = Math.round(smoothHz * 10);
      v.header[HDR_BACKEND_FLAGS] = v.mode === 'shared-array-buffer' ? 1 << 1 : 0;
    });
  }

  // Fallback zero-copy transferable ping-pong when SAB is unavailable in embedded iframes
  if (views.mode === 'transferable-ping-pong' && recycleQueue.length > 0) {
    const outBuf = recycleQueue.shift()!;
    new Uint8Array(outBuf).set(new Uint8Array(views.buffer));
    self.postMessage(
      { type: 'frame-buffer', buffer: outBuf, mode: views.mode },
      [outBuf] as unknown as WindowPostMessageOptions
    );
  }

  // Throttle lightweight UI telemetry snapshot (~6 Hz)
  if (tick % 10 === 0) {
    const driftRel =
      initialEnergyJ !== 0 ? Math.abs((lastEnergyJ - initialEnergyJ) / initialEnergyJ) : 0;
    self.postMessage({
      type: 'telemetry',
      wasmLoaded,
      wasmError,
      wasmMemBytes,
      transportMode: views.mode,
      hz: smoothHz,
      tick,
      bodyCount,
      collisionCount: collisions,
      frameId: currentFrame,
      energyDriftRel: driftRel,
      camDistAu: camDist / AU_M,
    });
  }
}

self.onmessage = async (ev: MessageEvent<WorkerInbound>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    views = attachEngineViews(msg.buffer, msg.mode);
    bodyCount = seedSolarNBody(views.bodiesF64, views.cameraF64);
    await initWasm(msg.wasmUrl);
    if (wasm && wasmLoaded && ensureWasmViews() && wasmF64View) {
      wasmF64View.set(views.bodiesF64.subarray(0, bodyCount * BODY_F64_STRIDE), 0);
      initialEnergyJ = wasm.computeTotalEnergy(bodyCount);
      lastEnergyJ = initialEnergyJ;
    }
    if (views.mode === 'transferable-ping-pong') {
      recycleQueue.push(new ArrayBuffer(views.buffer.byteLength));
    }
    lastStepMs = performance.now();
    if (timerId !== null) clearInterval(timerId);
    timerId = setInterval(runPhysicsTick, 16);
    self.postMessage({
      type: 'ready',
      wasmLoaded,
      wasmError,
      wasmMemBytes,
      transportMode: views.mode,
      bodyCount,
    });
  } else if (msg.type === 'camera') {
    if (Number.isFinite(msg.camX)) camX = msg.camX;
    if (Number.isFinite(msg.camY)) camY = msg.camY;
    if (Number.isFinite(msg.camZ)) camZ = msg.camZ;
    if (Number.isFinite(msg.metersPerUnit)) metersPerUnit = Math.max(1e3, msg.metersPerUnit);
    if (Number.isFinite(msg.simRate)) simRate = msg.simRate;
  } else if (msg.type === 'recenter') {
    if (Number.isFinite(msg.dx) && Number.isFinite(msg.dy) && Number.isFinite(msg.dz)) {
      if (wasm && wasmLoaded && wasm.recenterWorldOrigin) {
        wasm.recenterWorldOrigin(msg.dx, msg.dy, msg.dz, bodyCount);
      } else if (views) {
        for (let i = 0; i < bodyCount; i++) {
          const o = i * BODY_F64_STRIDE;
          views.bodiesF64[o + 0] -= msg.dx;
          views.bodiesF64[o + 1] -= msg.dy;
          views.bodiesF64[o + 2] -= msg.dz;
        }
      }
      camX -= msg.dx;
      camY -= msg.dy;
      camZ -= msg.dz;
    }
  } else if (msg.type === 'pause') {
    paused = msg.paused;
  } else if (msg.type === 'recycle-buffer') {
    recycleQueue.push(msg.buffer);
  } else if (msg.type === 'dispose') {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    recycleQueue = [];
    cachedWasmBuffer = null;
    wasmCamView = null;
    wasmF64View = null;
    wasmF32View = null;
    wasm = null;
    self.close();
  }
};
