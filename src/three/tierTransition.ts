import type { ExtragalacticTier } from '../astronomy/extragalacticCatalog';
import type { ViewMode } from './solarTypes';

export type TierTransitionDirection = 'in' | 'out' | 'lateral' | 'same';
export type TierTransitionKind = 'solar-bridge' | 'ladder-handoff' | 'direct-jump';

export const TIER_LADDER_ORDER: readonly ViewMode[] = [
  'solar',
  'neighborhood',
  'milkyway',
  'localgroup',
  'virgo',
  'supercluster',
  'cosmicweb',
  'universe',
] as const;

const EXTRAGALACTIC_TIER_SET: ReadonlySet<string> = new Set<ExtragalacticTier>([
  'localgroup',
  'virgo',
  'supercluster',
  'cosmicweb',
  'universe',
]);

export const TIER_TRANSITION_DURATIONS_MS: Readonly<Record<TierTransitionKind, number>> = {
  'solar-bridge': 380,
  'ladder-handoff': 680,
  'direct-jump': 760,
};

export interface TierTransitionState {
  active: boolean;
  from: ViewMode;
  to: ViewMode;
  direction: TierTransitionDirection;
  kind: TierTransitionKind;
  startedAtMs: number;
  durationMs: number;
  reducedMotion: boolean;
}

export interface TierTransitionSample {
  active: boolean;
  progress: number;
  eased: number;
  from: ViewMode;
  to: ViewMode;
  direction: TierTransitionDirection;
  kind: TierTransitionKind;
  /** Outgoing tier opacity multiplier (1 -> 0) for dual-tier crossfades. */
  outAlpha: number;
  /** Incoming tier opacity multiplier (0 -> 1) for dual-tier crossfades. */
  inAlpha: number;
  /** Subtle optical dissolve veil intensity (0..1) for non-overlapping tier swaps. */
  veilAlpha: number;
  /** Uniform scale multiplier for outgoing tier (depth zoom continuity). */
  zoomScaleFrom: number;
  /** Uniform scale multiplier for incoming tier (depth zoom continuity). */
  zoomScaleTo: number;
  /** Radial lens zoom-blur strength (0..1) for the GPU ShaderPass. */
  radialStrength: number;
  /** Subtle exposure pulse (-0.18..+0.08) keeping cuts seamless on HDR displays. */
  exposurePulse: number;
  /** True once a direct jump has passed its dissolve midpoint and roots may swap cleanly. */
  pastMidpoint: boolean;
}

