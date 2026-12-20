import type { SpacecraftId } from './planetsData';

export const AU_KM = 149_597_870.7;
const SPEED_OF_LIGHT_KM_S = 299_792.458;
export const CASSINI_END_JD = 2458011.5; // 2017-09-15 00:00 UTC (Grand Finale)
const DEFAULT_REF_JD = 2460676.5; // 2025-01-01 00:00 UTC

export type MissionDataSource = 'live' | 'cached' | 'historical' | 'offline';

export interface MissionEphemerisRecord {
  id: SpacecraftId;
  name: string;
  source: MissionDataSource;
  reference: 'Heliocentric' | 'Geocentric';
  epochJd: number;
  epochUtc: string;
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  distanceAU: number;
  distanceKm: number;
  speedKmS: number;
  lightTimeSec: number;
  validityNote: string | null;
  trailSamplesAu: [number, number, number][];
}

export interface PropagatedMissionState {
  id: SpacecraftId;
  source: MissionDataSource;
  reference: 'Heliocentric' | 'Geocentric';
  xAU: number;
  yAU: number;
  zAU: number;
  distanceAU: number;
  distanceKm: number;
  speedKmS: number;
  lightTimeSec: number;
  epochUtc: string;
  validityNote: string | null;
  /** Direction vector in Three.js ecliptic scene axes (X = vernal equinox, Y = north, Z = -yEcl) */
  sceneDir: [number, number, number];
}

const REFERENCE_SNAPSHOTS: Record<SpacecraftId, MissionEphemerisRecord> = {
  voyager1: {
    id: 'voyager1',
    name: 'Voyager 1',
    source: 'offline',
    reference: 'Heliocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot (2025.0)',
    xAU: -28.6,
    yAU: -131.8,
    zAU: 97.6,
    vxAuDay: -0.0017,
    vyAuDay: -0.0078,
    vzAuDay: 0.0056,
    distanceAU: 166.4,
    distanceKm: 166.4 * AU_KM,
    speedKmS: 16.99,
    lightTimeSec: (166.4 * AU_KM) / SPEED_OF_LIGHT_KM_S,
    validityNote: null,
    trailSamplesAu: [],
  },
  jwst: {
    id: 'jwst',
    name: 'James Webb Space Telescope',
    source: 'offline',
    reference: 'Heliocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot (L2 Halo)',
    xAU: 0.24,
    yAU: 0.98,
    zAU: 0.002,
    vxAuDay: -0.0168,
    vyAuDay: 0.0041,
    vzAuDay: 0.0,
    distanceAU: 1.01,
    distanceKm: 1.01 * AU_KM,
    speedKmS: 29.8,
    lightTimeSec: (0.0101 * AU_KM) / SPEED_OF_LIGHT_KM_S,
    validityNote: 'Sun–Earth L2 (~1.5M km anti-sunward)',
    trailSamplesAu: [],
  },
  parker: {
    id: 'parker',
    name: 'Parker Solar Probe',
    source: 'offline',
    reference: 'Heliocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot',
    xAU: 0.31,
    yAU: -0.22,
    zAU: 0.02,
    vxAuDay: 0.024,
    vyAuDay: 0.034,
    vzAuDay: 0.002,
    distanceAU: 0.382,
    distanceKm: 0.382 * AU_KM,
    speedKmS: 72.4,
    lightTimeSec: (0.382 * AU_KM) / SPEED_OF_LIGHT_KM_S,
    validityNote: null,
    trailSamplesAu: [],
  },
  juno: {
    id: 'juno',
    name: 'Juno Orbiter',
    source: 'offline',
    reference: 'Heliocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot',
    xAU: 1.48,
    yAU: 4.92,
    zAU: -0.06,
    vxAuDay: -0.0072,
    vyAuDay: 0.0022,
    vzAuDay: 0.0001,
    distanceAU: 5.14,
    distanceKm: 5.14 * AU_KM,
    speedKmS: 13.06,
    lightTimeSec: (5.14 * AU_KM) / SPEED_OF_LIGHT_KM_S,
    validityNote: 'Polar Jovian science orbit',
    trailSamplesAu: [],
  },
  iss: {
    id: 'iss',
    name: 'International Space Station',
    source: 'offline',
    reference: 'Geocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot',
    xAU: 0.000032,
    yAU: 0.000028,
    zAU: 0.000016,
    vxAuDay: -0.0029,
    vyAuDay: 0.0024,
    vzAuDay: 0.0022,
    distanceAU: 0.000045,
    distanceKm: 6785,
    speedKmS: 7.66,
    lightTimeSec: 0.023,
    validityNote: 'Low Earth Orbit (~415 km altitude)',
    trailSamplesAu: [],
  },
  hubble: {
    id: 'hubble',
    name: 'Hubble Space Telescope',
    source: 'offline',
    reference: 'Geocentric',
    epochJd: DEFAULT_REF_JD,
    epochUtc: 'JPL Reference Snapshot',
    xAU: -0.000034,
    yAU: 0.000029,
    zAU: 0.000011,
    vxAuDay: -0.0026,
    vyAuDay: -0.0031,
    vzAuDay: 0.0014,
    distanceAU: 0.000046,
    distanceKm: 6905,
    speedKmS: 7.59,
    lightTimeSec: 0.023,
    validityNote: 'Low Earth Orbit (~535 km altitude)',
    trailSamplesAu: [],
  },
  cassini: {
    id: 'cassini',
    name: 'Cassini–Huygens',
    source: 'historical',
    reference: 'Heliocentric',
    epochJd: CASSINI_END_JD - 0.5,
    epochUtc: '2017-09-14 12:00 UTC',
    xAU: -1.12,
    yAU: -9.98,
    zAU: 0.21,
    vxAuDay: 0.0052,
    vyAuDay: -0.0006,
    vzAuDay: -0.0002,
    distanceAU: 10.04,
    distanceKm: 10.04 * AU_KM,
    speedKmS: 9.68,
    lightTimeSec: (10.04 * AU_KM) / SPEED_OF_LIGHT_KM_S,
    validityNote: 'Historical final orbit (Grand Finale ended 2017-09-15)',
    trailSamplesAu: [],
  },
};

