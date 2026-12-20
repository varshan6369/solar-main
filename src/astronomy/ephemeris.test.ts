import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBodyAstrophysics,
  computeGrPrecessionArcsecCentury,
  computePlanetState,
  computeRadiationPressureUPa,
  computeSolarBarycenterOffset,
  computeSolarIrradianceWm2,
} from './ephemeris';
import { CELESTIAL_BODIES, PLANET_ORDER } from './planetsData';

test('General-Relativistic perihelion precession matches Mercury 42.98 arcsec/century', () => {
  const mercury = CELESTIAL_BODIES.mercury;
  const arcsec = computeGrPrecessionArcsecCentury(
    mercury.elements!.a,
    mercury.eccentricity,
    mercury.orbitalPeriodDays
  );
  assert.ok(
    Math.abs(arcsec - 42.98) < 0.15,
    `Expected Mercury GR precession ~42.98 arcsec/century, got ${arcsec}`
  );

  const earth = CELESTIAL_BODIES.earth;
  const earthArcsec = computeGrPrecessionArcsecCentury(
    earth.elements!.a,
    earth.eccentricity,
    earth.orbitalPeriodDays
  );
  assert.ok(earthArcsec > 3.5 && earthArcsec < 4.2, `Expected Earth ~3.84 arcsec/century, got ${earthArcsec}`);
});

test('Solar irradiance follows inverse-square law from 1361 W/m^2 at 1 AU', () => {
  assert.equal(computeSolarIrradianceWm2(1.0), 1361);
  assert.ok(Math.abs(computeSolarIrradianceWm2(2.0) - 1361 / 4) < 1e-6);
  assert.ok(Math.abs(computeSolarIrradianceWm2(0.5) - 1361 * 4) < 1e-6);
});

test('Solar radiation pressure at 1 AU is ~4.54 uPa for zero albedo and scales with (1 + A)', () => {
  const pZero = computeRadiationPressureUPa(1.0, 0);
  assert.ok(Math.abs(pZero - 4.54) < 0.02, `Expected ~4.54 uPa at 1 AU, got ${pZero}`);

  const pEarth = computeRadiationPressureUPa(1.0, 0.306);
  assert.ok(Math.abs(pEarth - pZero * 1.306) < 1e-6);
});

test('Solar System Barycenter offset and N-body perturbations compute valid 3D vectors at J2000', () => {
  const jdJ2000 = 2451545.0;
  const planetStates: Record<string, ReturnType<typeof computePlanetState>> = {};
  for (const id of PLANET_ORDER) {
    planetStates[id] = computePlanetState(id, jdJ2000);
  }

  const ssb = computeSolarBarycenterOffset(planetStates);
  assert.ok(ssb.offsetSolarRadii > 0.5 && ssb.offsetSolarRadii < 2.5, `Unexpected SSB offset: ${ssb.offsetSolarRadii}`);
  assert.ok(ssb.offsetKm > 350_000);

  const earthPhysics = computeBodyAstrophysics('earth', planetStates.earth, planetStates);
  assert.ok(earthPhysics.nBodyPerturbationMmS2 > 0);
  assert.ok(
    earthPhysics.dominantPerturber === 'jupiter' || earthPhysics.dominantPerturber === 'venus',
    `Unexpected dominant perturber for Earth: ${earthPhysics.dominantPerturber}`
  );
  const norm = Math.hypot(
    earthPhysics.perturbationDirSceneX,
    earthPhysics.perturbationDirSceneY,
    earthPhysics.perturbationDirSceneZ
  );
  assert.ok(Math.abs(norm - 1.0) < 1e-6, `Expected unit perturbation direction, got ${norm}`);
});

test('J2000.0 JPL Table 2 ephemeris matches Earth (r ~ 0.9833 AU, lon ~ 100.4 deg) and outer planets', () => {
  const jdJ2000 = 2451545.0;
  const earth = computePlanetState('earth', jdJ2000);
  assert.ok(
    Math.abs(earth.distanceAU - 0.9833) < 0.002,
    `Expected Earth J2000 distance ~0.9833 AU, got ${earth.distanceAU}`
  );
  assert.ok(
    Math.abs(earth.eclipticLongitudeDeg - 100.4) < 0.5,
    `Expected Earth J2000 ecliptic longitude ~100.4 deg, got ${earth.eclipticLongitudeDeg}`
  );

  // Validate consistent Table 2a + Table 2b outer-planet J2000 solutions
  const jupiter = computePlanetState('jupiter', jdJ2000);
  const saturn = computePlanetState('saturn', jdJ2000);
  const uranus = computePlanetState('uranus', jdJ2000);
  const neptune = computePlanetState('neptune', jdJ2000);

  assert.ok(jupiter.distanceAU > 4.9 && jupiter.distanceAU < 5.5, `Jupiter r=${jupiter.distanceAU}`);
  assert.ok(saturn.distanceAU > 9.0 && saturn.distanceAU < 10.1, `Saturn r=${saturn.distanceAU}`);
  assert.ok(uranus.distanceAU > 18.2 && uranus.distanceAU < 20.2, `Uranus r=${uranus.distanceAU}`);
  assert.ok(neptune.distanceAU > 29.5 && neptune.distanceAU < 30.5, `Neptune r=${neptune.distanceAU}`);

  // Verify secular stability far from J2000 (e.g., 1000 AD) using Table 2 (3000 BC - 3000 AD)
  const jdYear1000 = 2086307.5;
  const saturn1000 = computePlanetState('saturn', jdYear1000);
  assert.ok(
    saturn1000.distanceAU > 8.9 && saturn1000.distanceAU < 10.2,
    `Saturn at 1000 AD out of bounds: ${saturn1000.distanceAU}`
  );
});

