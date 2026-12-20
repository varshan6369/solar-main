/**
 * NASA Solar System Treks WMTS Terrain Tile Math & Allowlist (Cycle 4)
 *
 * Streams verified OGC equirectangular WMTS tiles from:
 *   https://trek.nasa.gov/tiles/{body}/EQ/{layer}/1.0.0/default/default028mm/{z}/{row}/{col}.{ext}
 * via a same-origin Express caching proxy (`/api/trek/tile/...`).
 */

export type TrekBodyKey = 'moon' | 'mars' | 'mercury' | 'ceres' | 'vesta';
export type TrekLayerMode = 'albedo' | 'relief';
export type TrekDataKind = 'imagery-mosaic' | 'shaded-relief-rgb';

export interface TrekLayerSpec {
  id: string;
  body: TrekBodyKey;
  trekBodyPath: 'Moon' | 'Mars' | 'Mercury' | 'Ceres' | 'Vesta';
  mode: TrekLayerMode;
  /** Explicit data honesty: WMTS JPG/PNG hillshades are RGB visuals, NOT numeric elevation meters */
  dataKind: TrekDataKind;
  supportsNumericElevation: false;
  projection: 'EQ:default028mm';
  label: string;
  attribution: string;
  wmtsLayer: string;
  ext: 'jpg' | 'png';
  maxZoom: number;
  elevationSpanM: number;
}

export const NASA_TREK_LAYERS: Record<string, TrekLayerSpec> = {
  'moon-albedo': {
    id: 'moon-albedo',
    body: 'moon',
    trekBodyPath: 'Moon',
    mode: 'albedo',
    dataKind: 'imagery-mosaic',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'LRO WAC Global Mosaic',
    attribution: 'NASA / GSFC / ASU LRO WAC',
    wmtsLayer: 'LRO_WAC_Mosaic_Global_303ppd_v02',
    ext: 'jpg',
    maxZoom: 6,
    elevationSpanM: 19900,
  },
  'moon-relief': {
    id: 'moon-relief',
    body: 'moon',
    trekBodyPath: 'Moon',
    mode: 'relief',
    dataKind: 'shaded-relief-rgb',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'LRO LOLA Shaded Relief (Visual)',
    attribution: 'NASA / GSFC LRO LOLA',
    wmtsLayer: 'LRO_LOLA_ClrShade_Global_128ppd_v04',
    ext: 'jpg',
    maxZoom: 5,
    elevationSpanM: 19900,
  },
  'mars-albedo': {
    id: 'mars-albedo',
    body: 'mars',
    trekBodyPath: 'Mars',
    mode: 'albedo',
    dataKind: 'imagery-mosaic',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'Viking MDIM2.1 Global Mosaic',
    attribution: 'NASA / USGS Viking Orbiter',
    wmtsLayer: 'Mars_Viking_MDIM21_ClrMosaic_global_232m',
    ext: 'jpg',
    maxZoom: 6,
    elevationSpanM: 29400,
  },
  'mars-relief': {
    id: 'mars-relief',
    body: 'mars',
    trekBodyPath: 'Mars',
    mode: 'relief',
    dataKind: 'shaded-relief-rgb',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'MGS MOLA Shaded Relief (Visual)',
    attribution: 'NASA / MGS MOLA Science Team',
    wmtsLayer: 'Mars_MGS_MOLA_ClrShade_merge_global_463m',
    ext: 'jpg',
    maxZoom: 6,
    elevationSpanM: 29400,
  },
  'mercury-color': {
    id: 'mercury-color',
    body: 'mercury',
    trekBodyPath: 'Mercury',
    mode: 'albedo',
    dataKind: 'imagery-mosaic',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'MESSENGER MDIS Enhanced Color',
    attribution: 'NASA / JHUAPL / Carnegie MESSENGER MDIS',
    wmtsLayer: 'Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m',
    ext: 'jpg',
    maxZoom: 5,
    elevationSpanM: 9850,
  },
  'mercury-bdr': {
    id: 'mercury-bdr',
    body: 'mercury',
    trekBodyPath: 'Mercury',
    mode: 'relief',
    dataKind: 'imagery-mosaic',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'MESSENGER MDIS Monochrome BDR (166m)',
    attribution: 'NASA / JHUAPL / Carnegie MESSENGER MDIS',
    wmtsLayer: 'Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m',
    ext: 'jpg',
    maxZoom: 6,
    elevationSpanM: 9850,
  },
  'ceres-relief': {
    id: 'ceres-relief',
    body: 'ceres',
    trekBodyPath: 'Ceres',
    mode: 'relief',
    dataKind: 'shaded-relief-rgb',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'Dawn FC HAMO Color Shaded Relief (Visual)',
    attribution: 'NASA / JPL-Caltech / UCLA / MPS / DLR Dawn',
    wmtsLayer: 'Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016',
    ext: 'jpg',
    maxZoom: 5,
    elevationSpanM: 15000,
  },
  'vesta-albedo': {
    id: 'vesta-albedo',
    body: 'vesta',
    trekBodyPath: 'Vesta',
    mode: 'albedo',
    dataKind: 'imagery-mosaic',
    supportsNumericElevation: false,
    projection: 'EQ:default028mm',
    label: 'Dawn FC HAMO Global Mosaic (74ppd)',
    attribution: 'NASA / JPL-Caltech / UCLA / MPS / DLR Dawn',
    wmtsLayer: 'Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd',
    ext: 'jpg',
    maxZoom: 5,
    elevationSpanM: 41000,
  },
};

