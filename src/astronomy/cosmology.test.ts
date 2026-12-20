import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angularDiameterGly,
  CMB_RECOMBINATION_Z,
  comovingGly,
  computeMetricScaleRuler,
  COSMIC_VISIBILITY_WINDOWS,
  evaluateLayerOpacity,
  lookbackGyr,
  luminosityGly,
  OBSERVABLE_CMB_RADIUS_GLY,
  OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY,
  OUTER_OORT_AU,
  PLANCK2018_OMEGA_R,
  RULER_SPAN_DECADES_FROM_001_LY,
  RULER_SPAN_DECADES_FROM_CLAMP,
  SCATTERED_DISC_100B_KM_AU,
  SOLAR_CLAMP_HANDOFF_AU,
  SUN_OWNERSHIP_CONTRACT,
} from './cosmology';

test('flat ΛCDM dual integrals (Ω_r = 9.20e-5) match Planck 2018 table and D_L/D_A formulas', () => {
  assert.equal(PLANCK2018_OMEGA_R, 9.2e-5);
  const expected = [
    { z: 0.1, dc: 1.416, tl: 1.35 },
    { z: 0.5, dc: 6.364, tl: 5.21 },
    { z: 1.0, dc: 11.092, tl: 7.95 },
    { z: 2.0, dc: 17.322, tl: 10.521 },
    { z: 5.0, dc: 25.908, tl: 12.623 },
    { z: 10.0, dc: 31.406, tl: 13.32 },
    { z: CMB_RECOMBINATION_Z, dc: 45.219, tl: 13.79 },
  ];

  for (const row of expected) {
    const dc = comovingGly(row.z);
    const tl = lookbackGyr(row.z);
    const dl = luminosityGly(row.z);
    const da = angularDiameterGly(row.z);
    assert.ok(Math.abs(dc - row.dc) < 0.05, `z=${row.z} D_C=${dc} expected ~${row.dc}`);
    assert.ok(Math.abs(tl - row.tl) < 0.05, `z=${row.z} t_L=${tl} expected ~${row.tl}`);
    assert.ok(Math.abs(dl - (1 + row.z) * dc) < 1e-6);
    assert.ok(Math.abs(da - dc / (1 + row.z)) < 1e-6);
    assert.ok(tl < dc, `z=${row.z}: lookbackGyr must stay strictly smaller than comovingGly`);
  }

  // At z = 1089.8: D_L ≈ 49,324.8 Gly (flux distance), D_A ≈ 41.45 Mly
  assert.ok(Math.abs(luminosityGly(CMB_RECOMBINATION_Z) - 49324.8) < 40);
  assert.ok(Math.abs(angularDiameterGly(CMB_RECOMBINATION_Z) * 1000 - 41.45) < 0.15);
});

test('every adjacent visibility window overlaps >= 0.40 decades and Sun ownership uses occlusion', () => {
  assert.equal(COSMIC_VISIBILITY_WINDOWS.length, 13);
  for (let i = 0; i < COSMIC_VISIBILITY_WINDOWS.length - 1; i++) {
    const cur = COSMIC_VISIBILITY_WINDOWS[i];
    const next = COSMIC_VISIBILITY_WINDOWS[i + 1];
    const overlap = cur.hi - next.lo;
    assert.ok(
      overlap >= 0.4 - 1e-9,
      `Insufficient overlap (${overlap.toFixed(2)}) between ${cur.id} and ${next.id}`
    );
  }
  assert.equal(SUN_OWNERSHIP_CONTRACT.mechanism, 'tier-visibility-occlusion');
  assert.equal(evaluateLayerOpacity(COSMIC_VISIBILITY_WINDOWS[0], -3.0), 0);
  assert.ok(evaluateLayerOpacity(COSMIC_VISIBILITY_WINDOWS[6], 4.8) > 0.99);
});

test('cosmic scale decades, handoff boundaries, and observable radii are exact', () => {
  assert.ok(Math.abs(RULER_SPAN_DECADES_FROM_001_LY - 13.0) < 1e-6);
  assert.ok(Math.abs(RULER_SPAN_DECADES_FROM_CLAMP - 13.43) < 0.02);
  assert.ok(Math.abs(SOLAR_CLAMP_HANDOFF_AU - 233.33) < 0.1);
  assert.ok(Math.abs(SCATTERED_DISC_100B_KM_AU - 668.46) < 0.1);
  assert.ok(OUTER_OORT_AU > SCATTERED_DISC_100B_KM_AU * 100);
  assert.ok(OBSERVABLE_CMB_RADIUS_GLY > 45.0 && OBSERVABLE_CMB_RADIUS_GLY < 46.0);
  assert.equal(OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY, 46.5);
});

test('computeMetricScaleRuler flips km -> light-years cleanly at 0.15 ly and groups thousands', () => {
  const kmRuler = computeMetricScaleRuler(0.05, 1440);
  assert.equal(kmRuler.unit, 'kilometres');
  assert.match(kmRuler.label, /kilometres$/);
  assert.ok(kmRuler.arrowWidthPx >= 48 && kmRuler.arrowWidthPx <= 480);

  const lyRuler = computeMetricScaleRuler(80_000_000, 1440);
  assert.equal(lyRuler.unit, 'light-years');
  assert.equal(lyRuler.label, '10 000 000 light-years');
  assert.ok(Math.abs(lyRuler.arrowWidthPx - 180) < 1);
});
