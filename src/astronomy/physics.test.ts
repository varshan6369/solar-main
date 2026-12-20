import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  AU_KM,
  AU_METERS,
  eclipticJ2000ToIcrs,
  galacticToIcrs,
  icrsSphericalToCartesian,
  icrsToEclipticJ2000,
  icrsToGalactic,
  SPEED_OF_LIGHT_MS,
} from './floatingOrigin';
import {
  computeCometState,
  computeMoonGeocentricEclipticAU,
  computeOrbitKeyPoints,
  computePlanetState,
  computeRadiationPressureUPa,
  computeStateFromElements,
  dateToJulianDate,
  eclipticAuToScenePosition,
  eclipticAuToTrueScalePosition,
  julianDateToDate,
  METERS_PER_SOLAR_SCENE_UNIT,
  solveEccentricAnomaly,
  TRUE_AU_SCENE_UNITS,
} from './ephemeris';
import { CELESTIAL_BODIES, COMETS_BY_ID, PLANET_ORDER } from './planetsData';
import {
  eclipticToIcrsVec3,
  icrsToEclipticVec3,
  OBLIQUITY_J2000_DEG,
  OBLIQUITY_J2000_RAD,
} from './coords';
import {
  CELESTIAL_RIGID_BODIES,
  computeAtmosphereDensityKgM3,
  computeGravityAccelFromBody,
  GRAVITATIONAL_CONSTANT,
  resolveSolidRigidBodyContact,
} from '../physics/celestialRigidBodies';
import { createCollisionSpherePool, resolveBodyCollisions } from '../three/bodyCollision';

const J2000_JD = 2451545.0;

/**
 * Exact CPU mirror of the Special-Relativistic Stellar Aberration & Doppler Beaming
 * kernel used in `src/three/distantStarField.ts` shaders:
 *   cos(theta') = (cos(theta) + beta) / (1 + beta * cos(theta))
 *   D = gamma * (1 + beta * cos(theta))
 */
function evaluateLorentzAberration(
  starDir: { x: number; y: number; z: number },
  travelDir: { x: number; y: number; z: number },
  betaRaw: number
): {
  warpedDir: { x: number; y: number; z: number };
  cosTheta: number;
  cosThetaPrime: number;
  sinThetaPrime: number;
  gamma: number;
  doppler: number;
} {
  const beta = Math.max(0, Math.min(0.9, betaRaw));
  const dLen = Math.hypot(starDir.x, starDir.y, starDir.z);
  const dHat = { x: starDir.x / dLen, y: starDir.y / dLen, z: starDir.z / dLen };
  const vLen = Math.hypot(travelDir.x, travelDir.y, travelDir.z);
  const vHat = { x: travelDir.x / vLen, y: travelDir.y / vLen, z: travelDir.z / vLen };

  const cosTheta = Math.max(-1, Math.min(1, dHat.x * vHat.x + dHat.y * vHat.y + dHat.z * vHat.z));
  const denom = Math.max(1e-12, 1 + beta * cosTheta);
  const cosThetaPrime = Math.max(-1, Math.min(1, (cosTheta + beta) / denom));
  const sinThetaPrime = Math.sqrt(Math.max(0, 1 - cosThetaPrime * cosThetaPrime));

  const px = dHat.x - vHat.x * cosTheta;
  const py = dHat.y - vHat.y * cosTheta;
  const pz = dHat.z - vHat.z * cosTheta;
  const perpLen = Math.hypot(px, py, pz);

  const warpedDir =
    perpLen > 1e-12
      ? {
          x: vHat.x * cosThetaPrime + (px / perpLen) * sinThetaPrime,
          y: vHat.y * cosThetaPrime + (py / perpLen) * sinThetaPrime,
          z: vHat.z * cosThetaPrime + (pz / perpLen) * sinThetaPrime,
        }
      : { ...dHat };

  const gamma = 1 / Math.sqrt(Math.max(1e-12, 1 - beta * beta));
  const doppler = gamma * denom;
  return { warpedDir, cosTheta, cosThetaPrime, sinThetaPrime, gamma, doppler };
}

// ============================================================================
// 1. J2000.0 EPHEMERIS POSITIONS & COORDINATE FRAMES
// ============================================================================

