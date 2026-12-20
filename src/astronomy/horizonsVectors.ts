/**
 * Live JPL Horizons Cartesian state-vector parser & Float64 cubic Hermite interpolator.
 * Supports EPHEM_TYPE=VECTORS, CENTER='500@10', OUT_UNITS='AU-D', CSV_FORMAT='YES'.
 *
 * Major planets stay ephemeris-authoritative (never drifted by local gameplay physics)
 * and fall back cleanly to analytical VSOP87/Keplerian solvers with explicit provenance.
 */

export type EphemerisProvenance = 'horizons-live' | 'analytical-fallback';
export type EphemerisFrame = 'heliocentric' | 'ssb';

export const HORIZONS_FRAME_CENTERS: Record<EphemerisFrame, string> = {
  heliocentric: '500@10',
  ssb: '500@0',
};

export interface HorizonsVectorSample {
  jd: number;
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
}

export interface HorizonsVectorWindow {
  bodyId: string;
  naifId: string;
  centerFrame?: EphemerisFrame;
  centerNaifId?: string;
  source: EphemerisProvenance;
  fetchedAtIso: string;
  samples: HorizonsVectorSample[];
}

export interface InterpolatedHorizonsState {
  jd: number;
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  speedKmS: number;
  source: EphemerisProvenance;
}

export const AU_KM_EXACT = 149_597_870.7;
const SECONDS_PER_DAY = 86_400;

/** Allowlisted solar-system NAIF body IDs for JPL Horizons vector queries. */
export const HORIZONS_PLANET_NAIF_IDS: Record<string, string> = {
  sun: '10',
  mercury: '199',
  venus: '299',
  earth: '399',
  moon: '301',
  mars: '499',
  jupiter: '599',
  saturn: '699',
  uranus: '799',
  neptune: '899',
  pluto: '999',
  ceres: '1;',
  vesta: '4;',
  eros: '433;',
  apophis: '99942;',
  bennu: '101955;',
  ryugu: '162173;',
  didymos: '65803;',
  itokawa: '25143;',
  halley: '90000001',
  '67p': '90000674',
};

/**
 * Parses a JPL Horizons CSV vector table block (`$$SOE` .. `$$EOE`) into sorted Float64 samples.
 * Column order for `VEC_TABLE='2'`, `CSV_FORMAT='YES'`:
 * `JDTDB, Calendar Date (TDB), X, Y, Z, VX, VY, VZ[, ...]`
 */
export function parseHorizonsVectorWindow(rawText: string): HorizonsVectorSample[] {
  const soe = rawText.indexOf('$$SOE');
  const eoe = rawText.indexOf('$$EOE');
  if (soe === -1 || eoe === -1 || eoe <= soe) return [];

  const body = rawText.slice(soe + 5, eoe);
  const lines = body.split(/\r?\n/);
  const samples: HorizonsVectorSample[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < 8) continue;

    const jd = Number(cols[0]);
    const xAU = Number(cols[2]);
    const yAU = Number(cols[3]);
    const zAU = Number(cols[4]);
    const vxAuDay = Number(cols[5]);
    const vyAuDay = Number(cols[6]);
    const vzAuDay = Number(cols[7]);

    if (
      !Number.isFinite(jd) ||
      !Number.isFinite(xAU) ||
      !Number.isFinite(yAU) ||
      !Number.isFinite(zAU) ||
      !Number.isFinite(vxAuDay) ||
      !Number.isFinite(vyAuDay) ||
      !Number.isFinite(vzAuDay)
    ) {
      continue;
    }

    samples.push({ jd, xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay });
  }

  samples.sort((a, b) => a.jd - b.jd);
  return samples;
}

/**
 * Evaluates a Float64 cubic Hermite spline across a cached JPL Horizons state-vector window.
 * Exact at sample epochs and C1-continuous in both position and velocity between samples.
 * Returns `null` when `jd` lies outside `[samples[0].jd, samples[last].jd]`.
 */
export function sampleHorizonsStateVector(
  window: HorizonsVectorWindow,
  jd: number
): InterpolatedHorizonsState | null {
  const s = window.samples;
  if (!s || s.length === 0) return null;
  if (jd < s[0].jd - 1e-9 || jd > s[s.length - 1].jd + 1e-9) return null;

  if (s.length === 1 || Math.abs(jd - s[0].jd) <= 1e-9) {
    const p = s[0];
    return {
      jd: p.jd,
      xAU: p.xAU,
      yAU: p.yAU,
      zAU: p.zAU,
      vxAuDay: p.vxAuDay,
      vyAuDay: p.vyAuDay,
      vzAuDay: p.vzAuDay,
      speedKmS: (Math.hypot(p.vxAuDay, p.vyAuDay, p.vzAuDay) * AU_KM_EXACT) / SECONDS_PER_DAY,
      source: window.source,
    };
  }

  // Binary search for bracketing interval [lo, lo+1]
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].jd <= jd) lo = mid;
    else hi = mid;
  }

  const a = s[lo];
  const b = s[hi];
  const dt = b.jd - a.jd;
  if (dt <= 1e-12) {
    return {
      jd,
      xAU: a.xAU,
      yAU: a.yAU,
      zAU: a.zAU,
      vxAuDay: a.vxAuDay,
      vyAuDay: a.vyAuDay,
      vzAuDay: a.vzAuDay,
      speedKmS: (Math.hypot(a.vxAuDay, a.vyAuDay, a.vzAuDay) * AU_KM_EXACT) / SECONDS_PER_DAY,
      source: window.source,
    };
  }

  const t = Math.max(0, Math.min(1, (jd - a.jd) / dt));
  const t2 = t * t;
  const t3 = t2 * t;

  // Hermite basis functions for position
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  // Derivatives wrt t (scaled by 1/dt for velocity)
  const dh00 = 6 * t2 - 6 * t;
  const dh10 = 3 * t2 - 4 * t + 1;
  const dh01 = -6 * t2 + 6 * t;
  const dh11 = 3 * t2 - 2 * t;

  const xAU = h00 * a.xAU + h10 * dt * a.vxAuDay + h01 * b.xAU + h11 * dt * b.vxAuDay;
  const yAU = h00 * a.yAU + h10 * dt * a.vyAuDay + h01 * b.yAU + h11 * dt * b.vyAuDay;
  const zAU = h00 * a.zAU + h10 * dt * a.vzAuDay + h01 * b.zAU + h11 * dt * b.vzAuDay;

  const invDt = 1 / dt;
  const vxAuDay = (dh00 * a.xAU + dh10 * dt * a.vxAuDay + dh01 * b.xAU + dh11 * dt * b.vxAuDay) * invDt;
  const vyAuDay = (dh00 * a.yAU + dh10 * dt * a.vyAuDay + dh01 * b.yAU + dh11 * dt * b.vyAuDay) * invDt;
  const vzAuDay = (dh00 * a.zAU + dh10 * dt * a.vzAuDay + dh01 * b.zAU + dh11 * dt * b.vzAuDay) * invDt;

  const speedKmS = (Math.hypot(vxAuDay, vyAuDay, vzAuDay) * AU_KM_EXACT) / SECONDS_PER_DAY;
  return { jd, xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay, speedKmS, source: window.source };
}
