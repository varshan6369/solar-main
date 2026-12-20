import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExoticGalacticMotionState,
  computeGalacticOrbitState,
  computeJ2000GalacticPosition3D,
  computeLocalCompanionState,
  computeSolarGalacticPosition,
  computeSpacetimeMetricTelemetry,
  GALACTIC_CONSTANTS,
  getExoticHeroStageSpec,
  lyToGalacticScene,
  sampleExoticGalacticOrbitPath,
  sampleGalacticOrbitPath,
  sampleLocalCompanionOrbitPath,
  sampleLogSpiralPoint,
} from './galactic';
import { EXOTIC_BODIES_BY_ID, EXOTIC_ORDER } from './planetsData';
import {
  equatorialToGalactic,
  equatorialToGalacticCartesian,
  MAJOR_CONSTELLATIONS,
} from './constellations';

test('computeSolarGalacticPosition preserves galactocentric radius of 26,670 ly', () => {
  for (const phase of [0, 0.8, Math.PI, 4.7]) {
    const st = computeSolarGalacticPosition(phase);
    const planarR = Math.hypot(st.xLy, st.zLy);
    assert.ok(
      Math.abs(planarR - GALACTIC_CONSTANTS.galactocentricRadiusLy) < 1e-6,
      `Expected 26670 ly, got ${planarR}`
    );
    assert.equal(st.velocityKmS, 230);
  }
});

test('lyToGalacticScene maps Sun radius to ~53.34 scene units', () => {
  const sceneR = lyToGalacticScene(GALACTIC_CONSTANTS.galactocentricRadiusLy);
  assert.ok(sceneR > 53.3 && sceneR < 53.4);
});

test('sampleLogSpiralPoint expands outward monotonically from galactic bar', () => {
  const p0 = sampleLogSpiralPoint(0, 4, 0);
  const p1 = sampleLogSpiralPoint(0, 4, 1);
  assert.ok(Math.hypot(p1.x, p1.z) > Math.hypot(p0.x, p0.z));
});

test('equatorialToGalactic maps North Galactic Pole near b = +90 deg and Sgr A* near (0,0)', () => {
  const ngp = equatorialToGalactic(192.85948 / 15, 27.12825);
  assert.ok(ngp.bRad > (89.9 * Math.PI) / 180);

  const sgrA = equatorialToGalactic(17.761, -29.008);
  assert.ok(Math.abs(sgrA.bRad) < 0.05);
  assert.ok(sgrA.lRad < 0.05 || sgrA.lRad > Math.PI * 2 - 0.05);

  const pt = equatorialToGalacticCartesian(5.919, 7.407, 440);
  assert.ok(Math.abs(pt.length() - 440) < 1e-4);
});

test('MAJOR_CONSTELLATIONS have valid non-empty star arrays and edge indices', () => {
  assert.ok(MAJOR_CONSTELLATIONS.length >= 10);
  for (const c of MAJOR_CONSTELLATIONS) {
    assert.ok(c.stars.length >= 3, `${c.name} should have >= 3 stars`);
    assert.ok(c.edges.length >= 2, `${c.name} should have >= 2 edges`);
    for (const [a, b] of c.edges) {
      assert.ok(a >= 0 && a < c.stars.length && b >= 0 && b < c.stars.length && a !== b);
    }
  }
});

test('Exotic bodies (Crab Pulsar, Neutron Star, Stephenson 2-18) obey galactocentric & binary Keplerian physics', () => {
  assert.deepEqual(EXOTIC_ORDER, ['pulsar', 'neutron-star', 'stephenson-218']);

  for (const id of EXOTIC_ORDER) {
    const spec = EXOTIC_BODIES_BY_ID[id];
    const gal0 = computeGalacticOrbitState(spec.galacticOrbit, 0);
    const a = spec.galacticOrbit.semiMajorAxisLy;
    const e = spec.galacticOrbit.eccentricity;
    assert.ok(gal0.radiusLy >= a * (1 - e) - 1 && gal0.radiusLy <= a * (1 + e) + 1);
    assert.ok(gal0.velocityKmS > 140 && gal0.velocityKmS < 340);

    const galPath = sampleGalacticOrbitPath(spec.galacticOrbit, 64);
    assert.equal(galPath.length, 64 * 3);

    const exoticPath = sampleExoticGalacticOrbitPath(id, 64);
    assert.equal(exoticPath.length, 64 * 3);

    // Sample full local companion orbital period and check vis-viva physics: faster at periastron than apastron
    const period = spec.companionOrbit.orbitalPeriodDays;
    let minDist = Infinity;
    let maxDist = -Infinity;
    let speedAtMinDist = 0;
    let speedAtMaxDist = 0;
    for (let step = 0; step < 32; step++) {
      const comp = computeLocalCompanionState(spec.companionOrbit, (step / 32) * period);
      if (comp.distanceAU < minDist) {
        minDist = comp.distanceAU;
        speedAtMinDist = comp.velocityKmS;
      }
      if (comp.distanceAU > maxDist) {
        maxDist = comp.distanceAU;
        speedAtMaxDist = comp.velocityKmS;
      }
    }
    assert.ok(speedAtMinDist > speedAtMaxDist, `${spec.name} companion should move faster near periastron`);

    const compPath = sampleLocalCompanionOrbitPath(spec.companionOrbit, 48);
    assert.equal(compPath.length, 48 * 3);
  }
});

