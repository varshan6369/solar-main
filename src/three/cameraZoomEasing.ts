import * as THREE from 'three';
import type { ViewMode } from './solarTypes';
import { isExtragalacticView } from './solarTypes';
import {
  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD,
  SOLAR_TO_NB_SCALE,
  SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
} from './solarSkyBridge';

export interface LogZoomState {
  /** Remaining radial delta in natural-log radius space: delta(ln r). */
  pendingLog: number;
  /** Smoothed radial velocity in natural-log units per second: d(ln r)/dt. */
  velocityLog: number;
  /** Timestamp (performance.now ms) of the last cosmic magnitude boundary handoff. */
  lastHandoffAt: number;
  /** Duration (ms) over which post-handoff velocity cushion ramps back to 1.0. */
  cushionDurationMs: number;
}

export interface LogVelocityScaleOptions {
  hasLocalBody?: boolean;
  hasNonSolStellar?: boolean;
}

export interface StepLogZoomParams {
  cameraDistanceUnits: number;
  viewMode: ViewMode;
  dt: number;
  now: number;
  opts?: LogVelocityScaleOptions;
}

export interface StepLogZoomResult {
  stepLog: number;
  appliedZoomRate: number;
  active: boolean;
}

export interface LogTransitionScratch {
  dir: THREE.Vector3;
  targetDir: THREE.Vector3;
  nextTarget: THREE.Vector3;
}

export interface StepLogTransitionParams {
  cameraPosition: THREE.Vector3;
  controlsTarget: THREE.Vector3;
  desiredCamPos: THREE.Vector3;
  desiredTarget: THREE.Vector3;
  cameraDistanceUnits: number;
  dt: number;
  baseRadialLambda?: number;
  baseTargetLambda?: number;
  baseDirLambda?: number;
  minRadius?: number;
  fallbackDir?: THREE.Vector3;
  /** Optional ease-in velocity multiplier (0..1) applied early in a transition for zero-jerk start. */
  easeScale?: number;
  scratch: LogTransitionScratch;
}

const DEFAULT_FALLBACK_DIR = new THREE.Vector3(0.38, 0.36, 0.85).normalize();

export function createLogZoomState(): LogZoomState {
  return {
    pendingLog: 0,
    velocityLog: 0,
    lastHandoffAt: -10_000,
    cushionDurationMs: 0,
  };
}

export function resetLogZoomState(state: LogZoomState): void {
  state.pendingLog = 0;
  state.velocityLog = 0;
}

/**
 * Quintic smootherstep (C2 continuous: zero 1st & 2nd derivatives at endpoints)
 * to eliminate acceleration discontinuities at scale-tier boundaries.
 */
export function smootherstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Spherical linear interpolation (great-circle arc) between two unit direction vectors.
 * Mutates `out` in place with zero heap allocation and guards antipodal (~180 deg) cases
 * so orbiting across a planet or the Sun never dips inward along a straight chord.
 */
export function slerpUnitVectors(
  from: THREE.Vector3,
  to: THREE.Vector3,
  t: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const alpha = THREE.MathUtils.clamp(t, 0, 1);
  const dot = THREE.MathUtils.clamp(from.dot(to), -1, 1);

  // Near-parallel vectors: fast normalized lerp avoids sin(theta) division precision loss
  if (dot > 0.9995) {
    out.lerpVectors(from, to, alpha);
    return out.lengthSq() > 1e-8 ? out.normalize() : out.copy(to);
  }

  // Near-antipodal (~180 deg): build a deterministic perpendicular pivot axis to sweep smoothly
  if (dot < -0.9995) {
    const ax = Math.abs(from.x) < 0.9 ? 1 : 0;
    const ay = Math.abs(from.x) < 0.9 ? 0 : 1;
    // cross(from, refAxis)
    let px = from.y * 0 - from.z * ay;
    let py = from.z * ax - from.x * 0;
    let pz = from.x * ay - from.y * ax;
    const pLen = Math.hypot(px, py, pz) || 1;
    px /= pLen;
    py /= pLen;
    pz /= pLen;
    const angle = Math.PI * alpha;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    out.set(
      from.x * cosA + px * sinA,
      from.y * cosA + py * sinA,
      from.z * cosA + pz * sinA
    );
    return out.normalize();
  }

  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wA = Math.sin((1 - alpha) * theta) / sinTheta;
  const wB = Math.sin(alpha * theta) / sinTheta;
  out.set(
    from.x * wA + to.x * wB,
    from.y * wA + to.y * wB,
    from.z * wA + to.z * wB
  );
  return out.lengthSq() > 1e-8 ? out.normalize() : out.copy(to);
}

