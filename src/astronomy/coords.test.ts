import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProperMotionVectorLyPerYear,
  computeTransverseVelocityKmS,
  decDmsToDeg,
  eclipticToIcrsVec3,
  formatDecDMS,
  formatRaHMS,
  icrsToEclipticVec3,
  lyToPc,
  OBLIQUITY_J2000_DEG,
  PC_TO_LY,
  parseDecInput,
  parseRaInput,
  pcToLy,
  radecToVec3,
  raHmsToHours,
  vec3ToRaDecDist,
} from './coords';

test('Sol at origin converts to (0, 0, 0)', () => {
  const v = radecToVec3(0, 0, 0);
  assert.equal(v.x, 0);
  assert.equal(v.y, 0);
  assert.equal(v.z, 0);
  const back = vec3ToRaDecDist(v.x, v.y, v.z);
  assert.equal(back.distanceLy, 0);
});

test('Right-handed ICRS axes match specification (+X at RA 0h, +Y North, -Z at RA 6h)', () => {
  const eq0 = radecToVec3(0, 0, 10);
  assert.ok(Math.abs(eq0.x - 10) < 1e-12);
  assert.ok(Math.abs(eq0.y) < 1e-12);
  assert.ok(Math.abs(eq0.z) < 1e-12);

  const eq6 = radecToVec3(6, 0, 10);
  assert.ok(Math.abs(eq6.x) < 1e-12);
  assert.ok(Math.abs(eq6.y) < 1e-12);
  assert.ok(Math.abs(eq6.z + 10) < 1e-12);

  const north = radecToVec3(12, 90, 10);
  assert.ok(Math.abs(north.x) < 1e-12);
  assert.ok(Math.abs(north.y - 10) < 1e-12);
  assert.ok(Math.abs(north.z) < 1e-12);
});

test('Proxima Centauri maps to exact direction and 4.2465 ly distance', () => {
  const ra = raHmsToHours(14, 29, 42.95);
  const dec = decDmsToDeg(-1, 62, 40, 46.16);
  const pos = radecToVec3(ra, dec, 4.2465);

  const norm = Math.hypot(pos.x, pos.y, pos.z);
  assert.ok(Math.abs(norm - 4.2465) < 1e-12);
  // RA ~ 14h29m (~217.4 deg) -> cos(alpha) < 0, sin(alpha) < 0; Dec ~ -62.68 deg -> y < 0, z = -d cos(d) sin(a) > 0
  assert.ok(pos.x < 0, 'Proxima X must be negative (RA ~ 217 deg)');
  assert.ok(pos.y < 0, 'Proxima Y must be negative (Dec ~ -62.7 deg)');
  assert.ok(pos.z > 0, 'Proxima Z must be positive in right-handed frame');

  const roundTrip = vec3ToRaDecDist(pos.x, pos.y, pos.z);
  assert.ok(Math.abs(roundTrip.raHours - ra) < 1e-11);
  assert.ok(Math.abs(roundTrip.decDeg - dec) < 1e-11);
  assert.ok(Math.abs(roundTrip.distanceLy - 4.2465) < 1e-11);
});

test('radecToVec3 <-> vec3ToRaDecDist round-trip accuracy < 1e-9 across sky', () => {
  const samples = [
    [0.819417, 5.388608, 14.07],
    [5.91953, 7.40706, 548],
    [6.752478, -16.716116, 8.6],
    [10.821867, -53.31944, 6.5],
    [18.61565, 38.78369, 25.04],
    [23.108158, -5.0414, 40.66],
  ];
  for (const [ra, dec, dist] of samples) {
    const v = radecToVec3(ra, dec, dist);
    const back = vec3ToRaDecDist(v.x, v.y, v.z);
    assert.ok(Math.abs(back.raHours - ra) < 1e-9, `RA drift for ${ra}`);
    assert.ok(Math.abs(back.decDeg - dec) < 1e-9, `Dec drift for ${dec}`);
    assert.ok(Math.abs(back.distanceLy - dist) < 1e-9, `Dist drift for ${dist}`);
  }
});

test('ly <-> pc conversion uses 1 pc = 3.26156 ly', () => {
  assert.ok(Math.abs(pcToLy(1) - PC_TO_LY) < 1e-12);
  assert.ok(Math.abs(lyToPc(PC_TO_LY) - 1) < 1e-12);
});

