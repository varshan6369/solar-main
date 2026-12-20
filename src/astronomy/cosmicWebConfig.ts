/**
 * Centralized, editable configuration for the Local Group, Virgo/Laniakea Supercluster,
 * and Observable Universe Cosmic Web shaders, palettes, particle budgets, and filaments.
 *
 * Modify any constant here to tune aesthetics, scientific layout, or GPU budgets in one place.
 * All runtime sliders in the Cosmic Web HUD directly mutate `CosmicWebSettings` via GPU uniforms
 * with zero geometry rebuilds.
 */

export type CosmicWebMode = 'composite' | 'dark-matter' | 'thermal-gas';

export interface CosmicWebSettings {
  mode: CosmicWebMode;
  /** Master filament brightness multiplier (0.25 .. 2.0) */
  filamentIntensity: number;
  /** IllustrisTNG-style shock-heated WHIM / AGN core gas glow (0.0 .. 2.0) */
  thermalIntensity: number;
  /** Gravitational accretion flow speed along filaments (0.0 .. 2.5) */
  flowSpeed: number;
  /** Luminous supercluster knot / core brightness (0.3 .. 2.0) */
  nodeGlow: number;
  /** Toggle individual Hubble-sequence optical galaxy sprites */
  showGalaxies: boolean;
}

export const DEFAULT_COSMIC_WEB_SETTINGS: CosmicWebSettings = {
  mode: 'composite',
  filamentIntensity: 1.38,
  thermalIntensity: 0.85,
  flowSpeed: 0.8,
  nodeGlow: 1.18,
  showGalaxies: true,
};

export interface CosmicWebModeWeights {
  label: string;
  shortDesc: string;
  darkMatterWeight: number;
  thermalWeight: number;
  opticalWeight: number;
  /** Default thermal bubble opacity multiplier for this mode */
  thermalHaloBoost: number;
}

/** Smoothly blended in GLSL when the user switches Cosmic Web visualization modes. */
export const COSMIC_WEB_MODE_PRESETS: Record<CosmicWebMode, CosmicWebModeWeights> = {
  composite: {
    label: 'Composite',
    shortDesc: 'Dense indigo-violet cosmic web foam with subtle cluster knots',
    darkMatterWeight: 1.25,
    thermalWeight: 0.14,
    opticalWeight: 0.24,
    thermalHaloBoost: 0.22,
  },
  'dark-matter': {
    label: 'Dark Matter',
    shortDesc: 'Millennium-style indigo-violet halo filaments & gold nodes',
    darkMatterWeight: 1.22,
    thermalWeight: 0.04,
    opticalWeight: 0.28,
    thermalHaloBoost: 0.14,
  },
  'thermal-gas': {
    label: 'Thermal Gas',
    shortDesc: 'IllustrisTNG shock-heated WHIM (10⁷ K) & AGN feedback cores',
    darkMatterWeight: 0.26,
    thermalWeight: 1.28,
    opticalWeight: 0.24,
    thermalHaloBoost: 1.38,
  },
};

export type GpuQualityTier = 'low' | 'medium' | 'high';

export const GPU_QUALITY_MULTIPLIERS: Record<GpuQualityTier, number> = {
  low: 0.45,
  medium: 0.75,
  high: 1.0,
};

/**
 * Capability-based device-tier GPU quality helper for cosmic web particle budgets.
 * Evaluates hardwareConcurrency, deviceMemory, Save-Data, reduced motion, and WebGL limits
 * (no user-agent quality heuristics).
 */
export function detectAutoGpuTier(_unusedFlag = false, gl?: WebGLRenderingContext | WebGL2RenderingContext | null): GpuQualityTier {
  if (typeof navigator === 'undefined') return 'high';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 8;
  const saveData = Boolean(nav.connection?.saveData);
  let maxTex = 8192;
  let isSoftwareOrLow = false;
  if (gl) {
    try {
      maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      if (/swiftshader|llvmpipe|software|mali-4|adreno 3|intel hd 4/i.test(rendererStr)) {
        isSoftwareOrLow = true;
      }
    } catch {
      // Ignore restricted context query
    }
  }
  if (isSoftwareOrLow || saveData || maxTex < 4096 || cores <= 2 || mem <= 2) return 'low';
  if (cores <= 4 || mem <= 4) return 'medium';
  return 'high';
}

