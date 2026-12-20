/**
 * Helios 64-bit Floating-Origin & N-Body Physics Kernel (AssemblyScript -> WebAssembly).
 *
 * Compiles to a zero-GC, fixed-linear-memory `.wasm` module using IEEE-754 f64
 * double precision for macro astronomical coordinates (10 m -> 93 Gly), outputting
 * 16-byte-aligned f32 camera-relative vectors ready for WebGPU/WebGL2 upload.
 *
 * Exact C-ABI mirrors `/engine-rust/src/lib.rs` byte-for-byte.
 */

const G_CONST: f64 = 6.67430e-11;
const SOFTENING_SQ_M: f64 = 1.0e12; // Prevents numerical singularity on close approach

// Linear memory offsets (passed dynamically from host or stored via initPointers)
let headerPtr: usize = 0;
let camPtr: usize = 0;
let bodiesF64Ptr: usize = 0;
let bodiesF32Ptr: usize = 0;
let maxBodies: i32 = 0;

// Strides (number of scalar elements)
const BODY_F64_STRIDE: i32 = 8; // [x, y, z, vx, vy, vz, mass, radius]
const BODY_F32_STRIDE: i32 = 8; // [relX, relY, relZ, radiusScaled, velX, velY, velZ, massLog]

export function configureAbi(
  headerByteOffset: usize,
  camByteOffset: usize,
  bodiesF64ByteOffset: usize,
  bodiesF32ByteOffset: usize,
  capacity: i32
): void {
  headerPtr = headerByteOffset;
  camPtr = camByteOffset;
  bodiesF64Ptr = bodiesF64ByteOffset;
  bodiesF32Ptr = bodiesF32ByteOffset;
  maxBodies = capacity;
}

@inline
function readF64(base: usize, index: i32): f64 {
  return load<f64>(base + ((index as usize) << 3));
}

@inline
function writeF64(base: usize, index: i32, val: f64): void {
  store<f64>(base + ((index as usize) << 3), val);
}

@inline
function writeF32(base: usize, index: i32, val: f32): void {
  store<f32>(base + ((index as usize) << 2), val);
}

/**
 * Symplectic Velocity-Verlet N-body gravity integration step in full Float64.
 * Runs completely inside Wasm linear memory with zero heap allocations.
 */
