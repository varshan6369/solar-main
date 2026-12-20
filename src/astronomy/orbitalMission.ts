/**
 * Orbital Mechanics & Interplanetary Delta-V Mission Planner (Cycle 1)
 *
 * Implements:
 *  - Exact vis-viva Hohmann transfer calculation (dv1, dv2, total dv, TOF, synodic phase angle)
 *  - Universal-variable Lambert solver using Stumpff functions C(z), S(z) for real 3D inclined orbits
 *  - Symplectic Velocity-Verlet heliocentric trajectory propagation with interactive prograde/radial/normal burn trims
 *  - Next optimal synodic launch-window search against real J2000 planetary ephemerides
 *  - Support for Solar System planets and live/nominal NASA spacecraft targets
 */

import {
  computePlanetState,
  eclipticAuToScenePosition,
  eclipticAuToTrueScalePosition,
} from './ephemeris';
import {
  CELESTIAL_BODIES,
  PlanetId,
  SPACECRAFT_BY_ID,
  SpacecraftId,
} from './planetsData';
import { propagateMissionState } from './missionEphemeris';

export const MU_SUN_KM3_S2 = 1.32712440018e11;
export const AU_KM = 149_597_870.7;
export const DAY_SEC = 86_400;
/** Heliocentric gravitational parameter in AU^3 / day^2 */
export const MU_SUN_AU3_DAY2 =
  (MU_SUN_KM3_S2 / (AU_KM * AU_KM * AU_KM)) * DAY_SEC * DAY_SEC;
export const AU_PER_DAY_TO_KM_S = AU_KM / DAY_SEC;

export type MissionNodeId = PlanetId | SpacecraftId;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MissionBodyOption {
  id: MissionNodeId;
  label: string;
  kind: 'planet' | 'spacecraft';
  nominalRadiusAU: number;
}

export const MISSION_ORIGIN_OPTIONS: ReadonlyArray<MissionBodyOption> = [
  { id: 'mercury', label: 'Mercury', kind: 'planet', nominalRadiusAU: 0.387 },
  { id: 'venus', label: 'Venus', kind: 'planet', nominalRadiusAU: 0.723 },
  { id: 'earth', label: 'Earth', kind: 'planet', nominalRadiusAU: 1.0 },
  { id: 'mars', label: 'Mars', kind: 'planet', nominalRadiusAU: 1.524 },
  { id: 'jupiter', label: 'Jupiter', kind: 'planet', nominalRadiusAU: 5.203 },
  { id: 'saturn', label: 'Saturn', kind: 'planet', nominalRadiusAU: 9.537 },
  { id: 'uranus', label: 'Uranus', kind: 'planet', nominalRadiusAU: 19.191 },
  { id: 'neptune', label: 'Neptune', kind: 'planet', nominalRadiusAU: 30.069 },
];

export const MISSION_TARGET_OPTIONS: ReadonlyArray<MissionBodyOption> = [
  ...MISSION_ORIGIN_OPTIONS,
  { id: 'jwst', label: 'JWST (L2)', kind: 'spacecraft', nominalRadiusAU: 1.01 },
  { id: 'parker', label: 'Parker Solar Probe', kind: 'spacecraft', nominalRadiusAU: 0.39 },
  { id: 'juno', label: 'Juno (Jupiter)', kind: 'spacecraft', nominalRadiusAU: 5.2 },
  { id: 'cassini', label: 'Cassini (2017 Epoch)', kind: 'spacecraft', nominalRadiusAU: 9.54 },
  { id: 'voyager1', label: 'Voyager 1', kind: 'spacecraft', nominalRadiusAU: 28.0 },
];

export interface HohmannResult {
  aTransferAU: number;
  eccentricity: number;
  dv1KmS: number;
  dv2KmS: number;
  totalDvKmS: number;
  tofDays: number;
  optimalPhaseAngleDeg: number;
  synodicPeriodDays: number;
}

export type TransferRegime = 'elliptic' | 'parabolic' | 'hyperbolic' | 'degenerate';

export interface LambertSolution {
  v1KmS: Vec3;
  v2KmS: Vec3;
  converged: boolean;
  iterations: number;
  isNear180Deg: boolean;
  parabolicTofDays: number;
  regime: TransferRegime;
}

