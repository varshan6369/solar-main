import * as THREE from 'three';
import { equatorialToGalactic } from './constellations';
import { solveEccentricAnomaly } from './ephemeris';
import { AU_KM, SPEED_OF_LIGHT_MS } from './floatingOrigin';
import {
  EXOTIC_BODIES_BY_ID,
  ExoticBodyId,
  GalacticOrbitParams,
  LocalCompanionOrbitParams,
} from './planetsData';

export const INITIAL_SOLAR_GALACTIC_PHASE_RAD = 0.68;

/** Authoritative Milky Way scene scale: 1 scene unit = 500 ly (0.50 kly). */
export const GALACTIC_LY_PER_SCENE_UNIT = 500;
export const GALACTIC_KLY_PER_SCENE_UNIT = GALACTIC_LY_PER_SCENE_UNIT / 1000;

export const GALACTIC_CONSTANTS = {
  /** Sun's distance from Sagittarius A* in light-years (GRAVITY Collaboration, ~8.178 kpc) */
  galactocentricRadiusLy: 26_670,
  /** Height north of the galactic midplane in light-years */
  verticalOffsetLy: 55,
  /** Sun's orbital speed around the Galactic Center in km/s */
  orbitalVelocityKmS: 230,
  /** Approximate duration of one Galactic (Cosmic) Year in millions of years */
  galacticPeriodMyr: 225,
  /** Inclination of the Solar System's ecliptic plane relative to the Galactic plane */
  eclipticToGalacticTiltDeg: 60.2,
  /** Milky Way stellar disk diameter in light-years */
  galaxyDiameterLy: 105_700,
  /** Solar Apex direction in galactic coordinates (toward Vega / Hercules) */
  solarApexConstellation: 'Hercules (near Vega)',
} as const;

export interface GalacticState {
  xLy: number;
  yLy: number;
  zLy: number;
  radiusLy: number;
  galacticLongitudeDeg: number;
  orbitalPhaseDeg: number;
  velocityKmS: number;
}

export interface ExoticOrbitalTelemetry {
  /** Galactocentric coordinates in light-years */
  xLy: number;
  yLy: number;
  zLy: number;
  /** Galactocentric Three.js scene position inside Milky Way */
  sceneX: number;
  sceneY: number;
  sceneZ: number;
  /** Instantaneous galactocentric radius in light-years */
  galacticRadiusLy: number;
  /** Instantaneous galactic orbital velocity around Sgr A* in km/s */
  galacticVelocityKmS: number;
  /** Local binary/companion physical separation in AU */
  companionDistanceAU: number;
  /** Local binary/companion instantaneous Keplerian vis-viva velocity in km/s */
  companionVelocityKmS: number;
  /** Companion local scene coordinates relative to primary body */
  companionLocalX: number;
  companionLocalY: number;
  companionLocalZ: number;
  /** True anomaly of companion in degrees */
  companionTrueAnomalyDeg: number;
}

export interface J2000GalacticPosition3D {
  lDeg: number;
  bDeg: number;
  xLy: number;
  yLy: number;
  zLy: number;
  sceneX: number;
  sceneY: number;
  sceneZ: number;
  galactocentricRadiusLy: number;
  /** Unit vector from Solar System toward object in Three.js Milky Way frame */
  dirX: number;
  dirY: number;
  dirZ: number;
}

export interface ExoticHeroStageSpec {
  id: ExoticBodyId;
  /** Deep-space Hero Stage center world position outside the Milky Way disk */
  stagePos: THREE.Vector3;
  /** Initial J2000 position inside the Milky Way disk */
  mwMarkerPos: THREE.Vector3;
  /** Default camera offset relative to stagePos */
  heroCamOffset: THREE.Vector3;
  /** Close-up preset offsets relative to stagePos */
  presetCoreOffset: THREE.Vector3;
  presetDiskOffset: THREE.Vector3;
  presetCompanionOffset: THREE.Vector3;
  /** Cubic Bezier control points for live zoom-out from Milky Way to Hero Stage */
  bezierP1: THREE.Vector3;
  bezierP2: THREE.Vector3;
}

