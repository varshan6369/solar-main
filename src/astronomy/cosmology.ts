/**
 * Exact Planck 2018 Flat ΛCDM Dual-Integral Cosmology, Visibility Windows & Scale Ruler Math.
 *
 * `viewSpanLy` throughout this module is the horizontal **frame width** in light-years
 * projected at the camera target plane (u = log10(viewSpanLy)).
 *
 * Separates physically distinct flat ΛCDM integrals — NEVER conflate them:
 *  - Comoving radial distance (3D placement ONLY):
 *      D_C(z) = (c / H0) * ∫_0^z dz' / E(z')
 *  - Lookback / light-travel time (inspector light-travel row ONLY):
 *      t_L(z) = (1 / H0) * ∫_0^z dz' / ((1 + z') * E(z'))
 *  - Luminosity distance (flux distance — NOT a placement):
 *      D_L(z) = (1 + z) * D_C(z)
 *  - Angular diameter distance:
 *      D_A(z) = D_C(z) / (1 + z)
 *
 * where E(z') = sqrt(Ω_r (1+z')^4 + Ω_m (1+z')^3 + Ω_Λ),
 * Ω_γ = 2.47e-5 / h^2 = 5.4372e-5 at h = 0.674,
 * Ω_r = Ω_γ * (1 + 0.2271 * 3.046) = 9.1984e-5 ≈ 9.20e-5.
 */

import { AU_KM, AU_METERS, LY_METERS } from './floatingOrigin';

export const PLANCK2018_H0_KM_S_MPC = 67.4;
export const PLANCK2018_H = PLANCK2018_H0_KM_S_MPC / 100;
export const PLANCK2018_OMEGA_M = 0.315;
export const PLANCK2018_OMEGA_LAMBDA = 0.685;
export const PLANCK2018_OMEGA_GAMMA = 2.47e-5 / (PLANCK2018_H * PLANCK2018_H); // 5.4372e-5
export const PLANCK2018_OMEGA_R = 9.2e-5; // Ω_γ * (1 + 0.2271 * 3.046) = 9.1984e-5
export const C_KM_S = 299_792.458;
export const MPC_TO_GLY = 3.261563777e-3;
export const SEC_PER_GYR = 365.25 * 86_400 * 1e9;
export const KM_PER_MPC = 3.0856775814913673e19;
export const KM_PER_LY = LY_METERS / 1000;

/** Solar System frozen camera clamp boundary: controls.maxDistance (4200) / TRUE_AU_SCENE_UNITS (18.0) */
export const SOLAR_CLAMP_HANDOFF_AU = 4200 / 18.0; // 233.333... AU
export const SOLAR_CLAMP_HANDOFF_LY = (SOLAR_CLAMP_HANDOFF_AU * AU_METERS) / LY_METERS; // ~0.00369 ly

/** Scattered disc / inner Oort tick at 100 000 000 000 km (~668.46 AU, ~0.01057 ly) — NOT outer Oort! */
export const SCATTERED_DISC_100B_KM_AU = 100e9 / AU_KM; // 668.46 AU
export const SCATTERED_DISC_100B_KM_LY = 100e9 / KM_PER_LY; // 0.01057 ly

/** Approximate true outer Oort cloud boundary (~100,000 AU ≈ 1.581 ly). */
export const OUTER_OORT_AU = 100_000;
export const OUTER_OORT_LY = (OUTER_OORT_AU * AU_METERS) / LY_METERS; // ~1.581 ly

/** Redshift of CMB last scattering surface (Planck 2018). */
export const CMB_RECOMBINATION_Z = 1089.8;

/**
 * Exact flat ΛCDM expansion rate E(z) = H(z)/H0 including radiation density Ω_r = 9.20e-5.
 */
export function flatLambdaCdmE(
  z: number,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  const opz = 1 + Math.max(0, z);
  const opz2 = opz * opz;
  return Math.sqrt(Math.max(1e-30, omegaR * opz2 * opz2 + omegaM * opz2 * opz + omegaLambda));
}

function integrateLogOpz(
  z: number,
  integrand: (opz: number, eVal: number) => number,
  steps = 1024,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  const safeZ = Math.max(0, z);
  if (safeZ === 0) return 0;
  const n = steps % 2 === 0 ? steps : steps + 1;
  const uMax = Math.log(1 + safeZ);
  const h = uMax / n;

  const evalAtU = (u: number) => {
    const opz = Math.exp(u);
    const eVal = flatLambdaCdmE(opz - 1, omegaM, omegaLambda, omegaR);
    return integrand(opz, eVal);
  };

  let sum = evalAtU(0) + evalAtU(uMax);
  for (let i = 1; i < n; i++) {
    sum += (i % 2 === 0 ? 2 : 4) * evalAtU(i * h);
  }
  return (h / 3) * sum;
}