/**
 * Computes canonical `cameraDistanceUnits` relative to the active tier's origin.
 * In Solar helical mode `solarGroup` translates through space, so distance is measured
 * relative to `solarGroupPosition` instead of world (0,0,0).
 */
export function getCanonicalCameraDistanceUnits(
  viewMode: ViewMode,
  cameraPosition: THREE.Vector3,
  solarGroupPosition: THREE.Vector3,
  scratchVec: THREE.Vector3
): number {
  const raw =
    viewMode === 'solar'
      ? scratchVec.subVectors(cameraPosition, solarGroupPosition).length()
      : cameraPosition.length();
  return Number.isFinite(raw) ? Math.max(1e-3, raw) : 1.0;
}

/**
 * Continuous logarithmic velocity multiplier scaled by `log10(cameraDistanceUnits)`.
 * Boundary values are matched seamlessly across adjacent cosmic tiers so zoom speed
 * never jumps when crossing between solar, stellar neighborhood, Milky Way, and
 * extragalactic magnitude boundaries:
 *   solar (920 u) == neighborhood (1.84 ly) == 1.28
 *   neighborhood (2200 ly) == milkyway (44 u) == 1.26
 *   milkyway (540 u) == localgroup (18 u) == 1.22
 */
export function computeLogDistanceVelocityScale(
  cameraDistanceUnits: number,
  viewMode: ViewMode,
  opts?: LogVelocityScaleOptions
): number {
  const safeDist = Math.max(0.05, Number.isFinite(cameraDistanceUnits) ? cameraDistanceUnits : 1);
  const logD = Math.log10(safeDist);
  const nbEntryLy = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD / SOLAR_TO_NB_SCALE;

  if (viewMode === 'solar') {
    // 0.45 u (close-up moon/probe) -> 12 u (planet orbit) -> 220 u (outer) -> 920 u (heliopause)
    const closeRamp = smootherstep(Math.log10(0.45), Math.log10(12), logD);
    const midRamp = smootherstep(Math.log10(12), Math.log10(220), logD);
    const outerRamp = smootherstep(
      Math.log10(220),
      Math.log10(SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD),
      logD
    );
    return 0.78 + closeRamp * 0.22 + midRamp * 0.1 + outerRamp * 0.18; // ends at 1.28
  }

  if (viewMode === 'neighborhood') {
    if (opts?.hasLocalBody) {
      return 0.86;
    }
    if (opts?.hasNonSolStellar) {
      return 0.98 + smootherstep(-0.4, 0.9, logD) * 0.2;
    }
    // 1.84 ly -> 120 ly (peak cruising speed 1.52) -> 2200 ly (matches milkyway entry 1.26)
    const rise = smootherstep(Math.log10(nbEntryLy), Math.log10(120), logD);
    const settle = smootherstep(Math.log10(180), Math.log10(2200), logD);
    return 1.28 + rise * 0.24 - settle * 0.26;
  }

  if (viewMode === 'milkyway') {
    // 44 u (1.26) -> 170 u (1.35) -> 540 u (1.22)
    const rise = smootherstep(Math.log10(44), Math.log10(170), logD);
    const settle = smootherstep(Math.log10(190), Math.log10(540), logD);
    return 1.26 + rise * 0.09 - settle * 0.13;
  }

  if (isExtragalacticView(viewMode)) {
    // Smooth arch across Local Group / Virgo / Laniakea / Cosmic Web / Universe matched at 1.22 on every seam
    const midLog =
      viewMode === 'localgroup'
        ? 1.85
        : viewMode === 'virgo'
          ? 1.88
          : viewMode === 'supercluster'
            ? 1.95
            : viewMode === 'cosmicweb'
              ? 2.00
              : 2.05;
    const endLog =
      viewMode === 'localgroup'
        ? 2.51
        : viewMode === 'virgo'
          ? 2.53
          : viewMode === 'supercluster'
            ? 2.59
            : viewMode === 'cosmicweb'
              ? 2.62
              : 2.74;
    const startLog = viewMode === 'localgroup' ? Math.log10(18) : 1.05;
    const rise = smootherstep(startLog, midLog, logD);
    const settle = smootherstep(midLog + 0.05, endLog, logD);
    return 1.22 + rise * 0.12 - settle * 0.12;
  }

  // Deep-space hero views (TON 618, Crab Nebula, Neutron Star, Stephenson 2-18)
  return 0.88 + smootherstep(0.6, 2.6, logD) * 0.32;
}

