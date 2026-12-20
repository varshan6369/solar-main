import {
  fromLegacyGpuTier,
  type GpuQualityTier,
  QUALITY_TIER_KNOBS,
  type QualityTier,
} from './frameBudget';

export type ResolutionPreset = 'auto' | '720p' | '1080p' | '1440p' | '4k';

export const RESOLUTION_PRESETS: ReadonlyArray<{ id: ResolutionPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: '720p', label: '720p' },
  { id: '1080p', label: '1080p' },
  { id: '1440p', label: '1440p' },
  { id: '4k', label: '4K' },
];

export const RESOLUTION_STORAGE_KEY = 'helios.resolutionPreset.v1';

export const DESKTOP_720P_MAX_PIXELS = 1280 * 720; // 921,600 px
export const DESKTOP_1080P_MAX_PIXELS = 1920 * 1080; // 2,073,600 px
export const DESKTOP_1440P_MAX_PIXELS = 2560 * 1440; // 3,686,400 px
export const DESKTOP_4K_WIDTH = 3840;
export const DESKTOP_4K_HEIGHT = 2160;
export const DESKTOP_4K_MAX_PIXELS = DESKTOP_4K_WIDTH * DESKTOP_4K_HEIGHT; // 8,294,400 px
export const DESKTOP_MAX_DPR = 2.0;
export const DESKTOP_4K_SSAA_MAX_DPR = 2.0;
export const DESKTOP_4K_PRESET_MAX_DPR = 4.0;

const MOBILE_UA_RE = /iPhone|iPad|iPod|Android|Mobile|Tablet|Silk|Kindle|PlayBook/i;

export interface SystemSpecInfo {
  isMobileDevice: boolean;
  isSoftwareGl: boolean;
  gpuTier: GpuQualityTier;
  qualityTier?: QualityTier;
  maxRenderDim: number;
  maxSamples?: number;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  saveData?: boolean;
  prefersReducedMotion?: boolean;
}

export interface FourKSupportResult {
  supported: boolean;
  reason: string;
}

export interface ResolutionStatus {
  width: number;
  height: number;
  pixelRatio: number;
  preset: ResolutionPreset;
}

export interface TargetPixelRatioOptions {
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
  isMobileDevice?: boolean;
  isSoftwareGl: boolean;
  gpuTier?: QualityTier | GpuQualityTier;
  renderScale?: number;
  /** Hardware WebGL max dimension (min of MAX_TEXTURE_SIZE and MAX_RENDERBUFFER_SIZE). */
  maxRenderDim?: number;
  /** Optional user-selected resolution preset (defaults to 'auto'). */
  resolutionPreset?: ResolutionPreset;
  /** Optional system spec telemetry for gating 4K to capable GPUs/systems. */
  systemSpecs?: Partial<
    Pick<
      SystemSpecInfo,
      'hardwareConcurrency' | 'deviceMemoryGb' | 'saveData' | 'maxSamples' | 'qualityTier'
    >
  >;
}

export interface BloomSizeResult {
  width: number;
  height: number;
}

export interface ShadowMapSpec {
  enabled: boolean;
  mapSize: number;
  bias: number;
  normalBias: number;
  radius: number;
}

/**
 * UI-only helper for touch layout & pointer hints.
 * Never used in the rendering quality pipeline (which relies strictly on capability tier + WebGL2 limits).
 */
export function detectIsMobileDevice(
  userAgent?: string,
  platform?: string,
  maxTouchPoints?: number
): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const plat =
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const touch =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0);

  if (MOBILE_UA_RE.test(ua)) return true;
  if (plat === 'MacIntel' && touch > 1) return true;
  return false;
}

/**
 * Reads safe hardware capability hints exposed by the browser & WebGL2 context.
 */
export function readBrowserSystemSpecs(
  isMobileDevice: boolean,
  isSoftwareGl: boolean,
  gpuTier: GpuQualityTier,
  maxRenderDim: number,
  qualityTier?: QualityTier,
  maxSamples?: number
): SystemSpecInfo {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          deviceMemory?: number;
          connection?: { saveData?: boolean };
        })
      : null;

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  return {
    isMobileDevice,
    isSoftwareGl,
    gpuTier,
    qualityTier: qualityTier ?? fromLegacyGpuTier(gpuTier),
    maxRenderDim,
    maxSamples,
    hardwareConcurrency:
      nav && typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
        ? nav.hardwareConcurrency
        : undefined,
    deviceMemoryGb:
      nav && typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0
        ? nav.deviceMemory
        : undefined,
    saveData: Boolean(nav?.connection?.saveData),
    prefersReducedMotion,
  };
}

/**
 * Evaluates whether the current WebGL driver meets physical surface limits for 4K rendering.
 * Only locks 4K when the WebGL driver's MAX_TEXTURE_SIZE / MAX_RENDERBUFFER_SIZE is below 3840px;
 * software WebGL, minimal tier, low core/RAM hints, and Data Saver remain unlocked for explicit opt-in
 * while Auto stays conservative.
 */
