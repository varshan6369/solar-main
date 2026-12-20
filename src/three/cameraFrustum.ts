import type { ViewMode } from './solarTypes';
import { SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD } from './solarSkyBridge';

export interface DynamicFrustumInput {
  viewMode: ViewMode;
  isWarping: boolean;
  /** Normalized cubic Bezier warp progress [0..1] for smooth entry/exit frustum envelope; defaults to peak (1) when omitted while isWarping. */
  warpProgress?: number;
  /** Normalized [0..1] rapid cosmic scale intensity (scale seek, Cosmic Tour, stage handoff, rapid log zoom). */
  cosmicScaleWarpFactor?: number;
  showNbInSolar: boolean;
  /** Distance from camera to active origin (0,0,0). */
  camDistOrigin: number;
  /** Distance from camera to solarGroup origin (Sun). */
  solarCamDistSun: number;
  /** Distance from camera to current OrbitControls target (or look focus in free cam). */
  focusDist: number;
  /** Safe distance from camera to the closest solid mesh that must not be near-clipped. */
  nearestSolidDist: number;
  /** Whether a specific Solar System body (planet/moon/spacecraft/comet) is locked/selected. */
  hasCloseSelection: boolean;
  /** When player spacecraft rig is active, keep near bounded so the attached hull never near-clips or bloats. */
  spaceshipActive?: boolean;
}

export interface DynamicFrustumResult {
  near: number;
  far: number;
}

const STARFIELD_MIN_FAR = 3600;
export const MAX_SAFE_DEPTH_RATIO = 28_000;
/** Tighter depth-range ceiling during high-warp cosmic transitions for ~3.1 extra bits of 24-bit Z-buffer precision. */
export const WARP_SAFE_DEPTH_RATIO = 3_200;
const FLY_MODE_MAX_NEAR = 1.8;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Enforces the 24-bit depth-buffer precision ceiling `far / near <= depthRatioLimit`
 * across all tiers by lifting `near` up to `safeCeiling` when headroom permits, and
 * capping `far` smoothly when close-up geometry forces a tiny `near`.
 */
function enforceDepthRatio(
  desiredNear: number,
  desiredFar: number,
  minNear: number,
  maxNear: number,
  minFarCap: number,
  spaceshipActive?: boolean,
  depthRatioLimit = MAX_SAFE_DEPTH_RATIO
): DynamicFrustumResult {
  const effMaxNear = spaceshipActive ? Math.min(maxNear, FLY_MODE_MAX_NEAR) : maxNear;
  const effMinNear = Math.min(minNear, effMaxNear);
  const precisionFloor = desiredFar / depthRatioLimit;
  const near = clamp(Math.max(desiredNear, Math.min(precisionFloor, effMaxNear)), effMinNear, effMaxNear);
  const maxSafeFar = Math.max(minFarCap, near * depthRatioLimit);
  const far = Math.max(near * 4, Math.min(desiredFar, maxSafeFar));
  return { near, far };
}

/**
 * Computes continuous dynamic near/far frustum planes to preserve 24-bit WebGL depth-buffer
 * precision across 5+ orders of magnitude of zoom without breaking custom ShaderMaterials
 * (which logarithmicDepthBuffer would mismatch unless every shader writes log gl_FragDepth).
 */
