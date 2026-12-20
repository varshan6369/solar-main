import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angularSeparationDeg,
  AU_METERS,
  computeAutoMarkerState,
  computeLightTimeSeconds,
  computeScaleAdaptiveSpeedMs,
  distanceVec3d,
  EARTH_RADIUS_M,
  eclipticAuToMetersVec3,
  eclipticJ2000ToIcrs,
  formatLightTime,
  formatPrecisionDistance,
  galacticToIcrs,
  icrsSphericalToCartesian,
  icrsToEclipticJ2000,
  icrsToGalactic,
  galacticCartesianToLonLat,
  MOON_MEAN_DISTANCE_M,
  worldToCameraRelative,
} from './floatingOrigin';

test('true 1:1 distances preserve exact Earth-Sun, Moon-Earth, and Jupiter-Sun ratios', () => {
  const sun = eclipticAuToMetersVec3(0, 0, 0);
  const earth = eclipticAuToMetersVec3(1, 0, 0);
  const jupiter = eclipticAuToMetersVec3(5.203, 0, 0);
  assert.ok(Math.abs(distanceVec3d(sun, earth) / AU_METERS - 1.0) < 1e-12);
  assert.ok(Math.abs(distanceVec3d(sun, jupiter) / AU_METERS - 5.203) < 1e-12);
  assert.equal(MOON_MEAN_DISTANCE_M / 1000, 384_400);
});

test('floating-origin subtraction eliminates Float32 precision loss at Pluto/Voyager distance (160 AU)', () => {
  const voyagerPos = { x: 160 * AU_METERS, y: 12 * AU_METERS, z: -40 * AU_METERS };
  const camPos = { x: voyagerPos.x + 10.5, y: voyagerPos.y - 3.25, z: voyagerPos.z + 8.0 };
  const rel = worldToCameraRelative(voyagerPos, camPos, 1);
  // Converted to Float32 for WebGL upload: must still resolve sub-meter offset cleanly!
  const fx = Math.fround(rel.x);
  const fy = Math.fround(rel.y);
  const fz = Math.fround(rel.z);
  assert.ok(Math.abs(fx - -10.5) < 1e-5, `Expected -10.5, got ${fx}`);
  assert.ok(Math.abs(fy - 3.25) < 1e-5, `Expected 3.25, got ${fy}`);
  assert.ok(Math.abs(fz - -8.0) < 1e-5, `Expected -8.0, got ${fz}`);
});

test('smart auto-markers cross-fade smoothly from reticle to lit geometry', () => {
  const far = computeAutoMarkerState(EARTH_RADIUS_M, 1 * AU_METERS, 900, 50);
  assert.equal(far.phase, 'reticle');
  assert.equal(far.markerOpacity, 1);

  const near = computeAutoMarkerState(EARTH_RADIUS_M, EARTH_RADIUS_M * 4, 900, 50);
  assert.equal(near.phase, 'geometry');
  assert.equal(near.markerOpacity, 0);
  assert.equal(near.geometryOpacity, 1);

  // Mid-range crossfade: angular diameter ~ 0.005 rad at 900px, 50deg FOV ≈ 4.8px
  const midDist = EARTH_RADIUS_M / Math.sin(0.0025);
  const mid = computeAutoMarkerState(EARTH_RADIUS_M, midDist, 900, 50);
  assert.equal(mid.phase, 'crossfade');
  assert.ok(mid.markerOpacity > 0 && mid.markerOpacity < 1);
  assert.ok(mid.geometryOpacity > 0.25 && mid.geometryOpacity < 1);
});

test('ICRS <-> Galactic and ICRS <-> Ecliptic transforms round-trip accurately and place Sgr A* near l=0, b=0', () => {
  // Sgr A* J2000: RA 17h45m40.04s (266.41683°), Dec -29°00'28.1" (-29.00781°)
  const sgrA = icrsSphericalToCartesian(266.41683, -29.00781, 1);
  const gal = icrsToGalactic(sgrA);
  const { lDeg, bDeg } = galacticCartesianToLonLat(gal);
  const lErr = Math.min(lDeg, 360 - lDeg);
  assert.ok(lErr < 0.15, `Expected Sgr A* l≈0°, got ${lDeg.toFixed(3)}°`);
  assert.ok(Math.abs(bDeg) < 0.15, `Expected Sgr A* b≈0°, got ${bDeg.toFixed(3)}°`);

  const roundGal = galacticToIcrs(gal);
  assert.ok(angularSeparationDeg(sgrA, roundGal) < 1e-6);

  const roundEcl = eclipticJ2000ToIcrs(icrsToEclipticJ2000(sgrA));
  assert.ok(angularSeparationDeg(sgrA, roundEcl) < 1e-6);
});

test('light-time, precision formatting, and scale-adaptive flight speeds match physics', () => {
  const lt1Au = computeLightTimeSeconds(AU_METERS);
  assert.ok(Math.abs(lt1Au - 499.0048) < 0.1);
  assert.equal(formatLightTime(lt1Au), '8m 19s');
  assert.match(formatPrecisionDistance(1 * AU_METERS), /1\.0000 AU/);
  assert.ok(computeScaleAdaptiveSpeedMs(100) < computeScaleAdaptiveSpeedMs(1e9));
});
