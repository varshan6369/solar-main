/**
 * Pure HEALPix (nested scheme) & HiPS survey tile addressing helpers.
 * Compatible with CDS Alasky (DSS2 Color) and IRSA (2MASS Color) HiPS directory layout:
 * `{base}/Norder{depth}/Dir{floor(ipix/10000)*10000}/Npix{ipix}.jpg`
 */

import type { Vec3d } from './floatingOrigin';

export type SkySurveyId = 'dss2-color' | '2mass-color' | 'minimal-stars';

export interface HipsSurveySpec {
  id: SkySurveyId;
  label: string;
  baseUrl: string;
  maxOrder: number;
  ext: 'jpg' | 'png';
  attribution: string;
}

export const HIPS_SURVEYS: Record<Exclude<SkySurveyId, 'minimal-stars'>, HipsSurveySpec> = {
  'dss2-color': {
    id: 'dss2-color',
    label: 'DSS2 Color',
    baseUrl: 'https://alasky.cds.unistra.fr/DSS/DSSColor',
    maxOrder: 4,
    ext: 'jpg',
    attribution: 'CDS / STScI Digitized Sky Survey 2',
  },
  '2mass-color': {
    id: '2mass-color',
    label: '2MASS IR',
    baseUrl: 'https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color',
    maxOrder: 4,
    ext: 'jpg',
    attribution: 'IPAC / CDS 2MASS All-Sky Survey',
  },
};

export interface HipsTileCoord {
  order: number;
  npix: number;
  dirBucket: number;
  centerIcrs: Vec3d;
}

/** Returns exact CDS/IVOA HiPS directory bucket (`floor(ipix / 10000) * 10000`). */
export function hipsDirBucket(npix: number): number {
  return Math.floor(Math.max(0, npix) / 10_000) * 10_000;
}

/** Total number of HEALPix tiles across the full sky at nested order `k`. */
export function hipsTileCount(order: number): number {
  const nside = 2 ** order;
  return 12 * nside * nside;
}

/** Constructs upstream HiPS URL matching the IVOA HiPS 1.0 specification. */
export function buildUpstreamHipsUrl(
  survey: Exclude<SkySurveyId, 'minimal-stars'>,
  order: number,
  npix: number
): string {
  const spec = HIPS_SURVEYS[survey];
  const dir = hipsDirBucket(npix);
  return `${spec.baseUrl}/Norder${order}/Dir${dir}/Npix${npix}.${spec.ext}`;
}

/** Constructs local cached proxy URL served by Express `/api/hips/:survey/:order/:npix`. */
export function buildLocalHipsProxyUrl(
  survey: Exclude<SkySurveyId, 'minimal-stars'>,
  order: number,
  npix: number
): string {
  return `/api/hips/${survey}/${order}/${npix}`;
}

/**
 * De-interleaves even/odd bits of a nested HEALPix Morton/Z-order index into `(x, y)`
 * face coordinates without 32-bit signed bitwise truncation (exact up to order 25 in IEEE-754).
 */
export function mortonUnpack(p: number): [number, number] {
  let rem = Math.floor(Math.max(0, p));
  let x = 0;
  let y = 0;
  let scale = 1;
  while (rem > 0) {
    const pair = rem % 4;
    if (pair & 1) x += scale;
    if (pair & 2) y += scale;
    rem = Math.floor(rem / 4);
    scale *= 2;
  }
  return [x, y];
}

// HEALPix base-pixel grid offsets (Górski et al. 2005, ApJ 622, 759)
const JRLL = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const JPLL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];

/**
 * Conservative angular cap radius (radians) enclosing any nested HEALPix pixel at `level`,
 * used for hierarchical cone pruning with zero false culls.
 */
export function hipsLevelCapRadiusRad(level: number): number {
  if (level <= 0) return 0.92;
  const nside = 2 ** level;
  return Math.min(Math.PI, 0.78 * (Math.PI / (2 * nside)));
}

/**
 * Cancellation-free polar cap evaluation: computes exact `(sinTheta, z)` from
 * `t = nr^2 / (3 * npface)` so `1 - z^2 = t * (2 - t)` preserves full precision near poles.
 */
function polarSinThetaAndZ(
  nr: number,
  npface: number,
  southCap: boolean
): { sinTheta: number; z: number } {
  if (nr <= 0) {
    return { sinTheta: 0, z: southCap ? -1 : 1 };
  }
  const t = (nr * nr) / (3 * npface);
  const sinTheta = nr * Math.sqrt(Math.max(0, 2 - t) / (3 * npface));
  const z = southCap ? -1 + t : 1 - t;
  return { sinTheta, z: Math.max(-1, Math.min(1, z)) };
}

/**
 * Computes unit ICRS direction vector `(x, y, z)` for the center of a nested HEALPix pixel
 * at order `k` (`nside = 2^k`) and pixel index `ipix`.
 */
export function pix2vecNest(order: number, ipix: number): Vec3d {
  const nside = 2 ** order;
  const npface = nside * nside;
  const face = Math.floor(ipix / npface);
  const inner = ipix - face * npface;
  const [ix, iy] = mortonUnpack(inner);

  const jr = JRLL[face] * nside - ix - iy - 1;
  const ncap = 4 * nside;
  let z: number;
  let sinTheta: number;
  let nr: number;
  let kshift: number;

  if (jr < nside) {
    nr = jr;
    const polar = polarSinThetaAndZ(nr, npface, false);
    z = polar.z;
    sinTheta = polar.sinTheta;
    kshift = 0;
  } else if (jr > 3 * nside) {
    nr = ncap - jr;
    const polar = polarSinThetaAndZ(nr, npface, true);
    z = polar.z;
    sinTheta = polar.sinTheta;
    kshift = 0;
  } else {
    nr = nside;
    z = ((2 * nside - jr) * 2) / (3 * nside);
    sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
    kshift = (jr - nside) % 2;
  }

  const ringPix = 4 * nr;
  let jp = Math.floor((JPLL[face] * nr + ix - iy + 1 + kshift) / 2);
  if (jp > ringPix) jp -= ringPix;
  if (jp < 1) jp += ringPix;

  const phi = ((jp - (kshift + 1) * 0.5) * (Math.PI * 0.5)) / Math.max(1, nr);
  return {
    x: sinTheta * Math.cos(phi),
    y: sinTheta * Math.sin(phi),
    z,
  };
}

