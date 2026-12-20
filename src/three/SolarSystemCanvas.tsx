import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  isCometId,
  isExoticBodyId,
  isMoonId,
  isSpacecraftId,
  MOONS_BY_ID,
  REGIONS_BY_ID,
  SPACECRAFT_BY_ID,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { getExoticHeroStageSpec } from '../astronomy/galactic';
import { GAS_CLOUDS_BY_ID, REAL_GAS_CLOUDS } from '../astronomy/gasClouds';
import { MAJOR_CONSTELLATIONS } from '../astronomy/constellations';
import { STELLAR_CATALOG, STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { createInputController } from './inputController';
import { installAdaptiveComposerPipeline } from './composerPipeline';
import { computeBloomBufferSize, computeTargetPixelRatio } from './displayResolution';
import { frameBudget } from './frameBudget';
import { createLabelProjector } from './labelProjector';
import { createSolarScene } from './sceneSetup';
import { startSimulationLoop } from './simulationTick';
import { createRemotePeerShipMesh, SHIP_HULL_CATALOG } from './playerSpaceship';
import { createMissionArcOverlay, MissionArcOverlayHandles } from './missionArcOverlay';
import { installHeliosAudit, type HeliosAuditApi } from './sceneAudit';
import {
  applyCameraFrustumToPerspective,
  computeDynamicCameraFrustum,
  type PerspectiveCameraLike,
} from './cameraFrustum';
import { computeShowNbInSolarHysteresis } from './solarSkyBridge';
import {
  beginTierTransition,
  canDualCrossfadeExtragalactic,
  classifyTierTransitionKind,
  createTierTransitionState,
  isExtragalacticTierName,
  quinticSmooth,
  resetSharedOpticalTransition,
  sampleTierTransition,
  setSharedOpticalTransition,
} from './tierTransition';
import {
  computeForwardQuaternion,
  createPeerPoseBuffer,
  type PeerPoseBuffer,
  pushPoseSnapshot,
  sampleInterpolatedPose,
} from '../realtime/poseInterpolation';

const PEER_HULL_LABELS = new Map(SHIP_HULL_CATALOG.map((h) => [h.id, h.label]));
import {
  cameraToCosmicLogU,
  EXTRAGALACTIC_BY_ID,
  EXTRAGALACTIC_CATALOG,
} from '../astronomy/extragalacticCatalog';
import {
  NEIGHBORHOOD_OVERVIEW_CAM_POS,
  NEIGHBORHOOD_OVERVIEW_TARGET,
} from './neighborhoodTier';
import {
  CameraPresetKind,
  CanvasRuntimeProps,
  CosmicScaleSeekRequest,
  createSharedScratch,
  isExoticView,
  isExtragalacticView,
  isDeepSpaceView,
  MILKY_WAY_CAM_POS,
  MILKY_WAY_TARGET,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  OVERVIEW_CAM_POS,
  OVERVIEW_TARGET,
  SeamlessHandoffState,
  SolarSystemCanvasProps,
  TON618_HERO_CAM_POS,
  TON618_HERO_OFFSET,
  TON618_WORLD_POS,
  TransitionState,
  ViewMode,
  WarpRequestState,
} from './solarTypes';

function resolveStageOverviewPlacement(mode: ViewMode): {
  target: THREE.Vector3;
  cam: THREE.Vector3;
  minDistance: number;
  maxDistance: number;
} {
  if (mode === 'neighborhood') {
    return {
      target: NEIGHBORHOOD_OVERVIEW_TARGET.clone(),
      cam: NEIGHBORHOOD_OVERVIEW_CAM_POS.clone(),
      minDistance: 0.05,
      maxDistance: 2600,
    };
  }
  if (mode === 'ton618') {
    return {
      target: TON618_WORLD_POS.clone(),
      cam: TON618_HERO_CAM_POS.clone(),
      minDistance: 0.45,
      maxDistance: 4200,
    };
  }
  if (isExoticView(mode)) {
    const hSpec = getExoticHeroStageSpec(mode);
    return {
      target: hSpec.stagePos.clone(),
      cam: hSpec.stagePos.clone().add(hSpec.heroCamOffset),
      minDistance: 0.45,
      maxDistance: 4200,
    };
  }
  if (mode === 'milkyway') {
    return {
      target: MILKY_WAY_TARGET.clone(),
      cam: MILKY_WAY_CAM_POS.clone(),
      minDistance: 14,
      maxDistance: 680,
    };
  }
  if (mode === 'localgroup') {
    return { target: new THREE.Vector3(0, 0, 0), cam: new THREE.Vector3(36, 42, 78), minDistance: 8, maxDistance: 365 };
  }
  if (mode === 'virgo') {
    return { target: new THREE.Vector3(0, 0, 0), cam: new THREE.Vector3(52, 64, 118), minDistance: 9, maxDistance: 385 };
  }
  if (mode === 'supercluster') {
    return { target: new THREE.Vector3(0, 0, 0), cam: new THREE.Vector3(58, 68, 128), minDistance: 10, maxDistance: 430 };
  }
  if (mode === 'cosmicweb') {
    return { target: new THREE.Vector3(0, 0, 0), cam: new THREE.Vector3(76, 86, 152), minDistance: 11, maxDistance: 460 };
  }
  if (mode === 'universe') {
    return { target: new THREE.Vector3(0, 0, 0), cam: new THREE.Vector3(140, 165, 455), minDistance: 12, maxDistance: 580 };
  }
  return {
    target: OVERVIEW_TARGET.clone(),
    cam: OVERVIEW_CAM_POS.clone(),
    minDistance: 0.45,
    maxDistance: 4200,
  };
}

export type {
  CameraMode,
  CameraPresetKind,
  CosmicScaleSeekRequest,
  CosmicTourRuntimeState,
  DeepSpaceStage,
  ExposureMode,
  GraphicsTheme,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  SimulationSnapshot,
  SolarSystemCanvasProps,
  SpacetimeMatrixProbe,
  ViewMode,
} from './solarTypes';
export type { PickedSkyStar } from '../astronomy/starSpatialIndex';

const ALL_LABEL_ITEMS: ReadonlyArray<{ id: CelestialBodyId; name: string; accent: string }> = [
  ...BODY_ORDER.map((id) => ({
    id: id as CelestialBodyId,
    name: CELESTIAL_BODIES[id].name,
    accent: CELESTIAL_BODIES[id].accentColor,
  })),
  ...Object.values(MOONS_BY_ID).map((m) => ({
    id: m.id as CelestialBodyId,
    name: m.name,
    accent: m.color,
  })),
  ...SPACECRAFT_ORDER.map((id) => ({
    id: id as CelestialBodyId,
    name:
      id === 'iss'
        ? 'ISS'
        : id === 'hubble'
          ? 'Hubble'
          : id === 'jwst'
            ? 'JWST'
            : id === 'parker'
              ? 'Parker'
              : id === 'juno'
                ? 'Juno'
                : id === 'cassini'
                  ? 'Cassini'
                  : 'Voyager 1',
    accent: '#A78BFA',
  })),
  ...COMET_ORDER.map((id) => ({
    id: id as CelestialBodyId,
    name: COMETS_BY_ID[id].name,
    accent: COMETS_BY_ID[id].accentColor,
  })),
  { id: 'sagittarius-a', name: 'Sagittarius A* (Core)', accent: '#F59E0B' },
  { id: 'solar-galactic', name: 'Orion Spur Gate · Sol (26.7 kly)', accent: '#38BDF8' },
  ...EXOTIC_ORDER.map((id) => ({
    id: id as CelestialBodyId,
    name: EXOTIC_BODIES_BY_ID[id].name,
    accent: EXOTIC_BODIES_BY_ID[id].accentColor,
  })),
  { id: 'ton618', name: 'TON 618 (Quasar)', accent: '#F43F5E' },
];

const NON_SOL_STELLAR_CATALOG = STELLAR_CATALOG.filter((st) => st.id !== 'sol');

export interface CanvasFrustumSyncInput {
  camera: PerspectiveCameraLike & { position: { x: number; y: number; z: number } };
  target: { x: number; y: number; z: number };
  solarOrigin?: { x: number; y: number; z: number } | null;
  viewMode: ViewMode;
  isWarping?: boolean;
  warpProgress?: number;
  cosmicScaleWarpFactor?: number;
  hasCloseSelection?: boolean;
  spaceshipActive?: boolean;
  nearestSolidDist?: number;
  deadband?: number;
}

/**
 * Synchronizes PerspectiveCamera near/far clipping planes in SolarSystemCanvas immediately
 * on cosmic warps, scale seeks, tour playback, and follow-leader updates so projection
 * matrices never lag across 24-bit depth-buffer transitions.
 */
export function syncCanvasCameraFrustum(input: CanvasFrustumSyncInput): boolean {
  const {
    camera,
    target,
    solarOrigin,
    viewMode,
    isWarping = false,
    warpProgress,
    cosmicScaleWarpFactor = 0,
    hasCloseSelection = false,
    spaceshipActive = false,
    nearestSolidDist,
    deadband = isWarping || cosmicScaleWarpFactor > 0.35 ? 0.004 : 0.02,
  } = input;

  const camDistOrigin = Math.hypot(camera.position.x, camera.position.y, camera.position.z);
  const solarCamDistSun = solarOrigin
    ? Math.hypot(
        camera.position.x - solarOrigin.x,
        camera.position.y - solarOrigin.y,
        camera.position.z - solarOrigin.z
      )
    : camDistOrigin;
  const focusDist = Math.max(
    0.1,
    Math.hypot(
      camera.position.x - target.x,
      camera.position.y - target.y,
      camera.position.z - target.z
    )
  );
  const safeSolidDist =
    typeof nearestSolidDist === 'number' && Number.isFinite(nearestSolidDist)
      ? Math.max(0.03, nearestSolidDist)
      : Math.max(
          0.1,
          viewMode === 'solar'
            ? Math.min(focusDist, Math.max(0.1, solarCamDistSun - 1.5))
            : focusDist
        );

  const nextFrustum = computeDynamicCameraFrustum({
    viewMode,
    isWarping,
    warpProgress,
    cosmicScaleWarpFactor,
    showNbInSolar: computeShowNbInSolarHysteresis(
      solarCamDistSun,
      solarCamDistSun >= 285,
      viewMode,
      isWarping
    ),
    camDistOrigin,
    solarCamDistSun,
    focusDist,
    nearestSolidDist: safeSolidDist,
    hasCloseSelection,
    spaceshipActive,
  });

  return applyCameraFrustumToPerspective(camera, nextFrustum, deadband);
}

const SolarSystemCanvasInner: React.FC<SolarSystemCanvasProps> = ({
  viewMode,
  cameraMode,
  helicalMode,
  graphicsTheme,
  exposureMode,
  resolutionPreset,
  qualityOverride = 'auto',
  onResolutionMeta,
  onResolutionStatus,
  onQualityStatus,
  selectedId,
  selectedStellarId,
  selectedLocalBodyId,
  selectedExtragalacticId,
  extragalacticFocusNonce,
  cosmicScaleSeekRequest,
  cosmicTour,
  cosmicWebSettings,
  neighborhoodControls,
  neighborhoodFlyNonce,
  neighborhoodWaypoint,
  exportPngNonce,
  isPlaying,
  speedDaysPerSec,
  showOrbits,
  showGuides = false,
  showIllustrative = false,
  showBelts,
  showLabels,
  showGravityWell,
  showSpacetimeMatrix,
  matrixMode,
  matrixWarpStrength,
  showVectors,
  showConstellations,
  showSolarFlares,
  trueScalePlanets,
  scaleMode,
  markerMode,
  skySurvey,
  marsLayer,
  ephemerisFrame,
  autoMarkersControllerRef,
  overviewNonce,
  flyToNonce,
  syncLiveNonce,
  destinationWarpNonce,
  cameraPresetRequest,
  zoomRequest,
  milkyWayZoomRequest,
  epochJumpRequest,
  onSelectBody,
  onSelectStellarId,
  onSelectLocalBody,
  onSelectExtragalacticId,
  onPickSkyStar,
  onAutoCaptureStellar,
  onSolarBridgeHandoff,
  onCosmicTierHandoff,
  onUserInterruptTour,
  onSimulationTick,
  onFlySpeedChange,
  onWarpProgress,
  roomPeers,
  selfPeerId,
  peerWarpRequest,
  remoteCameraPose,
  followLeader,
  onUserBreakFollow,
  onCameraPose,
  spaceship,
  onSpaceshipTelemetry,
  missionPlan,
  missionArcVisible,
  missionProgress,
  paused,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const transitionVeilRef = useRef<HTMLDivElement | null>(null);
  const debugOverlayRef = useRef<HTMLDivElement | null>(null);
  const activeHandlesRef = useRef<ReturnType<typeof createSolarScene> | null>(null);
  const missionOverlayRef = useRef<MissionArcOverlayHandles | null>(null);
  const peerMarkerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const roomPeersRef = useRef(roomPeers);
  const selfPeerIdRef = useRef(selfPeerId);
  const remotePoseRef = useRef(remoteCameraPose);
  const followLeaderRef = useRef(Boolean(followLeader));
  const onBreakFollowRef = useRef(onUserBreakFollow);
  const onCameraPoseRef = useRef(onCameraPose);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const stellarLabelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const stellarBridgeLabelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const gasCloudLabelRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const extragalacticLabelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const waypointLabelRef = useRef<HTMLSpanElement | null>(null);
  const constellationLabelRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const hoveredLabelRef = useRef<CelestialBodyId | null>(null);
  const hoveredStellarLabelRef = useRef<string | null>(null);
  const hoveredBridgeLabelRef = useRef<string | null>(null);
  const hoveredCloudLabelRef = useRef<string | null>(null);
  const hoveredExtragalacticLabelRef = useRef<string | null>(null);
  const suppressLabelClickRef = useRef<boolean>(false);
  const getSolarDirRef = useRef<() => { x: number; y: number; z: number }>(() => ({
    x: 0.38,
    y: 0.34,
    z: 0.86,
  }));
  const getSolarDistRef = useRef<() => number>(() => 228);

  const [hoveredBodyId, setHoveredBodyId] = useState<CelestialBodyId | null>(null);
  const [hoveredStellarId, setHoveredStellarId] = useState<string | null>(null);
  const [hoveredBridgeId, setHoveredBridgeId] = useState<string | null>(null);
  const [hoveredCloudId, setHoveredCloudId] = useState<string | null>(null);
  const [hoveredExtragalacticId, setHoveredExtragalacticId] = useState<string | null>(null);
  const [hoveredLocalBody, setHoveredLocalBody] = useState<{
    id: string;
    name: string;
    sub: string;
    accent: string;
  } | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);

  const propsRef = useRef<CanvasRuntimeProps>({
    viewMode,
    cameraMode,
    helicalMode,
    graphicsTheme,
    exposureMode,
    resolutionPreset,
    qualityOverride,
    onResolutionStatus,
    onQualityStatus,
    selectedId,
    selectedStellarId,
    selectedLocalBodyId,
    selectedExtragalacticId,
    cosmicTour,
    cosmicWebSettings,
    neighborhoodControls,
    isPlaying,
    speedDaysPerSec,
    showOrbits,
    showGuides,
    showIllustrative,
    showBelts,
    showLabels,
    showGravityWell,
    showSpacetimeMatrix,
    matrixMode,
    matrixWarpStrength,
    showVectors,
    showConstellations,
    showSolarFlares,
    trueScalePlanets,
    scaleMode,
    markerMode,
    skySurvey,
    marsLayer,
    ephemerisFrame,
    autoMarkersControllerRef,
    onSelectBody,
    onSelectStellarId,
    onSelectLocalBody,
    onSelectExtragalacticId,
    onPickSkyStar,
    onAutoCaptureStellar,
    onSolarBridgeHandoff,
    onCosmicTierHandoff,
    onUserInterruptTour,
    onSimulationTick,
    onFlySpeedChange,
    onWarpProgress,
    spaceship,
    onSpaceshipTelemetry,
    paused,
  });
  useLayoutEffect(() => {
    roomPeersRef.current = roomPeers;
    selfPeerIdRef.current = selfPeerId;
    remotePoseRef.current = remoteCameraPose;
    followLeaderRef.current = Boolean(followLeader);
    onBreakFollowRef.current = onUserBreakFollow;
    onCameraPoseRef.current = onCameraPose;
    propsRef.current = {
      viewMode,
      cameraMode,
      helicalMode,
      graphicsTheme,
      exposureMode,
      resolutionPreset,
      qualityOverride,
      onResolutionStatus,
      onQualityStatus,
      selectedId,
      selectedStellarId,
      selectedLocalBodyId,
      selectedExtragalacticId,
      cosmicTour,
      cosmicWebSettings,
      neighborhoodControls,
      isPlaying,
      speedDaysPerSec,
      showOrbits,
      showGuides,
      showIllustrative,
      showBelts,
      showLabels,
      showGravityWell,
      showSpacetimeMatrix,
      matrixMode,
      matrixWarpStrength,
      showVectors,
      showConstellations,
      showSolarFlares,
      trueScalePlanets,
      scaleMode,
      markerMode,
      skySurvey,
      marsLayer,
      ephemerisFrame,
      autoMarkersControllerRef,
      onSelectBody,
      onSelectStellarId,
      onSelectLocalBody,
      onSelectExtragalacticId,
      onPickSkyStar,
      onAutoCaptureStellar,
      onSolarBridgeHandoff,
      onCosmicTierHandoff,
      onUserInterruptTour,
      onSimulationTick,
      onFlySpeedChange,
      onWarpProgress,
      spaceship,
      onSpaceshipTelemetry,
      paused,
    };
  });

  const transitionRef = useRef<TransitionState>({
    active: false,
    targetId: null,
    stellarTargetId: null,
    toOverview: false,
    customPos: null,
    customTarget: null,
  });

  const seamlessHandoffRef = useRef<SeamlessHandoffState>({
    active: false,
    toStage: 'neighborhood',
    dirVec: { x: 0.38, y: 0.34, z: 0.86 },
    targetStellarId: null,
  });

  const warpRequestRef = useRef<WarpRequestState>({
    nonce: 0,
    fromStage: 'solar',
    toStage: 'solar',
  });

  const syncStageRootsForViewMode = (
    handles: ReturnType<typeof createSolarScene>,
    targetMode: ViewMode
  ) => {
    const isNb = targetMode === 'neighborhood';
    const isMw = targetMode === 'milkyway';
    const isEg = isExtragalacticView(targetMode);
    const isT6 = targetMode === 'ton618';
    const isDeep = isDeepSpaceView(targetMode);

    handles.solarGroup.visible = targetMode === 'solar';
    handles.solarGroup.scale.setScalar(1);
    handles.helicalGroup.visible =
      targetMode === 'solar' && Boolean(propsRef.current.helicalMode);
    if (targetMode !== 'solar') {
      handles.solarSkyBridge.root.visible = false;
    } else {
      // Keep outer heliosphere bridge strictly hidden until camera nears the Solar -> Stars seam
      const solarDist = handles.camera.position.distanceTo(handles.solarGroup.position);
      if (solarDist < 220) {
        handles.solarSkyBridge.root.visible = false;
      }
    }

    handles.starfield.points.visible = !isEg;
    if (!handles.starfield.points.visible) {
      handles.starfield.warpLines.visible = false;
    }
    handles.nebulaDome.mesh.visible = targetMode !== 'universe';
    handles.nebulaDome.mesh.position.copy(handles.camera.position);
    if (handles.hipsSkyDome?.group) {
      handles.hipsSkyDome.group.visible = !isEg;
    }

    const fogObj = handles.scene.fog as THREE.FogExp2 | null;
    if (fogObj) {
      fogObj.density =
        isNb || isEg ? 0.000002 : isDeep || isMw ? 0.000012 : 0.00018;
    }

    const nbStage = isNb ? handles.ensureNeighborhoodStage() : handles.getNeighborhoodStage();
    if (nbStage) {
      nbStage.setLightsEnabled(isNb);
      nbStage.root.visible = isNb;
      if (isNb) {
        nbStage.root.scale.setScalar(1);
        nbStage.root.position.set(0, 0, 0);
      }
    }

    const mwStage = isMw || isDeep ? handles.ensureMilkyWayStage() : handles.getMilkyWayStage();
    if (mwStage) {
      mwStage.milkyWay.root.visible = isMw || isDeep;
      for (const eId of EXOTIC_ORDER) {
        const ex = mwStage.exoticAssemblies[eId];
        if (ex) {
          ex.heroRoot.visible = targetMode === eId;
          ex.transitBridge.visible = false;
        }
      }
    }

    const t6Stage = isT6 ? handles.ensureTon618Stage() : handles.getTon618Stage();
    if (t6Stage) {
      t6Stage.ton618.root.visible = isT6;
      t6Stage.ton618.intergalacticBridge.visible = false;
    }

    const egStage = isEg ? handles.ensureExtragalacticStage() : handles.getExtragalacticStage();
    if (egStage) {
      egStage.root.visible = isEg;
      if (isEg) {
        egStage.update(
          0.016,
          0,
          targetMode,
          propsRef.current.selectedExtragalacticId ?? null,
          null,
          propsRef.current.showOrbits,
          handles.renderer.getPixelRatio(),
          propsRef.current.cosmicWebSettings,
          handles.prefersReducedMotion
        );
      }
    }
  };

  const renderImmediateFrame = (handles: ReturnType<typeof createSolarScene>) => {
    try {
      if (handles.composer) {
        handles.composer.render();
      } else {
        handles.renderer.render(handles.scene, handles.camera);
      }
    } catch {
      // Ignore transient WebGL errors during unmount or context loss
    }
  };

  const tierTransitionRef = useRef(createTierTransitionState());
  const tierTransitionRafRef = useRef<number | null>(null);
  const stopTierTransitionLoop = () => {
    if (tierTransitionRafRef.current !== null) {
      cancelAnimationFrame(tierTransitionRafRef.current);
      tierTransitionRafRef.current = null;
    }
    resetSharedOpticalTransition();
    const veil = transitionVeilRef.current;
    if (veil) {
      veil.style.opacity = '0';
      veil.style.display = 'none';
    }
  };

  const runVisualTierTransition = (
    fromMode: ViewMode,
    toMode: ViewMode,
    isDirectJump: boolean,
    onMidpoint?: () => void
  ) => {
    if (tierTransitionRafRef.current !== null) {
      cancelAnimationFrame(tierTransitionRafRef.current);
      tierTransitionRafRef.current = null;
    }
    const handles = activeHandlesRef.current;
    const reduced = Boolean(handles?.prefersReducedMotion);
    const kind = classifyTierTransitionKind(fromMode, toMode, isDirectJump);
    const st = beginTierTransition(
      tierTransitionRef.current,
      fromMode,
      toMode,
      kind,
      performance.now(),
      reduced
    );
    let midpointDone = !onMidpoint;
    const useDomVeil = !handles?.composer;
    // Advance via clamped per-frame dt so lazy stage shader compilation stalls never expire
    // the entire dissolve envelope before the first frame of the incoming tier even paints.
    let elapsedMs = 0;
    let lastTickMs = performance.now();
    let isFirstSample = true;

    const tick = () => {
      const now = performance.now();
      if (isFirstSample) {
        isFirstSample = false;
      } else {
        const dt = Math.min(48, Math.max(0, now - lastTickMs));
        elapsedMs += dt;
      }
      lastTickMs = now;
      const s = sampleTierTransition(st, st.startedAtMs + elapsedMs);
      setSharedOpticalTransition(s);

      if (!midpointDone && (s.pastMidpoint || !s.active)) {
        midpointDone = true;
        onMidpoint?.();
      }

      const veil = transitionVeilRef.current;
      if (veil) {
        if (useDomVeil && s.active && s.veilAlpha > 0.004) {
          veil.style.display = 'block';
          veil.style.opacity = s.veilAlpha.toFixed(3);
        } else {
          veil.style.opacity = '0';
          veil.style.display = 'none';
        }
      }

      if (s.active) {
        tierTransitionRafRef.current = requestAnimationFrame(tick);
      } else {
        tierTransitionRafRef.current = null;
        resetSharedOpticalTransition();
      }
    };

    // Execute first sample immediately so frame 0 has the exact starting envelope
    tick();
  };

  useEffect(() => {
    return () => {
      stopTierTransitionLoop();
    };
  }, []);

  // Pre-warm lazy stage shaders during idle time on hardware GPUs so first tier jump never stalls
  useEffect(() => {
    if (!sceneReady) return;
    const handles = activeHandlesRef.current;
    if (!handles || handles.isSoftwareGl) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const warm = () => {
      try {
        if (!activeHandlesRef.current) return;
        handles.ensureNeighborhoodStage();
        handles.ensureMilkyWayStage();
        handles.ensureExtragalacticStage();
      } catch {
        // Ignore idle prewarm errors if context is busy or lost
      }
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(warm, { timeout: 2200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const tid = window.setTimeout(warm, 1400);
    return () => window.clearTimeout(tid);
  }, [sceneReady]);

  const prevViewModeRef = useRef<ViewMode>(viewMode);
  const warpInitiatedThisCommitRef = useRef(false);
  useEffect(() => {
    if (viewMode !== prevViewModeRef.current) {
      const prev = prevViewModeRef.current;
      prevViewModeRef.current = viewMode;
      // Clear stale hover state when switching view modes so tooltips never reference objects from another stage
      hoveredLabelRef.current = null;
      hoveredStellarLabelRef.current = null;
      hoveredBridgeLabelRef.current = null;
      hoveredCloudLabelRef.current = null;
      hoveredExtragalacticLabelRef.current = null;
      setHoveredBodyId(null);
      setHoveredStellarId(null);
      setHoveredBridgeId(null);
      setHoveredCloudId(null);
      setHoveredExtragalacticId(null);
      setHoveredLocalBody(null);

      const syncForCanvasTransition = (
        targetViewMode: ViewMode,
        opts: { isWarping?: boolean; cosmicScaleWarpFactor?: number }
      ) => {
        const handles = activeHandlesRef.current;
        if (!handles) return;
        syncCanvasCameraFrustum({
          camera: handles.camera,
          target: handles.controls.target,
          solarOrigin: handles.solarGroup?.position,
          viewMode: targetViewMode,
          isWarping: opts.isWarping,
          cosmicScaleWarpFactor: opts.cosmicScaleWarpFactor,
          hasCloseSelection:
            targetViewMode === 'solar' &&
            propsRef.current.selectedId !== null &&
            propsRef.current.selectedId !== 'sun',
          spaceshipActive:
            Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
          deadband: 0,
        });
      };

      const sh = seamlessHandoffRef.current;
      const handles = activeHandlesRef.current;
      if (sh.active && sh.toStage === viewMode) {
        // Let simulationTick.ts execute the exact coordinate conversion (SOLAR_TO_NB_SCALE
        // or Orion Spur anchor) atomically on the next frame instead of rendering a mismatched
        // synchronous frame inside React commit!
        if (handles) {
          const egStage = handles.getExtragalacticStage();
          if (egStage && isExtragalacticTierName(prev) && isExtragalacticTierName(viewMode) && prev !== viewMode) {
            egStage.triggerTransition?.(prev, viewMode, handles.prefersReducedMotion);
          } else {
            runVisualTierTransition(prev, viewMode, false);
          }
          syncForCanvasTransition(viewMode, { isWarping: false, cosmicScaleWarpFactor: 0.45 });
        }
        return;
      }
      if (
        sh.consumedStage === viewMode &&
        typeof sh.consumedAt === 'number' &&
        performance.now() - sh.consumedAt < 1500
      ) {
        sh.consumedStage = undefined;
        sh.consumedAt = undefined;
        return;
      }

      const isSolarNeighborPair =
        (prev === 'solar' && viewMode === 'neighborhood') ||
        (prev === 'neighborhood' && viewMode === 'solar');
      if (isSolarNeighborPair) {
        // Unified Solar <-> Neighborhood continuous space: never play warp-tunnel animations
        // and never render a mismatched unscaled synchronous frame before simulationTick runs!
        seamlessHandoffRef.current = {
          active: true,
          toStage: viewMode as 'solar' | 'neighborhood',
          dirVec: getSolarDirRef.current(),
          targetStellarId: viewMode === 'neighborhood' ? propsRef.current.selectedStellarId : null,
          preserveView: false,
        };
        transitionRef.current.active = false;
        runVisualTierTransition(prev, viewMode, false);
        syncForCanvasTransition(viewMode, { isWarping: false, cosmicScaleWarpFactor: 0.65 });
      } else if (isDeepSpaceView(viewMode) || isDeepSpaceView(prev)) {
        stopTierTransitionLoop();
        warpInitiatedThisCommitRef.current = true;
        warpRequestRef.current = {
          nonce: warpRequestRef.current.nonce + 1,
          fromStage: prev,
          toStage: viewMode,
        };
        transitionRef.current.active = false;
        syncForCanvasTransition(viewMode, { isWarping: true, cosmicScaleWarpFactor: 0.85 });
      } else if (handles) {
        const dualEg = canDualCrossfadeExtragalactic(prev, viewMode);
        const placeAndGlideIntoTarget = () => {
          const liveHandles = activeHandlesRef.current;
          if (!liveHandles || propsRef.current.viewMode !== viewMode) return;
          const placement = resolveStageOverviewPlacement(viewMode);
          if (viewMode === 'solar' && liveHandles.solarGroup?.position) {
            placement.target.add(liveHandles.solarGroup.position);
            placement.cam.add(liveHandles.solarGroup.position);
          }

          // Subtle damped radial arrival glide so camera settles organically into the new tier
          const glideDir = placement.cam.clone().sub(placement.target);
          const goalDist = Math.max(1, glideDir.length());
          if (glideDir.lengthSq() < 1e-6) glideDir.set(0.38, 0.36, 0.85);
          glideDir.normalize();
          const st = tierTransitionRef.current;
          const arrivalMult = liveHandles.prefersReducedMotion
            ? 1.0
            : st.direction === 'out'
              ? 1.24
              : st.direction === 'in'
                ? 0.78
                : 1.08;
          const startCam = placement.target
            .clone()
            .addScaledVector(
              glideDir,
              THREE.MathUtils.clamp(goalDist * arrivalMult, placement.minDistance, placement.maxDistance)
            );

          const prevDamp = liveHandles.controls.enableDamping;
          liveHandles.controls.enableDamping = false;
          liveHandles.controls.minDistance = placement.minDistance;
          liveHandles.controls.maxDistance = placement.maxDistance;
          liveHandles.controls.target.copy(placement.target);
          liveHandles.camera.position.copy(startCam);
          liveHandles.controls.update();
          liveHandles.controls.enableDamping = prevDamp;

          syncStageRootsForViewMode(liveHandles, viewMode);
          syncForCanvasTransition(viewMode, { isWarping: false, cosmicScaleWarpFactor: 0.45 });
          // Paint the masked incoming tier immediately so the old tier never lingers behind the new UI
          renderImmediateFrame(liveHandles);

          if (!liveHandles.prefersReducedMotion && Math.abs(arrivalMult - 1.0) > 0.01) {
            transitionRef.current = {
              active: true,
              targetId: null,
              stellarTargetId: null,
              localBodyTargetId: null,
              extragalacticTargetId: null,
              toOverview: false,
              customPos: placement.cam,
              customTarget: placement.target,
              protectUntil: performance.now() + 260,
            };
          } else {
            transitionRef.current = {
              active: false,
              targetId: null,
              stellarTargetId: null,
              localBodyTargetId: null,
              extragalacticTargetId: null,
              toOverview: false,
              customPos: null,
              customTarget: null,
            };
          }
        };

        if (cosmicGlideRafRef.current !== null) {
          // Active continuous log-U zoom glide: never snap camera away from the glide curve;
          // just blend the outgoing/incoming roots smoothly across the seam!
          if (dualEg && isExtragalacticTierName(prev) && isExtragalacticTierName(viewMode)) {
            const egStage = handles.ensureExtragalacticStage();
            egStage.triggerTransition?.(prev, viewMode, handles.prefersReducedMotion);
            runVisualTierTransition(prev, viewMode, false);
          } else {
            runVisualTierTransition(prev, viewMode, false);
          }
          syncStageRootsForViewMode(handles, viewMode);
          syncForCanvasTransition(viewMode, { isWarping: false, cosmicScaleWarpFactor: 0.72 });
        } else if (dualEg && isExtragalacticTierName(prev) && isExtragalacticTierName(viewMode)) {
          // Both extragalactic tiers live in egStage: swap immediately and let dual-tier GPU crossfade blend them!
          const egStage = handles.ensureExtragalacticStage();
          egStage.triggerTransition?.(prev, viewMode, handles.prefersReducedMotion);
          runVisualTierTransition(prev, viewMode, false);
          placeAndGlideIntoTarget();
        } else {
          // Non-overlapping direct jump: place incoming roots & camera immediately under the masked
          // arrival dissolve envelope (zero stale-camera frame!) and glide smoothly into focus.
          runVisualTierTransition(prev, viewMode, true);
          placeAndGlideIntoTarget();
        }
      } else {
        syncForCanvasTransition(viewMode, { isWarping: false, cosmicScaleWarpFactor: 0.4 });
      }
    }
  }, [viewMode]);

  useEffect(() => {
    if (
      extragalacticFocusNonce &&
      extragalacticFocusNonce > 0 &&
      isExtragalacticView(propsRef.current.viewMode) &&
      propsRef.current.selectedExtragalacticId
    ) {
      transitionRef.current = {
        active: true,
        targetId: null,
        extragalacticTargetId: propsRef.current.selectedExtragalacticId,
        toOverview: false,
        customPos: null,
        customTarget: null,
        protectUntil: performance.now() + 260,
      };
      const handles = activeHandlesRef.current;
      if (handles) {
        syncCanvasCameraFrustum({
          camera: handles.camera,
          target: handles.controls.target,
          solarOrigin: handles.solarGroup?.position,
          viewMode: propsRef.current.viewMode,
          cosmicScaleWarpFactor: 0.55,
          spaceshipActive:
            Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
          deadband: 0,
        });
      }
    }
  }, [extragalacticFocusNonce]);

  const cosmicScaleSeekRef = useRef<CosmicScaleSeekRequest | null>(null);
  const cosmicGlideRafRef = useRef<number | null>(null);
  const cosmicGlideNonceRef = useRef(1_000_000);
  const stopCosmicGlide = () => {
    if (cosmicGlideRafRef.current !== null) {
      cancelAnimationFrame(cosmicGlideRafRef.current);
      cosmicGlideRafRef.current = null;
    }
  };
  useEffect(() => {
    return () => {
      stopCosmicGlide();
    };
  }, []);

  useEffect(() => {
    if (!cosmicScaleSeekRequest) return;
    stopCosmicGlide();
    const handles = activeHandlesRef.current;
    if (!handles) {
      cosmicScaleSeekRef.current = cosmicScaleSeekRequest;
      return;
    }

    const mode = propsRef.current.viewMode;
    const isOnLadder =
      mode === 'solar' ||
      mode === 'neighborhood' ||
      mode === 'milkyway' ||
      mode === 'localgroup' ||
      mode === 'virgo' ||
      mode === 'supercluster' ||
      mode === 'cosmicweb' ||
      mode === 'universe';
    const curDist =
      mode === 'solar'
        ? Math.max(0.05, handles.camera.position.distanceTo(handles.solarGroup.position))
        : Math.max(0.05, handles.camera.position.length());
    const startU = isOnLadder ? cameraToCosmicLogU(mode, curDist) : 0.5;
    const targetU = Math.max(0, Math.min(1, cosmicScaleSeekRequest.u));
    const deltaU = Math.abs(targetU - startU);

    // Direct pass-through for live slider scrubbing (small incremental steps) or non-ladder stages
    if (!isOnLadder || deltaU <= 0.045) {
      cosmicScaleSeekRef.current = cosmicScaleSeekRequest;
      syncCanvasCameraFrustum({
        camera: handles.camera,
        target: handles.controls.target,
        solarOrigin: handles.solarGroup?.position,
        viewMode: mode,
        cosmicScaleWarpFactor: 0.72,
        hasCloseSelection:
          mode === 'solar' &&
          propsRef.current.selectedId !== null &&
          propsRef.current.selectedId !== 'sun',
        spaceshipActive:
          Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
        deadband: 0,
      });
      return;
    }

    // Fluid C2-continuous logarithmic zoom glide across intermediate tiers instead of teleporting
    const reduced = Boolean(handles.prefersReducedMotion);
    const durMs = reduced
      ? 220
      : Math.min(1750, Math.max(640, Math.round(deltaU * 1900)));
    let elapsedMs = 0;
    let lastMs = performance.now();
    const wantFocusEarth = Boolean(cosmicScaleSeekRequest.focusEarth);

    const onUserInterrupt = () => {
      stopCosmicGlide();
      handles.controls.removeEventListener('start', onUserInterrupt);
    };
    handles.controls.addEventListener('start', onUserInterrupt);

    const stepGlide = () => {
      const liveHandles = activeHandlesRef.current;
      if (!liveHandles) {
        cosmicGlideRafRef.current = null;
        return;
      }
      const now = performance.now();
      const dt = Math.min(40, Math.max(0, now - lastMs));
      lastMs = now;
      elapsedMs += dt;
      const p = Math.min(1, elapsedMs / durMs);
      const eased = quinticSmooth(0, 1, p);
      const u = startU + (targetU - startU) * eased;
      const nonce = ++cosmicGlideNonceRef.current;

      cosmicScaleSeekRef.current = {
        u,
        nonce,
        focusEarth: p >= 1 && wantFocusEarth,
      };
      syncCanvasCameraFrustum({
        camera: liveHandles.camera,
        target: liveHandles.controls.target,
        solarOrigin: liveHandles.solarGroup?.position,
        viewMode: propsRef.current.viewMode,
        cosmicScaleWarpFactor: p < 1 ? 0.78 : 0.35,
        hasCloseSelection:
          propsRef.current.viewMode === 'solar' &&
          propsRef.current.selectedId !== null &&
          propsRef.current.selectedId !== 'sun',
        spaceshipActive:
          Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
        deadband: 0.01,
      });

      if (p < 1) {
        cosmicGlideRafRef.current = requestAnimationFrame(stepGlide);
      } else {
        cosmicGlideRafRef.current = null;
        liveHandles.controls.removeEventListener('start', onUserInterrupt);
      }
    };

    cosmicGlideRafRef.current = requestAnimationFrame(stepGlide);
    return () => {
      stopCosmicGlide();
      handles.controls.removeEventListener('start', onUserInterrupt);
    };
  }, [cosmicScaleSeekRequest]);

  useEffect(() => {
    if (!cosmicTour?.playing) return;
    const handles = activeHandlesRef.current;
    if (!handles) return;
    const tourWarpFactor = cosmicTour.speed >= 2 ? 0.9 : cosmicTour.speed >= 1 ? 0.72 : 0.55;
    syncCanvasCameraFrustum({
      camera: handles.camera,
      target: handles.controls.target,
      solarOrigin: handles.solarGroup?.position,
      viewMode: propsRef.current.viewMode,
      cosmicScaleWarpFactor: tourWarpFactor,
      hasCloseSelection:
        propsRef.current.viewMode === 'solar' &&
        propsRef.current.selectedId !== null &&
        propsRef.current.selectedId !== 'sun',
      spaceshipActive:
        Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
      deadband: 0,
    });
  }, [cosmicTour?.playing, cosmicTour?.speed]);

  useEffect(() => {
    if (destinationWarpNonce > 0 && isDeepSpaceView(propsRef.current.viewMode)) {
      warpRequestRef.current = {
        nonce: warpRequestRef.current.nonce + 1,
        fromStage: propsRef.current.viewMode,
        toStage: propsRef.current.viewMode,
      };
      transitionRef.current.active = false;
      const handles = activeHandlesRef.current;
      if (handles) {
        syncCanvasCameraFrustum({
          camera: handles.camera,
          target: handles.controls.target,
          solarOrigin: handles.solarGroup?.position,
          viewMode: propsRef.current.viewMode,
          isWarping: true,
          cosmicScaleWarpFactor: 0.85,
          spaceshipActive:
            Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
          deadband: 0,
        });
      }
    }
  }, [destinationWarpNonce]);

  const prevLocalBodyRef = useRef<string | null>(selectedLocalBodyId);
  useEffect(() => {
    if (selectedLocalBodyId !== prevLocalBodyRef.current) {
      prevLocalBodyRef.current = selectedLocalBodyId;
      if (propsRef.current.viewMode === 'neighborhood' && selectedLocalBodyId && propsRef.current.selectedStellarId) {
        transitionRef.current = {
          active: true,
          targetId: null,
          stellarTargetId: propsRef.current.selectedStellarId,
          localBodyTargetId: selectedLocalBodyId,
          toOverview: false,
          customPos: null,
          customTarget: null,
          protectUntil: transitionRef.current.protectUntil,
        };
      }
    }
  }, [selectedLocalBodyId]);

  useEffect(() => {
    if (neighborhoodFlyNonce > 0 && propsRef.current.viewMode === 'neighborhood') {
      transitionRef.current = {
        active: true,
        targetId: null,
        stellarTargetId: propsRef.current.selectedStellarId,
        localBodyTargetId: propsRef.current.selectedLocalBodyId,
        toOverview: !propsRef.current.selectedStellarId,
        customPos: null,
        customTarget: null,
        protectUntil: performance.now() + 260,
      };
    }
  }, [neighborhoodFlyNonce]);

  const waypointRequestRef = useRef<NeighborhoodWaypointRequest | null>(null);
  useEffect(() => {
    if (neighborhoodWaypoint) {
      waypointRequestRef.current = neighborhoodWaypoint;
    }
  }, [neighborhoodWaypoint]);

  const exportPngNonceRef = useRef(0);
  useEffect(() => {
    if (exportPngNonce > 0) {
      exportPngNonceRef.current = exportPngNonce;
    }
  }, [exportPngNonce]);

  const prevSelectedRef = useRef<CelestialBodyId | null>(selectedId);
  useEffect(() => {
    const justStartedWarp = warpInitiatedThisCommitRef.current;
    warpInitiatedThisCommitRef.current = false;
    if (selectedId !== prevSelectedRef.current) {
      prevSelectedRef.current = selectedId;
      if (justStartedWarp) return;
      if (selectedId) {
        if (propsRef.current.cameraMode === 'orbit') {
          transitionRef.current = {
            active: true,
            targetId: selectedId,
            toOverview: false,
            customPos: null,
            customTarget: null,
          };
        }
      } else if (
        !seamlessHandoffRef.current.active &&
        (propsRef.current.viewMode === 'solar' || propsRef.current.viewMode === 'milkyway') &&
        getSolarDistRef.current() <= 235
      ) {
        transitionRef.current = {
          active: true,
          targetId: null,
          toOverview: true,
          customPos: null,
          customTarget: null,
        };
      }
    }
  }, [selectedId]);

  useEffect(() => {
    if (flyToNonce > 0 && propsRef.current.selectedId) {
      transitionRef.current = {
        active: true,
        targetId: propsRef.current.selectedId,
        toOverview: false,
        customPos: null,
        customTarget: null,
      };
    }
  }, [flyToNonce]);

  useEffect(() => {
    if (overviewNonce > 0) {
      const mode = propsRef.current.viewMode;
      if (isExtragalacticView(mode)) {
        transitionRef.current = {
          active: true,
          targetId: null,
          extragalacticTargetId: null,
          toOverview: true,
          customPos: null,
          customTarget: null,
        };
      } else if (mode === 'neighborhood') {
        const placement = resolveStageOverviewPlacement(mode);
        transitionRef.current = {
          active: true,
          targetId: null,
          extragalacticTargetId: null,
          toOverview: false,
          customPos: placement.cam,
          customTarget: placement.target,
        };
      } else {
        transitionRef.current = {
          active: true,
          targetId: null,
          toOverview: true,
          customPos: null,
          customTarget: null,
        };
      }
    }
  }, [overviewNonce]);

  const presetHandledRef = useRef(0);
  useEffect(() => {
    if (cameraPresetRequest && cameraPresetRequest.nonce > presetHandledRef.current) {
      presetHandledRef.current = cameraPresetRequest.nonce;
      const mode = propsRef.current.viewMode;
      const preset = cameraPresetRequest.preset;
      const pos = new THREE.Vector3();
      if (preset === 'ton618-core') {
        pos.copy(TON618_HERO_OFFSET);
      } else if (preset === 'ton618-disk') {
        pos.set(14, 3.2, 32);
      } else if (preset === 'ton618-jet') {
        pos.set(34, 58, 38);
      } else if (
        isExoticView(mode) &&
        (preset === 'hero-core' || preset === 'hero-disk' || preset === 'hero-companion')
      ) {
        const spec = getExoticHeroStageSpec(mode);
        if (spec) {
          if (preset === 'hero-core') pos.copy(spec.presetCoreOffset);
          else if (preset === 'hero-disk') pos.copy(spec.presetDiskOffset);
          else pos.copy(spec.presetCompanionOffset);
        } else {
          pos.set(28, 16, 28);
        }
      } else {
        const dist = mode === 'milkyway' ? 145 : mode === 'ton618' ? 84 : isExoticView(mode) ? 48 : 185;
        if (preset === 'ecliptic-top') {
          pos.set(0, dist * 1.15, 18);
        } else if (preset === 'ecliptic-edge') {
          pos.set(dist * 0.95, 14, dist * 0.65);
        } else if (preset === 'north-pole') {
          pos.set(16, dist * 0.85, -dist * 0.55);
        } else {
          pos.set(dist * 0.7, dist * 0.52, dist * 0.72);
        }
      }
      transitionRef.current = {
        active: true,
        targetId: null,
        toOverview: false,
        customPos: pos,
        customTarget: new THREE.Vector3(0, 0, 0),
      };
      const handles = activeHandlesRef.current;
      if (handles) {
        syncCanvasCameraFrustum({
          camera: handles.camera,
          target: handles.controls.target,
          solarOrigin: handles.solarGroup?.position,
          viewMode: mode,
          cosmicScaleWarpFactor: 0.5,
          spaceshipActive:
            Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
          deadband: 0,
        });
      }
    }
  }, [cameraPresetRequest]);

  const zoomRequestRef = useRef<{ factor: number; nonce: number } | null>(null);
  useEffect(() => {
    if (zoomRequest) {
      zoomRequestRef.current = zoomRequest;
    }
  }, [zoomRequest]);

  const mwZoomRequestRef = useRef<{ kind: MilkyWayZoomKind; nonce: number } | null>(null);
  useEffect(() => {
    if (milkyWayZoomRequest) {
      mwZoomRequestRef.current = milkyWayZoomRequest;
    }
  }, [milkyWayZoomRequest]);

  const epochJumpRef = useRef<{ jd: number; nonce: number } | null>(null);
  useEffect(() => {
    if (epochJumpRequest) {
      epochJumpRef.current = epochJumpRequest;
    }
  }, [epochJumpRequest]);

  const syncLiveRequestedRef = useRef(0);
  useEffect(() => {
    if (syncLiveNonce > 0) {
      syncLiveRequestedRef.current = syncLiveNonce;
    }
  }, [syncLiveNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let stopLoop: (() => void) | null = null;
    let disposeComposerPipeline: (() => void) | null = null;
    let inputController: ReturnType<typeof createInputController> | null = null;
    let labelProjector: ReturnType<typeof createLabelProjector> | null = null;
    let sceneHandles: ReturnType<typeof createSolarScene> | null = null;
    let auditApi: HeliosAuditApi | null = null;
    let auditTimerId: number | null = null;

    try {
      setInitError(null);
      const scratch = createSharedScratch();
      const viewportEl: HTMLElement = viewportRef.current ?? container;

      sceneHandles = createSolarScene({
        container,
        viewportEl,
        propsRef,
        transitionRef,
        onContextLostChange: setContextLost,
      });

      const activeHandles = sceneHandles;
      disposeComposerPipeline = installAdaptiveComposerPipeline(activeHandles);
      activeHandlesRef.current = activeHandles;

      const initViewMode = propsRef.current.viewMode;
      if (initViewMode !== 'solar') {
        const placement = resolveStageOverviewPlacement(initViewMode);
        activeHandles.solarGroup.visible = false;
        activeHandles.helicalGroup.visible = false;
        activeHandles.starfield.points.visible = !isExtragalacticView(initViewMode);
        activeHandles.nebulaDome.mesh.visible = initViewMode !== 'universe';
        if (initViewMode === 'neighborhood') {
          const nb = activeHandles.ensureNeighborhoodStage();
          nb.setLightsEnabled(true);
          nb.root.visible = true;
        } else if (isExtragalacticView(initViewMode)) {
          const eg = activeHandles.ensureExtragalacticStage();
          eg.update(
            0.016,
            0,
            initViewMode,
            propsRef.current.selectedExtragalacticId ?? null,
            null,
            propsRef.current.showOrbits,
            activeHandles.renderer.getPixelRatio(),
            propsRef.current.cosmicWebSettings,
            true
          );
        } else if (initViewMode === 'milkyway' || isDeepSpaceView(initViewMode)) {
          const mw = activeHandles.ensureMilkyWayStage();
          mw.milkyWay.root.visible = initViewMode === 'milkyway';
          if (initViewMode === 'ton618') {
            const t6 = activeHandles.ensureTon618Stage();
            t6.ton618.root.visible = true;
          } else if (isExoticView(initViewMode)) {
            const ex = mw.exoticAssemblies[initViewMode];
            if (ex) ex.heroRoot.visible = true;
          }
        }
        activeHandles.camera.position.copy(placement.cam);
        activeHandles.controls.target.copy(placement.target);
        activeHandles.controls.minDistance = placement.minDistance;
        activeHandles.controls.maxDistance = placement.maxDistance;
        activeHandles.controls.update();
      }

      syncCanvasCameraFrustum({
        camera: activeHandles.camera,
        target: activeHandles.controls.target,
        solarOrigin: activeHandles.solarGroup?.position,
        viewMode: propsRef.current.viewMode,
        cosmicScaleWarpFactor: propsRef.current.cosmicTour?.playing ? 0.72 : 0,
        hasCloseSelection:
          propsRef.current.viewMode === 'solar' &&
          propsRef.current.selectedId !== null &&
          propsRef.current.selectedId !== 'sun',
        spaceshipActive:
          Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
        deadband: 0,
      });
      onResolutionMeta?.(activeHandles.fourKSupport);
      if (onResolutionStatus) {
        const initBuf = new THREE.Vector2();
        activeHandles.renderer.getDrawingBufferSize(initBuf);
        onResolutionStatus({
          width: initBuf.x,
          height: initBuf.y,
          pixelRatio: activeHandles.renderer.getPixelRatio(),
          preset: propsRef.current.resolutionPreset ?? 'auto',
        });
      }
      getSolarDirRef.current = () => {
        if (!activeHandles.camera || !activeHandles.solarGroup) {
          return { x: 0.38, y: 0.34, z: 0.86 };
        }
        const dx = activeHandles.camera.position.x - activeHandles.solarGroup.position.x;
        const dy = activeHandles.camera.position.y - activeHandles.solarGroup.position.y;
        const dz = activeHandles.camera.position.z - activeHandles.solarGroup.position.z;
        const len = Math.hypot(dx, dy, dz);
        if (!Number.isFinite(len) || len < 1e-4) return { x: 0.38, y: 0.34, z: 0.86 };
        return { x: dx / len, y: dy / len, z: dz / len };
      };
      getSolarDistRef.current = () => {
        if (!activeHandles.camera || !activeHandles.solarGroup) return 228;
        const d = activeHandles.camera.position.distanceTo(activeHandles.solarGroup.position);
        return Number.isFinite(d) ? d : 228;
      };

      inputController = createInputController({
        sceneHandles: activeHandles,
        propsRef,
        transitionRef,
        seamlessHandoffRef,
        hoveredLabelRef,
        hoveredStellarLabelRef,
        hoveredBridgeLabelRef,
        hoveredCloudLabelRef,
        hoveredExtragalacticLabelRef,
        suppressLabelClickRef,
        onHoveredBodyChange: setHoveredBodyId,
        onHoveredStellarChange: setHoveredStellarId,
        onHoveredBridgeChange: setHoveredBridgeId,
        onHoveredGasCloudChange: setHoveredCloudId,
        onHoveredExtragalacticChange: setHoveredExtragalacticId,
        onHoveredLocalBodyChange: setHoveredLocalBody,
        scratch,
      });

      labelProjector = createLabelProjector({
        sceneHandles: activeHandles,
        propsRef,
        labelRefs,
        stellarLabelRefs,
        stellarBridgeLabelRefs,
        gasCloudLabelRefs,
        extragalacticLabelRefs,
        waypointLabelRef,
        constellationLabelRefs,
        scratch,
      });

      stopLoop = startSimulationLoop({
        sceneHandles: activeHandles,
        inputController,
        labelProjector,
        propsRef,
        transitionRef,
        seamlessHandoffRef,
        warpRequestRef,
        zoomRequestRef,
        mwZoomRequestRef,
        cosmicScaleSeekRef,
        epochJumpRef,
        syncLiveRequestedRef,
        exportPngNonceRef,
        waypointRequestRef,
        scratch,
      });
      auditApi = installHeliosAudit({
        sceneHandles: activeHandles,
        propsRef,
        transitionRef,
        overlayContainerRef: debugOverlayRef,
      });
      (window as unknown as { __HELIOS_AUDIT__?: HeliosAuditApi }).__HELIOS_AUDIT__ = auditApi;

      const scheduleAuditSync = () => {
        if (!auditApi) return;
        if (auditApi.isHighlightEnabled()) {
          auditApi.syncDebugOverlay();
          auditTimerId = window.setTimeout(scheduleAuditSync, 140);
        } else {
          auditTimerId = window.setTimeout(scheduleAuditSync, 450);
        }
      };
      auditTimerId = window.setTimeout(scheduleAuditSync, 450);

      requestAnimationFrame(() => {
        setSceneReady(true);
      });
    } catch (err) {
      setSceneReady(true);
      console.error('[SolarSystemCanvas] Failed to initialize 3D scene:', err);
      setInitError(err instanceof Error ? err.message : 'Unable to initialize WebGL viewport.');
      try {
        auditApi?.dispose();
        stopLoop?.();
        inputController?.dispose();
        labelProjector?.dispose();
        sceneHandles?.disposeScene();
      } catch {
        // Ignore secondary cleanup errors during failed initialization
      }
      auditApi = null;
      stopLoop = null;
      inputController = null;
      labelProjector = null;
      sceneHandles = null;
    }

    return () => {
      getSolarDirRef.current = () => ({ x: 0.38, y: 0.34, z: 0.86 });
      getSolarDistRef.current = () => 228;
      if (auditTimerId !== null) {
        window.clearTimeout(auditTimerId);
        auditTimerId = null;
      }
      try {
        auditApi?.dispose();
        const win = window as unknown as { __HELIOS_AUDIT__?: HeliosAuditApi };
        if (win.__HELIOS_AUDIT__ === auditApi) {
          delete win.__HELIOS_AUDIT__;
        }
      } catch {
        // Ignore audit cleanup errors
      }
      try {
        stopLoop?.();
      } catch {
        // Ignore loop shutdown errors
      }
      try {
        inputController?.dispose();
      } catch {
        // Ignore input cleanup errors
      }
      try {
        labelProjector?.dispose();
      } catch {
        // Ignore label cleanup errors
      }
      try {
        disposeComposerPipeline?.();
      } catch {
        // Ignore composer pipeline cleanup errors
      }
      try {
        sceneHandles?.disposeScene();
      } catch {
        // Ignore WebGL scene disposal errors
      }
      activeHandlesRef.current = null;
    };
  }, []);

  // Immediately sync resolution preset & quality override (covers both hardware WebGL and software WebGL)
  useEffect(() => {
    if (!sceneReady) return;
    const handles = activeHandlesRef.current;
    if (!handles) return;

    const container = mountRef.current;
    const w = container?.clientWidth || handles.renderer.domElement.clientWidth || window.innerWidth;
    const h = Math.max(
      1,
      container?.clientHeight || handles.renderer.domElement.clientHeight || window.innerHeight
    );
    const curOverride = qualityOverride ?? 'auto';
    const curResPreset = resolutionPreset ?? 'auto';
    const explicitFourK = curResPreset === '4k' && handles.fourKSupport.supported;
    const appliedTier =
      curOverride !== 'auto'
        ? curOverride
        : explicitFourK
          ? 'high'
          : frameBudget.qualityTier;
    const appliedScale =
      curOverride !== 'auto' || curResPreset !== 'auto' ? undefined : frameBudget.renderScale;

    const targetPr = computeTargetPixelRatio({
      cssWidth: w,
      cssHeight: h,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl: handles.isSoftwareGl,
      gpuTier: appliedTier,
      renderScale: appliedScale,
      maxRenderDim: handles.maxRenderDim,
      resolutionPreset: curResPreset,
      systemSpecs: handles.systemSpecs,
    });

    handles.renderer.setPixelRatio(targetPr);
    handles.renderer.setSize(w, h, false);
    if (handles.composer) {
      handles.composer.setPixelRatio(targetPr);
      handles.composer.setSize(w, h);
    }
    if (handles.bloomPass) {
      const bloomSize = computeBloomBufferSize(w, h, targetPr, appliedTier);
      handles.bloomPass.setSize(bloomSize.width, bloomSize.height);
    }

    const drawBuf = new THREE.Vector2();
    handles.renderer.getDrawingBufferSize(drawBuf);
    renderImmediateFrame(handles);
    onResolutionStatus?.({
      width: drawBuf.x,
      height: drawBuf.y,
      pixelRatio: handles.renderer.getPixelRatio(),
      preset: curResPreset,
    });
  }, [resolutionPreset, qualityOverride, sceneReady, onResolutionStatus]);

  // One-shot smooth warp beside a multiplayer teammate's spacecraft
  useEffect(() => {
    if (!peerWarpRequest) return;
    const handles = activeHandlesRef.current;
    if (!handles) return;
    const [px, py, pz] = peerWarpRequest.pos;
    const [tx, ty, tz] = peerWarpRequest.target;
    const dir = new THREE.Vector3(tx - px, ty - py, tz - pz);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    else side.normalize();
    // Place camera/ship comfortably in formation behind and slightly beside teammate
    const formationPos = new THREE.Vector3(px, py, pz)
      .addScaledVector(dir, -7.5)
      .addScaledVector(side, 4.5)
      .add(new THREE.Vector3(0, 2.2, 0));
    const lookTarget = new THREE.Vector3(px, py, pz);
    transitionRef.current = {
      active: true,
      targetId: null,
      stellarTargetId: null,
      localBodyTargetId: null,
      extragalacticTargetId: null,
      toOverview: false,
      customPos: formationPos,
      customTarget: lookTarget,
      protectUntil: performance.now() + 450,
    };
    syncCanvasCameraFrustum({
      camera: handles.camera,
      target: handles.controls.target,
      solarOrigin: handles.solarGroup?.position,
      viewMode: propsRef.current.viewMode,
      cosmicScaleWarpFactor: 0.65,
      spaceshipActive:
        Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
      deadband: 0,
    });
  }, [peerWarpRequest]);

  // Pre-allocated 3D Mission Transfer Arc overlay (created once per scene, updated in place)
  useEffect(() => {
    if (!sceneReady) return;
    const handles = activeHandlesRef.current;
    if (!handles) return;
    const overlay = createMissionArcOverlay();
    handles.solarGroup.add(overlay.group);
    missionOverlayRef.current = overlay;
    return () => {
      handles.solarGroup.remove(overlay.group);
      overlay.dispose();
      missionOverlayRef.current = null;
    };
  }, [sceneReady]);

  useEffect(() => {
    missionOverlayRef.current?.update(
      missionPlan ?? null,
      missionProgress ?? 0,
      Boolean(missionArcVisible) && viewMode === 'solar'
    );
  }, [missionPlan, missionProgress, missionArcVisible, viewMode, sceneReady]);

  // Real-time multiplayer beacon projection, pose telemetry, & damped leader follow
  const isInMultiplayerRoom = Boolean(selfPeerId);
  useEffect(() => {
    if (!isInMultiplayerRoom) return;
    const handles = activeHandlesRef.current;
    if (!handles) return;

    const projVec = new THREE.Vector3();
    let rafId = 0;
    let lastEmit = 0;
    let lastTick = performance.now();

    const onStart = () => {
      if (followLeaderRef.current) {
        onBreakFollowRef.current?.();
      }
    };
    handles.controls.addEventListener('start', onStart);

    // Independent 3D spacecraft meshes for each remote peer in the multiplayer room
    const peerShipGroup = new THREE.Group();
    peerShipGroup.name = 'multiplayer-peer-ships';
    handles.scene.add(peerShipGroup);
    const peerShipMap = new Map<
      string,
      {
        mesh: THREE.Group;
        hull: string;
        color: string;
        poseBuffer: PeerPoseBuffer;
        lastSignature: string;
      }
    >();
    const fwdBroadcast = new THREE.Vector3();

    const disposePeerMesh = (group: THREE.Group) => {
      peerShipGroup.remove(group);
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    };

    const step = () => {
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTick) / 1000);
      lastTick = now;

      // Damped follow-leader camera sync (optional — by default every player flies independently)
      if (followLeaderRef.current && remotePoseRef.current) {
        const rp = remotePoseRef.current;
        const lambda = 6.2;
        const prevCamX = handles.camera.position.x;
        const prevCamY = handles.camera.position.y;
        const prevCamZ = handles.camera.position.z;
        handles.camera.position.x = THREE.MathUtils.damp(prevCamX, rp.pos[0], lambda, dt);
        handles.camera.position.y = THREE.MathUtils.damp(prevCamY, rp.pos[1], lambda, dt);
        handles.camera.position.z = THREE.MathUtils.damp(prevCamZ, rp.pos[2], lambda, dt);
        handles.controls.target.x = THREE.MathUtils.damp(handles.controls.target.x, rp.target[0], lambda, dt);
        handles.controls.target.y = THREE.MathUtils.damp(handles.controls.target.y, rp.target[1], lambda, dt);
        handles.controls.target.z = THREE.MathUtils.damp(handles.controls.target.z, rp.target[2], lambda, dt);
        const stepMove = Math.hypot(
          handles.camera.position.x - prevCamX,
          handles.camera.position.y - prevCamY,
          handles.camera.position.z - prevCamZ
        );
        const leaderDist = Math.max(1, handles.camera.position.distanceTo(handles.controls.target));
        const leaderScaleWarp = THREE.MathUtils.clamp(
          ((stepMove / Math.max(0.016, dt)) / Math.max(4, leaderDist)) * 0.45,
          0,
          0.9
        );
        syncCanvasCameraFrustum({
          camera: handles.camera,
          target: handles.controls.target,
          solarOrigin: handles.solarGroup?.position,
          viewMode: propsRef.current.viewMode,
          cosmicScaleWarpFactor: leaderScaleWarp,
          hasCloseSelection:
            propsRef.current.viewMode === 'solar' &&
            propsRef.current.selectedId !== null &&
            propsRef.current.selectedId !== 'sun',
          spaceshipActive:
            Boolean(propsRef.current.spaceship?.active) && propsRef.current.cameraMode === 'free',
          deadband: leaderScaleWarp > 0.25 ? 0.005 : 0.03,
        });
      } else if (onCameraPoseRef.current && now - lastEmit > 100) {
        lastEmit = now;
        const isFreeOrShip =
          propsRef.current.cameraMode === 'free' || Boolean(propsRef.current.spaceship?.active);
        if (isFreeOrShip) {
          handles.camera.getWorldDirection(fwdBroadcast);
          const lookDist = Math.max(8, handles.camera.near * 60);
          onCameraPoseRef.current(
            [handles.camera.position.x, handles.camera.position.y, handles.camera.position.z],
            [
              handles.camera.position.x + fwdBroadcast.x * lookDist,
              handles.camera.position.y + fwdBroadcast.y * lookDist,
              handles.camera.position.z + fwdBroadcast.z * lookDist,
            ]
          );
        } else {
          onCameraPoseRef.current(
            [handles.camera.position.x, handles.camera.position.y, handles.camera.position.z],
            [handles.controls.target.x, handles.controls.target.y, handles.controls.target.z]
          );
        }
      }

      // Render independent 3D spacecraft + projected callsign beacons for same-tier remote peers
      const peers = roomPeersRef.current ?? [];
      const seenPeerIds = new Set<string>();
      const vw = handles.viewportEl.clientWidth || window.innerWidth;
      const vh = handles.viewportEl.clientHeight || window.innerHeight;
      const activeTier = propsRef.current.viewMode;
      for (const peer of peers) {
        if (peer.id === selfPeerIdRef.current) continue;
        seenPeerIds.add(peer.id);

        const hullKey = peer.shipHull || 'interceptor';
        let shipEntry = peerShipMap.get(peer.id);
        if (!shipEntry || shipEntry.hull !== hullKey || shipEntry.color !== peer.color) {
          if (shipEntry) disposePeerMesh(shipEntry.mesh);
          const mesh = createRemotePeerShipMesh(peer.color, hullKey);
          peerShipGroup.add(mesh);
          shipEntry = {
            mesh,
            hull: hullKey,
            color: peer.color,
            poseBuffer: shipEntry?.poseBuffer ?? createPeerPoseBuffer(),
            lastSignature: shipEntry?.lastSignature ?? '',
          };
          peerShipMap.set(peer.id, shipEntry);
        }

        if (peer.cameraPos) {
          const sig = `${peer.tier}|${peer.exoplanetName ?? ''}|${peer.exoplanetMode ?? ''}|${peer.cameraPos[0]},${peer.cameraPos[1]},${peer.cameraPos[2]}|${peer.cameraTarget ? `${peer.cameraTarget[0]},${peer.cameraTarget[1]},${peer.cameraTarget[2]}` : ''}`;
          if (sig !== shipEntry.lastSignature) {
            shipEntry.lastSignature = sig;
            pushPoseSnapshot(shipEntry.poseBuffer, {
              timestampMs: now,
              tier: peer.tier,
              exoplanetName: peer.exoplanetName,
              exoplanetMode: peer.exoplanetMode ?? null,
              position: peer.cameraPos,
              quaternion: computeForwardQuaternion(peer.cameraPos, peer.cameraTarget),
            });
          }
        }

        const inSameTier = !peer.exoplanetName && peer.tier === activeTier && Boolean(peer.cameraPos);
        if (inSameTier && peer.cameraPos) {
          const sampled = sampleInterpolatedPose(shipEntry.poseBuffer, now);
          shipEntry.mesh.visible = true;
          if (sampled) {
            shipEntry.mesh.position.set(sampled.position[0], sampled.position[1], sampled.position[2]);
            shipEntry.mesh.quaternion.set(
              sampled.quaternion[0],
              sampled.quaternion[1],
              sampled.quaternion[2],
              sampled.quaternion[3]
            );
          } else {
            shipEntry.mesh.position.set(peer.cameraPos[0], peer.cameraPos[1], peer.cameraPos[2]);
          }
          const camDist = Math.max(1.5, handles.camera.position.distanceTo(shipEntry.mesh.position));
          const dynamicScale = THREE.MathUtils.clamp(camDist * 0.042, 0.35, 18.0);
          shipEntry.mesh.scale.setScalar(dynamicScale);
          const plume = shipEntry.mesh.userData.boostPlume as THREE.Mesh | undefined;
          const engineOrb = shipEntry.mesh.userData.engineOrb as THREE.Mesh | undefined;
          if (plume) {
            const boosting = Boolean(peer.shipBoosting);
            plume.visible = boosting;
            if (boosting) {
              const flicker = 0.88 + 0.24 * Math.sin(now * 0.028);
              plume.scale.set(1, flicker * 1.15, 1);
            }
          }
          if (engineOrb) {
            engineOrb.scale.setScalar(peer.shipBoosting ? 1.45 : 1.0);
          }
        } else {
          shipEntry.mesh.visible = false;
        }

        const el = peerMarkerRefs.current[peer.id];
        if (!el) continue;
        const anchor = shipEntry.mesh.visible
          ? ([shipEntry.mesh.position.x, shipEntry.mesh.position.y, shipEntry.mesh.position.z] as [
              number,
              number,
              number,
            ])
          : (peer.cameraPos ?? peer.cameraTarget);
        if (!anchor || peer.exoplanetName || peer.tier !== activeTier) {
          el.style.opacity = '0';
          continue;
        }
        projVec.set(anchor[0], anchor[1], anchor[2]).project(handles.camera);
        if (projVec.z < -1 || projVec.z > 1) {
          el.style.opacity = '0';
          continue;
        }
        const sx = (projVec.x * 0.5 + 0.5) * vw;
        const sy = (-projVec.y * 0.5 + 0.5) * vh;
        if (sx < -40 || sx > vw + 40 || sy < -40 || sy > vh + 40) {
          el.style.opacity = '0';
          continue;
        }
        el.style.opacity = '0.92';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 14).toFixed(1)}px, 0) translate(-50%, -100%)`;
      }

      // Clean up 3D ships for disconnected peers
      for (const [id, entry] of peerShipMap.entries()) {
        if (!seenPeerIds.has(id)) {
          disposePeerMesh(entry.mesh);
          peerShipMap.delete(id);
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      handles.controls.removeEventListener('start', onStart);
      for (const entry of peerShipMap.values()) {
        disposePeerMesh(entry.mesh);
      }
      peerShipMap.clear();
      handles.scene.remove(peerShipGroup);
    };
  }, [isInMultiplayerRoom]);

  const allLabelItems = ALL_LABEL_ITEMS;

  const hoverInfo = (() => {
    if (isExtragalacticView(viewMode)) {
      if (hoveredExtragalacticId && hoveredExtragalacticId !== selectedExtragalacticId) {
        const eg = EXTRAGALACTIC_BY_ID[hoveredExtragalacticId];
        if (eg) {
          return {
            name: eg.name,
            sub: `${eg.classification} · ${eg.distanceLabel}`,
            accent: eg.accentHex,
          };
        }
      }
      return null;
    }
    if (viewMode === 'neighborhood') {
      if (hoveredLocalBody && hoveredLocalBody.id !== selectedLocalBodyId) {
        return {
          name: hoveredLocalBody.name,
          sub: hoveredLocalBody.sub,
          accent: hoveredLocalBody.accent,
        };
      }
      if (hoveredStellarId && hoveredStellarId !== selectedStellarId) {
        const st = STELLAR_CATALOG_BY_ID[hoveredStellarId];
        if (st) {
          const distStr =
            neighborhoodControls.unitMode === 'pc'
              ? `${st.distancePc.toFixed(2)} pc`
              : `${st.distanceLy < 100 ? st.distanceLy.toFixed(2) : Math.round(st.distanceLy)} ly`;
          return {
            name: st.name,
            sub: `${st.spectralClass} · ${distStr}`,
            accent: st.accentColor,
          };
        }
      }
      if (hoveredCloudId) {
        const cloud = GAS_CLOUDS_BY_ID[hoveredCloudId];
        if (cloud) {
          const distStr =
            neighborhoodControls.unitMode === 'pc'
              ? `${cloud.distancePc.toFixed(1)} pc`
              : `${Math.round(cloud.distanceLy)} ly`;
          return {
            name: cloud.name,
            sub: `${cloud.designation} · ${distStr} · ${cloud.temperatureK.toLocaleString('en-US')} K`,
            accent: cloud.primaryColorHex,
          };
        }
      }
      return null;
    }
    if (viewMode === 'solar' && hoveredBridgeId) {
      const st = STELLAR_CATALOG_BY_ID[hoveredBridgeId];
      if (st) {
        const distStr =
          st.distanceLy < 100
            ? `${st.distanceLy.toFixed(2)} ly`
            : `${Math.round(st.distanceLy)} ly`;
        return {
          name: st.name,
          sub: `${st.spectralClass} · ${distStr} · Click to fly`,
          accent: st.accentColor,
        };
      }
    }
    if (!hoveredBodyId || hoveredBodyId === selectedId) return null;
    if (hoveredBodyId in CELESTIAL_BODIES) {
      const b = CELESTIAL_BODIES[hoveredBodyId as keyof typeof CELESTIAL_BODIES];
      if (b) return { name: b.name, sub: b.classification, accent: b.accentColor };
    }
    if (isCometId(hoveredBodyId)) {
      const c = COMETS_BY_ID[hoveredBodyId];
      if (c) return { name: c.name, sub: c.classification, accent: c.accentColor };
    }
    if (isMoonId(hoveredBodyId)) {
      const m = MOONS_BY_ID[hoveredBodyId];
      if (m) {
        const parentName = CELESTIAL_BODIES[m.parentId]?.name ?? m.parentId;
        return {
          name: m.name,
          sub: `${m.classification} · ${parentName}`,
          accent: m.color,
        };
      }
    }
    if (isSpacecraftId(hoveredBodyId)) {
      const s = SPACECRAFT_BY_ID[hoveredBodyId];
      if (s) return { name: s.name, sub: s.classification, accent: s.accentColor };
    }
    if (isExoticBodyId(hoveredBodyId)) {
      const ex = EXOTIC_BODIES_BY_ID[hoveredBodyId];
      if (ex) return { name: ex.name, sub: ex.classification, accent: ex.accentColor };
    }
    if (hoveredBodyId in REGIONS_BY_ID) {
      const r = REGIONS_BY_ID[hoveredBodyId as keyof typeof REGIONS_BY_ID];
      if (r) return { name: r.name, sub: r.classification, accent: r.accentColor };
    }
    return null;
  })();

  const sceneSummary = `Interactive 3D universe viewport. Current scale: ${viewMode}. Camera mode: ${
    spaceship?.active ? `piloting ${PEER_HULL_LABELS.get(spaceship.hull) ?? spaceship.hull}` : cameraMode
  }.${selectedId ? ` Selected object: ${selectedId}.` : selectedStellarId ? ` Selected star: ${selectedStellarId}.` : ''}`;

  return (
    <div
      ref={viewportRef}
      role="region"
      aria-label="Helios 3D Observatory viewport"
      aria-description={sceneSummary}
      className="relative w-full h-full overflow-hidden bg-black"
    >
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />
      <div
        ref={transitionVeilRef}
        aria-hidden="true"
        data-testid="tier-transition-veil"
        className="pointer-events-none absolute inset-0 z-[5]"
        style={{
          display: 'none',
          opacity: 0,
          background:
            'radial-gradient(circle at 50% 50%, rgba(12, 20, 44, 0.92) 0%, rgba(3, 6, 16, 0.98) 72%)',
        }}
      />
      <div
        ref={debugOverlayRef}
        data-testid="debug-audit-overlay"
        className="pointer-events-none absolute inset-0 overflow-hidden z-20"
      />

      {/* Projected semantic DOM markers */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
        {STELLAR_CATALOG.map((st) => {
          const isSelected = selectedStellarId === st.id;
          const isHovered = hoveredStellarId === st.id;
          const displayName = st.id === 'sol' ? 'Sol · You Are Here' : st.name;
          return (
            <button
              key={`st:${st.id}`}
              ref={(el) => {
                stellarLabelRefs.current[st.id] = el;
              }}
              type="button"
              data-testid={`stellar-label-${st.id}`}
              onClick={() => {
                if (suppressLabelClickRef.current) {
                  suppressLabelClickRef.current = false;
                  return;
                }
                onSelectStellarId(st.id);
              }}
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={() => {
                hoveredStellarLabelRef.current = st.id;
              }}
              onPointerLeave={() => {
                if (hoveredStellarLabelRef.current === st.id) hoveredStellarLabelRef.current = null;
              }}
              aria-label={`Inspect ${st.name}`}
              style={{ opacity: 0, pointerEvents: 'none' }}
              className={`absolute top-0 left-0 flex flex-col items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isSelected
                  ? 'text-amber-300 font-semibold'
                  : isHovered
                    ? 'text-sky-200 font-semibold'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              <span>{displayName}</span>
              <span
                aria-hidden="true"
                className="block w-px h-2.5"
                style={{
                  backgroundColor: isSelected || isHovered ? st.accentColor : 'rgba(148,163,184,0.5)',
                }}
              />
            </button>
          );
        })}
        {NON_SOL_STELLAR_CATALOG.map((st) => {
          const isHovered = viewMode === 'solar' && hoveredBridgeId === st.id;
          const distLabel =
            st.distanceLy < 100 ? `${st.distanceLy.toFixed(1)} ly` : `${Math.round(st.distanceLy)} ly`;
          return (
            <button
              key={`bridge:${st.id}`}
              ref={(el) => {
                stellarBridgeLabelRefs.current[st.id] = el;
              }}
              type="button"
              data-testid={`bridge-label-${st.id}`}
              onClick={() => {
                if (suppressLabelClickRef.current) {
                  suppressLabelClickRef.current = false;
                  return;
                }
                if (propsRef.current.viewMode !== 'solar') return;
                const dirVec = getSolarDirRef.current();
                seamlessHandoffRef.current = {
                  active: true,
                  toStage: 'neighborhood',
                  dirVec,
                  targetStellarId: st.id,
                  preserveView: false,
                };
                propsRef.current.onSolarBridgeHandoff?.('neighborhood', dirVec, st.id, false);
              }}
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={() => {
                hoveredBridgeLabelRef.current = st.id;
              }}
              onPointerLeave={() => {
                if (hoveredBridgeLabelRef.current === st.id) {
                  hoveredBridgeLabelRef.current = null;
                }
              }}
              aria-label={`Fly to ${st.name} (${distLabel})`}
              style={{ opacity: 0, pointerEvents: 'none' }}
              className={`absolute top-0 left-0 flex flex-col items-center gap-0.5 px-1.5 py-0.5 text-[10.5px] font-mono tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isHovered ? 'text-teal-200 font-semibold' : 'text-slate-200/90 hover:text-white'
              }`}
            >
              <span>
                {st.name}{' '}
                <span className="text-slate-400 tabular-nums">{distLabel}</span>
              </span>
              <span
                aria-hidden="true"
                className="block w-px h-2"
                style={{
                  backgroundColor: isHovered ? st.accentColor : 'rgba(94, 234, 212, 0.45)',
                }}
              />
            </button>
          );
        })}
        {REAL_GAS_CLOUDS.map((cloud) => (
          <span
            key={`gc:${cloud.id}`}
            ref={(el) => {
              gasCloudLabelRefs.current[cloud.id] = el;
            }}
            data-testid={`gas-cloud-label-${cloud.id}`}
            style={{ opacity: 0 }}
            className="pointer-events-none absolute top-0 left-0 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-300/80 whitespace-nowrap select-none"
          >
            {cloud.name} · {Math.round(cloud.distanceLy)} ly
          </span>
        ))}
        <span
          ref={waypointLabelRef}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute top-0 left-0 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-teal-300 border border-teal-400/50 rounded bg-[#070B14] whitespace-nowrap select-none"
        >
          {neighborhoodWaypoint?.label ?? 'ICRS Waypoint'}
        </span>
        {MAJOR_CONSTELLATIONS.map((con) => (
          <span
            key={`con:${con.id}`}
            ref={(el) => {
              constellationLabelRefs.current[con.id] = el;
            }}
            data-testid={`constellation-label-${con.id}`}
            style={{ opacity: 0 }}
            className="pointer-events-none absolute top-0 left-0 text-[10px] font-mono uppercase tracking-[0.16em] text-sky-200/75 whitespace-nowrap select-none"
          >
            {con.name}
          </span>
        ))}
        {allLabelItems.map((item) => {
          const isSelected = selectedId === item.id;
          const isHovered = hoveredBodyId === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                labelRefs.current[item.id] = el;
              }}
              type="button"
              onClick={() => {
                if (suppressLabelClickRef.current) {
                  suppressLabelClickRef.current = false;
                  return;
                }
                onSelectBody(item.id);
              }}
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={() => {
                hoveredLabelRef.current = item.id;
              }}
              onPointerLeave={() => {
                if (hoveredLabelRef.current === item.id) hoveredLabelRef.current = null;
              }}
              aria-label={`Inspect ${item.name}`}
              style={{ opacity: 0, pointerEvents: 'none' }}
              className={`absolute top-0 left-0 flex flex-col items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isSelected
                  ? 'text-amber-300 font-semibold'
                  : isHovered
                    ? 'text-sky-200 font-semibold'
                    : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>{item.name}</span>
              <span
                aria-hidden="true"
                className="block w-px h-2.5"
                style={{
                  backgroundColor: isSelected || isHovered ? item.accent : 'rgba(148,163,184,0.45)',
                }}
              />
            </button>
          );
        })}
        {EXTRAGALACTIC_CATALOG.map((eg) => {
          const isSelected = selectedExtragalacticId === eg.id;
          const isHovered = hoveredExtragalacticId === eg.id;
          return (
            <button
              key={`eg:${eg.id}`}
              ref={(el) => {
                extragalacticLabelRefs.current[eg.id] = el;
              }}
              type="button"
              data-testid={`extragalactic-label-${eg.id}`}
              onClick={() => {
                if (suppressLabelClickRef.current) {
                  suppressLabelClickRef.current = false;
                  return;
                }
                transitionRef.current = {
                  active: true,
                  targetId: null,
                  extragalacticTargetId: eg.id,
                  toOverview: false,
                  customPos: null,
                  customTarget: null,
                  protectUntil: performance.now() + 260,
                };
                onSelectExtragalacticId?.(eg.id);
              }}
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={() => {
                hoveredExtragalacticLabelRef.current = eg.id;
              }}
              onPointerLeave={() => {
                if (hoveredExtragalacticLabelRef.current === eg.id) {
                  hoveredExtragalacticLabelRef.current = null;
                }
              }}
              aria-label={`Inspect ${eg.name}`}
              style={{ opacity: 0, pointerEvents: 'none' }}
              className={`absolute top-0 left-0 flex flex-col items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isSelected
                  ? 'text-amber-300 font-semibold'
                  : isHovered
                    ? 'text-sky-200 font-semibold'
                    : 'text-slate-200 hover:text-white'
              }`}
            >
              <span>{eg.shortLabel}</span>
              <span
                aria-hidden="true"
                className="block w-px h-2.5"
                style={{
                  backgroundColor: isSelected || isHovered ? eg.accentHex : 'rgba(148,163,184,0.45)',
                }}
              />
            </button>
          );
        })}

        {/* Live Multiplayer Explorer 3D Beacons */}
        {roomPeers
          ?.filter((p) => p.id !== selfPeerId && !p.exoplanetName && p.tier === viewMode)
          .map((peer) => {
            const hullLabel = peer.shipHull
              ? PEER_HULL_LABELS.get(peer.shipHull as never) ?? peer.shipHull
              : null;
            return (
              <div
                key={`peer:${peer.id}`}
                ref={(el) => {
                  peerMarkerRefs.current[peer.id] = el;
                }}
                aria-hidden="true"
                style={{ opacity: 0 }}
                className="pointer-events-none absolute top-0 left-0 flex flex-col items-center gap-0.5 whitespace-nowrap"
              >
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold text-slate-950 shadow-md"
                  style={{ backgroundColor: peer.color }}
                >
                  <span>{peer.callsign}</span>
                  {hullLabel && (
                    <span className="opacity-75 font-normal">· {hullLabel}</span>
                  )}
                  {peer.shipBoosting && <span title="Boosting">⚡</span>}
                </span>
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rotate-45 border border-white/60"
                  style={{ backgroundColor: peer.color }}
                />
              </div>
            );
          })}
      </div>

      {/* Hover telemetry readout */}
      {hoverInfo && (
        <div
          data-testid="hover-readout"
          className="pointer-events-none fixed top-14 left-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-lg border border-slate-700/80 shadow-xl text-xs"
          style={{
            transform: 'translateX(-50%)',
            backgroundColor: 'rgba(10, 14, 24, 0.94)',
          }}
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: hoverInfo.accent }}
          />
          <span className="font-display font-semibold text-white">{hoverInfo.name}</span>
          <span className="text-slate-400">· {hoverInfo.sub}</span>
        </div>
      )}

      {!sceneReady && !initError && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-[#02050b] transition-opacity duration-300"
        >
          <div className="w-8 h-8 rounded-full border-2 border-sky-400/25 border-t-sky-300 animate-spin" />
          <div className="text-center space-y-0.5">
            <div className="font-display text-sm font-semibold tracking-wide text-slate-100">
              Helios 3D Observatory
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Initializing J2000 star catalog &amp; orbital engine…
            </div>
          </div>
        </div>
      )}

      {(contextLost || initError) && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/95 p-6 text-center">
          <div className="max-w-sm border border-slate-800 bg-[#0B101B] p-6 rounded-xl space-y-3">
            <h2 className="font-display text-lg font-semibold text-slate-100">
              {initError ? '3D Viewport Unavailable' : '3D Viewport Paused'}
            </h2>
            <p className="text-sm text-slate-400">
              {initError
                ? initError
                : 'The graphics context was temporarily suspended by the browser. Reloading or resuming will restore the Solar System viewport.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-1.5 rounded-md border border-sky-400/50 bg-sky-500/20 text-xs font-medium text-sky-200 hover:bg-sky-500/30 transition-colors"
            >
              Reload Viewport
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const SolarSystemCanvas = React.memo(SolarSystemCanvasInner);
