/**
 * Runtime Feature Flag Resolver for Helios Rendering Upgrades (PR 4).
 *
 * Strict precedence:
 *   1. URL query parameters (?flag_atmos=0&flag_ibl=0&flag_dem=0)
 *   2. localStorage overrides (instant Optics rollback persistence)
 *   3. Build-time defaults (VITE_FLAG_ATMOS, VITE_FLAG_IBL, VITE_FLAG_DEM)
 *
 * Zero-fetch guarantee: when a flag resolves to false, its loader
 * (EXRLoader, 2K DEM height maps, Sobel offscreen render targets)
 * is never requested or allocated.
 */

export type RenderingFlagKey =
  | 'enableDualAtmosphere'
  | 'enableSvsSpaceIbl'
  | 'enableDemReliefLod';

export interface RenderingFlags {
  enableDualAtmosphere: boolean;
  enableSvsSpaceIbl: boolean;
  enableDemReliefLod: boolean;
}

export const FLAG_META: Record<
  RenderingFlagKey,
  { urlParam: string; storageKey: string; envKey: string; label: string; defaultValue: boolean }
> = {
  enableDualAtmosphere: {
    urlParam: 'flag_atmos',
    storageKey: 'helios_flag_atmos',
    envKey: 'VITE_FLAG_ATMOS',
    label: 'Dual-Mesh Rayleigh/Mie Atmosphere',
    defaultValue: true,
  },
  enableSvsSpaceIbl: {
    urlParam: 'flag_ibl',
    storageKey: 'helios_flag_ibl',
    envKey: 'VITE_FLAG_IBL',
    label: 'SVS Deep-Space 1K EXR IBL',
    defaultValue: true,
  },
  enableDemReliefLod: {
    urlParam: 'flag_dem',
    storageKey: 'helios_flag_dem',
    envKey: 'VITE_FLAG_DEM',
    label: '2K DEM Relief & Regolith LOD',
    defaultValue: true,
  },
};

function parseBoolToken(raw: string | null | undefined): boolean | null {
  if (raw === null || raw === undefined) return null;
  const v = String(raw).trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return null;
}

export interface FlagResolveContext {
  search?: string;
  storage?: Pick<Storage, 'getItem'> | null;
  env?: Record<string, string | undefined>;
}

export function resolveRenderingFlags(ctx?: FlagResolveContext): RenderingFlags {
  const search =
    ctx?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const storage =
    ctx?.storage !== undefined
      ? ctx.storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;
  const env =
    ctx?.env ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)
      : {});

  const params = new URLSearchParams(search);
  const result: RenderingFlags = {
    enableDualAtmosphere: FLAG_META.enableDualAtmosphere.defaultValue,
    enableSvsSpaceIbl: FLAG_META.enableSvsSpaceIbl.defaultValue,
    enableDemReliefLod: FLAG_META.enableDemReliefLod.defaultValue,
  };

  for (const key of Object.keys(FLAG_META) as RenderingFlagKey[]) {
    const meta = FLAG_META[key];
    // 1. URL query param (highest precedence)
    const fromUrl = parseBoolToken(params.get(meta.urlParam));
    if (fromUrl !== null) {
      result[key] = fromUrl;
      continue;
    }
    // 2. localStorage override
    let fromStorage: boolean | null = null;
    try {
      fromStorage = parseBoolToken(storage?.getItem(meta.storageKey) ?? null);
    } catch {
      fromStorage = null;
    }
    if (fromStorage !== null) {
      result[key] = fromStorage;
      continue;
    }
    // 3. Build-time env default
    const fromEnv = parseBoolToken(env[meta.envKey]);
    if (fromEnv !== null) {
      result[key] = fromEnv;
      continue;
    }
    result[key] = meta.defaultValue;
  }

  return result;
}

export function setRenderingFlagOverride(key: RenderingFlagKey, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FLAG_META[key].storageKey, value ? '1' : '0');
  } catch {
    // ignore storage quota / privacy mode
  }
}

export function clearRenderingFlagOverrides(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of Object.keys(FLAG_META) as RenderingFlagKey[]) {
      window.localStorage.removeItem(FLAG_META[key].storageKey);
    }
  } catch {
    // ignore
  }
}

/**
 * Guarded lazy asset loader helper enforcing zero network requests when a flag is disabled.
 */
export function loadIfFlagEnabled<T>(
  enabled: boolean,
  loader: () => Promise<T>
): Promise<T | null> {
  if (!enabled) {
    return Promise.resolve(null);
  }
  return loader();
}