test('J2000 equatorial-to-galactic coordinates place Crab Pulsar, Scorpius X-1, and Stephenson 2-18 at true galactic bearings & hero stages', () => {
  const crabSpec = EXOTIC_BODIES_BY_ID.pulsar;
  const crabPos = computeJ2000GalacticPosition3D(
    crabSpec.raHours,
    crabSpec.decDeg,
    crabSpec.distanceFromEarthLy
  );
  assert.ok(Math.abs(crabPos.lDeg - 184.56) < 0.25, `Crab l=${crabPos.lDeg}`);
  assert.ok(Math.abs(crabPos.bDeg - -5.78) < 0.25, `Crab b=${crabPos.bDeg}`);
  assert.ok(
    crabPos.galactocentricRadiusLy > 32_500 && crabPos.galactocentricRadiusLy < 33_100,
    `Crab R_gal=${crabPos.galactocentricRadiusLy}`
  );

  const scoSpec = EXOTIC_BODIES_BY_ID['neutron-star'];
  const scoPos = computeJ2000GalacticPosition3D(
    scoSpec.raHours,
    scoSpec.decDeg,
    scoSpec.distanceFromEarthLy
  );
  assert.ok(scoPos.lDeg > 358.8 || scoPos.lDeg < 0.3, `Sco X-1 l=${scoPos.lDeg}`);
  assert.ok(Math.abs(scoPos.bDeg - 23.78) < 0.25, `Sco X-1 b=${scoPos.bDeg}`);
  assert.ok(scoPos.galactocentricRadiusLy > 18_400 && scoPos.galactocentricRadiusLy < 19_200);

  const stSpec = EXOTIC_BODIES_BY_ID['stephenson-218'];
  const stPos = computeJ2000GalacticPosition3D(
    stSpec.raHours,
    stSpec.decDeg,
    stSpec.distanceFromEarthLy
  );
  assert.ok(Math.abs(stPos.lDeg - 26.2) < 0.25, `St2-18 l=${stPos.lDeg}`);
  assert.ok(Math.abs(stPos.bDeg - -0.04) < 0.25, `St2-18 b=${stPos.bDeg}`);
  assert.ok(stPos.galactocentricRadiusLy > 12_200 && stPos.galactocentricRadiusLy < 13_400);

  for (const id of EXOTIC_ORDER) {
    const hero = getExoticHeroStageSpec(id);
    const motion0 = computeExoticGalacticMotionState(id, 0);
    assert.ok(Math.abs(motion0.sceneX - hero.mwMarkerPos.x) < 1e-4);
    assert.ok(Math.abs(motion0.sceneY - hero.mwMarkerPos.y) < 1e-4);
    assert.ok(Math.abs(motion0.sceneZ - hero.mwMarkerPos.z) < 1e-4);
    assert.ok(
      hero.stagePos.length() > 350,
      `${id} Hero Stage should lie outside Milky Way disk, got ${hero.stagePos.length()}`
    );
  }
});

test('computeSpacetimeMetricTelemetry returns physical Schwarzschild horizon, escape speed, and time dilation', () => {
  const nsMetric = computeSpacetimeMetricTelemetry(1.85, 11.2, 11.2);
  assert.ok(nsMetric.schwarzschildRadiusKm > 5.4 && nsMetric.schwarzschildRadiusKm < 5.55);
  assert.ok(nsMetric.escapeFractionC > 0.65 && nsMetric.escapeFractionC < 0.75);
  assert.ok(nsMetric.timeDilationFactor > 0.65 && nsMetric.timeDilationFactor < 0.78);
  assert.ok(nsMetric.curvaturePct > 50 && nsMetric.curvaturePct < 100);

  const farMetric = computeSpacetimeMetricTelemetry(1.85, 1_000_000, 11.2);
  assert.ok(farMetric.escapeFractionC < nsMetric.escapeFractionC);
  assert.ok(farMetric.timeDilationFactor > nsMetric.timeDilationFactor);
  assert.ok(farMetric.timeDilationFactor <= 1);
});