test('J2000 Julian Date round-trip and Kepler eccentric anomaly solver converge to 1e-10', () => {
  const j2000Date = new Date('2000-01-01T12:00:00.000Z');
  assert.equal(dateToJulianDate(j2000Date), J2000_JD);
  assert.equal(julianDateToDate(J2000_JD).getTime(), j2000Date.getTime());

  // Solve M = E - e * sin(E) across circular, moderate planetary, and extreme Halley-like eccentricities
  const eccentricities = [0, 0.01671, 0.20563, 0.65, 0.967];
  const anomalies = [-5.2, -Math.PI, -0.45, 0, 0.12, 1.85, Math.PI, 4.9, 9.7];

  for (const e of eccentricities) {
    for (const rawM of anomalies) {
      const E = solveEccentricAnomaly(rawM, e);
      let M = rawM % (2 * Math.PI);
      if (M > Math.PI) M -= 2 * Math.PI;
      if (M < -Math.PI) M += 2 * Math.PI;
      const residual = Math.abs(E - e * Math.sin(E) - M);
      assert.ok(
        Number.isFinite(E) && residual < 1e-10,
        `Kepler residual ${residual} too large for e=${e}, M=${rawM}`
      );
    }
  }
});

test('J2000.0 planetary ephemeris matches physical semi-major axes, vis-viva speeds, and longitudes', () => {
  // Reference J2000.0 heliocentric ecliptic distances (AU) and longitudes (deg)
  const expectedRanges: Record<
    string,
    { rMin: number; rMax: number; vMinKmS: number; vMaxKmS: number }
  > = {
    mercury: { rMin: 0.307, rMax: 0.467, vMinKmS: 38.5, vMaxKmS: 59.5 },
    venus: { rMin: 0.718, rMax: 0.729, vMinKmS: 34.5, vMaxKmS: 35.6 },
    earth: { rMin: 0.982, rMax: 1.018, vMinKmS: 29.1, vMaxKmS: 30.5 },
    mars: { rMin: 1.38, rMax: 1.67, vMinKmS: 21.8, vMaxKmS: 26.6 },
    jupiter: { rMin: 4.94, rMax: 5.46, vMinKmS: 12.3, vMaxKmS: 13.8 },
    saturn: { rMin: 9.0, rMax: 10.1, vMinKmS: 9.0, vMaxKmS: 10.3 },
    uranus: { rMin: 18.2, rMax: 20.15, vMinKmS: 6.4, vMaxKmS: 7.2 },
    neptune: { rMin: 29.7, rMax: 30.4, vMinKmS: 5.3, vMaxKmS: 5.6 },
  };

  for (const id of PLANET_ORDER) {
    const st = computePlanetState(id, J2000_JD);
    const bounds = expectedRanges[id];

    // Cartesian distance consistency
    const rHypot = Math.hypot(st.xAU, st.yAU, st.zAU);
    assert.ok(Math.abs(rHypot - st.distanceAU) < 1e-12, `${id} r hypot mismatch`);
    assert.ok(
      st.distanceAU >= bounds.rMin && st.distanceAU <= bounds.rMax,
      `${id} J2000 r=${st.distanceAU} outside [${bounds.rMin}, ${bounds.rMax}]`
    );
    assert.ok(
      st.orbitalVelocityKmS >= bounds.vMinKmS && st.orbitalVelocityKmS <= bounds.vMaxKmS,
      `${id} v=${st.orbitalVelocityKmS} km/s outside [${bounds.vMinKmS}, ${bounds.vMaxKmS}]`
    );
    assert.ok(
      st.eclipticLongitudeDeg >= 0 && st.eclipticLongitudeDeg < 360,
      `${id} lon out of [0, 360): ${st.eclipticLongitudeDeg}`
    );

    // Three.js scene mapping preserves direction cleanly (X = xAU, Y = +zAU, Z = -yAU)
    const unitSceneLen = Math.hypot(st.sceneX, st.sceneY, st.sceneZ);
    const uxAu = st.xAU / st.distanceAU;
    const uyAu = st.zAU / st.distanceAU;
    const uzAu = -st.yAU / st.distanceAU;
    const dot =
      (st.sceneX / unitSceneLen) * uxAu +
      (st.sceneY / unitSceneLen) * uyAu +
      (st.sceneZ / unitSceneLen) * uzAu;
    assert.ok(Math.abs(dot - 1) < 1e-12, `${id} scene vector direction drifted: dot=${dot}`);
  }

  // Known J2000.0 benchmark: Earth near perihelion (Jan 1, 2000 ~100.46 deg ecliptic lon, ~0.9833 AU)
  const earthJ2000 = computePlanetState('earth', J2000_JD);
  assert.ok(Math.abs(earthJ2000.distanceAU - 0.9833) < 0.002);
  assert.ok(Math.abs(earthJ2000.eclipticLongitudeDeg - 100.46) < 0.5);
  assert.ok(Math.abs(earthJ2000.orbitalVelocityKmS - 30.29) < 0.2);

  // Known J2000.0 benchmark: Jupiter true ecliptic longitude (~36.3 deg; mean L0 ~ 34.4 + equation of center)
  const jupJ2000 = computePlanetState('jupiter', J2000_JD);
  assert.ok(
    Math.abs(jupJ2000.eclipticLongitudeDeg - 36.3) < 0.25,
    `expected Jupiter J2000 ecliptic longitude ~36.3 deg, got ${jupJ2000.eclipticLongitudeDeg}`
  );
});

