export type PulsarBeamKind = 'lighthouse-radio-gamma' | 'gamma-only';

export interface StellarPhysicsParams {
  id: string;
  label: string;
  /** Effective temperature in Kelvin */
  teffK: number;
  /** Optional polar Teff for oblate fast rotators (e.g. Vega: 10070 K) */
  teffPoleK?: number;
  /** Optional equatorial Teff for oblate fast rotators (e.g. Vega: 8910 K) */
  teffEqK?: number;
  /** Companion Teff in Kelvin (Sirius B, Luhman 16B) */
  companionTeffK?: number;
  /** Mean radius in Solar radii (R☉); neutron stars use exact R_km / 695700 */
  radiusSolar: number;
  /** Companion radius in Solar radii */
  companionRadiusSolar?: number;
  /** Polar radius in R☉ (Vega: 2.418) */
  radiusPoleSolar?: number;
  /** Equatorial radius in R☉ (Vega: 2.726) */
  radiusEqSolar?: number;
  /** Human-readable radius display string */
  radiusDisplay: string;
  /** Physical radius in km for compact remnants */
  radiusKm?: number;
  /** Physical radius in Jupiter radii for brown dwarfs */
  radiusJup?: number;
  /** Linear limb-darkening coefficient u in I(μ) = 1 - u(1 - μ) */
  limbDarkeningU: number;
  /** Von Zeipel gravity-darkening exponent β in T ∝ g^β (Vega: 0.231, Monnier 2012) */
  gravityDarkeningBeta?: number;
  /** Spin pole inclination toward viewer in degrees (Vega: ~6°) */
  polarTiltDeg?: number;
  /** Rotation period in Earth days (Vega: 0.71 d) */
  rotationPeriodDays?: number;
  /** Pulsar spin period in milliseconds (Vela: 89 ms, Geminga: 237 ms) */
  spinPeriodMs?: number;
  /** Default slow-motion divider so pulsar rotation is calm & non-strobing */
  defaultSlowdownFactor?: number;
  /** Binary orbital period in years */
  orbitalPeriodYears?: number;
  /** Binary separation in AU */
  separationAu?: number;
  /** HDR emissive multiplier feeding ACESFilmicToneMapping + UnrealBloomPass (threshold ~1.04) */
  hdrIntensity: number;
  /** Companion HDR emissive multiplier */
  companionHdrIntensity?: number;
  /** False for WISE 0855 in Visible mode (276 K has ZERO visible thermal emission) */
  isBlackbody: boolean;
  /** True only for active pulsars (Vela, Geminga); strictly false for RX J1856 */
  hasBeams: boolean;
  beamKind?: PulsarBeamKind;
  /** Relativistic polar jet speed in units of c (Vela: ~0.7c) */
  jetSpeedC?: number;
  /** Concise measured behavior note */
  behaviorNote: string;
}

const R_SUN_KM = 695_700;
const R_JUP_TO_SOLAR = 0.10045;

/**
 * Measured astrophysical parameters driving GLSL blackbody(T), limb darkening,
 * oblateness, gravity darkening, pulsar spin periods, and true-ratio scaling
 * for all 13 Lucifer-solar (Helios) neighborhood targets.
 */
