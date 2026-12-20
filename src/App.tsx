import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { INSPECTOR_LEFT_MOTION } from './utils/panelMotion';
import { CelestialBodyId, isCometId, isExoticBodyId, isPlanetOrSun, SpacecraftId } from './astronomy/planetsData';
import { dateToJulianDate } from './astronomy/ephemeris';
import { computeSolarGalacticPosition } from './astronomy/galactic';
import { STELLAR_CATALOG, STELLAR_CATALOG_BY_ID } from './astronomy/stellarCatalog';
import type {
  CameraMode,
  CameraPresetKind,
  CosmicScaleSeekRequest,
  DeepSpaceStage,
  ExposureMode,
  GraphicsTheme,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  PickedSkyStar,
  SimulationSnapshot,
  ViewMode,
} from './three/SolarSystemCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isDeepSpaceStage, STAGE_LABELS, THEME_CYCLE, VALID_VIEW_MODES } from './utils/appStageMeta';
import {
  DEFAULT_NEIGHBORHOOD_CONTROLS,
  NeighborhoodControlsState,
} from './three/stellarModels';
import { stellarAudio } from './three/stellarAudio';
import {
  type FourKSupportResult,
  loadResolutionPreset,
  type ResolutionPreset,
  type ResolutionStatus,
  saveResolutionPreset,
} from './three/displayResolution';
import {
  loadQualityOverride,
  type QualityOverride,
  type QualityTier,
  saveQualityOverride,
} from './three/frameBudget';
import { SpacetimeMatrixMode } from './three/spacetimeMatrix';
import { HeaderBar } from './components/HeaderBar';
import { ControlDock } from './components/ControlDock';
import { ViewportHandles } from './components/ViewportHandles';
import { CosmicScaleBar, CosmicTourState } from './components/CosmicScaleBar';
import { PeerPresenceIndicators } from './components/PeerPresenceIndicators';
import { ObservatoryProvenanceStrip } from './components/ObservatoryProvenanceStrip';
import {
  type AutoMarkersDomController,
  AutoMarkersOverlay,
  type MarkerMode,
  type MarsLayerMode,
  type ScaleMode,
} from './components/AutoMarkersOverlay';
import type { EphemerisFrame, EphemerisProvenance } from './astronomy/horizonsVectors';
import { subscribeHorizonsCache } from './astronomy/horizonsCache';
import type { SkySurveyId } from './astronomy/healpix';
import type { CommandPaletteAction } from './components/QuickSearchModal';
import {
  DEFAULT_SPACESHIP_STATE,
  SpaceshipControlState,
  SpaceshipTelemetry,
} from './three/playerSpaceship';
import type { SurfaceCameraMode } from './three/ExoplanetViewport';
import { ExoplanetRecord, fetchExoplanets } from './astronomy/exoplanets';
import { explorationRoomClient } from './realtime/roomClient';
import { useRoomSync } from './hooks/useRoomSync';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useCameraHistory } from './hooks/useCameraHistory';
import { buildShareableViewUrl, parseViewState } from './utils/viewDeepLink';
import type { CameraHistoryEntry } from './utils/cameraHistory';
import type { AstronomicalTimelineEvent } from './astronomy/eventTimeline';
import { CosmicCheckpoint, ExtragalacticTier } from './astronomy/extragalacticCatalog';
import {
  CosmicWebSettings,
  DEFAULT_COSMIC_WEB_SETTINGS,
} from './astronomy/cosmicWebConfig';
import type { EclipsePreset } from './astronomy/eclipseMath';
import { SOLAR_SURFACE_PRESETS } from './astronomy/solarSurfacePresets';
import type {
  CustomTour,
  SavedBookmark,
} from './services/observatoryLibrary';

// On-demand code-split chunks: never fetched until the user enters or opens them
const SolarSystemCanvas = lazy(() =>
  import('./three/SolarSystemCanvas').then((m) => ({ default: m.SolarSystemCanvas }))
);
const ExoplanetViewport = lazy(() => import('./three/ExoplanetViewport'));
const ExoplanetHud = lazy(() =>
  import('./components/ExoplanetHud').then((m) => ({ default: m.ExoplanetHud }))
);
const ExoplanetDrawer = lazy(() =>
  import('./components/ExoplanetDrawer').then((m) => ({ default: m.ExoplanetDrawer }))
);
const TogetherDrawer = lazy(() =>
  import('./components/TogetherDrawer').then((m) => ({ default: m.TogetherDrawer }))
);
const QuickSearchModal = lazy(() =>
  import('./components/QuickSearchModal').then((m) => ({ default: m.QuickSearchModal }))
);
const ScaleCompareModal = lazy(() =>
  import('./components/ScaleCompareModal').then((m) => ({ default: m.ScaleCompareModal }))
);
const EventTimelineStrip = lazy(() =>
  import('./components/EventTimelineStrip').then((m) => ({ default: m.EventTimelineStrip }))
);
const LiveFeedsDrawer = lazy(() =>
  import('./components/LiveFeedsDrawer').then((m) => ({ default: m.LiveFeedsDrawer }))
);
const BookmarksDrawer = lazy(() =>
  import('./components/BookmarksDrawer').then((m) => ({ default: m.BookmarksDrawer }))
);
const ObservatoryToolsDrawer = lazy(() =>
  import('./components/ObservatoryToolsDrawer').then((m) => ({
    default: m.ObservatoryToolsDrawer,
  }))
);
import {
  computeMissionPlan,
  MissionNodeId,
  MissionPlanResult,
} from './astronomy/orbitalMission';
import { ObservatoryProfile, resolveProfileEpochDate } from './astronomy/observatoryProfiles';
const CreditsModal = lazy(() =>
  import('./components/CreditsModal').then((m) => ({ default: m.CreditsModal }))
);
const EngineLabModal = lazy(() =>
  import('./components/EngineLabModal').then((m) => ({ default: m.EngineLabModal }))
);
const PlanetInspector = lazy(() =>
  import('./components/PlanetInspector').then((m) => ({ default: m.PlanetInspector }))
);
const SpacetimeMatrixPanel = lazy(() =>
  import('./components/SpacetimeMatrixPanel').then((m) => ({ default: m.SpacetimeMatrixPanel }))
);
const CatalogDrawer = lazy(() =>
  import('./components/CatalogDrawer').then((m) => ({ default: m.CatalogDrawer }))
);
const ObjectInspector = lazy(() =>
  import('./components/ObjectInspector').then((m) => ({ default: m.ObjectInspector }))
);
const NeighborhoodDock = lazy(() =>
  import('./components/NeighborhoodDock').then((m) => ({ default: m.NeighborhoodDock }))
);
const ExtragalacticInspector = lazy(() =>
  import('./components/ExtragalacticInspector').then((m) => ({ default: m.ExtragalacticInspector }))
);
const CosmicWebDock = lazy(() =>
  import('./components/CosmicWebDock').then((m) => ({ default: m.CosmicWebDock }))
);
const SpaceshipHud = lazy(() =>
  import('./components/SpaceshipHud').then((m) => ({ default: m.SpaceshipHud }))
);



