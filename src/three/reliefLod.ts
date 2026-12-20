/**
 * DEM Relief LOD, Frequency Split & VRAM Accounting (PR 4).
 *
 * Safari & Mobile safe height upload:
 *   - Preferred universal format: RG8 packed 16-bit (NearestFilter + manual 4-tap bilinear shader decode)
 *   - Optional probed float format: R16F only when EXT_color_buffer_half_float / EXT_color_buffer_float is verified
 *     (R16F texture sampling itself is core in WebGL2)
 *
 * Complete VRAM accounting (counts albedo + source height + cached Sobel normal map):
 *   - Base albedo 2K RGBA8 w/ mips: ~11.18 MB
 *   - Source height 2K RG8/R16F unmipped (allocated < 13R only): ~4.19 MB
 *   - Cached high-pass Sobel normal map (2K RG8 w/ mips ~5.59 MB or RGBA8 w/ mips ~11.18 MB)
 *   - Total NEW relief VRAM per active body: ~9.79–15.38 MB
 *   - Hard ceiling for new relief VRAM (Mars + Moon simultaneous caches): <= 40 MB
 */

export const DEM_WIDTH = 2048;
export const DEM_HEIGHT = 1024;
// 2048 px equator / 112 Nyquist cycles on a 224×112 high-detail sphere ≈ 18.29 texels/cycle
export const FREQUENCY_SPLIT_TEXELS = 18;
export const LOWPASS_MESH_SEGS_W = 224;
export const LOWPASS_MESH_SEGS_H = 112;

export const RELIEF_LOD_ENTER_MULT = 11; // 11 × sceneRadius
export const RELIEF_LOD_EXIT_MULT = 13;  // 13 × sceneRadius

export const MAX_NEW_RELIEF_VRAM_BYTES = 40 * 1024 * 1024; // 40 MB hard ceiling

// Physical elevation ranges & scale ratios (height span / mean radius)
export const PLANETARY_DEM_SPECS = {
  mars: {
    body: 'mars' as const,
    textureUrl: '/textures/mars_mola_2k_rg8.png',
    minElevKm: -8.2,   // Hellas Planitia
    maxElevKm: 21.2,   // Olympus Mons
    meanRadiusKm: 3389.5,
    approxTexelKm: (2 * Math.PI * 3389.5) / DEM_WIDTH, // ~10.4 km/texel
    get reliefRatio(): number {
      return (this.maxElevKm - this.minElevKm) / this.meanRadiusKm; // ~0.00867 (~0.9%)
    },
  },
  moon: {
    body: 'moon' as const,
    textureUrl: '/textures/moon_lola_2k_rg8.png',
    minElevKm: -9.12,  // South Pole–Aitken Basin
    maxElevKm: 10.78,  // Selenean Summit
    meanRadiusKm: 1737.4,
    approxTexelKm: (2 * Math.PI * 1737.4) / DEM_WIDTH, // ~5.3 km/texel
    get reliefRatio(): number {
      return (this.maxElevKm - this.minElevKm) / this.meanRadiusKm; // ~0.01145 (~1.1%)
    },
  },
} as const;

export const SURFACE_MICRODETAIL_DISCLOSURE =
  'Macro 2K global DEM (~10.4 km/px Mars, ~5.3 km/px Moon) blended with procedural centimeter-to-meter regolith detail normal & roughness.';

export type HeightUploadFormat = 'RG8_PACKED' | 'R16F';

export function selectSafeHeightUploadFormat(hasColorBufferFloat: boolean, preferPacked = true): HeightUploadFormat {
  if (preferPacked || !hasColorBufferFloat) return 'RG8_PACKED';
  return 'R16F';
}

export function getHeightTextureFilterMode(format: HeightUploadFormat): 'nearest' | 'linear' {
  return format === 'RG8_PACKED' ? 'nearest' : 'linear';
}

export function decodePackedRg8Height(hiByte: number, loByte: number): number {
  const hi = Math.max(0, Math.min(255, Math.round(hiByte)));
  const lo = Math.max(0, Math.min(255, Math.round(loByte)));
  return (hi * 256 + lo) / 65535;
}

export function encodePackedRg8Height(norm01: number): [number, number] {
  const q = Math.round(Math.max(0, Math.min(1, norm01)) * 65535);
  return [(q >> 8) & 0xff, q & 0xff];
}

/**
 * Manual 4-tap bilinear decode for NearestFilter-sampled RG8 packed height textures.
 * Prevents byte-wrap spikes (e.g., hi=0/lo=255 blending with hi=1/lo=0 under hardware linear filtering).
 */