test('J2000 VSOP87 epoch agrees closely with analytical secular elements and maintains true-1to1 scale invariants', () => {
  assert.equal(TRUE_AU_SCENE_UNITS, 18.0);
  assert.ok(Math.abs(METERS_PER_SOLAR_SCENE_UNIT - AU_METERS / 18.0) < 1e-6);

  // Compare VSOP87 vs Keplerian secular elements near J2000.0
  for (const id of ['mercury', 'earth', 'mars', 'jupiter'] as const) {
    const vsop = computePlanetState(id, J2000_JD);
    const analytical = computeStateFromElements(CELESTIAL_BODIES[id].elements!, J2000_JD);
    assert.ok(
      Math.abs(vsop.distanceAU - analytical.distanceAU) < 0.02,
      `${id} VSOP87 vs analytical radial gap: ${vsop.distanceAU} vs ${analytical.distanceAU}`
    );

    const truePos = eclipticAuToTrueScalePosition(vsop.xAU, vsop.yAU, vsop.zAU);
    const compPos = eclipticAuToScenePosition(vsop.xAU, vsop.yAU, vsop.zAU);
    assert.ok(
      Math.abs(Math.hypot(truePos.sceneX, truePos.sceneY, truePos.sceneZ) - vsop.distanceAU * 18.0) < 1e-9
    );
    assert.ok(Math.hypot(compPos.sceneX, compPos.sceneY, compPos.sceneZ) > 0);
  }

  // Deep-time secular fallback (far outside VSOP87 1750-2250 CE range) stays strictly bounded
  const deepFutureJd = dateToJulianDate(new Date('2800-06-15T00:00:00Z'));
  const marsFuture = computePlanetState('mars', deepFutureJd);
  assert.ok(marsFuture.distanceAU >= 1.35 && marsFuture.distanceAU <= 1.7);

  // Orbital apsides and ecliptic nodes satisfy exact ellipse geometry
  const marsKeyPts = computeOrbitKeyPoints(CELESTIAL_BODIES.mars.elements!, J2000_JD, 'true-1to1');
  const qScene = Math.hypot(marsKeyPts.perihelion.sceneX, marsKeyPts.perihelion.sceneY, marsKeyPts.perihelion.sceneZ);
  const QScene = Math.hypot(marsKeyPts.aphelion.sceneX, marsKeyPts.aphelion.sceneY, marsKeyPts.aphelion.sceneZ);
  const el = CELESTIAL_BODIES.mars.elements!;
  assert.ok(Math.abs(qScene - el.a * (1 - el.e) * TRUE_AU_SCENE_UNITS) < 1e-6);
  assert.ok(Math.abs(QScene - el.a * (1 + el.e) * TRUE_AU_SCENE_UNITS) < 1e-6);
  assert.ok(Math.abs(marsKeyPts.ascendingNode.sceneY) < 1e-9, 'ascending node must lie on ecliptic z=0');
  assert.ok(Math.abs(marsKeyPts.descendingNode.sceneY) < 1e-9, 'descending node must lie on ecliptic z=0');
});