/** Editable color palettes matching the reference video: monochrome silver-white Laniakea -> velvety indigo/violet/magenta Cosmic Web over #000000. */
export const COSMIC_WEB_PALETTES = {
  darkMatter: {
    voidEdge: '#14033B',     // deep midnight indigo void-wall fringe enclosing pitch-black voids
    filament: '#3B0DA8',     // rich royal violet sponge filament wall
    ridge: '#721CEB',        // electric violet triple-junction spine
    nodeCore: '#B84DFF',     // vivid magenta-violet supercluster intersection
  },
  silverWeb: {
    voidEdge: '#181C24',     // subtle slate-black outer sheet fringe
    filament: '#495261',     // cool graphite filament bridge
    ridge: '#9AA4B4',        // monochrome silver Laniakea watershed stream
    nodeCore: '#DCE2EC',     // crisp silver-white cluster node peak
  },
  thermalGas: {
    coolInfall: '#38bdf8',   // cool cyan accreting gas streams
    warmFilament: '#7B3FF2', // electric violet shock-heated WHIM
    hotCore: '#c4b5fd',      // luminous soft-violet intracluster peak
    agnWhite: '#f5f3ff',     // incandescent cluster core peak
    outflowRed: '#4B1FD1',   // deep indigo AGN feedback shell
  },
  optical: {
    spiralBlue: '#b8d4ff',
    warmGold: '#e5e7eb',
    coreIvory: '#f8fafc',
  },
} as const;

/** Editable 3D Voronoi Cosmic Web & cavernous void topology parameters. */
export const VORONOI_WEB_CONFIG = {
  /** Number of 3D Voronoi void cells inside the Cosmic Web flythrough tier */
  cosmicWebVoidCells: 72,
  /** Number of 3D Voronoi void cells inside the Observable Universe CMB sphere */
  universeVoidCells: 78,
  /** Relative distance difference `|d2 - d1| / (d1 + d2)` defining thin void-bounding sheet walls */
  wallThreshold: 0.092,
  /** Relative distance difference `|d3 - d2| / (d1 + d2)` defining crisp triple-junction filament spines */
  edgeThreshold: 0.098,
  /** Minimum normalized cavity radius kept pitch-black inside every Voronoi cell (`d1 / d2 < cutoff`) */
  voidInteriorCutoff: 0.72,
  /** Multi-octave curl displacement frequency and amplitude warping straight Voronoi walls into neural filaments */
  curlFreqPrimary: 0.021,
  curlAmpPrimary: 14.0,
  curlFreqFine: 0.068,
  curlAmpFine: 5.0,
  /** Fraction of Voronoi particles allocated to: [triple-junction spines, void sheet walls, vertex knots, micro-galaxies] */
  layerRatios: {
    spines: 0.49,
    walls: 0.30,
    knots: 0.12,
    tracers: 0.09,
  },
} as const;

/** Editable swirling micro-galaxy cluster swarm parameters (replaces all solid sphere blobs). */
export const CLUSTER_SWARM_CONFIG = {
  /** NFW-like radial concentration exponent (higher = denser luminous core) */
  nfwExponent: 1.85,
  /** Virial angular swirl speed multiplier (rad/s baseline before 1/sqrt(r) Keplerian scaling) */
  baseSwirlSpeed: 0.16,
  /** Subtle thermal intracluster breathing frequency (rad/s) and amplitude */
  breathFreq: 0.45,
  breathAmp: 0.045,
  /** Particle counts per cluster swarm across tiers (desktop high preset, scaled automatically by GPU tier) */
  particlesPerCluster: {
    localgroupDwarf: 260,
    localgroupSpiralHalo: 340,
    virgoCore: 920,
    virgoGroup: 340,
    superclusterMajor: 620,
    superclusterMinor: 310,
    cosmicWebKnot: 480,
    universeWall: 760,
    universeNode: 460,
  },
} as const;