export function decodePackedRg8Bilinear(
  sampleRg: (ix: number, iy: number) => readonly [number, number],
  u: number,
  v: number,
  width = DEM_WIDTH,
  height = DEM_HEIGHT
): number {
  const px = u * width - 0.5;
  const py = v * height - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const wrapX = (x: number) => ((x % width) + width) % width;
  const clampY = (y: number) => Math.max(0, Math.min(height - 1, y));

  const [r00, g00] = sampleRg(wrapX(x0), clampY(y0));
  const [r10, g10] = sampleRg(wrapX(x0 + 1), clampY(y0));
  const [r01, g01] = sampleRg(wrapX(x0), clampY(y0 + 1));
  const [r11, g11] = sampleRg(wrapX(x0 + 1), clampY(y0 + 1));

  const h00 = decodePackedRg8Height(r00, g00);
  const h10 = decodePackedRg8Height(r10, g10);
  const h01 = decodePackedRg8Height(r01, g01);
  const h11 = decodePackedRg8Height(r11, g11);

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fy;
}

export const GLSL_SAMPLE_PACKED_RG8_BILINEAR = /* glsl */ `
float decodeRg8Pair(vec2 rg) {
  float hi = floor(clamp(rg.r, 0.0, 1.0) * 255.0 + 0.5);
  float lo = floor(clamp(rg.g, 0.0, 1.0) * 255.0 + 0.5);
  return (hi * 256.0 + lo) / 65535.0;
}

float samplePackedRg8Bilinear(sampler2D demTex, vec2 uv, vec2 texSize) {
  vec2 texel = uv * texSize - 0.5;
  vec2 f = fract(texel);
  vec2 base = (floor(texel) + 0.5) / texSize;
  vec2 step = 1.0 / texSize;
  float h00 = decodeRg8Pair(texture2D(demTex, base).rg);
  float h10 = decodeRg8Pair(texture2D(demTex, base + vec2(step.x, 0.0)).rg);
  float h01 = decodeRg8Pair(texture2D(demTex, base + vec2(0.0, step.y)).rg);
  float h11 = decodeRg8Pair(texture2D(demTex, base + step).rg);
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}
`;

export interface ReliefVramBreakdown {
  albedoBytes: number;
  heightBytes: number;
  sobelNormalBytes: number;
  newReliefBytes: number;
  totalWithAlbedoBytes: number;
}

const MIP_FACTOR = 4 / 3; // exact geometric sum 1 + 1/4 + 1/16 + ...

export function estimateBodyReliefVram(
  width = DEM_WIDTH,
  height = DEM_HEIGHT,
  sobelFormat: 'RG8' | 'RGBA8' = 'RGBA8'
): ReliefVramBreakdown {
  const px = width * height;
  const albedoBytes = Math.round(px * 4 * MIP_FACTOR);
  const heightBytes = px * 2; // RG8 or R16F unmipped (2 bytes/px)
  const sobelBytesPerPx = sobelFormat === 'RG8' ? 2 : 4;
  const sobelNormalBytes = Math.round(px * sobelBytesPerPx * MIP_FACTOR);
  const newReliefBytes = heightBytes + sobelNormalBytes;
  return {
    albedoBytes,
    heightBytes,
    sobelNormalBytes,
    newReliefBytes,
    totalWithAlbedoBytes: albedoBytes + newReliefBytes,
  };
}

export function isWithinNewReliefVramCap(
  activeBodies: number,
  sobelFormat: 'RG8' | 'RGBA8' = 'RGBA8'
): boolean {
  const perBody = estimateBodyReliefVram(DEM_WIDTH, DEM_HEIGHT, sobelFormat).newReliefBytes;
  return activeBodies * perBody <= MAX_NEW_RELIEF_VRAM_BYTES;
}

/**
 * World-space LOD hysteresis:
 *   - Enters high-detail relief when distance < 11 × sceneRadius
 *   - Exits high-detail relief when distance >= 13 × sceneRadius
 *   - Keeps current state inside [11R, 13R) to prevent popping
 */
export function evaluateReliefLodHysteresis(
  distanceWorld: number,
  sceneRadius: number,
  currentlyActive: boolean,
  allowDisplacement = true
): boolean {
  if (!allowDisplacement || sceneRadius <= 0 || !Number.isFinite(distanceWorld)) {
    return false;
  }
  const enterDist = RELIEF_LOD_ENTER_MULT * sceneRadius;
  const exitDist = RELIEF_LOD_EXIT_MULT * sceneRadius;
  if (!currentlyActive && distanceWorld < enterDist) {
    return true;
  }
  if (currentlyActive && distanceWorld >= exitDist) {
    return false;
  }
  return currentlyActive;
}

/**
 * Computes normalized frequency split between low-pass vertex displacement
 * (wavelength >= 18 texels, matching 224×112 sphere Nyquist limit) and
 * high-pass cached Sobel normal detail.
 */
export function computeFrequencySplit(demWidth = DEM_WIDTH): {
  splitTexels: number;
  maxVertexCyclesPerEquator: number;
  meshSegsW: number;
  meshSegsH: number;
  cutoffFraction: number;
} {
  const maxVertexCyclesPerEquator = Math.floor(demWidth / FREQUENCY_SPLIT_TEXELS);
  return {
    splitTexels: FREQUENCY_SPLIT_TEXELS,
    maxVertexCyclesPerEquator,
    meshSegsW: LOWPASS_MESH_SEGS_W,
    meshSegsH: LOWPASS_MESH_SEGS_H,
    cutoffFraction: FREQUENCY_SPLIT_TEXELS / demWidth,
  };
}