export interface MissionPlanInput {
  originId: MissionNodeId;
  targetId: MissionNodeId;
  departureJd: number;
  /** Optional time-of-flight override in days; defaults to Hohmann TOF */
  tofDays?: number;
  /** Manual maneuver node trim deltas in km/s (applied in LVLH-like frame at departure) */
  trimProgradeKmS?: number;
  trimRadialKmS?: number;
  trimNormalKmS?: number;
  /** Number of 3D arc sample points */
  samples?: number;
  /** 3D coordinate mapping scale ('true-1to1' linear 18u/AU or compressed 'comparison') */
  scaleMode?: 'comparison' | 'true-1to1';
}

export interface MissionPlanResult {
  originId: MissionNodeId;
  targetId: MissionNodeId;
  originLabel: string;
  targetLabel: string;
  departureJd: number;
  arrivalJd: number;
  tofDays: number;
  hohmann: HohmannResult;
  dvDepartureKmS: number;
  dvArrivalKmS: number;
  totalDvKmS: number;
  trimMagnitudeKmS: number;
  currentPhaseAngleDeg: number;
  phaseErrorDeg: number;
  periapsisAU: number;
  apoapsisAU: number;
  eccentricity: number;
  closestApproachAU: number;
  closestApproachKm: number;
  lambertConverged: boolean;
  isNear180Deg: boolean;
  transferRegime: TransferRegime;
  parabolicTofDays: number;
  /** True: values represent ideal impulsive heliocentric two-body burns (no gravity loss/finite thrust/SOI capture) */
  idealImpulsive: true;
  /** Explicit warning for non-Keplerian targets (e.g. JWST at Sun-Earth L2) */
  nonKeplerianWarning: string | null;
  /** Model disclosure distinguishing ideal intercept from SOI orbit insertion */
  modelNote: string;
  /** Compressed scene points along the active trajectory */
  arcScenePoints: Array<[number, number, number]>;
  /** Dashed reference Hohmann / nominal Lambert arc when manual trim is applied */
  referenceArcScenePoints: Array<[number, number, number]>;
  departureScenePos: [number, number, number];
  arrivalTargetScenePos: [number, number, number];
  closestApproachScenePos: [number, number, number];
}

