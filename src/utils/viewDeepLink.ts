import type { CameraMode, ViewMode } from '../three/solarTypes';

export interface SerializedViewState {
  viewMode: ViewMode;
  targetId?: string | null;
  epochJd?: number | null;
  cameraMode?: CameraMode;
  exoplanetName?: string | null;
  exoplanetMode?: 'orbit' | 'surface' | null;
}

export interface ParsedViewState {
  viewMode?: ViewMode;
  targetId?: string;
  epochJd?: number;
  cameraMode?: CameraMode;
  exoplanetName?: string;
  exoplanetMode?: 'orbit' | 'surface';
}

const MIN_VALID_JD = 1721423.5; // ~1 AD
const MAX_VALID_JD = 3182039.5; // ~4000 AD

/**
 * Serializes the active Helios camera/view state into URL search params,
 * preserving unrelated keys such as `?room=` or `?tour=`.
 */
export function serializeViewState(
  state: SerializedViewState,
  baseSearch = ''
): string {
  const params = new URLSearchParams(baseSearch);
  params.set('view', state.viewMode);

  if (state.targetId && state.targetId.trim()) {
    params.set('target', state.targetId.trim());
  } else {
    params.delete('target');
  }

  if (
    typeof state.epochJd === 'number' &&
    Number.isFinite(state.epochJd) &&
    state.epochJd >= MIN_VALID_JD &&
    state.epochJd <= MAX_VALID_JD
  ) {
    params.set('jd', state.epochJd.toFixed(4));
  } else {
    params.delete('jd');
  }

  if (state.cameraMode === 'free') {
    params.set('mode', 'free');
  } else {
    params.delete('mode');
  }

  if (state.exoplanetName && state.exoplanetName.trim()) {
    params.set('exo', state.exoplanetName.trim());
    params.set('exomode', state.exoplanetMode === 'surface' ? 'surface' : 'orbit');
  } else {
    params.delete('exo');
    params.delete('exomode');
  }

  const out = params.toString();
  return out ? `?${out}` : '';
}

/**
 * Builds a complete shareable URL string from the current window href (or origin+path).
 */
export function buildShareableViewUrl(
  state: SerializedViewState,
  currentHref: string
): string {
  try {
    const url = new URL(currentHref);
    url.search = serializeViewState(state, url.search);
    return url.toString();
  } catch {
    return serializeViewState(state);
  }
}

/**
 * Safely parses URL search parameters into a validated view state patch.
 */
export function parseViewState(
  search: string,
  validViewModes: ReadonlySet<string>
): ParsedViewState {
  const out: ParsedViewState = {};
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return out;
  }

  const rawView = params.get('view')?.trim().toLowerCase();
  if (rawView && validViewModes.has(rawView)) {
    out.viewMode = rawView as ViewMode;
  }

  const rawTarget = params.get('target')?.trim();
  if (rawTarget && rawTarget.length <= 64 && /^[a-z0-9._-]+$/i.test(rawTarget)) {
    out.targetId = rawTarget;
  }

  const rawJd = params.get('jd')?.trim();
  if (rawJd) {
    const parsed = Number(rawJd);
    if (Number.isFinite(parsed) && parsed >= MIN_VALID_JD && parsed <= MAX_VALID_JD) {
      out.epochJd = parsed;
    }
  }

  const rawMode = params.get('mode')?.trim().toLowerCase();
  if (rawMode === 'free' || rawMode === 'orbit') {
    out.cameraMode = rawMode;
  }

  const rawExo = params.get('exo')?.trim();
  if (rawExo && rawExo.length <= 80) {
    out.exoplanetName = rawExo;
    const rawExoMode = params.get('exomode')?.trim().toLowerCase();
    out.exoplanetMode = rawExoMode === 'surface' ? 'surface' : 'orbit';
  }

  return out;
}
