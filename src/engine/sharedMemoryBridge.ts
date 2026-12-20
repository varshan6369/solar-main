/**
 * Layer 4 · Zero-Copy Shared Memory Bridge.
 *
 * Defines a strict 16-byte-aligned binary ABI shared across:
 *   - Layer 1: Main UI Thread (React + TypeScript)
 *   - Layer 2: Physics & World Worker (compiled WebAssembly, IEEE-754 f64)
 *   - Layer 3: Render & Compute Worker (OffscreenCanvas WebGPU/WGSL or WebGL2/GLSL)
 *
 * Primary fast path (cross-origin isolated tabs):
 *   SharedArrayBuffer + lock-free Atomics Seqlock (zero copy, tear-free).
 *
 * Automatic fallback (embedded iframes without COOP/COEP isolation):
 *   Double-buffered transferable ArrayBuffer ping-pong (zero-copy ownership move).
 */

export const ENGINE_ABI_VERSION = 1;
export const ENGINE_MAX_BODIES = 128;

// Header block: 16 Int32 values = 64 bytes (cache-line aligned)
export const HEADER_INT32_COUNT = 16;
export const HEADER_BYTES = HEADER_INT32_COUNT * 4;

export const HDR_SEQ = 0; // Odd = writer active, Even = consistent snapshot
export const HDR_ABI_VERSION = 1;
export const HDR_BODY_COUNT = 2;
export const HDR_TICK = 3;
export const HDR_FRAME_ID = 4; // 0=local-body, 1=heliocentric, 2=galactocentric, 3=extragalactic
export const HDR_COLLISION_COUNT = 5;
export const HDR_BACKEND_FLAGS = 6; // bit0=wasmLoaded, bit1=sabActive, bit2=webgpu, bit3=compute
export const HDR_PHYSICS_HZ_X10 = 7;

// Camera block: 8 Float64 values = 64 bytes
export const CAM_F64_OFFSET_BYTES = HEADER_BYTES;
export const CAM_F64_COUNT = 8; // [camX, camY, camZ, camVx, camVy, camVz, simJd, metersPerUnit]
export const CAM_F64_BYTES = CAM_F64_COUNT * 8;

// Macro body block: Float64 [x, y, z, vx, vy, vz, mass, radius]
export const BODY_F64_STRIDE = 8;
export const BODIES_F64_OFFSET_BYTES = CAM_F64_OFFSET_BYTES + CAM_F64_BYTES;
export const BODIES_F64_BYTES = ENGINE_MAX_BODIES * BODY_F64_STRIDE * 8;

// GPU camera-relative block: Float32 [relX, relY, relZ, radiusScaled, velX, velY, velZ, massLog]
// 32 bytes per body = two 16-byte-aligned WGSL vec4<f32> entries.
export const BODY_F32_STRIDE = 8;
export const BODIES_F32_OFFSET_BYTES = BODIES_F64_OFFSET_BYTES + BODIES_F64_BYTES;
export const BODIES_F32_BYTES = ENGINE_MAX_BODIES * BODY_F32_STRIDE * 4;

export const ENGINE_BUFFER_TOTAL_BYTES = BODIES_F32_OFFSET_BYTES + BODIES_F32_BYTES;

export type MemoryTransportMode = 'shared-array-buffer' | 'transferable-ping-pong';

export type ReferenceFrameId = 0 | 1 | 2 | 3;

export const REFERENCE_FRAME_LABELS: Record<ReferenceFrameId, string> = {
  0: 'local-body',
  1: 'heliocentric',
  2: 'galactocentric',
  3: 'extragalactic',
};

export interface EngineSharedViews {
  buffer: ArrayBufferLike;
  mode: MemoryTransportMode;
  header: Int32Array;
  cameraF64: Float64Array;
  bodiesF64: Float64Array;
  bodiesF32: Float32Array;
}

export function isSharedArrayBufferAvailable(): boolean {
  try {
    if (typeof SharedArrayBuffer === 'undefined') return false;
    if (typeof globalThis.crossOriginIsolated === 'boolean') {
      // In Node.js crossOriginIsolated is undefined; in browsers it strictly gates SAB
      return globalThis.crossOriginIsolated;
    }
    const probe = new SharedArrayBuffer(4);
    return probe.byteLength === 4;
  } catch {
    return false;
  }
}