/** Flat ΛCDM comoving radial distance D_C(z) in Gly (3D placement ONLY). */
export function comovingGly(
  z: number,
  h0 = PLANCK2018_H0_KM_S_MPC,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  if (!(z > 0)) return 0;
  const integral = integrateLogOpz(z, (opz, eVal) => opz / eVal, 1024, omegaM, omegaLambda, omegaR);
  return (C_KM_S / h0) * integral * MPC_TO_GLY;
}

/** Flat ΛCDM lookback / light-travel time t_L(z) in Gyr (inspector light-travel row ONLY). */
export function lookbackGyr(
  z: number,
  h0 = PLANCK2018_H0_KM_S_MPC,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  if (!(z > 0)) return 0;
  const h0PerGyr = (h0 / KM_PER_MPC) * SEC_PER_GYR;
  const integral = integrateLogOpz(z, (_opz, eVal) => 1 / eVal, 1024, omegaM, omegaLambda, omegaR);
  return integral / h0PerGyr;
}

/** Flat ΛCDM luminosity distance D_L(z) = (1 + z) D_C(z) in Gly (flux distance — NOT a placement). */
export function luminosityGly(
  z: number,
  h0 = PLANCK2018_H0_KM_S_MPC,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  return (1 + Math.max(0, z)) * comovingGly(z, h0, omegaM, omegaLambda, omegaR);
}

/** Flat ΛCDM angular diameter distance D_A(z) = D_C(z) / (1 + z) in Gly. */
export function angularDiameterGly(
  z: number,
  h0 = PLANCK2018_H0_KM_S_MPC,
  omegaM = PLANCK2018_OMEGA_M,
  omegaLambda = PLANCK2018_OMEGA_LAMBDA,
  omegaR = PLANCK2018_OMEGA_R
): number {
  return comovingGly(z, h0, omegaM, omegaLambda, omegaR) / (1 + Math.max(0, z));
}

/** Exact flat ΛCDM CMB recombination shell radius (z = 1089.8): ~45.219 Gly (diameter ~90.44 Gly). */
export const OBSERVABLE_CMB_RADIUS_GLY = comovingGly(CMB_RECOMBINATION_Z);

/** Outer observable particle horizon envelope radius: ~46.5 Gly (diameter ~93.0 Gly). */
export const OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY = 46.5;

/** Full outer-universe ruler span in decades: 0.00369 ly (233.3 AU clamp) -> 100 Gly (1e11 ly). */
export const RULER_MIN_LY = SOLAR_CLAMP_HANDOFF_LY;
export const RULER_MAX_LY = 1e11;
export const RULER_SPAN_DECADES_FROM_CLAMP = Math.log10(RULER_MAX_LY / RULER_MIN_LY); // ~13.43 decades
export const RULER_SPAN_DECADES_FROM_001_LY = Math.log10(RULER_MAX_LY / 0.01); // 13.00 decades

/** Unit switch threshold matching the reference video (0.15 ly flips km -> light-years). */
export const RULER_UNIT_SWITCH_LY = 0.15;

/**
 * Sun ownership contract between frozen Solar renderer and outer-universe engine.
 * Mechanism: **tier-visibility occlusion** (because frozen `simulationTick.ts:1651`
 * exposes no opacity hook on the Solar Sun mesh; outer Sun renders ONLY once
 * `solarGroup.visible === false` at u > -2.20).
 */
export const SUN_OWNERSHIP_CONTRACT = {
  mechanism: 'tier-visibility-occlusion' as const,
  solarOwnsBelowU: -2.6,
  outerOwnsAboveU: -2.2,
  sourceLineRef: 'src/three/simulationTick.ts:1651 (solarGroup.visible)',
};

export interface VisibilityWindow {
  id: string;
  lo: number; // log10(viewSpanLy) where viewSpanLy is horizontal frame width
  hi: number;
  feather: number;
}

/**
 * 13 overlapping visibility windows in u = log10(viewSpanLy) (frame width, feather = 0.5).
 * Every adjacent pair overlaps by >= 0.40 decades so zooming never snaps.
 */
