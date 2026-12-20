import type * as THREE from 'three';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low' | 'minimal';
export type QualityOverride = 'auto' | QualityTier;
export type GpuQualityTier = 'high' | 'low-power' | 'fallback';

export const QUALITY_TIER_ORDER: readonly QualityTier[] = [
  'ultra',
  'high',
  'medium',
  'low',
  'minimal',
];

export interface QualityTierKnobs {
  tier: QualityTier;
  label: string;
  renderScale: number;
  msaaSamples: number;
  bloomResolutionScale: number;
  textureMaxSize: number;
  starMagnitudeLimit: number;
  asteroidInstanceCount: number;
  kuiperInstanceCount: number;
  starfieldCount: number;
  terrainTileCacheSize: number;
  atmospherePrimarySteps: number;
  atmosphereSecondarySteps: number;
  labelCount: number;
  shadowMapSize: number;
  cosmicWebMultiplier: number;
}

export const QUALITY_TIER_KNOBS: Record<QualityTier, QualityTierKnobs> = {
  ultra: {
    tier: 'ultra',
    label: 'Ultra',
    renderScale: 1.0,
    msaaSamples: 4,
    bloomResolutionScale: 0.5,
    textureMaxSize: 4096,
    starMagnitudeLimit: 8.5,
    asteroidInstanceCount: 2400,
    kuiperInstanceCount: 900,
    starfieldCount: 38_000,
    terrainTileCacheSize: 64,
    atmospherePrimarySteps: 16,
    atmosphereSecondarySteps: 8,
    labelCount: 28,
    shadowMapSize: 2048,
    cosmicWebMultiplier: 1.0,
  },
  high: {
    tier: 'high',
    label: 'High',
    renderScale: 1.0,
    msaaSamples: 4,
    bloomResolutionScale: 0.5,
    textureMaxSize: 2048,
    starMagnitudeLimit: 7.2,
    asteroidInstanceCount: 1800,
    kuiperInstanceCount: 700,
    starfieldCount: 28_000,
    terrainTileCacheSize: 48,
    atmospherePrimarySteps: 16,
    atmosphereSecondarySteps: 8,
    labelCount: 22,
    shadowMapSize: 2048,
    cosmicWebMultiplier: 0.85,
  },
  medium: {
    tier: 'medium',
    label: 'Medium',
    renderScale: 0.9,
    msaaSamples: 2,
    bloomResolutionScale: 0.4,
    textureMaxSize: 2048,
    starMagnitudeLimit: 6.5,
    asteroidInstanceCount: 1200,
    kuiperInstanceCount: 480,
    starfieldCount: 20_000,
    terrainTileCacheSize: 32,
    atmospherePrimarySteps: 10,
    atmosphereSecondarySteps: 5,
    labelCount: 16,
    shadowMapSize: 1024,
    cosmicWebMultiplier: 0.65,
  },
  low: {
    tier: 'low',
    label: 'Low',
    renderScale: 0.78,
    msaaSamples: 0,
    bloomResolutionScale: 0.3,
    textureMaxSize: 1024,
    starMagnitudeLimit: 5.8,
    asteroidInstanceCount: 720,
    kuiperInstanceCount: 280,
    starfieldCount: 12_000,
    terrainTileCacheSize: 16,
    atmospherePrimarySteps: 6,
    atmosphereSecondarySteps: 3,
    labelCount: 12,
    shadowMapSize: 0,
    cosmicWebMultiplier: 0.45,
  },
  minimal: {
    tier: 'minimal',
    label: 'Minimal',
    renderScale: 0.6,
    msaaSamples: 0,
    bloomResolutionScale: 0,
    textureMaxSize: 512,
    starMagnitudeLimit: 5.0,
    asteroidInstanceCount: 360,
    kuiperInstanceCount: 140,
    starfieldCount: 6_000,
    terrainTileCacheSize: 8,
    atmospherePrimarySteps: 4,
    atmosphereSecondarySteps: 2,
    labelCount: 8,
    shadowMapSize: 0,
    cosmicWebMultiplier: 0.3,
  },
};

export function toLegacyGpuTier(tier: QualityTier | GpuQualityTier): GpuQualityTier {
  if (tier === 'high' || tier === 'low-power' || tier === 'fallback') return tier;
  if (tier === 'ultra') return 'high';
  if (tier === 'medium' || tier === 'low') return 'low-power';
  return 'fallback';
}

export function fromLegacyGpuTier(tier: QualityTier | GpuQualityTier): QualityTier {
  if (tier === 'ultra' || tier === 'high' || tier === 'medium' || tier === 'low' || tier === 'minimal') {
    return tier;
  }
  return tier === 'low-power' ? 'medium' : 'minimal';
}