export function stepNBodyVerlet(bodyCount: i32, dtSec: f64): i32 {
  const n = bodyCount < maxBodies ? bodyCount : maxBodies;
  if (n <= 0 || !isFinite(dtSec) || dtSec <= 0.0) return 0;

  const halfDt: f64 = 0.5 * dtSec;

  // 1. Half-kick + drift for every body
  for (let i: i32 = 0; i < n; i++) {
    const o = i * BODY_F64_STRIDE;
    let x = readF64(bodiesF64Ptr, o + 0);
    let y = readF64(bodiesF64Ptr, o + 1);
    let z = readF64(bodiesF64Ptr, o + 2);
    let vx = readF64(bodiesF64Ptr, o + 3);
    let vy = readF64(bodiesF64Ptr, o + 4);
    let vz = readF64(bodiesF64Ptr, o + 5);

    let ax: f64 = 0.0;
    let ay: f64 = 0.0;
    let az: f64 = 0.0;

    for (let j: i32 = 0; j < n; j++) {
      if (i == j) continue;
      const oj = j * BODY_F64_STRIDE;
      const dx = readF64(bodiesF64Ptr, oj + 0) - x;
      const dy = readF64(bodiesF64Ptr, oj + 1) - y;
      const dz = readF64(bodiesF64Ptr, oj + 2) - z;
      const distSq = dx * dx + dy * dy + dz * dz + SOFTENING_SQ_M;
      const invDist = 1.0 / Math.sqrt(distSq);
      const invDist3 = invDist * invDist * invDist;
      const scale = G_CONST * readF64(bodiesF64Ptr, oj + 6) * invDist3;
      ax += dx * scale;
      ay += dy * scale;
      az += dz * scale;
    }

    vx += ax * halfDt;
    vy += ay * halfDt;
    vz += az * halfDt;
    x += vx * dtSec;
    y += vy * dtSec;
    z += vz * dtSec;

    writeF64(bodiesF64Ptr, o + 0, x);
    writeF64(bodiesF64Ptr, o + 1, y);
    writeF64(bodiesF64Ptr, o + 2, z);
    writeF64(bodiesF64Ptr, o + 3, vx);
    writeF64(bodiesF64Ptr, o + 4, vy);
    writeF64(bodiesF64Ptr, o + 5, vz);
  }

  // 2. Second half-kick at updated positions + broadphase collision count
  let collisions: i32 = 0;
  for (let i: i32 = 0; i < n; i++) {
    const o = i * BODY_F64_STRIDE;
    const x = readF64(bodiesF64Ptr, o + 0);
    const y = readF64(bodiesF64Ptr, o + 1);
    const z = readF64(bodiesF64Ptr, o + 2);
    const ri = readF64(bodiesF64Ptr, o + 7);
    let vx = readF64(bodiesF64Ptr, o + 3);
    let vy = readF64(bodiesF64Ptr, o + 4);
    let vz = readF64(bodiesF64Ptr, o + 5);

    let ax: f64 = 0.0;
    let ay: f64 = 0.0;
    let az: f64 = 0.0;

    for (let j: i32 = 0; j < n; j++) {
      if (i == j) continue;
      const oj = j * BODY_F64_STRIDE;
      const dx = readF64(bodiesF64Ptr, oj + 0) - x;
      const dy = readF64(bodiesF64Ptr, oj + 1) - y;
      const dz = readF64(bodiesF64Ptr, oj + 2) - z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const rSum = ri + readF64(bodiesF64Ptr, oj + 7);
      if (j > i && distSq <= rSum * rSum) {
        collisions++;
      }
      const softSq = distSq + SOFTENING_SQ_M;
      const invDist = 1.0 / Math.sqrt(softSq);
      const invDist3 = invDist * invDist * invDist;
      const scale = G_CONST * readF64(bodiesF64Ptr, oj + 6) * invDist3;
      ax += dx * scale;
      ay += dy * scale;
      az += dz * scale;
    }

    vx += ax * halfDt;
    vy += ay * halfDt;
    vz += az * halfDt;

    writeF64(bodiesF64Ptr, o + 3, vx);
    writeF64(bodiesF64Ptr, o + 4, vy);
    writeF64(bodiesF64Ptr, o + 5, vz);
  }

  return collisions;
}

/**
 * Exact SpaceEngine-style Float64 camera-relative subtraction -> packed Float32 GPU block.
 * Preserves 53-bit precision before narrowing to GPU float32 vectors.
 */
export function packCameraRelativeSlots(bodyCount: i32, metersPerUnit: f64): void {
  const n = bodyCount < maxBodies ? bodyCount : maxBodies;
  if (n <= 0 || !isFinite(metersPerUnit) || metersPerUnit <= 0.0) return;

  const invScale: f64 = 1.0 / metersPerUnit;
  const camX = readF64(camPtr, 0);
  const camY = readF64(camPtr, 1);
  const camZ = readF64(camPtr, 2);

  for (let i: i32 = 0; i < n; i++) {
    const o64 = i * BODY_F64_STRIDE;
    const o32 = i * BODY_F32_STRIDE;

    const relX = (readF64(bodiesF64Ptr, o64 + 0) - camX) * invScale;
    const relY = (readF64(bodiesF64Ptr, o64 + 1) - camY) * invScale;
    const relZ = (readF64(bodiesF64Ptr, o64 + 2) - camZ) * invScale;
    const mass = readF64(bodiesF64Ptr, o64 + 6);
    const radius = readF64(bodiesF64Ptr, o64 + 7);

    writeF32(bodiesF32Ptr, o32 + 0, relX as f32);
    writeF32(bodiesF32Ptr, o32 + 1, relY as f32);
    writeF32(bodiesF32Ptr, o32 + 2, relZ as f32);
    writeF32(bodiesF32Ptr, o32 + 3, (radius * invScale) as f32);
    writeF32(bodiesF32Ptr, o32 + 4, (readF64(bodiesF64Ptr, o64 + 3) * invScale) as f32);
    writeF32(bodiesF32Ptr, o32 + 5, (readF64(bodiesF64Ptr, o64 + 4) * invScale) as f32);
    writeF32(bodiesF32Ptr, o32 + 6, (readF64(bodiesF64Ptr, o64 + 5) * invScale) as f32);
    writeF32(bodiesF32Ptr, o32 + 7, (mass > 1.0 ? Math.log10(mass) : 0.0) as f32);
  }
}