export interface SpacetimeMetricTelemetry {
  schwarzschildRadiusKm: number;
  escapeVelocityKmS: number;
  escapeFractionC: number;
  timeDilationFactor: number;
  curvaturePct: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GM_SUN_AU_DAY = 0.0002959122082855911;
const SECONDS_PER_DAY = 86400;
const SPEED_OF_LIGHT_KMS = SPEED_OF_LIGHT_MS / 1000;
/** 2 * G * M_sun / c^2 in kilometers */
const SOLAR_SCHWARZSCHILD_KM = 2.95325;

/**
 * Computes the Solar System's position in galactocentric coordinates (light-years)
 * as it orbits clockwise around Sagittarius A* when viewed from Galactic North (+Y).
 */
export function computeSolarGalacticPosition(phaseRad: number): GalacticState {
  const r = GALACTIC_CONSTANTS.galactocentricRadiusLy;
  const xLy = r * Math.cos(phaseRad);
  const zLy = r * Math.sin(phaseRad);
  const yLy = GALACTIC_CONSTANTS.verticalOffsetLy + Math.sin(phaseRad * 7.0) * 140;

  const deg = ((phaseRad * 180) / Math.PI) % 360;
  const normalizedDeg = deg < 0 ? deg + 360 : deg;

  return {
    xLy,
    yLy,
    zLy,
    radiusLy: r,
    galacticLongitudeDeg: normalizedDeg,
    orbitalPhaseDeg: normalizedDeg,
    velocityKmS: GALACTIC_CONSTANTS.orbitalVelocityKmS,
  };
}

/**
 * Maps galactocentric light-years to Milky Way scene units (1 scene unit = 500 ly).
 * Sagittarius A* sits at (0,0,0); Sun orbits at ~53.34 units; Galaxy edge at ~105 units.
 */
export function lyToGalacticScene(ly: number): number {
  return ly / GALACTIC_LY_PER_SCENE_UNIT;
}

/**
 * Converts J2000 Equatorial coordinates (raHours, decDeg, distanceFromEarthLy) into
 * 3D Galactocentric Milky Way coordinates relative to the Sun's position at `solarPhaseRad`.
 */
export function computeJ2000GalacticPosition3D(
  raHours: number,
  decDeg: number,
  distanceFromEarthLy: number,
  solarPhaseRad = INITIAL_SOLAR_GALACTIC_PHASE_RAD
): J2000GalacticPosition3D {
  const { lRad, bRad } = equatorialToGalactic(raHours, decDeg);
  const cosB = Math.cos(bRad);
  const sinB = Math.sin(bRad);
  const cosL = Math.cos(lRad);
  const sinL = Math.sin(lRad);

  // Unit vector from Sun -> Galactic Center (l = 0, b = 0)
  const gcX = -Math.cos(solarPhaseRad);
  const gcZ = -Math.sin(solarPhaseRad);
  // Unit vector along Solar rotation direction (l = 90, b = 0)
  const rotX = -Math.sin(solarPhaseRad);
  const rotZ = Math.cos(solarPhaseRad);

  const dirX = cosB * (cosL * gcX + sinL * rotX);
  const dirY = sinB;
  const dirZ = cosB * (cosL * gcZ + sinL * rotZ);

  const solar = computeSolarGalacticPosition(solarPhaseRad);
  const xLy = solar.xLy + dirX * distanceFromEarthLy;
  const yLy = solar.yLy + dirY * distanceFromEarthLy;
  const zLy = solar.zLy + dirZ * distanceFromEarthLy;

  const galactocentricRadiusLy = Math.hypot(xLy, yLy, zLy);

  return {
    lDeg: lRad * RAD2DEG,
    bDeg: bRad * RAD2DEG,
    xLy,
    yLy,
    zLy,
    sceneX: lyToGalacticScene(xLy),
    sceneY: lyToGalacticScene(yLy),
    sceneZ: lyToGalacticScene(zLy),
    galactocentricRadiusLy,
    dirX,
    dirY,
    dirZ,
  };
}

const STAGE_DIST_BY_ID: Record<ExoticBodyId, number> = {
  pulsar: 430,
  'neutron-star': 490,
  'stephenson-218': 560,
};

const HERO_STAGE_SPECS: Record<ExoticBodyId, ExoticHeroStageSpec> = (() => {
  const specs = {} as Record<ExoticBodyId, ExoticHeroStageSpec>;
  const solar0 = computeSolarGalacticPosition(INITIAL_SOLAR_GALACTIC_PHASE_RAD);
  const sunScene = new THREE.Vector3(
    lyToGalacticScene(solar0.xLy),
    lyToGalacticScene(solar0.yLy),
    lyToGalacticScene(solar0.zLy)
  );

  (['pulsar', 'neutron-star', 'stephenson-218'] as ExoticBodyId[]).forEach((id) => {
    const body = EXOTIC_BODIES_BY_ID[id];
    const j2000 = computeJ2000GalacticPosition3D(
      body.raHours,
      body.decDeg,
      body.distanceFromEarthLy,
      INITIAL_SOLAR_GALACTIC_PHASE_RAD
    );

    const mwMarkerPos = new THREE.Vector3(j2000.sceneX, j2000.sceneY, j2000.sceneZ);
    const dir = new THREE.Vector3(j2000.dirX, j2000.dirY, j2000.dirZ);
    // Keep Stephenson 2-18 (b = -0.04 deg) gently elevated above the midplane so Milky Way remains visibly framed behind
    if (Math.abs(dir.y) < 0.08) {
      dir.y = 0.14;
      dir.normalize();
    }

    const stagePos = sunScene.clone().addScaledVector(dir, STAGE_DIST_BY_ID[id]);

    // Camera hero framing looks back slightly toward Milky Way or in clean 3/4 view
    const heroCamOffset =
      id === 'stephenson-218'
        ? new THREE.Vector3(24, 21, 56)
        : id === 'neutron-star'
          ? new THREE.Vector3(18, 15, 44)
          : new THREE.Vector3(17, 15, 42);

    const presetCoreOffset =
      id === 'stephenson-218'
        ? new THREE.Vector3(12, 9, 28)
        : new THREE.Vector3(8.5, 6.2, 20.5);

    const presetDiskOffset =
      id === 'stephenson-218'
        ? new THREE.Vector3(22, 11, 38)
        : id === 'neutron-star'
          ? new THREE.Vector3(14, 4.2, 29)
          : new THREE.Vector3(18, 22, 28);

    const presetCompanionOffset =
      id === 'stephenson-218'
        ? new THREE.Vector3(28, 19, 48)
        : new THREE.Vector3(20, 14, 34);

    // Smooth cubic Bezier path that pulls up & out of Milky Way disk before converging on the Hero Stage
    const mwCam = new THREE.Vector3(24, 96, 118);
    const heroCam = stagePos.clone().add(heroCamOffset);
    const midDir = stagePos.clone().sub(mwMarkerPos).normalize();
    const perp = new THREE.Vector3(-midDir.z, 0, midDir.x).normalize();

    const bezierP1 = mwCam
      .clone()
      .lerp(heroCam, 0.28)
      .add(new THREE.Vector3(0, 145, 0))
      .addScaledVector(perp, 65);

    const bezierP2 = mwCam
      .clone()
      .lerp(heroCam, 0.74)
      .add(new THREE.Vector3(0, 72, 0))
      .addScaledVector(perp, 32);

    specs[id] = {
      id,
      stagePos,
      mwMarkerPos,
      heroCamOffset,
      presetCoreOffset,
      presetDiskOffset,
      presetCompanionOffset,
      bezierP1,
      bezierP2,
    };
  });

  return specs;
})();

export function getExoticHeroStageSpec(id: ExoticBodyId): ExoticHeroStageSpec {
  return HERO_STAGE_SPECS[id];
}

/**
 * Computes general-relativistic Schwarzschild & escape telemetry for the interactive
 * 3D Spacetime Matrix Viewer probe at a radial distance `distanceKm`.
 */
export function computeSpacetimeMetricTelemetry(
  massSolar: number,
  distanceKm: number,
  floorRadiusKm = 1
): SpacetimeMetricTelemetry {
  const rs = Math.max(1e-6, massSolar * SOLAR_SCHWARZSCHILD_KM);
  const r = Math.max(rs * 1.02, floorRadiusKm, distanceKm);
  const ratio = Math.min(0.985, rs / r);
  const escapeFractionC = Math.sqrt(ratio);
  const escapeVelocityKmS = escapeFractionC * SPEED_OF_LIGHT_KMS;
  const timeDilationFactor = Math.sqrt(Math.max(0.015, 1 - ratio));
  const curvaturePct = Math.min(99.9, Math.pow(ratio, 0.36) * 100);

  return {
    schwarzschildRadiusKm: rs,
    escapeVelocityKmS,
    escapeFractionC,
    timeDilationFactor,
    curvaturePct,
  };
}

/**
 * Computes a logarithmic spiral arm point for Milky Way procedural generation.
 */
export function sampleLogSpiralPoint(
  armIndex: number,
  totalArms: number,
  tNormalized: number,
  pitchAngleRad = 0.22
): { x: number; z: number } {
  const baseAngle = (armIndex / totalArms) * Math.PI * 2;
  const minR = 8;
  const maxR = 96;
  const r = minR + tNormalized * (maxR - minR);
  const theta = baseAngle + Math.log(r / minR) / Math.tan(pitchAngleRad);
  return {
    x: r * Math.cos(theta),
    z: r * Math.sin(theta),
  };
}

/**
 * Milky Way flat-plus-bulge circular speed curve v_circ(r) in km/s.
 */
export function milkyWayCircularVelocityKmS(radiusLy: number): number {
  const rKpc = Math.max(0.1, radiusLy / 3261.56);
  const vMax = 236;
  const rCore = 1.35;
  return vMax * Math.sqrt((rKpc * rKpc) / (rKpc * rKpc + rCore * rCore));
}

/**
 * Computes inclined, eccentric 3D galactocentric Keplerian orbital state.
 */
export function computeGalacticOrbitState(
  orbit: GalacticOrbitParams,
  galacticTimeMyr: number
): {
  xLy: number;
  yLy: number;
  zLy: number;
  sceneX: number;
  sceneY: number;
  sceneZ: number;
  radiusLy: number;
  velocityKmS: number;
  trueAnomalyDeg: number;
} {
  const meanMotionDegPerMyr = 360 / Math.max(1, orbit.galacticPeriodMyr);
  const M = (orbit.meanAnomaly0Deg + meanMotionDegPerMyr * galacticTimeMyr) * DEG2RAD;
  const E = solveEccentricAnomaly(M, orbit.eccentricity);

  const a = orbit.semiMajorAxisLy;
  const e = orbit.eccentricity;
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const xOrb = a * (Math.cos(E) - e);
  const yOrb = a * sqrtOneMinusESq * Math.sin(E);

  const Omega = orbit.ascendingNodeDeg * DEG2RAD;
  const omega = orbit.argPericenterDeg * DEG2RAD;
  const inc = orbit.inclinationDeg * DEG2RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  const xLy =
    (cosw * cosO - sinw * sinO * cosi) * xOrb +
    (-sinw * cosO - cosw * sinO * cosi) * yOrb;
  const zLy =
    (cosw * sinO + sinw * cosO * cosi) * xOrb +
    (-sinw * sinO + cosw * cosO * cosi) * yOrb;
  const yLy = sinw * sini * xOrb + cosw * sini * yOrb;

  const radiusLy = Math.hypot(xLy, yLy, zLy);
  const vCirc = milkyWayCircularVelocityKmS(a);
  const velocityKmS = vCirc * Math.sqrt(Math.max(0.25, (2 * a) / Math.max(100, radiusLy) - 1));
  const trueAnomalyDeg = ((Math.atan2(yOrb, xOrb) * RAD2DEG) % 360 + 360) % 360;

  return {
    xLy,
    yLy,
    zLy,
    sceneX: lyToGalacticScene(xLy),
    sceneY: lyToGalacticScene(yLy),
    sceneZ: lyToGalacticScene(zLy),
    radiusLy,
    velocityKmS,
    trueAnomalyDeg,
  };
}

/**
 * Computes the J2000-anchored galactocentric orbital state for an Exotic Body:
 * at galacticTimeMyr === 0 it passes precisely through its J2000 (raHours, decDeg, distLy) 3D coordinate,
 * then advances smoothly clockwise around Sagittarius A* at the Milky Way flat-curve velocity.
 */
export function computeExoticGalacticMotionState(
  id: ExoticBodyId,
  galacticTimeMyr: number
): {
  xLy: number;
  yLy: number;
  zLy: number;
  sceneX: number;
  sceneY: number;
  sceneZ: number;
  radiusLy: number;
  velocityKmS: number;
  trueAnomalyDeg: number;
} {
  const spec = EXOTIC_BODIES_BY_ID[id];
  const j0 = computeJ2000GalacticPosition3D(
    spec.raHours,
    spec.decDeg,
    spec.distanceFromEarthLy,
    INITIAL_SOLAR_GALACTIC_PHASE_RAD
  );
  const r0 = Math.hypot(j0.xLy, j0.zLy);
  const phi0 = Math.atan2(j0.zLy, j0.xLy);
  const omegaRadPerMyr = (Math.PI * 2) / Math.max(1, spec.galacticOrbit.galacticPeriodMyr);
  const dPhi = omegaRadPerMyr * galacticTimeMyr;

  const e = spec.galacticOrbit.eccentricity;
  const rInst = r0 * (1 - e * Math.sin(dPhi) * 0.5);
  const phi = phi0 + dPhi;
  const xLy = rInst * Math.cos(phi);
  const zLy = rInst * Math.sin(phi);
  const yLy = j0.yLy * Math.cos(dPhi * 1.4);

  const radiusLy = Math.hypot(xLy, yLy, zLy);
  const vCirc = milkyWayCircularVelocityKmS(r0);
  const velocityKmS = vCirc * Math.sqrt(Math.max(0.35, (2 * r0) / Math.max(100, radiusLy) - 1));
  const trueAnomalyDeg = (((phi * RAD2DEG) % 360) + 360) % 360;

  return {
    xLy,
    yLy,
    zLy,
    sceneX: lyToGalacticScene(xLy),
    sceneY: lyToGalacticScene(yLy),
    sceneZ: lyToGalacticScene(zLy),
    radiusLy,
    velocityKmS,
    trueAnomalyDeg,
  };
}

/**
 * Samples N points along a J2000-anchored 3D galactocentric orbit in Milky Way scene units.
 */
export function sampleExoticGalacticOrbitPath(id: ExoticBodyId, segments = 192): Float32Array {
  const spec = EXOTIC_BODIES_BY_ID[id];
  const period = spec.galacticOrbit.galacticPeriodMyr;
  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const tMyr = (i / segments) * period;
    const st = computeExoticGalacticMotionState(id, tMyr);
    positions[i * 3] = st.sceneX;
    positions[i * 3 + 1] = st.sceneY;
    positions[i * 3 + 2] = st.sceneZ;
  }
  return positions;
}