export function getQualityKnobs(
  tier: QualityTier | GpuQualityTier,
  renderScaleOverride?: number
): QualityTierKnobs {
  const canonical = fromLegacyGpuTier(tier);
  const base = QUALITY_TIER_KNOBS[canonical];
  if (typeof renderScaleOverride === 'number' && Number.isFinite(renderScaleOverride)) {
    return {
      ...base,
      renderScale: Math.max(MIN_RENDER_SCALE, Math.min(base.renderScale, renderScaleOverride)),
    };
  }
  return base;
}

export const FALLBACK_COOLDOWN_MS = 10_000;
export const RENDER_SCALE_STEP_COOLDOWN_MS = 1_200;
export const MIN_RENDER_SCALE = 0.6;
export const RENDER_SCALE_STEP_DOWN = 0.14;
export const FRAME_EMA_TARGET_MS = 17.5;
export const FRAME_P95_TARGET_MS = 20.0;
export const STEP_UP_MAX_P95_MS = 18.0;
export const STEP_UP_MAX_FRAME_MS = 25.0;
export const STEP_DOWN_HIGH_EMA_MS = 23.5;
export const STEP_DOWN_LOW_EMA_MS = 31.0;

export const QUALITY_OVERRIDE_STORAGE_KEY = 'helios.qualityOverride.v1';
export const QUALITY_PROFILE_STORAGE_KEY = 'helios.hardwareQualityProfile.v1';
export const PROBE_MAX_DURATION_MS = 1_400;

export interface HardwareProbeSignals {
  webgl2Supported: boolean;
  maxTextureSize: number;
  maxRenderbufferSize: number;
  maxSamples: number;
  maxAnisotropy: number;
  hasFloatRenderTargets: boolean;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  rendererHint: string;
  prefersReducedMotion: boolean;
  saveData: boolean;
  gpuProbeMs?: number | null;
  usedTimerQuery?: boolean;
}

export interface StartupGpuProbeResult {
  probeMs: number;
  rendererHint: string;
  isSoftware: boolean;
  tier: GpuQualityTier;
  qualityTier: QualityTier;
  knobs: QualityTierKnobs;
  signals: HardwareProbeSignals;
  hardwareSignature: string;
  fromCache: boolean;
}

export interface FrameBudgetSnapshot {
  cpu: {
    atmosphere: number;
    relief: number;
    ibl: number;
    missions: number;
    sync: number;
  };
  frameMs: number;
  frameMsP95: number;
  drawCalls: number;
  triangles: number;
  programs: number;
  gpuFrameMs: number | null;
  tier: GpuQualityTier;
  qualityTier: QualityTier;
  autoQualityTier: QualityTier;
  renderScale: number;
  knobs: QualityTierKnobs;
  probeMs: number;
  rendererHint: string;
  hardwareSignature: string;
  cooldownRemainingMs: number;
  overrideMode: QualityOverride;
}

export const frameBudget: FrameBudgetSnapshot = {
  cpu: {
    atmosphere: 0,
    relief: 0,
    ibl: 0,
    missions: 0,
    sync: 0,
  },
  frameMs: 16.7,
  frameMsP95: 16.7,
  drawCalls: 0,
  triangles: 0,
  programs: 0,
  gpuFrameMs: null,
  tier: 'high',
  qualityTier: 'high',
  autoQualityTier: 'high',
  renderScale: 1.0,
  knobs: QUALITY_TIER_KNOBS.high,
  probeMs: 0,
  rendererHint: '',
  hardwareSignature: '',
  cooldownRemainingMs: 0,
  overrideMode: 'auto',
};

export interface FrameBudgetMachineState {
  samples: number[];
  maxSamples: number;
  emaMs: number;
  p95Ms: number;
  maxFrameMs: number;
  tier: GpuQualityTier;
  qualityTier: QualityTier;
  renderScale: number;
  cooldownUntilMs: number;
  scaleCooldownUntilMs: number;
  slowAccumMs: number;
  fastAccumMs: number;
  stepDownEvents: number;
}

export function isSoftwareRendererHint(rendererHint: string): boolean {
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererHint);
}

