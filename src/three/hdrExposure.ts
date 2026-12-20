/**
 * SpaceEngine-Style Camera-Adapted HDR & Physical 1/r² Solar Irradiance Solver
 *
 * Computes per-body solar illumination and camera/iris exposure from true
 * heliocentric distance (AU) so both `1:1` and `Compact` scale modes obey
 * physical inverse-square falloff without breaking scene framing:
 *   - `auto-hdr`: Iris adapts smoothly to the focused body (or camera's
 *     radial AU distance in overview), keeping the active target near balanced
 *     HDR daylight while inner planets shine hotter and outer giants dim
 *     naturally, paired with a calibrated dark-side fill + deep-space IBL.
 *   - `physical-irradiance`: True uncompensated 1/r² solar flux anchored at
 *     1 AU (1361 W/m²), minimal dark-side fill, and high terminator contrast.
 */

import { isMoonId, MOONS_BY_ID, type MoonId } from '../astronomy/planetsData';
import type { ExposureMode } from './solarTypes';

export interface SolarHdrFrameBudget {
  focusDistanceAu: number;
  rendererExposure: number;
  fillIntensity: number;
  envIntensity: number;
  disclosure: string;
}

export interface BodyIrradianceResult {
  physicalFluxRel1Au: number;
  surfaceMultiplier: number;
  atmosphereMultiplier: number;
}

export const AUTO_HDR_FILL_INTENSITY = 0.068;
export const PHYSICAL_FILL_INTENSITY = 0.024;
export const AUTO_HDR_ENV_INTENSITY = 1.28;
export const PHYSICAL_ENV_INTENSITY = 0.55;

export const AUTO_HDR_DISCLOSURE =
  'SpaceEngine-style auto-exposure HDR: camera iris adapts to focal AU over inverse-square 1/r² flux + subtle calibrated dark-side fill';
export const PHYSICAL_DISCLOSURE =
  'True inverse-square solar flux (1/r² anchored at 1 AU = 1361 W/m²) with crisp space terminators';

/**
 * Pure inverse-square heliocentric flux normalized to 1.0 at Earth (1 AU).
 */
export function computePhysicalInverseSquareFlux(distanceAu: number): number {
  const r = Number.isFinite(distanceAu) && distanceAu > 0 ? Math.max(0.12, distanceAu) : 1.0;
  return 1 / (r * r);
}

/**
 * Resolves the active focal heliocentric distance (AU) for iris adaptation.
 * Falls back cleanly from selected planet -> selected moon's parent -> comet
 * -> camera's radial distance from Sun in Solar units (18 units = 1 AU ref).
 */
export function resolveFocusDistanceAu(params: {
  selectedId: string | null;
  latestStates: Record<string, { distanceAU?: number } | undefined>;
  cameraDistSunUnits?: number;
}): number {
  const { selectedId, latestStates, cameraDistSunUnits } = params;
  if (selectedId === 'sun') {
    return 0.35;
  }
  if (selectedId && selectedId in latestStates) {
    const d = latestStates[selectedId]?.distanceAU;
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) return d;
  }
  if (selectedId && Object.prototype.hasOwnProperty.call(MOONS_BY_ID, selectedId) && isMoonId(selectedId as MoonId)) {
    const parentId = MOONS_BY_ID[selectedId as MoonId]?.parentId;
    const d = parentId ? latestStates[parentId]?.distanceAU : undefined;
    if (typeof d === 'number' && Number.isFinite(d) && d > 0) return d;
  }
  if (typeof cameraDistSunUnits === 'number' && Number.isFinite(cameraDistSunUnits) && cameraDistSunUnits > 0) {
    // System overview sits around ~220u (~12.2u = 1 AU visual baseline -> ~1 AU..4.5 AU gentle sweep)
    return Math.min(35, Math.max(0.45, (cameraDistSunUnits / 18) * 0.28));
  }
  return 1.0;
}

/**
 * Computes scene-wide toneMappingExposure, dark-side fill, and IBL levels for
 * the current frame based on exposure mode and focal AU.
 */
export function computeSolarHdrFrameBudget(params: {
  mode: ExposureMode;
  focusDistanceAu: number;
  baseExposure: number;
}): SolarHdrFrameBudget {
  const focusAu = Number.isFinite(params.focusDistanceAu)
    ? Math.max(0.25, Math.min(45, params.focusDistanceAu))
    : 1.0;
  const baseExp = Number.isFinite(params.baseExposure) ? params.baseExposure : 1.02;

  if (params.mode === 'physical-irradiance') {
    // Gentle sensor sensitivity compensation when orbiting deep outer giants,
    // without distorting the real 1/r² relative brightness gradient across worlds.
    const sensorGain = Math.min(1.85, Math.max(0.84, Math.pow(focusAu, 0.32)));
    return {
      focusDistanceAu: focusAu,
      rendererExposure: Math.min(2.05, Math.max(0.78, baseExp * sensorGain)),
      fillIntensity: PHYSICAL_FILL_INTENSITY,
      envIntensity: PHYSICAL_ENV_INTENSITY,
      disclosure: PHYSICAL_DISCLOSURE,
    };
  }

  // Auto HDR: camera iris smoothly compensates across inner/outer zones
  // so focused worlds sit near balanced ACES midtones while off-focus contrast remains crisp.
  const irisCurve = Math.pow(focusAu, 0.14);
  return {
    focusDistanceAu: focusAu,
    rendererExposure: Math.min(1.52, Math.max(0.88, baseExp * irisCurve)),
    fillIntensity: AUTO_HDR_FILL_INTENSITY,
    envIntensity: AUTO_HDR_ENV_INTENSITY,
    disclosure: AUTO_HDR_DISCLOSURE,
  };
}

/**
 * Computes per-planet solar irradiance scale and atmosphere scatter multiplier.
 * In `auto-hdr`, the focused distance maps to 1.00× and off-focus planets scale
 * monotonically by inverse-square distance with ACES-friendly dynamic compression.
 * In `physical-irradiance`, true 1/r² applies directly.
 */
export function computeAdaptedSolarExposure(params: {
  planetDistanceAu: number;
  focusDistanceAu: number;
  mode: ExposureMode;
}): BodyIrradianceResult {
  const physicalFlux = computePhysicalInverseSquareFlux(params.planetDistanceAu);

  if (params.mode === 'physical-irradiance') {
    // Clamped at [0.0025, 7.5] for WebGL HalfFloat stability while retaining >3000× range
    const clampedFlux = Math.min(7.5, Math.max(0.0025, physicalFlux));
    return {
      physicalFluxRel1Au: physicalFlux,
      surfaceMultiplier: clampedFlux,
      atmosphereMultiplier: Math.min(2.8, Math.max(0.14, Math.sqrt(clampedFlux))),
    };
  }

  const focusFlux = computePhysicalInverseSquareFlux(Math.max(0.28, params.focusDistanceAu));
  const relToFocus = physicalFlux / Math.max(1e-6, focusFlux);
  // Power-compressed iris response: exact 1.0 at focal AU; Mercury stays hot (~2.2× when viewing Earth),
  // Neptune dims naturally (~0.24× when viewing Earth) yet lifts to 1.0× when flying to Neptune.
  const adapted = Math.min(2.85, Math.max(0.22, Math.pow(relToFocus, 0.42)));
  return {
    physicalFluxRel1Au: physicalFlux,
    surfaceMultiplier: adapted,
    atmosphereMultiplier: Math.min(1.65, Math.max(0.45, Math.pow(adapted, 0.55))),
  };
}