test('J2000 geocentric Moon, eccentric comet, and ICRS/Ecliptic/Galactic frames preserve exact transforms', () => {
  const moonJ2000 = computeMoonGeocentricEclipticAU(J2000_JD);
  assert.ok(moonJ2000 !== null);
  assert.ok(moonJ2000.distanceKm > 356_000 && moonJ2000.distanceKm < 407_000);
  assert.ok(Math.abs(Math.hypot(moonJ2000.xAU, moonJ2000.yAU, moonJ2000.zAU) * AU_KM - moonJ2000.distanceKm) < 1e-6);

  const comet = computeCometState('comet', J2000_JD);
  const cometEl = COMETS_BY_ID.comet.elements;
  assert.ok(
    comet.distanceAU >= cometEl.a * (1 - cometEl.e) - 1e-6 &&
      comet.distanceAU <= cometEl.a * (1 + cometEl.e) + 1e-6
  );

  // Obliquity check: North Ecliptic Pole (0, 0, 1) rotated to ICRS gives declination = 90 - 23.4392911 deg
  const eclNorthIcrs = eclipticJ2000ToIcrs({ x: 0, y: 0, z: 1 });
  const decNorthPoleDeg = (Math.asin(eclNorthIcrs.z) * 180) / Math.PI;
  assert.ok(Math.abs(decNorthPoleDeg - (90 - OBLIQUITY_J2000_DEG)) < 1e-5);

  // Round-trip ICRS <-> Ecliptic J2000 and ICRS <-> Galactic to machine precision
  const v = icrsSphericalToCartesian(266.4168, -29.0078, 1.0); // Sgr A* (~Galactic center l=0, b=0)
  const gal = icrsToGalactic(v);
  assert.ok(gal.x > 0.9999 && Math.abs(gal.y) < 0.01 && Math.abs(gal.z) < 0.01, 'Sgr A* should map near Galactic +X');
  const vBack = galacticToIcrs(gal);
  assert.ok(Math.hypot(vBack.x - v.x, vBack.y - v.y, vBack.z - v.z) < 1e-12);

  const ecl = icrsToEclipticJ2000(v);
  const eqBack = eclipticJ2000ToIcrs(ecl);
  assert.ok(Math.hypot(eqBack.x - v.x, eqBack.y - v.y, eqBack.z - v.z) < 1e-12);

  const v3 = icrsToEclipticVec3(1.2, -0.5, 0.8);
  const v3Back = eclipticToIcrsVec3(v3.x, v3.y, v3.z);
  assert.ok(Math.hypot(v3Back.x - 1.2, v3Back.y + 0.5, v3Back.z - 0.8) < 1e-12);
  assert.ok(Math.abs(OBLIQUITY_J2000_RAD - (OBLIQUITY_J2000_DEG * Math.PI) / 180) < 1e-15);
});

// ============================================================================
// 2. RELATIVISTIC STELLAR ABERRATION & DOPPLER BEAMING
// ============================================================================

test('distantStarField shaders implement exact special-relativistic Lorentz aberration and Doppler shift', () => {
  const starFieldPath = path.resolve(process.cwd(), 'src/three/distantStarField.ts');
  const src = fs.readFileSync(starFieldPath, 'utf8');

  // Verify both warp streaks and catalog star shaders apply exact Lorentz aberration + Doppler formula
  assert.ok(
    src.includes('(cosT + effBeta) / denom') && src.includes('(cosT + beta) / denom'),
    'distantStarField.ts must compute Lorentz aberration cos(theta\') = (cos(theta) + beta) / (1 + beta * cos(theta))'
  );
  assert.ok(
    src.includes('inversesqrt(max(0.04, 1.0 - beta * beta))'),
    'distantStarField.ts must compute bounded Lorentz gamma factor'
  );
  assert.ok(
    src.includes('doppler = gamma * denom'),
    'distantStarField.ts must compute relativistic Doppler factor D = gamma * (1 + beta * cos(theta))'
  );
  assert.ok(
    src.includes('clamp(uRelBeta, 0.0, 0.90)'),
    'distantStarField.ts must clamp shader beta strictly subluminal'
  );
});

