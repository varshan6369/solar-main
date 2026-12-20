export type ExoplanetBiome =
  | 'temperate-rocky'
  | 'ocean-hycean'
  | 'lava-world'
  | 'ice-world'
  | 'desert-rocky'
  | 'mini-neptune'
  | 'gas-giant';

export type ExoplanetFilter = 'all' | 'habitable' | 'lava' | 'ocean' | 'ice' | 'gas' | 'nearest';

export interface ExoplanetRecord {
  name: string;
  hostStar: string;
  distanceLy: number;
  radiusEarth: number;
  massEarth: number;
  orbitalPeriodDays: number;
  semiMajorAxisAu: number;
  eqTempK: number;
  insolationFlux: number;
  starTempK: number;
  starRadiusSolar: number;
  spectralType: string;
  discoveryYear: number;
  discoveryMethod: string;
  discoveryFacility: string;
}

export interface ExoplanetDerivedPhysics {
  biome: ExoplanetBiome;
  biomeLabel: string;
  canLandSolid: boolean;
  surfaceModeLabel: string;
  surfaceGravityG: number;
  escapeVelocityKmS: number;
  densityGCC: number;
  earthSimilarityIndex: number;
  tempCelsius: number;
  starColorHex: string;
  skyZenithHex: string;
  skyHorizonHex: string;
  terrainPrimaryHex: string;
  terrainSecondaryHex: string;
  terrainAccentHex: string;
  liquidHex: string | null;
  hasClouds: boolean;
  cloudTintHex: string;
  atmosphereOpacity: number;
  tidallyLocked: boolean;
  apparentStarDeg: number;
  seed: number;
}