/**
 * Samples N points along a pure Keplerian 3D galactocentric ellipse in Milky Way scene units.
 */
export function sampleGalacticOrbitPath(
  orbit: GalacticOrbitParams,
  segments = 192
): Float32Array {
  const a = orbit.semiMajorAxisLy;
  const e = orbit.eccentricity;
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const Omega = orbit.ascendingNodeDeg * DEG2RAD;
  const omega = orbit.argPericenterDeg * DEG2RAD;
  const inc = orbit.inclinationDeg * DEG2RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const E = (i / segments) * Math.PI * 2;
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * sqrtOneMinusESq * Math.sin(E);

    const xLy =
      (cosw * cosO - sinw * sinO * cosi) * xOrb +
      (-sinw * cosO - cosw * sinO * cosi) * yOrb;
    const zLy =
      (cosw * sinO + sinw * cosO * cosi) * xOrb +
      (-sinw * sinO + cosw * cosO * cosi) * yOrb;
    const yLy = sinw * sini * xOrb + cosw * sini * yOrb;

    positions[i * 3] = lyToGalacticScene(xLy);
    positions[i * 3 + 1] = lyToGalacticScene(yLy);
    positions[i * 3 + 2] = lyToGalacticScene(zLy);
  }
  return positions;
}

/**
 * Computes two-body Keplerian orbital position & vis-viva velocity for a companion
 * orbiting a Pulsar, Neutron Star, or Stephenson 2-18.
 */