export interface MissionPlaybackState {
  active: boolean;
  status: 'planning' | 'coasting' | 'arrived';
  progress: number; // 0..1
  timeScaleDaysPerSec: number;
  plan: MissionPlanResult | null;
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vScale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function vDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vLen(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function vNorm(a: Vec3): Vec3 {
  const l = vLen(a);
  if (l < 1e-12) return { x: 1, y: 0, z: 0 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

function wrapDegSigned(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

/** Stumpff C(z) function */
export function stumpffC(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (1 - Math.cos(s)) / z;
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.cosh(s) - 1) / -z;
  }
  return 0.5 - z / 24 + (z * z) / 720;
}

/** Stumpff S(z) function */
export function stumpffS(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (s - Math.sin(s)) / (s * s * s);
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.sinh(s) - s) / (s * s * s);
  }
  return 1 / 6 - z / 120 + (z * z) / 5040;
}

/**
 * Exact coplanar circular Hohmann transfer using the vis-viva equation.
 * Earth (1.0 AU) -> Mars (1.52368 AU): dv1 ≈ 2.94 km/s, dv2 ≈ 2.65 km/s, TOF ≈ 258.9 days, phase ≈ 44.3°.
 */
export function computeHohmannTransfer(r1AU: number, r2AU: number): HohmannResult {
  const r1 = Math.max(0.05, r1AU) * AU_KM;
  const r2 = Math.max(0.05, r2AU) * AU_KM;
  const aTrans = 0.5 * (r1 + r2);
  const e = Math.abs(r2 - r1) / (r1 + r2);

  const v1Circ = Math.sqrt(MU_SUN_KM3_S2 / r1);
  const v2Circ = Math.sqrt(MU_SUN_KM3_S2 / r2);
  const vTrans1 = Math.sqrt(MU_SUN_KM3_S2 * (2 / r1 - 1 / aTrans));
  const vTrans2 = Math.sqrt(MU_SUN_KM3_S2 * (2 / r2 - 1 / aTrans));

  const dv1KmS = Math.abs(vTrans1 - v1Circ);
  const dv2KmS = Math.abs(v2Circ - vTrans2);
  const tofSec = Math.PI * Math.sqrt((aTrans * aTrans * aTrans) / MU_SUN_KM3_S2);
  const tofDays = tofSec / DAY_SEC;

  const t1Days = (2 * Math.PI * Math.sqrt((r1 * r1 * r1) / MU_SUN_KM3_S2)) / DAY_SEC;
  const t2Days = (2 * Math.PI * Math.sqrt((r2 * r2 * r2) / MU_SUN_KM3_S2)) / DAY_SEC;
  const omega2DegPerDay = 360 / t2Days;
  const optimalPhaseAngleDeg = wrapDegSigned(180 - omega2DegPerDay * tofDays);

  const freqDiff = Math.abs(1 / t1Days - 1 / t2Days);
  const synodicPeriodDays = freqDiff > 1e-6 ? 1 / freqDiff : 365.25;

  return {
    aTransferAU: aTrans / AU_KM,
    eccentricity: e,
    dv1KmS,
    dv2KmS,
    totalDvKmS: dv1KmS + dv2KmS,
    tofDays,
    optimalPhaseAngleDeg,
    synodicPeriodDays,
  };
}

/**
 * Universal-variable Lambert solver (Bate-Mueller-White formulation with safeguarded Newton/bisection).
 * Inputs `r1AU`, `r2AU` are heliocentric ecliptic vectors in AU; `tofDays` > 0.
 * Returns heliocentric departure/arrival velocities in km/s.
 */
export function solveLambertUniversal(
  r1AU: Vec3,
  r2AU: Vec3,
  tofDays: number,
  prograde = true
): LambertSolution {
  const r1 = vScale(r1AU, AU_KM);
  const r2 = vScale(r2AU, AU_KM);
  const r1Mag = vLen(r1);
  const r2Mag = vLen(r2);
  const dt = Math.max(60, tofDays * DAY_SEC);

  const crossZ = r1.x * r2.y - r1.y * r2.x;
  let cosDNu = Math.max(-1, Math.min(1, vDot(r1, r2) / Math.max(1e-9, r1Mag * r2Mag)));
  let dNu = Math.acos(cosDNu);
  if (prograde) {
    if (crossZ < 0) dNu = 2 * Math.PI - dNu;
  } else {
    if (crossZ >= 0) dNu = 2 * Math.PI - dNu;
  }

  // Barker's equation: minimum parabolic transfer time for given r1, r2, chord c
  const chord = vLen(vSub(r2, r1));
  const semiPerim = 0.5 * (r1Mag + r2Mag + chord);
  const sMinusC = Math.max(0, semiPerim - chord);
  const tParSec =
    (Math.sqrt(2) / (3 * Math.sqrt(MU_SUN_KM3_S2))) *
    (Math.pow(semiPerim, 1.5) + (dNu < Math.PI ? -1 : 1) * Math.pow(sMinusC, 1.5));
  const parabolicTofDays = Math.max(0, tParSec / DAY_SEC);

  // Explicit 180° degenerate transfer-plane guard (ecliptic coplanar fallback avoids NaN plane)
  const isNear180Deg = Math.abs(dNu - Math.PI) < 0.0175; // within ~1° of collinear 180°
  if (Math.abs(dNu - Math.PI) < 1e-3) {
    // Coplanar Hohmann tangent velocity in ecliptic plane
    const aTrans = 0.5 * (r1Mag + r2Mag);
    const v1Mag = Math.sqrt(Math.max(0, MU_SUN_KM3_S2 * (2 / r1Mag - 1 / aTrans)));
    const v2Mag = Math.sqrt(Math.max(0, MU_SUN_KM3_S2 * (2 / r2Mag - 1 / aTrans)));
    const r1Hat = vNorm(r1);
    const r2Hat = vNorm(r2);
    const zAxis: Vec3 = { x: 0, y: 0, z: prograde ? 1 : -1 };
    const t1Hat = vNorm(vCross(zAxis, r1Hat));
    const t2Hat = vNorm(vCross(zAxis, r2Hat));
    return {
      v1KmS: vScale(t1Hat, v1Mag),
      v2KmS: vScale(t2Hat, v2Mag),
      converged: true,
      iterations: 0,
      isNear180Deg: true,
      parabolicTofDays,
      regime: 'degenerate',
    };
  }

  const sinDNu = Math.sin(dNu);
  const A = sinDNu * Math.sqrt((r1Mag * r2Mag) / Math.max(1e-12, 1 - cosDNu));

  if (!Number.isFinite(A) || Math.abs(A) < 1e-6) {
    return {
      v1KmS: { x: 0, y: 0, z: 0 },
      v2KmS: { x: 0, y: 0, z: 0 },
      converged: false,
      iterations: 0,
      isNear180Deg,
      parabolicTofDays,
      regime: 'degenerate',
    };
  }

  const yOfZ = (z: number): number => {
    const c = stumpffC(z);
    const s = stumpffS(z);
    return r1Mag + r2Mag + (A * (z * s - 1)) / Math.sqrt(Math.max(1e-15, c));
  };

  const fOfZ = (z: number): number => {
    const y = yOfZ(z);
    if (y <= 0) return Number.NaN;
    const c = stumpffC(z);
    const s = stumpffS(z);
    const x = Math.sqrt(y / c);
    return (x * x * x * s + A * Math.sqrt(y)) / Math.sqrt(MU_SUN_KM3_S2) - dt;
  };

  // Bracket root on z in (-4*pi^2, 4*pi^2)
  let zLow = -4 * Math.PI * Math.PI;
  let zHigh = 4 * Math.PI * Math.PI - 0.01;
  while (yOfZ(zLow) <= 0 && zLow < zHigh - 1e-4) {
    zLow += 0.25;
  }
  let z = 0;
  if (yOfZ(z) <= 0) z = 0.5 * (zLow + zHigh);

  // Expand lower bound slightly if hyperbolic transfer needed
  let fLow = fOfZ(zLow);
  let guard = 0;
  while (Number.isFinite(fLow) && fLow > 0 && guard < 12) {
    zLow -= 4;
    if (yOfZ(zLow) <= 0) {
      zLow += 4;
      break;
    }
    fLow = fOfZ(zLow);
    guard++;
  }

  let converged = false;
  let iter = 0;
  for (; iter < 64; iter++) {
    const f = fOfZ(z);
    if (!Number.isFinite(f)) {
      z = 0.5 * (zLow + zHigh);
      continue;
    }
    if (Math.abs(f) < Math.max(1e-3, dt * 1e-7)) {
      converged = true;
      break;
    }
    if (f < 0) zLow = z;
    else zHigh = z;

    // Finite-difference derivative for safeguarded Newton step
    const dz = 1e-5 * Math.max(1, Math.abs(z));
    const fp = (fOfZ(z + dz) - f) / dz;
    const zNext = Number.isFinite(fp) && Math.abs(fp) > 1e-12 ? z - f / fp : Number.NaN;
    if (Number.isFinite(zNext) && zNext > zLow && zNext < zHigh) {
      z = zNext;
    } else {
      z = 0.5 * (zLow + zHigh);
    }
    if (Math.abs(zHigh - zLow) < 1e-10) {
      converged = true;
      break;
    }
  }

  const y = Math.max(1e-6, yOfZ(z));
  const fLag = 1 - y / r1Mag;
  const gLag = A * Math.sqrt(y / MU_SUN_KM3_S2);
  const gDot = 1 - y / r2Mag;

  if (Math.abs(gLag) < 1e-9) {
    return {
      v1KmS: { x: 0, y: 0, z: 0 },
      v2KmS: { x: 0, y: 0, z: 0 },
      converged: false,
      iterations: iter,
      isNear180Deg,
      parabolicTofDays,
      regime: 'degenerate',
    };
  }

  const v1KmS = vScale(vSub(r2, vScale(r1, fLag)), 1 / gLag);
  const v2KmS = vScale(vSub(vScale(r2, gDot), r1), 1 / gLag);
  const regime: TransferRegime =
    z > 1e-4 ? 'elliptic' : z < -1e-4 ? 'hyperbolic' : 'parabolic';
  return {
    v1KmS,
    v2KmS,
    converged,
    iterations: iter,
    isNear180Deg,
    parabolicTofDays,
    regime,
  };
}

/**
 * Returns heliocentric ecliptic position (AU) and velocity (km/s) for any planet or spacecraft target.
 */
export function getMissionBodyHeliocentricState(
  id: MissionNodeId,
  jd: number
): { posAU: Vec3; velKmS: Vec3; label: string } {
  if (id in SPACECRAFT_BY_ID) {
    const sc = SPACECRAFT_BY_ID[id as SpacecraftId];
    const dtDays = 0.25;
    if (sc.parentId !== 'sun') {
      const parentId = sc.parentId;
      const s0 = computePlanetState(parentId, jd);
      const s1 = computePlanetState(parentId, jd + dtDays);
      const posAU = { x: s0.xAU, y: s0.yAU, z: s0.zAU };
      const velKmS = {
        x: ((s1.xAU - s0.xAU) / dtDays) * AU_PER_DAY_TO_KM_S,
        y: ((s1.yAU - s0.yAU) / dtDays) * AU_PER_DAY_TO_KM_S,
        z: ((s1.zAU - s0.zAU) / dtDays) * AU_PER_DAY_TO_KM_S,
      };
      return { posAU, velKmS, label: sc.name };
    }
    const p0 = propagateMissionState(id as SpacecraftId, jd);
    const p1 = propagateMissionState(id as SpacecraftId, jd + dtDays);
    const r0 = Math.hypot(p0.xAU, p0.yAU, p0.zAU) || 1;
    const r1 = Math.hypot(p1.xAU, p1.yAU, p1.zAU) || 1;
    const scale0 = Math.min(42, r0) / r0;
    const scale1 = Math.min(42, r1) / r1;
    const posAU = {
      x: p0.xAU * scale0,
      y: p0.yAU * scale0,
      z: p0.zAU * scale0,
    };
    const pos1 = {
      x: p1.xAU * scale1,
      y: p1.yAU * scale1,
      z: p1.zAU * scale1,
    };
    const velKmS = {
      x: ((pos1.x - posAU.x) / dtDays) * AU_PER_DAY_TO_KM_S,
      y: ((pos1.y - posAU.y) / dtDays) * AU_PER_DAY_TO_KM_S,
      z: ((pos1.z - posAU.z) / dtDays) * AU_PER_DAY_TO_KM_S,
    };
    return { posAU, velKmS, label: sc.name };
  }

  const pId = id as PlanetId;
  const dtDays = 0.2;
  const s0 = computePlanetState(pId, jd);
  const s1 = computePlanetState(pId, jd + dtDays);
  const posAU = { x: s0.xAU, y: s0.yAU, z: s0.zAU };
  const velKmS = {
    x: ((s1.xAU - s0.xAU) / dtDays) * AU_PER_DAY_TO_KM_S,
    y: ((s1.yAU - s0.yAU) / dtDays) * AU_PER_DAY_TO_KM_S,
    z: ((s1.zAU - s0.zAU) / dtDays) * AU_PER_DAY_TO_KM_S,
  };
  return { posAU, velKmS, label: CELESTIAL_BODIES[pId]?.name ?? pId };
}

/**
 * Symplectic Velocity-Verlet two-body heliocentric propagator (AU / day units).
 * Preserves orbital energy without secular drift across long multi-year warped mission playback.
 * Uses internal sub-steps to maintain accuracy even with coarse output sample counts.
 */
export function propagateTwoBodySymplectic(
  r0AU: Vec3,
  v0KmS: Vec3,
  totalDays: number,
  samples: number,
  substepsPerSample = 6
): { positions: Vec3[]; finalVelKmS: Vec3 } {
  const n = Math.max(12, samples);
  const sub = Math.max(1, substepsPerSample);
  const dt = totalDays / (n * sub);
  const out: Vec3[] = [{ ...r0AU }];
  let r = { ...r0AU };
  let v = vScale(v0KmS, 1 / AU_PER_DAY_TO_KM_S);

  const accel = (pos: Vec3): Vec3 => {
    const r2 = pos.x * pos.x + pos.y * pos.y + pos.z * pos.z;
    const rMag = Math.max(0.03, Math.sqrt(r2));
    const c = -MU_SUN_AU3_DAY2 / (rMag * rMag * rMag);
    return { x: pos.x * c, y: pos.y * c, z: pos.z * c };
  };

  let a = accel(r);
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < sub; s++) {
      // Kick half-step
      const vHalf = {
        x: v.x + 0.5 * dt * a.x,
        y: v.y + 0.5 * dt * a.y,
        z: v.z + 0.5 * dt * a.z,
      };
      // Drift full-step
      r = {
        x: r.x + dt * vHalf.x,
        y: r.y + dt * vHalf.y,
        z: r.z + dt * vHalf.z,
      };
      // Recompute acceleration & kick second half-step
      a = accel(r);
      v = {
        x: vHalf.x + 0.5 * dt * a.x,
        y: vHalf.y + 0.5 * dt * a.y,
        z: vHalf.z + 0.5 * dt * a.z,
      };
    }
    out.push({ ...r });
  }
  return { positions: out, finalVelKmS: vScale(v, AU_PER_DAY_TO_KM_S) };
}