/**
 * Gently feathers radial zoom speed right as `cameraDistanceUnits` enters a narrow
 * log-distance band approaching a tier handoff threshold in the active travel direction.
 * Prevents single-frame overshoots and boundary oscillation jitter.
 */
export function computeBoundaryProximityFactor(
  cameraDistanceUnits: number,
  viewMode: ViewMode,
  directionSign: number
): number {
  if (directionSign === 0 || !Number.isFinite(cameraDistanceUnits)) return 1.0;
  const d = Math.max(0.05, cameraDistanceUnits);
  const logD = Math.log10(d);
  let prox = 0;

  if (viewMode === 'solar' && directionSign > 0) {
    prox = smootherstep(
      Math.log10(SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 0.78),
      Math.log10(SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.02),
      logD
    );
  } else if (viewMode === 'neighborhood') {
    if (directionSign < 0) {
      prox =
        1 -
        smootherstep(
          Math.log10(NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * 0.85),
          Math.log10(NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * 1.12),
          logD
        );
    } else {
      prox = smootherstep(Math.log10(1600), Math.log10(2320), logD);
    }
  } else if (viewMode === 'milkyway') {
    if (directionSign < 0) {
      prox = 1 - smootherstep(Math.log10(24), Math.log10(48), logD);
    } else {
      prox = smootherstep(Math.log10(410), Math.log10(580), logD);
    }
  } else if (viewMode === 'localgroup') {
    if (directionSign < 0) {
      prox = 1 - smootherstep(Math.log10(9), Math.log10(17), logD);
    } else {
      prox = smootherstep(Math.log10(250), Math.log10(350), logD);
    }
  } else if (viewMode === 'virgo') {
    if (directionSign < 0) {
      prox = 1 - smootherstep(Math.log10(9.5), Math.log10(18), logD);
    } else {
      prox = smootherstep(Math.log10(265), Math.log10(365), logD);
    }
  } else if (viewMode === 'supercluster') {
    if (directionSign < 0) {
      prox = 1 - smootherstep(Math.log10(10), Math.log10(19), logD);
    } else {
      prox = smootherstep(Math.log10(300), Math.log10(410), logD);
    }
  } else if (viewMode === 'cosmicweb') {
    if (directionSign < 0) {
      prox = 1 - smootherstep(Math.log10(11), Math.log10(21), logD);
    } else {
      prox = smootherstep(Math.log10(320), Math.log10(435), logD);
    }
  } else if (viewMode === 'universe' && directionSign < 0) {
    prox = 1 - smootherstep(Math.log10(13), Math.log10(25), logD);
  }

  return 1.0 - prox * 0.3; // feathers smoothly down to 0.70x at the exact seam
}

/**
 * Adds a scroll or zoom-button impulse (in raw natural-log units) scaled by
 * `cameraDistanceUnits` for the active cosmic tier.
 */
export function accumulateLogZoomImpulse(
  state: LogZoomState,
  rawLogDelta: number,
  cameraDistanceUnits: number,
  viewMode: ViewMode,
  maxAbsPending = 0.9,
  opts?: LogVelocityScaleOptions
): void {
  if (!Number.isFinite(rawLogDelta) || Math.abs(rawLogDelta) < 1e-6) return;
  const scale = computeLogDistanceVelocityScale(cameraDistanceUnits, viewMode, opts);
  const scaledDelta = rawLogDelta * scale;

  // If the user reverses scroll direction, damp opposing residual momentum cleanly
  if (state.pendingLog * scaledDelta < 0) {
    state.pendingLog *= 0.25;
    state.velocityLog *= 0.25;
  }

  state.pendingLog = THREE.MathUtils.clamp(
    state.pendingLog + scaledDelta,
    -maxAbsPending,
    maxAbsPending
  );
}

