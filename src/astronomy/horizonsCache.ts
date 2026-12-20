/**
 * Non-blocking client-side cache & Float64 cubic Hermite evaluator for live JPL Horizons
 * planetary state vectors served by `/api/jpl/vectors?body={id}&center={helio|ssb}`.
 *
 * Caches windows strictly keyed by `${frame}:${bodyId}` so switching between Sun-centered
 * (`500@10`) and Solar System Barycenter (`500@0`) frames never cross-contaminates vectors.
 */

import {
  type EphemerisFrame,
  type EphemerisProvenance,
  type HorizonsVectorWindow,
  type InterpolatedHorizonsState,
  sampleHorizonsStateVector,
} from './horizonsVectors';

const PLANET_IDS = [
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
] as const;

const windowCache = new Map<string, HorizonsVectorWindow>();
const hydrationStartedByFrame = new Set<EphemerisFrame>();
let lastRequestedFrame: EphemerisFrame = 'heliocentric';
const hydrationListeners = new Set<
  (source: EphemerisProvenance, liveCount: number, frame: EphemerisFrame) => void
>();

export function makeHorizonsCacheKey(bodyId: string, frame: EphemerisFrame): string {
  return `${frame}:${bodyId}`;
}

function notifyListeners(frame: EphemerisFrame): void {
  const liveCount = getHorizonsLivePlanetCount(frame);
  const source: EphemerisProvenance = liveCount > 0 ? 'horizons-live' : 'analytical-fallback';
  for (const fn of hydrationListeners) {
    try {
      fn(source, liveCount, frame);
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeHorizonsCache(
  fn: (source: EphemerisProvenance, liveCount: number, frame: EphemerisFrame) => void
): () => void {
  hydrationListeners.add(fn);
  const liveCount = getHorizonsLivePlanetCount(lastRequestedFrame);
  fn(liveCount > 0 ? 'horizons-live' : 'analytical-fallback', liveCount, lastRequestedFrame);
  return () => {
    hydrationListeners.delete(fn);
  };
}

export function getHorizonsLivePlanetCount(frame: EphemerisFrame = 'heliocentric'): number {
  let count = 0;
  for (const id of PLANET_IDS) {
    const w = windowCache.get(makeHorizonsCacheKey(id, frame));
    if (w && w.source === 'horizons-live' && w.samples.length > 0) count++;
  }
  return count;
}

/**
 * Starts a one-shot per-frame background fetch of a 60-day JPL Horizons state-vector
 * window centered on today (`-15d` .. `+45d`, `1d` step) for all 8 major planets.
 * In `ssb` mode, also fetches the Sun (`sun`) so its barycentric reflex wobble is live.
 */
export function ensureHorizonsPlanetVectorsHydrated(frame: EphemerisFrame = 'heliocentric'): void {
  lastRequestedFrame = frame;
  notifyListeners(frame);
  if (hydrationStartedByFrame.has(frame) || typeof fetch !== 'function') return;
  hydrationStartedByFrame.add(frame);

  const nowMs = Date.now();
  const startIso = new Date(nowMs - 15 * 86_400_000).toISOString().slice(0, 10);
  const stopIso = new Date(nowMs + 45 * 86_400_000).toISOString().slice(0, 10);
  const centerParam = frame === 'ssb' ? 'ssb' : 'helio';
  const bodies: string[] = frame === 'ssb' ? ['sun', ...PLANET_IDS] : [...PLANET_IDS];

  const fetchOne = async (id: string) => {
    try {
      const res = await fetch(
        `/api/jpl/vectors?body=${encodeURIComponent(id)}&center=${centerParam}&start=${startIso}&stop=${stopIso}&step=1d`
      );
      if (!res.ok) return;
      const data = (await res.json()) as HorizonsVectorWindow;
      if (data && data.source === 'horizons-live' && Array.isArray(data.samples) && data.samples.length > 0) {
        windowCache.set(makeHorizonsCacheKey(id, frame), data);
        notifyListeners(frame);
      }
    } catch {
      // Keep seamless VSOP87 fallback on network failure
    }
  };

  const batchA = bodies.slice(0, 4);
  const batchB = bodies.slice(4);
  void Promise.all(batchA.map(fetchOne)).then(() => Promise.all(batchB.map(fetchOne)));
}

/**
 * Evaluates a body's live JPL Horizons Ecliptic J2000 state (AU, AU/day) for the requested
 * frame (`heliocentric` or `ssb`) via Float64 cubic Hermite spline.
 */
export function sampleLivePlanetHorizons(
  bodyId: string,
  jd: number,
  frame: EphemerisFrame = 'heliocentric'
): InterpolatedHorizonsState | null {
  const w = windowCache.get(makeHorizonsCacheKey(bodyId, frame));
  if (!w || w.source !== 'horizons-live' || w.samples.length === 0) return null;
  return sampleHorizonsStateVector(w, jd);
}