export const STELLAR_PHYSICS_CONFIG: Record<string, StellarPhysicsParams> = {
  sol: {
    id: 'sol',
    label: 'Sol',
    teffK: 5772,
    radiusSolar: 1.0,
    radiusDisplay: '1.00 R☉',
    limbDarkeningU: 0.6,
    hdrIntensity: 1.55,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'G2V main sequence · NASA SDO texture · limb darkening u ≈ 0.60',
  },
  'proxima-centauri': {
    id: 'proxima-centauri',
    label: 'Proxima Centauri',
    teffK: 3040,
    radiusSolar: 0.154,
    radiusDisplay: '0.154 R☉',
    limbDarkeningU: 0.68,
    hdrIntensity: 1.24,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'M5.5Ve flare star · stochastic magnetic flare spikes',
  },
  'barnards-star': {
    id: 'barnards-star',
    label: "Barnard's Star",
    teffK: 3150,
    radiusSolar: 0.19,
    radiusDisplay: '~0.19 R☉',
    limbDarkeningU: 0.66,
    hdrIntensity: 1.18,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'Quiet ancient deep-red M4V · 10.36″/yr proper motion',
  },
  'luhman-16': {
    id: 'luhman-16',
    label: 'Luhman 16 A+B',
    teffK: 1350,
    companionTeffK: 1210,
    radiusSolar: 1.0 * R_JUP_TO_SOLAR,
    companionRadiusSolar: 1.02 * R_JUP_TO_SOLAR,
    radiusJup: 1.0,
    radiusDisplay: '~1.0 R_Jup each (~3 AU sep)',
    separationAu: 3.0,
    orbitalPeriodYears: 27.5,
    limbDarkeningU: 0.54,
    hdrIntensity: 0.96,
    companionHdrIntensity: 0.92,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'L8 + T1 binary · ~3 AU apart · B mapped with VLT Doppler weather map',
  },
  'wise-0855': {
    id: 'wise-0855',
    label: 'WISE 0855-0714',
    teffK: 276,
    radiusSolar: 1.045 * R_JUP_TO_SOLAR,
    radiusJup: 1.045,
    radiusDisplay: '1.045 R_Jup',
    limbDarkeningU: 0.42,
    hdrIntensity: 0.78, // Strictly below bloom threshold (1.04)
    isBlackbody: false, // 276±9 K: NEVER blackbody-shade in Visible mode
    hasBeams: false,
    behaviorNote: 'Y4 sub-brown dwarf (276±9 K) · water-ice clouds · Dual Visible / JWST IR mode',
  },
  sirius: {
    id: 'sirius',
    label: 'Sirius A+B',
    teffK: 9940,
    companionTeffK: 25000,
    radiusSolar: 1.711,
    companionRadiusSolar: 0.0084,
    radiusDisplay: '1.711 R☉ / 0.0084 R☉',
    orbitalPeriodYears: 50.13,
    limbDarkeningU: 0.45,
    hdrIntensity: 1.72,
    companionHdrIntensity: 2.85, // Tiny Earth-sized white dwarf + intense bloom
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'A1V + DA2 white dwarf (Earth-sized, ~25,000 K) · ~50 yr eccentric orbit',
  },
  'van-maanens-star': {
    id: 'van-maanens-star',
    label: "Van Maanen's Star",
    teffK: 6000,
    radiusSolar: 0.011,
    radiusDisplay: '~0.011 R☉',
    limbDarkeningU: 0.56,
    hdrIntensity: 2.35, // Tiny sphere + strong bloom
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'Featureless cool DZ8 white dwarf (~6,000 K) · high-density metal-polluted He crust',
  },
  vega: {
    id: 'vega',
    label: 'Vega',
    teffK: 9600,
    teffPoleK: 10070,
    teffEqK: 8910,
    radiusSolar: 2.57,
    radiusPoleSolar: 2.418,
    radiusEqSolar: 2.726,
    radiusDisplay: 'R_pole 2.418 / R_eq 2.726 R☉',
    limbDarkeningU: 0.44,
    gravityDarkeningBeta: 0.231,
    polarTiltDeg: 6.0,
    rotationPeriodDays: 0.71,
    hdrIntensity: 1.66,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'Oblate rapid rotator (P = 0.71 d) · T ∝ g^0.231 · pole tilted ~6° toward viewer (Monnier 2012)',
  },
  'trappist-1': {
    id: 'trappist-1',
    label: 'TRAPPIST-1',
    teffK: 2566,
    radiusSolar: 0.1192,
    radiusDisplay: '0.1192 R☉',
    limbDarkeningU: 0.72,
    hdrIntensity: 1.16,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'M8V ultra-cool dwarf · 7 temperate Earth-sized planets (periods 1.5–19 d)',
  },
  'rx-j1856': {
    id: 'rx-j1856',
    label: 'RX J1856.5-3754',
    teffK: 700_000,
    radiusSolar: 12 / R_SUN_KM,
    radiusKm: 12,
    radiusDisplay: '~10–14 km',
    limbDarkeningU: 0.35,
    hdrIntensity: 3.1, // Tiny sphere + strong bloom
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'Isolated cooling neutron star (~0.7 MK) · quiet thermal emitter, NO beams',
  },
  betelgeuse: {
    id: 'betelgeuse',
    label: 'Betelgeuse',
    teffK: 3600,
    radiusSolar: 764,
    radiusDisplay: '764 R☉',
    limbDarkeningU: 0.78,
    hdrIntensity: 1.38,
    isBlackbody: true,
    hasBeams: false,
    behaviorNote: 'M1-2 Ia-ab red supergiant · 2–3 giant convection cells · asymmetric dust envelope',
  },
  geminga: {
    id: 'geminga',
    label: 'Geminga',
    teffK: 500_000,
    radiusSolar: 12 / R_SUN_KM,
    radiusKm: 12,
    radiusDisplay: '~12 km',
    spinPeriodMs: 237,
    defaultSlowdownFactor: 40,
    limbDarkeningU: 0.35,
    hdrIntensity: 3.15,
    isBlackbody: true,
    hasBeams: true,
    beamKind: 'gamma-only',
    behaviorNote: 'Radio-quiet gamma pulsar (~0.5 MK, P = 237 ms) · gamma beams + Chandra PWN tails',
  },
  'vela-pulsar': {
    id: 'vela-pulsar',
    label: 'Vela Pulsar',
    teffK: 1_000_000,
    radiusSolar: 12 / R_SUN_KM,
    radiusKm: 12,
    radiusDisplay: '~12 km (+ ly-scale nebula)',
    spinPeriodMs: 89,
    defaultSlowdownFactor: 40,
    jetSpeedC: 0.7,
    limbDarkeningU: 0.32,
    hdrIntensity: 3.4,
    isBlackbody: true,
    hasBeams: true,
    beamKind: 'lighthouse-radio-gamma',
    behaviorNote: 'Young pulsar (~1 MK, P = 89 ms) · tilted lighthouse beams · ~0.7c jets · Chandra GLB remnant',
  },
};

