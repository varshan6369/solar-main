import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  attachEngineViews,
  BODIES_F32_BYTES,
  BODIES_F32_OFFSET_BYTES,
  BODIES_F64_BYTES,
  BODIES_F64_OFFSET_BYTES,
  BODY_F32_STRIDE,
  BODY_F64_STRIDE,
  CAM_F64_BYTES,
  CAM_F64_OFFSET_BYTES,
  createEngineBuffer,
  ENGINE_ABI_VERSION,
  ENGINE_BUFFER_TOTAL_BYTES,
  ENGINE_MAX_BODIES,
  encodeLogDepth,
  HDR_ABI_VERSION,
  HDR_BODY_COUNT,
  HDR_SEQ,
  HEADER_BYTES,
  readWithSeqlock,
  selectReferenceFrameWithHysteresis,
  writeWithSeqlock,
} from './sharedMemoryBridge.ts';

test('shared memory ABI offsets are strictly 16-byte aligned for WGSL vec4<f32>', () => {
  assert.equal(HEADER_BYTES % 16, 0);
  assert.equal(CAM_F64_OFFSET_BYTES % 16, 0);
  assert.equal(CAM_F64_BYTES % 16, 0);
  assert.equal(BODIES_F64_OFFSET_BYTES % 16, 0);
  assert.equal(BODIES_F64_BYTES % 16, 0);
  assert.equal(BODIES_F32_OFFSET_BYTES % 16, 0);
  assert.equal(BODIES_F32_BYTES % 16, 0);
  assert.equal(ENGINE_BUFFER_TOTAL_BYTES % 16, 0);
  assert.equal(BODY_F32_STRIDE * 4, 32); // two vec4<f32> per body
});

test('seqlock write/read advances sequence to even values and preserves payload', () => {
  const { buffer, mode } = createEngineBuffer(true);
  const views = attachEngineViews(buffer, mode);
  assert.equal(views.header[HDR_ABI_VERSION], ENGINE_ABI_VERSION);

  const seq = writeWithSeqlock(views, (v) => {
    v.header[HDR_BODY_COUNT] = 2;
    v.bodiesF64[0] = 1.496e11;
    v.bodiesF64[6] = 5.972e24;
  });
  assert.equal(seq % 2, 0);
  assert.equal(views.header[HDR_SEQ], seq);

  let readCount = 0;
  let readX = 0;
  const ok = readWithSeqlock(views, (v) => {
    readCount = v.header[HDR_BODY_COUNT];
    readX = v.bodiesF64[0];
  });
  assert.equal(ok, true);
  assert.equal(readCount, 2);
  assert.equal(readX, 1.496e11);
});

test('encodeLogDepth is strictly monotonic across 10 m to 93 Gly', () => {
  const far = 9.0e26;
  const samples = [0, 10, 1e4, 1e8, 1.496e11, 9.46e15, 9.46e21, 8.8e26];
  const encoded = samples.map((w) => encodeLogDepth(w, far));
  for (let i = 1; i < encoded.length; i++) {
    assert.ok(encoded[i] > encoded[i - 1], `depth must grow at index ${i}`);
    assert.ok(encoded[i] >= 0 && encoded[i] <= 1);
  }
  assert.equal(encoded[0], 0);
});

test('selectReferenceFrameWithHysteresis prevents chatter at boundaries', () => {
  const AU = 149_597_870_700;
  const LY = 9.4607304725808e15;
  const MLY = LY * 1e6;

  // Inside hysteresis band (0.06 AU) stays in previous frame
  assert.equal(selectReferenceFrameWithHysteresis(0.06 * AU, 0), 0);
  assert.equal(selectReferenceFrameWithHysteresis(0.06 * AU, 1), 1);

  // Outside upper threshold transitions cleanly
  assert.equal(selectReferenceFrameWithHysteresis(0.1 * AU, 0), 1);
  assert.equal(selectReferenceFrameWithHysteresis(3 * LY, 1), 2);
  assert.equal(selectReferenceFrameWithHysteresis(2 * MLY, 2), 3);

  // Stepping back below lower threshold returns smoothly
  assert.equal(selectReferenceFrameWithHysteresis(0.7 * MLY, 3), 2);
  assert.equal(selectReferenceFrameWithHysteresis(1.0 * LY, 2), 1);
  assert.equal(selectReferenceFrameWithHysteresis(0.02 * AU, 1), 0);
});