/**
 * Preserves a cushioned fraction of logarithmic zoom momentum across a magnitude
 * boundary handoff instead of abruptly stopping or snapping the camera.
 */
export function attenuateLogZoomAcrossHandoff(
  state: LogZoomState,
  now: number,
  momentumRetention: number,
  cushionDurationMs: number,
  maxPendingAbs = 0.28
): void {
  const retain = THREE.MathUtils.clamp(momentumRetention, 0, 1);
  state.pendingLog = THREE.MathUtils.clamp(
    state.pendingLog * retain,
    -maxPendingAbs,
    maxPendingAbs
  );
  state.velocityLog = THREE.MathUtils.clamp(state.velocityLog * retain, -1.6, 1.6);
  state.lastHandoffAt = now;
  state.cushionDurationMs = Math.max(0, cushionDurationMs);
}

/**
 * Computes a smooth quintic post-handoff cushion multiplier in [0.58, 1.0].
 * Avoids the sudden speed step caused by boolean cooldown timers.
 */
export function computePostHandoffCushion(state: LogZoomState, now: number): number {
  if (state.cushionDurationMs <= 0) return 1.0;
  const elapsed = now - state.lastHandoffAt;
  if (elapsed >= state.cushionDurationMs) return 1.0;
  if (elapsed <= 0) return 0.58;
  return 0.58 + smootherstep(0, state.cushionDurationMs, elapsed) * 0.42;
}

/**
 * Advances the smoothed logarithmic zoom integrator by one frame (`dt` seconds).
 * Uses second-order velocity damping in `ln(r)` space scaled by `cameraDistanceUnits`
 * so notched scroll wheels, high-refresh trackpads, and boundary crossings feel
 * continuous without frame-1 spikes or jitter.
 */
export function stepLogZoomEasing(
  state: LogZoomState,
  params: StepLogZoomParams
): StepLogZoomResult {
  const { cameraDistanceUnits, viewMode, dt, now, opts } = params;
  const safeDt = Math.max(0.001, Math.min(dt, 0.05));

  if (Math.abs(state.pendingLog) < 1e-4 && Math.abs(state.velocityLog) < 1e-3) {
    state.pendingLog = 0;
    state.velocityLog = 0;
    return { stepLog: 0, appliedZoomRate: 0, active: false };
  }

  const directionSign =
    Math.abs(state.pendingLog) >= 1e-4
      ? Math.sign(state.pendingLog)
      : Math.sign(state.velocityLog);

  const velScale = computeLogDistanceVelocityScale(cameraDistanceUnits, viewMode, opts);
  const boundaryFactor = computeBoundaryProximityFactor(
    cameraDistanceUnits,
    viewMode,
    directionSign
  );
  const cushionFactor = computePostHandoffCushion(state, now);

  // Target instantaneous log-velocity proportional to remaining pending log delta
  const responseRate = 8.4 * cushionFactor * boundaryFactor;
  const targetVel = state.pendingLog * responseRate;

  // Smooth acceleration/deceleration eliminates jitter from discrete wheel ticks
  const accelLambda = Math.abs(targetVel) > Math.abs(state.velocityLog) ? 18.0 : 12.5;
  state.velocityLog = THREE.MathUtils.damp(state.velocityLog, targetVel, accelLambda, safeDt);

  // Framerate-consistent per-frame radial log cap scaled by distance & boundary cushion
  const maxRatePerSec = THREE.MathUtils.clamp(
    5.4 * velScale * cushionFactor * boundaryFactor,
    2.2,
    7.8
  );
  const clampedVel = THREE.MathUtils.clamp(state.velocityLog, -maxRatePerSec, maxRatePerSec);
  let stepLog = clampedVel * safeDt;

  // Never overshoot past the remaining pendingLog target
  if (state.pendingLog > 0 && stepLog > state.pendingLog) {
    stepLog = state.pendingLog;
    state.velocityLog *= 0.4;
  } else if (state.pendingLog < 0 && stepLog < state.pendingLog) {
    stepLog = state.pendingLog;
    state.velocityLog *= 0.4;
  }

  state.pendingLog -= stepLog;
  if (Math.abs(state.pendingLog) < 1e-4) {
    state.pendingLog = 0;
    state.velocityLog *= Math.exp(-16 * safeDt);
  }

  return {
    stepLog,
    appliedZoomRate: Math.abs(stepLog) / safeDt,
    active: Math.abs(stepLog) > 1e-6,
  };
}

