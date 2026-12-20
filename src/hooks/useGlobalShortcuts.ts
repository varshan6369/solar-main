import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { ExoplanetRecord } from '../astronomy/exoplanets';
import { UNIVERSE_TIERS, type SpaceshipControlState } from '../three/playerSpaceship';
import type { CameraMode, ViewMode } from '../three/SolarSystemCanvas';
import { ESCAPE_PRIORITY, registerEscapeHandler } from './escapeStack';

export interface UseGlobalShortcutsParams {
  viewMode: ViewMode;
  activeDrawer: string;
  spaceshipActive: boolean;
  activeExoplanet: ExoplanetRecord | null;
  exoplanetMode: 'orbit' | 'surface';
  setQuickSearchOpen: Dispatch<SetStateAction<boolean>>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setShowGravityWell: Dispatch<SetStateAction<boolean>>;
  setShowSpacetimeMatrix: Dispatch<SetStateAction<boolean>>;
  setShowVectors: Dispatch<SetStateAction<boolean>>;
  setShowConstellations: Dispatch<SetStateAction<boolean>>;
  setDockCollapsed: Dispatch<SetStateAction<boolean>>;
  zenMode?: boolean;
  setZenMode?: Dispatch<SetStateAction<boolean>>;
  onHistoryBack?: () => void;
  onHistoryForward?: () => void;
  setActiveDrawer: Dispatch<
    SetStateAction<'none' | 'livefeeds' | 'exoplanets' | 'together' | 'bookmarks' | 'tools'>
  >;
  setSpaceship: Dispatch<SetStateAction<SpaceshipControlState>>;
  setCameraMode: Dispatch<SetStateAction<CameraMode>>;
  setExoplanetMode: Dispatch<SetStateAction<'orbit' | 'surface'>>;
  setActiveExoplanet: Dispatch<SetStateAction<ExoplanetRecord | null>>;
  onToggleCameraMode: () => void;
  onToggleSpaceship: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onShipWarpToTier: (tier: ViewMode) => void;
  onReturnOverview: () => void;
}

export function useGlobalShortcuts({
  viewMode,
  activeDrawer,
  spaceshipActive,
  activeExoplanet,
  exoplanetMode,
  setQuickSearchOpen,
  setIsPlaying,
  setShowGravityWell,
  setShowSpacetimeMatrix,
  setShowVectors,
  setShowConstellations,
  setDockCollapsed,
  zenMode = false,
  setZenMode,
  onHistoryBack,
  onHistoryForward,
  setActiveDrawer,
  setSpaceship,
  setCameraMode,
  setExoplanetMode,
  setActiveExoplanet,
  onToggleCameraMode,
  onToggleSpaceship,
  onChangeViewMode,
  onShipWarpToTier,
  onReturnOverview,
}: UseGlobalShortcutsParams): void {
  useEffect(() => {
    const onGlobalSearchKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowLeft' && onHistoryBack) {
        e.preventDefault();
        onHistoryBack();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowRight' && onHistoryForward) {
        e.preventDefault();
        onHistoryForward();
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tgt = e.target;
        const isEditable =
          tgt instanceof HTMLInputElement ||
          tgt instanceof HTMLTextAreaElement ||
          tgt instanceof HTMLSelectElement ||
          (tgt instanceof HTMLElement && tgt.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          setQuickSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onGlobalSearchKey);
    return () => window.removeEventListener('keydown', onGlobalSearchKey);
  }, [onHistoryBack, onHistoryForward, setQuickSearchOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        if (spaceshipActive) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'f' || e.key === 'F') {
        onToggleCameraMode();
      } else if (e.key === 'p' || e.key === 'P') {
        onToggleSpaceship();
      } else if (e.key === 'm' || e.key === 'M') {
        onChangeViewMode(viewMode === 'solar' ? 'milkyway' : 'solar');
      } else if (e.key === 'n' || e.key === 'N') {
        onChangeViewMode(viewMode === 'neighborhood' ? 'solar' : 'neighborhood');
      } else if (e.key === 'g' || e.key === 'G') {
        setShowGravityWell((v) => !v);
      } else if (e.key === 'x' || e.key === 'X') {
        setShowSpacetimeMatrix((v) => !v);
      } else if (e.key === 'v' || e.key === 'V') {
        setShowVectors((v) => !v);
      } else if (e.key === 'c' || e.key === 'C') {
        setShowConstellations((v) => !v);
      } else if ((e.key === 'z' || e.key === 'Z') && setZenMode) {
        setZenMode((z) => !z);
      } else if (spaceshipActive && e.key >= '1' && e.key <= '8') {
        const idx = Number(e.key) - 1;
        const targetTier = UNIVERSE_TIERS[idx];
        if (targetTier) {
          e.preventDefault();
          onShipWarpToTier(targetTier.id);
        }
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    onChangeViewMode,
    onShipWarpToTier,
    onToggleCameraMode,
    onToggleSpaceship,
    setDockCollapsed,
    setIsPlaying,
    setShowConstellations,
    setShowGravityWell,
    setShowSpacetimeMatrix,
    setShowVectors,
    setZenMode,
    spaceshipActive,
    viewMode,
  ]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    if (zenMode && setZenMode) {
      cleanups.push(
        registerEscapeHandler('zen-mode-exit', ESCAPE_PRIORITY.POPOVER, () => {
          setZenMode(false);
          return true;
        })
      );
    }
    if (activeDrawer !== 'none') {
      cleanups.push(
        registerEscapeHandler('active-drawer', ESCAPE_PRIORITY.DRAWER, () => {
          setActiveDrawer('none');
          return true;
        })
      );
    }
    if (spaceshipActive) {
      cleanups.push(
        registerEscapeHandler('spaceship-exit', ESCAPE_PRIORITY.SPACESHIP_EXIT, () => {
          setSpaceship((s) => ({ ...s, active: false, cruise: false, boosting: false }));
          setCameraMode('orbit');
          return true;
        })
      );
    }
    if (activeExoplanet) {
      cleanups.push(
        registerEscapeHandler('exoplanet-surface-exit', ESCAPE_PRIORITY.SURFACE_EXIT, () => {
          if (exoplanetMode === 'surface') {
            setExoplanetMode('orbit');
          } else {
            setActiveExoplanet(null);
          }
          return true;
        })
      );
    }
    cleanups.push(
      registerEscapeHandler('selection-overview', ESCAPE_PRIORITY.SELECTION_OVERVIEW, () => {
        onReturnOverview();
        return true;
      })
    );
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    activeDrawer,
    activeExoplanet,
    exoplanetMode,
    onReturnOverview,
    setActiveDrawer,
    setActiveExoplanet,
    setCameraMode,
    setExoplanetMode,
    setSpaceship,
    setZenMode,
    spaceshipActive,
    zenMode,
  ]);
}
