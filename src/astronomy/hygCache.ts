import { checkRepoAssetExists } from '../three/repoAssets';

export type HygCatalogObject = {
  ra?: number;
  raHours?: number;
  dec?: number;
  decDeg?: number;
  mag?: number;
  ci?: number;
  bv?: number;
};

export type HygCatalogRow = readonly [number, number, number, number] | HygCatalogObject;

let cachedPromise: Promise<HygCatalogRow[] | null> | null = null;

/**
 * Shared singleton loader for `/data/hyg_bright.json` (J2000 Hipparcos / HYG bright star catalog).
 * Prevents duplicate network fetches and JSON parsing across DistantStarField and NeighborhoodTier.
 */
export function loadHygBrightCatalog(): Promise<HygCatalogRow[] | null> {
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    try {
      if (!(await checkRepoAssetExists('/data/hyg_bright.json'))) return null;
      const res = await fetch('/data/hyg_bright.json');
      if (!res.ok) return null;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) return null;
      const rows = (await res.json()) as unknown;
      return Array.isArray(rows) ? (rows as HygCatalogRow[]) : null;
    } catch {
      return null;
    }
  })();
  return cachedPromise;
}
