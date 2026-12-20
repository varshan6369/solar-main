/**
 * NASA JPL Small-Body Database (SBDB) types, sanitizer, parser & verified catalog.
 * Upstream docs: https://ssd-api.jpl.nasa.gov/doc/sbdb.html
 */

export type SbdbDataSource = 'sbdb-live' | 'reference-catalog';

export interface SbdbCloseApproach {
  dateUtc: string;
  body: string;
  distAu: number;
  vRelKmS: number | null;
}

export interface SbdbBodyRecord {
  spkid: string;
  des: string;
  fullName: string;
  shortName: string;
  horizonsKey: string | null;
  kind: 'asteroid' | 'comet';
  neo: boolean;
  pha: boolean;
  orbitClass: string;
  epochJd: number | null;
  moidAu: number | null;
  elements: {
    aAu: number | null;
    e: number | null;
    iDeg: number | null;
    qAu: number | null;
    adAu: number | null;
    omDeg: number | null;
    wDeg: number | null;
    periodYr: number | null;
  };
  physical: {
    diameterKm: number | null;
    albedo: number | null;
    absMagH: number | null;
    rotPeriodHr: number | null;
    spectralType: string | null;
  };
  nextCloseApproach: SbdbCloseApproach | null;
  source: SbdbDataSource;
}

const HORIZONS_KEY_BY_DES: Record<string, string> = {
  '1': 'ceres',
  '4': 'vesta',
  '433': 'eros',
  '99942': 'apophis',
  '101955': 'bennu',
  '162173': 'ryugu',
  '65803': 'didymos',
  '25143': 'itokawa',
  '1p': 'halley',
  '67p': '67p',
};

export function resolveSbdbHorizonsKey(desOrName: string): string | null {
  const clean = desOrName.trim().toLowerCase();
  const desToken = clean.split(/[\s/(]+/)[0];
  if (desToken && desToken in HORIZONS_KEY_BY_DES) {
    return HORIZONS_KEY_BY_DES[desToken];
  }
  if (clean.includes('apophis')) return 'apophis';
  if (clean.includes('bennu')) return 'bennu';
  if (clean.includes('vesta')) return 'vesta';
  if (clean.includes('eros')) return 'eros';
  if (clean.includes('ceres')) return 'ceres';
  if (clean.includes('ryugu')) return 'ryugu';
  if (clean.includes('didymos')) return 'didymos';
  if (clean.includes('itokawa')) return 'itokawa';
  if (clean.includes('halley')) return 'halley';
  if (clean.includes('67p') || clean.includes('churyumov')) return '67p';
  return null;
}

/**
 * Validates and normalizes user SBDB query input (`sstr`) for safe upstream requests.
 */
export function sanitizeSbdbQuery(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^a-zA-Z0-9\s\-/().]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 1 || cleaned.length > 48) return null;
  return cleaned;
}

function numOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function findEntryValue(
  arr: unknown,
  name: string
): string | number | null {
  if (!Array.isArray(arr)) return null;
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i] as { name?: unknown; value?: unknown } | undefined;
    if (item && String(item.name) === name && item.value !== undefined && item.value !== null) {
      return item.value as string | number;
    }
  }
  return null;
}

/**
 * Parses a JSON payload from `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=...&phys-par=1&ca-data=1`.
 */