/**
 * Selects visible HEALPix tiles centered around `lookDirIcrs` via top-down hierarchical
 * quadtree pruning from the 12 base faces (O(visible * order) instead of scanning all
 * 12 * 4^order sky pixels), sorted front-to-back and bounded by `maxTiles`.
 */
export function selectVisibleHipsTiles(
  order: number,
  lookDirIcrs: Vec3d,
  minCosAngle = -0.25,
  maxTiles = 48
): HipsTileCoord[] {
  const safeOrder = Math.max(0, Math.floor(order));
  if (maxTiles <= 0) return [];

  const invLen = 1 / Math.max(1e-12, Math.hypot(lookDirIcrs.x, lookDirIcrs.y, lookDirIcrs.z));
  const lx = lookDirIcrs.x * invLen;
  const ly = lookDirIcrs.y * invLen;
  const lz = lookDirIcrs.z * invLen;
  const clampedMinCos = Math.max(-1, Math.min(1, minCosAngle));
  const alphaMax = Math.acos(clampedMinCos);

  const candidates: Array<{ tile: HipsTileCoord; score: number }> = [];
  const stack: Array<{ level: number; npix: number }> = [];
  for (let face = 11; face >= 0; face--) {
    stack.push({ level: 0, npix: face });
  }

  while (stack.length > 0) {
    const node = stack.pop()!;
    const center = pix2vecNest(node.level, node.npix);
    const dot = center.x * lx + center.y * ly + center.z * lz;

    if (node.level === safeOrder) {
      if (dot >= clampedMinCos) {
        candidates.push({
          tile: {
            order: safeOrder,
            npix: node.npix,
            dirBucket: hipsDirBucket(node.npix),
            centerIcrs: center,
          },
          score: dot,
        });
      }
      continue;
    }

    const pruneAngle = alphaMax + hipsLevelCapRadiusRad(node.level);
    if (pruneAngle < Math.PI && dot < Math.cos(pruneAngle)) {
      continue;
    }

    const childBase = node.npix * 4;
    const nextLevel = node.level + 1;
    stack.push({ level: nextLevel, npix: childBase + 3 });
    stack.push({ level: nextLevel, npix: childBase + 2 });
    stack.push({ level: nextLevel, npix: childBase + 1 });
    stack.push({ level: nextLevel, npix: childBase });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, maxTiles).map((c) => c.tile);
}

/**
 * Evaluates an exact continuous unit ICRS vector on the nested HEALPix spherical diamond
 * corresponding to pixel `(order, ipix)` at local face coordinates `(u, v) in [0, 1]^2`
 * (Górski et al. 2005, ApJ 622, 759). At `(0.5, 0.5)` this matches `pix2vecNest` exactly;
 * shared edges between neighboring pixels coincide identically with zero overlap or gap.
 * Cancellation-free polar evaluation preserves full precision right up to the poles.
 */
export function pix2vecNestContinuous(order: number, ipix: number, u: number, v: number): Vec3d {
  const nside = 2 ** order;
  const npface = nside * nside;
  const face = Math.floor(ipix / npface);
  const inner = ipix - face * npface;
  const [ix, iy] = mortonUnpack(inner);

  const fx = Math.max(0, Math.min(nside, ix + u));
  const fy = Math.max(0, Math.min(nside, iy + v));
  const jr = JRLL[face] * nside - fx - fy;
  const ncap = 4 * nside;

  let z: number;
  let sinTheta: number;
  let nr: number;

  if (jr < nside) {
    nr = jr;
    const polar = polarSinThetaAndZ(nr, npface, false);
    z = polar.z;
    sinTheta = polar.sinTheta;
  } else if (jr > 3 * nside) {
    nr = ncap - jr;
    const polar = polarSinThetaAndZ(nr, npface, true);
    z = polar.z;
    sinTheta = polar.sinTheta;
  } else {
    nr = nside;
    z = Math.max(-1, Math.min(1, ((2 * nside - jr) * 2) / (3 * nside)));
    sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
  }

  if (nr <= 1e-12 || sinTheta <= 0) {
    return { x: 0, y: 0, z: z >= 0 ? 1 : -1 };
  }

  // Exact azimuth limit along the diamond edge avoids divide-by-zero instability near poles
  const phi = ((JPLL[face] * nr + fx - fy) * (Math.PI * 0.25)) / nr;
  return {
    x: sinTheta * Math.cos(phi),
    y: sinTheta * Math.sin(phi),
    z,
  };
}

/**
 * Returns the 4 exact spherical corner unit vectors of a nested HEALPix diamond pixel
 * in CCW order: `(0,0), (1,0), (1,1), (0,1)`.
 */
export function pix2cornersNest(order: number, ipix: number): [Vec3d, Vec3d, Vec3d, Vec3d] {
  return [
    pix2vecNestContinuous(order, ipix, 0, 0),
    pix2vecNestContinuous(order, ipix, 1, 0),
    pix2vecNestContinuous(order, ipix, 1, 1),
    pix2vecNestContinuous(order, ipix, 0, 1),
  ];
}