export function computeLocalCompanionState(
  comp: LocalCompanionOrbitParams,
  simDays: number
): {
  localX: number;
  localY: number;
  localZ: number;
  distanceAU: number;
  velocityKmS: number;
  trueAnomalyDeg: number;
} {
  const meanMotionDegPerDay = 360 / Math.max(0.01, comp.orbitalPeriodDays);
  const M = (comp.meanAnomaly0Deg + meanMotionDegPerDay * simDays) * DEG2RAD;
  const E = solveEccentricAnomaly(M, comp.eccentricity);

  const e = comp.eccentricity;
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);

  const xPhys = comp.semiMajorAxisAU * (cosE - e);
  const yPhys = comp.semiMajorAxisAU * sqrtOneMinusESq * sinE;
  const distanceAU = Math.hypot(xPhys, yPhys);

  const gmTotal = GM_SUN_AU_DAY * comp.totalMassSolar;
  const vAuPerDay = Math.sqrt(
    Math.max(0, gmTotal * (2 / Math.max(1e-6, distanceAU) - 1 / comp.semiMajorAxisAU))
  );
  const velocityKmS = (vAuPerDay * AU_KM) / SECONDS_PER_DAY;

  const xOrb = comp.sceneSemiMajorAxis * (cosE - e);
  const yOrb = comp.sceneSemiMajorAxis * sqrtOneMinusESq * sinE;

  const Omega = comp.ascendingNodeDeg * DEG2RAD;
  const omega = comp.argPeriapsisDeg * DEG2RAD;
  const inc = comp.inclinationDeg * DEG2RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  const localX =
    (cosw * cosO - sinw * sinO * cosi) * xOrb +
    (-sinw * cosO - cosw * sinO * cosi) * yOrb;
  const localZ =
    -((cosw * sinO + sinw * cosO * cosi) * xOrb +
      (-sinw * sinO + cosw * cosO * cosi) * yOrb);
  const localY = sinw * sini * xOrb + cosw * sini * yOrb;

  const trueAnomalyDeg = ((Math.atan2(yOrb, xOrb) * RAD2DEG) % 360 + 360) % 360;

  return {
    localX,
    localY,
    localZ,
    distanceAU,
    velocityKmS,
    trueAnomalyDeg,
  };
}

