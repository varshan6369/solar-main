import type { ViewMode } from '../three/solarTypes';

export interface CameraHistoryEntry {
  viewMode: ViewMode;
  targetId: string | null;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  label: string;
}

export interface CameraHistoryState {
  entries: CameraHistoryEntry[];
  index: number;
}

export const MAX_CAMERA_HISTORY = 40;

export function createCameraHistory(initial: CameraHistoryEntry): CameraHistoryState {
  return { entries: [initial], index: 0 };
}

export function isSameHistoryEntry(a: CameraHistoryEntry, b: CameraHistoryEntry): boolean {
  return (
    a.viewMode === b.viewMode &&
    a.targetId === b.targetId &&
    a.exoplanetName === b.exoplanetName &&
    a.exoplanetMode === b.exoplanetMode
  );
}

/**
 * Pushes a new navigation entry, truncating any forward branch and deduplicating
 * consecutive identical locations.
 */
export function pushCameraHistory(
  state: CameraHistoryState,
  entry: CameraHistoryEntry,
  maxSize: number = MAX_CAMERA_HISTORY
): CameraHistoryState {
  const current = state.entries[state.index];
  if (current && isSameHistoryEntry(current, entry)) {
    return state;
  }
  const sliced = state.entries.slice(0, state.index + 1);
  sliced.push(entry);
  if (sliced.length > maxSize) {
    const excess = sliced.length - maxSize;
    return {
      entries: sliced.slice(excess),
      index: sliced.length - excess - 1,
    };
  }
  return {
    entries: sliced,
    index: sliced.length - 1,
  };
}

export function stepCameraHistoryBack(
  state: CameraHistoryState
): { state: CameraHistoryState; entry: CameraHistoryEntry | null } {
  if (state.index <= 0) {
    return { state, entry: null };
  }
  const nextIndex = state.index - 1;
  return {
    state: { ...state, index: nextIndex },
    entry: state.entries[nextIndex] ?? null,
  };
}

export function stepCameraHistoryForward(
  state: CameraHistoryState
): { state: CameraHistoryState; entry: CameraHistoryEntry | null } {
  if (state.index >= state.entries.length - 1) {
    return { state, entry: null };
  }
  const nextIndex = state.index + 1;
  return {
    state: { ...state, index: nextIndex },
    entry: state.entries[nextIndex] ?? null,
  };
}