export function evaluateFourKSupport(specs: SystemSpecInfo): FourKSupportResult {
  if (!Number.isFinite(specs.maxRenderDim) || specs.maxRenderDim < DESKTOP_4K_WIDTH) {
    return { supported: false, reason: 'GPU texture limit below 3840px' };
  }
  if (specs.isSoftwareGl || specs.qualityTier === 'minimal') {
    return {
      supported: true,
      reason: '4K ready (3840×2160 · software/minimal mode may reduce FPS)',
    };
  }
  const lowSystemSpecs =
    Boolean(specs.saveData) ||
    (specs.hardwareConcurrency !== undefined && specs.hardwareConcurrency < 4) ||
    (specs.deviceMemoryGb !== undefined && specs.deviceMemoryGb < 4);
  if (lowSystemSpecs) {
    return {
      supported: true,
      reason: '4K ready (3840×2160 · 8.3 MP budget · reduced-spec mode)',
    };
  }
  return { supported: true, reason: '4K ready (3840×2160 · 8.3 MP budget)' };
}

export function queryMaxWebglRenderDimension(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined
): number {
  if (!gl) return 4096;
  try {
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
    return Math.max(2048, Math.min(maxTex, maxRb));
  } catch {
    return 4096;
  }
}

export function loadResolutionPreset(): ResolutionPreset {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(RESOLUTION_STORAGE_KEY);
    if (raw === 'auto' || raw === '720p' || raw === '1080p' || raw === '1440p' || raw === '4k') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveResolutionPreset(preset: ResolutionPreset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESOLUTION_STORAGE_KEY, preset);
  } catch {
    // ignore storage errors
  }
}

/**
 * Computes the target WebGL pixel ratio strictly from capability tier, continuous governor renderScale,
 * hardware WebGL2 dimension limits, and resolution preset (zero user-agent checks).
 */
export function computeTargetPixelRatio(opts: TargetPixelRatioOptions): number {
  const {
    cssWidth,
    cssHeight,
    devicePixelRatio,
    isSoftwareGl,
    gpuTier = 'high',
    renderScale,
    maxRenderDim = 4096,
    resolutionPreset = 'auto',
    systemSpecs,
  } = opts;

  const canonicalTier = fromLegacyGpuTier(gpuTier);
  const knobs = QUALITY_TIER_KNOBS[canonicalTier];
  const activeScale =
    typeof renderScale === 'number' && Number.isFinite(renderScale)
      ? Math.max(0.5, Math.min(1.0, renderScale))
      : undefined;

  if (resolutionPreset === 'auto' && (isSoftwareGl || canonicalTier === 'minimal')) {
    return activeScale ?? 1.0;
  }

  const safeDpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeW = Math.max(1, Number.isFinite(cssWidth) ? cssWidth : 1920);
  const safeH = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 1080);
  const safeMaxDim = Math.max(1024, Number.isFinite(maxRenderDim) ? maxRenderDim : 4096);
  const area = safeW * safeH;
  const dimCapRatio = safeMaxDim / Math.max(safeW, safeH);

  const fourKCheck = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl,
    gpuTier: gpuTier === 'low-power' || gpuTier === 'medium' || gpuTier === 'low' ? 'low-power' : 'high',
    qualityTier: canonicalTier,
    maxRenderDim: safeMaxDim,
    hardwareConcurrency: systemSpecs?.hardwareConcurrency,
    deviceMemoryGb: systemSpecs?.deviceMemoryGb,
    saveData: systemSpecs?.saveData,
  });

  const lowSpecAuto =
    Boolean(systemSpecs?.saveData) ||
    (systemSpecs?.hardwareConcurrency !== undefined && systemSpecs.hardwareConcurrency < 4) ||
    (systemSpecs?.deviceMemoryGb !== undefined && systemSpecs.deviceMemoryGb < 4);

  const maxPixelBudget =
    resolutionPreset === 'auto' && lowSpecAuto
      ? DESKTOP_1440P_MAX_PIXELS
      : fourKCheck.supported
        ? DESKTOP_4K_MAX_PIXELS
        : DESKTOP_1440P_MAX_PIXELS;
  const pixelCapRatio = Math.sqrt(maxPixelBudget / area);
  const tierDprCap =
    resolutionPreset === '4k' && fourKCheck.supported
      ? DESKTOP_4K_PRESET_MAX_DPR
      : resolutionPreset !== 'auto'
        ? DESKTOP_MAX_DPR
        : canonicalTier === 'ultra' || canonicalTier === 'high'
          ? DESKTOP_MAX_DPR
          : canonicalTier === 'medium'
            ? 1.5
            : 1.15;
  const ceiling = Math.max(0.5, Math.min(tierDprCap, pixelCapRatio, dimCapRatio));

  let baseDpr: number;
  if (resolutionPreset === '720p') {
    baseDpr = Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_720P_MAX_PIXELS / area)));
  } else if (resolutionPreset === '1080p') {
    baseDpr = Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_1080P_MAX_PIXELS / area)));
  } else if (resolutionPreset === '1440p') {
    baseDpr = Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_1440P_MAX_PIXELS / area)));
  } else if (resolutionPreset === '4k') {
    const targetPixels = fourKCheck.supported
      ? DESKTOP_4K_MAX_PIXELS
      : DESKTOP_1440P_MAX_PIXELS;
    baseDpr = Math.max(0.5, Math.min(ceiling, Math.sqrt(targetPixels / area)));
  } else if (
    fourKCheck.supported &&
    !lowSpecAuto &&
    (canonicalTier === 'ultra' || canonicalTier === 'high')
  ) {
    const ssaaTarget = Math.min(DESKTOP_4K_SSAA_MAX_DPR, pixelCapRatio);
    baseDpr = Math.max(0.5, Math.min(Math.max(safeDpr, ssaaTarget), ceiling));
  } else {
    baseDpr = Math.max(0.5, Math.min(safeDpr, ceiling));
  }

  const appliedScale =
    resolutionPreset === 'auto' ? (activeScale ?? knobs.renderScale) : 1.0;
  const floored = Math.floor(baseDpr * appliedScale * 1000 + 1e-6) / 1000;
  return Math.max(0.5, Math.min(ceiling, floored));
}