/** Quintic smootherstep (C2 continuous: zero velocity & acceleration jerk at endpoints). */
export function quinticSmooth(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const raw = (x - edge0) / (edge1 - edge0);
  const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function isExtragalacticTierName(mode: string | null | undefined): mode is ExtragalacticTier {
  return typeof mode === 'string' && EXTRAGALACTIC_TIER_SET.has(mode);
}

export function resolveTierTransitionDirection(
  from: ViewMode,
  to: ViewMode
): TierTransitionDirection {
  if (from === to) return 'same';
  const fi = TIER_LADDER_ORDER.indexOf(from);
  const ti = TIER_LADDER_ORDER.indexOf(to);
  if (fi === -1 || ti === -1) return 'lateral';
  return ti > fi ? 'out' : 'in';
}

export function classifyTierTransitionKind(
  from: ViewMode,
  to: ViewMode,
  isDirectJump = false
): TierTransitionKind {
  if (
    (from === 'solar' && to === 'neighborhood') ||
    (from === 'neighborhood' && to === 'solar')
  ) {
    return 'solar-bridge';
  }
  if (isDirectJump) return 'direct-jump';
  const fi = TIER_LADDER_ORDER.indexOf(from);
  const ti = TIER_LADDER_ORDER.indexOf(to);
  if (fi !== -1 && ti !== -1 && Math.abs(fi - ti) === 1) {
    return 'ladder-handoff';
  }
  return 'direct-jump';
}

/** True when both tiers live in `extragalacticModels.ts` and can be crossfaded simultaneously. */
export function canDualCrossfadeExtragalactic(from: ViewMode, to: ViewMode): boolean {
  return from !== to && isExtragalacticTierName(from) && isExtragalacticTierName(to);
}

export function createTierTransitionState(): TierTransitionState {
  return {
    active: false,
    from: 'solar',
    to: 'solar',
    direction: 'same',
    kind: 'ladder-handoff',
    startedAtMs: 0,
    durationMs: TIER_TRANSITION_DURATIONS_MS['ladder-handoff'],
    reducedMotion: false,
  };
}

export function beginTierTransition(
  state: TierTransitionState,
  from: ViewMode,
  to: ViewMode,
  kind: TierTransitionKind,
  nowMs: number,
  reducedMotion = false
): TierTransitionState {
  state.from = from;
  state.to = to;
  state.direction = resolveTierTransitionDirection(from, to);
  state.kind = kind;
  state.startedAtMs = nowMs;
  state.reducedMotion = reducedMotion;
  const baseDur = TIER_TRANSITION_DURATIONS_MS[kind];
  state.durationMs = reducedMotion ? Math.min(220, Math.round(baseDur * 0.4)) : baseDur;
  state.active = from !== to;
  return state;
}

const INACTIVE_SAMPLE: TierTransitionSample = {
  active: false,
  progress: 1,
  eased: 1,
  from: 'solar',
  to: 'solar',
  direction: 'same',
  kind: 'ladder-handoff',
  outAlpha: 0,
  inAlpha: 1,
  veilAlpha: 0,
  zoomScaleFrom: 1,
  zoomScaleTo: 1,
  radialStrength: 0,
  exposurePulse: 0,
  pastMidpoint: true,
};

/**
 * Samples the active transition with zero heap allocations when inactive,
 * producing C2-continuous opacity, depth-zoom scale, and optical veil envelopes.
 */
export function sampleTierTransition(
  state: TierTransitionState,
  nowMs: number,
  out?: TierTransitionSample
): TierTransitionSample {
  if (!state.active) {
    if (out) {
      out.active = false;
      out.progress = 1;
      out.eased = 1;
      out.from = state.from;
      out.to = state.to;
      out.direction = state.direction;
      out.kind = state.kind;
      out.outAlpha = 0;
      out.inAlpha = 1;
      out.veilAlpha = 0;
      out.zoomScaleFrom = 1;
      out.zoomScaleTo = 1;
      out.radialStrength = 0;
      out.exposurePulse = 0;
      out.pastMidpoint = true;
      return out;
    }
    return INACTIVE_SAMPLE;
  }

  const dur = Math.max(1, state.durationMs);
  const rawP = (nowMs - state.startedAtMs) / dur;
  const p = rawP <= 0 ? 0 : rawP >= 1 ? 1 : rawP;
  if (p >= 1) {
    state.active = false;
  }

  const eased = quinticSmooth(0, 1, p);
  const dualEg = canDualCrossfadeExtragalactic(state.from, state.to);

  // Overlapping S-curve crossfade: at p = 0.5 both layers contribute strongly so screen never goes black
  const outAlpha = p >= 1 ? 0 : 1 - quinticSmooth(0.16, 0.90, p);
  const inAlpha = p >= 1 ? 1 : quinticSmooth(0.0, 0.74, p);

  // Depth-consistent zoom scale: outgoing shrinks away on zoom-out or expands past camera on zoom-in
  let zoomScaleFrom = 1;
  let zoomScaleTo = 1;
  if (!state.reducedMotion && p < 1) {
    if (state.direction === 'out') {
      zoomScaleFrom = 1 - eased * 0.56; // 1.00 -> 0.44
      zoomScaleTo = 1.58 - eased * 0.58; // 1.58 -> 1.00
    } else if (state.direction === 'in') {
      zoomScaleFrom = 1 + eased * 0.88; // 1.00 -> 1.88
      zoomScaleTo = 0.46 + eased * 0.54; // 0.46 -> 1.00
    } else {
      zoomScaleFrom = 1 - eased * 0.14;
      zoomScaleTo = 1.12 - eased * 0.12;
    }
  }

  // Smooth bell envelope for dual crossfade & radial lens blur
  const bellIn = quinticSmooth(0.0, 0.38, p);
  const bellOut = 1 - quinticSmooth(0.40, 1.0, p);
  const bell = p >= 1 ? 0 : bellIn * bellOut;

  // Immediate masked arrival decay for non-overlapping stage switches so frame 0 hides the root swap
  // cleanly and smoothly reveals the incoming world as the camera glides to rest.
  const arrivalDecay = p >= 1 ? 0 : 1 - quinticSmooth(0.06, 1.0, p);

  let veilAlpha = 0;
  let radialStrength = 0;
  let exposurePulse = 0;

  if (state.kind === 'solar-bridge') {
    // Solar <-> Neighborhood shares continuous coordinates: NEVER dim or veil the sky!
    veilAlpha = 0;
    radialStrength = state.reducedMotion ? 0 : bell * 0.08;
    exposurePulse = 0;
  } else if (dualEg) {
    // Dual-tier GPU crossfade already blends both 3D worlds seamlessly — keep veil completely off
    veilAlpha = 0;
    radialStrength = state.reducedMotion ? 0 : bell * 0.24;
    exposurePulse = state.reducedMotion ? 0 : bell * 0.05;
  } else if (state.kind === 'ladder-handoff') {
    // Non-overlapping adjacent boundary (e.g., Neighborhood <-> Milky Way, Milky Way <-> Local Group)
    veilAlpha = state.reducedMotion ? arrivalDecay * 0.42 : arrivalDecay * 0.62;
    radialStrength = state.reducedMotion ? 0 : arrivalDecay * 0.48;
    exposurePulse = state.reducedMotion ? 0 : arrivalDecay * -0.10;
  } else {
    // Direct multi-tier jump (e.g., Solar -> Cosmic Web): smooth cinematic arrival dissolve
    veilAlpha = state.reducedMotion ? arrivalDecay * 0.56 : arrivalDecay * 0.78;
    radialStrength = state.reducedMotion ? 0 : arrivalDecay * 0.64;
    exposurePulse = state.reducedMotion ? 0 : arrivalDecay * -0.14;
  }

  const target: TierTransitionSample = out ?? {
    active: p < 1,
    progress: p,
    eased,
    from: state.from,
    to: state.to,
    direction: state.direction,
    kind: state.kind,
    outAlpha,
    inAlpha,
    veilAlpha,
    zoomScaleFrom,
    zoomScaleTo,
    radialStrength,
    exposurePulse,
    pastMidpoint: p >= 0.44,
  };

  target.active = p < 1;
  target.progress = p;
  target.eased = eased;
  target.from = state.from;
  target.to = state.to;
  target.direction = state.direction;
  target.kind = state.kind;
  target.outAlpha = outAlpha;
  target.inAlpha = inAlpha;
  target.veilAlpha = veilAlpha;
  target.zoomScaleFrom = zoomScaleFrom;
  target.zoomScaleTo = zoomScaleTo;
  target.radialStrength = radialStrength;
  target.exposurePulse = exposurePulse;
  target.pastMidpoint = p >= 0.44;
  return target;
}

/**
 * Shared optical transition pulse read by `composerPipeline.ts` ShaderPass on every GPU frame
 * without touching frozen `simulationTick.ts`.
 */
export interface SharedOpticalTransitionState {
  radialStrength: number;
  exposurePulse: number;
  veilAlpha: number;
  directionSign: number; // +1 zoom out, -1 zoom in, 0 lateral
}

const SHARED_OPTICAL_STATE: SharedOpticalTransitionState = {
  radialStrength: 0,
  exposurePulse: 0,
  veilAlpha: 0,
  directionSign: 0,
};

export function setSharedOpticalTransition(
  sample: Pick<TierTransitionSample, 'active' | 'radialStrength' | 'exposurePulse' | 'veilAlpha' | 'direction'>
): void {
  if (!sample.active) {
    SHARED_OPTICAL_STATE.radialStrength = 0;
    SHARED_OPTICAL_STATE.exposurePulse = 0;
    SHARED_OPTICAL_STATE.veilAlpha = 0;
    SHARED_OPTICAL_STATE.directionSign = 0;
    return;
  }
  SHARED_OPTICAL_STATE.radialStrength = sample.radialStrength;
  SHARED_OPTICAL_STATE.exposurePulse = sample.exposurePulse;
  SHARED_OPTICAL_STATE.veilAlpha = sample.veilAlpha;
  SHARED_OPTICAL_STATE.directionSign =
    sample.direction === 'out' ? 1 : sample.direction === 'in' ? -1 : 0;
}

export function getSharedOpticalTransition(): Readonly<SharedOpticalTransitionState> {
  return SHARED_OPTICAL_STATE;
}

export function resetSharedOpticalTransition(): void {
  SHARED_OPTICAL_STATE.radialStrength = 0;
  SHARED_OPTICAL_STATE.exposurePulse = 0;
  SHARED_OPTICAL_STATE.veilAlpha = 0;
  SHARED_OPTICAL_STATE.directionSign = 0;
}
