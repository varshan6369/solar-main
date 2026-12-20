import test from 'node:test';
import assert from 'node:assert/strict';
import { CASSINI_END_JD, propagateMissionState } from './missionEphemeris';
import { computeEclipseShadowFactor, ECLIPSE_PRESETS } from './eclipseMath';
import { StarSpatialIndex, bvToSpectralClass } from './starSpatialIndex';
import { getSolarSurfacePreset } from './solarSurfacePresets';

test('Voyager 1 propagation moves outward ~3.57 AU/yr along normalized scene direction', () => {
  const jd2025 = 2460676.5;
  const jd2035 = jd2025 + 3652.5;
  const s0 = propagateMissionState('voyager1', jd2025);
  const s1 = propagateMissionState('voyager1', jd2035);

  const deltaAu = s1.distanceAU - s0.distanceAU;
  assert.ok(deltaAu > 30 && deltaAu < 40, `Expected ~35.7 AU over 10 yr, got ${deltaAu.toFixed(2)}`);

  const dirLen = Math.hypot(s0.sceneDir[0], s0.sceneDir[1], s0.sceneDir[2]);
  assert.ok(Math.abs(dirLen - 1) < 1e-6, `Expected unit sceneDir, got ${dirLen}`);
  assert.ok(s0.lightTimeSec > 75_000, 'Expected Voyager 1 light-time > 21 hr');
});

test('Cassini propagation clamps post-2017 epochs to Grand Finale historical orbit', () => {
  const afterEnd = propagateMissionState('cassini', CASSINI_END_JD + 1000);
  const muchLater = propagateMissionState('cassini', CASSINI_END_JD + 5000);

  assert.equal(afterEnd.distanceAU, muchLater.distanceAU);
  assert.ok(
    afterEnd.validityNote?.toLowerCase().includes('grand finale'),
    'Expected Grand Finale validity note for post-2017 Cassini epochs'
  );
});

test('computeEclipseShadowFactor handles unoccluded, total umbra, annular, and partial penumbra', () => {
  const sun: [number, number, number] = [0, 0, 0];

  // Unoccluded (occluder far off axis)
  const none = computeEclipseShadowFactor(sun, 10, [50, 40, 0], 5, [100, 0, 0]);
  assert.equal(none.kind, 'none');
  assert.equal(none.illumination, 1);
  assert.equal(none.obscuration, 0);

  // Total eclipse (umbra): occluder angular radius >= solar angular radius
  const total = computeEclipseShadowFactor(sun, 10, [50, 0, 0], 6, [100, 0, 0]);
  assert.equal(total.kind, 'total');
  assert.equal(total.inUmbra, true);
  assert.equal(total.illumination, 0);
  assert.equal(total.obscuration, 1);

  // Annular eclipse (antumbra): smaller occluder centered inside solar disk
  const annular = computeEclipseShadowFactor(sun, 10, [50, 0, 0], 2.5, [100, 0, 0]);
  assert.equal(annular.kind, 'annular');
  assert.ok(annular.illumination > 0 && annular.illumination < 1);

  // Partial penumbra: shifted slightly off center
  const partial = computeEclipseShadowFactor(sun, 10, [50, 5, 0], 5, [100, 0, 0]);
  assert.equal(partial.kind, 'partial');
  assert.equal(partial.inPenumbra, true);
  assert.ok(partial.obscuration > 0 && partial.obscuration < 1);

  assert.ok(ECLIPSE_PRESETS.length >= 4, 'Expected at least 4 curated NASA eclipse presets');
});

test('StarSpatialIndex picks exact catalog star at J2000 and tracks 6D proper motion', () => {
  const count = 3;
  const positions = new Float32Array([
    1000, 0, 0,
    0, 1000, 0,
    0, 0, -1000,
  ]);
  const properMotions = new Float32Array([
    0, 50, 0,
    0, 0, 0,
    0, 0, 0,
  ]);
  const vMags = new Float32Array([-1.46, 0.03, 1.25]);
  const bvColors = new Float32Array([0.0, 0.0, 1.5]);

  const idx = new StarSpatialIndex(positions, properMotions, vMags, bvColors, count, count);

  const hitJ2000 = idx.pickByDirection(1, 0, 0, 0, 0.03);
  assert.ok(hitJ2000, 'Expected hit at J2000');
  assert.equal(hitJ2000.index, 0);

  // After 2 centuries, star 0 shifted by (0, +100, 0) -> direction (1000, 100, 0) normalized
  const len = Math.hypot(1000, 100, 0);
  const hitFuture = idx.pickByDirection(1000 / len, 100 / len, 0, 2.0, 0.03);
  assert.ok(hitFuture, 'Expected hit after 6D proper-motion displacement');
  assert.equal(hitFuture.index, 0);

  assert.ok(bvToSpectralClass(-0.3).startsWith('O-type'));
  assert.ok(bvToSpectralClass(0.65).startsWith('G-type'));
  assert.ok(bvToSpectralClass(1.6).startsWith('M-type'));
});

test('Solar System surface landing presets exist for major planets and moons', () => {
  for (const id of ['earth', 'moon', 'mars', 'mercury', 'venus', 'io', 'europa', 'titan'] as const) {
    const preset = getSolarSurfacePreset(id);
    assert.ok(preset, `Expected surface preset for ${id}`);
    assert.ok(preset.name.length > 0);
    assert.ok(preset.eqTempK > 0);
  }
  assert.equal(getSolarSurfacePreset('jupiter'), null);
});