export function createEngineBuffer(preferShared = true): {
  buffer: ArrayBufferLike;
  mode: MemoryTransportMode;
} {
  if (preferShared && isSharedArrayBufferAvailable()) {
    const sab = new SharedArrayBuffer(ENGINE_BUFFER_TOTAL_BYTES);
    const hdr = new Int32Array(sab, 0, HEADER_INT32_COUNT);
    hdr[HDR_ABI_VERSION] = ENGINE_ABI_VERSION;
    hdr[HDR_BACKEND_FLAGS] = 1 << 1; // bit1 = sabActive
    return { buffer: sab, mode: 'shared-array-buffer' };
  }
  const ab = new ArrayBuffer(ENGINE_BUFFER_TOTAL_BYTES);
  const hdr = new Int32Array(ab, 0, HEADER_INT32_COUNT);
  hdr[HDR_ABI_VERSION] = ENGINE_ABI_VERSION;
  return { buffer: ab, mode: 'transferable-ping-pong' };
}

export function attachEngineViews(
  buffer: ArrayBufferLike,
  mode: MemoryTransportMode
): EngineSharedViews {
  return {
    buffer,
    mode,
    header: new Int32Array(buffer, 0, HEADER_INT32_COUNT),
    cameraF64: new Float64Array(buffer, CAM_F64_OFFSET_BYTES, CAM_F64_COUNT),
    bodiesF64: new Float64Array(
      buffer,
      BODIES_F64_OFFSET_BYTES,
      ENGINE_MAX_BODIES * BODY_F64_STRIDE
    ),
    bodiesF32: new Float32Array(
      buffer,
      BODIES_F32_OFFSET_BYTES,
      ENGINE_MAX_BODIES * BODY_F32_STRIDE
    ),
  };
}

/**
 * Lock-free Seqlock writer (Physics Worker).
 * Increments sequence odd before mutating and even after committing.
 */
export function writeWithSeqlock(
  views: EngineSharedViews,
  writer: (v: EngineSharedViews) => void
): number {
  if (views.mode === 'shared-array-buffer') {
    const prev = Atomics.load(views.header, HDR_SEQ);
    const odd = (prev & ~1) + 1;
    Atomics.store(views.header, HDR_SEQ, odd);
    writer(views);
    const even = odd + 1;
    Atomics.store(views.header, HDR_SEQ, even);
    return even;
  }
  views.header[HDR_SEQ] = (views.header[HDR_SEQ] & ~1) + 1;
  writer(views);
  const even = views.header[HDR_SEQ] + 1;
  views.header[HDR_SEQ] = even;
  return even;
}

/**
 * Lock-free Seqlock reader (Render Worker / UI Telemetry).
 * Retries up to `maxAttempts` times to guarantee a completely tear-free snapshot.
 */
export function readWithSeqlock(
  views: EngineSharedViews,
  reader: (v: EngineSharedViews) => void,
  maxAttempts = 4
): boolean {
  if (views.mode !== 'shared-array-buffer') {
    reader(views);
    return true;
  }
  for (let i = 0; i < maxAttempts; i++) {
    const seq1 = Atomics.load(views.header, HDR_SEQ);
    if ((seq1 & 1) !== 0) continue; // Writer active
    reader(views);
    const seq2 = Atomics.load(views.header, HDR_SEQ);
    if (seq1 === seq2) return true;
  }
  return false;
}

/**
 * SpaceEngine logarithmic depth helper shared across CPU diagnostics & shaders.
 * Computes buffer depth in [0..1] for view-space distance `w >= 0`.
 */
export function encodeLogDepth(w: number, farPlaneUnits: number): number {
  const safeFar = Math.max(1, farPlaneUnits);
  const c = 1 / Math.log2(safeFar + 1);
  return Math.max(0, Math.min(1, Math.log2(Math.max(0, w) + 1) * c));
}

/**
 * Picks the optimal floating-origin reference frame with clean hysteresis
 * based on camera distance from Sol (in physical meters).
 */
export function selectReferenceFrameWithHysteresis(
  distanceFromSolMeters: number,
  prevFrame: ReferenceFrameId
): ReferenceFrameId {
  const AU = 149_597_870_700;
  const LY = 9.4607304725808e15;
  const MLY = LY * 1e6;

  // Hysteresis bands prevent frame chatter across boundaries
  if (prevFrame === 0) {
    if (distanceFromSolMeters > 0.08 * AU) return 1;
    return 0;
  }
  if (prevFrame === 1) {
    if (distanceFromSolMeters < 0.04 * AU) return 0;
    if (distanceFromSolMeters > 2.0 * LY) return 2;
    return 1;
  }
  if (prevFrame === 2) {
    if (distanceFromSolMeters < 1.5 * LY) return 1;
    if (distanceFromSolMeters > 1.2 * MLY) return 3;
    return 2;
  }
  if (distanceFromSolMeters < 0.85 * MLY) return 2;
  return 3;
}