test('Lorentz stellar aberration preserves unit vectors, exact apex/anti-apex Doppler product, and boost reversibility', () => {
  const travelDir = { x: 0.25, y: -0.4, z: -0.88 };
  const sampleDirs = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: -1 },
    { x: -0.6, y: 0.7, z: 0.35 },
    { x: 0.25, y: -0.4, z: -0.88 }, // Apex
    { x: -0.25, y: 0.4, z: 0.88 }, // Anti-apex
  ];

  // Zero-velocity identity (beta = 0)
  for (const dir of sampleDirs) {
    const res0 = evaluateLorentzAberration(dir, travelDir, 0);
    const len = Math.hypot(dir.x, dir.y, dir.z);
    assert.ok(Math.abs(res0.gamma - 1) < 1e-12);
    assert.ok(Math.abs(res0.doppler - 1) < 1e-12);
    assert.ok(
      Math.hypot(
        res0.warpedDir.x - dir.x / len,
        res0.warpedDir.y - dir.y / len,
        res0.warpedDir.z - dir.z / len
      ) < 1e-12
    );
  }

  for (const beta of [0.05, 0.25, 0.6, 0.86, 0.9]) {
    const expectedGamma = 1 / Math.sqrt(1 - beta * beta);

    // 1. Apex (cosT = +1): direction unchanged, blue-shifted D = sqrt((1+beta)/(1-beta))
    const apex = evaluateLorentzAberration(travelDir, travelDir, beta);
    const dForwardExpected = Math.sqrt((1 + beta) / (1 - beta));
    assert.ok(Math.abs(apex.cosThetaPrime - 1) < 1e-12);
    assert.ok(Math.abs(apex.doppler - dForwardExpected) < 1e-9);
    assert.ok(Math.abs(apex.gamma - expectedGamma) < 1e-12);

    // 2. Anti-apex (cosT = -1): direction unchanged, red-shifted D = sqrt((1-beta)/(1+beta)), D_fwd * D_aft = 1
    const antiTravel = { x: -travelDir.x, y: -travelDir.y, z: -travelDir.z };
    const anti = evaluateLorentzAberration(antiTravel, travelDir, beta);
    const dAftExpected = Math.sqrt((1 - beta) / (1 + beta));
    assert.ok(Math.abs(anti.cosThetaPrime - -1) < 1e-12);
    assert.ok(Math.abs(anti.doppler - dAftExpected) < 1e-9);
    assert.ok(Math.abs(apex.doppler * anti.doppler - 1) < 1e-12);

    // 3. Transverse sky (cosT = 0 -> cos(theta') = beta exactly!)
    const perpStar = { x: 0.88, y: 0, z: 0.25 }; // orthogonal to travelDir (y*0 cancels; 0.25*0.88 + (-0.88)*0.25 = 0)
    const transverse = evaluateLorentzAberration(perpStar, travelDir, beta);
    assert.ok(Math.abs(transverse.cosTheta) < 1e-12);
    assert.ok(Math.abs(transverse.cosThetaPrime - beta) < 1e-12, `expected cos(theta')=${beta}, got ${transverse.cosThetaPrime}`);
    assert.ok(Math.abs(transverse.doppler - expectedGamma) < 1e-12, 'transverse Doppler effect equals pure gamma time dilation');

    // 4. Unit length invariant + exact Lorentz inverse (-beta along travelDir == +beta along -travelDir)
    for (const dir of sampleDirs) {
      const fwd = evaluateLorentzAberration(dir, travelDir, beta);
      const norm = Math.hypot(fwd.warpedDir.x, fwd.warpedDir.y, fwd.warpedDir.z);
      assert.ok(Math.abs(norm - 1) < 1e-12, `aberrated star vector lost unit length: ${norm}`);

      const inv = evaluateLorentzAberration(fwd.warpedDir, antiTravel, beta);
      const dLen = Math.hypot(dir.x, dir.y, dir.z);
      const err = Math.hypot(
        inv.warpedDir.x - dir.x / dLen,
        inv.warpedDir.y - dir.y / dLen,
        inv.warpedDir.z - dir.z / dLen
      );
      assert.ok(err < 1e-11, `Lorentz boost inverse failed at beta=${beta}: err=${err}`);
    }
  }

  // Verify speed of light constant consistency across relativistic modules
  assert.equal(SPEED_OF_LIGHT_MS, 299_792_458);
  assert.ok(computeRadiationPressureUPa(1.0, 0) > 4.5 && computeRadiationPressureUPa(1.0, 0) < 4.6);
});