function auToSceneTuple(
  p: Vec3,
  scaleMode: 'comparison' | 'true-1to1' = 'comparison'
): [number, number, number] {
  const s =
    scaleMode === 'true-1to1'
      ? eclipticAuToTrueScalePosition(p.x, p.y, p.z)
      : eclipticAuToScenePosition(p.x, p.y, p.z);
  return [s.sceneX, s.sceneY, s.sceneZ];
}

/**
 * Finds the next optimal synodic launch window after `startJd` by minimizing phase-angle error.
 */
export function findNextSynodicWindow(
  originId: MissionNodeId,
  targetId: MissionNodeId,
  startJd: number,
  maxSearchDays?: number
): { optimalJd: number; phaseErrorDeg: number; waitDays: number } {
  const o0 = getMissionBodyHeliocentricState(originId, startJd);
  const t0 = getMissionBodyHeliocentricState(targetId, startJd);
  const hoh = computeHohmannTransfer(vLen(o0.posAU), vLen(t0.posAU));
  const span = Math.min(2600, maxSearchDays ?? Math.max(360, hoh.synodicPeriodDays * 1.15));
  const step = Math.max(2, Math.floor(span / 180));

  let bestJd = startJd;
  let bestErr = 999;

  for (let d = 0; d <= span; d += step) {
    const jd = startJd + d;
    const o = getMissionBodyHeliocentricState(originId, jd);
    const t = getMissionBodyHeliocentricState(targetId, jd);
    const lonO = (Math.atan2(o.posAU.y, o.posAU.x) * 180) / Math.PI;
    const lonT = (Math.atan2(t.posAU.y, t.posAU.x) * 180) / Math.PI;
    const phase = wrapDegSigned(lonT - lonO);
    const err = Math.abs(wrapDegSigned(phase - hoh.optimalPhaseAngleDeg));
    if (err < bestErr) {
      bestErr = err;
      bestJd = jd;
    }
  }

  // Refine with 1-day sweep around bestJd
  const refStart = Math.max(startJd, bestJd - step);
  const refEnd = bestJd + step;
  for (let jd = refStart; jd <= refEnd; jd += 0.5) {
    const o = getMissionBodyHeliocentricState(originId, jd);
    const t = getMissionBodyHeliocentricState(targetId, jd);
    const lonO = (Math.atan2(o.posAU.y, o.posAU.x) * 180) / Math.PI;
    const lonT = (Math.atan2(t.posAU.y, t.posAU.x) * 180) / Math.PI;
    const phase = wrapDegSigned(lonT - lonO);
    const err = Math.abs(wrapDegSigned(phase - hoh.optimalPhaseAngleDeg));
    if (err < bestErr) {
      bestErr = err;
      bestJd = jd;
    }
  }

  return {
    optimalJd: bestJd,
    phaseErrorDeg: bestErr,
    waitDays: bestJd - startJd,
  };
}

