/**
 * Progressive ESA Gaia DR3 Star Streaming & Hybrid WebGPU/WebGL2 Profile (Cycle 3)
 *
 * Provides:
 *  - Strictly validated ADQL cone-search query builder for ESA Gaia DR3 TAP archive
 *  - Conversion of Gaia DR3 astrometric rows (ra, dec, parallax, pmra, pmdec, rv, G, bp-rp)
 *    into 3D ICRS light-year coordinates, 6D velocities, and physically tinted RGB colors
 *  - Deterministic spatial sector bucketing + bounded LRU cache
 *  - Runtime hardware WebGPU vs WebGL2 vs software-WebGL capability profile detector
 */

const DEG_TO_RAD = Math.PI / 180;
const PC_TO_LY = 3.261563777;
/** Gaia DR3 astrometric reference epoch J2016.0 (Julian Date) */
export const GAIA_DR3_EPOCH_JD = 2457389.0;
const DAYS_PER_JULIAN_YEAR = 365.25;
/** 1 mas/yr at 1 pc = 4.74047046 km/s; 1 km/s = 1 / 299792.458 ly/yr = 3.335640952e-6 ly/yr */
const KM_S_TO_LY_YR = 1 / 299_792.458;
const MAS_YR_PC_TO_KM_S = 4.74047046;
/** ESA Gaia Archive synchronous TAP row limit */
export const GAIA_SYNC_TAP_ROW_CAP = 2000;

/**
 * Quotes bare >=16-digit integers in raw TAP JSON text BEFORE JSON.parse so 64-bit
 * Gaia source_id values (which exceed Number.MAX_SAFE_INTEGER) are never silently corrupted.
 */
export function parseGaiaTapJsonSafe(rawText: string): unknown {
  const safe = rawText.replace(/([\[,:\s])(-?\d{16,})(?=[,\s\]}])/g, '$1"$2"');
  return JSON.parse(safe);
}

export interface GaiaConeQueryParams {
  raDeg: number;
  decDeg: number;
  radiusDeg: number;
  maxMag: number;
  limit: number;
}

export interface GaiaRawRow {
  source_id: string | number;
  ra: number;
  dec: number;
  parallax: number | null;
  pmra: number | null;
  pmdec: number | null;
  radial_velocity: number | null;
  phot_g_mean_mag: number;
  bp_rp: number | null;
}

export interface GaiaStreamedStar {
  sourceId: string;
  label: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  parallaxMas: number;
  magG: number;
  bpRp: number;
  pmRaMasYr: number;
  pmDecMasYr: number;
  /** True only when Gaia DR3 provides a measured radial velocity (6D kinematics vs 5D astrometry) */
  hasRadialVelocity: boolean;
  radialVelKmS: number | null;
  referenceEpoch: 'J2016.0';
  /** Unit ICRS sky direction in Three.js-friendly equatorial coords */
  dirX: number;
  dirY: number;
  dirZ: number;
  /** 3D position in light-years */
  xLy: number;
  yLy: number;
  zLy: number;
  /** 3D space velocity in ly/yr */
  vxLyYr: number;
  vyLyYr: number;
  vzLyYr: number;
  rgb: [number, number, number];
}

export type GpuBackendKind = 'webgpu' | 'webgl2' | 'webgl2-software';
export type StarDensityTier = 'auto' | 'balanced' | 'deep';

export interface GpuAccelerationProfile {
  backend: GpuBackendKind;
  label: string;
  webgpuSupported: boolean;
  isSoftwareGl: boolean;
  recommendedStreamBudget: number;
  recommendedMaxMag: number;
  adapterName: string;
}

/**
 * Validates and clamps cone-search numeric parameters to prevent ADQL injection
 * and stay well inside ESA Gaia Archive TAP limits.
 */
export function sanitizeGaiaConeParams(input: Partial<GaiaConeQueryParams>): GaiaConeQueryParams {
  const raRaw = Number(input.raDeg);
  const decRaw = Number(input.decDeg);
  const radRaw = Number(input.radiusDeg);
  const magRaw = Number(input.maxMag);
  const limRaw = Number(input.limit);

  if (!Number.isFinite(raRaw) || !Number.isFinite(decRaw)) {
    throw new Error('Invalid RA/Dec coordinates for Gaia cone query.');
  }

  const raDeg = ((raRaw % 360) + 360) % 360;
  const decDeg = Math.max(-90, Math.min(90, decRaw));
  const radiusDeg = Number.isFinite(radRaw) ? Math.max(0.25, Math.min(12, radRaw)) : 4;
  const maxMag = Number.isFinite(magRaw) ? Math.max(4, Math.min(15.5, magRaw)) : 11.5;
  const limit = Number.isFinite(limRaw) ? Math.max(1, Math.min(1500, Math.round(limRaw))) : 450;

  return { raDeg, decDeg, radiusDeg, maxMag, limit };
}

/**
 * Builds a strictly numeric, injection-safe ADQL query for `gaiadr3.gaia_source`.
 */
