import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AU_KM,
  MU_SUN_KM3_S2,
  computeHohmannTransfer,
  computeMissionPlan,
  propagateTwoBodySymplectic,
  solveLambertUniversal,
} from './orbitalMission.ts';
import {
  GAIA_DR3_EPOCH_JD,
  GaiaSectorCache,
  buildValidatedGaiaAdql,
  gaiaRowToStreamedStar,
  parseGaiaTapJsonSafe,
  propagateGaiaStarToJd,
} from './gaiaStreaming.ts';
import {
  NASA_TREK_LAYERS,
  buildUpstreamTrekTileUrl,
  classifyTrekHttpStatus,
  getTrekLayerSpec,
  getTrekTileCacheKey,
  latLonToWmtsTile,
} from './nasaTrekTiles.ts';
import {
  OBSERVATORY_PROFILES,
  resolveProfileEpochDate,
} from './observatoryProfiles.ts';
import {
  extrapolateSyncedJd,
  resolveRoomWsOrigin,
} from '../realtime/roomClient.ts';

test('Earth -> Mars Hohmann transfer matches textbook astrodynamics values', () => {
  const h = computeHohmannTransfer(1.0, 1.52368);
  assert.ok(Math.abs(h.dv1KmS - 2.945) < 0.03, `dv1=${h.dv1KmS}`);
  assert.ok(Math.abs(h.dv2KmS - 2.649) < 0.03, `dv2=${h.dv2KmS}`);
  assert.ok(Math.abs(h.tofDays - 258.9) < 1.0, `tof=${h.tofDays}`);
  assert.ok(Math.abs(h.optimalPhaseAngleDeg - 44.3) < 0.8, `phase=${h.optimalPhaseAngleDeg}`);
});

test('Earth -> Venus inner Hohmann transfer has negative phase angle (target trails Earth)', () => {
  const h = computeHohmannTransfer(1.0, 0.72333);
  assert.ok(h.optimalPhaseAngleDeg < -50 && h.optimalPhaseAngleDeg > -58, `phase=${h.optimalPhaseAngleDeg}`);
  assert.ok(Math.abs(h.tofDays - 146.1) < 1.5, `tof=${h.tofDays}`);
});

test('Lambert solver handles exact 180-degree collinear transfer without NaN', () => {
  const sol = solveLambertUniversal(
    { x: 1.0, y: 0, z: 0 },
    { x: -1.52368, y: 0, z: 0 },
    258.9,
    true
  );
  assert.equal(sol.converged, true);
  assert.equal(sol.isNear180Deg, true);
  assert.equal(sol.regime, 'degenerate');
  assert.ok(Number.isFinite(sol.v1KmS.x) && Number.isFinite(sol.v1KmS.y) && Number.isFinite(sol.v1KmS.z));
  assert.ok(Math.abs(Math.hypot(sol.v1KmS.x, sol.v1KmS.y, sol.v1KmS.z) - 32.73) < 0.15);
});

test('Lambert solver reproduces known-good 90-degree circular 1 AU transfer', () => {
  // Quarter of a 1 AU circular orbit (~91.31 days)
  const sol = solveLambertUniversal(
    { x: 1.0, y: 0, z: 0 },
    { x: 0, y: 1.0, z: 0 },
    365.256 / 4,
    true
  );
  assert.equal(sol.converged, true);
  assert.equal(sol.regime, 'elliptic');
  const vCirc = Math.sqrt(MU_SUN_KM3_S2 / AU_KM); // ~29.785 km/s
  assert.ok(Math.abs(sol.v1KmS.x) < 0.05, `vx=${sol.v1KmS.x}`);
  assert.ok(Math.abs(sol.v1KmS.y - vCirc) < 0.05, `vy=${sol.v1KmS.y} expected ${vCirc}`);
});

test('Symplectic Velocity-Verlet propagator conserves orbital energy over a full year', () => {
  const r0 = { x: 1.0, y: 0, z: 0 };
  const vCirc = Math.sqrt(MU_SUN_KM3_S2 / AU_KM);
  const v0 = { x: 0, y: vCirc, z: 0 };
  const e0 = 0.5 * vCirc * vCirc - MU_SUN_KM3_S2 / AU_KM;

  const { positions, finalVelKmS } = propagateTwoBodySymplectic(r0, v0, 365.256, 96, 6);
  const rEnd = positions[positions.length - 1];
  const rEndKm = Math.hypot(rEnd.x, rEnd.y, rEnd.z) * AU_KM;
  const vEnd = Math.hypot(finalVelKmS.x, finalVelKmS.y, finalVelKmS.z);
  const eEnd = 0.5 * vEnd * vEnd - MU_SUN_KM3_S2 / rEndKm;

  const relErr = Math.abs((eEnd - e0) / e0);
  assert.ok(relErr < 1e-4, `energy drift relErr=${relErr}`);
});