const store = new Map<SpacecraftId, MissionEphemerisRecord>(
  Object.entries(REFERENCE_SNAPSHOTS).map(([k, v]) => [k as SpacecraftId, { ...v }])
);
const listeners = new Set<() => void>();
let initialFetchStarted = false;

export function subscribeMissionEphemeris(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getMissionRecord(id: SpacecraftId): MissionEphemerisRecord {
  return store.get(id) ?? REFERENCE_SNAPSHOTS[id];
}

export function getMissionProvenanceLabel(rec: Pick<MissionEphemerisRecord, 'source'>): string {
  switch (rec.source) {
    case 'live':
      return 'JPL Horizons · Live';
    case 'cached':
      return 'JPL Horizons · Cached';
    case 'historical':
      return 'JPL Horizons · Historical Final Orbit';
    default:
      return 'JPL Reference Snapshot (Offline)';
  }
}

function ingestMissionPayload(id: SpacecraftId, raw: Record<string, unknown>, nowJd: number): void {
  const base = REFERENCE_SNAPSHOTS[id];
  if (!base) return;
  const xAU = Number.isFinite(Number(raw.xAU)) ? Number(raw.xAU) : base.xAU;
  const yAU = Number.isFinite(Number(raw.yAU)) ? Number(raw.yAU) : base.yAU;
  const zAU = Number.isFinite(Number(raw.zAU)) ? Number(raw.zAU) : base.zAU;
  const vxAuDay = Number.isFinite(Number(raw.vxAuDay)) ? Number(raw.vxAuDay) : base.vxAuDay;
  const vyAuDay = Number.isFinite(Number(raw.vyAuDay)) ? Number(raw.vyAuDay) : base.vyAuDay;
  const vzAuDay = Number.isFinite(Number(raw.vzAuDay)) ? Number(raw.vzAuDay) : base.vzAuDay;
  const distanceAU = Number.isFinite(Number(raw.distanceAU))
    ? Number(raw.distanceAU)
    : Math.hypot(xAU, yAU, zAU);
  const distanceKm = Number.isFinite(Number(raw.distanceKm))
    ? Number(raw.distanceKm)
    : distanceAU * AU_KM;
  const speedKmS = Number.isFinite(Number(raw.speedKmS)) ? Number(raw.speedKmS) : base.speedKmS;
  const srcRaw = String(raw.source || 'offline');
  const source: MissionDataSource =
    srcRaw === 'live'
      ? 'live'
      : srcRaw === 'historical'
        ? 'historical'
        : srcRaw === 'cached'
          ? 'cached'
          : 'offline';
  const trailRaw = Array.isArray(raw.trailSamplesAu) ? raw.trailSamplesAu : [];
  const trailSamplesAu: [number, number, number][] = trailRaw
    .filter(
      (pt): pt is [number, number, number] =>
        Array.isArray(pt) && pt.length === 3 && pt.every((n) => Number.isFinite(Number(n)))
    )
    .map((pt) => [Number(pt[0]), Number(pt[1]), Number(pt[2])]);

  store.set(id, {
    id,
    name: typeof raw.name === 'string' ? raw.name : base.name,
    source,
    reference: raw.reference === 'Geocentric' ? 'Geocentric' : 'Heliocentric',
    epochJd: id === 'cassini' ? CASSINI_END_JD - 0.5 : nowJd,
    epochUtc: typeof raw.epochUtc === 'string' ? raw.epochUtc : base.epochUtc,
    xAU,
    yAU,
    zAU,
    vxAuDay,
    vyAuDay,
    vzAuDay,
    distanceAU,
    distanceKm,
    speedKmS,
    lightTimeSec: distanceKm / SPEED_OF_LIGHT_KM_S,
    validityNote:
      typeof raw.validityNote === 'string' ? raw.validityNote : base.validityNote,
    trailSamplesAu,
  });
}

export async function refreshMissionEphemeris(
  mission: SpacecraftId | 'all' = 'all',
  bypassCache = false
): Promise<boolean> {
  try {
    const qs = new URLSearchParams({ mission, arc: '1' });
    if (bypassCache) qs.set('refresh', '1');
    const res = await fetch(`/api/jpl/horizons?${qs.toString()}`);
    if (!res.ok) return false;
    const data = (await res.json()) as { missions?: Record<string, Record<string, unknown>> };
    if (!data || typeof data !== 'object' || !data.missions) return false;
    const nowJd = Date.now() / 86_400_000 + 2440587.5;
    for (const [k, v] of Object.entries(data.missions)) {
      if (k in REFERENCE_SNAPSHOTS && v && typeof v === 'object') {
        ingestMissionPayload(k as SpacecraftId, v, nowJd);
      }
    }
    notifyListeners();
    return true;
  } catch {
    return false;
  }
}

export function ensureMissionEphemerisHydrated(): void {
  if (initialFetchStarted || typeof fetch !== 'function') return;
  initialFetchStarted = true;
  void refreshMissionEphemeris('all', false);
}

/**
 * Propagates a spacecraft's cached/live JPL Horizons state vector smoothly to `targetJd`.
 * For Voyager 1 (hyperbolic escape), applies linear heliocentric velocity propagation (~3.57 AU/yr).
 * For Cassini, pins epochs after 2017-09-15 to its historical Grand Finale state.
 */
export function propagateMissionState(
  id: SpacecraftId,
  targetJd: number
): PropagatedMissionState {
  const rec = getMissionRecord(id);
  let x = rec.xAU;
  let y = rec.yAU;
  let z = rec.zAU;
  let validityNote = rec.validityNote;

  if (id === 'voyager1') {
    const dtDays = Math.max(-18_000, Math.min(36_500, targetJd - rec.epochJd));
    x += rec.vxAuDay * dtDays;
    y += rec.vyAuDay * dtDays;
    z += rec.vzAuDay * dtDays;
  } else if (id === 'cassini') {
    const clampedJd = Math.min(targetJd, CASSINI_END_JD - 0.5);
    const dtDays = Math.max(-45, Math.min(0, clampedJd - rec.epochJd));
    x += rec.vxAuDay * dtDays;
    y += rec.vyAuDay * dtDays;
    z += rec.vzAuDay * dtDays;
    if (targetJd > CASSINI_END_JD) {
      validityNote = 'Pinned to Grand Finale orbit (mission ended 2017-09-15)';
    }
  } else if (id === 'parker' || id === 'juno' || id === 'jwst') {
    // Bounded short-arc tangent propagation around reference epoch
    const dtDays = Math.max(-15, Math.min(15, targetJd - rec.epochJd));
    x += rec.vxAuDay * dtDays;
    y += rec.vyAuDay * dtDays;
    z += rec.vzAuDay * dtDays;
  }

  const distAU = Math.max(1e-6, Math.hypot(x, y, z));
  const distKm = rec.reference === 'Geocentric' ? rec.distanceKm : distAU * AU_KM;

  // Map J2000 ecliptic (x, y, z) -> Three.js scene axes (X = vernal equinox, Y = north, Z = -yEcl)
  const sx = x / distAU;
  const sy = z / distAU;
  const sz = -y / distAU;

  return {
    id,
    source: rec.source,
    reference: rec.reference,
    xAU: x,
    yAU: y,
    zAU: z,
    distanceAU: distAU,
    distanceKm: distKm,
    speedKmS: rec.speedKmS,
    lightTimeSec: distKm / SPEED_OF_LIGHT_KM_S,
    epochUtc: rec.epochUtc,
    validityNote,
    sceneDir: [sx, sy, sz],
  };
}