export interface CosmicWebBudget {
  universeNodeCount: number;
  universeVoidCount: number;
  universeMaxEdgeLen: number;
  universeFilamentParticles: number;
  universeTendrilParticles: number;
  universeThermalHalos: number;
  universeGalaxySprites: number;
  superclusterFilamentParticles: number;
  superclusterGalaxySprites: number;
  virgoFilamentParticles: number;
  virgoGalaxySprites: number;
  cosmicWebNodeCount: number;
  cosmicWebVoidCount: number;
  cosmicWebFilamentParticles: number;
  cosmicWebTendrilParticles: number;
  cosmicWebThermalHalos: number;
  localGroupStreamParticles: number;
  localGroupGalaxySprites: number;
  localGroupDeepFieldCount: number;
}

/** Tuned GPU particle budgets — batched into 1 draw call per layer for smooth 60 FPS. */
export const COSMIC_WEB_BUDGETS: { desktop: CosmicWebBudget; mobile: CosmicWebBudget } = {
  desktop: {
    universeNodeCount: 280,
    universeVoidCount: 78,
    universeMaxEdgeLen: 84,
    universeFilamentParticles: 82_000,
    universeTendrilParticles: 32_000,
    universeThermalHalos: 96,
    universeGalaxySprites: 3_600,
    superclusterFilamentParticles: 24_000,
    superclusterGalaxySprites: 2_300,
    virgoFilamentParticles: 18_000,
    virgoGalaxySprites: 2_200,
    cosmicWebNodeCount: 300,
    cosmicWebVoidCount: 72,
    cosmicWebFilamentParticles: 76_000,
    cosmicWebTendrilParticles: 28_000,
    cosmicWebThermalHalos: 112,
    localGroupStreamParticles: 2_200,
    localGroupGalaxySprites: 960,
    localGroupDeepFieldCount: 1_900,
  },
  mobile: {
    universeNodeCount: 165,
    universeVoidCount: 44,
    universeMaxEdgeLen: 102,
    universeFilamentParticles: 26_000,
    universeTendrilParticles: 10_000,
    universeThermalHalos: 48,
    universeGalaxySprites: 1_450,
    superclusterFilamentParticles: 9_200,
    superclusterGalaxySprites: 980,
    virgoFilamentParticles: 7_400,
    virgoGalaxySprites: 920,
    cosmicWebNodeCount: 175,
    cosmicWebVoidCount: 44,
    cosmicWebFilamentParticles: 26_000,
    cosmicWebTendrilParticles: 10_000,
    cosmicWebThermalHalos: 54,
    localGroupStreamParticles: 1_050,
    localGroupGalaxySprites: 480,
    localGroupDeepFieldCount: 850,
  },
};