/**
 * Computes half/scaled HDR bloom buffer dimensions driven strictly by capability tier
 * (never UA checks).
 */
export function computeBloomBufferSize(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
  tierOrLegacy: QualityTier | boolean = 'high',
  legacyAdaptiveTier = 0
): BloomSizeResult {
  const safeW = Math.max(1, Number.isFinite(cssWidth) ? cssWidth : 1);
  const safeH = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 1);
  const safePr = Math.max(0.5, Number.isFinite(pixelRatio) ? pixelRatio : 1);

  const canonical: QualityTier =
    typeof tierOrLegacy === 'string'
      ? tierOrLegacy
      : legacyAdaptiveTier >= 2
        ? 'minimal'
        : legacyAdaptiveTier === 1
          ? 'medium'
          : 'high';

  const knobs = QUALITY_TIER_KNOBS[canonical];
  const physW = safeW * safePr;
  const physH = safeH * safePr;

  if (canonical === 'minimal' || knobs.bloomResolutionScale <= 0) {
    return {
      width: Math.min(576, Math.max(1, Math.floor(safeW * 0.45))),
      height: Math.min(324, Math.max(1, Math.floor(safeH * 0.45))),
    };
  }
  if (canonical === 'low') {
    return {
      width: Math.min(640, Math.max(1, Math.floor(safeW * 0.45))),
      height: Math.min(360, Math.max(1, Math.floor(safeH * 0.45))),
    };
  }
  if (canonical === 'medium') {
    return {
      width: Math.min(720, Math.max(1, Math.floor(safeW * 0.5))),
      height: Math.min(405, Math.max(1, Math.floor(safeH * 0.5))),
    };
  }

  return {
    width: Math.min(1920, Math.max(1, Math.floor(physW * knobs.bloomResolutionScale))),
    height: Math.min(1080, Math.max(1, Math.floor(physH * knobs.bloomResolutionScale))),
  };
}

/**
 * Computes shadow map resolution strictly from capability tier and resolution preset.
 */
export function computeShadowMapSpec(
  _legacyIsMobile: boolean,
  isSoftwareGl: boolean,
  gpuTier: QualityTier | GpuQualityTier = 'high',
  resolutionPreset: ResolutionPreset = 'auto'
): ShadowMapSpec {
  const canonical = fromLegacyGpuTier(gpuTier);
  const knobs = QUALITY_TIER_KNOBS[canonical];

  if (isSoftwareGl || canonical === 'minimal' || canonical === 'low') {
    return { enabled: false, mapSize: 0, bias: -0.0008, normalBias: 0.03, radius: 1.0 };
  }

  if (resolutionPreset === '720p' || (canonical === 'medium' && resolutionPreset !== '4k')) {
    return {
      enabled: true,
      mapSize: 1024,
      bias: -0.0006,
      normalBias: 0.028,
      radius: 1.6,
    };
  }

  if (knobs.shadowMapSize >= 2048 || resolutionPreset === '4k') {
    return { enabled: true, mapSize: 2048, bias: -0.00035, normalBias: 0.018, radius: 2.2 };
  }

  return {
    enabled: false,
    mapSize: 0,
    bias: -0.0008,
    normalBias: 0.03,
    radius: 1.0,
  };
}