/**
 * Logarithmic spherical camera transition stepper for orbit-mode fly-tos, presets,
 * Milky Way core/disk/halo zooms, and extragalactic overviews.
 *
 * Interpolates radius in `ln(r)` space with damping scaled by `cameraDistanceUnits`
 * and log-magnitude span `|ln(targetR / curR)|`, using scale-relative arrival
 * tolerances so both close planetary moons and galactic vistas settle cleanly.
 *
 * @returns `true` once the transition has arrived within tolerance.
 */
export function stepLogarithmicCameraTransition(params: StepLogTransitionParams): boolean {
  const {
    cameraPosition,
    controlsTarget,
    desiredCamPos,
    desiredTarget,
    cameraDistanceUnits,
    dt,
    baseRadialLambda = 3.8,
    baseTargetLambda = 5.0,
    baseDirLambda = 4.6,
    minRadius = 0.35,
    fallbackDir = DEFAULT_FALLBACK_DIR,
    easeScale = 1.0,
    scratch,
  } = params;

  const safeDt = Math.max(0.001, Math.min(dt, 0.05));
  const safeEase = THREE.MathUtils.clamp(Number.isFinite(easeScale) ? easeScale : 1.0, 0.12, 1.0);
  const { dir, targetDir, nextTarget } = scratch;

  dir.subVectors(cameraPosition, controlsTarget);
  const curRadius = Math.max(minRadius, dir.length());
  if (dir.lengthSq() < 1e-8) {
    dir.copy(fallbackDir);
  }
  dir.normalize();

  targetDir.subVectors(desiredCamPos, desiredTarget);
  const desiredRadius = Math.max(minRadius, targetDir.length());
  if (targetDir.lengthSq() < 1e-8) {
    targetDir.copy(fallbackDir);
  }
  targetDir.normalize();

  const logCur = Math.log(curRadius);
  const logDes = Math.log(desiredRadius);
  const logSpan = Math.abs(logDes - logCur);

  // Scale easing responsiveness gracefully with current `cameraDistanceUnits` and log span:
  // wider magnitude jumps ease softly at start/end without sluggish galactic creep.
  const distLog = Math.log10(Math.max(0.1, Number.isFinite(cameraDistanceUnits) ? cameraDistanceUnits : curRadius));
  const distScale = 0.92 + smootherstep(0.0, 3.2, distLog) * 0.24;
  const spanScale = 1.0 / (1.0 + Math.min(1.6, logSpan) * 0.14);

  const radialLambda = baseRadialLambda * distScale * spanScale * safeEase;
  const targetLambda = baseTargetLambda * distScale * safeEase;
  const dirLambda = baseDirLambda * distScale * safeEase;

  const targetAlpha = 1 - Math.exp(-targetLambda * safeDt);
  const dirAlpha = 1 - Math.exp(-dirLambda * safeDt);

  nextTarget.copy(controlsTarget).lerp(desiredTarget, targetAlpha);
  slerpUnitVectors(dir, targetDir, dirAlpha, dir);

  const nextLogR = THREE.MathUtils.damp(logCur, logDes, radialLambda, safeDt);
  const nextRadius = Math.exp(nextLogR);

  controlsTarget.copy(nextTarget);
  cameraPosition.copy(controlsTarget).addScaledVector(dir, nextRadius);

  // Relative tolerances prevent snapping at close range and endless drift at galactic range
  const relRadialErr = Math.abs(nextLogR - logDes);
  const targetErr = controlsTarget.distanceTo(desiredTarget);
  const targetTol = Math.max(0.03, desiredRadius * 0.0025);
  const dirAligned = dir.dot(targetDir) > 0.9999;

  if (relRadialErr < 0.0045 && targetErr <= targetTol && dirAligned) {
    controlsTarget.copy(desiredTarget);
    cameraPosition.copy(desiredCamPos);
    return true;
  }

  return false;
}