test('compiled public/wasm/helios_physics.wasm conserves energy and packs f64->f32', async () => {
  const wasmPath = path.resolve(process.cwd(), 'public/wasm/helios_physics.wasm');
  assert.ok(fs.existsSync(wasmPath), 'helios_physics.wasm must exist');
  const bytes = fs.readFileSync(wasmPath);

  const memory = new WebAssembly.Memory({ initial: 2 });
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: {
      memory,
      abort: () => {
        throw new Error('Wasm abort called');
      },
    },
  });

  const exports = instance.exports as {
    configureAbi: (h: number, c: number, f64: number, f32: number, max: number) => void;
    stepNBodyVerlet: (count: number, dtSec: number) => number;
    packCameraRelativeSlots: (count: number, metersPerUnit: number) => void;
    computeLogDepthCoeff: (far: number) => number;
    computeTotalEnergy: (count: number) => number;
    proceduralHeightSample: (x: number, y: number, z: number, seed: number) => number;
    recenterWorldOrigin: (dx: number, dy: number, dz: number, count: number) => void;
    getHeaderPtr: () => number;
    memory?: WebAssembly.Memory;
  };

  for (const name of [
    'configureAbi',
    'stepNBodyVerlet',
    'packCameraRelativeSlots',
    'computeLogDepthCoeff',
    'computeTotalEnergy',
    'proceduralHeightSample',
    'recenterWorldOrigin',
    'getHeaderPtr',
  ] as const) {
    assert.equal(typeof exports[name], 'function', `Missing Wasm C-ABI export: ${name}`);
  }

  const memBuf = (exports.memory ?? memory).buffer;
  exports.configureAbi(
    0,
    CAM_F64_OFFSET_BYTES,
    BODIES_F64_OFFSET_BYTES,
    BODIES_F32_OFFSET_BYTES,
    ENGINE_MAX_BODIES
  );
  assert.equal(exports.getHeaderPtr(), 0);

  const cam = new Float64Array(memBuf, CAM_F64_OFFSET_BYTES, 8);
  const f64 = new Float64Array(memBuf, BODIES_F64_OFFSET_BYTES, ENGINE_MAX_BODIES * BODY_F64_STRIDE);
  const f32 = new Float32Array(memBuf, BODIES_F32_OFFSET_BYTES, ENGINE_MAX_BODIES * BODY_F32_STRIDE);

  // Two-body Sun + Earth circular orbit test
  const AU = 149_597_870_700;
  const vEarth = Math.sqrt((6.6743e-11 * 1.98847e30) / AU);
  // Sun
  f64[6] = 1.98847e30;
  f64[7] = 6.9634e8;
  // Earth
  const e = BODY_F64_STRIDE;
  f64[e + 0] = AU;
  f64[e + 4] = vEarth;
  f64[e + 6] = 5.97219e24;
  f64[e + 7] = 6.371e6;

  // Place camera very close to Earth (1000 m offset) to test Float64 precision subtraction
  cam[0] = AU + 1000;
  cam[1] = 0;
  cam[2] = 0;
  exports.packCameraRelativeSlots(2, 1.0);
  // Earth relative X must be exactly -1000 m even at 1 AU absolute distance
  assert.equal(f32[BODY_F32_STRIDE + 0], -1000);

  // NaN / non-positive guards must leave state untouched
  assert.equal(exports.stepNBodyVerlet(2, Number.NaN), 0);
  assert.equal(exports.stepNBodyVerlet(2, -10), 0);
  exports.packCameraRelativeSlots(2, 0);
  assert.equal(f32[BODY_F32_STRIDE + 0], -1000);

  const energy0 = exports.computeTotalEnergy(2);
  let totalHits = 0;
  for (let i = 0; i < 365; i++) {
    totalHits += exports.stepNBodyVerlet(2, 86400);
  }
  const energy1 = exports.computeTotalEnergy(2);
  assert.equal(totalHits, 0);
  const relDrift = Math.abs((energy1 - energy0) / energy0);
  assert.ok(relDrift < 1e-3, `Expected Verlet energy drift < 1e-3, got ${relDrift}`);

  // Floating-origin sector recentering shifts bodies & camera identically without changing relative f32 pos
  exports.packCameraRelativeSlots(2, 1.0);
  const beforeRelX = f32[BODY_F32_STRIDE + 0];
  const sunBeforeX = f64[0];
  exports.recenterWorldOrigin(1e12, 0, 0, 2);
  assert.equal(f64[0], sunBeforeX - 1e12);
  exports.recenterWorldOrigin(Number.NaN, 0, 0, 2);
  assert.equal(f64[0], sunBeforeX - 1e12);
  exports.packCameraRelativeSlots(2, 1.0);
  assert.equal(f32[BODY_F32_STRIDE + 0], beforeRelX);

  // Log-depth coeff and deterministic height sample checks
  const c = exports.computeLogDepthCoeff(1e9);
  assert.ok(Math.abs(c - 1 / Math.log2(1e9 + 1)) < 1e-12);
  const h1 = exports.proceduralHeightSample(1.5, 2.5, 3.5, 42);
  const h2 = exports.proceduralHeightSample(1.5, 2.5, 3.5, 42);
  assert.equal(h1, h2);
  assert.ok(h1 >= 0 && h1 <= 1);
});