/** Returns a capability-tier-scaled budget so all GPUs maintain smooth frame rates. */
export function getScaledCosmicWebBudget(_unusedFlag = false, gpuTier?: GpuQualityTier): CosmicWebBudget {
  const tier = gpuTier ?? detectAutoGpuTier(false);
  const base = COSMIC_WEB_BUDGETS.desktop;
  const mult = GPU_QUALITY_MULTIPLIERS[tier];
  const scale = (n: number, min = 12) => Math.max(min, Math.round(n * mult));
  return {
    universeNodeCount: scale(base.universeNodeCount, 90),
    universeVoidCount: base.universeVoidCount,
    universeMaxEdgeLen: base.universeMaxEdgeLen,
    universeFilamentParticles: scale(base.universeFilamentParticles, 8000),
    universeTendrilParticles: scale(base.universeTendrilParticles, 3200),
    universeThermalHalos: scale(base.universeThermalHalos, 40),
    universeGalaxySprites: scale(base.universeGalaxySprites, 700),
    superclusterFilamentParticles: scale(base.superclusterFilamentParticles, 4500),
    superclusterGalaxySprites: scale(base.superclusterGalaxySprites, 600),
    virgoFilamentParticles: scale(base.virgoFilamentParticles, 4000),
    virgoGalaxySprites: scale(base.virgoGalaxySprites, 600),
    cosmicWebNodeCount: scale(base.cosmicWebNodeCount, 100),
    cosmicWebVoidCount: base.cosmicWebVoidCount,
    cosmicWebFilamentParticles: scale(base.cosmicWebFilamentParticles, 10000),
    cosmicWebTendrilParticles: scale(base.cosmicWebTendrilParticles, 3800),
    cosmicWebThermalHalos: scale(base.cosmicWebThermalHalos, 45),
    localGroupStreamParticles: scale(base.localGroupStreamParticles, 700),
    localGroupGalaxySprites: scale(base.localGroupGalaxySprites, 350),
    localGroupDeepFieldCount: scale(base.localGroupDeepFieldCount, 600),
  };
}

/** Hard spherical margin inside `UNIVERSE_CMB_RADIUS_UNITS` so the dense cosmic web fills right to the observable edge with zero empty moat. */
export const UNIVERSE_WEB_CMB_CLAMP_RATIO = 0.985;

export interface FilamentLinkDef {
  from: string;
  to: string;
  /** Relative particle density weight (0.4 .. 2.2) */
  weight: number;
  /** Perpendicular spread in scene units (tighter = crisper ribbon) */
  spread: number;
  /** Thermal WHIM gas richness (0.2 .. 1.4) */
  thermal: number;
  /** Gentle Bezier vertical arch offset */
  archY?: number;
}

/**
 * Declarative Cosmicflows-4 / Virgo-Laniakea filament graph.
 * Add, remove, or re-weight any edge here to reshape the supercluster web.
 * Orientation is from lighter group (`from`) -> heavier gravitational hub (`to`) for infall flow.
 */