export interface NasaTerrainSite {
  id: string;
  body: TrekBodyKey;
  name: string;
  subtitle: string;
  latDeg: number;
  lonDeg: number;
  defaultZoom: number;
  elevationKm: number;
}

export const NASA_TERRAIN_SITES: ReadonlyArray<NasaTerrainSite> = [
  {
    id: 'moon-apollo11',
    body: 'moon',
    name: 'Tranquility Base (Apollo 11)',
    subtitle: 'Mare Tranquillitatis basaltic plain',
    latDeg: 0.674,
    lonDeg: 23.473,
    defaultZoom: 3,
    elevationKm: -1.9,
  },
  {
    id: 'moon-tycho',
    body: 'moon',
    name: 'Tycho Crater',
    subtitle: '85 km ray crater · central peak',
    latDeg: -43.31,
    lonDeg: -11.36,
    defaultZoom: 3,
    elevationKm: -4.8,
  },
  {
    id: 'moon-copernicus',
    body: 'moon',
    name: 'Copernicus Crater',
    subtitle: '93 km terraced impact basin',
    latDeg: 9.62,
    lonDeg: -20.08,
    defaultZoom: 3,
    elevationKm: -3.8,
  },
  {
    id: 'mars-jezero',
    body: 'mars',
    name: 'Jezero Crater',
    subtitle: 'Perseverance ancient river delta',
    latDeg: 18.38,
    lonDeg: 77.58,
    defaultZoom: 3,
    elevationKm: -2.6,
  },
  {
    id: 'mars-olympus',
    body: 'mars',
    name: 'Olympus Mons',
    subtitle: '21.9 km shield volcano caldera',
    latDeg: 18.65,
    lonDeg: -133.8,
    defaultZoom: 3,
    elevationKm: 21.9,
  },
  {
    id: 'mars-valles',
    body: 'mars',
    name: 'Valles Marineris',
    subtitle: '4,000 km tectonic canyon system',
    latDeg: -13.9,
    lonDeg: -59.2,
    defaultZoom: 3,
    elevationKm: -7.0,
  },
  {
    id: 'mars-gale',
    body: 'mars',
    name: 'Gale Crater (Mount Sharp)',
    subtitle: 'Curiosity layered sedimentary peak',
    latDeg: -5.4,
    lonDeg: 137.8,
    defaultZoom: 3,
    elevationKm: -4.5,
  },
  {
    id: 'mercury-caloris',
    body: 'mercury',
    name: 'Caloris Basin',
    subtitle: '1,550 km ringed impact basin',
    latDeg: 30.5,
    lonDeg: -170.2,
    defaultZoom: 2,
    elevationKm: -2.0,
  },
  {
    id: 'mercury-rachmaninoff',
    body: 'mercury',
    name: 'Rachmaninoff Basin',
    subtitle: '306 km double-ring peak basin',
    latDeg: 27.6,
    lonDeg: 57.6,
    defaultZoom: 3,
    elevationKm: -5.4,
  },
  {
    id: 'ceres-occator',
    body: 'ceres',
    name: 'Occator Crater (Cerealia Facula)',
    subtitle: 'Bright sodium-carbonate salt dome',
    latDeg: 19.82,
    lonDeg: -120.67,
    defaultZoom: 3,
    elevationKm: -3.5,
  },
  {
    id: 'vesta-rheasilvia',
    body: 'vesta',
    name: 'Rheasilvia Basin',
    subtitle: '505 km south-polar impact basin · 22 km peak',
    latDeg: -71.95,
    lonDeg: 86.3,
    defaultZoom: 2,
    elevationKm: 22.0,
  },
];

