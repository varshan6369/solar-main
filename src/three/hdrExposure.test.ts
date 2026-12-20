import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_HDR_ENV_INTENSITY,
  AUTO_HDR_FILL_INTENSITY,
  computeAdaptedSolarExposure,
  computePhysicalInverseSquareFlux,
  computeSolarHdrFrameBudget,
  PHYSICAL_ENV_INTENSITY,
  PHYSICAL_FILL_INTENSITY,
  resolveFocusDistanceAu,
} from './hdrExposure.ts';

test('computePhysicalInverseSquareFlux obeys exact 1/r² anchored at 1 AU', () => {
  assert.equal(computePhysicalInverseSquareFlux(1.0), 1.0);
  const merc = computePhysicalInverseSquareFlux(0.387098);
  const nept = computePhysicalInverseSquareFlux(30.11);
  assert.ok(merc > 6.5 && merc < 6.8, `Expected Mercury ~6.67x, got ${merc}`);
  assert.ok(nept > 0.001 && nept < 0.0012, `Expected Neptune ~0.0011x, got ${nept}`);
  assert.ok(merc / nept > 5500);
});

test('auto-hdr keeps focused planet calibrated at 1.0 while preserving heliocentric gradient', () => {
  const earthWhenViewingEarth = computeAdaptedSolarExposure({
    planetDistanceAu: 1.0,
    focusDistanceAu: 1.0,
    mode: 'auto-hdr',
  });
  assert.ok(Math.abs(earthWhenViewingEarth.surfaceMultiplier - 1.0) < 1e-6);

  const mercWhenViewingEarth = computeAdaptedSolarExposure({
    planetDistanceAu: 0.387,
    focusDistanceAu: 1.0,
    mode: 'auto-hdr',
  });
  const neptWhenViewingEarth = computeAdaptedSolarExposure({
    planetDistanceAu: 30.11,
    focusDistanceAu: 1.0,
    mode: 'auto-hdr',
  });
  assert.ok(mercWhenViewingEarth.surfaceMultiplier > earthWhenViewingEarth.surfaceMultiplier);
  assert.ok(neptWhenViewingEarth.surfaceMultiplier < earthWhenViewingEarth.surfaceMultiplier);

  // Flying to Neptune lets iris adapt Neptune up to balanced HDR (~1.0x)
  const neptWhenViewingNept = computeAdaptedSolarExposure({
    planetDistanceAu: 30.11,
    focusDistanceAu: 30.11,
    mode: 'auto-hdr',
  });
  assert.ok(Math.abs(neptWhenViewingNept.surfaceMultiplier - 1.0) < 1e-6);
});

test('physical-irradiance enforces raw 1/r² and tightens dark-side fill & IBL contrast', () => {
  const jupiterPhys = computeAdaptedSolarExposure({
    planetDistanceAu: 5.204,
    focusDistanceAu: 5.204,
    mode: 'physical-irradiance',
  });
  assert.ok(Math.abs(jupiterPhys.surfaceMultiplier - 1 / (5.204 * 5.204)) < 1e-4);

  const hdrBudget = computeSolarHdrFrameBudget({
    mode: 'auto-hdr',
    focusDistanceAu: 1.0,
    baseExposure: 1.02,
  });
  const physBudget = computeSolarHdrFrameBudget({
    mode: 'physical-irradiance',
    focusDistanceAu: 1.0,
    baseExposure: 1.02,
  });

  assert.equal(hdrBudget.fillIntensity, AUTO_HDR_FILL_INTENSITY);
  assert.equal(hdrBudget.envIntensity, AUTO_HDR_ENV_INTENSITY);
  assert.equal(physBudget.fillIntensity, PHYSICAL_FILL_INTENSITY);
  assert.equal(physBudget.envIntensity, PHYSICAL_ENV_INTENSITY);
  assert.ok(hdrBudget.fillIntensity <= 0.075, 'Subtle fill stays <= 0.075 ceiling');
  assert.ok(physBudget.fillIntensity < hdrBudget.fillIntensity);
});

test('resolveFocusDistanceAu handles planets, moons, Sun, and camera overview fallback', () => {
  const states = {
    earth: { distanceAU: 1.01 },
    saturn: { distanceAU: 9.54 },
  };
  assert.equal(resolveFocusDistanceAu({ selectedId: 'sun', latestStates: states }), 0.35);
  assert.equal(resolveFocusDistanceAu({ selectedId: 'saturn', latestStates: states }), 9.54);
  assert.equal(resolveFocusDistanceAu({ selectedId: 'moon', latestStates: states }), 1.01);

  const overview = resolveFocusDistanceAu({
    selectedId: null,
    latestStates: states,
    cameraDistSunUnits: 220,
  });
  assert.ok(overview > 1.5 && overview < 10);
});