export function buildValidatedGaiaAdql(input: Partial<GaiaConeQueryParams>): {
  params: GaiaConeQueryParams;
  adql: string;
} {
  const p = sanitizeGaiaConeParams(input);
  const adql = [
    `SELECT TOP ${p.limit}`,
    `source_id, ra, dec, parallax, parallax_over_error, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp`,
    `FROM gaiadr3.gaia_source`,
    `WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${p.raDeg.toFixed(4)}, ${p.decDeg.toFixed(4)}, ${p.radiusDeg.toFixed(3)}))`,
    `AND phot_g_mean_mag <= ${p.maxMag.toFixed(2)}`,
    `AND parallax IS NOT NULL AND parallax > 0.05 AND parallax_over_error > 10`,
    `ORDER BY phot_g_mean_mag ASC`,
  ].join(' ');
  return { params: p, adql };
}

/** Approximate blackbody sRGB color from Gaia DR3 BP-RP color index (-0.5 blue O/B to +3.5 red M) */
export function bpRpToRgb(bpRp: number): [number, number, number] {
  const c = Math.max(-0.5, Math.min(3.5, Number.isFinite(bpRp) ? bpRp : 0.8));
  if (c < 0.0) {
    const t = (c + 0.5) / 0.5;
    return [0.64 + 0.16 * t, 0.78 + 0.12 * t, 1.0];
  }
  if (c < 0.8) {
    const t = c / 0.8;
    return [0.80 + 0.20 * t, 0.90 + 0.08 * t, 1.0 - 0.08 * t];
  }
  if (c < 1.8) {
    const t = (c - 0.8) / 1.0;
    return [1.0, 0.98 - 0.22 * t, 0.92 - 0.42 * t];
  }
  const t = (c - 1.8) / 1.7;
  return [1.0, 0.76 - 0.30 * t, 0.50 - 0.28 * t];
}

/**
 * Converts a Gaia DR3 TAP row into a 6D light-year kinematic star record.
 */
export function gaiaRowToStreamedStar(row: GaiaRawRow): GaiaStreamedStar | null {
  const ra = Number(row.ra);
  const dec = Number(row.dec);
  const magG = Number(row.phot_g_mean_mag);
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(magG)) return null;

  const plx = row.parallax !== null && Number.isFinite(Number(row.parallax)) && Number(row.parallax) > 0.02
    ? Number(row.parallax)
    : 0.25;
  const distPc = 1000 / plx;
  const distanceLy = distPc * PC_TO_LY;

  const pmRa = row.pmra !== null && Number.isFinite(Number(row.pmra)) ? Number(row.pmra) : 0;
  const pmDec = row.pmdec !== null && Number.isFinite(Number(row.pmdec)) ? Number(row.pmdec) : 0;
  const hasRadialVelocity =
    row.radial_velocity !== null &&
    row.radial_velocity !== undefined &&
    Number.isFinite(Number(row.radial_velocity));
  const rvKmS = hasRadialVelocity ? Number(row.radial_velocity) : 0;
  const bpRp = row.bp_rp !== null && Number.isFinite(Number(row.bp_rp)) ? Number(row.bp_rp) : 0.82;

  const a = ra * DEG_TO_RAD;
  const d = dec * DEG_TO_RAD;
  const cosD = Math.cos(d);
  const sinD = Math.sin(d);
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);

  // ICRS unit triad: rHat (radial), eRa (east), eDec (north)
  const rx = cosD * cosA;
  const ry = cosD * sinA;
  const rz = sinD;

  const eRaX = -sinA;
  const eRaY = cosA;
  const eRaZ = 0;

  const eDecX = -sinD * cosA;
  const eDecY = -sinD * sinA;
  const eDecZ = cosD;

  // Tangent velocities in km/s
  const vRaKmS = MAS_YR_PC_TO_KM_S * pmRa * (1 / plx);
  const vDecKmS = MAS_YR_PC_TO_KM_S * pmDec * (1 / plx);

  const vxKmS = rvKmS * rx + vRaKmS * eRaX + vDecKmS * eDecX;
  const vyKmS = rvKmS * ry + vRaKmS * eRaY + vDecKmS * eDecY;
  const vzKmS = rvKmS * rz + vRaKmS * eRaZ + vDecKmS * eDecZ;

  const sourceId = String(row.source_id);
  return {
    sourceId,
    label: `Gaia DR3 ${sourceId}`,
    raDeg: ra,
    decDeg: dec,
    distanceLy,
    parallaxMas: plx,
    magG,
    bpRp,
    pmRaMasYr: pmRa,
    pmDecMasYr: pmDec,
    hasRadialVelocity,
    radialVelKmS: hasRadialVelocity ? rvKmS : null,
    referenceEpoch: 'J2016.0',
    dirX: rx,
    dirY: rz, // Y-up convention for sky dome
    dirZ: -ry,
    xLy: rx * distanceLy,
    yLy: rz * distanceLy,
    zLy: -ry * distanceLy,
    vxLyYr: vxKmS * KM_S_TO_LY_YR,
    vyLyYr: vzKmS * KM_S_TO_LY_YR,
    vzLyYr: -vyKmS * KM_S_TO_LY_YR,
    rgb: bpRpToRgb(bpRp),
  };
}