export function computeHardwareSignature(signals: HardwareProbeSignals): string {
  const hintBucket = isSoftwareRendererHint(signals.rendererHint)
    ? 'sw'
    : /apple/i.test(signals.rendererHint)
      ? 'apple'
      : /nvidia|geforce|rtx|gtx/i.test(signals.rendererHint)
        ? 'nv'
        : /amd|radeon/i.test(signals.rendererHint)
          ? 'amd'
          : /intel|iris|uhd/i.test(signals.rendererHint)
            ? 'intel'
            : 'gpu';
  const cores = signals.hardwareConcurrency ?? 0;
  const mem = signals.deviceMemoryGb ?? 0;
  const dprBucket = Math.round((signals.devicePixelRatio || 1) * 10);
  const floatBit = signals.hasFloatRenderTargets ? 1 : 0;
  const prefBit = signals.prefersReducedMotion ? 1 : 0;
  const saveBit = signals.saveData ? 1 : 0;
  return `w2:${signals.webgl2Supported ? 1 : 0}|t:${signals.maxTextureSize}|s:${signals.maxSamples}|f:${floatBit}|c:${cores}|m:${mem}|d:${dprBucket}|h:${hintBucket}|r:${prefBit}|sv:${saveBit}`;
}

export function classifyFiveTierFromSignals(signals: HardwareProbeSignals): QualityTier {
  if (!signals.webgl2Supported || isSoftwareRendererHint(signals.rendererHint)) {
    return 'minimal';
  }
  if (signals.maxTextureSize < 2048 || signals.maxRenderbufferSize < 2048) {
    return 'minimal';
  }

  let rank = 1; // 0=ultra, 1=high, 2=medium, 3=low, 4=minimal

  const probeMs =
    typeof signals.gpuProbeMs === 'number' && Number.isFinite(signals.gpuProbeMs)
      ? Math.max(0, signals.gpuProbeMs)
      : null;

  if (probeMs !== null) {
    if (probeMs >= 26) rank = Math.max(rank, 4);
    else if (probeMs >= 14) rank = Math.max(rank, 3);
    else if (probeMs >= 5.5) rank = Math.max(rank, 2);
    else if (probeMs <= 2.8) rank = 0;
  }

  const cores = signals.hardwareConcurrency;
  const mem = signals.deviceMemoryGb;

  if ((cores !== undefined && cores <= 2) || (mem !== undefined && mem <= 2)) {
    rank = Math.max(rank, 3);
  } else if ((cores !== undefined && cores <= 4) || (mem !== undefined && mem <= 4)) {
    rank = Math.max(rank, 2);
  } else if (
    (cores === undefined || cores >= 8) &&
    (mem === undefined || mem >= 8) &&
    signals.maxTextureSize >= 8192 &&
    signals.maxSamples >= 4 &&
    signals.hasFloatRenderTargets &&
    (probeMs === null || probeMs < 4.5)
  ) {
    rank = Math.min(rank, 0);
  }

  if (!signals.hasFloatRenderTargets || signals.maxTextureSize < 4096) {
    rank = Math.max(rank, 2);
  }
  if (signals.maxSamples === 0 && rank < 2) {
    rank = 2;
  }

  // Display pressure & accessibility constraints
  const effPixels = signals.screenWidth * signals.screenHeight * Math.min(2, signals.devicePixelRatio || 1);
  if (effPixels > 8_500_000 && rank === 0 && (cores !== undefined && cores < 8)) {
    rank = 1;
  }
  if (signals.prefersReducedMotion) {
    rank = Math.max(rank, 2);
  }
  if (signals.saveData) {
    rank = Math.max(rank, 3);
  }

  return QUALITY_TIER_ORDER[Math.max(0, Math.min(QUALITY_TIER_ORDER.length - 1, rank))];
}

/**
 * Legacy helper maintained for compatibility; computes 3-tier mapping on top of 5-tier classifier.
 */
export function classifyGpuTierFromProbe(params: {
  probeMs: number;
  rendererHint?: string;
  isMobile?: boolean;
}): GpuQualityTier {
  const hint = params.rendererHint ?? '';
  if (isSoftwareRendererHint(hint)) {
    return 'fallback';
  }
  const probeMs = Number.isFinite(params.probeMs) ? Math.max(0, params.probeMs) : 0;
  if (probeMs >= 16) {
    return 'fallback';
  }
  if (probeMs >= 5.5 || params.isMobile) {
    return 'low-power';
  }
  return 'high';
}

export function loadQualityOverride(): QualityOverride {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(QUALITY_OVERRIDE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'ultra' || raw === 'high' || raw === 'medium' || raw === 'low' || raw === 'minimal') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveQualityOverride(override: QualityOverride): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUALITY_OVERRIDE_STORAGE_KEY, override);
  } catch {
    // ignore storage errors
  }
}

interface StoredHardwareProfile {
  signature: string;
  qualityTier: QualityTier;
  probeMs: number;
  updatedAt: number;
}