test('Mission plan flags non-Keplerian targets like JWST (Sun-Earth L2) and ideal impulsive burns', () => {
  const plan = computeMissionPlan({
    originId: 'earth',
    targetId: 'jwst',
    departureJd: 2461000.5,
  });
  assert.equal(plan.idealImpulsive, true);
  assert.ok(plan.nonKeplerianWarning && plan.nonKeplerianWarning.includes('L2'));
});

test('parseGaiaTapJsonSafe preserves 64-bit Gaia source_id beyond Number.MAX_SAFE_INTEGER', () => {
  const raw = `{"data":[[4472832130942575872,269.452,4.693,546.976]]}`;
  const parsed = parseGaiaTapJsonSafe(raw) as { data: Array<Array<string | number>> };
  assert.equal(typeof parsed.data[0][0], 'string');
  assert.equal(parsed.data[0][0], '4472832130942575872');
});

test('buildValidatedGaiaAdql enforces parallax_over_error > 10 quality cut and rejects NaN coords', () => {
  const { adql, params } = buildValidatedGaiaAdql({ raDeg: 400, decDeg: -120, radiusDeg: 99, limit: 9999 });
  assert.equal(params.raDeg, 40);
  assert.equal(params.decDeg, -90);
  assert.equal(params.radiusDeg, 12);
  assert.equal(params.limit, 1500);
  assert.ok(adql.includes('parallax_over_error > 10'));
  assert.throws(() => buildValidatedGaiaAdql({ raDeg: Number.NaN, decDeg: 0 }));
});

test('gaiaRowToStreamedStar distinguishes 5D astrometry (null RV) and propagates from J2016.0', () => {
  const star5d = gaiaRowToStreamedStar({
    source_id: '4472832130942575872',
    ra: 269.452,
    dec: 4.693,
    parallax: 546.976,
    pmra: -801.55,
    pmdec: 10362.39,
    radial_velocity: null,
    phot_g_mean_mag: 8.19,
    bp_rp: 2.83,
  });
  assert.ok(star5d);
  assert.equal(star5d.hasRadialVelocity, false);
  assert.equal(star5d.radialVelKmS, null);
  assert.equal(star5d.referenceEpoch, 'J2016.0');

  const p2026 = propagateGaiaStarToJd(star5d, GAIA_DR3_EPOCH_JD + 10 * 365.25);
  const movedLy = Math.hypot(p2026.xLy - star5d.xLy, p2026.yLy - star5d.yLy, p2026.zLy - star5d.zLy);
  // Barnard's Star moves ~90 km/s transversely -> ~0.003 ly in 10 years
  assert.ok(movedLy > 0.002 && movedLy < 0.004, `movedLy=${movedLy}`);
});

test('GaiaSectorCache evicts oldest sectors to stay within star budget', () => {
  const cache = new GaiaSectorCache(5);
  const dummy = (id: string) =>
    gaiaRowToStreamedStar({
      source_id: id,
      ra: 10,
      dec: 10,
      parallax: 10,
      pmra: 0,
      pmdec: 0,
      radial_velocity: 0,
      phot_g_mean_mag: 6,
      bp_rp: 0.5,
    })!;
  cache.set('s1', [dummy('1'), dummy('2'), dummy('3')]);
  cache.set('s2', [dummy('4'), dummy('5'), dummy('6')]);
  assert.equal(cache.has('s1'), false);
  assert.equal(cache.has('s2'), true);
  assert.equal(cache.getTotalStars(), 3);
});

test('NASA Trek tile math, projection-scoped keys, 404 no-coverage, and non-elevation honesty', () => {
  for (const spec of Object.values(NASA_TREK_LAYERS)) {
    assert.equal(spec.supportsNumericElevation, false);
  }
  const t = latLonToWmtsTile(0, 0, 2);
  assert.equal(t.rows, 4);
  assert.equal(t.cols, 8);
  assert.equal(t.row, 2);
  assert.equal(t.col, 4);

  assert.equal(buildUpstreamTrekTileUrl('invalid-layer', 0, 0, 0), null);
  assert.equal(buildUpstreamTrekTileUrl('moon-albedo', 9, 0, 0), null);
  const valid = buildUpstreamTrekTileUrl('mars-relief', 1, 0, 1);
  assert.ok(valid && valid.url.includes('Mars_MGS_MOLA_ClrShade_merge_global_463m'));

  const kMoon = getTrekTileCacheKey('moon-albedo', 2, 1, 1);
  const kMars = getTrekTileCacheKey('mars-albedo', 2, 1, 1);
  assert.notEqual(kMoon, kMars);
  assert.ok(kMoon.includes('EQ:default028mm'));

  assert.equal(classifyTrekHttpStatus(404), 'no-coverage');
  assert.equal(classifyTrekHttpStatus(502), 'error');
  assert.equal(classifyTrekHttpStatus(200), 'ok');
});