export function hashExoplanetName(name: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Approximate Planck blackbody RGB hex for a star effective temperature (2200K - 14000K).
 */
export function starTempToHex(tempK: number): string {
  const t = Math.max(2200, Math.min(14000, tempK)) / 100;
  let r = 255;
  let g = 255;
  let b = 255;

  if (t <= 66) {
    r = 255;
    g = Math.max(0, Math.min(255, 99.4708025861 * Math.log(t) - 161.1195681661));
    b = t <= 19 ? 0 : Math.max(0, Math.min(255, 138.5177312231 * Math.log(t - 10) - 305.0447927307));
  } else {
    r = Math.max(0, Math.min(255, 329.698727446 * Math.pow(t - 60, -0.1332047592)));
    g = Math.max(0, Math.min(255, 288.1221695283 * Math.pow(t - 60, -0.0755148492)));
    b = 255;
  }

  const toHex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function classifyExoplanet(p: ExoplanetRecord): ExoplanetDerivedPhysics {
  const r = Math.max(0.25, p.radiusEarth);
  const m = Math.max(0.02, p.massEarth);
  const surfaceGravityG = Math.round((m / (r * r)) * 100) / 100;
  const escapeVelocityKmS = Math.round(11.186 * Math.sqrt(m / r) * 100) / 100;
  const densityGCC = Math.round(5.51 * (m / (r * r * r)) * 100) / 100;
  const tempCelsius = Math.round(p.eqTempK - 273.15);

  // Schulze-Makuch Earth Similarity Index (radius, density, escape velocity, surface temp)
  const wRadius = Math.pow(1 - Math.abs((r - 1) / (r + 1)), 0.57 / 4);
  const wDensity = Math.pow(1 - Math.abs((densityGCC - 5.51) / (densityGCC + 5.51)), 1.07 / 4);
  const wEscape = Math.pow(1 - Math.abs((escapeVelocityKmS - 11.186) / (escapeVelocityKmS + 11.186)), 0.7 / 4);
  const tSurf = p.eqTempK + (r >= 0.8 && r <= 2.5 ? 25 : 0);
  const wTemp = Math.pow(1 - Math.abs((tSurf - 288) / (tSurf + 288)), 5.58 / 4);
  const earthSimilarityIndex = Math.max(0.01, Math.min(0.99, Math.round(wRadius * wDensity * wEscape * wTemp * 100) / 100));

  const starColorHex = starTempToHex(p.starTempK);
  const tidallyLocked = p.orbitalPeriodDays < 28 && p.starTempK < 4600;
  // Angular diameter of host star from planet surface: 2 * atan(R_star / a)
  const rStarAu = p.starRadiusSolar * 0.00465047;
  const apparentStarDeg = Math.max(
    0.08,
    Math.min(28, Math.round(((2 * Math.atan2(rStarAu, Math.max(0.005, p.semiMajorAxisAu)) * 180) / Math.PI) * 100) / 100)
  );
  const seed = hashExoplanetName(p.name);

  let biome: ExoplanetBiome;
  if (r > 4.2) {
    biome = 'gas-giant';
  } else if (r > 2.35 && p.eqTempK > 380) {
    biome = 'mini-neptune';
  } else if (p.eqTempK >= 950) {
    biome = 'lava-world';
  } else if (p.eqTempK >= 215 && p.eqTempK <= 360 && r >= 1.55 && r <= 3.5) {
    biome = 'ocean-hycean';
  } else if (p.eqTempK >= 195 && p.eqTempK <= 325 && r < 1.55) {
    biome = 'temperate-rocky';
  } else if (p.eqTempK < 195) {
    biome = 'ice-world';
  } else if (r > 2.35) {
    biome = 'mini-neptune';
  } else {
    biome = 'desert-rocky';
  }

  const warmStar = p.starTempK < 3900;

  switch (biome) {
    case 'temperate-rocky':
      return {
        biome,
        biomeLabel: 'Temperate Rocky',
        canLandSolid: true,
        surfaceModeLabel: 'Land on Surface',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: warmStar ? '#241726' : '#0b254a',
        skyHorizonHex: warmStar ? '#c97652' : '#6fb2d9',
        terrainPrimaryHex: warmStar ? '#49423d' : '#4f5d52',
        terrainSecondaryHex: warmStar ? '#7a5c4b' : '#7d8072',
        terrainAccentHex: warmStar ? '#c7b8a8' : '#d8e3e8',
        liquidHex: '#103f5c',
        hasClouds: true,
        cloudTintHex: warmStar ? '#f2d3c2' : '#e6f1f8',
        atmosphereOpacity: 0.72,
        tidallyLocked,
        apparentStarDeg,
        seed,
      };
    case 'ocean-hycean':
      return {
        biome,
        biomeLabel: 'Ocean / Hycean',
        canLandSolid: true,
        surfaceModeLabel: 'Land on Ocean Shelf',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: warmStar ? '#162334' : '#093052',
        skyHorizonHex: warmStar ? '#6aa2a8' : '#58b4c9',
        terrainPrimaryHex: '#253944',
        terrainSecondaryHex: '#435b66',
        terrainAccentHex: '#8eb5c0',
        liquidHex: '#0a4b68',
        hasClouds: true,
        cloudTintHex: '#d9f0f5',
        atmosphereOpacity: 0.85,
        tidallyLocked,
        apparentStarDeg,
        seed,
      };
    case 'lava-world':
      return {
        biome,
        biomeLabel: 'Molten Lava World',
        canLandSolid: true,
        surfaceModeLabel: 'Land on Basalt Ridge',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: '#140709',
        skyHorizonHex: '#7d2814',
        terrainPrimaryHex: '#1f1a1b',
        terrainSecondaryHex: '#3a2c29',
        terrainAccentHex: '#ff6a1a',
        liquidHex: '#ff5210',
        hasClouds: false,
        cloudTintHex: '#b85b3a',
        atmosphereOpacity: 0.55,
        tidallyLocked: p.orbitalPeriodDays < 15,
        apparentStarDeg,
        seed,
      };
    case 'ice-world':
      return {
        biome,
        biomeLabel: 'Cryogenic Ice World',
        canLandSolid: true,
        surfaceModeLabel: 'Land on Ice Sheet',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: '#060c1a',
        skyHorizonHex: warmStar ? '#6d6f8a' : '#77a4c4',
        terrainPrimaryHex: '#8eaec4',
        terrainSecondaryHex: '#bdd6e6',
        terrainAccentHex: '#edf6fc',
        liquidHex: null,
        hasClouds: true,
        cloudTintHex: '#cfe3f0',
        atmosphereOpacity: 0.42,
        tidallyLocked,
        apparentStarDeg,
        seed,
      };
    case 'desert-rocky':
      return {
        biome,
        biomeLabel: 'Arid Super-Earth',
        canLandSolid: true,
        surfaceModeLabel: 'Land on Surface',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: '#241812',
        skyHorizonHex: '#c98a55',
        terrainPrimaryHex: '#734b34',
        terrainSecondaryHex: '#a36f4b',
        terrainAccentHex: '#d6ae84',
        liquidHex: null,
        hasClouds: false,
        cloudTintHex: '#e3bfa0',
        atmosphereOpacity: 0.58,
        tidallyLocked,
        apparentStarDeg,
        seed,
      };
    case 'mini-neptune':
      return {
        biome,
        biomeLabel: 'Mini-Neptune',
        canLandSolid: false,
        surfaceModeLabel: 'Enter Upper Cloud Deck',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: '#0a1c38',
        skyHorizonHex: '#4f92bf',
        terrainPrimaryHex: '#255a8a',
        terrainSecondaryHex: '#4a8eb8',
        terrainAccentHex: '#a7d6ed',
        liquidHex: null,
        hasClouds: true,
        cloudTintHex: '#b8e0f5',
        atmosphereOpacity: 0.95,
        tidallyLocked,
        apparentStarDeg,
        seed,
      };
    case 'gas-giant':
    default: {
      const hot = p.eqTempK > 1000;
      const cobalt = (seed % 3) === 0;
      return {
        biome: 'gas-giant',
        biomeLabel: hot ? 'Hot Jupiter' : 'Gas Giant',
        canLandSolid: false,
        surfaceModeLabel: 'Enter Upper Cloud Deck',
        surfaceGravityG,
        escapeVelocityKmS,
        densityGCC,
        earthSimilarityIndex,
        tempCelsius,
        starColorHex,
        skyZenithHex: cobalt ? '#091a3d' : hot ? '#26110e' : '#1b1612',
        skyHorizonHex: cobalt ? '#3b73c4' : hot ? '#c46339' : '#c99c6b',
        terrainPrimaryHex: cobalt ? '#1c427a' : hot ? '#7d3420' : '#8c694a',
        terrainSecondaryHex: cobalt ? '#427bc2' : hot ? '#b85c37' : '#bfa07e',
        terrainAccentHex: cobalt ? '#96c2f0' : hot ? '#f0a675' : '#e6d3bd',
        liquidHex: null,
        hasClouds: true,
        cloudTintHex: cobalt ? '#a9cdf2' : hot ? '#f5c09d' : '#ebd9c5',
        atmosphereOpacity: 0.96,
        tidallyLocked: hot,
        apparentStarDeg,
        seed,
      };
    }
  }
}

export async function fetchExoplanets(
  filter: ExoplanetFilter,
  query: string,
  limit = 24,
  signal?: AbortSignal
): Promise<{ source: 'live' | 'fallback'; planets: ExoplanetRecord[] }> {
  const params = new URLSearchParams({
    filter,
    limit: String(limit),
  });
  if (query.trim().length > 0) {
    params.set('q', query.trim());
  }
  const res = await fetch(`/api/exoplanets?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Exoplanet archive request failed (${res.status})`);
  }
  const data = (await res.json()) as { source?: string; planets?: ExoplanetRecord[] };
  return {
    source: data.source === 'live' ? 'live' : 'fallback',
    planets: Array.isArray(data.planets) ? data.planets : [],
  };
}