/**
 * Samples N points along a local binary companion's Keplerian ellipse.
 */
export function sampleLocalCompanionOrbitPath(
  comp: LocalCompanionOrbitParams,
  segments = 128,
  scale = 1.0
): Float32Array {
  const e = comp.eccentricity;
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const Omega = comp.ascendingNodeDeg * DEG2RAD;
  const omega = comp.argPeriapsisDeg * DEG2RAD;
  const inc = comp.inclinationDeg * DEG2RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const E = (i / segments) * Math.PI * 2;
    const xOrb = comp.sceneSemiMajorAxis * scale * (Math.cos(E) - e);
    const yOrb = comp.sceneSemiMajorAxis * scale * sqrtOneMinusESq * Math.sin(E);

    const localX =
      (cosw * cosO - sinw * sinO * cosi) * xOrb +
      (-sinw * cosO - cosw * sinO * cosi) * yOrb;
    const localZ =
      -((cosw * sinO + sinw * cosO * cosi) * xOrb +
        (-sinw * sinO + cosw * cosO * cosi) * yOrb);
    const localY = sinw * sini * xOrb + cosw * sini * yOrb;

    positions[i * 3] = localX;
    positions[i * 3 + 1] = localY;
    positions[i * 3 + 2] = localZ;
  }
  return positions;
}