/**
 * Computes a complete interplanetary mission plan (nominal Lambert intercept + optional manual burn trim).
 */
export function computeMissionPlan(input: MissionPlanInput): MissionPlanResult {
  const origin = getMissionBodyHeliocentricState(input.originId, input.departureJd);
  const targetAtDep = getMissionBodyHeliocentricState(input.targetId, input.departureJd);
  const r1Mag = vLen(origin.posAU);
  const r2MagDep = vLen(targetAtDep.posAU);

  const hohmann = computeHohmannTransfer(r1Mag, r2MagDep);
  const tofDays = Math.max(15, Math.min(25000, input.tofDays ?? hohmann.tofDays));
  const arrivalJd = input.departureJd + tofDays;
  const targetAtArr = getMissionBodyHeliocentricState(input.targetId, arrivalJd);

  const lonO = (Math.atan2(origin.posAU.y, origin.posAU.x) * 180) / Math.PI;
  const lonT = (Math.atan2(targetAtDep.posAU.y, targetAtDep.posAU.x) * 180) / Math.PI;
  const currentPhaseAngleDeg = wrapDegSigned(lonT - lonO);
  const phaseErrorDeg = wrapDegSigned(currentPhaseAngleDeg - hohmann.optimalPhaseAngleDeg);

  const lambert = solveLambertUniversal(origin.posAU, targetAtArr.posAU, tofDays, true);

  // Fallback velocity if Lambert fails (e.g., origin == target)
  const baseV1KmS = lambert.converged ? lambert.v1KmS : origin.velKmS;

  // Build local orbital basis (prograde, normal, radial) for manual burn node trim
  const progradeHat = vNorm(baseV1KmS);
  const normalHat = vNorm(vCross(origin.posAU, baseV1KmS));
  const radialHat = vNorm(vCross(progradeHat, normalHat));

  const trimP = input.trimProgradeKmS ?? 0;
  const trimR = input.trimRadialKmS ?? 0;
  const trimN = input.trimNormalKmS ?? 0;
  const trimVec = vAdd(
    vAdd(vScale(progradeHat, trimP), vScale(radialHat, trimR)),
    vScale(normalHat, trimN)
  );
  const trimMagnitudeKmS = vLen(trimVec);

  const actualV1KmS = vAdd(baseV1KmS, trimVec);
  const dvDepVec = vSub(actualV1KmS, origin.velKmS);
  const dvDepartureKmS = vLen(dvDepVec);
  const dvArrivalKmS = lambert.converged
    ? vLen(vSub(targetAtArr.velKmS, lambert.v2KmS))
    : hohmann.dv2KmS;

  const samples = Math.max(36, Math.min(180, input.samples ?? 96));
  const actualAuPts = propagateTwoBodySymplectic(origin.posAU, actualV1KmS, tofDays, samples).positions;
  const refAuPts =
    trimMagnitudeKmS > 0.005
      ? propagateTwoBodySymplectic(origin.posAU, baseV1KmS, tofDays, Math.min(64, samples)).positions
      : [];

  // Compute orbital elements (periapsis, apoapsis, eccentricity) from actual departure state
  const rKm = r1Mag * AU_KM;
  const vKm = vLen(actualV1KmS);
  const specEnergy = 0.5 * vKm * vKm - MU_SUN_KM3_S2 / rKm;
  const hVec = vCross(vScale(origin.posAU, AU_KM), actualV1KmS);
  const hMag = vLen(hVec);
  const eSq = Math.max(0, 1 + (2 * specEnergy * hMag * hMag) / (MU_SUN_KM3_S2 * MU_SUN_KM3_S2));
  const eccentricity = Math.sqrt(eSq);
  const aKm = Math.abs(specEnergy) > 1e-6 ? -MU_SUN_KM3_S2 / (2 * specEnergy) : rKm;
  const periapsisAU =
    aKm > 0 ? Math.max(0.01, (aKm * (1 - eccentricity)) / AU_KM) : Math.max(0.01, (hMag * hMag) / (MU_SUN_KM3_S2 * (1 + eccentricity)) / AU_KM);
  const apoapsisAU = aKm > 0 && eccentricity < 0.999 ? (aKm * (1 + eccentricity)) / AU_KM : Number.POSITIVE_INFINITY;

  // Find closest approach to target along trajectory
  let closestAU = Number.POSITIVE_INFINITY;
  let closestPt = actualAuPts[actualAuPts.length - 1];
  for (let i = 0; i < actualAuPts.length; i++) {
    const frac = i / (actualAuPts.length - 1);
    const tPos =
      frac > 0.99
        ? targetAtArr.posAU
        : getMissionBodyHeliocentricState(input.targetId, input.departureJd + frac * tofDays).posAU;
    const d = vLen(vSub(actualAuPts[i], tPos));
    if (d < closestAU) {
      closestAU = d;
      closestPt = actualAuPts[i];
    }
  }

  const nonKeplerianWarning =
    input.targetId === 'jwst'
      ? 'JWST occupies a halo orbit around Sun–Earth L2 (three-body regime); two-body Lambert intercept is an approximation.'
      : input.targetId === 'iss' || input.targetId === 'hubble'
        ? 'Low-Earth orbit target requires geocentric rendezvous rather than heliocentric two-body transfer.'
        : input.targetId === 'cassini'
          ? 'Cassini mission ended 2017-09-15; clamped to historical Grand Finale epoch at Saturn.'
          : null;

  return {
    originId: input.originId,
    targetId: input.targetId,
    originLabel: origin.label,
    targetLabel: targetAtArr.label,
    departureJd: input.departureJd,
    arrivalJd,
    tofDays,
    hohmann,
    dvDepartureKmS,
    dvArrivalKmS,
    totalDvKmS: dvDepartureKmS + dvArrivalKmS,
    trimMagnitudeKmS,
    currentPhaseAngleDeg,
    phaseErrorDeg,
    periapsisAU,
    apoapsisAU,
    eccentricity,
    closestApproachAU: closestAU,
    closestApproachKm: closestAU * AU_KM,
    lambertConverged: lambert.converged,
    isNear180Deg: lambert.isNear180Deg,
    transferRegime: lambert.regime,
    parabolicTofDays: lambert.parabolicTofDays,
    idealImpulsive: true,
    nonKeplerianWarning,
    modelNote:
      'Ideal impulsive two-body heliocentric estimate (v∞ matching); excludes finite-thrust gravity losses and planetary SOI capture burns.',
    arcScenePoints: actualAuPts.map((pt) => auToSceneTuple(pt, input.scaleMode ?? 'comparison')),
    referenceArcScenePoints: refAuPts.map((pt) => auToSceneTuple(pt, input.scaleMode ?? 'comparison')),
    departureScenePos: auToSceneTuple(origin.posAU, input.scaleMode ?? 'comparison'),
    arrivalTargetScenePos: auToSceneTuple(targetAtArr.posAU, input.scaleMode ?? 'comparison'),
    closestApproachScenePos: auToSceneTuple(closestPt, input.scaleMode ?? 'comparison'),
  };
}

/**
 * Smoothly samples a 3D scene position and forward tangent along the mission transfer arc.
 */
export function sampleMissionArcAtProgress(
  points: ReadonlyArray<[number, number, number]>,
  progress01: number
): { pos: [number, number, number]; forward: [number, number, number] } {
  if (points.length === 0) {
    return { pos: [0, 0, 0], forward: [1, 0, 0] };
  }
  if (points.length === 1) {
    return { pos: points[0], forward: [1, 0, 0] };
  }
  const t = Math.max(0, Math.min(1, progress01));
  const scaled = t * (points.length - 1);
  const idx = Math.min(points.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = points[idx];
  const b = points[idx + 1];
  const pos: [number, number, number] = [
    a[0] + (b[0] - a[0]) * frac,
    a[1] + (b[1] - a[1]) * frac,
    a[2] + (b[2] - a[2]) * frac,
  ];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  return { pos, forward: [dx / len, dy / len, dz / len] };
}