export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const qView = new URLSearchParams(window.location.search).get('view')?.trim().toLowerCase();
      if (qView && VALID_VIEW_MODES.has(qView)) return qView as ViewMode;
    } catch {
      // Ignore URL parse issues
    }
    return 'solar';
  });
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [helicalMode, setHelicalMode] = useState<boolean>(false);
  const [graphicsTheme, setGraphicsTheme] = useState<GraphicsTheme>('vibrant');
  const [exposureMode, setExposureMode] = useState<ExposureMode>('auto-hdr');
  const [resolutionPreset, setResolutionPreset] = useState<ResolutionPreset>(() =>
    loadResolutionPreset()
  );
  const [fourKMeta, setFourKMeta] = useState<FourKSupportResult>({
    supported: true,
    reason: '4K ready (checking GPU buffer limits…)',
  });
  const [resolutionStatus, setResolutionStatus] = useState<ResolutionStatus | null>(null);
  const handleChangeResolutionPreset = useCallback((next: ResolutionPreset) => {
    setResolutionPreset(next);
    saveResolutionPreset(next);
  }, []);
  const handleResolutionMeta = useCallback((meta: FourKSupportResult) => {
    setFourKMeta(meta);
    if (!meta.supported) {
      setResolutionPreset((prev) => {
        if (prev === '4k') {
          saveResolutionPreset('auto');
          return 'auto';
        }
        return prev;
      });
    }
  }, []);
  const [flySpeed, setFlySpeed] = useState<number>(28);

  const [selectedId, setSelectedId] = useState<CelestialBodyId | null>(null);
  const [selectedStellarId, setSelectedStellarId] = useState<string | null>(null);
  const [selectedLocalBodyId, setSelectedLocalBodyId] = useState<string | null>(null);
  const [selectedExtragalacticId, setSelectedExtragalacticId] = useState<string | null>(null);
  const [cosmicWebSettings, setCosmicWebSettings] = useState<CosmicWebSettings>(
    DEFAULT_COSMIC_WEB_SETTINGS
  );
  const [extragalacticFocusNonce, setExtragalacticFocusNonce] = useState<number>(0);
  const [cosmicScaleSeekRequest, setCosmicScaleSeekRequest] =
    useState<CosmicScaleSeekRequest | null>(null);
  const [cosmicTour, setCosmicTour] = useState<CosmicTourState>({
    playing: false,
    direction: 'out',
    speed: 1,
  });
  const [neighborhoodControls, setNeighborhoodControls] = useState<NeighborhoodControlsState>(
    DEFAULT_NEIGHBORHOOD_CONTROLS
  );
  const [neighborhoodFlyNonce, setNeighborhoodFlyNonce] = useState<number>(0);
  const [neighborhoodWaypoint, setNeighborhoodWaypoint] =
    useState<NeighborhoodWaypointRequest | null>(null);
  const [exportPngNonce, setExportPngNonce] = useState<number>(0);
  const [autoTourActive, setAutoTourActive] = useState<boolean>(false);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => stellarAudio.isMuted());

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedDaysPerSec, setSpeedDaysPerSec] = useState<number>(1);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showGuides, setShowGuides] = useState<boolean>(false);
  const [showIllustrative, setShowIllustrative] = useState<boolean>(false);
  const [qualityOverride, setQualityOverride] = useState<QualityOverride>(() =>
    loadQualityOverride()
  );
  const [qualityStatus, setQualityStatus] = useState<{
    tier: QualityTier;
    autoTier: QualityTier;
    renderScale: number;
    probeMs: number;
  } | null>(null);
  const handleChangeQualityOverride = useCallback((next: QualityOverride) => {
    setQualityOverride(next);
    saveQualityOverride(next);
  }, []);
  const handleToggleGuides = useCallback(() => setShowGuides((v) => !v), []);
  const handleToggleIllustrative = useCallback(() => {
    setShowIllustrative((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedId((cur) => (cur === 'comet' ? null : cur));
      }
      return next;
    });
  }, []);
  const [showBelts, setShowBelts] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showGravityWell, setShowGravityWell] = useState<boolean>(false);
  const [showSpacetimeMatrix, setShowSpacetimeMatrix] = useState<boolean>(false);
  const [matrixMode, setMatrixMode] = useState<SpacetimeMatrixMode>('tensor');
  const [matrixWarpStrength, setMatrixWarpStrength] = useState<number>(1.2);
  const [showVectors, setShowVectors] = useState<boolean>(false);
  const [showConstellations, setShowConstellations] = useState<boolean>(true);
  const [showSolarFlares, setShowSolarFlares] = useState<boolean>(true);
  const [trueScalePlanets, setTrueScalePlanets] = useState<boolean>(false);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('true-1to1');
  const [markerMode, setMarkerMode] = useState<MarkerMode>('auto');
  const [skySurvey, setSkySurvey] = useState<SkySurveyId>('dss2-color');
  const [marsLayer, setMarsLayer] = useState<MarsLayerMode>('mars-viking');
  const [ephemerisFrame, setEphemerisFrame] = useState<EphemerisFrame>('heliocentric');
  const [ephemerisSource, setEphemerisSource] = useState<EphemerisProvenance>('analytical-fallback');
  const autoMarkersControllerRef = useRef<AutoMarkersDomController | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [zenMode, setZenMode] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('helios:zenMode');
      if (stored === 'false') return false;
      if (stored === 'true') return true;
    } catch {
      // Ignore storage access errors in restricted iframes
    }
    return true;
  });
  const [engineLabOpen, setEngineLabOpen] = useState<boolean>(false);
  const [eventTimelineOpen, setEventTimelineOpen] = useState<boolean>(false);
  const [scaleCompareOpen, setScaleCompareOpen] = useState<boolean>(false);

  // Subscribe to live JPL Horizons 60-day state-vector cache (auto-updates as planets hydrate)
  useEffect(() => {
    return subscribeHorizonsCache((source) => {
      setEphemerisSource(source);
    });
  }, []);
  const [showCredits, setShowCredits] = useState<boolean>(false);
  const [activeDrawer, setActiveDrawer] = useState<
    'none' | 'livefeeds' | 'exoplanets' | 'together' | 'bookmarks' | 'tools'
  >('none');
  const [missionConfig, setMissionConfig] = useState<{
    originId: MissionNodeId;
    targetId: MissionNodeId;
    departureJd: number;
    tofOverrideDays: number | null;
    trimPrograde: number;
    trimRadial: number;
    trimNormal: number;
  }>(() => ({
    originId: 'earth',
    targetId: 'mars',
    departureJd: dateToJulianDate(new Date()),
    tofOverrideDays: null,
    trimPrograde: 0,
    trimRadial: 0,
    trimNormal: 0,
  }));
  const [missionArcVisible, setMissionArcVisible] = useState<boolean>(false);
  const [missionProgress, setMissionProgress] = useState<number>(0);
  const [activeProfileId, setActiveProfileId] = useState<string>('default');
  const [pickedSkyStar, setPickedSkyStar] = useState<PickedSkyStar | null>(null);
  const [activeCustomTour, setActiveCustomTour] = useState<{
    tour: CustomTour;
    stopIndex: number;
  } | null>(null);
  const [activeExoplanet, setActiveExoplanet] = useState<ExoplanetRecord | null>(null);
  const [exoplanetMode, setExoplanetMode] = useState<'orbit' | 'surface'>('orbit');
  const [starElevationDeg, setStarElevationDeg] = useState<number>(18);
  const [surfaceCameraMode, setSurfaceCameraMode] = useState<SurfaceCameraMode>('orbit');
  const [exoAnimPlaying, setExoAnimPlaying] = useState<boolean>(true);
  const [spaceship, setSpaceship] = useState<SpaceshipControlState>(DEFAULT_SPACESHIP_STATE);
  const [shipTelemetry, setShipTelemetry] = useState<SpaceshipTelemetry>({
    speedLabel: '0 km/s',
    warpFactor: 0,
    rollDeg: 0,
    pitchDeg: 0,
    headingDeg: 0,
    tierIndex: 1,
    tierName: 'Solar System',
    boosting: false,
    warpActive: false,
    speedNorm: 0,
  });
  const exoCacheRef = useRef<Map<string, ExoplanetRecord>>(new Map());
  const showLiveFeeds = activeDrawer === 'livefeeds';
  const showExoplanets = activeDrawer === 'exoplanets';
  const showTogether = activeDrawer === 'together';
  const showBookmarks = activeDrawer === 'bookmarks';
  const showTools = activeDrawer === 'tools';

  const activeMissionPlan = useMemo<MissionPlanResult | null>(() => {
    if (!showTools && !missionArcVisible) return null;
    if (missionConfig.originId === missionConfig.targetId) return null;
    return computeMissionPlan({
      originId: missionConfig.originId,
      targetId: missionConfig.targetId,
      departureJd: missionConfig.departureJd,
      tofDays: missionConfig.tofOverrideDays ?? undefined,
      trimProgradeKmS: missionConfig.trimPrograde,
      trimRadialKmS: missionConfig.trimRadial,
      trimNormalKmS: missionConfig.trimNormal,
      samples: 96,
      scaleMode,
    });
  }, [showTools, missionArcVisible, missionConfig, scaleMode]);

  const [overviewNonce, setOverviewNonce] = useState<number>(0);
  const [flyToNonce, setFlyToNonce] = useState<number>(0);
  const [syncLiveNonce, setSyncLiveNonce] = useState<number>(0);
  const [destinationWarpNonce, setDestinationWarpNonce] = useState<number>(0);
  const [warpStatus, setWarpStatus] = useState<{
    active: boolean;
    progress: number;
    fromStage: ViewMode;
    toStage: ViewMode;
  }>({ active: false, progress: 0, fromStage: 'solar', toStage: 'solar' });
  const [boundaryCue, setBoundaryCue] = useState<string | null>(null);
  const [cameraPresetRequest, setCameraPresetRequest] = useState<{
    preset: CameraPresetKind;
    nonce: number;
  } | null>(null);
  const [zoomRequest, setZoomRequest] = useState<{ factor: number; nonce: number } | null>(null);
  const [milkyWayZoomRequest, setMilkyWayZoomRequest] = useState<{
    kind: MilkyWayZoomKind;
    nonce: number;
  } | null>(null);
  const [epochJumpRequest, setEpochJumpRequest] = useState<{ jd: number; nonce: number } | null>(null);

  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(() => {
    const now = new Date();
    return {
      julianDate: dateToJulianDate(now),
      utcDate: now,
      planetStates: {},
      planetaryPhysics: {},
      barycenterOffset: {
        xAU: 0,
        yAU: 0,
        zAU: 0,
        offsetAU: 0,
        offsetKm: 0,
        offsetSolarRadii: 0,
        sceneX: 0,
        sceneY: 0,
        sceneZ: 0,
      },
      galacticState: computeSolarGalacticPosition(0.68),
      exoticStates: {},
      matrixProbe: null,
      cameraAzimuthDeg: 0,
      cameraElevationDeg: 28,
      cameraDistanceUnits:
        viewMode === 'universe'
          ? 504
          : viewMode === 'cosmicweb'
            ? 190
            : viewMode === 'supercluster'
              ? 156
              : viewMode === 'virgo'
                ? 143
                : viewMode === 'localgroup'
                  ? 96
                  : 228,
    };
  });

  const isLiveMode =
    Math.abs(speedDaysPerSec - 1 / 86400) < 1e-6 &&
    Math.abs(snapshot.utcDate.getTime() - Date.now()) < 120_000;

  const handleToggleAudioMute = useCallback(() => {
    const nextMuted = !stellarAudio.isMuted();
    stellarAudio.setMuted(nextMuted);
    setAudioMuted(nextMuted);
  }, []);

  const handleSelectBody = useCallback(
    (id: CelestialBodyId | null) => {
      if (id === 'ton618' && viewMode !== 'ton618') {
        setViewMode('ton618');
        setSelectedId('ton618');
        return;
      }
      if (id && isExoticBodyId(id) && viewMode !== id) {
        setViewMode(id);
      }
      setSelectedId(id);
    },
    [viewMode]
  );

  const handleVisitBody = useCallback(
    (id: CelestialBodyId) => {
      if (isExoticBodyId(id) && viewMode !== 'milkyway' && viewMode !== id) {
        setViewMode(id);
        setSelectedId(id);
        return;
      }
      setSelectedId(id);
      setFlyToNonce((n) => n + 1);
    },
    [viewMode]
  );

  const handleReturnOverview = useCallback(() => {
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    if (viewMode === 'neighborhood') {
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setNeighborhoodFlyNonce((n) => n + 1);
      return;
    }
    if (
      viewMode === 'localgroup' ||
      viewMode === 'virgo' ||
      viewMode === 'supercluster' ||
      viewMode === 'cosmicweb' ||
      viewMode === 'universe'
    ) {
      setSelectedExtragalacticId(null);
      setOverviewNonce((n) => n + 1);
      return;
    }
    setSelectedId(null);
    setOverviewNonce((n) => n + 1);
  }, [viewMode]);

  const handleChangeViewMode = useCallback((nextMode: ViewMode) => {
    setActiveExoplanet(null);
    setAutoTourActive(false);
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setViewMode(nextMode);
    setSelectedLocalBodyId(null);
    setSelectedExtragalacticId(null);
    if (nextMode === 'neighborhood') {
      setSelectedId(null);
      setSelectedStellarId(null);
    } else if (nextMode === 'milkyway') {
      setSelectedStellarId(null);
      setSelectedId('solar-galactic');
    } else if (isDeepSpaceStage(nextMode)) {
      setSelectedStellarId(null);
      setSelectedId(nextMode);
    } else {
      setSelectedStellarId(null);
      setSelectedId(null);
    }
  }, []);

  const handleEnsureSolarViewForMission = useCallback(
    (frameOverview = false) => {
      if (activeExoplanet) setActiveExoplanet(null);
      setPickedSkyStar(null);
      const switchingTier = viewMode !== 'solar' || activeExoplanet !== null;
      if (switchingTier) {
        handleChangeViewMode('solar');
      }
      if (frameOverview || switchingTier) {
        setSelectedId(null);
        setOverviewNonce((n) => n + 1);
      }
    },
    [activeExoplanet, viewMode, handleChangeViewMode]
  );

  const openExoplanetByName = useCallback(async (name: string, mode: 'orbit' | 'surface') => {
    const key = name.toLowerCase();
    const cached = exoCacheRef.current.get(key);
    if (cached) {
      setActiveExoplanet(cached);
      setExoplanetMode(mode);
      return;
    }
    try {
      const res = await fetchExoplanets('all', name, 6);
      const match =
        res.planets.find((p) => p.name.toLowerCase() === key) ?? res.planets[0] ?? null;
      if (match) {
        exoCacheRef.current.set(match.name.toLowerCase(), match);
        setActiveExoplanet(match);
        setExoplanetMode(mode);
      }
    } catch {
      // Ignore lookup failures
    }
  }, []);

  const handleVisitExoplanet = useCallback((planet: ExoplanetRecord, mode: 'orbit' | 'surface') => {
    exoCacheRef.current.set(planet.name.toLowerCase(), planet);
    setActiveExoplanet(planet);
    setExoplanetMode(mode);
    setPickedSkyStar(null);
    setActiveDrawer('none');
  }, []);

  const handleLandSolarBody = useCallback((preset: ExoplanetRecord) => {
    setActiveExoplanet(preset);
    setExoplanetMode('surface');
    setSurfaceCameraMode('orbit');
    setPickedSkyStar(null);
    setActiveDrawer('none');
  }, []);

  const handleJumpToEclipse = useCallback((preset: EclipsePreset) => {
    setActiveExoplanet(null);
    setPickedSkyStar(null);
    setViewMode('solar');
    setSelectedId(preset.focusBodyId);
    setSpeedDaysPerSec(1 / 1440);
    setIsPlaying(false);
    setEpochJumpRequest((prev) => ({ jd: preset.epochJd, nonce: (prev?.nonce ?? 0) + 1 }));
    setFlyToNonce((n) => n + 1);
    setBoundaryCue(`${preset.label.toUpperCase()} · ${preset.dateLabel}`);
  }, []);

  const handleJumpBookmark = useCallback(
    (bm: Pick<SavedBookmark, 'tier' | 'targetId' | 'epochJd' | 'surfaceBodyName' | 'surfaceMode'>) => {
      setPickedSkyStar(null);
      if (Number.isFinite(bm.epochJd)) {
        setEpochJumpRequest((prev) => ({ jd: bm.epochJd, nonce: (prev?.nonce ?? 0) + 1 }));
      }
      if (bm.surfaceBodyName && bm.surfaceMode !== 'none') {
        const solarMatch = Object.values(SOLAR_SURFACE_PRESETS).find(
          (r) => r && r.name.toLowerCase() === bm.surfaceBodyName?.toLowerCase()
        );
        if (solarMatch) {
          setActiveExoplanet(solarMatch);
          setExoplanetMode(bm.surfaceMode);
          return;
        }
        void openExoplanetByName(bm.surfaceBodyName, bm.surfaceMode);
        return;
      }
      setActiveExoplanet(null);
      if (VALID_VIEW_MODES.has(bm.tier)) {
        const nextTier = bm.tier as ViewMode;
        setViewMode(nextTier);
        if (nextTier === 'neighborhood') {
          setSelectedId(null);
          setSelectedStellarId(bm.targetId);
          setNeighborhoodFlyNonce((n) => n + 1);
        } else if (
          nextTier === 'localgroup' ||
          nextTier === 'virgo' ||
          nextTier === 'supercluster' ||
          nextTier === 'cosmicweb' ||
          nextTier === 'universe'
        ) {
          setSelectedId(null);
          setSelectedExtragalacticId(bm.targetId);
          if (bm.targetId) setExtragalacticFocusNonce((n) => n + 1);
        } else {
          setSelectedStellarId(null);
          setSelectedId(bm.targetId as CelestialBodyId | null);
          if (bm.targetId) setFlyToNonce((n) => n + 1);
        }
      }
    },
    [openExoplanetByName]
  );

  const handlePlayCustomTour = useCallback(
    (tour: CustomTour) => {
      if (!tour.stops.length) return;
      setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
      setAutoTourActive(false);
      setActiveDrawer('none');
      setActiveCustomTour({ tour, stopIndex: 0 });
      handleJumpBookmark(tour.stops[0]);
    },
    [handleJumpBookmark]
  );

  const handleStopCustomTour = useCallback(() => {
    setActiveCustomTour(null);
  }, []);

  useEffect(() => {
    if (!activeCustomTour) return;
    const stop = activeCustomTour.tour.stops[activeCustomTour.stopIndex];
    if (!stop) {
      setActiveCustomTour(null);
      return;
    }
    const dwellMs = Math.max(2500, Math.min(30_000, (stop.dwellSec || 6) * 1000));
    const timer = window.setTimeout(() => {
      const nextIdx = activeCustomTour.stopIndex + 1;
      if (nextIdx >= activeCustomTour.tour.stops.length) {
        setActiveCustomTour(null);
        return;
      }
      setActiveCustomTour({ tour: activeCustomTour.tour, stopIndex: nextIdx });
      handleJumpBookmark(activeCustomTour.tour.stops[nextIdx]);
    }, dwellMs);
    return () => window.clearTimeout(timer);
  }, [activeCustomTour, handleJumpBookmark]);

  // Auto-load shared public custom tour via ?tour=<shareId>
  useEffect(() => {
    try {
      const shareId = new URLSearchParams(window.location.search).get('tour')?.trim();
      if (!shareId) return;
      void import('./services/observatoryLibrary')
        .then(({ loadPublicTour }) => loadPublicTour(shareId))
        .then((tour) => {
          if (tour && tour.stops.length > 0) {
            handlePlayCustomTour(tour);
          }
        });
    } catch {
      // Ignore invalid tour query params
    }
  }, [handlePlayCustomTour]);

  // One-time deep-link restore for ?view=&target=&jd=&mode=&exo=&exomode=
  const deepLinkAppliedRef = useRef(false);
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;
    try {
      const parsed = parseViewState(window.location.search, VALID_VIEW_MODES);
      if (parsed.cameraMode === 'free') {
        setCameraMode('free');
      }
      if (typeof parsed.epochJd === 'number') {
        setIsPlaying(false);
        setEpochJumpRequest((prev) => ({ jd: parsed.epochJd!, nonce: (prev?.nonce ?? 0) + 1 }));
      }
      if (parsed.exoplanetName) {
        const mode = parsed.exoplanetMode ?? 'orbit';
        const solarMatch = Object.values(SOLAR_SURFACE_PRESETS).find(
          (r) => r && r.name.toLowerCase() === parsed.exoplanetName?.toLowerCase()
        );
        if (solarMatch) {
          setActiveExoplanet(solarMatch);
          setExoplanetMode(mode);
        } else {
          void openExoplanetByName(parsed.exoplanetName, mode);
        }
        return;
      }
      if (parsed.viewMode) {
        setViewMode(parsed.viewMode);
      }
      if (parsed.targetId) {
        const effectiveView = parsed.viewMode ?? viewMode;
        if (effectiveView === 'neighborhood') {
          setSelectedStellarId(parsed.targetId);
          setNeighborhoodFlyNonce((n) => n + 1);
        } else if (
          effectiveView === 'localgroup' ||
          effectiveView === 'virgo' ||
          effectiveView === 'supercluster' ||
          effectiveView === 'cosmicweb' ||
          effectiveView === 'universe'
        ) {
          setSelectedExtragalacticId(parsed.targetId);
          setExtragalacticFocusNonce((n) => n + 1);
        } else {
          setSelectedId(parsed.targetId as CelestialBodyId);
          setFlyToNonce((n) => n + 1);
        }
      }
    } catch {
      // Ignore malformed deep-link query params
    }
  }, [openExoplanetByName, viewMode]);

  const currentLocationLabel = useMemo(() => {
    if (activeExoplanet) {
      return `${activeExoplanet.name} · ${exoplanetMode === 'surface' ? 'Surface' : 'Orbit'}`;
    }
    if (viewMode === 'neighborhood' && selectedStellarId) {
      return STELLAR_CATALOG_BY_ID[selectedStellarId]?.name ?? 'Nearby Stars';
    }
    if (selectedId) {
      return `${STAGE_LABELS[viewMode]?.short ?? viewMode} · ${selectedId}`;
    }
    return STAGE_LABELS[viewMode]?.short ?? viewMode;
  }, [activeExoplanet, exoplanetMode, viewMode, selectedStellarId, selectedId]);

  const {
    roomSnap,
    followLeader,
    shouldFollowLeader,
    setFollowLeader,
    peerWarpRequest,
    remoteLeaderCameraPose,
    handleBroadcastCameraPose,
    handleCreateRoom,
    handleJoinRoom,
    handleLeaveRoom,
    handleJumpToPeer,
    handlePinWaypoint,
    handleJumpToWaypoint,
    handleBreakFollow,
  } = useRoomSync({
    viewMode,
    validViewModes: VALID_VIEW_MODES,
    selectedId,
    selectedStellarId,
    selectedExtragalacticId,
    activeExoplanet,
    exoplanetMode,
    currentLocationLabel,
    spaceship,
    setViewMode,
    setActiveExoplanet,
    setExoplanetMode,
    onChangeViewMode: handleChangeViewMode,
    openExoplanetByName,
  });

  const promptedRoomAuthRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      roomSnap.diagnostic === 'auth_required' &&
      roomSnap.roomCode &&
      promptedRoomAuthRef.current !== roomSnap.roomCode
    ) {
      promptedRoomAuthRef.current = roomSnap.roomCode;
      setActiveDrawer('together');
    }
  }, [roomSnap.diagnostic, roomSnap.roomCode]);

  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  const handleCosmicTierHandoff = useCallback(
    (
      toStage: 'solar' | 'neighborhood' | 'milkyway' | ExtragalacticTier,
      targetDistUnits: number,
      _dirVec: { x: number; y: number; z: number }
    ) => {
      setAutoTourActive(false);
      setSelectedId(null);
      setSelectedStellarId(null);
      setSelectedLocalBodyId(null);
      setSelectedExtragalacticId(null);
      setSnapshot((prev) => ({ ...prev, cameraDistanceUnits: targetDistUnits }));
      if (toStage === 'milkyway' && targetDistUnits < 90) {
        setBoundaryCue('ORION–CYGNUS SPUR EXIT · 26,670 LY (8.18 KPC) FROM SGR A*');
      } else if (toStage === 'neighborhood') {
        setBoundaryCue('ORION SPUR GATE · ENTERING STELLAR NEIGHBORHOOD');
      }
      setSpaceship((s) =>
        s.active ? { ...s, warpBurstNonce: s.warpBurstNonce + 1 } : s
      );
      setViewMode(toStage);
    },
    []
  );

  const handleUserInterruptTour = useCallback(() => {
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
  }, []);

  const handleToggleCosmicTour = useCallback(() => {
    stellarAudio.unlock();
    setCosmicTour((prev) => {
      const nextPlaying = !prev.playing;
      if (nextPlaying) {
        setDockCollapsed(true);
      }
      return { ...prev, playing: nextPlaying };
    });
  }, []);

  const handleStartUniverseToEarth = useCallback(() => {
    stellarAudio.unlock();
    setAutoTourActive(false);
    setSelectedId(null);
    setSelectedStellarId(null);
    setSelectedLocalBodyId(null);
    setSelectedExtragalacticId(null);
    setDockCollapsed(true);
    setCosmicScaleSeekRequest((prev) => ({
      u: 0.992,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setCosmicTour((prev) => ({
      playing: true,
      direction: 'in',
      speed: prev.speed,
    }));
  }, []);

  const handleToggleTourDirection = useCallback(() => {
    setCosmicTour((prev) => ({
      ...prev,
      direction: prev.direction === 'out' ? 'in' : 'out',
    }));
  }, []);

  const handleCycleTourSpeed = useCallback(() => {
    setCosmicTour((prev) => ({
      ...prev,
      speed: prev.speed === 0.5 ? 1 : prev.speed === 1 ? 2 : 0.5,
    }));
  }, []);

  const handleSeekCosmicLogU = useCallback((u: number) => {
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setSelectedExtragalacticId(null);
    setCosmicScaleSeekRequest((prev) => ({
      u,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleSelectCosmicCheckpoint = useCallback((cp: CosmicCheckpoint) => {
    stellarAudio.unlock();
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setSelectedExtragalacticId(null);
    if (cp.focusEarth) {
      setViewMode('solar');
      setSelectedId('earth');
      setCosmicScaleSeekRequest((prev) => ({
        u: cp.u,
        focusEarth: true,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      return;
    }
    setSelectedId(null);
    setSelectedStellarId(null);
    setSelectedLocalBodyId(null);
    setCosmicScaleSeekRequest((prev) => ({
      u: cp.u,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleFocusExtragalactic = useCallback((id: string) => {
    setSelectedExtragalacticId(id);
    setExtragalacticFocusNonce((n) => n + 1);
  }, []);

  const handleEnterInnerExtragalacticTier = useCallback(() => {
    setSelectedExtragalacticId(null);
    if (viewMode === 'localgroup') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.36, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'virgo') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.50, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'supercluster') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.62, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'cosmicweb') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.74, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'universe') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.87, nonce: (prev?.nonce ?? 0) + 1 }));
    }
  }, [viewMode]);

  const handleLaunchDeepSpaceWarp = useCallback(
    (stage: DeepSpaceStage) => {
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setSelectedId(stage);
      if (viewMode === stage) {
        setDestinationWarpNonce((n) => n + 1);
      } else {
        setViewMode(stage);
      }
    },
    [viewMode]
  );

  const handleSelectStellar = useCallback((id: string | null) => {
    stellarAudio.unlock();
    setSelectedLocalBodyId(null);
    setSelectedStellarId(id);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, []);

  const handleSelectLocalBody = useCallback(
    (localBodyId: string | null, parentStellarId?: string | null) => {
      stellarAudio.unlock();
      if (parentStellarId !== undefined && parentStellarId !== selectedStellarId) {
        setSelectedStellarId(parentStellarId);
      }
      setSelectedLocalBodyId(localBodyId);
      if (!localBodyId && (parentStellarId ?? selectedStellarId)) {
        setNeighborhoodFlyNonce((n) => n + 1);
      }
    },
    [selectedStellarId]
  );

  const handleAutoCaptureStellar = useCallback((stellarId: string | null) => {
    setSelectedStellarId((prev) => (prev === stellarId ? prev : stellarId));
    setSelectedLocalBodyId(null);
  }, []);

  const handleSolarBridgeHandoff = useCallback(
    (
      toStage: 'solar' | 'neighborhood',
      _dirVec: { x: number; y: number; z: number },
      targetStellarId?: string | null,
      silentRelease?: boolean
    ) => {
      stellarAudio.unlock();
      setAutoTourActive(false);
      setSelectedId(null);
      setSelectedLocalBodyId(null);
      setViewMode(toStage);
      if (toStage === 'neighborhood') {
        const star = targetStellarId ? STELLAR_CATALOG_BY_ID[targetStellarId] : null;
        setSelectedStellarId(targetStellarId ?? null);
        if (!silentRelease && star) {
          setBoundaryCue(`ENTERING ${star.name.toUpperCase()} (${star.distanceLy.toFixed(1)} LY)`);
        }
      } else {
        setSelectedStellarId(null);
        if (!silentRelease) {
          setBoundaryCue('APPROACHING SOL → SOLAR SYSTEM');
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!boundaryCue) return;
    const t = window.setTimeout(() => setBoundaryCue(null), 1800);
    return () => window.clearTimeout(t);
  }, [boundaryCue]);

  const handleChangeNeighborhoodControls = useCallback(
    (patch: Partial<NeighborhoodControlsState>) => {
      setNeighborhoodControls((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleNeighborhoodReset = useCallback(() => {
    setAutoTourActive(false);
    setNeighborhoodControls(DEFAULT_NEIGHBORHOOD_CONTROLS);
    setSelectedLocalBodyId(null);
    setSelectedStellarId(null);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, []);

  const handleNeighborhoodRandomize = useCallback(() => {
    setAutoTourActive(false);
    const pool = STELLAR_CATALOG.filter((e) => e.id !== selectedStellarId);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? STELLAR_CATALOG[0];
    setSelectedLocalBodyId(null);
    setSelectedStellarId(pick.id);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, [selectedStellarId]);

  const handleJumpCoordinates = useCallback(
    (raHours: number, decDeg: number, distanceLy: number, label: string) => {
      stellarAudio.unlock();
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setNeighborhoodWaypoint((prev) => ({
        raHours,
        decDeg,
        distanceLy,
        label,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    },
    []
  );

  useEffect(() => {
    if (!autoTourActive || viewMode !== 'neighborhood') return;
    if (!selectedStellarId) {
      setSelectedLocalBodyId(null);
      setSelectedStellarId(STELLAR_CATALOG[0].id);
      setNeighborhoodFlyNonce((n) => n + 1);
    }
    const timer = window.setInterval(() => {
      setSelectedLocalBodyId(null);
      setSelectedStellarId((prev) => {
        const idx = STELLAR_CATALOG.findIndex((e) => e.id === prev);
        const nextIdx = (idx + 1) % STELLAR_CATALOG.length;
        return STELLAR_CATALOG[nextIdx].id;
      });
      setNeighborhoodFlyNonce((n) => n + 1);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [autoTourActive, viewMode, selectedStellarId]);

  const handleCycleTheme = useCallback(() => {
    setGraphicsTheme((prev) => {
      const idx = THEME_CYCLE.indexOf(prev);
      return THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    });
  }, []);

  const handleSyncLive = useCallback(() => {
    setSpeedDaysPerSec(1 / 86400);
    setIsPlaying(true);
    setSyncLiveNonce((n) => n + 1);
  }, []);

  const handleSimulationTick = useCallback((next: SimulationSnapshot) => {
    setSnapshot(next);
  }, []);

  const handlePreset = useCallback((preset: CameraPresetKind) => {
    setSelectedId(null);
    setCameraPresetRequest((prev) => ({ preset, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleZoom = useCallback((factor: number) => {
    setZoomRequest((prev) => ({ factor, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleMilkyWayZoom = useCallback((kind: MilkyWayZoomKind) => {
    setSelectedId(null);
    setMilkyWayZoomRequest((prev) => ({ kind, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleScrubEpoch = useCallback((jd: number) => {
    setEpochJumpRequest((prev) => ({ jd, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    setSpaceship((s) => (s.active ? { ...s, active: false, cruise: false, boosting: false } : s));
    setCameraMode((m) => (m === 'orbit' ? 'free' : 'orbit'));
  }, []);

  const handleToggleSpaceship = useCallback(() => {
    stellarAudio.unlock();
    setActiveExoplanet(null);
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setAutoTourActive(false);
    setSpaceship((prev) => {
      const nextActive = !prev.active;
      setCameraMode(nextActive ? 'free' : 'orbit');
      if (nextActive) {
        setSelectedId(null);
        setSelectedStellarId(null);
        setSelectedLocalBodyId(null);
        setSelectedExtragalacticId(null);
        return { ...prev, active: true, boosting: false, warpBurstNonce: prev.warpBurstNonce + 1 };
      }
      return { ...prev, active: false, cruise: false, boosting: false };
    });
  }, []);

  const handleShipWarpToTier = useCallback(
    (tier: ViewMode) => {
      stellarAudio.unlock();
      handleChangeViewMode(tier);
      setCameraMode('free');
      setSpaceship((prev) => ({
        ...prev,
        active: true,
        warpBurstNonce: prev.warpBurstNonce + 1,
      }));
    },
    [handleChangeViewMode]
  );
  const handleToggleHelical = useCallback(() => setHelicalMode((h) => !h), []);
  const handleToggleOrbits = useCallback(() => setShowOrbits((v) => !v), []);
  const handleToggleBelts = useCallback(() => setShowBelts((v) => !v), []);
  const handleToggleLabels = useCallback(() => setShowLabels((v) => !v), []);
  const handleToggleGravityWell = useCallback(() => setShowGravityWell((v) => !v), []);
  const handleToggleSpacetimeMatrix = useCallback(() => setShowSpacetimeMatrix((v) => !v), []);
  const handleCloseSpacetimeMatrix = useCallback(() => setShowSpacetimeMatrix(false), []);
  const handleToggleVectors = useCallback(() => setShowVectors((v) => !v), []);
  const handleToggleConstellations = useCallback(() => setShowConstellations((v) => !v), []);
  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);
  const handleToggleSolarFlares = useCallback(() => setShowSolarFlares((v) => !v), []);
  const handleToggleExposureMode = useCallback(
    () => setExposureMode((m) => (m === 'auto-hdr' ? 'physical-irradiance' : 'auto-hdr')),
    []
  );
  const handleToggleDockCollapsed = useCallback(() => setDockCollapsed((c) => !c), []);
  const handleOpenCredits = useCallback(() => setShowCredits(true), []);
  const handleCloseCredits = useCallback(() => setShowCredits(false), []);
  const handleZoomInSolar = useCallback(() => handleZoom(0.76), [handleZoom]);
  const handleZoomOutSolar = useCallback(() => handleZoom(1.32), [handleZoom]);
  const handleZoomInNeighborhood = useCallback(() => handleZoom(0.72), [handleZoom]);
  const handleZoomOutNeighborhood = useCallback(() => handleZoom(1.38), [handleZoom]);
  const handleToggleAutoTour = useCallback(() => setAutoTourActive((a) => !a), []);
  const handleWarpOutNeighborhood = useCallback(() => handleChangeViewMode('solar'), [handleChangeViewMode]);
  const handleExportPng = useCallback(() => setExportPngNonce((n) => n + 1), []);
  const handleNeighborhoodFly = useCallback(() => setNeighborhoodFlyNonce((n) => n + 1), []);
  const handleSelectLocalBodyFromInspector = useCallback(
    (localId: string | null) => handleSelectLocalBody(localId, selectedStellarId),
    [handleSelectLocalBody, selectedStellarId]
  );

  const handleSelectTimelineEvent = useCallback((event: AstronomicalTimelineEvent) => {
    setActiveExoplanet(null);
    setPickedSkyStar(null);
    setViewMode('solar');
    setSelectedId(event.focusBodyId);
    setSpeedDaysPerSec(event.recommendedSpeedDaysPerSec);
    setIsPlaying(event.category !== 'eclipse');
    setEpochJumpRequest((prev) => ({ jd: event.epochJd, nonce: (prev?.nonce ?? 0) + 1 }));
    setFlyToNonce((n) => n + 1);
    setBoundaryCue(`${event.label.toUpperCase()} · ${event.dateLabel.toUpperCase()}`);
  }, []);

  const handleCopyViewLink = useCallback(() => {
    const targetId =
      viewMode === 'neighborhood'
        ? selectedStellarId
        : viewMode === 'localgroup' ||
            viewMode === 'virgo' ||
            viewMode === 'supercluster' ||
            viewMode === 'cosmicweb' ||
            viewMode === 'universe'
          ? selectedExtragalacticId
          : selectedId;
    const shareUrl = buildShareableViewUrl(
      {
        viewMode,
        targetId,
        epochJd: snapshot.julianDate,
        cameraMode,
        exoplanetName: activeExoplanet?.name ?? null,
        exoplanetMode: activeExoplanet ? exoplanetMode : null,
      },
      window.location.href
    );
    try {
      window.history.replaceState({}, '', shareUrl);
    } catch {
      // Ignore history restrictions
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard
        .writeText(shareUrl)
        .then(() => setBoundaryCue('SHAREABLE VIEW LINK COPIED'))
        .catch(() => setBoundaryCue('VIEW LINK UPDATED IN ADDRESS BAR'));
    } else {
      setBoundaryCue('VIEW LINK UPDATED IN ADDRESS BAR');
    }
  }, [
    activeExoplanet,
    cameraMode,
    exoplanetMode,
    selectedExtragalacticId,
    selectedId,
    selectedStellarId,
    snapshot.julianDate,
    viewMode,
  ]);

  const currentHistoryEntry = useMemo<CameraHistoryEntry>(
    () => ({
      viewMode,
      targetId:
        viewMode === 'neighborhood'
          ? selectedStellarId
          : viewMode === 'localgroup' ||
              viewMode === 'virgo' ||
              viewMode === 'supercluster' ||
              viewMode === 'cosmicweb' ||
              viewMode === 'universe'
            ? selectedExtragalacticId
            : selectedId,
      exoplanetName: activeExoplanet?.name ?? null,
      exoplanetMode: activeExoplanet ? exoplanetMode : null,
      label: currentLocationLabel,
    }),
    [
      activeExoplanet,
      currentLocationLabel,
      exoplanetMode,
      selectedExtragalacticId,
      selectedId,
      selectedStellarId,
      viewMode,
    ]
  );

  const handleRestoreHistoryEntry = useCallback(
    (entry: CameraHistoryEntry) => {
      setPickedSkyStar(null);
      if (entry.exoplanetName) {
        const mode = entry.exoplanetMode ?? 'orbit';
        const solarMatch = Object.values(SOLAR_SURFACE_PRESETS).find(
          (r) => r && r.name.toLowerCase() === entry.exoplanetName?.toLowerCase()
        );
        if (solarMatch) {
          setActiveExoplanet(solarMatch);
          setExoplanetMode(mode);
        } else {
          void openExoplanetByName(entry.exoplanetName, mode);
        }
        return;
      }
      setActiveExoplanet(null);
      setViewMode(entry.viewMode);
      if (entry.viewMode === 'neighborhood') {
        setSelectedId(null);
        setSelectedExtragalacticId(null);
        setSelectedStellarId(entry.targetId);
        setNeighborhoodFlyNonce((n) => n + 1);
      } else if (
        entry.viewMode === 'localgroup' ||
        entry.viewMode === 'virgo' ||
        entry.viewMode === 'supercluster' ||
        entry.viewMode === 'cosmicweb' ||
        entry.viewMode === 'universe'
      ) {
        setSelectedId(null);
        setSelectedStellarId(null);
        setSelectedExtragalacticId(entry.targetId);
        if (entry.targetId) setExtragalacticFocusNonce((n) => n + 1);
      } else {
        setSelectedStellarId(null);
        setSelectedExtragalacticId(null);
        setSelectedId(entry.targetId as CelestialBodyId | null);
        if (entry.targetId) setFlyToNonce((n) => n + 1);
        else setOverviewNonce((n) => n + 1);
      }
    },
    [openExoplanetByName]
  );

  const cameraHistory = useCameraHistory({
    current: currentHistoryEntry,
    onRestore: handleRestoreHistoryEntry,
  });

  const handleToggleEventTimeline = useCallback(() => {
    setEventTimelineOpen((v) => !v);
  }, []);
  const handleOpenScaleCompare = useCallback(() => {
    setScaleCompareOpen(true);
  }, []);
  const handleEnterZenMode = useCallback(() => {
    setZenMode(true);
  }, []);

  const commandPaletteActions = useMemo<CommandPaletteAction[]>(() => {
    const list: CommandPaletteAction[] = [
      {
        id: 'zen-mode',
        label: zenMode ? 'Exit Zen Mode' : 'Enter Zen Mode',
        sub: 'Hide or restore all interface chrome for unobstructed viewing',
        shortcut: 'Z',
        keywords: 'hide ui clean screenshot cinema fullscreen',
        accent: '#38bdf8',
        run: () => setZenMode((z) => !z),
      },
      {
        id: 'scale-compare',
        label: 'Open Scale Compare',
        sub: 'Compare planet and moon diameters & volumes side-by-side',
        keywords: 'size ratio diameter volume earth jupiter sun compare',
        accent: '#f59e0b',
        run: () => setScaleCompareOpen(true),
      },
      {
        id: 'event-timeline',
        label: eventTimelineOpen ? 'Hide Event Timeline' : 'Show Event Timeline',
        sub: 'Jump to eclipses, Europa Clipper EGA/arrival, and 67P perihelion',
        keywords: 'eclipse europa clipper comet 67p dates events',
        accent: '#38bdf8',
        run: () => setEventTimelineOpen((v) => !v),
      },
      {
        id: 'copy-view-link',
        label: 'Copy Shareable View Link',
        sub: 'Copy deep link including target, epoch JD, and camera mode',
        keywords: 'share url permalink deep link copy',
        accent: '#2dd4bf',
        run: handleCopyViewLink,
      },
      {
        id: 'play-pause',
        label: isPlaying ? 'Pause Simulation' : 'Resume Simulation',
        sub: 'Freeze or resume orbital motion and epoch clock',
        shortcut: 'Space',
        keywords: 'time clock stop start',
        run: handleTogglePlay,
      },
      {
        id: 'sync-live',
        label: 'Sync to Live UTC Now',
        sub: 'Reset simulation clock to current real-world date & 1× speed',
        keywords: 'now today reset clock real time',
        run: handleSyncLive,
      },
      {
        id: 'camera-mode',
        label: cameraMode === 'orbit' ? 'Switch to Free Fly Camera' : 'Switch to Orbit Camera',
        sub: 'Toggle between target orbit and WASD free flight',
        shortcut: 'F',
        keywords: 'fly controls wasd',
        run: handleToggleCameraMode,
      },
      {
        id: 'spaceship',
        label: spaceship.active ? 'Exit Spaceship Pilot' : 'Launch Spaceship Pilot',
        sub: 'Pilot a 3D spacecraft across all 8 cosmic scale tiers',
        shortcut: 'P',
        keywords: 'ship fly pilot cockpit warp',
        run: handleToggleSpaceship,
      },
      {
        id: 'toggle-orbits',
        label: showOrbits ? 'Hide Orbit Lines' : 'Show Orbit Lines',
        sub: 'Toggle Keplerian/VSOP87 orbital paths',
        keywords: 'paths rings trajectories',
        run: handleToggleOrbits,
      },
      {
        id: 'toggle-labels',
        label: showLabels ? 'Hide Object Labels' : 'Show Object Labels',
        sub: 'Toggle body and landmark name tags',
        keywords: 'names text tags',
        run: handleToggleLabels,
      },
      {
        id: 'toggle-gravity-well',
        label: showGravityWell ? 'Hide Gravity Well' : 'Show Gravity Well',
        sub: 'Toggle spacetime curvature funnel in Solar System',
        shortcut: 'G',
        keywords: 'relativity einstein mesh',
        run: handleToggleGravityWell,
      },
      {
        id: 'toggle-spacetime-matrix',
        label: showSpacetimeMatrix ? 'Hide 3D Spacetime Matrix' : 'Show 3D Spacetime Matrix',
        sub: 'Toggle volumetric tensor curvature field',
        shortcut: 'X',
        keywords: 'tensor lattice warp',
        run: handleToggleSpacetimeMatrix,
      },
      {
        id: 'toggle-vectors',
        label: showVectors ? 'Hide Velocity Vectors' : 'Show Velocity Vectors',
        sub: 'Toggle orbital velocity and gravity arrows',
        shortcut: 'V',
        keywords: 'arrows physics',
        run: handleToggleVectors,
      },
      {
        id: 'toggle-constellations',
        label: showConstellations ? 'Hide Constellations' : 'Show Constellations',
        sub: 'Toggle star constellation stick figures',
        shortcut: 'C',
        keywords: 'stars sky lines',
        run: handleToggleConstellations,
      },
      {
        id: 'cycle-theme',
        label: `Cycle Color Profile (${graphicsTheme})`,
        sub: 'Switch between Vibrant, Natural, and Spectral rendering palettes',
        keywords: 'theme palette color look',
        run: handleCycleTheme,
      },
      {
        id: 'toggle-audio',
        label: audioMuted ? 'Unmute Soundscape' : 'Mute Soundscape',
        sub: 'Toggle ambient deep-space audio synthesis',
        keywords: 'sound volume quiet',
        run: handleToggleAudioMute,
      },
      {
        id: 'open-together',
        label: 'Open Together / Multiplayer Rooms',
        sub: 'Create, join, or browse open shared exploration rooms',
        keywords: 'multiplayer friend room party join create',
        accent: '#f59e0b',
        run: () => setActiveDrawer('together'),
      },
      {
        id: 'open-exoplanets',
        label: 'Open Exoplanet Archive',
        sub: 'Browse NASA exoplanets and land on procedural worlds',
        keywords: 'kepler trappist surface land',
        run: () => setActiveDrawer('exoplanets'),
      },
      {
        id: 'open-tools',
        label: 'Open Observatory Tools',
        sub: 'Mission planner, NASA Trek tiles, Gaia DR3 & profiles',
        keywords: 'planner mission tiles gaia',
        run: () => setActiveDrawer('tools'),
      },
      {
        id: 'open-bookmarks',
        label: 'Open Saved Bookmarks & Tours',
        sub: 'Jump to saved views or play custom multi-stop tours',
        keywords: 'saved tour bookmark',
        run: () => setActiveDrawer('bookmarks'),
      },
      {
        id: 'open-live-feeds',
        label: 'Open Live NASA Feeds',
        sub: 'View live spacecraft telemetry and NASA media feeds',
        keywords: 'nasa feed live telemetry',
        run: () => setActiveDrawer('livefeeds'),
      },
    ];

    if (cameraHistory.canGoBack) {
      list.unshift({
        id: 'history-back',
        label: `Back to ${cameraHistory.previousEntry?.label ?? 'Previous View'}`,
        sub: 'Step backward in camera navigation history',
        shortcut: 'Alt+←',
        keywords: 'undo previous back history',
        accent: '#a78bfa',
        run: cameraHistory.goBack,
      });
    }
    if (cameraHistory.canGoForward) {
      list.unshift({
        id: 'history-forward',
        label: `Forward to ${cameraHistory.nextEntry?.label ?? 'Next View'}`,
        sub: 'Step forward in camera navigation history',
        shortcut: 'Alt+→',
        keywords: 'redo next forward history',
        accent: '#a78bfa',
        run: cameraHistory.goForward,
      });
    }
    return list;
  }, [
    audioMuted,
    cameraHistory.canGoBack,
    cameraHistory.canGoForward,
    cameraHistory.goBack,
    cameraHistory.goForward,
    cameraHistory.nextEntry?.label,
    cameraHistory.previousEntry?.label,
    cameraMode,
    eventTimelineOpen,
    graphicsTheme,
    handleCopyViewLink,
    handleCycleTheme,
    handleSyncLive,
    handleToggleAudioMute,
    handleToggleCameraMode,
    handleToggleConstellations,
    handleToggleGravityWell,
    handleToggleLabels,
    handleToggleOrbits,
    handleTogglePlay,
    handleToggleSpacetimeMatrix,
    handleToggleSpaceship,
    handleToggleVectors,
    isPlaying,
    showConstellations,
    showGravityWell,
    showLabels,
    showOrbits,
    showSpacetimeMatrix,
    showVectors,
    spaceship.active,
    zenMode,
  ]);

  useGlobalShortcuts({
    viewMode,
    activeDrawer,
    spaceshipActive: spaceship.active,
    activeExoplanet,
    exoplanetMode,
    setQuickSearchOpen,
    setIsPlaying,
    setShowGravityWell,
    setShowSpacetimeMatrix,
    setShowVectors,
    setShowConstellations,
    setDockCollapsed,
    zenMode,
    setZenMode,
    onHistoryBack: cameraHistory.goBack,
    onHistoryForward: cameraHistory.goForward,
    setActiveDrawer,
    setSpaceship,
    setCameraMode,
    setExoplanetMode,
    setActiveExoplanet,
    onToggleCameraMode: handleToggleCameraMode,
    onToggleSpaceship: handleToggleSpaceship,
    onChangeViewMode: handleChangeViewMode,
    onShipWarpToTier: handleShipWarpToTier,
    onReturnOverview: handleReturnOverview,
  });

  useEffect(() => {
    document.body.dataset.playing = String(isPlaying);
    document.body.dataset.selected =
      viewMode === 'neighborhood' ? (selectedStellarId ?? 'overview') : (selectedId ?? 'overview');
    document.body.dataset.speed = String(speedDaysPerSec);
    document.body.dataset.viewMode = viewMode;
    document.body.dataset.cameraMode = cameraMode;
    document.body.dataset.helical = String(helicalMode);
    document.body.dataset.theme = graphicsTheme;
    document.body.dataset.gravityWell = String(showGravityWell);
    document.body.dataset.spacetimeMatrix = String(showSpacetimeMatrix);
    document.body.dataset.matrixMode = matrixMode;
    document.body.dataset.vectors = String(showVectors);
    document.body.dataset.constellations = String(showConstellations);
    document.body.dataset.solarFlares = String(showSolarFlares);
    document.body.dataset.exposureMode = exposureMode;
    document.body.dataset.audioMuted = String(audioMuted);
    document.body.dataset.zenMode = String(zenMode);
    try {
      window.localStorage.setItem('helios:zenMode', String(zenMode));
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }, [
    isPlaying,
    selectedId,
    selectedStellarId,
    speedDaysPerSec,
    viewMode,
    cameraMode,
    helicalMode,
    graphicsTheme,
    showGravityWell,
    showSpacetimeMatrix,
    matrixMode,
    showVectors,
    showConstellations,
    showSolarFlares,
    exposureMode,
    audioMuted,
    zenMode,
  ]);

  const fromInfo = STAGE_LABELS[warpStatus.fromStage] ?? STAGE_LABELS.solar;
  const toInfo = STAGE_LABELS[warpStatus.toStage] ?? STAGE_LABELS.ton618;
  const isNeighborhood = viewMode === 'neighborhood';
  const isExtragalactic =
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe';

  return (
    <MotionConfig reducedMotion="user">
      <main className="relative w-screen h-screen overflow-hidden bg-black">
      <ErrorBoundary fallbackTitle="3D Observatory Viewport">
        <Suspense fallback={<div className="w-full h-full bg-black" />}>
          <SolarSystemCanvas
            viewMode={viewMode}
            cameraMode={cameraMode}
            helicalMode={helicalMode}
            graphicsTheme={graphicsTheme}
            exposureMode={exposureMode}
            resolutionPreset={resolutionPreset}
            qualityOverride={qualityOverride}
            onResolutionMeta={handleResolutionMeta}
            onResolutionStatus={setResolutionStatus}
            onQualityStatus={setQualityStatus}
            selectedId={selectedId}
            selectedStellarId={selectedStellarId}
            selectedLocalBodyId={selectedLocalBodyId}
            selectedExtragalacticId={selectedExtragalacticId}
            extragalacticFocusNonce={extragalacticFocusNonce}
            cosmicScaleSeekRequest={cosmicScaleSeekRequest}
            cosmicTour={cosmicTour}
            cosmicWebSettings={cosmicWebSettings}
            neighborhoodControls={neighborhoodControls}
            neighborhoodFlyNonce={neighborhoodFlyNonce}
            neighborhoodWaypoint={neighborhoodWaypoint}
            exportPngNonce={exportPngNonce}
            trueScalePlanets={trueScalePlanets}
            scaleMode={scaleMode}
            markerMode={markerMode}
            skySurvey={skySurvey}
            marsLayer={marsLayer}
            ephemerisFrame={ephemerisFrame}
            autoMarkersControllerRef={autoMarkersControllerRef}
            isPlaying={isPlaying}
            speedDaysPerSec={speedDaysPerSec}
            showOrbits={showOrbits}
            showGuides={showGuides}
            showIllustrative={showIllustrative}
            showBelts={showBelts}
            showLabels={showLabels}
            showGravityWell={showGravityWell}
            showSpacetimeMatrix={showSpacetimeMatrix}
            matrixMode={matrixMode}
            matrixWarpStrength={matrixWarpStrength}
            showVectors={showVectors}
            showConstellations={showConstellations}
            showSolarFlares={showSolarFlares}
            overviewNonce={overviewNonce}
            flyToNonce={flyToNonce}
            syncLiveNonce={syncLiveNonce}
            destinationWarpNonce={destinationWarpNonce}
            cameraPresetRequest={cameraPresetRequest}
            zoomRequest={zoomRequest}
            milkyWayZoomRequest={milkyWayZoomRequest}
            epochJumpRequest={epochJumpRequest}
            onSelectBody={handleSelectBody}
            onSelectStellarId={handleSelectStellar}
            onSelectLocalBody={handleSelectLocalBody}
            onSelectExtragalacticId={setSelectedExtragalacticId}
            onPickSkyStar={setPickedSkyStar}
            onAutoCaptureStellar={handleAutoCaptureStellar}
            onSolarBridgeHandoff={handleSolarBridgeHandoff}
            onCosmicTierHandoff={handleCosmicTierHandoff}
            onUserInterruptTour={handleUserInterruptTour}
            onSimulationTick={handleSimulationTick}
            onFlySpeedChange={setFlySpeed}
            onWarpProgress={setWarpStatus}
            roomPeers={roomSnap.status === 'connected' ? roomSnap.peers : undefined}
            selfPeerId={roomSnap.status === 'connected' ? roomSnap.selfId : null}
            peerWarpRequest={peerWarpRequest}
            remoteCameraPose={!activeExoplanet ? remoteLeaderCameraPose : null}
            followLeader={!activeExoplanet && shouldFollowLeader}
            onUserBreakFollow={handleBreakFollow}
            onCameraPose={!activeExoplanet ? handleBroadcastCameraPose : undefined}
            spaceship={activeExoplanet ? DEFAULT_SPACESHIP_STATE : spaceship}
            onSpaceshipTelemetry={setShipTelemetry}
            missionPlan={activeMissionPlan}
            missionArcVisible={missionArcVisible}
            missionProgress={missionProgress}
            paused={activeExoplanet !== null}
          />
        </Suspense>
      </ErrorBoundary>

      {activeExoplanet && (
        <div className="fixed inset-0 z-[15] bg-[#04060c]">
          <Suspense
            fallback={
              <div className="w-full h-full flex items-center justify-center bg-[#04060c] text-xs font-mono text-slate-400">
                Generating {activeExoplanet.name}…
              </div>
            }
          >
            <ExoplanetViewport
              planet={activeExoplanet}
              mode={exoplanetMode}
              starElevationDeg={starElevationDeg}
              surfaceCameraMode={surfaceCameraMode}
              animationsPlaying={exoAnimPlaying}
              remoteCameraPose={remoteLeaderCameraPose}
              followLeader={shouldFollowLeader}
              onUserBreakFollow={handleBreakFollow}
              onCameraPose={handleBroadcastCameraPose}
              resolutionPreset={resolutionPreset}
              onResolutionStatus={setResolutionStatus}
            />
            <ExoplanetHud
              planet={activeExoplanet}
              mode={exoplanetMode}
              starElevationDeg={starElevationDeg}
              surfaceCameraMode={surfaceCameraMode}
              animationsPlaying={exoAnimPlaying}
              inRoom={roomSnap.status === 'connected'}
              onChangeMode={(next) => {
                setSurfaceCameraMode('orbit');
                setExoplanetMode(next);
              }}
              onChangeStarElevation={setStarElevationDeg}
              onChangeSurfaceCameraMode={setSurfaceCameraMode}
              onToggleAnimations={() => setExoAnimPlaying((v) => !v)}
              onReturnUniverse={() => setActiveExoplanet(null)}
              onPinWaypoint={() => {
                handlePinWaypoint(
                  `${activeExoplanet.name} (${exoplanetMode === 'surface' ? 'Surface' : 'Orbit'})`,
                  `${activeExoplanet.eqTempK} K · ${activeExoplanet.distanceLy} ly`
                );
                setActiveDrawer('together');
              }}
            />
          </Suspense>
        </div>
      )}

      {!spaceship.active && !zenMode && (
        <>
          {viewMode === 'solar' && !activeExoplanet && (
            <AutoMarkersOverlay
              controllerRef={autoMarkersControllerRef}
              markerMode={markerMode}
              onSelectMarker={(id) => handleSelectBody(id as CelestialBodyId)}
            />
          )}
          <HeaderBar
        isLiveMode={isLiveMode}
        viewMode={viewMode}
        cameraMode={cameraMode}
        helicalMode={helicalMode}
        graphicsTheme={graphicsTheme}
        resolutionPreset={resolutionPreset}
        resolutionStatus={resolutionStatus}
        fourKSupported={fourKMeta.supported}
        fourKReason={fourKMeta.reason}
        onChangeResolutionPreset={handleChangeResolutionPreset}
        qualityOverride={qualityOverride}
        qualityStatus={qualityStatus}
        onChangeQualityOverride={handleChangeQualityOverride}
        showOrbits={showOrbits}
        showGuides={showGuides}
        showIllustrative={showIllustrative}
        showBelts={showBelts}
        showLabels={showLabels}
        showGravityWell={showGravityWell}
        showSpacetimeMatrix={showSpacetimeMatrix}
        showVectors={showVectors}
        showConstellations={showConstellations}
        hasSelection={
          activeExoplanet !== null
            ? false
            : isNeighborhood
              ? selectedStellarId !== null
              : isExtragalactic
                ? selectedExtragalacticId !== null
                : selectedId !== null
        }
        audioMuted={audioMuted}
        onChangeViewMode={handleChangeViewMode}
        onToggleCameraMode={handleToggleCameraMode}
        spaceshipActive={spaceship.active && !activeExoplanet}
        onToggleSpaceship={handleToggleSpaceship}
        onToggleHelical={handleToggleHelical}
        onCycleTheme={handleCycleTheme}
        onToggleOrbits={handleToggleOrbits}
        onToggleGuides={handleToggleGuides}
        onToggleIllustrative={handleToggleIllustrative}
        onToggleBelts={handleToggleBelts}
        onToggleLabels={handleToggleLabels}
        onToggleGravityWell={handleToggleGravityWell}
        onToggleSpacetimeMatrix={handleToggleSpacetimeMatrix}
        onToggleVectors={handleToggleVectors}
        onToggleConstellations={handleToggleConstellations}
        onToggleAudioMute={handleToggleAudioMute}
        onReturnOverview={() => {
          if (activeExoplanet) setActiveExoplanet(null);
          handleReturnOverview();
        }}
        liveFeedsOpen={showLiveFeeds}
        onToggleLiveFeeds={() =>
          setActiveDrawer((d) => (d === 'livefeeds' ? 'none' : 'livefeeds'))
        }
        exoplanetsOpen={showExoplanets}
        exoplanetActive={activeExoplanet !== null}
        onToggleExoplanets={() =>
          setActiveDrawer((d) => (d === 'exoplanets' ? 'none' : 'exoplanets'))
        }
        togetherOpen={showTogether}
        roomPeerCount={roomSnap.status === 'connected' ? roomSnap.peers.length : 0}
        onToggleTogether={() =>
          setActiveDrawer((d) => (d === 'together' ? 'none' : 'together'))
        }
        bookmarksOpen={showBookmarks}
        onToggleBookmarks={() =>
          setActiveDrawer((d) => (d === 'bookmarks' ? 'none' : 'bookmarks'))
        }
        toolsOpen={showTools}
        onToggleTools={() =>
          setActiveDrawer((d) => (d === 'tools' ? 'none' : 'tools'))
        }
        onSyncLive={handleSyncLive}
        onOpenCredits={handleOpenCredits}
      />
        </>
      )}

      {!activeExoplanet && !zenMode && (
        <>
      {!spaceship.active && roomSnap.status === 'connected' && (
        <PeerPresenceIndicators
          peers={roomSnap.peers}
          selfId={roomSnap.selfId}
          currentTier={viewMode}
          onJumpToPeer={handleJumpToPeer}
          onOpenRoomDrawer={() => setActiveDrawer('together')}
        />
      )}

      {!isNeighborhood && !isExtragalactic && !spaceship.active && (
        <ViewportHandles
          viewMode={viewMode}
          cameraMode={cameraMode}
          flySpeed={flySpeed}
          azimuthDeg={snapshot.cameraAzimuthDeg}
          elevationDeg={snapshot.cameraElevationDeg}
          cameraDistanceUnits={snapshot.cameraDistanceUnits}
          onSelectPreset={handlePreset}
          onZoomIn={handleZoomInSolar}
          onZoomOut={handleZoomOutSolar}
          onMilkyWayZoom={handleMilkyWayZoom}
        />
      )}

      <AnimatePresence>
        {!isNeighborhood && !isExtragalactic && !spaceship.active && showSpacetimeMatrix && (
          <Suspense key="spacetime-matrix-panel" fallback={null}>
            <SpacetimeMatrixPanel
              mode={matrixMode}
              warpStrength={matrixWarpStrength}
              probe={snapshot.matrixProbe}
              onChangeMode={setMatrixMode}
              onChangeWarp={setMatrixWarpStrength}
              onClose={handleCloseSpacetimeMatrix}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {(warpStatus.active || boundaryCue || activeCustomTour) && (
        <div className="pointer-events-none fixed top-[72px] left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[94vw]">
          {warpStatus.active && (
            <div
              data-testid="ton618-warp-banner"
              className="px-4 py-2 rounded-2xl glass-panel-elevated flex items-center gap-3 text-xs font-mono tracking-wider text-slate-100 whitespace-nowrap"
            >
              <span
                className={`font-semibold ${
                  warpStatus.toStage === 'ton618' ? 'text-rose-300' : 'text-sky-300'
                }`}
              >
                {warpStatus.fromStage === warpStatus.toStage
                  ? `Re-centering ${toInfo.short}`
                  : warpStatus.progress < 0.3
                    ? `Departing ${fromInfo.short}`
                    : warpStatus.progress < 0.7
                      ? `${fromInfo.short} → ${toInfo.short}`
                      : `Approaching ${toInfo.short}`}
              </span>
              <span className="text-slate-400 tabular-nums">
                {Math.round(warpStatus.progress * 100)}%
              </span>
            </div>
          )}

          {!warpStatus.active && boundaryCue && (
            <div
              data-testid="boundary-crossing-banner"
              className="px-4 py-1.5 rounded-2xl glass-panel-elevated text-[11px] font-mono tracking-wide text-sky-200 whitespace-nowrap"
            >
              {boundaryCue}
            </div>
          )}

          {activeCustomTour && (() => {
            const stop = activeCustomTour.tour.stops[activeCustomTour.stopIndex];
            if (!stop) return null;
            return (
              <div
                data-testid="custom-tour-bar"
                className="pointer-events-auto px-4 py-2 rounded-2xl glass-panel-elevated flex items-center gap-3 text-xs text-slate-100 max-w-[92vw]"
              >
                <span className="font-mono text-[10.5px] text-amber-300 tabular-nums shrink-0">
                  {activeCustomTour.stopIndex + 1} / {activeCustomTour.tour.stops.length}
                </span>
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">
                    {activeCustomTour.tour.title} · {stop.title}
                  </div>
                  {stop.caption && (
                    <div className="text-[11px] text-slate-400 truncate">{stop.caption}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleStopCustomTour}
                  className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-400/40 transition-colors cursor-pointer"
                >
                  Stop
                </button>
              </div>
            );
          })()}
        </div>
      )}

      <AnimatePresence>
        {pickedSkyStar && !spaceship.active && (
          <motion.aside
            key="sky-star-card"
            {...INSPECTOR_LEFT_MOTION}
            aria-label={`${pickedSkyStar.name} star astrometry`}
            data-testid="sky-star-card"
            className="fixed top-[72px] left-3 sm:left-5 z-20 w-[min(290px,calc(100vw-1.5rem))] rounded-2xl glass-panel-elevated p-3.5 text-slate-100 space-y-2.5"
          >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold text-white truncate">
                {pickedSkyStar.name}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {pickedSkyStar.id} · {pickedSkyStar.spectralType}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickedSkyStar(null)}
              aria-label="Close star details"
              className="px-1.5 py-0.5 rounded text-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] font-mono tabular-nums border-t border-slate-800/90 pt-2">
            <div>
              <span className="text-slate-500 block text-[10px]">V Mag</span>
              <span className="text-slate-100">{pickedSkyStar.vMag.toFixed(2)}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">Distance</span>
              <span className="text-slate-100">
                {pickedSkyStar.distanceLy < 100
                  ? `${pickedSkyStar.distanceLy.toFixed(2)} ly`
                  : `${Math.round(pickedSkyStar.distanceLy).toLocaleString('en-US')} ly`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">RA / Dec (J2000)</span>
              <span className="text-slate-100">
                {pickedSkyStar.raHours.toFixed(2)}h {pickedSkyStar.decDeg >= 0 ? '+' : ''}
                {pickedSkyStar.decDeg.toFixed(1)}°
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">Proper Motion</span>
              <span className="text-slate-100">{pickedSkyStar.pmTotalMasYr.toFixed(1)} mas/yr</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              RV {pickedSkyStar.rvKmS >= 0 ? '+' : ''}
              {pickedSkyStar.rvKmS.toFixed(1)} km/s
            </span>
            <button
              type="button"
              onClick={() => {
                const targetStar = pickedSkyStar;
                setPickedSkyStar(null);
                setViewMode('neighborhood');
                setSelectedId(null);
                setSelectedStellarId(null);
                handleJumpCoordinates(
                  targetStar.raHours,
                  targetStar.decDeg,
                  Math.min(480, Math.max(4, targetStar.distanceLy)),
                  targetStar.name
                );
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors cursor-pointer"
            >
              Fly Toward Star
            </button>
          </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {!isNeighborhood && !isExtragalactic && !spaceship.active && selectedId && (
          <Suspense key="planet-inspector" fallback={null}>
            <PlanetInspector
              bodyId={selectedId}
              simJd={snapshot.julianDate}
              liveState={
                (isPlanetOrSun(selectedId) && selectedId !== 'sun') || isCometId(selectedId)
                  ? snapshot.planetStates[selectedId]
                  : undefined
              }
              bodyPhysics={
                (isPlanetOrSun(selectedId) && selectedId !== 'sun') || isCometId(selectedId)
                  ? snapshot.planetaryPhysics[selectedId]
                  : undefined
              }
              barycenterOffset={snapshot.barycenterOffset}
              galacticState={snapshot.galacticState}
              exoticStates={snapshot.exoticStates}
              onSelectBody={handleVisitBody}
              onFlyToBody={handleVisitBody}
              onTriggerDestinationWarp={handleLaunchDeepSpaceWarp}
              onLandSolarBody={handleLandSolarBody}
              onJumpToEclipse={handleJumpToEclipse}
              onClose={handleReturnOverview}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isExtragalactic && !spaceship.active && selectedExtragalacticId && (
          <Suspense key="extragalactic-inspector" fallback={null}>
            <ExtragalacticInspector
              selectedId={selectedExtragalacticId}
              onClose={() => setSelectedExtragalacticId(null)}
              onFocus={handleFocusExtragalactic}
              onEnterInnerTier={handleEnterInnerExtragalacticTier}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isNeighborhood && !spaceship.active && (
          <Suspense key="neighborhood-catalog-drawer" fallback={null}>
            <CatalogDrawer
              selectedStellarId={selectedStellarId}
              unitMode={neighborhoodControls.unitMode}
              onSelectStellarId={handleSelectStellar}
              onJumpCoordinates={handleJumpCoordinates}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isNeighborhood && !spaceship.active && selectedStellarId && (
          <Suspense key="neighborhood-object-inspector" fallback={null}>
            <ObjectInspector
              stellarId={selectedStellarId}
              selectedLocalBodyId={selectedLocalBodyId}
              unitMode={neighborhoodControls.unitMode}
              binaryExaggerated={neighborhoodControls.binaryExaggerated}
              controls={neighborhoodControls}
              onChangeControls={handleChangeNeighborhoodControls}
              onOpenCredits={handleOpenCredits}
              onSelectLocalBody={handleSelectLocalBodyFromInspector}
              onFlyTo={handleNeighborhoodFly}
              onClose={handleReturnOverview}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {spaceship.active && (
        <Suspense fallback={null}>
          <SpaceshipHud
            state={spaceship}
            telemetry={shipTelemetry}
            viewMode={viewMode}
            onChangeHull={(hull) => setSpaceship((s) => ({ ...s, hull }))}
            onChangeView={(view) => setSpaceship((s) => ({ ...s, view }))}
            onChangeThrottle={(throttle) => setSpaceship((s) => ({ ...s, throttle }))}
            onToggleCruise={() => setSpaceship((s) => ({ ...s, cruise: !s.cruise }))}
            onSetBoosting={(boosting) => setSpaceship((s) => ({ ...s, boosting }))}
            onBrake={() =>
              setSpaceship((s) => ({
                ...s,
                cruise: false,
                boosting: false,
                brakeNonce: s.brakeNonce + 1,
              }))
            }
            onWarpToTier={handleShipWarpToTier}
            onExitShip={() => {
              setSpaceship((s) => ({ ...s, active: false, cruise: false, boosting: false }));
              setCameraMode('orbit');
            }}
          />
        </Suspense>
      )}
        </>
      )}

      {/* Single Unified Bottom Chrome Stack — Zero Overlap Across All Tiers & Viewports */}
      {!activeExoplanet && !spaceship.active && !zenMode && (
        <div className="pointer-events-none fixed bottom-0 inset-x-0 z-20 flex flex-col items-center gap-1.5">
          {!isNeighborhood && !isExtragalactic && viewMode === 'solar' && eventTimelineOpen && (
            <Suspense fallback={null}>
              <EventTimelineStrip
                open={eventTimelineOpen}
                currentJulianDate={snapshot.julianDate}
                onSelectEvent={handleSelectTimelineEvent}
                onClose={() => setEventTimelineOpen(false)}
              />
            </Suspense>
          )}

          {(viewMode === 'virgo' ||
            viewMode === 'supercluster' ||
            viewMode === 'cosmicweb' ||
            viewMode === 'universe') && (
            <Suspense fallback={null}>
              <CosmicWebDock
                settings={cosmicWebSettings}
                tierLabel={
                  viewMode === 'universe'
                    ? 'Observable Universe · 90.4 Gly CMB'
                    : viewMode === 'cosmicweb'
                      ? 'Cosmic Web · 2.5 Gly'
                      : viewMode === 'virgo'
                        ? 'Virgo Supercluster · 110 Mly'
                        : 'Laniakea Supercluster · 520 Mly'
                }
                onChange={setCosmicWebSettings}
              />
            </Suspense>
          )}

          {!isNeighborhood && !isExtragalactic && (
            <ControlDock
              viewMode={viewMode}
              cameraMode={cameraMode}
              flySpeed={flySpeed}
              isPlaying={isPlaying}
              speedDaysPerSec={speedDaysPerSec}
              currentJulianDate={snapshot.julianDate}
              currentYear={snapshot.utcDate.getUTCFullYear()}
              selectedId={selectedId}
              showSolarFlares={showSolarFlares}
              trueScalePlanets={trueScalePlanets}
              onToggleTrueScalePlanets={() => setTrueScalePlanets((v) => !v)}
              exposureMode={exposureMode}
              showSpacetimeMatrix={showSpacetimeMatrix}
              matrixWarpStrength={matrixWarpStrength}
              collapsed={dockCollapsed}
              onTogglePlay={handleTogglePlay}
              onChangeSpeed={setSpeedDaysPerSec}
              onScrubEpoch={handleScrubEpoch}
              onVisitBody={handleVisitBody}
              onReturnOverview={handleReturnOverview}
              onToggleSolarFlares={handleToggleSolarFlares}
              onToggleExposureMode={handleToggleExposureMode}
              onToggleSpacetimeMatrix={handleToggleSpacetimeMatrix}
              onChangeMatrixWarp={setMatrixWarpStrength}
              onMilkyWayZoom={handleMilkyWayZoom}
              onToggleCollapsed={handleToggleDockCollapsed}
              onSelectPreset={handlePreset}
              onTriggerDestinationWarp={handleLaunchDeepSpaceWarp}
              onChangeViewMode={handleChangeViewMode}
              canGoBack={cameraHistory.canGoBack}
              canGoForward={cameraHistory.canGoForward}
              onHistoryBack={cameraHistory.goBack}
              onHistoryForward={cameraHistory.goForward}
              eventTimelineOpen={eventTimelineOpen}
              onToggleEventTimeline={handleToggleEventTimeline}
              onOpenScaleCompare={handleOpenScaleCompare}
              onCopyViewLink={handleCopyViewLink}
              onEnterZenMode={handleEnterZenMode}
            />
          )}

          {isNeighborhood && (
            <Suspense fallback={null}>
              <NeighborhoodDock
                controls={neighborhoodControls}
                selectedStellarId={selectedStellarId}
                cameraDistanceLy={snapshot.cameraDistanceUnits}
                autoTourActive={autoTourActive}
                onChangeControls={handleChangeNeighborhoodControls}
                onSelectStellarId={handleSelectStellar}
                onZoomIn={handleZoomInNeighborhood}
                onZoomOut={handleZoomOutNeighborhood}
                onReset={handleNeighborhoodReset}
                onRandomize={handleNeighborhoodRandomize}
                onToggleAutoTour={handleToggleAutoTour}
                onWarpOut={handleWarpOutNeighborhood}
                onExportPng={handleExportPng}
                onOpenCredits={handleOpenCredits}
              />
            </Suspense>
          )}

          <div className="w-full">
            <CosmicScaleBar
              viewMode={viewMode}
              cameraDistanceUnits={snapshot.cameraDistanceUnits}
              selectedId={selectedId}
              tour={cosmicTour}
              onToggleTour={handleToggleCosmicTour}
              onStartUniverseToEarth={handleStartUniverseToEarth}
              onToggleDirection={handleToggleTourDirection}
              onCycleSpeed={handleCycleTourSpeed}
              onSeekLogU={handleSeekCosmicLogU}
              onSelectCheckpoint={handleSelectCosmicCheckpoint}
              trailingSlot={
                <ObservatoryProvenanceStrip
                  viewMode={viewMode}
                  exposureMode={exposureMode}
                  ephemerisSource={ephemerisSource}
                  ephemerisFrame={ephemerisFrame}
                  scaleMode={scaleMode}
                  markerMode={markerMode}
                  skySurvey={skySurvey}
                  marsLayer={marsLayer}
                  engineTelemetry={snapshot.engineTelemetry}
                  onToggleExposureMode={handleToggleExposureMode}
                  onToggleScaleMode={() =>
                    setScaleMode((m) => (m === 'true-1to1' ? 'comparison' : 'true-1to1'))
                  }
                  onCycleMarkerMode={() =>
                    setMarkerMode((m) => (m === 'auto' ? 'always' : m === 'always' ? 'off' : 'auto'))
                  }
                  onChangeSkySurvey={setSkySurvey}
                  onToggleMarsLayer={() =>
                    setMarsLayer((l) => (l === 'mars-viking' ? 'mars-mola' : 'mars-viking'))
                  }
                  onToggleEphemerisFrame={() =>
                    setEphemerisFrame((f) => (f === 'heliocentric' ? 'ssb' : 'heliocentric'))
                  }
                  onOpenEngineLab={() => setEngineLabOpen(true)}
                  onToggleZenMode={() => setZenMode(true)}
                />
              }
            />
          </div>
        </div>
      )}

      {zenMode && (
        <>
          <div
            className="pointer-events-none fixed top-4 left-5 z-40 select-none"
            data-testid="zen-brand-mark"
          >
            <span className="font-display text-[15px] font-semibold tracking-[0.14em] uppercase text-slate-100/85">
              Helios
            </span>
          </div>

          <nav
            aria-label="Quick cosmic scale switcher"
            data-testid="zen-tier-switcher"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 hidden sm:flex items-center gap-0.5 rounded-xl border border-white/[0.1] bg-[#070A12]/80 p-1"
          >
            {(
              [
                { id: 'solar', label: 'Solar' },
                { id: 'neighborhood', label: 'Stars' },
                { id: 'milkyway', label: 'Milky Way' },
                { id: 'localgroup', label: 'Local Group' },
              ] as const
            ).map((item) => {
              const active = viewMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`zen-tier-${item.id}`}
                  onClick={() => {
                    setActiveExoplanet(null);
                    handleChangeViewMode(item.id);
                  }}
                  aria-pressed={active}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    active
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                      : 'text-slate-300/80 hover:text-white hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="fixed bottom-4 right-4 z-40 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="zen-engine-lab-btn"
              onClick={() => setEngineLabOpen(true)}
              aria-label="Open 4-Layer Engine Lab"
              className="px-2.5 py-1.5 rounded-xl border border-white/[0.1] bg-[#070A12]/80 text-[11px] font-mono text-slate-300 hover:text-cyan-200 hover:border-cyan-400/35 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              Engine Lab
            </button>
            <button
              type="button"
              data-testid="exit-zen-mode-btn"
              onClick={() => setZenMode(false)}
              aria-label="Show Controls"
              className="px-3 py-1.5 rounded-xl border border-white/[0.14] bg-[#0B0F1A]/85 text-[11px] font-mono text-slate-100 hover:text-white hover:border-sky-400/40 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              Controls · Z
            </button>
          </div>
        </>
      )}

      {zenMode && boundaryCue && (
        <div
          data-testid="zen-boundary-banner"
          className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-2xl glass-panel-elevated text-[11px] font-mono tracking-wide text-sky-200 whitespace-nowrap"
        >
          {boundaryCue}
        </div>
      )}

      <AnimatePresence>
        {showExoplanets && (
          <Suspense key="drawer-exoplanets" fallback={null}>
            <ExoplanetDrawer
              open={showExoplanets}
              activePlanetName={activeExoplanet?.name ?? null}
              onClose={() => setActiveDrawer('none')}
              onVisitPlanet={handleVisitExoplanet}
            />
          </Suspense>
        )}

        {showTools && (
          <Suspense key="drawer-tools" fallback={null}>
            <ObservatoryToolsDrawer
              open={showTools}
              onClose={() => setActiveDrawer('none')}
              viewMode={viewMode}
              exoplanetActive={activeExoplanet !== null}
              scaleMode={scaleMode}
              missionConfig={missionConfig}
              onChangeMissionConfig={setMissionConfig}
              activeMissionPlan={activeMissionPlan}
              missionArcVisible={missionArcVisible}
              missionProgress={missionProgress}
              onToggleMissionArcVisible={(next) => {
                setMissionArcVisible(next);
                if (next && (viewMode !== 'solar' || activeExoplanet !== null)) {
                  handleEnsureSolarViewForMission(true);
                }
              }}
              onChangeMissionProgress={setMissionProgress}
              onEnsureSolarView={handleEnsureSolarViewForMission}
              onSyncSimClockToJd={(jd) => {
                handleEnsureSolarViewForMission(false);
                setIsPlaying(false);
                setEpochJumpRequest((prev) => ({
                  jd,
                  nonce: (prev?.nonce ?? 0) + 1,
                }));
              }}
              onSelectSolarBody={(id) => {
                if (activeExoplanet) setActiveExoplanet(null);
                setPickedSkyStar(null);
                if (viewMode !== 'solar') setViewMode('solar');
                if (id) {
                  setSelectedId(id);
                  setFlyToNonce((n) => n + 1);
                } else {
                  setSelectedId(null);
                  setOverviewNonce((n) => n + 1);
                }
              }}
              activeProfileId={activeProfileId}
              onChangeActiveProfileId={setActiveProfileId}
              onApplyProfile={(profile: ObservatoryProfile) => {
                if (activeExoplanet) setActiveExoplanet(null);
                setPickedSkyStar(null);
                setActiveProfileId(profile.id);
                handleChangeViewMode(profile.viewMode);
                setShowOrbits(profile.layers.showOrbits);
                setShowBelts(profile.layers.showBelts);
                setShowLabels(profile.layers.showLabels);
                setShowVectors(profile.layers.showVectors);
                setShowConstellations(profile.layers.showConstellations);
                setShowSolarFlares(profile.layers.showSolarFlares);
                setShowGravityWell(profile.layers.showGravityWell);
                if (profile.epochIso === 'live') {
                  handleSyncLive();
                } else {
                  const targetDate = resolveProfileEpochDate(profile);
                  setEpochJumpRequest((prev) => ({
                    jd: dateToJulianDate(targetDate),
                    nonce: (prev?.nonce ?? 0) + 1,
                  }));
                }
                // Apply profile's explicit speed & play/pause AFTER handleSyncLive so custom speeds aren't clobbered
                setSpeedDaysPerSec(profile.speedDaysPerSec);
                setIsPlaying(!profile.paused);
                if (profile.viewMode === 'solar') {
                  setSelectedId(profile.focusBodyId);
                  if (profile.focusBodyId) {
                    setFlyToNonce((n) => n + 1);
                  } else {
                    setOverviewNonce((n) => n + 1);
                  }
                }
              }}
              onOpenTogether={() => setActiveDrawer('together')}
              roomPeerCount={roomSnap.status === 'connected' ? roomSnap.peers.length : 0}
              roomCode={roomSnap.status === 'connected' ? roomSnap.roomCode : null}
              isRoomHost={
                roomSnap.status === 'connected' &&
                Boolean(roomSnap.selfId) &&
                roomSnap.leaderId === roomSnap.selfId
              }
            />
          </Suspense>
        )}

        {showTogether && (
          <Suspense key="drawer-together" fallback={null}>
            <TogetherDrawer
              open={showTogether}
              room={roomSnap}
              followLeader={followLeader}
              currentLocationLabel={currentLocationLabel}
              onClose={() => setActiveDrawer('none')}
              onCreateRoom={handleCreateRoom}
              onJoinRoom={handleJoinRoom}
              onLeaveRoom={handleLeaveRoom}
              onRename={(name) => explorationRoomClient.rename(name)}
              onToggleLeadTour={(active) => explorationRoomClient.claimTour(active)}
              onToggleFollowLeader={setFollowLeader}
              onJumpToPeer={handleJumpToPeer}
              onPinWaypoint={handlePinWaypoint}
              onJumpToWaypoint={handleJumpToWaypoint}
              onRemoveWaypoint={(id) => explorationRoomClient.removeWaypoint(id)}
              onSendChat={(text) => explorationRoomClient.sendChat(text)}
            />
          </Suspense>
        )}

        {showLiveFeeds && (
          <Suspense key="drawer-livefeeds" fallback={null}>
            <LiveFeedsDrawer
              open={showLiveFeeds}
              simJd={snapshot.julianDate}
              onClose={() => setActiveDrawer('none')}
              onFocusSpacecraft={(craftId: SpacecraftId) => {
                setActiveDrawer('none');
                setActiveExoplanet(null);
                setViewMode('solar');
                setSelectedId(craftId);
                setFlyToNonce((n) => n + 1);
              }}
              onFocusBody={(bodyId: CelestialBodyId) => {
                setActiveDrawer('none');
                setActiveExoplanet(null);
                setViewMode('solar');
                setSelectedId(bodyId);
                setFlyToNonce((n) => n + 1);
              }}
              onJumpToJd={(jd: number) => {
                setIsPlaying(false);
                handleScrubEpoch(jd);
              }}
            />
          </Suspense>
        )}

        {showBookmarks && (
          <Suspense key="drawer-bookmarks" fallback={null}>
            <BookmarksDrawer
              open={showBookmarks}
              currentTier={viewMode}
              currentTargetId={selectedId ?? selectedStellarId ?? selectedExtragalacticId ?? null}
              currentLabel={currentLocationLabel}
              currentEpochJd={snapshot.julianDate}
              currentSurfaceBodyName={activeExoplanet?.name ?? null}
              currentSurfaceMode={activeExoplanet ? exoplanetMode : 'none'}
              activeTourId={activeCustomTour?.tour.id ?? null}
              onClose={() => setActiveDrawer('none')}
              onJumpBookmark={(bm) => {
                setActiveDrawer('none');
                handleJumpBookmark(bm);
              }}
              onPlayTour={handlePlayCustomTour}
              onStopTour={handleStopCustomTour}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCredits && (
          <Suspense key="credits-modal" fallback={null}>
            <CreditsModal open={showCredits} onClose={handleCloseCredits} />
          </Suspense>
        )}

        {engineLabOpen && (
          <Suspense key="engine-lab-modal" fallback={null}>
            <EngineLabModal open={engineLabOpen} onClose={() => setEngineLabOpen(false)} />
          </Suspense>
        )}

        {scaleCompareOpen && (
          <Suspense key="scale-compare-modal" fallback={null}>
            <ScaleCompareModal
              open={scaleCompareOpen}
              initialLeftId={selectedId}
              onClose={() => setScaleCompareOpen(false)}
              onFocusBody={(id) => {
                setActiveExoplanet(null);
                if (viewMode !== 'solar') handleChangeViewMode('solar');
                setSelectedId(id);
                setFlyToNonce((n) => n + 1);
              }}
            />
          </Suspense>
        )}

        {quickSearchOpen && (
          <Suspense key="quick-search-modal" fallback={null}>
            <QuickSearchModal
              open={quickSearchOpen}
              actions={commandPaletteActions}
              onClose={() => setQuickSearchOpen(false)}
              onJumpTier={(tier) => {
                setActiveExoplanet(null);
                handleChangeViewMode(tier);
              }}
              onSelectBody={(id, tier) => {
                setActiveExoplanet(null);
                if (tier !== viewMode) handleChangeViewMode(tier);
                setSelectedId(id);
                setFlyToNonce((n) => n + 1);
              }}
              onSelectStar={(id) => {
                setActiveExoplanet(null);
                if (viewMode !== 'neighborhood') handleChangeViewMode('neighborhood');
                setSelectedStellarId(id);
              }}
              onSelectExtragalactic={(id, tier) => {
                setActiveExoplanet(null);
                if (viewMode !== tier) handleChangeViewMode(tier);
                setSelectedExtragalacticId(id);
                setExtragalacticFocusNonce((n) => n + 1);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>
      </main>
    </MotionConfig>
  );
}