export const COSMIC_VISIBILITY_WINDOWS: readonly VisibilityWindow[] = [
  { id: 'solarHalo', lo: -2.6, hi: 0.3, feather: 0.5 },
  { id: 'oortBridge', lo: -2.2, hi: 0.6, feather: 0.5 },
  { id: 'licWisps', lo: -0.3, hi: 1.6, feather: 0.5 },
  { id: 'localBubble', lo: 0.9, hi: 2.7, feather: 0.5 },
  { id: 'hiiKnots', lo: 2.0, hi: 3.5, feather: 0.5 },
  { id: 'spiralArms', lo: 2.7, hi: 4.7, feather: 0.5 },
  { id: 'mwDisk', lo: 4.0, hi: 5.6, feather: 0.5 },
  { id: 'satellites', lo: 4.5, hi: 5.9, feather: 0.5 },
  { id: 'localGroup', lo: 5.5, hi: 7.0, feather: 0.5 },
  { id: 'nearbyGroups', lo: 6.5, hi: 8.1, feather: 0.5 },
  { id: 'laniakea', lo: 7.5, hi: 9.3, feather: 0.5 },
  { id: 'cosmicWeb', lo: 8.7, hi: 10.5, feather: 0.5 },
  { id: 'cmbShell', lo: 10.1, hi: 11.05, feather: 0.5 },
];

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Evaluates feathered [0..1] opacity for a layer window at log10(viewSpanLy). */
export function evaluateLayerOpacity(window: VisibilityWindow, log10FrameWidthLy: number): number {
  const fadeIn = smooth01((log10FrameWidthLy - window.lo) / window.feather);
  const fadeOut = 1 - smooth01((log10FrameWidthLy - (window.hi - window.feather)) / window.feather);
  return fadeIn * fadeOut;
}

/** Formats integer values with narrow spaces matching the video ruler style: "10 000 000". */
export function formatSpaceGroupedInt(value: number): string {
  const s = String(Math.round(value));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Computes the largest power of 10 whose projected screen width sits comfortably
 * inside `[minArrowPx, maxArrowPx]`, using `viewSpanLy` as the horizontal **frame width** in ly.
 */
export function computeMetricScaleRuler(
  viewSpanLy: number,
  viewportWidthPx: number,
  minArrowPx = 48,
  maxArrowPx = 480
): {
  label: string;
  unit: 'kilometres' | 'light-years';
  valueInUnit: number;
  arrowWidthPx: number;
} {
  const safeSpanLy = Math.max(1e-7, Number.isFinite(viewSpanLy) ? viewSpanLy : 1);
  const safeWidthPx = Math.max(320, viewportWidthPx);
  const useLightYears = safeSpanLy >= RULER_UNIT_SWITCH_LY;
  const unit: 'kilometres' | 'light-years' = useLightYears ? 'light-years' : 'kilometres';
  const totalViewInUnit = useLightYears ? safeSpanLy : safeSpanLy * KM_PER_LY;
  const pxPerUnit = safeWidthPx / totalViewInUnit;

  const targetPx = Math.sqrt(minArrowPx * maxArrowPx);
  const idealValue = targetPx / Math.max(1e-30, pxPerUnit);
  const baseExp = Math.floor(Math.log10(Math.max(1e-6, idealValue)));
  let bestExp = baseExp;
  let bestScore = Infinity;

  for (let exp = baseExp - 1; exp <= baseExp + 2; exp++) {
    const val = Math.pow(10, exp);
    const px = val * pxPerUnit;
    const inBounds = px >= minArrowPx && px <= maxArrowPx;
    const score = (inBounds ? 0 : 1000) + Math.abs(Math.log(Math.max(1e-6, px) / targetPx));
    if (score < bestScore) {
      bestScore = score;
      bestExp = exp;
    }
  }

  const valueInUnit = Math.pow(10, bestExp);
  const arrowWidthPx = Math.max(48, Math.min(safeWidthPx * 0.72, valueInUnit * pxPerUnit));
  const formattedVal =
    bestExp >= 0 ? formatSpaceGroupedInt(valueInUnit) : valueInUnit.toFixed(Math.abs(bestExp));
  const unitLabel = valueInUnit === 1 ? (useLightYears ? 'light-year' : 'kilometre') : unit;

  return {
    label: `${formattedVal} ${unitLabel}`,
    unit,
    valueInUnit,
    arrowWidthPx,
  };
}