export function resolveTrekBodyForPlanetName(name: string): TrekBodyKey | null {
  const lower = name.trim().toLowerCase();
  if (lower === 'moon' || lower === 'luna' || lower === 'earth moon') return 'moon';
  if (lower === 'mars') return 'mars';
  if (lower === 'mercury') return 'mercury';
  if (lower === 'ceres') return 'ceres';
  if (lower === 'vesta') return 'vesta';
  return null;
}

export function getTrekLayerSpec(body: TrekBodyKey, mode: TrekLayerMode): TrekLayerSpec {
  const direct = NASA_TREK_LAYERS[`${body}-${mode}`];
  if (direct) return direct;
  const all = Object.values(NASA_TREK_LAYERS);
  return (
    all.find((l) => l.body === body && l.mode === mode) ??
    all.find((l) => l.body === body) ??
    NASA_TREK_LAYERS['moon-albedo']
  );
}

/**
 * Converts planetocentric latitude/longitude into OGC equirectangular WMTS tile indices.
 * For `default028mm` global EQ grids: cols = 2^(z+1), rows = 2^z.
 */
export function latLonToWmtsTile(
  latDeg: number,
  lonDeg: number,
  zoom: number
): { z: number; row: number; col: number; rows: number; cols: number } {
  const z = Math.max(0, Math.min(7, Math.floor(zoom)));
  const rows = 1 << z;
  const cols = 1 << (z + 1);

  const clampedLat = Math.max(-89.999, Math.min(89.999, latDeg));
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360) / 360;
  const normLat = (90 - clampedLat) / 180;

  const col = Math.max(0, Math.min(cols - 1, Math.floor(normLon * cols)));
  const row = Math.max(0, Math.min(rows - 1, Math.floor(normLat * rows)));
  return { z, row, col, rows, cols };
}

/** Validates tile parameters and builds the upstream NASA Trek WMTS URL (for server proxy use). */
export function buildUpstreamTrekTileUrl(
  layerId: string,
  z: number,
  row: number,
  col: number
): { spec: TrekLayerSpec; url: string } | null {
  const spec = NASA_TREK_LAYERS[layerId];
  if (!spec) return null;
  if (!Number.isInteger(z) || z < 0 || z > spec.maxZoom) return null;
  const rows = 1 << z;
  const cols = 1 << (z + 1);
  if (!Number.isInteger(row) || row < 0 || row >= rows) return null;
  if (!Number.isInteger(col) || col < 0 || col >= cols) return null;

  const url = `https://trek.nasa.gov/tiles/${spec.trekBodyPath}/EQ/${spec.wmtsLayer}/1.0.0/default/default028mm/${z}/${row}/${col}.${spec.ext}`;
  return { spec, url };
}

/** Builds same-origin Express proxy URL for browser tile loading (CORS-safe + cached). */
export function buildTrekProxyTileUrl(
  layerId: string,
  z: number,
  row: number,
  col: number
): string {
  return `/api/trek/tile/${encodeURIComponent(layerId)}/${z}/${row}/${col}`;
}

/** Unique cache key including body, layer, and projection to prevent cross-body poisoning. */
export function getTrekTileCacheKey(
  layerId: string,
  z: number,
  row: number,
  col: number
): string {
  const spec = NASA_TREK_LAYERS[layerId];
  const body = spec ? spec.trekBodyPath : 'Unknown';
  const proj = spec ? spec.projection : 'EQ:default028mm';
  return `${body}:${layerId}:${proj}:${z}:${row}:${col}`;
}

/** Per NASA Trek WMTS docs, HTTP 404 signifies no data coverage (do not retry endlessly). */
export function classifyTrekHttpStatus(status: number): 'ok' | 'no-coverage' | 'error' {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 404) return 'no-coverage';
  return 'error';
}

/**
 * Computes approximate above-ground-level (AGL) readout from procedural mesh vertex height
 * (never from RGB hillshade luminance).
 */
export function computeRadarAltitudeAgl(
  cameraY: number,
  groundY: number,
  metersPerUnit = 120
): { meters: number; label: string } {
  const meters = Math.max(0, (cameraY - groundY) * metersPerUnit);
  if (meters >= 1000) {
    return { meters, label: `${(meters / 1000).toFixed(2)} km` };
  }
  return { meters, label: `${Math.round(meters)} m` };
}