// ============================================================================
// 3. GRAVITY CLAMP & COLLISION EQUATIONS
// ============================================================================

test('gravity acceleration obeys inverse-square law outside radius and clamps smoothly to surface g inside radius', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  const sun = CELESTIAL_RIGID_BODIES.sun;
  const expectedEarthG = (GRAVITATIONAL_CONSTANT * earth.massKg) / (earth.radiusM * earth.radiusM);
  assert.ok(Math.abs(earth.surfaceGravityMs2 - expectedEarthG) < 1e-9);

  // Exterior inverse-square verification across 1R, 2R, 4R, 10R
  const out = { ax: 0, ay: 0, az: 0 };
  const g1 = computeGravityAccelFromBody(earth.radiusM, 0, 0, 0, 0, 0, earth, out);
  assert.ok(Math.abs(g1 - expectedEarthG) < 1e-9);
  for (const mult of [2, 4, 10]) {
    const gMult = computeGravityAccelFromBody(earth.radiusM * mult, 0, 0, 0, 0, 0, earth, out);
    assert.ok(Math.abs(gMult - g1 / (mult * mult)) < 1e-9, `1/r^2 mismatch at ${mult}R`);
  }

  // Interior off-axis 3D position at r = 0.35R along (1, 2, -2)/3 -> clamps magnitude to 1.0R and aims inward
  const rIn = earth.radiusM * 0.35;
  const ux = 1 / 3;
  const uy = 2 / 3;
  const uz = -2 / 3;
  const gIn = computeGravityAccelFromBody(rIn * ux, rIn * uy, rIn * uz, 0, 0, 0, earth, out);
  assert.ok(Math.abs(gIn - g1) < 1e-9, `interior g=${gIn} should clamp to g1=${g1}`);
  const mag = Math.hypot(out.ax, out.ay, out.az);
  assert.ok(Math.abs(mag - g1) < 1e-9, `interior vector magnitude ${mag} must equal surface g ${g1}`);
  const dotInward = (out.ax / mag) * -ux + (out.ay / mag) * -uy + (out.az / mag) * -uz;
  assert.ok(Math.abs(dotInward - 1) < 1e-12, 'interior clamped gravity must point strictly toward body center');

  // Exact center (r = 0) stays finite with clamped magnitude and 0 directional components
  const gZero = computeGravityAccelFromBody(10, -20, 30, 10, -20, 30, sun, out);
  assert.ok(Number.isFinite(gZero) && Math.abs(gZero - sun.surfaceGravityMs2) < 1e-6);
  assert.deepEqual(out, { ax: 0, ay: 0, az: 0 });

  // Multi-body superposition (accumulate=true) between Sun and Earth
  const combo = { ax: 0, ay: 0, az: 0 };
  computeGravityAccelFromBody(0, 0, 0, 1e11, 0, 0, sun, combo, false);
  computeGravityAccelFromBody(0, 0, 0, 0, earth.radiusM * 2, 0, earth, combo, true);
  assert.ok(combo.ax > 0 && combo.ay > 0 && combo.az === 0);
});