export const SUPERCLUSTER_FILAMENT_LINKS: readonly FilamentLinkDef[] = [
  // Local Volume & Virgo Supercluster atlas streams (centered on Virgo Cluster / M87)
  { from: 'sc-local-group', to: 'sc-virgo', weight: 1.45, spread: 2.3, thermal: 0.72, archY: 2.2 },
  { from: 'sc-centaurus-a', to: 'sc-local-group', weight: 1.05, spread: 1.8, thermal: 0.55, archY: -1.4 },
  { from: 'sc-centaurus-a', to: 'sc-virgo', weight: 1.15, spread: 2.6, thermal: 0.65, archY: -2.5 },
  { from: 'sc-m81', to: 'sc-local-group', weight: 0.95, spread: 1.6, thermal: 0.48, archY: 1.5 },
  { from: 'sc-m81', to: 'sc-m101', weight: 0.95, spread: 1.9, thermal: 0.45, archY: 1.2 },
  { from: 'sc-m101', to: 'sc-canes-venatici', weight: 1.05, spread: 2.1, thermal: 0.52, archY: 1.8 },
  { from: 'sc-canes-venatici', to: 'sc-virgo', weight: 1.35, spread: 2.4, thermal: 0.78, archY: 2.0 },
  { from: 'sc-m101', to: 'sc-ursa-major', weight: 1.10, spread: 2.5, thermal: 0.58, archY: 2.4 },
  { from: 'sc-ursa-major', to: 'sc-virgo', weight: 1.40, spread: 2.9, thermal: 0.85, archY: 3.1 },
  { from: 'sc-leo-i', to: 'sc-virgo', weight: 1.25, spread: 2.2, thermal: 0.72, archY: -1.6 },
  { from: 'sc-leo-ii', to: 'sc-leo-i', weight: 0.95, spread: 2.6, thermal: 0.55, archY: -2.2 },
  { from: 'sc-leo-ii', to: 'sc-virgo', weight: 1.05, spread: 3.0, thermal: 0.62, archY: -2.8 },
  { from: 'sc-fornax', to: 'sc-local-group', weight: 1.00, spread: 3.0, thermal: 0.58, archY: -2.4 },
  { from: 'sc-fornax', to: 'sc-centaurus-a', weight: 0.90, spread: 2.8, thermal: 0.50, archY: -2.0 },

  // Laniakea major gravitational basin highways (Tully et al. 2014 / CF4 2023)
  { from: 'sc-virgo', to: 'sc-centaurus', weight: 1.75, spread: 4.2, thermal: 1.10, archY: 4.5 },
  { from: 'sc-virgo', to: 'sc-great-attractor', weight: 1.85, spread: 4.8, thermal: 1.18, archY: 6.2 },
  { from: 'sc-hydra', to: 'sc-centaurus', weight: 1.45, spread: 3.8, thermal: 0.96, archY: -3.8 },
  { from: 'sc-hydra', to: 'sc-great-attractor', weight: 1.55, spread: 4.4, thermal: 1.05, archY: -4.2 },
  { from: 'sc-centaurus', to: 'sc-great-attractor', weight: 2.05, spread: 4.0, thermal: 1.32, archY: 2.0 },
  { from: 'sc-fornax', to: 'sc-hydra', weight: 1.00, spread: 4.2, thermal: 0.62, archY: -5.0 },
  { from: 'sc-local-group', to: 'sc-great-attractor', weight: 1.15, spread: 4.6, thermal: 0.72, archY: 5.5 },

  // Outer supercluster bridges (Coma Wall, Shapley concentration, Perseus-Pisces ridge)
  { from: 'sc-great-attractor', to: 'sc-shapley', weight: 2.20, spread: 6.4, thermal: 1.40, archY: 10.5 },
  { from: 'sc-virgo', to: 'sc-coma', weight: 1.60, spread: 5.6, thermal: 1.05, archY: 8.5 },
  { from: 'sc-ursa-major', to: 'sc-coma', weight: 1.15, spread: 5.2, thermal: 0.75, archY: 7.0 },
  { from: 'sc-leo-ii', to: 'sc-coma', weight: 0.95, spread: 5.4, thermal: 0.64, archY: 4.2 },
  { from: 'sc-fornax', to: 'sc-perseus-pisces', weight: 1.05, spread: 5.8, thermal: 0.68, archY: -6.0 },
];

/** Cluster IDs receiving volumetric IllustrisTNG-style shock-heated ICM halos in `supercluster`. */
export const SUPERCLUSTER_THERMAL_HUBS: ReadonlyArray<{
  id: string;
  radius: number;
  intensity: number;
  hotBias: number;
}> = [
  { id: 'sc-virgo', radius: 34, intensity: 1.18, hotBias: 0.92 },
  { id: 'sc-great-attractor', radius: 46, intensity: 1.32, hotBias: 1.0 },
  { id: 'sc-shapley', radius: 56, intensity: 1.38, hotBias: 1.0 },
  { id: 'sc-coma', radius: 40, intensity: 1.12, hotBias: 0.88 },
  { id: 'sc-centaurus', radius: 32, intensity: 0.98, hotBias: 0.82 },
  { id: 'sc-hydra', radius: 28, intensity: 0.86, hotBias: 0.74 },
  { id: 'sc-perseus-pisces', radius: 36, intensity: 0.90, hotBias: 0.78 },
  { id: 'sc-fornax', radius: 22, intensity: 0.68, hotBias: 0.62 },
  { id: 'sc-ursa-major', radius: 20, intensity: 0.60, hotBias: 0.54 },
  { id: 'sc-canes-venatici', radius: 18, intensity: 0.56, hotBias: 0.52 },
  { id: 'sc-centaurus-a', radius: 16, intensity: 0.64, hotBias: 0.68 },
  { id: 'sc-leo-i', radius: 16, intensity: 0.54, hotBias: 0.50 },
  { id: 'sc-m101', radius: 14, intensity: 0.46, hotBias: 0.42 },
];

