import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CameraHistoryEntry,
  CameraHistoryState,
  createCameraHistory,
  pushCameraHistory,
  stepCameraHistoryBack,
  stepCameraHistoryForward,
} from '../utils/cameraHistory';

export interface UseCameraHistoryParams {
  current: CameraHistoryEntry;
  onRestore: (entry: CameraHistoryEntry) => void;
}

export function useCameraHistory({ current, onRestore }: UseCameraHistoryParams) {
  const [history, setHistory] = useState<CameraHistoryState>(() => createCameraHistory(current));
  const restoringRef = useRef(false);
  const restoreTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (restoringRef.current) return;
    setHistory((prev) => pushCameraHistory(prev, current));
  }, [current.viewMode, current.targetId, current.exoplanetName, current.exoplanetMode, current.label]);

  useEffect(() => {
    return () => {
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current);
      }
    };
  }, []);

  const restoreEntry = useCallback(
    (entry: CameraHistoryEntry) => {
      restoringRef.current = true;
      onRestore(entry);
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current);
      }
      restoreTimerRef.current = window.setTimeout(() => {
        restoringRef.current = false;
        restoreTimerRef.current = null;
      }, 220);
    },
    [onRestore]
  );

  const goBack = useCallback(() => {
    setHistory((prev) => {
      const stepped = stepCameraHistoryBack(prev);
      if (stepped.entry) {
        queueMicrotask(() => restoreEntry(stepped.entry!));
      }
      return stepped.state;
    });
  }, [restoreEntry]);

  const goForward = useCallback(() => {
    setHistory((prev) => {
      const stepped = stepCameraHistoryForward(prev);
      if (stepped.entry) {
        queueMicrotask(() => restoreEntry(stepped.entry!));
      }
      return stepped.state;
    });
  }, [restoreEntry]);

  return {
    canGoBack: history.index > 0,
    canGoForward: history.index < history.entries.length - 1,
    historyLength: history.entries.length,
    historyIndex: history.index,
    previousEntry: history.index > 0 ? history.entries[history.index - 1] : null,
    nextEntry:
      history.index < history.entries.length - 1 ? history.entries[history.index + 1] : null,
    goBack,
    goForward,
  };
}