export function computeDynamicCameraFrustum(
  input: DynamicFrustumInput
): DynamicFrustumResult {
  const {
    viewMode,
    isWarping,
    warpProgress,
    cosmicScaleWarpFactor,
    showNbInSolar,
    camDistOrigin,
    solarCamDistSun,
    focusDist,
    nearestSolidDist,
    hasCloseSelection,
    spaceshipActive,
  } = input;

  const clampedWarpU = typeof warpProgress === 'number' ? clamp(warpProgress, 0, 1) : 1;
  const bezierWarpEnvelope = isWarping
    ? typeof warpProgress === 'number'
      ? clampedWarpU <= 0 || clampedWarpU >= 1
        ? 0
        : Math.pow(Math.max(0, Math.sin(Math.PI * clampedWarpU)), 0.45)
      : 1
    : 0;
  const scaleWarpEnvelope = clamp(
    typeof cosmicScaleWarpFactor === 'number' && Number.isFinite(cosmicScaleWarpFactor)
      ? cosmicScaleWarpFactor
      : 0,
    0,
    1
  );
  const warpEnvelope = Math.max(bezierWarpEnvelope, scaleWarpEnvelope);
  const activeDepthRatio =
    MAX_SAFE_DEPTH_RATIO - (MAX_SAFE_DEPTH_RATIO - WARP_SAFE_DEPTH_RATIO) * warpEnvelope;
  const warpNearLift =
    warpEnvelope > 0
      ? clamp(Math.min(focusDist, nearestSolidDist) * 0.055, 0.95, 22.0) * warpEnvelope
      : 0;

  const safeNearCeiling =
    Number.isFinite(nearestSolidDist) && nearestSolidDist > 0
      ? Math.max(0.015, nearestSolidDist * 0.35)
      : 64;

  // 1. Stellar Neighborhood (1 scene unit = 1 ly)
  if (viewMode === 'neighborhood') {
    const restFar = Math.max(4400, camDistOrigin + 2600);
    const warpFar = Math.max(3800, camDistOrigin + 2200);
    const desiredFar = restFar + (warpFar - restFar) * warpEnvelope;
    const refDist = Math.max(0.008, Math.min(focusDist, nearestSolidDist));
    // Continuous ramp from close-up star inspection (0.002..0.06) to deep overview (0.06..6.5)
    const closeNear = clamp(refDist * 0.038, 0.001, 0.065);
    const farNear = clamp(refDist * 0.0085, 0.055, 6.5);
    const blend = smoothstep(refDist, 1.2, 6.5);
    const starSafeCeiling =
      Number.isFinite(nearestSolidDist) && nearestSolidDist > 0
        ? Math.max(0.001, nearestSolidDist * 0.28)
        : 64;
    const desiredNear = Math.max(closeNear + (farNear - closeNear) * blend, warpNearLift);
    return enforceDepthRatio(
      desiredNear,
      desiredFar,
      0.001,
      starSafeCeiling,
      520,
      spaceshipActive,
      activeDepthRatio
    );
  }

  // 2. Solar System with scaled Neighborhood preview (outer Heliosphere zoom-out: 252..SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD)
  if (viewMode === 'solar' && !isWarping && showNbInSolar) {
    // Smoothly expand far from inner Solar range (<=9,600) to 46,000 over 252..520 to prevent depth-precision jumps
    const baseInnerFar = clamp(solarCamDistSun * 5.2 + STARFIELD_MIN_FAR, 4800, 9600);
    const farRamp = smoothstep(solarCamDistSun, 252, 520);
    const restDesiredFar = baseInnerFar + farRamp * (46_000 - baseInnerFar);
    const warpDesiredFar = Math.max(14_000, restDesiredFar * 0.44);
    const desiredFar = restDesiredFar + (warpDesiredFar - restDesiredFar) * scaleWarpEnvelope;

    // Continuous near ramp meeting inner solar smoothly at dist=252..285
    const outerRamp = smoothstep(solarCamDistSun, 252, SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);
    const baseNear = Math.max(4.2 + outerRamp * 16.5, warpNearLift);
    return enforceDepthRatio(
      baseNear,
      desiredFar,
      0.8,
      Math.min(28.0, safeNearCeiling),
      12_000,
      spaceshipActive,
      activeDepthRatio
    );
  }

  // 3. Solar System inner/mid view (and Solar warp frames)
  if (viewMode === 'solar') {
    const restFar = clamp(solarCamDistSun * 5.2 + STARFIELD_MIN_FAR, 4800, 9600);
    const warpFar = clamp(solarCamDistSun * 3.8 + STARFIELD_MIN_FAR, 3800, 6800);
    const desiredFar = restFar + (warpFar - restFar) * warpEnvelope;
    const outerBlend = smoothstep(solarCamDistSun, 120, 260);
    const overviewNear = Math.max(0.08 + outerBlend * 4.12, warpNearLift);
    const closeWeight = hasCloseSelection ? 1 - smoothstep(warpEnvelope, 0, 0.25) : 0;
    if (closeWeight > 0) {
      const closeMaxNear = Math.min(2.2, safeNearCeiling);
      const closeNear = clamp(focusDist * 0.022, 0.008, closeMaxNear);
      const desiredNear = Math.max(overviewNear + (closeNear - overviewNear) * closeWeight, warpNearLift);
      const maxNear = safeNearCeiling + (closeMaxNear - safeNearCeiling) * closeWeight;
      const minNear = 0.03 + (0.008 - 0.03) * closeWeight;
      return enforceDepthRatio(
        desiredNear,
        desiredFar,
        minNear,
        maxNear,
        520,
        spaceshipActive,
        activeDepthRatio
      );
    }
    return enforceDepthRatio(
      overviewNear,
      desiredFar,
      0.03,
      safeNearCeiling,
      520,
      spaceshipActive,
      activeDepthRatio
    );
  }

  // 4. Extragalactic floating-origin tiers (localgroup, virgo, supercluster, cosmicweb, universe)
  if (
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe'
  ) {
    const restFar = Math.max(3800, camDistOrigin + 2400);
    const warpFar = Math.max(3400, camDistOrigin + 2000);
    const desiredFar = restFar + (warpFar - restFar) * warpEnvelope;
    const baseNear = Math.max(clamp(focusDist * 0.02, 0.35, 12.0), warpNearLift);
    return enforceDepthRatio(
      baseNear,
      desiredFar,
      0.2,
      safeNearCeiling,
      520,
      spaceshipActive,
      activeDepthRatio
    );
  }

  // 5. Milky Way, TON 618, and exotic deep-space hero stages
  const restFar = Math.max(4800, camDistOrigin + 2800);
  const warpFar = Math.max(3800, camDistOrigin + 2200);
  const desiredFar = restFar + (warpFar - restFar) * warpEnvelope;
  const desiredNear = Math.max(clamp(focusDist * 0.018, 0.16, 6.0), warpNearLift);
  return enforceDepthRatio(
    desiredNear,
    desiredFar,
    0.08,
    safeNearCeiling,
    520,
    spaceshipActive,
    activeDepthRatio
  );
}

/**
 * Returns true when near or far has changed by more than the relative deadband threshold,
 * preventing unnecessary per-frame projection matrix recomputation.
 */
export function shouldUpdateCameraFrustum(
  currentNear: number,
  currentFar: number,
  next: DynamicFrustumResult,
  relDeadband = 0.08
): boolean {
  const nearDelta = Math.abs(next.near - currentNear) / Math.max(0.015, currentNear);
  const farDelta = Math.abs(next.far - currentFar) / Math.max(100, currentFar);
  return nearDelta > relDeadband || farDelta > relDeadband;
}

export interface PerspectiveCameraLike {
  near: number;
  far: number;
  updateProjectionMatrix: () => void;
}

/**
 * Applies computed dynamic near/far clipping planes to a perspective camera
 * when outside the relative deadband threshold.
 */
export function applyCameraFrustumToPerspective(
  camera: PerspectiveCameraLike,
  next: DynamicFrustumResult,
  relDeadband = 0.08
): boolean {
  if (!shouldUpdateCameraFrustum(camera.near, camera.far, next, relDeadband)) {
    return false;
  }
  camera.near = next.near;
  camera.far = next.far;
  camera.updateProjectionMatrix();
  return true;
}