test('rigid-body collision applies restitution ramp, Galilean frame invariance, fluid damping, and drag clamp', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;

  // 1. Settled low-speed contact (<= 2 m/s): bounceT = 0 -> pure normal cancellation, zero rebound bounce
  const settlePos = { x: earth.radiusM - 5, y: 0, z: 0 };
  const settleVel = { x: -1.5, y: 0, z: 0 };
  const settleTel = resolveSolidRigidBodyContact({
    pos: settlePos,
    vel: settleVel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: earth,
    colliderRadiusM: 10,
    dt: 0.016,
    dragAreaOverMass: 0,
    tangentialFriction: 0,
  });
  assert.ok(Math.abs(settlePos.x - (earth.radiusM + 10)) < 1e-6);
  assert.ok(Math.abs(settleVel.x) < 1e-9, `settled contact should not bounce, got vx=${settleVel.x}`);
  assert.equal(settleTel.contactState, 'contact');

  // 2. High-speed oblique rigid impact with moving planet (Galilean relative velocity invariance)
  const planetVel = { x: 10_000, y: -5_000, z: 2_500 };
  const impactPos = { x: earth.radiusM - 20, y: 0, z: 0 };
  const impactVel = { x: planetVel.x - 100, y: planetVel.y + 40, z: planetVel.z };
  const impactTel = resolveSolidRigidBodyContact({
    pos: impactPos,
    vel: impactVel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: planetVel,
    body: earth,
    colliderRadiusM: 0,
    dt: 0.016,
    dragAreaOverMass: 0,
    tangentialFriction: 0.2,
  });
  const relOutVx = impactVel.x - planetVel.x;
  const relOutVy = impactVel.y - planetVel.y;
  assert.ok(Math.abs(relOutVx - 100 * earth.restitution) < 1e-6, `expected restitution=${earth.restitution}, got ${relOutVx}`);
  assert.ok(Math.abs(relOutVy - 40 * (1 - 0.2)) < 1e-6, `expected tangential friction damping, got ${relOutVy}`);
  assert.equal(impactTel.contactState, 'impact');

  // 3. Atmospheric drag single-frame clamp (dv <= 0.85 * relSpeedMs) never reverses velocity even on huge dt
  const dragPos = { x: earth.radiusM + 5_000, y: 0, z: 0 };
  const dragVel = { x: 0, y: 50_000, z: 0 }; // extreme tangential speed at low altitude
  const dragTel = resolveSolidRigidBodyContact({
    pos: dragPos,
    vel: dragVel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: earth,
    colliderRadiusM: 0,
    dt: 10.0, // huge dt spike
    dragAreaOverMass: 0.5,
  });
  assert.ok(dragTel.dragAccelMs2 > 0);
  assert.ok(dragVel.y >= 50_000 * 0.15 - 1e-6 && dragVel.y < 50_000, 'single-frame drag clamp must prevent velocity sign flip');
  assert.equal(computeAtmosphereDensityKgM3(earth, earth.atmosphereTopM), 0);

  // 4. Fluid body contact (Jupiter): cancels inward normal motion without elastic rebound
  const jup = CELESTIAL_RIGID_BODIES.jupiter;
  const fPos = { x: 0, y: jup.radiusM - 100, z: 0 };
  const fVel = { x: 600, y: -500, z: 0 };
  const speedBefore = Math.hypot(fVel.x, fVel.y, fVel.z);
  resolveSolidRigidBodyContact({
    pos: fPos,
    vel: fVel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: jup,
    colliderRadiusM: 0,
    dt: 0.016,
  });
  assert.ok(Math.abs(fVel.y) < 1e-9, 'fluid contact must absorb normal plunge without bounce');
  assert.ok(Math.hypot(fVel.x, fVel.y, fVel.z) <= speedBefore + 1e-9);
});

test('swept and static sphere collision equations stop tunneling, preserve tangential glide, and handle wedges', () => {
  const pool = createCollisionSpherePool(4);
  pool.push(0, 0, 0, 3.0);

  // Swept hypervelocity crossing step through sphere center must stop outside inflated surface radius
  const prev = { x: -50, y: 0, z: 0 };
  const curr = { x: 50, y: 0, z: 0 };
  const vel = { x: 1000, y: 25, z: -15 };
  const hits = resolveBodyCollisions(curr, vel, pool.items, pool.count, 0.5, prev);
  assert.equal(hits, 1);
  assert.ok(Math.abs(curr.x - -3.5) < 1e-6);
  assert.ok(Math.abs(vel.x) < 1e-9);
  assert.equal(vel.y, 25);
  assert.equal(vel.z, -15);

  // Outward-moving overlapping point pushes radially outward without zeroing outward escape velocity
  const escapePos = { x: 1.5, y: 0, z: 0 };
  const escapeVel = { x: 40, y: 12, z: 0 };
  const escHits = resolveBodyCollisions(escapePos, escapeVel, pool.items, pool.count, 0.5);
  assert.equal(escHits, 1);
  assert.ok(Math.abs(escapePos.x - 3.5) < 1e-6);
  assert.equal(escapeVel.x, 40, 'outward radial velocity must not be clamped');
});
