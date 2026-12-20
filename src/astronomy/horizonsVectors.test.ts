import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HORIZONS_PLANET_NAIF_IDS,
  parseHorizonsVectorWindow,
  sampleHorizonsStateVector,
} from './horizonsVectors';

test('parseHorizonsVectorWindow extracts sorted Float64 state vectors from CSV block', () => {
  const sampleCsv = [
    'API VERSION: 1.2',
    '$$SOE',
    '2460001.500000000, A.D. 2023-Feb-26 00:00:00.0000,  0.0,  1.0,  0.0, -0.0172,  0.0,  0.0,',
    '2460000.500000000, A.D. 2023-Feb-25 00:00:00.0000,  0.0172,  0.99985,  0.0, -0.0172, -0.0003,  0.0,',
    '$$EOE',
  ].join('\n');

  const rows = parseHorizonsVectorWindow(sampleCsv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].jd, 2460000.5);
  assert.equal(rows[1].jd, 2460001.5);
  assert.equal(HORIZONS_PLANET_NAIF_IDS.mars, '499');
});

test('sampleHorizonsStateVector interpolates exact quadratic motion via cubic Hermite spline', () => {
  // x(t) = t^2, vx(t) = 2t => cubic Hermite reproduces parabola exactly at any interior t
  const window = {
    bodyId: 'earth',
    naifId: '399',
    source: 'horizons-live' as const,
    fetchedAtIso: '2026-01-01T00:00:00Z',
    samples: [
      { jd: 2460000.0, xAU: 0, yAU: 1, zAU: 0, vxAuDay: 0, vyAuDay: 0, vzAuDay: 0 },
      { jd: 2460002.0, xAU: 4, yAU: 1, zAU: 0, vxAuDay: 4, vyAuDay: 0, vzAuDay: 0 },
    ],
  };

  const mid = sampleHorizonsStateVector(window, 2460001.0);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.xAU - 1.0) < 1e-12, `Expected 1.0 AU, got ${mid.xAU}`);
  assert.ok(Math.abs(mid.vxAuDay - 2.0) < 1e-12, `Expected 2.0 AU/d, got ${mid.vxAuDay}`);
  assert.equal(mid.source, 'horizons-live');

  // Out of window returns null for clean fallback
  assert.equal(sampleHorizonsStateVector(window, 2459990.0), null);
});