/**
 * Propagates a Gaia DR3 star from its J2016.0 reference epoch to any target Julian Date
 * using its measured proper motion (and radial velocity when present).
 */
export function propagateGaiaStarToJd(
  star: GaiaStreamedStar,
  targetJd: number
): { xLy: number; yLy: number; zLy: number; dtYears: number } {
  const dtYears = (targetJd - GAIA_DR3_EPOCH_JD) / DAYS_PER_JULIAN_YEAR;
  return {
    xLy: star.xLy + star.vxLyYr * dtYears,
    yLy: star.yLy + star.vyLyYr * dtYears,
    zLy: star.zLy + star.vzLyYr * dtYears,
    dtYears,
  };
}

/** Deterministic spatial grid bucket key for progressive cone streaming */
export function getGaiaSectorKey(raDeg: number, decDeg: number, gridDeg = 10): string {
  const step = Math.max(2, gridDeg);
  const raNorm = ((raDeg % 360) + 360) % 360;
  const decClamped = Math.max(-90, Math.min(90, decDeg));
  const rBin = Math.floor(raNorm / step);
  const dBin = Math.floor((decClamped + 90) / step);
  return `g${step}:${rBin}:${dBin}`;
}

/** Bounded LRU cache storing streamed Gaia DR3 star sectors within a target GPU star budget */
export class GaiaSectorCache {
  private map = new Map<string, GaiaStreamedStar[]>();
  private totalStars = 0;

  constructor(private maxStars = 25000) {}

  setBudget(maxStars: number): void {
    this.maxStars = Math.max(500, Math.round(maxStars));
    this.evictIfNeeded();
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): GaiaStreamedStar[] | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Refresh LRU order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, stars: GaiaStreamedStar[]): void {
    const existing = this.map.get(key);
    if (existing) {
      this.totalStars -= existing.length;
      this.map.delete(key);
    }
    this.map.set(key, stars);
    this.totalStars += stars.length;
    this.evictIfNeeded();
  }

  getTotalStars(): number {
    return this.totalStars;
  }

  getSectorCount(): number {
    return this.map.size;
  }

  getAllStars(): GaiaStreamedStar[] {
    const merged: GaiaStreamedStar[] = [];
    for (const list of this.map.values()) {
      for (const s of list) merged.push(s);
    }
    return merged;
  }

  clear(): void {
    this.map.clear();
    this.totalStars = 0;
  }

  private evictIfNeeded(): void {
    while (this.totalStars > this.maxStars && this.map.size > 1) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const old = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (old) this.totalStars -= old.length;
    }
  }
}

/**
 * Probes real browser GPU capability: WebGPU adapter vs WebGL2 hardware vs software WebGL.
 * Safe to invoke in both browser and Node unit-test environments.
 */
export async function detectGpuAccelerationProfile(): Promise<GpuAccelerationProfile> {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') {
    return {
      backend: 'webgl2',
      label: 'WebGL2 Standard',
      webgpuSupported: false,
      isSoftwareGl: false,
      recommendedStreamBudget: 18000,
      recommendedMaxMag: 11.5,
      adapterName: 'Headless',
    };
  }

  let isSoftwareGl = false;
  let glRenderer = 'WebGL2 GPU';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) {
      isSoftwareGl = true;
      glRenderer = 'Unavailable';
    } else {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      glRenderer = String(gl.getParameter(param) || 'WebGL2 GPU');
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(glRenderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    isSoftwareGl = true;
  }

  if (!isSoftwareGl && 'gpu' in navigator) {
    try {
      const gpuObj = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ info?: { device?: string; vendor?: string } } | null> } }).gpu;
      const adapter = await gpuObj?.requestAdapter();
      if (adapter) {
        const name = adapter.info?.device || adapter.info?.vendor || glRenderer;
        return {
          backend: 'webgpu',
          label: 'WebGPU Accelerated',
          webgpuSupported: true,
          isSoftwareGl: false,
          recommendedStreamBudget: 60000,
          recommendedMaxMag: 13.0,
          adapterName: name,
        };
      }
    } catch {
      // Fall through cleanly to WebGL2 hardware
    }
  }

  if (isSoftwareGl) {
    return {
      backend: 'webgl2-software',
      label: 'WebGL2 Compatibility',
      webgpuSupported: false,
      isSoftwareGl: true,
      recommendedStreamBudget: 4000,
      recommendedMaxMag: 9.5,
      adapterName: glRenderer,
    };
  }

  return {
    backend: 'webgl2',
    label: 'WebGL2 Hardware',
    webgpuSupported: false,
    isSoftwareGl: false,
    recommendedStreamBudget: 20000,
    recommendedMaxMag: 11.5,
    adapterName: glRenderer,
  };
}