/** Dedicated Virgo Supercluster / Local Volume Cosmicflows-4 filament graph (`virgo` tier). */
export const VIRGO_FILAMENT_LINKS: readonly FilamentLinkDef[] = [
  { from: 'vg-local-group', to: 'vg-virgo-core', weight: 1.8, spread: 4.8, thermal: 0.85, archY: 4.0 },
  { from: 'vg-centaurus-a', to: 'vg-local-group', weight: 1.35, spread: 3.6, thermal: 0.62, archY: -2.6 },
  { from: 'vg-centaurus-a', to: 'vg-virgo-core', weight: 1.5, spread: 5.2, thermal: 0.78, archY: -4.2 },
  { from: 'vg-m81', to: 'vg-local-group', weight: 1.2, spread: 3.2, thermal: 0.55, archY: 3.0 },
  { from: 'vg-m81', to: 'vg-virgo-core', weight: 1.25, spread: 4.6, thermal: 0.65, archY: 5.2 },
  { from: 'vg-canes-venatici', to: 'vg-virgo-core', weight: 1.75, spread: 4.8, thermal: 0.92, archY: 4.5 },
  { from: 'vg-centaurus-a', to: 'vg-canes-venatici', weight: 1.05, spread: 5.0, thermal: 0.52, archY: 2.0 },
  { from: 'vg-m101', to: 'vg-canes-venatici', weight: 1.25, spread: 4.2, thermal: 0.62, archY: 3.4 },
  { from: 'vg-m101', to: 'vg-ursa-major', weight: 1.4, spread: 4.8, thermal: 0.68, archY: 4.0 },
  { from: 'vg-ursa-major', to: 'vg-virgo-core', weight: 1.85, spread: 5.5, thermal: 0.95, archY: 5.5 },
  { from: 'vg-leo-i', to: 'vg-virgo-core', weight: 1.65, spread: 4.6, thermal: 0.88, archY: -3.2 },
  { from: 'vg-leo-ii', to: 'vg-leo-i', weight: 1.3, spread: 4.8, thermal: 0.64, archY: -3.8 },
  { from: 'vg-leo-ii', to: 'vg-virgo-core', weight: 1.25, spread: 5.8, thermal: 0.72, archY: -4.6 },
  { from: 'vg-fornax', to: 'vg-local-group', weight: 1.2, spread: 5.4, thermal: 0.62, archY: -4.0 },
  { from: 'vg-fornax', to: 'vg-centaurus-a', weight: 1.15, spread: 4.9, thermal: 0.58, archY: -3.2 },
  { from: 'vg-m81', to: 'vg-leo-i', weight: 0.95, spread: 5.6, thermal: 0.48, archY: 1.6 },
];

export const VIRGO_THERMAL_HUBS: ReadonlyArray<{
  id: string;
  radius: number;
  intensity: number;
  hotBias: number;
}> = [
  { id: 'vg-virgo-core', radius: 52, intensity: 1.42, hotBias: 1.0 },
  { id: 'vg-ursa-major', radius: 28, intensity: 0.82, hotBias: 0.65 },
  { id: 'vg-fornax', radius: 28, intensity: 0.86, hotBias: 0.72 },
  { id: 'vg-canes-venatici', radius: 26, intensity: 0.78, hotBias: 0.64 },
  { id: 'vg-leo-i', radius: 24, intensity: 0.76, hotBias: 0.68 },
  { id: 'vg-centaurus-a', radius: 22, intensity: 0.78, hotBias: 0.74 },
  { id: 'vg-m101', radius: 20, intensity: 0.62, hotBias: 0.52 },
  { id: 'vg-leo-ii', radius: 22, intensity: 0.66, hotBias: 0.56 },
  { id: 'vg-m81', radius: 18, intensity: 0.58, hotBias: 0.48 },
  { id: 'vg-local-group', radius: 18, intensity: 0.64, hotBias: 0.45 },
];