export function parseSbdbObjectResponse(rawJson: unknown): SbdbBodyRecord | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const root = rawJson as {
    object?: {
      des?: string;
      fullname?: string;
      shortname?: string;
      spkid?: string;
      kind?: string;
      neo?: boolean;
      pha?: boolean;
      orbit_class?: { name?: string; code?: string };
    };
    orbit?: {
      epoch?: string | number;
      moid?: string | number;
      elements?: unknown[];
    };
    phys_par?: unknown[];
    ca_data?: Array<{
      cd?: string;
      body?: string;
      dist?: string | number;
      v_rel?: string | number;
    }>;
  };

  const obj = root.object;
  if (!obj || (!obj.des && !obj.fullname)) return null;

  const des = String(obj.des || '').trim();
  const fullName = String(obj.fullname || des).trim();
  const shortName = String(obj.shortname || fullName).trim();
  const spkid = String(obj.spkid || des).trim();
  const orbitEls = root.orbit?.elements ?? [];
  const physArr = root.phys_par ?? [];

  const aAu = numOrNull(findEntryValue(orbitEls, 'a'));
  const e = numOrNull(findEntryValue(orbitEls, 'e'));
  const iDeg = numOrNull(findEntryValue(orbitEls, 'i'));
  const qAu = numOrNull(findEntryValue(orbitEls, 'q'));
  const adAu = numOrNull(findEntryValue(orbitEls, 'ad'));
  const omDeg = numOrNull(findEntryValue(orbitEls, 'om'));
  const wDeg = numOrNull(findEntryValue(orbitEls, 'w'));
  const perDays = numOrNull(findEntryValue(orbitEls, 'per'));
  const periodYr = perDays !== null ? Math.round((perDays / 365.25) * 1000) / 1000 : null;

  const rawSpecT = findEntryValue(physArr, 'spec_T');
  const rawSpecB = findEntryValue(physArr, 'spec_B');
  const spectralType =
    typeof rawSpecT === 'string' && rawSpecT.trim()
      ? rawSpecT.trim()
      : typeof rawSpecB === 'string' && rawSpecB.trim()
        ? rawSpecB.trim()
        : null;

  let nextCa: SbdbCloseApproach | null = null;
  if (Array.isArray(root.ca_data) && root.ca_data.length > 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const earthApproaches = root.ca_data.filter(
      (c) => (!c.body || String(c.body).toLowerCase() === 'earth') && c.cd && numOrNull(c.dist) !== null
    );
    const futureCa = earthApproaches.find((c) => String(c.cd) >= todayIso) ?? earthApproaches[0];
    if (futureCa) {
      const distAu = numOrNull(futureCa.dist);
      if (distAu !== null) {
        nextCa = {
          dateUtc: String(futureCa.cd),
          body: String(futureCa.body || 'Earth'),
          distAu,
          vRelKmS: numOrNull(futureCa.v_rel),
        };
      }
    }
  }

  const kindRaw = String(obj.kind || '').toLowerCase();
  const isComet = kindRaw.startsWith('c') || /^[0-9]*[pc]\//i.test(des);

  return {
    spkid,
    des,
    fullName,
    shortName,
    horizonsKey: resolveSbdbHorizonsKey(des) ?? resolveSbdbHorizonsKey(fullName),
    kind: isComet ? 'comet' : 'asteroid',
    neo: Boolean(obj.neo),
    pha: Boolean(obj.pha),
    orbitClass: String(obj.orbit_class?.name || (isComet ? 'Periodic Comet' : 'Small Body')),
    epochJd: numOrNull(root.orbit?.epoch),
    moidAu: numOrNull(root.orbit?.moid),
    elements: {
      aAu,
      e,
      iDeg,
      qAu,
      adAu,
      omDeg,
      wDeg,
      periodYr,
    },
    physical: {
      diameterKm: numOrNull(findEntryValue(physArr, 'diameter')),
      albedo: numOrNull(findEntryValue(physArr, 'albedo')),
      absMagH: numOrNull(findEntryValue(physArr, 'H')),
      rotPeriodHr: numOrNull(findEntryValue(physArr, 'rot_per')),
      spectralType,
    },
    nextCloseApproach: nextCa,
    source: 'sbdb-live',
  };
}

export const SBDB_NOTABLE_QUERIES: ReadonlyArray<string> = [
  '99942',   // Apophis
  '101955',  // Bennu
  '162173',  // Ryugu
  '65803',   // Didymos
  '433',     // Eros
  '4',       // Vesta
  '25143',   // Itokawa
  '1P',      // Halley
  '67P',     // Churyumov-Gerasimenko
];