export function getStellarPhysics(id: string): StellarPhysicsParams | undefined {
  return STELLAR_PHYSICS_CONFIG[id];
}

/**
 * Computes a multiplier applied to `baseVisualRadius` when True Ratio scale mode
 * is active (focused target). Because the true physical dynamic range spans ~10^8
 * (Betelgeuse 764 R☉ down to a 12 km neutron star), main-sequence and giant stars
 * use true relative ratios around Sol (1 R☉ -> 1.0x), while white dwarfs & neutron
 * stars shrink to a crisp tiny physical core compensated by HDR bloom.
 */
export function computeTrueRatioRadiusMultiplier(
  id: string,
  overviewBaseRadius: number
): number {
  const params = STELLAR_PHYSICS_CONFIG[id];
  if (!params || overviewBaseRadius <= 0) return 1.0;

  // Reference visual scale for 1 R☉ in focused true-ratio inspection
  const solRefRadius = 0.095;
  if (params.radiusKm) {
    // 12 km neutron star (~1.7e-5 R☉): render as tiny HDR pinpoint core so bloom carries luminosity
    return Math.max(0.012, overviewBaseRadius * 0.22) / overviewBaseRadius;
  }
  if (params.radiusSolar < 0.02) {
    // White dwarfs (Sirius B 0.0084 R☉, Van Maanen's 0.011 R☉): tiny crisp sphere + intense bloom
    return Math.max(0.018, overviewBaseRadius * 0.34) / overviewBaseRadius;
  }
  // Supergiant Betelgeuse (764 R☉): dramatic expansion while staying comfortably inside focus framing
  if (params.radiusSolar > 100) {
    const target = Math.min(0.46, solRefRadius * Math.pow(params.radiusSolar, 0.24));
    return target / overviewBaseRadius;
  }
  // True proportional ratios for brown dwarfs, red dwarfs, Sun-like, and A-type stars
  const proportional = solRefRadius * params.radiusSolar;
  const clamped = Math.min(0.28, Math.max(0.022, proportional));
  return clamped / overviewBaseRadius;
}

/**
 * Formats pulsar temperature cleanly (e.g. 5,772 K or 0.7 MK or 276±9 K).
 */
export function formatEffectiveTemp(params: StellarPhysicsParams): string {
  if (params.id === 'wise-0855') return '276 ± 9 K';
  if (params.teffPoleK && params.teffEqK) {
    return `${params.teffPoleK.toLocaleString()} K (pole) → ${params.teffEqK.toLocaleString()} K (eq)`;
  }
  if (params.teffK >= 100_000) {
    const mk = params.teffK / 1_000_000;
    return `~${mk >= 1 ? mk.toFixed(0) : mk.toFixed(1)} MK`;
  }
  if (params.companionTeffK) {
    return `${params.teffK.toLocaleString()} K / ${params.companionTeffK.toLocaleString()} K`;
  }
  return `${params.teffK.toLocaleString()} K`;
}