export function loadCachedQualityTierForSignature(signature: string): StoredHardwareProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(QUALITY_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredHardwareProfile>;
    if (
      parsed &&
      parsed.signature === signature &&
      (parsed.qualityTier === 'ultra' ||
        parsed.qualityTier === 'high' ||
        parsed.qualityTier === 'medium' ||
        parsed.qualityTier === 'low' ||
        parsed.qualityTier === 'minimal')
    ) {
      return {
        signature: parsed.signature,
        qualityTier: parsed.qualityTier,
        probeMs: typeof parsed.probeMs === 'number' ? parsed.probeMs : 0,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
  } catch {
    // ignore storage parse issues
  }
  return null;
}

export function saveCachedQualityTierForSignature(
  signature: string,
  qualityTier: QualityTier,
  probeMs: number
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredHardwareProfile = {
      signature,
      qualityTier,
      probeMs: Number(probeMs.toFixed(2)),
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(QUALITY_PROFILE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage write errors
  }
}

export function createFrameBudgetMachine(
  initialTier: GpuQualityTier | QualityTier = 'high'
): FrameBudgetMachineState {
  const qualityTier = fromLegacyGpuTier(initialTier);
  const knobs = QUALITY_TIER_KNOBS[qualityTier];
  return {
    samples: [],
    maxSamples: 120,
    emaMs: 16.7,
    p95Ms: 16.7,
    maxFrameMs: 16.7,
    tier: toLegacyGpuTier(qualityTier),
    qualityTier,
    renderScale: knobs.renderScale,
    cooldownUntilMs: 0,
    scaleCooldownUntilMs: 0,
    slowAccumMs: 0,
    fastAccumMs: 0,
    stepDownEvents: 0,
  };
}

export function computePercentile95(samples: ReadonlyArray<number>): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[idx];
}

export function recordWallClockSample(
  state: FrameBudgetMachineState,
  deltaMs: number,
  nowMs: number,
  locked = false,
  gpuFrameMs?: number | null
): {
  changed: boolean;
  scaleChanged: boolean;
  prevTier: GpuQualityTier;
  nextTier: GpuQualityTier;
  prevQualityTier: QualityTier;
  nextQualityTier: QualityTier;
  prevRenderScale: number;
  nextRenderScale: number;
  cooldownRemainingMs: number;
} {
  const clamped = Number.isFinite(deltaMs) ? Math.min(250, Math.max(1, deltaMs)) : 16.7;
  if (state.samples.length >= state.maxSamples) {
    state.samples.shift();
  }
  state.samples.push(clamped);
  const alpha = state.samples.length < 10 ? 0.2 : 0.08;
  state.emaMs = state.samples.length === 1 ? clamped : state.emaMs * (1 - alpha) + clamped * alpha;
  state.p95Ms = computePercentile95(state.samples);
  let maxMs = 0;
  for (let i = 0; i < state.samples.length; i++) {
    if (state.samples[i] > maxMs) maxMs = state.samples[i];
  }
  state.maxFrameMs = maxMs;

  const prevTier = state.tier;
  const prevQualityTier = state.qualityTier;
  const prevRenderScale = state.renderScale;

  if (locked) {
    state.tier = toLegacyGpuTier(state.qualityTier);
    const rem = Math.max(0, state.cooldownUntilMs - nowMs);
    return {
      changed: false,
      scaleChanged: false,
      prevTier,
      nextTier: state.tier,
      prevQualityTier,
      nextQualityTier: state.qualityTier,
      prevRenderScale,
      nextRenderScale: state.renderScale,
      cooldownRemainingMs: rem,
    };
  }

  const tierIdx = QUALITY_TIER_ORDER.indexOf(state.qualityTier);
  const curTierCeiling = QUALITY_TIER_KNOBS[state.qualityTier].renderScale;
  const isSlow =
    state.emaMs > (tierIdx <= 1 ? STEP_DOWN_HIGH_EMA_MS : STEP_DOWN_LOW_EMA_MS) ||
    state.p95Ms > (tierIdx <= 1 ? 28 : 34);

  if (isSlow && state.samples.length >= 16) {
    state.slowAccumMs += clamped;
    state.fastAccumMs = 0;
    if (state.slowAccumMs >= 650 && nowMs >= state.scaleCooldownUntilMs) {
      // Rule: Lower render scale FIRST down to 0.6 before stepping down quality tier
      if (state.renderScale > MIN_RENDER_SCALE + 0.01) {
        state.renderScale = Number(
          Math.max(MIN_RENDER_SCALE, state.renderScale - RENDER_SCALE_STEP_DOWN).toFixed(2)
        );
        state.slowAccumMs = 0;
        state.scaleCooldownUntilMs = nowMs + RENDER_SCALE_STEP_COOLDOWN_MS;
        state.cooldownUntilMs = Math.max(state.cooldownUntilMs, nowMs + FALLBACK_COOLDOWN_MS);
        state.stepDownEvents++;
      } else if (tierIdx < QUALITY_TIER_ORDER.length - 1) {
        const nextQuality = QUALITY_TIER_ORDER[tierIdx + 1];
        state.qualityTier = nextQuality;
        state.tier = toLegacyGpuTier(nextQuality);
        // Keep renderScale at new tier ceiling (or at least MIN_RENDER_SCALE) unless moving into minimal
        state.renderScale = nextQuality === 'minimal'
          ? MIN_RENDER_SCALE
          : Math.max(MIN_RENDER_SCALE, QUALITY_TIER_KNOBS[nextQuality].renderScale);
        state.slowAccumMs = 0;
        state.fastAccumMs = 0;
        state.cooldownUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
        state.scaleCooldownUntilMs = nowMs + RENDER_SCALE_STEP_COOLDOWN_MS;
        state.stepDownEvents++;
      } else {
        state.slowAccumMs = 0;
      }
    }
  } else if (
    nowMs >= state.cooldownUntilMs &&
    (state.qualityTier !== 'ultra' || state.renderScale < curTierCeiling - 0.01)
  ) {
    state.slowAccumMs = 0;
    const gpuOk = gpuFrameMs == null || !Number.isFinite(gpuFrameMs) || gpuFrameMs < STEP_UP_MAX_P95_MS;
    if (state.p95Ms < STEP_UP_MAX_P95_MS && state.maxFrameMs < STEP_UP_MAX_FRAME_MS && gpuOk) {
      state.fastAccumMs += clamped;
      // Require full 10s of sustained headroom (p95 < 18ms, max < 25ms) after 10s cooldown
      if (state.fastAccumMs >= FALLBACK_COOLDOWN_MS) {
        if (state.renderScale < curTierCeiling - 0.01) {
          state.renderScale = Number(
            Math.min(curTierCeiling, state.renderScale + RENDER_SCALE_STEP_DOWN).toFixed(2)
          );
          state.fastAccumMs = 0;
          state.cooldownUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
        } else if (tierIdx > 0) {
          const nextQuality = QUALITY_TIER_ORDER[tierIdx - 1];
          state.qualityTier = nextQuality;
          state.tier = toLegacyGpuTier(nextQuality);
          state.renderScale = QUALITY_TIER_KNOBS[nextQuality].renderScale;
          state.fastAccumMs = 0;
          state.cooldownUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
        }
      }
    } else {
      state.fastAccumMs = 0;
    }
  } else {
    state.slowAccumMs = Math.max(0, state.slowAccumMs - clamped * 0.5);
  }

  const cooldownRemainingMs = Math.max(0, state.cooldownUntilMs - nowMs);
  return {
    changed: prevTier !== state.tier || prevQualityTier !== state.qualityTier,
    scaleChanged: Math.abs(prevRenderScale - state.renderScale) > 0.005,
    prevTier,
    nextTier: state.tier,
    prevQualityTier,
    nextQualityTier: state.qualityTier,
    prevRenderScale,
    nextRenderScale: state.renderScale,
    cooldownRemainingMs,
  };
}

export function recordCpuEma(
  key: keyof FrameBudgetSnapshot['cpu'],
  elapsedMs: number
): void {
  const prev = frameBudget.cpu[key];
  frameBudget.cpu[key] = prev === 0 ? elapsedMs : prev * 0.85 + elapsedMs * 0.15;
}

function readNavigatorHardwareHints(): Pick<
  HardwareProbeSignals,
  'screenWidth' | 'screenHeight' | 'devicePixelRatio' | 'hardwareConcurrency' | 'deviceMemoryGb' | 'prefersReducedMotion' | 'saveData'
> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      screenWidth: 1920,
      screenHeight: 1080,
      devicePixelRatio: 1,
      prefersReducedMotion: false,
      saveData: false,
    };
  }
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  return {
    screenWidth: window.innerWidth || 1920,
    screenHeight: window.innerHeight || 1080,
    devicePixelRatio: window.devicePixelRatio || 1,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
        ? nav.hardwareConcurrency
        : undefined,
    deviceMemoryGb:
      typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0
        ? nav.deviceMemory
        : undefined,
    prefersReducedMotion: Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ),
    saveData: Boolean(nav.connection?.saveData),
  };
}