test('formatRaHMS and formatDecDMS match SIMBAD notation without 60s rollover bugs', () => {
  const ra = raHmsToHours(14, 29, 42.95);
  const dec = decDmsToDeg(-1, 62, 40, 46.16);
  assert.equal(formatRaHMS(ra, 2), '14h 29m 42.95s');
  assert.equal(formatDecDMS(dec, 1), '−62° 40′ 46.2″');
  assert.equal(formatRaHMS(raHmsToHours(23, 59, 59.999), 2), '00h 00m 00.00s');
});

test('Transverse velocity and sky-tangent proper motion vector match Barnard Star (~90 km/s)', () => {
  const vt = computeTransverseVelocityKmS(-802.8, 10362.5, 5.963);
  assert.ok(vt > 89 && vt < 91.5, `Expected ~90.2 km/s, got ${vt}`);

  const ra = raHmsToHours(17, 57, 48.5);
  const dec = decDmsToDeg(1, 4, 41, 36.1);
  const pos = radecToVec3(ra, dec, 5.963);
  const pm = computeProperMotionVectorLyPerYear(ra, dec, 5.963, -802.8, 10362.5);
  // Proper motion vector must be orthogonal to radial direction vector
  const dot = pos.x * pm.x + pos.y * pm.y + pos.z * pm.z;
  assert.ok(Math.abs(dot) < 1e-12, `PM vector must be tangent to celestial sphere, dot=${dot}`);
});

test('parseRaInput and parseDecInput parse both decimal and HMS/DMS formats', () => {
  assert.ok(Math.abs((parseRaInput('14h 29m 42.95s') ?? -1) - raHmsToHours(14, 29, 42.95)) < 1e-9);
  assert.ok(Math.abs((parseRaInput('6.75') ?? -1) - 6.75) < 1e-9);
  assert.ok(Math.abs((parseDecInput('-62° 40′ 46″') ?? 999) - decDmsToDeg(-1, 62, 40, 46)) < 1e-9);
  assert.ok(Math.abs((parseDecInput('+38.7837') ?? 999) - 38.7837) < 1e-9);
  assert.equal(parseRaInput('25:00:00'), null);
  assert.equal(parseDecInput('-95:00:00'), null);
});

test('icrsToEclipticVec3 <-> eclipticToIcrsVec3 aligns June Solstice and North Ecliptic Pole', () => {
  // June Solstice (RA 6h, Dec +23.4392911°) lies on ecliptic plane at lon 90° -> (0, 0, -1)
  const solsticeIcrs = radecToVec3(6, OBLIQUITY_J2000_DEG, 1);
  const solsticeEc = icrsToEclipticVec3(solsticeIcrs.x, solsticeIcrs.y, solsticeIcrs.z);
  assert.ok(Math.abs(solsticeEc.x) < 1e-12);
  assert.ok(Math.abs(solsticeEc.y) < 1e-12, `June solstice ecliptic Y must be 0, got ${solsticeEc.y}`);
  assert.ok(Math.abs(solsticeEc.z + 1) < 1e-12, `June solstice ecliptic Z must be -1, got ${solsticeEc.z}`);

  // North Ecliptic Pole (RA 18h, Dec 90 - 23.4392911°) -> (0, 1, 0) in Ecliptic
  const nepIcrs = radecToVec3(18, 90 - OBLIQUITY_J2000_DEG, 1);
  const nepEc = icrsToEclipticVec3(nepIcrs.x, nepIcrs.y, nepIcrs.z);
  assert.ok(Math.abs(nepEc.x) < 1e-12);
  assert.ok(Math.abs(nepEc.y - 1) < 1e-12);
  assert.ok(Math.abs(nepEc.z) < 1e-12);

  // Round-trip precision < 1e-12
  const v = radecToVec3(14.495, -62.679, 4.2465);
  const ec = icrsToEclipticVec3(v.x, v.y, v.z);
  const back = eclipticToIcrsVec3(ec.x, ec.y, ec.z);
  assert.ok(Math.abs(back.x - v.x) < 1e-12);
  assert.ok(Math.abs(back.y - v.y) < 1e-12);
  assert.ok(Math.abs(back.z - v.z) < 1e-12);
});