/**
 * SpaceEngine logarithmic depth buffer coefficient: C = 1.0 / log2(farPlane + 1.0).
 */
export function computeLogDepthCoeff(farPlaneUnits: f64): f64 {
  const safeFar = farPlaneUnits > 1.0 ? farPlaneUnits : 1.0;
  return 1.0 / Math.log2(safeFar + 1.0);
}

/**
 * Deterministic procedural terrain / nebula elevation hash running natively in Wasm.
 */
export function proceduralHeightSample(x: f64, y: f64, z: f64, seed: u32): f64 {
  let n: u32 = ((x * 374761393.0) as i32 as u32)
    ^ ((y * 668265263.0) as i32 as u32)
    ^ ((z * 2147483647.0) as i32 as u32)
    ^ (seed * 1442695041);
  n = (n ^ (n >> 13)) * 1274126177;
  n = n ^ (n >> 16);
  return ((n & 0x00ffffff) as f64) / 16777215.0;
}

/**
 * Simple total specific energy check (diagnostic helper for verifying Verlet stability).
 */
export function computeTotalEnergy(bodyCount: i32): f64 {
  const n = bodyCount < maxBodies ? bodyCount : maxBodies;
  let kinetic: f64 = 0.0;
  let potential: f64 = 0.0;
  for (let i: i32 = 0; i < n; i++) {
    const oi = i * BODY_F64_STRIDE;
    const mi = readF64(bodiesF64Ptr, oi + 6);
    const vx = readF64(bodiesF64Ptr, oi + 3);
    const vy = readF64(bodiesF64Ptr, oi + 4);
    const vz = readF64(bodiesF64Ptr, oi + 5);
    kinetic += 0.5 * mi * (vx * vx + vy * vy + vz * vz);
    const xi = readF64(bodiesF64Ptr, oi + 0);
    const yi = readF64(bodiesF64Ptr, oi + 1);
    const zi = readF64(bodiesF64Ptr, oi + 2);
    for (let j: i32 = i + 1; j < n; j++) {
      const oj = j * BODY_F64_STRIDE;
      const dx = readF64(bodiesF64Ptr, oj + 0) - xi;
      const dy = readF64(bodiesF64Ptr, oj + 1) - yi;
      const dz = readF64(bodiesF64Ptr, oj + 2) - zi;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz + SOFTENING_SQ_M);
      potential -= (G_CONST * mi * readF64(bodiesF64Ptr, oj + 6)) / dist;
    }
  }
  return kinetic + potential;
}

export function recenterWorldOrigin(dx: f64, dy: f64, dz: f64, bodyCount: i32): void {
  const n = bodyCount < maxBodies ? bodyCount : maxBodies;
  if (n <= 0 || !isFinite(dx) || !isFinite(dy) || !isFinite(dz)) return;

  for (let i: i32 = 0; i < n; i++) {
    const o = i * BODY_F64_STRIDE;
    writeF64(bodiesF64Ptr, o + 0, readF64(bodiesF64Ptr, o + 0) - dx);
    writeF64(bodiesF64Ptr, o + 1, readF64(bodiesF64Ptr, o + 1) - dy);
    writeF64(bodiesF64Ptr, o + 2, readF64(bodiesF64Ptr, o + 2) - dz);
  }
  writeF64(camPtr, 0, readF64(camPtr, 0) - dx);
  writeF64(camPtr, 1, readF64(camPtr, 1) - dy);
  writeF64(camPtr, 2, readF64(camPtr, 2) - dz);
}

export function getHeaderPtr(): usize {
  return headerPtr;
}