/**
 * Single non-blocking hardware probe at startup (< 1.5 s, zero first-paint blocking).
 * Reads WebGL2 capabilities + limits immediately and uses cached hardware-signature tier
 * when present so repeat visits start at the tuned tier without waiting for micro-bench.
 */
export function runStartupGpuProbe(): StartupGpuProbeResult {
  const navHints = readNavigatorHardwareHints();
  if (typeof document === 'undefined') {
    const signals: HardwareProbeSignals = {
      webgl2Supported: true,
      maxTextureSize: 8192,
      maxRenderbufferSize: 8192,
      maxSamples: 4,
      maxAnisotropy: 16,
      hasFloatRenderTargets: true,
      rendererHint: '',
      gpuProbeMs: 0,
      ...navHints,
    };
    const qualityTier = classifyFiveTierFromSignals(signals);
    return {
      probeMs: 0,
      rendererHint: '',
      isSoftware: false,
      tier: toLegacyGpuTier(qualityTier),
      qualityTier,
      knobs: QUALITY_TIER_KNOBS[qualityTier],
      signals,
      hardwareSignature: computeHardwareSignature(signals),
      fromCache: false,
    };
  }

  const t0 = performance.now();
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 32;
    probeCanvas.height = 32;
    const gl = probeCanvas.getContext('webgl2', {
      powerPreference: 'high-performance',
      antialias: false,
    });
    if (!gl) {
      const probeMs = Math.max(0, performance.now() - t0);
      const signals: HardwareProbeSignals = {
        webgl2Supported: false,
        maxTextureSize: 2048,
        maxRenderbufferSize: 2048,
        maxSamples: 0,
        maxAnisotropy: 1,
        hasFloatRenderTargets: false,
        rendererHint: 'none',
        gpuProbeMs: probeMs,
        ...navHints,
      };
      const hwSig = computeHardwareSignature(signals);
      frameBudget.probeMs = probeMs;
      frameBudget.rendererHint = 'none';
      frameBudget.hardwareSignature = hwSig;
      frameBudget.qualityTier = 'minimal';
      frameBudget.autoQualityTier = 'minimal';
      frameBudget.tier = 'fallback';
      frameBudget.knobs = QUALITY_TIER_KNOBS.minimal;
      frameBudget.renderScale = QUALITY_TIER_KNOBS.minimal.renderScale;
      return {
        probeMs,
        rendererHint: 'none',
        isSoftware: true,
        tier: 'fallback',
        qualityTier: 'minimal',
        knobs: QUALITY_TIER_KNOBS.minimal,
        signals,
        hardwareSignature: hwSig,
        fromCache: false,
      };
    }

    const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererHint = String(
      gl.getParameter(dbgExt ? dbgExt.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''
    );
    const isSoftware = isSoftwareRendererHint(rendererHint);
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    const maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
    const maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
    const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
    const maxAnisotropy = anisoExt
      ? Number(gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1
      : 1;
    const hasFloatRenderTargets = Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );

    const signals: HardwareProbeSignals = {
      webgl2Supported: true,
      maxTextureSize,
      maxRenderbufferSize,
      maxSamples,
      maxAnisotropy,
      hasFloatRenderTargets,
      rendererHint,
      gpuProbeMs: null,
      ...navHints,
    };
    const hardwareSignature = computeHardwareSignature(signals);
    const rawCached = loadCachedQualityTierForSignature(hardwareSignature);
    const cached =
      rawCached &&
      !isSoftware &&
      rawCached.qualityTier === 'minimal' &&
      maxTextureSize >= 4096 &&
      maxRenderbufferSize >= 4096
        ? null
        : rawCached;

    let probeMs = Math.max(0, performance.now() - t0);
    if (!cached && !isSoftware) {
      // Quick non-stalling micro-clear check (measured after context creation so driver init does not spoof minimal tier)
      const drawT0 = performance.now();
      gl.viewport(0, 0, 32, 32);
      gl.clearColor(0.02, 0.04, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.flush();
      probeMs = Math.max(0.1, performance.now() - drawT0);
      signals.gpuProbeMs = probeMs;
    } else if (cached) {
      probeMs = cached.probeMs;
      signals.gpuProbeMs = cached.probeMs;
    }

    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const qualityTier: QualityTier = isSoftware
      ? 'minimal'
      : cached
        ? cached.qualityTier
        : classifyFiveTierFromSignals(signals);
    const tier = toLegacyGpuTier(qualityTier);
    const knobs = QUALITY_TIER_KNOBS[qualityTier];

    if (!cached) {
      saveCachedQualityTierForSignature(hardwareSignature, qualityTier, probeMs);
    }

    frameBudget.probeMs = Number(probeMs.toFixed(2));
    frameBudget.rendererHint = rendererHint;
    frameBudget.hardwareSignature = hardwareSignature;
    frameBudget.autoQualityTier = qualityTier;
    frameBudget.qualityTier = qualityTier;
    frameBudget.tier = tier;
    frameBudget.knobs = knobs;
    frameBudget.renderScale = knobs.renderScale;

    return {
      probeMs: Number(probeMs.toFixed(2)),
      rendererHint,
      isSoftware,
      tier,
      qualityTier,
      knobs,
      signals,
      hardwareSignature,
      fromCache: Boolean(cached),
    };
  } catch {
    const probeMs = Math.min(PROBE_MAX_DURATION_MS, Math.max(0, performance.now() - t0));
    const signals: HardwareProbeSignals = {
      webgl2Supported: false,
      maxTextureSize: 2048,
      maxRenderbufferSize: 2048,
      maxSamples: 0,
      maxAnisotropy: 1,
      hasFloatRenderTargets: false,
      rendererHint: 'error',
      gpuProbeMs: probeMs,
      ...navHints,
    };
    const hwSig = computeHardwareSignature(signals);
    return {
      probeMs,
      rendererHint: 'error',
      isSoftware: true,
      tier: 'fallback',
      qualityTier: 'minimal',
      knobs: QUALITY_TIER_KNOBS.minimal,
      signals,
      hardwareSignature: hwSig,
      fromCache: false,
    };
  }
}

/**
 * Schedules a non-blocking 5-frame offscreen GPU micro-benchmark (< 1.5s wall budget)
 * using EXT_disjoint_timer_query_webgl2 when available or rAF pacing otherwise.
 * Refines the cached quality tier cleanly without ever delaying first paint.
 */
export function scheduleAsyncGpuMicroBenchmark(params: {
  initialProbe: StartupGpuProbeResult;
  onRefinedTier: (nextTier: QualityTier, gpuProbeMs: number, usedTimerQuery: boolean) => void;
}): () => void {
  const { initialProbe, onRefinedTier } = params;
  if (typeof window === 'undefined' || typeof document === 'undefined' || initialProbe.isSoftware) {
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;
  let timerId = 0;
  const startWall = performance.now();

  const microCanvas = document.createElement('canvas');
  microCanvas.width = 128;
  microCanvas.height = 128;
  const gl = microCanvas.getContext('webgl2', {
    powerPreference: 'high-performance',
    antialias: false,
  });
  if (!gl) return () => {};

  const timerProbe = createGpuTimerProbe(gl);
  const targetFrames = 5;
  let completedFrames = 0;
  let lastFrameWall = startWall;
  const frameDurations: number[] = [];
  const gpuSamples: number[] = [];

  const cleanup = () => {
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (timerId) clearTimeout(timerId);
    timerProbe.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };

  // Hard 1400ms cap so probe NEVER stalls beyond 1.5s
  timerId = window.setTimeout(() => {
    if (cancelled) return;
    const medianGpu =
      gpuSamples.length > 0
        ? gpuSamples.sort((a, b) => a - b)[Math.floor(gpuSamples.length / 2)]
        : frameDurations.length > 0
          ? frameDurations.sort((a, b) => a - b)[Math.floor(frameDurations.length / 2)]
          : initialProbe.probeMs;
    const refined = classifyFiveTierFromSignals({
      ...initialProbe.signals,
      gpuProbeMs: medianGpu,
      usedTimerQuery: gpuSamples.length > 0,
    });
    saveCachedQualityTierForSignature(initialProbe.hardwareSignature, refined, medianGpu);
    cleanup();
    onRefinedTier(refined, medianGpu, gpuSamples.length > 0);
  }, PROBE_MAX_DURATION_MS);

  const step = () => {
    if (cancelled) return;
    const now = performance.now();
    if (completedFrames > 0) {
      frameDurations.push(now - lastFrameWall);
    }
    lastFrameWall = now;

    const sampledGpu = timerProbe.pollMs();
    if (sampledGpu !== null && Number.isFinite(sampledGpu)) {
      gpuSamples.push(sampledGpu);
    }

    if (completedFrames < targetFrames && now - startWall < PROBE_MAX_DURATION_MS - 120) {
      timerProbe.beginFrame();
      gl.viewport(0, 0, 128, 128);
      for (let pass = 0; pass < 4; pass++) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, 128, 128);
        gl.clearColor(0.03 * pass, 0.06, 0.12, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      timerProbe.endFrame();
      gl.flush();
      completedFrames++;
      rafId = requestAnimationFrame(step);
      return;
    }

    const totalWall = Math.max(0.5, now - startWall);
    const gpuSample = timerProbe.pollMs();
    if (gpuSample !== null && Number.isFinite(gpuSample)) {
      gpuSamples.push(gpuSample);
    }
    const metricMs =
      gpuSamples.length > 0
        ? gpuSamples.sort((a, b) => a - b)[Math.floor(gpuSamples.length / 2)]
        : frameDurations.length > 0
          ? frameDurations.sort((a, b) => a - b)[Math.floor(frameDurations.length / 2)] - 15.5
          : Math.min(8, totalWall / Math.max(1, completedFrames));
    const effectiveProbeMs = Math.max(0.2, metricMs);
    const refined = classifyFiveTierFromSignals({
      ...initialProbe.signals,
      gpuProbeMs: effectiveProbeMs,
      usedTimerQuery: gpuSamples.length > 0,
    });
    frameBudget.probeMs = Number(effectiveProbeMs.toFixed(2));
    saveCachedQualityTierForSignature(initialProbe.hardwareSignature, refined, effectiveProbeMs);
    cleanup();
    onRefinedTier(refined, effectiveProbeMs, gpuSamples.length > 0);
  };

  rafId = requestAnimationFrame(step);
  return cleanup;
}

export interface GpuTimerProbe {
  readonly supported: boolean;
  beginFrame(): void;
  endFrame(): void;
  pollMs(): number | null;
  dispose(): void;
}

export function createGpuTimerProbe(gl: WebGLRenderingContext | WebGL2RenderingContext | null): GpuTimerProbe {
  if (!gl || typeof (gl as WebGL2RenderingContext).createQuery !== 'function') {
    return {
      supported: false,
      beginFrame() {},
      endFrame() {},
      pollMs: () => null,
      dispose() {},
    };
  }
  const gl2 = gl as WebGL2RenderingContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ext = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as any;
  if (!ext || typeof ext.TIME_ELAPSED_EXT !== 'number') {
    return {
      supported: false,
      beginFrame() {},
      endFrame() {},
      pollMs: () => null,
      dispose() {},
    };
  }

  let activeQuery: WebGLQuery | null = null;
  const pendingQueries: WebGLQuery[] = [];
  let latestMs: number | null = null;

  return {
    supported: true,
    beginFrame() {
      if (activeQuery || pendingQueries.length > 4) return;
      const q = gl2.createQuery();
      if (!q) return;
      activeQuery = q;
      gl2.beginQuery(ext.TIME_ELAPSED_EXT, q);
    },
    endFrame() {
      if (!activeQuery) return;
      gl2.endQuery(ext.TIME_ELAPSED_EXT);
      pendingQueries.push(activeQuery);
      activeQuery = null;
    },
    pollMs() {
      const disjoint = gl2.getParameter(ext.GPU_DISJOINT_EXT);
      if (disjoint) {
        while (pendingQueries.length > 0) {
          const q = pendingQueries.shift();
          if (q) gl2.deleteQuery(q);
        }
        return latestMs;
      }
      while (pendingQueries.length > 0) {
        const q = pendingQueries[0];
        const available = gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE);
        if (!available) break;
        const ns = gl2.getQueryParameter(q, gl2.QUERY_RESULT) as number;
        gl2.deleteQuery(q);
        pendingQueries.shift();
        if (typeof ns === 'number' && Number.isFinite(ns)) {
          latestMs = ns / 1_000_000;
        }
      }
      return latestMs;
    },
    dispose() {
      if (activeQuery) {
        try {
          gl2.endQuery(ext.TIME_ELAPSED_EXT);
        } catch {
          // ignore
        }
        gl2.deleteQuery(activeQuery);
        activeQuery = null;
      }
      while (pendingQueries.length > 0) {
        const q = pendingQueries.shift();
        if (q) gl2.deleteQuery(q);
      }
    },
  };
}

export function syncFrameBudgetSnapshot(
  machine: FrameBudgetMachineState,
  renderer: THREE.WebGLRenderer,
  gpuFrameMs: number | null,
  cooldownRemainingMs: number,
  overrideMode: QualityOverride = frameBudget.overrideMode
): void {
  frameBudget.frameMs = Number(machine.emaMs.toFixed(2));
  frameBudget.frameMsP95 = Number(machine.p95Ms.toFixed(2));
  frameBudget.drawCalls = renderer.info.render.calls;
  frameBudget.triangles = renderer.info.render.triangles;
  frameBudget.programs = renderer.info.programs?.length ?? 0;
  frameBudget.gpuFrameMs = gpuFrameMs !== null ? Number(gpuFrameMs.toFixed(2)) : null;
  frameBudget.tier = machine.tier;
  frameBudget.qualityTier = machine.qualityTier;
  frameBudget.renderScale = machine.renderScale;
  frameBudget.knobs = getQualityKnobs(machine.qualityTier, machine.renderScale);
  frameBudget.cooldownRemainingMs = Math.round(cooldownRemainingMs);
  frameBudget.overrideMode = overrideMode;
  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__HELIOS_FRAME_BUDGET__ = frameBudget;
  }
}