export const FALLBACK_SBDB_NOTABLE: readonly SbdbBodyRecord[] = [
  {
    spkid: '2099942',
    des: '99942',
    fullName: '99942 Apophis (2004 MN4)',
    shortName: '99942 Apophis',
    horizonsKey: 'apophis',
    kind: 'asteroid',
    neo: true,
    pha: true,
    orbitClass: 'Aten',
    epochJd: 2460600.5,
    moidAu: 0.000253,
    elements: { aAu: 0.9224, e: 0.1912, iDeg: 3.341, qAu: 0.7461, adAu: 1.0987, omDeg: 204.45, wDeg: 126.4, periodYr: 0.89 },
    physical: { diameterKm: 0.37, albedo: 0.30, absMagH: 19.09, rotPeriodHr: 30.56, spectralType: 'Sq' },
    nextCloseApproach: { dateUtc: '2029-Apr-13', body: 'Earth', distAu: 0.000254, vRelKmS: 7.42 },
    source: 'reference-catalog',
  },
  {
    spkid: '2101955',
    des: '101955',
    fullName: '101955 Bennu (1999 RQ36)',
    shortName: '101955 Bennu',
    horizonsKey: 'bennu',
    kind: 'asteroid',
    neo: true,
    pha: true,
    orbitClass: 'Apollo',
    epochJd: 2460600.5,
    moidAu: 0.00319,
    elements: { aAu: 1.1264, e: 0.2037, iDeg: 6.035, qAu: 0.8969, adAu: 1.3559, omDeg: 2.06, wDeg: 66.22, periodYr: 1.20 },
    physical: { diameterKm: 0.49, albedo: 0.044, absMagH: 20.63, rotPeriodHr: 4.296, spectralType: 'B' },
    nextCloseApproach: { dateUtc: '2060-Sep-23', body: 'Earth', distAu: 0.00501, vRelKmS: 6.05 },
    source: 'reference-catalog',
  },
  {
    spkid: '2162173',
    des: '162173',
    fullName: '162173 Ryugu (1999 JU3)',
    shortName: '162173 Ryugu',
    horizonsKey: 'ryugu',
    kind: 'asteroid',
    neo: true,
    pha: true,
    orbitClass: 'Apollo',
    epochJd: 2460600.5,
    moidAu: 0.00064,
    elements: { aAu: 1.1896, e: 0.1903, iDeg: 5.884, qAu: 0.9633, adAu: 1.4159, omDeg: 251.62, wDeg: 211.43, periodYr: 1.30 },
    physical: { diameterKm: 0.896, albedo: 0.045, absMagH: 19.25, rotPeriodHr: 7.633, spectralType: 'Cg' },
    nextCloseApproach: { dateUtc: '2076-Dec-05', body: 'Earth', distAu: 0.0091, vRelKmS: 5.81 },
    source: 'reference-catalog',
  },
  {
    spkid: '2065803',
    des: '65803',
    fullName: '65803 Didymos (1996 GT)',
    shortName: '65803 Didymos',
    horizonsKey: 'didymos',
    kind: 'asteroid',
    neo: true,
    pha: true,
    orbitClass: 'Apollo',
    epochJd: 2460600.5,
    moidAu: 0.0402,
    elements: { aAu: 1.6442, e: 0.3838, iDeg: 3.408, qAu: 1.0131, adAu: 2.2753, omDeg: 73.21, wDeg: 319.32, periodYr: 2.11 },
    physical: { diameterKm: 0.78, albedo: 0.15, absMagH: 18.16, rotPeriodHr: 2.26, spectralType: 'S' },
    nextCloseApproach: { dateUtc: '2123-Nov-04', body: 'Earth', distAu: 0.0394, vRelKmS: 6.18 },
    source: 'reference-catalog',
  },
  {
    spkid: '2000433',
    des: '433',
    fullName: '433 Eros (A898 PA)',
    shortName: '433 Eros',
    horizonsKey: 'eros',
    kind: 'asteroid',
    neo: true,
    pha: false,
    orbitClass: 'Amor',
    epochJd: 2460600.5,
    moidAu: 0.1489,
    elements: { aAu: 1.4583, e: 0.2227, iDeg: 10.828, qAu: 1.1335, adAu: 1.783, omDeg: 304.3, wDeg: 178.82, periodYr: 1.76 },
    physical: { diameterKm: 16.84, albedo: 0.25, absMagH: 10.31, rotPeriodHr: 5.27, spectralType: 'S' },
    nextCloseApproach: { dateUtc: '2056-Jan-23', body: 'Earth', distAu: 0.1497, vRelKmS: 6.32 },
    source: 'reference-catalog',
  },
  {
    spkid: '2000004',
    des: '4',
    fullName: '4 Vesta (A807 FA)',
    shortName: '4 Vesta',
    horizonsKey: 'vesta',
    kind: 'asteroid',
    neo: false,
    pha: false,
    orbitClass: 'Main-belt Asteroid',
    epochJd: 2460600.5,
    moidAu: 1.139,
    elements: { aAu: 2.3618, e: 0.0887, iDeg: 7.142, qAu: 2.1523, adAu: 2.5713, omDeg: 103.85, wDeg: 151.2, periodYr: 3.63 },
    physical: { diameterKm: 525.4, albedo: 0.4228, absMagH: 3.22, rotPeriodHr: 5.342, spectralType: 'V' },
    nextCloseApproach: null,
    source: 'reference-catalog',
  },
  {
    spkid: '2025143',
    des: '25143',
    fullName: '25143 Itokawa (1998 SF36)',
    shortName: '25143 Itokawa',
    horizonsKey: 'itokawa',
    kind: 'asteroid',
    neo: true,
    pha: true,
    orbitClass: 'Apollo',
    epochJd: 2460600.5,
    moidAu: 0.0131,
    elements: { aAu: 1.3241, e: 0.2802, iDeg: 1.621, qAu: 0.9531, adAu: 1.6951, omDeg: 69.08, wDeg: 162.81, periodYr: 1.52 },
    physical: { diameterKm: 0.33, albedo: 0.27, absMagH: 19.26, rotPeriodHr: 12.132, spectralType: 'S(IV)' },
    nextCloseApproach: null,
    source: 'reference-catalog',
  },
  {
    spkid: '1000036',
    des: '1P',
    fullName: '1P/Halley',
    shortName: '1P/Halley',
    horizonsKey: 'halley',
    kind: 'comet',
    neo: false,
    pha: false,
    orbitClass: 'Halley-type Comet',
    epochJd: 2449400.5,
    moidAu: 0.0638,
    elements: { aAu: 17.834, e: 0.9671, iDeg: 162.26, qAu: 0.586, adAu: 35.082, omDeg: 58.42, wDeg: 111.33, periodYr: 75.32 },
    physical: { diameterKm: 11.0, albedo: 0.04, absMagH: 5.5, rotPeriodHr: 52.8, spectralType: null },
    nextCloseApproach: { dateUtc: '2061-Jul-29', body: 'Earth', distAu: 0.43, vRelKmS: 54.6 },
    source: 'reference-catalog',
  },
  {
    spkid: '1000012',
    des: '67P',
    fullName: '67P/Churyumov-Gerasimenko',
    shortName: '67P/C-G',
    horizonsKey: '67p',
    kind: 'comet',
    neo: false,
    pha: false,
    orbitClass: 'Jupiter-family Comet',
    epochJd: 2460600.5,
    moidAu: 0.244,
    elements: { aAu: 3.457, e: 0.6498, iDeg: 3.872, qAu: 1.211, adAu: 5.703, omDeg: 36.33, wDeg: 22.14, periodYr: 6.43 },
    physical: { diameterKm: 3.4, albedo: 0.06, absMagH: 15.35, rotPeriodHr: 12.404, spectralType: null },
    nextCloseApproach: null,
    source: 'reference-catalog',
  },
];