test('WebSocket origin resolution and velocity-aware synced epoch extrapolation', () => {
  assert.equal(resolveRoomWsOrigin('https://ws.helios.app/'), 'wss://ws.helios.app');
  assert.equal(resolveRoomWsOrigin('http://localhost:8080'), 'ws://localhost:8080');
  assert.equal(resolveRoomWsOrigin('wss://custom.example'), 'wss://custom.example');

  const jd0 = 2461000.0;
  const now = 1_700_000_000_000;
  const extrap = extrapolateSyncedJd(
    {
      presenterLocked: true,
      simJd: jd0,
      speedDaysPerSec: 10,
      isPlaying: true,
      viewMode: 'solar',
      selectedId: null,
      updatedAt: now - 2000,
      updatedBy: 'host',
    },
    now
  );
  assert.equal(extrap, jd0 + 20);
});

test('Expanded NASA Trek layers cover Moon, Mars, Mercury, Ceres, and Vesta with non-elevation honesty', () => {
  for (const body of ['moon', 'mars', 'mercury', 'ceres', 'vesta'] as const) {
    const spec = getTrekLayerSpec(body, 'albedo');
    assert.ok(spec, `missing layer for ${body}`);
    assert.equal(spec.supportsNumericElevation, false);
    assert.equal(spec.projection, 'EQ:default028mm');
    const built = buildUpstreamTrekTileUrl(spec.id, 0, 0, 0);
    assert.ok(built?.url.startsWith('https://trek.nasa.gov/tiles/'));
  }
  assert.ok(Object.keys(NASA_TREK_LAYERS).length >= 8);
});

test('OpenSpace-inspired observatory profiles have unique IDs, valid epochs, and eclipse alignment disclosures', () => {
  const ids = new Set<string>();
  const now = new Date('2026-06-01T12:00:00Z');
  for (const p of OBSERVATORY_PROFILES) {
    assert.equal(ids.has(p.id), false, `duplicate profile ${p.id}`);
    ids.add(p.id);
    const resolved = resolveProfileEpochDate(p, now);
    assert.ok(!Number.isNaN(resolved.getTime()));
    if (p.category === 'eclipse') {
      assert.ok(p.accuracyBadge && /illustrative/i.test(p.accuracyBadge));
    }
  }
  assert.ok(ids.has('default'));
  assert.ok(ids.has('eclipse-2026'));
  assert.ok(ids.has('missions-live'));
});

test('computeMissionPlan maps 3D arc coordinates according to scaleMode and handles outer-planet ToF cleanly', () => {
  const trueScale = computeMissionPlan({
    originId: 'earth',
    targetId: 'jupiter',
    departureJd: 2461000.5,
    scaleMode: 'true-1to1',
  });
  const compactScale = computeMissionPlan({
    originId: 'earth',
    targetId: 'jupiter',
    departureJd: 2461000.5,
    scaleMode: 'comparison',
  });

  const trueDepR = Math.hypot(...trueScale.departureScenePos);
  const trueArrR = Math.hypot(...trueScale.arrivalTargetScenePos);
  const compactArrR = Math.hypot(...compactScale.arrivalTargetScenePos);

  // Earth is ~18.0 u and Jupiter is ~90-98 u in 1:1 linear scale (TRUE_AU_SCENE_UNITS = 18.0)
  assert.ok(trueDepR > 17.5 && trueDepR < 18.6, `trueDepR=${trueDepR}`);
  assert.ok(trueArrR > 88 && trueArrR < 99, `trueArrR=${trueArrR}`);
  // Compact scale compresses Jupiter (~43 u) well inside 1:1 scale
  assert.ok(compactArrR > 40 && compactArrR < 48, `compactArrR=${compactArrR}`);

  const longOuter = computeMissionPlan({
    originId: 'mercury',
    targetId: 'voyager1',
    departureJd: 2461000.5,
  });
  assert.ok(Number.isFinite(longOuter.tofDays) && longOuter.tofDays > 6000 && longOuter.tofDays <= 25000);
  assert.ok(longOuter.arcScenePoints.length >= 36);
});


