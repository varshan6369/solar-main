import * as THREE from 'three';
import {
  CELESTIAL_BODIES,
  CelestialBodyId,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  PLANET_ORDER,
  PlanetId,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import {
  computeBodyAstrophysics,
  computeCometState,
  computeOrbitArcFraction,
  computePlanetState,
  computeSolarBarycenterOffset,
  dateToJulianDate,
  eclipticAuToScenePosition,
  eclipticAuToTrueScalePosition,
  julianDateToDate,
  METERS_PER_SOLAR_SCENE_UNIT,
} from '../astronomy/ephemeris';
import {
  computeAdaptedSolarExposure,
  computeSolarHdrFrameBudget,
  resolveFocusDistanceAu,
} from './hdrExposure';
import { createEphemerisSyncState, syncSolarEphemerisFrame } from './simEphemerisSync';
import { createSurfaceTilesController } from './simSurfaceTiles';
import { projectAutoMarkersToDom } from './simAutoMarkers';
import { emitHudSnapshot } from './simHudEmitter';
import { updateKeplerianOrbitPulse } from './orbitPulseShader';
import { SPACECRAFT_ORBIT_ELEMENTS } from './spacecraftModels';
import {
  computeSolarGalacticPosition,
  computeSpacetimeMetricTelemetry,
  GalacticState,
  getExoticHeroStageSpec,
} from '../astronomy/galactic';
import { eclipticToIcrsVec3 } from '../astronomy/coords';
import {
  ensureMissionEphemerisHydrated,
  propagateMissionState,
} from '../astronomy/missionEphemeris';
import { computeEclipseShadowFactor } from '../astronomy/eclipseMath';
import { computeDynamicCameraFrustum, shouldUpdateCameraFrustum } from './cameraFrustum';
import {
  computeBloomBufferSize,
  computeShadowMapSpec,
  computeTargetPixelRatio,
  type ResolutionPreset,
} from './displayResolution';
import {
  accumulateLogZoomImpulse,
  attenuateLogZoomAcrossHandoff,
  computeLogDistanceVelocityScale,
  createLogZoomState,
  getCanonicalCameraDistanceUnits,
  resetLogZoomState,
  slerpUnitVectors,
  smootherstep,
  stepLogarithmicCameraTransition,
  stepLogZoomEasing,
} from './cameraZoomEasing';
import { createCollisionSpherePool, resolveBodyCollisions } from './bodyCollision';
import {
  CELESTIAL_RIGID_BODIES,
  computeAtmosphereDensityKgM3,
} from '../physics/celestialRigidBodies';
import { InputController } from './inputController';
import {
  createFrameBudgetMachine,
  createGpuTimerProbe,
  FALLBACK_COOLDOWN_MS,
  frameBudget,
  QUALITY_TIER_KNOBS,
  type QualityOverride,
  type QualityTier,
  recordWallClockSample,
  scheduleAsyncGpuMicroBenchmark,
  syncFrameBudgetSnapshot,
  toLegacyGpuTier,
} from './frameBudget';
import { createLabelProjector } from './labelProjector';
import {
  computeEffectiveSolarBodyRadius,
  computePlanetTrueRatioMultiplier,
  computeShipFramingMetrics,
  computeSolidBodyCollisionRadius,
  createPlayerSpaceshipRig,
  DEFAULT_SPACESHIP_STATE,
  PlayerSpaceshipRig,
} from './playerSpaceship';
import {
  CLUSTER_CAPTURE_RADIUS_LY,
  CLUSTER_ESCAPE_RADIUS_LY,
  NEIGHBORHOOD_OVERVIEW_CAM_POS,
  NEIGHBORHOOD_OVERVIEW_TARGET,
} from './neighborhoodTier';
import {
  computeShowNbInSolarHysteresis,
  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD,
  SOLAR_BRIDGE_FADE_END,
  SOLAR_BRIDGE_FADE_START,
  SOLAR_TO_NB_SCALE,
  SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
} from './solarSkyBridge';
import { stellarAudio } from './stellarAudio';
import {
  cameraToCosmicLogU,
  cosmicLogUToTarget,
  ExtragalacticTier,
} from '../astronomy/extragalacticCatalog';
import {
  CameraMode,
  CanvasRuntimeProps,
  CosmicScaleSeekRequest,
  HELICAL_APEX_DIR,
  HELICAL_TRAIL_LEN,
  isDeepSpaceView,
  isExoticView,
  isExtragalacticView,
  MILKY_WAY_CAM_POS,
  MILKY_WAY_TARGET,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  OVERVIEW_CAM_POS,
  OVERVIEW_TARGET,
  PLANET_MASS_WEIGHTS,
  SeamlessHandoffState,
  SharedScratch,
  SolarSceneHandles,
  SpacetimeMatrixProbe,
  TON618_HERO_CAM_POS,
  TON618_WORLD_POS,
  TransitionState,
  ViewMode,
  WarpRequestState,
  WarpState,
} from './solarTypes';

export interface SimulationLoopContext {
  sceneHandles: SolarSceneHandles;
  inputController: InputController;
  labelProjector: ReturnType<typeof createLabelProjector>;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  seamlessHandoffRef: { current: SeamlessHandoffState };
  warpRequestRef: { current: WarpRequestState };
  zoomRequestRef: { current: { factor: number; nonce: number } | null };
  mwZoomRequestRef: { current: { kind: MilkyWayZoomKind; nonce: number } | null };
  cosmicScaleSeekRef?: { current: CosmicScaleSeekRequest | null };
  epochJumpRef: { current: { jd: number; nonce: number } | null };
  syncLiveRequestedRef: { current: number };
  exportPngNonceRef: { current: number };
  waypointRequestRef: { current: NeighborhoodWaypointRequest | null };
  scratch: SharedScratch;
}

export function startSimulationLoop(ctx: SimulationLoopContext): () => void {
  const {
    sceneHandles,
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
  } = ctx;

  const {
    prefersReducedMotion,
    isSoftwareGl,
    isMobileDevice,
    maxRenderDim,
    systemSpecs,
    renderer,
    scene,
    camera,
    composer,
    bloomPass,
    controls,
    nebulaDome,
    hipsSkyDome,
    trekTileRuntime,
    starfield,
    solarGroup,
    solarSkyBridge,
    solarLight,
    vizFillLight,
    focalShadowLight,
    eclipticGrid,
    gravityWell,
    solarWind,
    asteroidBelt,
    asteroidBeltPhysics,
    kuiperBelt,
    kuiperBeltPhysics,
    sun,
    solarFlares,
    planets,
    comet,
    spacecraft,
    voyagerRayLine,
    helicalGroup,
    sunHelicalPositions,
    sunHelicalGeo,
    planetHelicalTrails,
    spacetimeMatrix,
    matrixWellsPool,
    matrixWellsActive,
    matrixCenterScratch,
    warpStreaksAssembly,
    initialJd,
    latestStates,
    latestPhysics,
    latestExoticStates,
    massInputs,
    getMilkyWayStage,
    ensureMilkyWayStage,
    getTon618Stage,
    ensureTon618Stage,
    getNeighborhoodStage,
    ensureNeighborhoodStage,
    getExtragalacticStage,
    ensureExtragalacticStage,
    setHdrMsaaSamplesZero,
    restoreHdrMsaaSamples,
  } = sceneHandles;

  const { getBodyWorldPos, getRecommendedFocusDistance, projectAllLabels } = labelProjector;

  let playerShip: PlayerSpaceshipRig | null = null;
  const surfaceTilesController = createSurfaceTilesController(trekTileRuntime);
  const baseShipFov = camera.fov || 48;
  let lastShipBrakeNonce = 0;
  let lastShipHudEmit = 0;
  let prevShipYaw = 0;
  let prevShipPitch = 0;
  let shipYawInit = false;
  let shipFrameYawDelta = 0;
  let wasShipActiveForSteer = false;
  const relTravelDir = new THREE.Vector3(0, 0, -1);
  let warpFovActive = false;
  let shipFramePitchDelta = 0;
  let shipFrameStrafe = 0;
  let shipFrameClimb = 0;
  const atmosExposureByPlanet: Partial<Record<PlanetId, number>> = {};
  let shipFrameFwd = 0;
  let shipFrameKeyBoost = false;

  // Pre-allocated scratch helpers specific to tick loop (zero per-frame GC)
  const mwZoomDestPos = new THREE.Vector3();
  const mwZoomDestTarget = new THREE.Vector3(0, 0, 0);
  const helicalShiftBack = new THREE.Vector3();
  const nbFlyStartPos = new THREE.Vector3();
  const nbFlyStartTarget = new THREE.Vector3();
  const nbFlyCtrlPos = new THREE.Vector3();
  const nbFlyEndPos = new THREE.Vector3();
  const nbFlyEndTarget = new THREE.Vector3();
  const nbFlyDelta = new THREE.Vector3();
  const nbFlySide = new THREE.Vector3();
  const handoffDirScratch = new THREE.Vector3();
  const handoffCamEndPos = new THREE.Vector3();
  const handoffTargetZero = new THREE.Vector3(0, 0, 0);
  const nbLocalCamScratch = new THREE.Vector3();
  const nbWorldMemberScratch = new THREE.Vector3();
  const nbWorldPrevMemberScratch = new THREE.Vector3();
  const issLookScratch = new THREE.Vector3();
  const junoFocusScratch = new THREE.Vector3();
  const zoomDirScratch = new THREE.Vector3();
  const zoomTargetDirScratch = new THREE.Vector3();
  const zoomNextTargetScratch = new THREE.Vector3();
  const logTransitionScratch = {
    dir: zoomDirScratch,
    targetDir: zoomTargetDirScratch,
    nextTarget: zoomNextTargetScratch,
  };
  const nbFlyDirStart = new THREE.Vector3();
  const nbFlyDirEnd = new THREE.Vector3();
  let nbFlyUseLogRadial = false;
  let nbFlyStartR = 1;
  let nbFlyEndR = 1;
  const logZoomState = createLogZoomState();
  const asteroidRecoilScratch = new THREE.Vector3();
  const shipSolarPosScratch = new THREE.Vector3();
  const beltObstaclePool = Array.from({ length: PLANET_ORDER.length + 1 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
    restitution: 0.62,
  }));
  const beltObstaclesActive: Array<{
    x: number;
    y: number;
    z: number;
    radius: number;
    restitution: number;
  }> = [];
  const collisionPool = createCollisionSpherePool(180);
  const colBodyWorldScratch = new THREE.Vector3();
  const prevFreeCamPosScratch = new THREE.Vector3();
  const shipHudPosScratch = new THREE.Vector3();
  let focusEaseElapsed = 0;
  let lastFocusKey = '';
  let smoothSeekTargetDist: number | null = null;
  let handoffCooldownUntil = 0;
  let prevSolarCamDist = 0;
  let prevNbCamDist = 0;
  let prevLadderCamDist = 0;
  let prevOrionSpurDist = 0;
  let prevClusterDist = 0;
  let lastCamNear = camera.near;
  let lastCamFar = camera.far;
  let currentFov = camera.fov;
  let showNbInSolarLatched = false;
  let trackedLocalBodyKey: string | null = null;
  let lastCapturedClusterId: string | null = null;
  let prevClusterStellarId: string | null = null;
  let solLockReleasedOuter = false;
  let lastCosmicSeekHandled = 0;
  const egFocusTargetScratch = new THREE.Vector3();

  let simJd = initialJd;
  ensureMissionEphemerisHydrated();
  const ephemerisSyncState = createEphemerisSyncState();
  const eclipseSunScratch = new THREE.Vector3();
  const eclipseEarthScratch = new THREE.Vector3();
  const eclipseMoonScratch = new THREE.Vector3();
  let latestBarycenter = sceneHandles.latestBarycenter;
  let galacticPhaseRad = 0.68;
  let galacticTimeMyr = 0;
  let latestMatrixProbe: SpacetimeMatrixProbe | null = null;

  let helicalSampleAccum = 0;
  let helicalInitialized = false;
  function pushHelicalSample() {
    if (!helicalInitialized) {
      helicalInitialized = true;
      for (let i = 0; i < HELICAL_TRAIL_LEN; i++) {
        sunHelicalPositions[i * 3] = solarGroup.position.x;
        sunHelicalPositions[i * 3 + 1] = solarGroup.position.y;
        sunHelicalPositions[i * 3 + 2] = solarGroup.position.z;
      }
      for (const id of PLANET_ORDER) {
        const p = planets[id];
        const trail = planetHelicalTrails[id];
        if (!p?.root || !trail) continue;
        p.root.getWorldPosition(scratch.vec);
        const arr = trail.positions;
        for (let i = 0; i < HELICAL_TRAIL_LEN; i++) {
          arr[i * 3] = scratch.vec.x;
          arr[i * 3 + 1] = scratch.vec.y;
          arr[i * 3 + 2] = scratch.vec.z;
        }
        trail.geo.attributes.position.needsUpdate = true;
      }
      sunHelicalGeo.attributes.position.needsUpdate = true;
      return;
    }

    sunHelicalPositions.copyWithin(0, 3);
    const lastIdx = (HELICAL_TRAIL_LEN - 1) * 3;
    sunHelicalPositions[lastIdx] = solarGroup.position.x;
    sunHelicalPositions[lastIdx + 1] = solarGroup.position.y;
    sunHelicalPositions[lastIdx + 2] = solarGroup.position.z;
    sunHelicalGeo.attributes.position.needsUpdate = true;

    for (const id of PLANET_ORDER) {
      const p = planets[id];
      const trail = planetHelicalTrails[id];
      if (!p?.root || !trail) continue;
      p.root.getWorldPosition(scratch.vec);
      trail.positions.copyWithin(0, 3);
      trail.positions[lastIdx] = scratch.vec.x;
      trail.positions[lastIdx + 1] = scratch.vec.y;
      trail.positions[lastIdx + 2] = scratch.vec.z;
      trail.geo.attributes.position.needsUpdate = true;
    }
  }

  let frameId = 0;
  let disposed = false;
  let consecutiveFrameErrors = 0;
  let lastTime = performance.now();
  let elapsedVisual = 0;
  let ambientTime = 0;
  let lastHudEmit = 0;
  let lastQualityEmit = 0;
  const initOverride: QualityOverride = propsRef.current.qualityOverride ?? 'auto';
  const initActiveTier: QualityTier =
    initOverride !== 'auto' ? initOverride : sceneHandles.initialQualityTier;
  const frameMachine = createFrameBudgetMachine(initActiveTier);
  frameBudget.overrideMode = initOverride;
  const gpuTimer = createGpuTimerProbe(renderer.getContext());
  let currentCooldownMs = 0;
  let prevResolutionPreset: ResolutionPreset = propsRef.current.resolutionPreset ?? 'auto';
  let prevQualityOverride: QualityOverride = initOverride;
  const drawBufScratch = new THREE.Vector2();
  let isTabHidden = typeof document !== 'undefined' ? document.hidden : false;
  let lastSyncHandled = syncLiveRequestedRef.current;
  let lastExportPngHandled = exportPngNonceRef.current;
  let lastWaypointHandled = 0;
  let lastZoomHandled = 0;
  let lastMwZoomHandled = 0;
  let lastEpochHandled = 0;
  let lastWarpHandled = 0;
  let trackedId: CelestialBodyId | null = null;
  let prevHelical = propsRef.current.helicalMode;
  let prevCamMode: CameraMode = propsRef.current.cameraMode;
  let lastReportedQualityKey = '';

  const applyQualityHardwareSettings = (
    nextTier: QualityTier,
    nextRenderScale: number,
    resPreset: ResolutionPreset
  ) => {
    const knobs = QUALITY_TIER_KNOBS[nextTier];
    sceneHandles.pr45Runtime.setGpuTier(nextTier);
    const w = renderer.domElement.clientWidth || window.innerWidth;
    const h = Math.max(1, renderer.domElement.clientHeight || window.innerHeight);
    const nextRatio = computeTargetPixelRatio({
      cssWidth: w,
      cssHeight: h,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl,
      gpuTier: nextTier,
      renderScale: nextRenderScale,
      maxRenderDim,
      resolutionPreset: resPreset,
      systemSpecs,
    });
    renderer.setPixelRatio(nextRatio);
    renderer.setSize(w, h);
    if (composer) {
      if (knobs.msaaSamples === 0 || nextRenderScale < 0.72 || resPreset === '720p') {
        setHdrMsaaSamplesZero();
      } else {
        restoreHdrMsaaSamples();
      }
      composer.setPixelRatio(nextRatio);
      composer.setSize(w, h);
    }
    if (bloomPass) {
      const bloomSize = computeBloomBufferSize(w, h, nextRatio, nextTier);
      bloomPass.setSize(bloomSize.width, bloomSize.height);
    }
    const shadowSpec = computeShadowMapSpec(false, isSoftwareGl, nextTier, resPreset);
    renderer.shadowMap.enabled = shadowSpec.enabled;
    focalShadowLight.castShadow = shadowSpec.enabled;
    if (!shadowSpec.enabled) {
      focalShadowLight.intensity = 0;
      renderer.shadowMap.needsUpdate = false;
    } else if (focalShadowLight.shadow.mapSize.x !== shadowSpec.mapSize) {
      focalShadowLight.shadow.map?.dispose();
      focalShadowLight.shadow.map = null;
      focalShadowLight.shadow.mapSize.set(shadowSpec.mapSize, shadowSpec.mapSize);
      focalShadowLight.shadow.bias = shadowSpec.bias;
      focalShadowLight.shadow.normalBias = shadowSpec.normalBias;
      focalShadowLight.shadow.radius = shadowSpec.radius;
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.getDrawingBufferSize(drawBufScratch);
    propsRef.current.onResolutionStatus?.({
      width: drawBufScratch.x,
      height: drawBufScratch.y,
      pixelRatio: renderer.getPixelRatio(),
      preset: resPreset,
    });
  };

  if (initOverride !== 'auto') {
    applyQualityHardwareSettings(
      initOverride,
      QUALITY_TIER_KNOBS[initOverride].renderScale,
      prevResolutionPreset
    );
  }
  const stopAsyncMicroBench = scheduleAsyncGpuMicroBenchmark({
    initialProbe: sceneHandles.gpuProbe,
    onRefinedTier: (refinedTier) => {
      if (disposed) return;
      frameBudget.autoQualityTier = refinedTier;
      const curOverride = propsRef.current.qualityOverride ?? 'auto';
      const curPreset = propsRef.current.resolutionPreset ?? 'auto';
      if (curOverride === 'auto' && curPreset === 'auto' && frameMachine.stepDownEvents === 0) {
        frameMachine.qualityTier = refinedTier;
        frameMachine.tier = toLegacyGpuTier(refinedTier);
        frameMachine.renderScale = QUALITY_TIER_KNOBS[refinedTier].renderScale;
        applyQualityHardwareSettings(refinedTier, frameMachine.renderScale, curPreset);
      }
      propsRef.current.onQualityStatus?.({
        tier: frameMachine.qualityTier,
        autoTier: frameBudget.autoQualityTier,
        renderScale: frameMachine.renderScale,
        probeMs: frameBudget.probeMs,
      });
    },
  });
  propsRef.current.onQualityStatus?.({
    tier: frameMachine.qualityTier,
    autoTier: frameBudget.autoQualityTier,
    renderScale: frameMachine.renderScale,
    probeMs: frameBudget.probeMs,
  });
  let nbFlyActive = false;
  let nbFlyElapsed = 0;
  let nbFlyTargetKey = '';
  let nbFlyDuration = 2.4;
  let nbFlyUseStreaks = false;
  let nbFlyShouldChime = false;
  let constellationsOpacity =
    propsRef.current.viewMode === 'milkyway' && propsRef.current.showConstellations ? 1 : 0;
  let solarFlaresOpacity = propsRef.current.showSolarFlares ? 1 : 0;
  let currentExposure = 1.04;

  const warpState: WarpState = {
    active: false,
    fromStage: 'solar',
    toStage: 'solar',
    progress: 0,
    duration: 3.6,
    startPos: OVERVIEW_CAM_POS.clone(),
    startTarget: OVERVIEW_TARGET.clone(),
    ctrl1: new THREE.Vector3(),
    ctrl2: new THREE.Vector3(),
  };

  const resolveStageAnchorAndCam = (
    stage: ViewMode,
    outTarget: THREE.Vector3,
    outCam: THREE.Vector3
  ) => {
    if (stage === 'neighborhood') {
      outTarget.copy(NEIGHBORHOOD_OVERVIEW_TARGET);
      outCam.copy(NEIGHBORHOOD_OVERVIEW_CAM_POS);
    } else if (stage === 'ton618') {
      outTarget.copy(TON618_WORLD_POS);
      outCam.copy(TON618_HERO_CAM_POS);
    } else if (isExoticView(stage)) {
      const hSpec = getExoticHeroStageSpec(stage);
      outTarget.copy(hSpec.stagePos);
      outCam.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
    } else if (stage === 'milkyway') {
      outTarget.copy(MILKY_WAY_TARGET);
      outCam.copy(MILKY_WAY_CAM_POS);
    } else if (stage === 'localgroup') {
      outTarget.set(0, 0, 0);
      outCam.set(36, 42, 78);
    } else if (stage === 'virgo') {
      outTarget.set(0, 0, 0);
      outCam.set(52, 64, 118);
    } else if (stage === 'supercluster') {
      outTarget.set(0, 0, 0);
      outCam.set(58, 68, 128);
    } else if (stage === 'cosmicweb') {
      outTarget.set(0, 0, 0);
      outCam.set(76, 86, 152);
    } else if (stage === 'universe') {
      outTarget.set(0, 0, 0);
      outCam.set(140, 165, 455);
    } else {
      outTarget.copy(solarGroup.position);
      outCam.copy(OVERVIEW_CAM_POS).add(solarGroup.position);
    }
  };
  let lastWarpEmit = 0;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function renderFrame() {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function tick() {
    if (disposed || !propsRef.current) return;
    if (isTabHidden) return;
    if (propsRef.current.paused) {
      lastTime = performance.now();
      frameId = window.setTimeout(tick, 220);
      return;
    }

    try {
    const now = performance.now();
    const frameElapsedMs = now - lastTime;
    const rawDt = Math.min(0.1, Math.max(0.001, frameElapsedMs / 1000));
    lastTime = now;

    // Continuous hardware quality governor & manual override (Auto lowers renderScale down to 0.6 first,
    // then steps down tier; step-up requires p95 < 18ms & max < 25ms for 10s + 10s cooldown).
    const activeResPreset: ResolutionPreset = propsRef.current.resolutionPreset ?? 'auto';
    const curQualityOverride: QualityOverride = propsRef.current.qualityOverride ?? 'auto';
    const latestGpuSampleMs = gpuTimer.pollMs();

    if (curQualityOverride !== prevQualityOverride) {
      prevQualityOverride = curQualityOverride;
      frameBudget.overrideMode = curQualityOverride;
      const targetTier: QualityTier =
        curQualityOverride === 'auto' ? frameBudget.autoQualityTier : curQualityOverride;
      frameMachine.qualityTier = targetTier;
      frameMachine.tier = toLegacyGpuTier(targetTier);
      frameMachine.renderScale = QUALITY_TIER_KNOBS[targetTier].renderScale;
      frameMachine.slowAccumMs = 0;
      frameMachine.fastAccumMs = 0;
      frameMachine.samples.length = 0;
      frameMachine.cooldownUntilMs = now + FALLBACK_COOLDOWN_MS;
      applyQualityHardwareSettings(targetTier, frameMachine.renderScale, activeResPreset);
    }

    const governorLocked =
      isSoftwareGl || activeResPreset !== 'auto' || curQualityOverride !== 'auto';
    const tierStep = recordWallClockSample(
      frameMachine,
      frameElapsedMs,
      now,
      governorLocked,
      latestGpuSampleMs
    );
    currentCooldownMs = tierStep.cooldownRemainingMs;
    if (!governorLocked && (tierStep.changed || tierStep.scaleChanged)) {
      applyQualityHardwareSettings(
        frameMachine.qualityTier,
        frameMachine.renderScale,
        activeResPreset
      );
    }

    const qualityReportKey = `${frameMachine.qualityTier}|${frameBudget.autoQualityTier}|${frameMachine.renderScale.toFixed(2)}|${curQualityOverride}`;
    if (qualityReportKey !== lastReportedQualityKey || now - lastQualityEmit >= 500) {
      lastReportedQualityKey = qualityReportKey;
      lastQualityEmit = now;
      propsRef.current.onQualityStatus?.({
        tier: frameMachine.qualityTier,
        autoTier: frameBudget.autoQualityTier,
        renderScale: frameMachine.renderScale,
        probeMs: frameBudget.probeMs,
      });
    }

    const {
      viewMode: curViewMode,
      cameraMode: curCamMode,
      helicalMode: curHelical,
      graphicsTheme: curTheme,
      exposureMode: curExposureMode,
      selectedId: curSelected,
      isPlaying: playing,
      speedDaysPerSec: speedDays,
      showOrbits: orbitsVis,
      showGuides: guidesVis = false,
      showIllustrative: illustrativeVis = false,
      showBelts: beltsVis,
      showLabels: labelsVis,
      showGravityWell: gravWellVis,
      showSpacetimeMatrix: matrixVis,
      matrixMode: curMatrixMode,
      matrixWarpStrength: matrixWarp,
      showVectors: vectorsVis,
      showConstellations: constellVis,
      showSolarFlares: flaresVis,
      onSimulationTick: emitTick,
    } = propsRef.current;

    const hoveredId = inputController.pollHover(now);
    const hoveredStellarId = inputController.getHoveredStellarId();
    const hoveredBridgeId = inputController.getHoveredBridgeId();
    const hoveredCloudId = inputController.getHoveredGasCloudId();
    const hoveredLocalBodyId = inputController.getHoveredLocalBodyId();
    const hoveredExtragalacticId = inputController.getHoveredExtragalacticId();
    const nbControls = propsRef.current.neighborhoodControls;

    if (!prefersReducedMotion) {
      ambientTime += rawDt;
    }

    const curResPreset = activeResPreset;
    if (!isSoftwareGl && curResPreset !== prevResolutionPreset) {
      prevResolutionPreset = curResPreset;
      const explicitFourK = curResPreset === '4k' && sceneHandles.fourKSupport.supported;
      const baseAutoTier: QualityTier =
        curQualityOverride !== 'auto'
          ? curQualityOverride
          : explicitFourK
            ? 'high'
            : frameBudget.autoQualityTier;
      frameMachine.qualityTier = baseAutoTier;
      frameMachine.tier = toLegacyGpuTier(baseAutoTier);
      frameMachine.renderScale = QUALITY_TIER_KNOBS[baseAutoTier].renderScale;
      frameMachine.slowAccumMs = 0;
      frameMachine.fastAccumMs = 0;
      frameMachine.samples.length = 0;
      frameMachine.cooldownUntilMs = now + FALLBACK_COOLDOWN_MS;
      applyQualityHardwareSettings(baseAutoTier, frameMachine.renderScale, curResPreset);
    }

    // Apply Color / Graphics Theme + Exposure Adaptation + Vacuum Dome + Scintillation Starfield
    const isVibrant = curTheme === 'vibrant';
    const isSpectral = curTheme === 'spectral';
    const themeIntensity = isVibrant ? 1.24 : isSpectral ? 1.14 : 1.0;
    const baseExposure =
      curViewMode === 'neighborhood'
        ? nbControls.exposure
        : isVibrant
          ? 1.12
          : isSpectral
            ? 1.08
            : 1.02;
    const camSunDistUnitsHdr = scratch.delta.subVectors(camera.position, solarGroup.position).length();
    const hdrFocusDistanceAu = resolveFocusDistanceAu({
      selectedId: curSelected,
      latestStates,
      cameraDistSunUnits: camSunDistUnitsHdr,
    });
    const hdrBudget =
      curViewMode === 'solar'
        ? computeSolarHdrFrameBudget({
            mode: curExposureMode,
            focusDistanceAu: hdrFocusDistanceAu,
            baseExposure,
          })
        : null;
    const targetExposure = hdrBudget ? hdrBudget.rendererExposure : baseExposure;
    currentExposure = THREE.MathUtils.damp(currentExposure, targetExposure, 5.0, rawDt);
    renderer.toneMappingExposure = currentExposure;
    if (hdrBudget) {
      const solarFadeForFill = warpState.active
        ? 1.0
        : 1.0 -
          THREE.MathUtils.smoothstep(
            camSunDistUnitsHdr,
            SOLAR_BRIDGE_FADE_START,
            SOLAR_BRIDGE_FADE_END
          );
      vizFillLight.intensity = THREE.MathUtils.damp(
        vizFillLight.intensity,
        hdrBudget.fillIntensity * solarFadeForFill,
        6.0,
        rawDt
      );
      scene.environmentIntensity = THREE.MathUtils.damp(
        scene.environmentIntensity,
        hdrBudget.envIntensity,
        6.0,
        rawDt
      );
      solarLight.userData.disclosure = hdrBudget.disclosure;
    }

    // Smoothly crossfade the sky dome from the interior tilted Milky Way band (inside the disk)
    // to a scientifically accurate extragalactic deep-field background (outside the galaxy),
    // instead of dimming to an empty flat #000000 canvas.
    const domeIsExtragalactic = isExtragalacticView(curViewMode);
    const domeExtragalacticMix = domeIsExtragalactic
      ? 1.0
      : curViewMode === 'milkyway'
        ? THREE.MathUtils.smoothstep(camera.position.length(), 52, 145)
        : 0.0;
    const domeIntensityScale = domeIsExtragalactic ? 0.72 : 1.0;
    nebulaDome.material.uniforms.uIntensity.value =
      (isVibrant ? 1.24 : isSpectral ? 1.12 : 1.02) * domeIntensityScale;
    nebulaDome.material.uniforms.uTintShift.value = isSpectral ? 1.0 : 0.0;
    nebulaDome.material.uniforms.uTime.value = ambientTime;
    if (nebulaDome.material.uniforms.uExtragalacticMix) {
      nebulaDome.material.uniforms.uExtragalacticMix.value = domeExtragalacticMix;
    }
    if (bloomPass) {
      bloomPass.strength =
        curViewMode === 'neighborhood'
          ? THREE.MathUtils.clamp(nbControls.bloom, 0, 0.72)
          : isVibrant
            ? 0.62
            : isSpectral
              ? 0.52
              : 0.42;
    }

    // Hold camera safely at the boundary while waiting for React to commit AND on the landing frame
    // before line 868 consumes `pendingHandoff`, so Auto-Zoom and wheel zoom never compute `curU`
    // from the previous tier's raw camera distance (which caused skipping past the Milky Way).
    const awaitingPreserveHandoff =
      seamlessHandoffRef.current.active &&
      (seamlessHandoffRef.current.preserveView ||
        typeof seamlessHandoffRef.current.targetDistUnits === 'number');

    const zoomScaleOpts = {
      hasLocalBody: Boolean(propsRef.current.selectedLocalBodyId),
      hasNonSolStellar: Boolean(
        propsRef.current.selectedStellarId && propsRef.current.selectedStellarId !== 'sol'
      ),
    };
    const frameCameraDistanceUnits = getCanonicalCameraDistanceUnits(
      curViewMode,
      camera.position,
      solarGroup.position,
      scratch.delta
    );

    // Handle interactive Zoom Handle clicks + normalized capture-phase mouse/trackpad wheel zoom
    if (zoomRequestRef.current && zoomRequestRef.current.nonce !== lastZoomHandled) {
      lastZoomHandled = zoomRequestRef.current.nonce;
      const factor = zoomRequestRef.current.factor;
      smoothSeekTargetDist = null;
      if (
        transitionRef.current.active &&
        (!transitionRef.current.targetId ||
          !transitionRef.current.protectUntil ||
          now > transitionRef.current.protectUntil)
      ) {
        transitionRef.current.active = false;
        transitionRef.current.toOverview = false;
      }
      if (curCamMode === 'free') {
        const nextSpeed = Math.max(
          0.5,
          Math.min(240, inputController.getFreeFlySpeed() * (factor < 1 ? 1.35 : 0.74))
        );
        inputController.setFreeFlySpeed(nextSpeed);
        propsRef.current.onFlySpeedChange?.(nextSpeed);
      } else if (!awaitingPreserveHandoff) {
        accumulateLogZoomImpulse(
          logZoomState,
          Math.log(factor),
          frameCameraDistanceUnits,
          curViewMode,
          1.15,
          zoomScaleOpts
        );
      }
    }

    const wheelLogRaw = inputController.consumeOrbitZoomLog();
    if (curCamMode === 'orbit' && !warpState.active && Math.abs(wheelLogRaw) > 1e-5) {
      smoothSeekTargetDist = null;
      accumulateLogZoomImpulse(
        logZoomState,
        wheelLogRaw,
        frameCameraDistanceUnits,
        curViewMode,
        0.92,
        zoomScaleOpts
      );
    } else if (warpState.active) {
      resetLogZoomState(logZoomState);
      smoothSeekTargetDist = null;
    }

    let appliedZoomRate = 0;
    if (curCamMode === 'orbit' && !warpState.active && !awaitingPreserveHandoff) {
      const zoomStep = stepLogZoomEasing(logZoomState, {
        cameraDistanceUnits: frameCameraDistanceUnits,
        viewMode: curViewMode,
        dt: rawDt,
        now,
        opts: zoomScaleOpts,
      });
      if (zoomStep.active) {
        appliedZoomRate = zoomStep.appliedZoomRate;
        scratch.delta.subVectors(camera.position, controls.target);
        const curDist = Math.max(0.05, scratch.delta.length());
        const minZoomDist =
          curViewMode === 'neighborhood'
            ? 0.05
            : curViewMode === 'milkyway'
              ? curSelected === 'solar-galactic'
                ? 7.5
                : 14
              : curViewMode === 'localgroup'
                ? 8
                : curViewMode === 'virgo'
                  ? 9
                  : curViewMode === 'supercluster'
                    ? 10
                    : curViewMode === 'cosmicweb'
                      ? 11
                      : curViewMode === 'universe'
                        ? 12
                        : curSelected === 'sun' || controls.target.distanceTo(solarGroup.position) < 6.5
                          ? CELESTIAL_BODIES.sun.sceneRadius * 1.65
                          : 0.35;
        const maxZoomDist =
          curViewMode === 'solar'
            ? SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.18
            : curViewMode === 'neighborhood'
              ? 2400
              : curViewMode === 'milkyway'
                ? 680
                : curViewMode === 'localgroup'
                  ? 365
                  : curViewMode === 'virgo'
                    ? 385
                    : curViewMode === 'supercluster'
                      ? 430
                      : curViewMode === 'cosmicweb'
                        ? 460
                        : curViewMode === 'universe'
                          ? 580
                          : 4200;
        const nextLen = Math.max(minZoomDist, Math.min(maxZoomDist, curDist * Math.exp(zoomStep.stepLog)));
        scratch.delta.setLength(nextLen);
        camera.position.copy(controls.target).add(scratch.delta);
      }
    }

    // Handle logarithmic CosmicScaleBar seek requests (slider drag or checkpoint click)
    if (
      cosmicScaleSeekRef?.current &&
      cosmicScaleSeekRef.current.nonce !== lastCosmicSeekHandled
    ) {
      lastCosmicSeekHandled = cosmicScaleSeekRef.current.nonce;
      const seek = cosmicScaleSeekRef.current;
      const target = cosmicLogUToTarget(seek.u);
      resetLogZoomState(logZoomState);
      smoothSeekTargetDist = null;
      inputController.clearOrbitZoomLog();
      warpState.active = false;
      nbFlyActive = false;
      transitionRef.current.active = false;

      if (seek.focusEarth && target.mode === 'solar' && curViewMode === 'solar') {
        const earthPos = planets.earth.root.getWorldPosition(scratch.vec);
        controls.target.copy(earthPos);
        camera.position.copy(earthPos).add(new THREE.Vector3(2.2, 1.3, 2.6));
        controls.update();
      } else if (target.mode === curViewMode) {
        const anchor = curViewMode === 'solar' ? solarGroup.position : handoffTargetZero.set(0, 0, 0);
        scratch.delta.subVectors(camera.position, anchor);
        const curAnchorDist = Math.max(0.05, scratch.delta.length());
        const logJump = Math.abs(Math.log(Math.max(0.05, target.distUnits) / curAnchorDist));
        if (logJump > 0.16 && curCamMode === 'orbit') {
          // Ease larger same-tier checkpoint jumps logarithmically to avoid jarring snaps
          smoothSeekTargetDist = target.distUnits;
        } else {
          if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.38, 0.36, 0.85);
          scratch.delta.normalize().multiplyScalar(target.distUnits);
          controls.target.copy(anchor);
          camera.position.copy(anchor).add(scratch.delta);
          controls.update();
          if (curViewMode === 'solar') {
            showNbInSolarLatched = target.distUnits >= 285;
          }
          prevSolarCamDist = camera.position.distanceTo(solarGroup.position);
          prevNbCamDist = camera.position.length();
          prevLadderCamDist = camera.position.length();
          lastCamNear = -1;
          lastCamFar = -1;
        }
      } else {
        const anchor = curViewMode === 'solar' ? solarGroup.position : handoffTargetZero.set(0, 0, 0);
        scratch.delta.subVectors(camera.position, anchor);
        if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.38, 0.36, 0.85);
        scratch.delta.normalize();
        const dirVec = { x: scratch.delta.x, y: scratch.delta.y, z: scratch.delta.z };
        seamlessHandoffRef.current = {
          active: true,
          toStage: target.mode,
          dirVec,
          targetStellarId: null,
          targetDistUnits: target.distUnits,
          preserveView: true,
        };
        handoffCooldownUntil = now + 260;
        propsRef.current.onCosmicTierHandoff?.(target.mode, target.distUnits, dirVec);
      }
    }

    if (
      smoothSeekTargetDist !== null &&
      curCamMode === 'orbit' &&
      !warpState.active &&
      !awaitingPreserveHandoff
    ) {
      const anchor = curViewMode === 'solar' ? solarGroup.position : handoffTargetZero.set(0, 0, 0);
      scratch.delta.subVectors(camera.position, anchor);
      if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.38, 0.36, 0.85);
      const curR = Math.max(0.05, scratch.delta.length());
      const goalR = Math.max(0.05, smoothSeekTargetDist);
      const scaleMult = computeLogDistanceVelocityScale(curR, curViewMode, zoomScaleOpts);
      const nextLogR = THREE.MathUtils.damp(Math.log(curR), Math.log(goalR), 7.8 * scaleMult, rawDt);
      const nextR = Math.exp(nextLogR);
      appliedZoomRate = Math.max(appliedZoomRate, Math.abs(nextLogR - Math.log(curR)) / Math.max(0.008, rawDt));
      controls.target.lerp(anchor, 1 - Math.exp(-8.5 * rawDt));
      scratch.delta.normalize().multiplyScalar(nextR);
      camera.position.copy(controls.target).add(scratch.delta);
      if (Math.abs(nextLogR - Math.log(goalR)) < 0.003 && controls.target.distanceTo(anchor) < 0.05) {
        controls.target.copy(anchor);
        scratch.delta.normalize().multiplyScalar(goalR);
        camera.position.copy(anchor).add(scratch.delta);
        smoothSeekTargetDist = null;
        lastCamNear = -1;
        lastCamFar = -1;
      }
      if (curViewMode === 'solar') {
        showNbInSolarLatched = nextR >= 285;
      }
    }

    // Continuous Auto-Zoom Tour driver (Earth -> Observable Universe or reverse)
    const activeTour = propsRef.current.cosmicTour;
    if (
      activeTour?.playing &&
      !warpState.active &&
      !awaitingPreserveHandoff &&
      curCamMode === 'orbit' &&
      (curViewMode === 'solar' ||
        curViewMode === 'neighborhood' ||
        curViewMode === 'milkyway' ||
        isExtragalacticView(curViewMode))
    ) {
      transitionRef.current.active = false;
      const anchor = curViewMode === 'solar' ? solarGroup.position : handoffTargetZero.set(0, 0, 0);
      const curD =
        curViewMode === 'solar' && propsRef.current.selectedId === 'earth'
          ? camera.position.distanceTo(controls.target)
          : camera.position.distanceTo(anchor);
      const curU = cameraToCosmicLogU(curViewMode, curD);
      const tierPace =
        curViewMode === 'milkyway'
          ? 0.45
          : curViewMode === 'localgroup' || curViewMode === 'virgo'
            ? 0.76
            : curViewMode === 'supercluster' || curViewMode === 'cosmicweb' || curViewMode === 'universe'
              ? 0.84
              : 0.94;
      const dirSign = activeTour.direction === 'out' ? 1 : -1;
      const deltaU = dirSign * activeTour.speed * 0.026 * tierPace * rawDt;
      const nextU = THREE.MathUtils.clamp(curU + deltaU, 0, 1);
      appliedZoomRate = Math.max(appliedZoomRate, activeTour.speed * tierPace * 0.95);

      if ((activeTour.direction === 'out' && nextU >= 0.999) || (activeTour.direction === 'in' && nextU <= 0.001)) {
        propsRef.current.onUserInterruptTour?.();
      } else {
        const nextTarget = cosmicLogUToTarget(nextU);
        // Gentle orbital rotation so 3D depth reads continuously during the tour
        const orbitAngle = rawDt * 0.048 * dirSign;
        scratch.delta.subVectors(camera.position, controls.target);
        if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.38, 0.36, 0.85);
        const cosA = Math.cos(orbitAngle);
        const sinA = Math.sin(orbitAngle);
        const rx = scratch.delta.x * cosA - scratch.delta.z * sinA;
        const rz = scratch.delta.x * sinA + scratch.delta.z * cosA;
        scratch.delta.set(rx, scratch.delta.y, rz).normalize();

        if (nextTarget.mode === curViewMode) {
          if (curViewMode === 'solar' && nextTarget.distUnits > 16 && propsRef.current.selectedId === 'earth') {
            propsRef.current.onSelectBody(null);
          }
          controls.target.lerp(anchor, 1 - Math.exp(-4.2 * rawDt));
          camera.position.copy(controls.target).addScaledVector(scratch.delta, nextTarget.distUnits);
          // Sync OrbitControls internal spherical state cleanly so damping never fights the tour
          const prevDamp = controls.enableDamping;
          controls.enableDamping = false;
          controls.update();
          controls.enableDamping = prevDamp;
        } else {
          // Nudge landing safely inside the destination tier so it never oscillates across a boundary
          const safeLandingU = THREE.MathUtils.clamp(nextU + dirSign * 0.007, 0.002, 0.998);
          const safeTarget = cosmicLogUToTarget(safeLandingU);
          const landingMode = safeTarget.mode === nextTarget.mode ? safeTarget.mode : nextTarget.mode;
          const landingDist = safeTarget.mode === nextTarget.mode ? safeTarget.distUnits : nextTarget.distUnits;
          const dirVec = { x: scratch.delta.x, y: scratch.delta.y, z: scratch.delta.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: landingMode,
            dirVec,
            targetStellarId: null,
            targetDistUnits: landingDist,
            preserveView: true,
          };
          resetLogZoomState(logZoomState);
          smoothSeekTargetDist = null;
          logZoomState.lastHandoffAt = now;
          logZoomState.cushionDurationMs = 620;
          inputController.clearOrbitZoomLog();
          handoffCooldownUntil = now + 560;
          propsRef.current.onCosmicTierHandoff?.(landingMode, landingDist, dirVec);
        }
      }
    }

    // Subtle dynamic FOV breathing during rapid zoom (48 -> 51.5 deg; paused across tier handoffs to avoid pop)
    if (!prefersReducedMotion && !warpState.active && now >= handoffCooldownUntil) {
      const fovBoost = THREE.MathUtils.clamp(appliedZoomRate * 1.15, 0, 3.5);
      const targetFov = 48 + fovBoost;
      const nextFov = THREE.MathUtils.damp(currentFov, targetFov, 5.2, rawDt);
      if (Math.abs(nextFov - currentFov) > 0.04) {
        currentFov = nextFov;
        camera.fov = currentFov;
        camera.updateProjectionMatrix();
      }
    }

    // Handle explicit Milky Way Zoom In / Zoom Out from Milky Way transitions
    if (mwZoomRequestRef.current && mwZoomRequestRef.current.nonce !== lastMwZoomHandled) {
      lastMwZoomHandled = mwZoomRequestRef.current.nonce;
      const kind = mwZoomRequestRef.current.kind;
      if (kind === 'core') {
        mwZoomDestPos.set(12, 24, 34);
      } else if (kind === 'disk') {
        mwZoomDestPos.copy(MILKY_WAY_CAM_POS);
      } else if (kind === 'halo') {
        mwZoomDestPos.set(95, 245, 380);
      } else {
        scratch.delta.copy(camera.position);
        if (scratch.delta.lengthSq() < 4) {
          scratch.delta.copy(MILKY_WAY_CAM_POS);
        }
        const curLen = scratch.delta.length();
        const nextLen =
          kind === 'out'
            ? Math.min(1380, Math.max(95, curLen * 1.72))
            : Math.max(16, curLen * 0.56);
        scratch.delta.normalize().multiplyScalar(nextLen);
        if (kind === 'out' && scratch.delta.y < nextLen * 0.36) {
          scratch.delta.y = nextLen * 0.42;
          scratch.delta.setLength(nextLen);
        }
        mwZoomDestPos.copy(scratch.delta);
      }
      mwZoomDestTarget.set(0, 0, 0);
      transitionRef.current = {
        active: true,
        targetId: null,
        toOverview: false,
        customPos: mwZoomDestPos,
        customTarget: mwZoomDestTarget,
      };
    }

    // Handle interactive Epoch Scrubber Handle jumps
    if (epochJumpRef.current && epochJumpRef.current.nonce !== lastEpochHandled) {
      lastEpochHandled = epochJumpRef.current.nonce;
      simJd = epochJumpRef.current.jd;
    }

    // Handle direct Present-Location -> Next-Location Deep-Space Transit Requests
    if (warpRequestRef.current.nonce !== lastWarpHandled) {
      lastWarpHandled = warpRequestRef.current.nonce;
      const req = warpRequestRef.current;
      warpState.active = true;
      warpState.fromStage = req.fromStage;
      warpState.toStage = req.toStage;
      warpState.progress = 0;
      trackedId = null;
      transitionRef.current.active = false;
      lastCamNear = -1;
      lastCamFar = -1;

      warpState.startPos.copy(camera.position);
      if (curCamMode === 'free') {
        camera.getWorldDirection(scratch.forward);
        warpState.startTarget.copy(camera.position).addScaledVector(scratch.forward, 45);
      } else {
        warpState.startTarget.copy(controls.target);
      }

      resolveStageAnchorAndCam(req.toStage, scratch.warpEndTarget, scratch.warpEndCam);
      scratch.warpDir.subVectors(scratch.warpEndCam, warpState.startPos);
      const chordLen = scratch.warpDir.length();
      warpState.duration = THREE.MathUtils.clamp(1.8 + chordLen / 420, 1.9, 4.2);

      if (chordLen > 1) {
        scratch.warpSide.crossVectors(scratch.warpDir, scratch.up);
        if (scratch.warpSide.lengthSq() < 1e-4) scratch.warpSide.set(1, 0, 0);
        else scratch.warpSide.normalize();
        const arcLift = Math.min(260, chordLen * 0.16);
        const arcSide = Math.min(220, chordLen * 0.14);
        warpState.ctrl1
          .copy(warpState.startPos)
          .addScaledVector(scratch.warpDir, 0.3)
          .addScaledVector(scratch.up, arcLift)
          .addScaledVector(scratch.warpSide, arcSide);
        warpState.ctrl2
          .copy(warpState.startPos)
          .addScaledVector(scratch.warpDir, 0.72)
          .addScaledVector(scratch.up, arcLift * 0.85)
          .addScaledVector(scratch.warpSide, -arcSide * 0.65);
      } else {
        warpState.ctrl1.copy(warpState.startPos);
        warpState.ctrl2.copy(scratch.warpEndCam);
      }

      if (req.fromStage === 'neighborhood' || req.toStage === 'neighborhood') {
        stellarAudio.playWarpWhoosh();
      }

      propsRef.current.onWarpProgress?.({
        active: true,
        progress: 0,
        fromStage: req.fromStage,
        toStage: req.toStage,
      });
    }

    // Execute Seamless Cosmic Ladder coordinate handoff BEFORE computing distances/frustum
    const pendingHandoff = seamlessHandoffRef.current;
    if (
      pendingHandoff.active &&
      pendingHandoff.toStage === curViewMode &&
      typeof pendingHandoff.targetDistUnits === 'number'
    ) {
      const targetDist = pendingHandoff.targetDistUnits;
      pendingHandoff.active = false;
      pendingHandoff.targetDistUnits = undefined;
      pendingHandoff.consumedStage = curViewMode;
      pendingHandoff.consumedAt = now;
      warpState.active = false;
      warpStreaksAssembly.warpStreaks.visible = false;
      nbFlyActive = false;
      nbFlyTargetKey = '';
      trackedId = null;
      trackedLocalBodyKey = null;
      smoothSeekTargetDist = null;
      attenuateLogZoomAcrossHandoff(logZoomState, now, 0.32, 620, 0.18);
      inputController.clearOrbitZoomLog();
      handoffCooldownUntil = now + 520;

      const prevDamping = controls.enableDamping;
      controls.enableDamping = false;
      handoffDirScratch.set(pendingHandoff.dirVec.x, pendingHandoff.dirVec.y, pendingHandoff.dirVec.z);
      if (handoffDirScratch.lengthSq() < 1e-6) handoffDirScratch.set(0.38, 0.36, 0.85);
      handoffDirScratch.normalize();

      // Anchor neighborhood -> milkyway zoom-out at exact Orion Spur (solar-galactic) world position!
      const anchor = handoffTargetZero.set(0, 0, 0);
      if (curViewMode === 'solar') {
        anchor.copy(solarGroup.position);
      } else if (curViewMode === 'milkyway' && targetDist < 90) {
        ensureMilkyWayStage();
        getBodyWorldPos('solar-galactic', anchor);
      }
      controls.target.copy(anchor);
      camera.position.copy(anchor).addScaledVector(handoffDirScratch, targetDist);
      if (curViewMode === 'solar') {
        showNbInSolarLatched = targetDist >= 285;
      }
      if (curCamMode === 'orbit') {
        controls.update();
      } else {
        // When exiting Neighborhood into Milky Way in ship/free mode, keep flying outward from the Orion Spur Gate!
        if (curViewMode === 'milkyway' && targetDist < 90) {
          scratch.delta.copy(camera.position).addScaledVector(handoffDirScratch, 20);
          camera.lookAt(scratch.delta);
        } else {
          camera.lookAt(anchor);
        }
        inputController.syncLookAnglesFromCamera();
      }
      controls.enableDamping = prevDamping;
      // Reset previous distance trackers so the very next frame never sees a spurious jump delta
      prevSolarCamDist = 0;
      prevNbCamDist = 0;
      prevLadderCamDist = 0;
      lastCamNear = -1;
      lastCamFar = -1;
    } else if (
      pendingHandoff.active &&
      ((curViewMode === 'neighborhood' && pendingHandoff.toStage === 'neighborhood') ||
        (curViewMode === 'solar' && pendingHandoff.toStage === 'solar'))
    ) {
      pendingHandoff.active = false;
      pendingHandoff.consumedStage = curViewMode;
      pendingHandoff.consumedAt = now;
      smoothSeekTargetDist = null;
      warpState.active = false;
      warpStreaksAssembly.warpStreaks.visible = false;
      nbFlyActive = false;
      nbFlyTargetKey = '';
      trackedId = null;
      trackedLocalBodyKey = null;

      if (pendingHandoff.preserveView) {
        attenuateLogZoomAcrossHandoff(logZoomState, now, 0.58, 420, 0.36);
        handoffCooldownUntil = now + 180;
      } else {
        resetLogZoomState(logZoomState);
        logZoomState.lastHandoffAt = now;
        logZoomState.cushionDurationMs = 420;
        inputController.clearOrbitZoomLog();
        handoffCooldownUntil = now + 600;
      }

      const prevDamping = controls.enableDamping;
      controls.enableDamping = false;

      if (pendingHandoff.preserveView) {
        if (curViewMode === 'neighborhood') {
          camera.position.sub(solarGroup.position).divideScalar(SOLAR_TO_NB_SCALE);
          controls.target.sub(solarGroup.position).divideScalar(SOLAR_TO_NB_SCALE);
          // Only clamp extreme outliers; allow smooth momentum past the handoff threshold without snapping backwards
          const nbEntryLy = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD / SOLAR_TO_NB_SCALE;
          const minNb = NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * 0.92;
          const maxNb = nbEntryLy * 1.25;
          const nbDist = camera.position.length();
          if (!Number.isFinite(nbDist) || nbDist < minNb || nbDist > maxNb) {
            handoffDirScratch.set(
              pendingHandoff.dirVec.x,
              pendingHandoff.dirVec.y,
              pendingHandoff.dirVec.z
            );
            if (handoffDirScratch.lengthSq() < 1e-6) handoffDirScratch.set(0.38, 0.34, 0.86);
            handoffDirScratch.normalize();
            const safeDist = Number.isFinite(nbDist)
              ? THREE.MathUtils.clamp(
                  nbDist,
                  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * 1.02,
                  nbEntryLy * 1.12
                )
              : nbEntryLy;
            camera.position.copy(handoffDirScratch).multiplyScalar(safeDist);
          }
          if (controls.target.length() > 1.2) {
            controls.target.set(0, 0, 0);
          }
          controls.minDistance = 0.05;
          controls.maxDistance = 2600;
        } else {
          camera.position.multiplyScalar(SOLAR_TO_NB_SCALE).add(solarGroup.position);
          controls.target.multiplyScalar(SOLAR_TO_NB_SCALE).add(solarGroup.position);
          const distBack = camera.position.distanceTo(solarGroup.position);
          const solarReturnMax = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD - 20;
          const solarReturnSafeMax =
            NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * SOLAR_TO_NB_SCALE + 20;
          if (!Number.isFinite(distBack) || distBack < 500 || distBack > solarReturnMax) {
            handoffDirScratch.set(
              pendingHandoff.dirVec.x,
              pendingHandoff.dirVec.y,
              pendingHandoff.dirVec.z
            );
            if (handoffDirScratch.lengthSq() < 1e-6) handoffDirScratch.set(0.38, 0.34, 0.86);
            handoffDirScratch.normalize();
            const safeBack = Number.isFinite(distBack)
              ? THREE.MathUtils.clamp(distBack, 540, solarReturnSafeMax)
              : NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * SOLAR_TO_NB_SCALE;
            camera.position.copy(solarGroup.position).addScaledVector(handoffDirScratch, safeBack);
          }
          showNbInSolarLatched = computeShowNbInSolarHysteresis(
            camera.position.distanceTo(solarGroup.position),
            showNbInSolarLatched,
            curViewMode,
            warpState.active
          );
          controls.minDistance = 0.45;
          controls.maxDistance = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.18;
        }
        if (curCamMode === 'orbit') {
          controls.update();
        }
      } else {
        transitionRef.current.protectUntil = now + 80;
        handoffDirScratch.set(
          pendingHandoff.dirVec.x,
          pendingHandoff.dirVec.y,
          pendingHandoff.dirVec.z
        );
        if (handoffDirScratch.lengthSq() < 1e-6) {
          handoffDirScratch.set(0.38, 0.34, 0.86);
        }
        handoffDirScratch.normalize();

        if (curViewMode === 'neighborhood') {
          if (pendingHandoff.targetStellarId) {
            camera.position.copy(handoffDirScratch).multiplyScalar(7.2);
            controls.target.set(0, 0, 0);
            if (curCamMode === 'free') {
              camera.lookAt(0, 0, 0);
              inputController.syncLookAnglesFromCamera();
            } else {
              controls.update();
            }
            transitionRef.current.active = true;
            transitionRef.current.targetId = null;
            transitionRef.current.stellarTargetId = pendingHandoff.targetStellarId;
            transitionRef.current.localBodyTargetId = null;
            transitionRef.current.toOverview = false;
            transitionRef.current.customTarget = null;
            transitionRef.current.customPos = null;
          } else {
            camera.position.copy(NEIGHBORHOOD_OVERVIEW_CAM_POS);
            controls.target.copy(NEIGHBORHOOD_OVERVIEW_TARGET);
            if (curCamMode === 'free') {
              camera.lookAt(NEIGHBORHOOD_OVERVIEW_TARGET);
              inputController.syncLookAnglesFromCamera();
            } else {
              controls.update();
            }
            transitionRef.current.active = false;
          }
        } else {
          camera.position.copy(solarGroup.position).addScaledVector(handoffDirScratch, 240);
          controls.target.copy(solarGroup.position);
          if (curCamMode === 'free') {
            camera.lookAt(solarGroup.position);
            inputController.syncLookAnglesFromCamera();
          } else {
            controls.update();
          }
          handoffTargetZero.copy(solarGroup.position);
          handoffCamEndPos.copy(solarGroup.position).addScaledVector(handoffDirScratch, 185);
          transitionRef.current.active = true;
          transitionRef.current.targetId = null;
          transitionRef.current.stellarTargetId = null;
          transitionRef.current.localBodyTargetId = null;
          transitionRef.current.toOverview = false;
          transitionRef.current.customTarget = handoffTargetZero;
          transitionRef.current.customPos = handoffCamEndPos;
        }
      }
      controls.enableDamping = prevDamping;
      prevSolarCamDist = camera.position.distanceTo(solarGroup.position);
      prevNbCamDist = camera.position.length();
      // Force fresh frustum update immediately below for the newly scaled camera coordinates
      lastCamNear = -1;
      lastCamFar = -1;
    }

    const isNeighborhood = curViewMode === 'neighborhood';
    const isGalaxy = curViewMode === 'milkyway';
    const isExtragalactic = isExtragalacticView(curViewMode);
    const isTon618 = curViewMode === 'ton618';
    const isExoticHero = isExoticView(curViewMode);
    const isDeepSpace = isDeepSpaceView(curViewMode);
    const isWarping = warpState.active;
    const camDistOrigin = camera.position.length();
    const solarCamDistSun = handoffDirScratch.subVectors(camera.position, solarGroup.position).length();
    showNbInSolarLatched = computeShowNbInSolarHysteresis(
      solarCamDistSun,
      showNbInSolarLatched,
      curViewMode,
      isWarping
    );
    const showNbInSolar = showNbInSolarLatched;

    // Calm, proportional radial zoomSpeed curve + surface clearance across Solar System -> Heliosphere -> Neighborhood
    if (curCamMode === 'orbit') {
      if (curViewMode === 'solar') {
        controls.maxDistance = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.18;
        const bodySpec =
          curSelected && curSelected in CELESTIAL_BODIES
            ? CELESTIAL_BODIES[curSelected as keyof typeof CELESTIAL_BODIES]
            : null;
        if (curSelected === 'sun' || (!curSelected && controls.target.distanceTo(solarGroup.position) < 6.5)) {
          controls.minDistance = CELESTIAL_BODIES.sun.sceneRadius * 1.65;
        } else if (bodySpec) {
          controls.minDistance = Math.max(0.6, bodySpec.sceneRadius * 1.55);
        } else {
          controls.minDistance = 0.45;
        }
        controls.zoomSpeed = computeLogDistanceVelocityScale(
          solarCamDistSun,
          'solar',
          zoomScaleOpts
        );
      } else if (isNeighborhood) {
        controls.minDistance = 0.05;
        controls.maxDistance = 2600;
        if (propsRef.current.selectedLocalBodyId) {
          controls.zoomSpeed = computeLogDistanceVelocityScale(camDistOrigin, 'neighborhood', {
            hasLocalBody: true,
          });
        } else if (
          propsRef.current.selectedStellarId &&
          propsRef.current.selectedStellarId !== 'sol' &&
          getNeighborhoodStage()?.byId[propsRef.current.selectedStellarId]
        ) {
          const selAsm = getNeighborhoodStage()!.byId[propsRef.current.selectedStellarId];
          selAsm.root.getWorldPosition(nbWorldMemberScratch);
          const distCluster = camera.position.distanceTo(nbWorldMemberScratch);
          controls.zoomSpeed = computeLogDistanceVelocityScale(distCluster, 'neighborhood', {
            hasNonSolStellar: true,
          });
        } else {
          controls.zoomSpeed = computeLogDistanceVelocityScale(camDistOrigin, 'neighborhood');
        }
      } else if (isExtragalactic) {
        controls.minDistance =
          curViewMode === 'localgroup'
            ? 8
            : curViewMode === 'virgo'
              ? 9
              : curViewMode === 'supercluster'
                ? 10
                : curViewMode === 'cosmicweb'
                  ? 11
                  : 12;
        controls.maxDistance =
          curViewMode === 'localgroup'
            ? 365
            : curViewMode === 'virgo'
              ? 385
              : curViewMode === 'supercluster'
                ? 430
                : curViewMode === 'cosmicweb'
                  ? 460
                  : 580;
        controls.zoomSpeed = computeLogDistanceVelocityScale(camDistOrigin, curViewMode);
      } else {
        controls.minDistance = isGalaxy ? (curSelected === 'solar-galactic' ? 7.5 : 14) : 0.45;
        controls.maxDistance = isGalaxy ? 680 : 4200;
        controls.zoomSpeed = computeLogDistanceVelocityScale(camDistOrigin, curViewMode);
      }
    }
    const syncCameraFrustumForFrame = () => {
      const liveWarpActive = warpState.active;
      const liveCamDistOrigin = camera.position.length();
      const liveSolarDistSun = handoffDirScratch
        .subVectors(camera.position, solarGroup.position)
        .length();
      showNbInSolarLatched = computeShowNbInSolarHysteresis(
        liveSolarDistSun,
        showNbInSolarLatched,
        curViewMode,
        liveWarpActive
      );
      const liveFocusDist =
        curCamMode === 'orbit'
          ? Math.max(0.1, camera.position.distanceTo(controls.target))
          : Math.max(1.0, isNeighborhood ? liveCamDistOrigin : liveSolarDistSun);
      let liveNearestSolidDist = Number.POSITIVE_INFINITY;
      if (curViewMode === 'solar') {
        liveNearestSolidDist = Math.max(
          0.05,
          liveSolarDistSun - CELESTIAL_BODIES.sun.sceneRadius * 1.5
        );
        for (const id of PLANET_ORDER) {
          const pl = planets[id];
          if (!pl?.root) continue;
          pl.root.getWorldPosition(scratch.vec);
          const r = CELESTIAL_BODIES[id]?.sceneRadius ?? 1.0;
          const pad = id === 'saturn' ? r * 2.6 : r * 1.4;
          const d = camera.position.distanceTo(scratch.vec) - pad;
          if (d < liveNearestSolidDist) liveNearestSolidDist = d;
        }
        if (spacecraft.voyager1?.root) {
          spacecraft.voyager1.root.getWorldPosition(scratch.vec);
          const dv = camera.position.distanceTo(scratch.vec) - 3.5;
          if (dv < liveNearestSolidDist) liveNearestSolidDist = dv;
        }
        liveNearestSolidDist = Math.max(0.05, liveNearestSolidDist);
      } else if (isNeighborhood) {
        liveNearestSolidDist = Math.min(liveCamDistOrigin, liveFocusDist);
        const shipInNb = Boolean(propsRef.current.spaceship?.active) && curCamMode === 'free';
        const activeNb = getNeighborhoodStage();
        if (activeNb) {
          const sizeMult = Math.max(0.5, nbControls.starSize);
          for (let i = 0; i < activeNb.assemblies.length; i++) {
            const asm = activeNb.assemblies[i];
            if (!asm.root.visible) continue;
            asm.root.getWorldPosition(scratch.vec);
            const effR = Math.max(0.008, asm.primaryMesh?.scale.x || asm.baseVisualRadius * sizeMult);
            const pad = shipInNb ? effR * 1.15 : Math.max(0.08, effR * 2.4);
            const d = camera.position.distanceTo(scratch.vec) - pad;
            if (d < liveNearestSolidDist) liveNearestSolidDist = d;
            // When flying close to a small star, keep near plane tight enough to frame the scaled-down hull
            if (shipInNb && d < effR * 8.0) {
              const hullNearFloor = Math.max(0.001, effR * 0.08);
              if (hullNearFloor < liveNearestSolidDist) liveNearestSolidDist = hullNearFloor;
            }
          }
        }
        liveNearestSolidDist = Math.max(shipInNb ? 0.001 : 0.03, liveNearestSolidDist);
      } else {
        liveNearestSolidDist = Math.max(0.1, liveFocusDist);
      }
      const tourWarpFactor = activeTour?.playing
        ? activeTour.speed >= 2
          ? 0.9
          : activeTour.speed >= 1
            ? 0.72
            : 0.55
        : 0;
      const seekWarpFactor = smoothSeekTargetDist !== null ? 0.85 : 0;
      const flyWarpFactor = isNeighborhood ? 0 : nbFlyActive ? 0.7 : transitionRef.current.active ? 0.45 : 0;
      const zoomRateWarpFactor = THREE.MathUtils.clamp((appliedZoomRate - 0.8) / 2.2, 0, 0.9);
      const cosmicScaleWarpFactor = Math.max(
        tourWarpFactor,
        seekWarpFactor,
        flyWarpFactor,
        zoomRateWarpFactor
      );
      const nextFrustum = computeDynamicCameraFrustum({
        viewMode: curViewMode,
        isWarping: liveWarpActive,
        warpProgress: liveWarpActive ? warpState.progress : undefined,
        cosmicScaleWarpFactor,
        showNbInSolar: curViewMode === 'solar' && !liveWarpActive && showNbInSolarLatched,
        camDistOrigin: liveCamDistOrigin,
        solarCamDistSun: liveSolarDistSun,
        focusDist: liveFocusDist,
        nearestSolidDist: liveNearestSolidDist,
        hasCloseSelection:
          curViewMode === 'solar' && curSelected !== null && curSelected !== 'sun',
        spaceshipActive: Boolean(propsRef.current.spaceship?.active) && curCamMode === 'free',
      });
      const isRapidTransit =
        liveWarpActive ||
        cosmicScaleWarpFactor > 0.35 ||
        transitionRef.current.active ||
        smoothSeekTargetDist !== null ||
        Boolean(activeTour?.playing) ||
        nbFlyActive;
      const deadband =
        liveWarpActive || cosmicScaleWarpFactor > 0.45
          ? 0.004
          : isRapidTransit
            ? 0.012
            : 0.08;
      const curCamNear = lastCamNear < 0 ? -1 : camera.near;
      const curCamFar = lastCamFar < 0 ? -1 : camera.far;
      if (shouldUpdateCameraFrustum(curCamNear, curCamFar, nextFrustum, deadband)) {
        lastCamNear = nextFrustum.near;
        lastCamFar = nextFrustum.far;
        camera.near = nextFrustum.near;
        camera.far = nextFrustum.far;
        camera.updateProjectionMatrix();
      }
    };
    syncCameraFrustumForFrame();

    // Lazy stage initialization only when deep-space / neighborhood / galactic stages become active
    const needsNeighborhoodStage =
      isNeighborhood ||
      showNbInSolar ||
      (isWarping && (warpState.fromStage === 'neighborhood' || warpState.toStage === 'neighborhood'));
    const nbStage = needsNeighborhoodStage ? ensureNeighborhoodStage() : getNeighborhoodStage();

    const needsMilkyWayStage =
      isGalaxy ||
      isDeepSpace ||
      (isWarping && !isNeighborhood && !isExtragalactic && warpState.toStage !== 'neighborhood' && !isExtragalacticView(warpState.toStage));
    const mwStage = needsMilkyWayStage ? ensureMilkyWayStage() : getMilkyWayStage();

    const needsExtragalacticStage = isExtragalactic;
    const egStage = needsExtragalacticStage ? ensureExtragalacticStage() : getExtragalacticStage();

    const needsTon618Stage =
      isTon618 ||
      (isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')) ||
      (isGalaxy && camDistOrigin > 185);
    const t6Stage = needsTon618Stage ? ensureTon618Stage() : getTon618Stage();

    const warpOutSolar =
      isWarping && warpState.fromStage === 'solar' && warpState.progress < 0.45;
    const warpInSolar =
      isWarping && warpState.toStage === 'solar' && warpState.progress > 0.55;
    const showSolarInWarp = warpOutSolar || warpInSolar;
    solarGroup.visible =
      (!isNeighborhood && !isGalaxy && !isExtragalactic && !isDeepSpace && !isWarping) || showSolarInWarp;
    if (warpOutSolar) {
      const shrinkT = Math.min(1, warpState.progress / 0.42);
      const s = THREE.MathUtils.lerp(1.0, 0.03, shrinkT * shrinkT * (3 - 2 * shrinkT));
      solarGroup.scale.setScalar(s);
    } else if (warpInSolar) {
      const growT = Math.max(0, Math.min(1, (warpState.progress - 0.58) / 0.42));
      const s = THREE.MathUtils.lerp(0.03, 1.0, growT * growT * (3 - 2 * growT));
      solarGroup.scale.setScalar(s);
    } else {
      solarGroup.scale.setScalar(1);
    }
    helicalGroup.visible = solarGroup.visible && curHelical;
    if (!solarGroup.visible || curViewMode !== 'solar' || isWarping) {
      solarSkyBridge.root.visible = false;
    }

    if (nbStage) {
      if (isNeighborhood) {
        nbStage.setLightsEnabled(true);
        nbStage.root.visible = true;
        nbStage.root.scale.setScalar(1);
        nbStage.root.position.set(0, 0, 0);
      } else if (showNbInSolar) {
        nbStage.setLightsEnabled(false);
        nbStage.root.visible = true;
        nbStage.root.scale.setScalar(SOLAR_TO_NB_SCALE);
        nbStage.root.position.copy(solarGroup.position);
      } else if (
        isWarping &&
        ((warpState.fromStage === 'neighborhood' && warpState.progress < 0.75) ||
          (warpState.toStage === 'neighborhood' && warpState.progress > 0.25))
      ) {
        nbStage.setLightsEnabled(true);
        nbStage.root.visible = true;
        nbStage.root.scale.setScalar(1);
        nbStage.root.position.set(0, 0, 0);
      } else {
        nbStage.setLightsEnabled(false);
        nbStage.root.visible = false;
      }
    }

    // (Seamless Solar <-> Neighborhood handoff now executes atomically before frustum calculation above)

    // Scientifically accurate backdrop gating:
    // Individual Milky Way / J2000 stars exist ONLY inside the galaxy;
    // nebulaDome crossfades smoothly into the extragalactic deep-field sky outside the disk
    // (and stays hidden only outside the Observable Universe CMB horizon).
    starfield.points.visible = !isExtragalactic;
    if (!starfield.points.visible) starfield.warpLines.visible = false;
    nebulaDome.mesh.visible = curViewMode !== 'universe';

    if (mwStage) {
      mwStage.milkyWay.root.visible =
        (isGalaxy || isDeepSpace || (isWarping && !isNeighborhood && warpState.toStage !== 'neighborhood' && warpState.fromStage !== 'neighborhood')) &&
        !showSolarInWarp;
      for (const eId of EXOTIC_ORDER) {
        const ex = mwStage.exoticAssemblies[eId];
        ex.heroRoot.visible =
          curViewMode === eId ||
          (isWarping && (warpState.fromStage === eId || warpState.toStage === eId));
        ex.transitBridge.visible = false;
      }
    }

    if (t6Stage) {
      t6Stage.ton618.root.visible =
        isTon618 ||
        (isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618'));
      t6Stage.ton618.intergalacticBridge.visible = false;
    }

    if (egStage) {
      egStage.root.visible = isExtragalactic && !isWarping;
    }

    const fogObj = scene.fog as THREE.FogExp2 | null;
    if (fogObj) {
      if (isNeighborhood || isExtragalactic) {
        fogObj.density = 0.000002;
      } else if (isDeepSpace || isGalaxy || isWarping) {
        fogObj.density = 0.000012;
      } else if (showNbInSolar) {
        const fogFade = THREE.MathUtils.smoothstep(solarCamDistSun, 260, 680);
        fogObj.density = THREE.MathUtils.lerp(0.00018, 0.0000008, fogFade);
      } else {
        fogObj.density = 0.00018;
      }
    }

    constellationsOpacity = THREE.MathUtils.damp(
      constellationsOpacity,
      isGalaxy && !isWarping && constellVis ? 1.0 : 0.0,
      9,
      rawDt
    );
    if (mwStage) {
      mwStage.constellations.updateConstellations(
        constellationsOpacity,
        ambientTime,
        themeIntensity,
        renderer.getPixelRatio()
      );
    }

    if (curHelical !== prevHelical) {
      prevHelical = curHelical;
      if (!curHelical) {
        helicalShiftBack.copy(solarGroup.position);
        solarGroup.position.set(0, 0, 0);
        controls.target.sub(helicalShiftBack);
        camera.position.sub(helicalShiftBack);
        helicalInitialized = false;
      } else {
        helicalInitialized = false;
        pushHelicalSample();
      }
    }

    if (syncLiveRequestedRef.current !== lastSyncHandled) {
      lastSyncHandled = syncLiveRequestedRef.current;
      simJd = dateToJulianDate(new Date());
    }

    const dtSim = playing && !prefersReducedMotion ? rawDt : 0;
    if (dtSim > 0) {
      simJd += speedDays * dtSim;
      elapsedVisual += dtSim;
    }

    if (trackedId && trackedId === curSelected) {
      getBodyWorldPos(trackedId, scratch.prevFocus);
    }
    if (
      isNeighborhood &&
      nbStage &&
      propsRef.current.selectedStellarId &&
      propsRef.current.selectedLocalBodyId &&
      trackedLocalBodyKey === `${propsRef.current.selectedStellarId}:${propsRef.current.selectedLocalBodyId}`
    ) {
      nbStage.getLocalMemberWorldPos(
        propsRef.current.selectedStellarId,
        propsRef.current.selectedLocalBodyId,
        nbWorldPrevMemberScratch
      );
    }

    let curGalState: GalacticState;
    if (isNeighborhood && nbStage) {
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);
      const eqCam = eclipticToIcrsVec3(camera.position.x, camera.position.y, camera.position.z);
      nbLocalCamScratch.set(eqCam.x, eqCam.y, eqCam.z);
      nbStage.update(
        dtSim,
        rawDt,
        ambientTime,
        nbLocalCamScratch,
        nbControls,
        propsRef.current.selectedStellarId,
        hoveredStellarId,
        1.0,
        hoveredCloudId,
        propsRef.current.selectedLocalBodyId,
        hoveredLocalBodyId
      );
      // Keep background starfield centered on camera at large distances (prevent dome edge clip & parallax shimmer)
      scratch.starAnchorPos.copy(camera.position);
      nebulaDome.mesh.position.copy(camera.position);
    } else if (isExtragalactic && egStage) {
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);
      egStage.update(
        rawDt,
        ambientTime,
        curViewMode as ExtragalacticTier,
        propsRef.current.selectedExtragalacticId ?? null,
        hoveredExtragalacticId,
        orbitsVis,
        renderer.getPixelRatio(),
        propsRef.current.cosmicWebSettings,
        prefersReducedMotion
      );
      scratch.starAnchorPos.copy(camera.position);
      nebulaDome.mesh.position.copy(camera.position);
    } else if ((isGalaxy || isDeepSpace || isWarping) && mwStage) {
      if (nbStage && nbStage.root.visible) {
        nbStage.update(
          dtSim,
          rawDt,
          ambientTime,
          camera.position,
          nbControls,
          propsRef.current.selectedStellarId,
          hoveredStellarId
        );
      }
      if (dtSim > 0) {
        const galRate = 0.045 + Math.min(0.38, Math.log10(Math.max(1, speedDays * 24 + 1)) * 0.065);
        galacticPhaseRad += galRate * dtSim;
        galacticTimeMyr += (galRate * dtSim * 225) / (Math.PI * 2);
      }
      mwStage.milkyWay.apexArrow.visible = vectorsVis;
      mwStage.milkyWay.updateGalacticMotion(galacticPhaseRad, elapsedVisual);
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);

      for (const eId of EXOTIC_ORDER) {
        latestExoticStates[eId] = mwStage.exoticAssemblies[eId].update(
          simJd,
          galacticTimeMyr,
          dtSim,
          speedDays,
          ambientTime,
          themeIntensity,
          renderer.getPixelRatio(),
          camera.position,
          orbitsVis,
          vectorsVis,
          hoveredId === eId,
          curSelected === eId,
          curViewMode === eId ||
            (isWarping && (warpState.fromStage === eId || warpState.toStage === eId)),
          rawDt
        );
      }

      if (t6Stage && t6Stage.ton618.root.visible) {
        const warpBoost =
          isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')
            ? Math.sin(Math.PI * warpState.progress)
            : 0;
        t6Stage.ton618.updateTon618(
          dtSim,
          ambientTime,
          themeIntensity,
          renderer.getPixelRatio(),
          camera.position,
          warpBoost
        );
      }

      if (isWarping) {
        scratch.starAnchorPos.copy(camera.position);
        nebulaDome.mesh.position.copy(camera.position);
      } else if (isTon618) {
        scratch.starAnchorPos.copy(TON618_WORLD_POS);
        nebulaDome.mesh.position.copy(camera.position);
      } else if (isExoticHero) {
        const heroPos = getExoticHeroStageSpec(curViewMode).stagePos;
        scratch.starAnchorPos.copy(heroPos);
        nebulaDome.mesh.position.copy(camera.position);
      } else {
        scratch.starAnchorPos.copy(MILKY_WAY_TARGET);
        nebulaDome.mesh.position.copy(camera.position);
      }
    } else {
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);

      if (curHelical && dtSim > 0) {
        const apexStep = 6.5 * dtSim;
        scratch.delta.copy(HELICAL_APEX_DIR).multiplyScalar(apexStep);
        solarGroup.position.add(scratch.delta);
        scratch.starAnchorPos.copy(solarGroup.position);
        nebulaDome.mesh.position.copy(camera.position);
        if (curCamMode === 'orbit' && !curSelected) {
          controls.target.add(scratch.delta);
          camera.position.add(scratch.delta);
        }
        helicalSampleAccum += rawDt;
        if (helicalSampleAccum >= 0.045) {
          helicalSampleAccum = 0;
          pushHelicalSample();
        }
      } else {
        scratch.starAnchorPos.copy(solarGroup.position);
        nebulaDome.mesh.position.copy(camera.position);
      }

      const solarCrossfadeT = THREE.MathUtils.smoothstep(
        solarCamDistSun,
        SOLAR_BRIDGE_FADE_START,
        SOLAR_BRIDGE_FADE_END
      );
      const solarDetailAlpha = isWarping ? 1.0 : 1.0 - solarCrossfadeT;
      // Dissolve outer flare shells gracefully before Sol crossfade, then crossfade Sun (renderOrder=2) over Sol (renderOrder=1)
      const sunHaloFade = isWarping
        ? 1.0
        : 1.0 - THREE.MathUtils.smoothstep(solarCamDistSun, 420, 620);
      const solarSunAlpha = isWarping
        ? 1.0
        : 1.0 - THREE.MathUtils.smoothstep(solarCamDistSun, 580, 690);

      // Solar photosphere, corona pulse, prominence motion & randomized flare ribbons (skip shader updates when faded out)
      sun.root.visible = solarSunAlpha > 0.008 || sunHaloFade > 0.008;
      if (sun.root.visible) {
        sun.photosphereMaterial.depthWrite = solarSunAlpha >= 0.99;
        sun.photosphereMaterial.uniforms.uTime.value = elapsedVisual;
        sun.photosphereMaterial.uniforms.uAlpha.value = solarSunAlpha;
        sun.chromoMaterial.uniforms.uIntensity.value = 0.92 * sunHaloFade;
        sun.coronaMaterial.uniforms.uTime.value = elapsedVisual;
        sun.coronaMaterial.uniforms.uIntensity.value =
          (0.48 + Math.sin(elapsedVisual * 1.4) * 0.07) * sunHaloFade;
        sun.prominenceMaterial.uniforms.uTime.value = elapsedVisual;
        sun.prominenceMaterial.uniforms.uAlpha.value = sunHaloFade;
        sun.prominenceGroup.rotation.y = elapsedVisual * 0.045;
        solarFlaresOpacity = THREE.MathUtils.damp(
          solarFlaresOpacity,
          flaresVis ? 1.0 : 0.0,
          9,
          rawDt
        );
        solarFlares.updateSolarFlares(
          dtSim > 0 ? rawDt : 0,
          solarFlaresOpacity * sunHaloFade,
          themeIntensity,
          renderer.getPixelRatio()
        );
        const sunReticleMat = sun.selectionRing.material as THREE.LineBasicMaterial;
        sunReticleMat.opacity =
          THREE.MathUtils.damp(
            sunReticleMat.opacity,
            curSelected === 'sun' || hoveredId === 'sun' ? 0.85 : 0.0,
            10,
            rawDt
          ) * sunHaloFade;
      }

      // Solar wind is an invisible ultra-tenuous ionized plasma (~5 protons/cm^3 at 1 AU); disable decorative dot particles
      solarWind.points.visible = false;

      // Belts & Ecliptic
      eclipticGrid.visible = guidesVis && orbitsVis && solarDetailAlpha > 0.02;
      for (let i = 0; i < eclipticGrid.children.length; i++) {
        const lineObj = eclipticGrid.children[i] as THREE.Line;
        const lineMat = lineObj.material as THREE.LineBasicMaterial;
        lineMat.opacity = (i < eclipticGrid.children.length - 1 ? 0.05 : 0.06) * solarDetailAlpha;
      }
      asteroidBelt.visible = beltsVis && solarDetailAlpha > 0.14;
      kuiperBelt.visible = beltsVis && solarDetailAlpha > 0.14;
      if (dtSim > 0 && beltsVis && solarDetailAlpha > 0.14) {
        const beltDrift = Math.min(0.4, speedDays * dtSim * 0.0008);
        // Rotate unified belt groups so GLB buckets, sparks, and collision physics stay aligned
        asteroidBelt.rotation.y -= beltDrift * 0.92;
        kuiperBelt.rotation.y -= beltDrift * 0.14;
      }
      // Planets, Belts, Grid & Comet scale sync run FIRST so belt collision obstacles are always fresh (zero frame-1 lag)
      const curScaleMode = propsRef.current.scaleMode ?? 'true-1to1';
      const curEphemerisFrame = propsRef.current.ephemerisFrame ?? 'heliocentric';
      const { sunOffsetAU } = syncSolarEphemerisFrame({
        syncState: ephemerisSyncState,
        simJd,
        scaleMode: curScaleMode,
        ephemerisFrame: curEphemerisFrame,
        planets,
        asteroidBelt,
        kuiperBelt,
        asteroidBeltPhysics,
        kuiperBeltPhysics,
        eclipticGrid,
        cometOrbitLine: comet.orbitLine,
        latestStates,
        massInputs,
        planetMassWeights: PLANET_MASS_WEIGHTS,
      });

      if (asteroidBelt.visible || kuiperBelt.visible) {
        const activeShipForBelt = propsRef.current.spaceship;
        const shipInSolar = Boolean(activeShipForBelt?.active) && curCamMode === 'free';
        const beltFraming = computeShipFramingMetrics(
          camera.near,
          activeShipForBelt?.view ?? 'chase'
        );
        if (shipInSolar) {
          camera.getWorldDirection(scratch.forward);
          shipSolarPosScratch
            .copy(camera.position)
            .addScaledVector(scratch.forward, beltFraming.forwardDist)
            .sub(solarGroup.position);
        }
        const shipBeltRadius = Math.max(0.42, beltFraming.noseHalfLen * 1.35);
        const fillBeltObstacles = (rotY: number, invScale: number, restitution: number) => {
          beltObstaclesActive.length = 0;
          const bCos = Math.cos(-rotY);
          const bSin = Math.sin(-rotY);
          let countIdx = 0;
          // Sun hard elastic boundary so inward-scattered rocks bounce off the photosphere instead of tunneling through
          const sunSlot = beltObstaclePool[countIdx++];
          sunSlot.x = (sun.root.position.x * bCos + sun.root.position.z * bSin) * invScale;
          sunSlot.y = sun.root.position.y * invScale;
          sunSlot.z = (-sun.root.position.x * bSin + sun.root.position.z * bCos) * invScale;
          sunSlot.radius = computeEffectiveSolarBodyRadius(CELESTIAL_BODIES.sun.sceneRadius, sun.root.scale.x || 1) * invScale;
          sunSlot.restitution = restitution;
          beltObstaclesActive.push(sunSlot);

          for (const pId of PLANET_ORDER) {
            const stP = latestStates[pId];
            const pData = CELESTIAL_BODIES[pId];
            const pAsmBelt = planets[pId];
            if (!stP || !pData) continue;
            const slot = beltObstaclePool[countIdx++];
            slot.x = (stP.sceneX * bCos + stP.sceneZ * bSin) * invScale;
            slot.y = stP.sceneY * invScale;
            slot.z = (-stP.sceneX * bSin + stP.sceneZ * bCos) * invScale;
            slot.radius =
              computeEffectiveSolarBodyRadius(pData.sceneRadius, pAsmBelt?.root.scale.x || 1) *
              invScale;
            slot.restitution = restitution;
            beltObstaclesActive.push(slot);
          }
          return beltObstaclesActive;
        };
        if (asteroidBelt.visible) {
          const obs = fillBeltObstacles(
            asteroidBelt.rotation.y,
            1 / Math.max(0.05, asteroidBelt.scale.x || 1),
            0.78
          );
          const impacts = asteroidBeltPhysics.step({
            dt: rawDt,
            shipActive: shipInSolar,
            shipSolarPos: shipSolarPosScratch,
            shipSolarVel: inputController.freeVelocity,
            outShipRecoil: asteroidRecoilScratch,
            shipRadius: shipBeltRadius,
            obstacles: obs,
          });
          if (impacts > 0 && shipInSolar) {
            inputController.freeVelocity.add(asteroidRecoilScratch);
          }
        }
        if (kuiperBelt.visible) {
          const obs = fillBeltObstacles(
            kuiperBelt.rotation.y,
            1 / Math.max(0.05, kuiperBelt.scale.x || 1),
            0.82
          );
          const kImpacts = kuiperBeltPhysics.step({
            dt: rawDt,
            shipActive: shipInSolar,
            shipSolarPos: shipSolarPosScratch,
            shipSolarVel: inputController.freeVelocity,
            outShipRecoil: asteroidRecoilScratch,
            shipRadius: shipBeltRadius,
            obstacles: obs,
          });
          if (kImpacts > 0 && shipInSolar) {
            inputController.freeVelocity.add(asteroidRecoilScratch);
          }
        }
      }

      // Smoothly converge Solar System Barycenter wobble to (0,0,0) before Sun->Sol crossfade
      latestBarycenter = computeSolarBarycenterOffset(latestStates);
      const baryFade = 1.0 - THREE.MathUtils.smoothstep(solarCamDistSun, 260, 440);
      if (curEphemerisFrame === 'ssb' && sunOffsetAU) {
        const mappedSun =
          curScaleMode === 'true-1to1'
            ? eclipticAuToTrueScalePosition(sunOffsetAU.x, sunOffsetAU.y, sunOffsetAU.z)
            : eclipticAuToScenePosition(sunOffsetAU.x, sunOffsetAU.y, sunOffsetAU.z);
        sun.root.position.set(
          mappedSun.sceneX * baryFade,
          mappedSun.sceneY * baryFade,
          mappedSun.sceneZ * baryFade
        );
      } else {
        const baryMag = Math.hypot(
          latestBarycenter.sceneX,
          latestBarycenter.sceneY,
          latestBarycenter.sceneZ
        );
        const baryScale =
          Number.isFinite(baryMag) && baryMag > 1e-6
            ? Math.min(1.0, 1.35 / baryMag) * baryFade
            : 0;
        sun.root.position.set(
          -latestBarycenter.sceneX * baryScale,
          -latestBarycenter.sceneY * baryScale,
          -latestBarycenter.sceneZ * baryScale
        );
      }
      solarLight.position.copy(sun.root.position);
      scratch.vec2.copy(solarGroup.position).add(sun.root.position);

      // Update bounded orthographic shadow frustum strictly for close Saturn ring-on-moon & Earth-Moon views
      if (renderer.shadowMap.enabled && focalShadowLight.castShadow && solarDetailAlpha > 0.18) {
        const satRoot = planets.saturn?.root;
        const earRoot = planets.earth?.root;
        const satDist = satRoot ? camera.position.distanceTo(satRoot.getWorldPosition(scratch.vec)) : Infinity;
        const earDist = earRoot ? camera.position.distanceTo(earRoot.getWorldPosition(scratch.vec)) : Infinity;
        const targetPlanet =
          satRoot && satDist < 68 && (satDist <= earDist * 2.4 || earDist >= 28)
            ? { root: satRoot, halfExtent: 14, near: 4, far: 52, maxIntensity: 0.65 }
            : earRoot && earDist < 28
              ? { root: earRoot, halfExtent: 5.5, near: 12, far: 44, maxIntensity: 0.6 }
              : null;
        if (targetPlanet) {
          focalShadowLight.target.position.copy(targetPlanet.root.position);
          scratch.delta
            .copy(sun.root.position)
            .sub(targetPlanet.root.position)
            .normalize()
            .multiplyScalar(28);
          focalShadowLight.position.copy(targetPlanet.root.position).add(scratch.delta);
          const sc = focalShadowLight.shadow.camera;
          if (
            sc.right !== targetPlanet.halfExtent ||
            sc.near !== targetPlanet.near ||
            sc.far !== targetPlanet.far
          ) {
            sc.left = -targetPlanet.halfExtent;
            sc.right = targetPlanet.halfExtent;
            sc.top = targetPlanet.halfExtent;
            sc.bottom = -targetPlanet.halfExtent;
            sc.near = targetPlanet.near;
            sc.far = targetPlanet.far;
            sc.updateProjectionMatrix();
          }
          focalShadowLight.intensity = THREE.MathUtils.damp(
            focalShadowLight.intensity,
            targetPlanet.maxIntensity * solarDetailAlpha,
            8,
            rawDt
          );
          if (focalShadowLight.intensity > 0.01) {
            renderer.shadowMap.needsUpdate = true;
          }
        } else {
          focalShadowLight.intensity = THREE.MathUtils.damp(focalShadowLight.intensity, 0, 10, rawDt);
        }
      } else {
        focalShadowLight.intensity = 0;
      }

      const planetFade = THREE.MathUtils.clamp(solarDetailAlpha * 1.4, 0, 1);
      for (const id of PLANET_ORDER) {
        const p = planets[id];
        const data = CELESTIAL_BODIES[id];
        const st = latestStates[id];
        if (!p || !data || !st) continue;

        p.root.visible = planetFade > 0.02;
        const trueRatioMult = propsRef.current.trueScalePlanets
          ? computePlanetTrueRatioMultiplier(
              data.diameterKm,
              data.sceneRadius,
              CELESTIAL_BODIES.sun.diameterKm,
              CELESTIAL_BODIES.sun.sceneRadius
            )
          : 1.0;
        const targetPlanetScale = Math.max(0.01, planetFade * trueRatioMult);
        const curScale = p.root.scale.x || targetPlanetScale;
        p.root.scale.setScalar(THREE.MathUtils.damp(curScale, targetPlanetScale, 8, rawDt));
        p.orbitLine.visible = orbitsVis && solarDetailAlpha > 0.02;
        if (p.orbitGuides) {
          p.orbitGuides.visible = guidesVis && orbitsVis && solarDetailAlpha > 0.02;
        }

        // Physical 1/r² inverse-square irradiance paired with SpaceEngine-style iris auto-exposure HDR
        const bodyIrr = computeAdaptedSolarExposure({
          planetDistanceAu: st.distanceAU || 1,
          focusDistanceAu: hdrFocusDistanceAu,
          mode: curExposureMode,
        });
        atmosExposureByPlanet[id] = bodyIrr.atmosphereMultiplier;
        const surfMat = p.surfaceMesh.material;
        if (surfMat instanceof THREE.MeshStandardMaterial) {
          surfMat.color.setScalar(bodyIrr.surfaceMultiplier);
        }
        if (p.cloudMesh && p.cloudMesh.material instanceof THREE.MeshStandardMaterial) {
          p.cloudMesh.material.color.setScalar(bodyIrr.surfaceMultiplier);
        }

        if (isSpectral) {
          p.orbitMaterial.color.setHex(
            id === 'earth' ? 0x34d399 : id === 'mars' ? 0xfb7185 : id === 'jupiter' ? 0xfbbf24 : 0x38bdf8
          );
        } else {
          p.orbitMaterial.color.copy(p.baseOrbitColor);
        }

        const isSel = curSelected === id;
        const isHov = hoveredId === id;
        const baseOrbitOp = isVibrant ? 0.62 : 0.48;
        p.orbitMaterial.opacity = THREE.MathUtils.damp(
          p.orbitMaterial.opacity,
          (isSel ? 0.96 : isHov ? 0.82 : baseOrbitOp) * solarDetailAlpha,
          10,
          rawDt
        );
        // Track exact live planet phase along its sampled orbit curve (zero-allocation scan over 240 vertices)
        let liveBodyArc = computeOrbitArcFraction(id, simJd);
        const posAttr = p.orbitLine.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        const arcAttr = p.orbitLine.geometry.getAttribute('aArc') as THREE.BufferAttribute | undefined;
        if (posAttr && arcAttr && posAttr.count > 4) {
          const pArr = posAttr.array as Float32Array;
          const aArr = arcAttr.array as Float32Array;
          let bestIdx = 0;
          let bestD2 = Infinity;
          for (let k = 0; k < posAttr.count; k++) {
            const k3 = k * 3;
            const dx = pArr[k3] - st.sceneX;
            const dy = pArr[k3 + 1] - st.sceneY;
            const dz = pArr[k3 + 2] - st.sceneZ;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestIdx = k;
            }
          }
          liveBodyArc = aArr[bestIdx];
        }
        updateKeplerianOrbitPulse(
          p.orbitMaterial,
          ambientTime,
          isSel ? 1.0 : isHov ? 0.72 : 0.35,
          prefersReducedMotion,
          liveBodyArc
        );

        if (p.dropLine && p.dropLineMat) {
          const dropPosAttr = p.dropLine.geometry.attributes.position as THREE.BufferAttribute;
          const dropArr = dropPosAttr.array as Float32Array;
          dropArr[0] = st.sceneX;
          dropArr[1] = st.sceneY;
          dropArr[2] = st.sceneZ;
          dropArr[3] = st.sceneX;
          dropArr[4] = 0;
          dropArr[5] = st.sceneZ;
          dropPosAttr.needsUpdate = true;
          const showDropTarget =
            orbitsVis && solarDetailAlpha > 0.02
              ? isSel || isHov
                ? 0.44
                : guidesVis && Math.abs(st.sceneY) > 0.25
                  ? 0.12
                  : 0.0
              : 0.0;
          p.dropLineMat.opacity = THREE.MathUtils.damp(
            p.dropLineMat.opacity,
            showDropTarget * solarDetailAlpha,
            10,
            rawDt
          );
          p.dropLine.visible = p.dropLineMat.opacity > 0.008;
        }

        const reticleOp = (isSel ? 0.9 : isHov ? 0.58 : 0.0) * solarDetailAlpha;
        const reticleMat = p.selectionRing.material as THREE.LineBasicMaterial;
        const ticksMat = p.selectionTicks.material as THREE.LineBasicMaterial;
        reticleMat.opacity = THREE.MathUtils.damp(reticleMat.opacity, reticleOp, 10, rawDt);
        ticksMat.opacity = reticleMat.opacity * 0.85;
        if (reticleMat.opacity > 0.02) {
          p.selectionGroup.rotation.y += rawDt * 0.65;
        }

        const showPlanetVectors = vectorsVis && solarDetailAlpha > 0.15 && (isSel || !curSelected);
        p.velocityArrow.visible = showPlanetVectors;
        p.gravityArrow.visible = showPlanetVectors;
        if (showPlanetVectors) {
          // Period-proportional central difference in the SAME scaleMode guarantees exact tangent vectors
          const dtVel = Math.max(0.05, Math.min(12, Math.abs(data.orbitalPeriodDays || 365.25) * 0.002));
          const stPrevRaw = computePlanetState(id, simJd - dtVel);
          const stAheadRaw = computePlanetState(id, simJd + dtVel);
          const prevPos =
            curScaleMode === 'true-1to1'
              ? eclipticAuToTrueScalePosition(stPrevRaw.xAU, stPrevRaw.yAU, stPrevRaw.zAU)
              : stPrevRaw;
          const aheadPos =
            curScaleMode === 'true-1to1'
              ? eclipticAuToTrueScalePosition(stAheadRaw.xAU, stAheadRaw.yAU, stAheadRaw.zAU)
              : stAheadRaw;
          scratch.vel.set(
            aheadPos.sceneX - prevPos.sceneX,
            aheadPos.sceneY - prevPos.sceneY,
            aheadPos.sceneZ - prevPos.sceneZ
          );
          if (scratch.vel.lengthSq() > 1e-10) {
            scratch.vel.normalize();
            p.velocityArrow.setDirection(scratch.vel);
          }

          scratch.grav.set(
            sun.root.position.x - st.sceneX,
            sun.root.position.y - st.sceneY,
            sun.root.position.z - st.sceneZ
          );
          if (scratch.grav.lengthSq() > 1e-10) {
            scratch.grav.normalize();
            p.gravityArrow.setDirection(scratch.grav);
          }

          // Counter-scale arrows gently when trueScalePlanets shrinks p.root so vectors stay legible
          const arrowInvScale = propsRef.current.trueScalePlanets
            ? Math.min(18.0, 1 / Math.max(0.015, p.root.scale.x || 1))
            : 1.0;
          p.velocityArrow.scale.setScalar(arrowInvScale);
          p.gravityArrow.scale.setScalar(arrowInvScale);

          const nBodyPhys = computeBodyAstrophysics(id, st, latestStates);
          scratch.nBody.set(
            nBodyPhys.perturbationDirSceneX,
            nBodyPhys.perturbationDirSceneY,
            nBodyPhys.perturbationDirSceneZ
          );
          if (
            Number.isFinite(scratch.nBody.x) &&
            Number.isFinite(scratch.nBody.y) &&
            Number.isFinite(scratch.nBody.z) &&
            scratch.nBody.lengthSq() > 1e-8
          ) {
            p.nBodyArrow.visible = true;
            p.nBodyArrow.setDirection(scratch.nBody.normalize());
            p.nBodyArrow.scale.setScalar(arrowInvScale);
          } else {
            p.nBodyArrow.visible = false;
          }
        } else {
          p.nBodyArrow.visible = false;
        }

        scratch.vec.copy(solarGroup.position).add(p.root.position);

        if (p.atmosphereUniforms) {
          p.atmosphereUniforms.uSunPos.value.copy(scratch.vec2);
          p.atmosphereUniforms.uPlanetPos.value.copy(scratch.vec);
          p.atmosphereUniforms.uTime.value = ambientTime;
          p.atmosphereUniforms.uIntensity.value = themeIntensity;
        }

        if (p.planetShaderUniforms) {
          p.planetShaderUniforms.uSunPos.value.copy(scratch.vec2);
          p.planetShaderUniforms.uPlanetPos.value.copy(scratch.vec);
          p.planetShaderUniforms.uTime.value = elapsedVisual;
          p.planetShaderUniforms.uCloudRotY.value = p.cloudMesh
            ? p.cloudMesh.rotation.y - p.surfaceMesh.rotation.y
            : 0;
        }

        if (p.ringShadowUniforms) {
          p.ringShadowUniforms.uSunPos.value.copy(scratch.vec2);
          p.ringShadowUniforms.uPlanetPos.value.copy(scratch.vec);
        }

        if (dtSim > 0) {
          const rotSign = data.rotationPeriodHours >= 0 ? 1 : -1;
          const visualSpinSpeed =
            Math.min(1.6, (24 / Math.max(8, Math.abs(data.rotationPeriodHours))) * 0.45) * rotSign;
          p.surfaceMesh.rotation.y += visualSpinSpeed * dtSim;
          if (p.cloudMesh) {
            p.cloudMesh.rotation.y += visualSpinSpeed * 1.18 * dtSim;
          }
        }

        for (const m of p.moons) {
          if (dtSim > 0) {
            const moonSpeed = (Math.PI * 2) / Math.max(0.8, Math.abs(m.orbitalPeriodDays));
            const clampedMoonRate = Math.min(3.5, moonSpeed * Math.max(0.4, Math.min(speedDays, 12)));
            const dir = m.orbitalPeriodDays >= 0 ? 1 : -1;
            m.orbitMeanAnomaly = (m.orbitMeanAnomaly + clampedMoonRate * dir * dtSim) % (Math.PI * 2);
            const e = m.orbitEccentricity;
            const M = m.orbitMeanAnomaly;
            let E = M + e * Math.sin(M);
            E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
            E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
            const cosE = Math.cos(E);
            const sinE = Math.sin(E);
            const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
            const nu = Math.atan2(sqrtOneMinusESq * sinE, cosE - e);
            const rad = m.orbitSemiMajorAxis * (1 - e * cosE);
            const mx = Math.cos(nu) * rad;
            const mz = Math.sin(nu) * rad;
            m.mesh.position.set(mx, 0, mz);
            m.selectionRing.position.set(mx, 0, mz);
            m.hitProxy.position.set(mx, 0, mz);
          }
          if (m.id === 'io') {
            const ioMat = m.mesh.material as THREE.MeshStandardMaterial;
            ioMat.emissiveIntensity = 0.14 + 0.08 * Math.sin(ambientTime * 1.9 + m.orbitMeanAnomaly);
          }
          if (m.id !== 'moon' && m.mesh.material instanceof THREE.MeshStandardMaterial) {
            m.mesh.material.color.setScalar(bodyIrr.surfaceMultiplier);
          }
          const mMat = m.selectionRing.material as THREE.LineBasicMaterial;
          mMat.opacity = THREE.MathUtils.damp(
            mMat.opacity,
            curSelected === m.id || hoveredId === m.id ? 0.92 : 0.0,
            10,
            rawDt
          );
        }
      }

      // Dynamic Spacetime Gravitational Well Mesh
      gravityWell.root.visible = gravWellVis;
      if (gravWellVis) {
        gravityWell.updateGravityWell(massInputs, themeIntensity);
      }

      // Artificial Satellites & Probes (aligned with safe orbital clearances outside atmospheres & Saturn rings)
      const issAngle = elapsedVisual * 0.95;
      const issIncl = 0.52;
      const issR = 1.24;
      spacecraft.iss.root.position.set(
        Math.cos(issAngle) * issR,
        Math.sin(issAngle) * issR * Math.sin(issIncl),
        Math.sin(issAngle) * issR * Math.cos(issIncl)
      );
      const issAheadAngle = issAngle + 0.08;
      issLookScratch.set(
        Math.cos(issAheadAngle) * issR,
        Math.sin(issAheadAngle) * issR * Math.sin(issIncl),
        Math.sin(issAheadAngle) * issR * Math.cos(issIncl)
      );
      planets.earth.root.localToWorld(issLookScratch);
      spacecraft.iss.modelGroup.lookAt(issLookScratch);

      // JWST in L2 Lissajous halo orbit perpendicular to the Sun-Earth axis with sunshield facing Sun
      scratch.vec.copy(planets.earth.root.position).normalize();
      scratch.right.crossVectors(scratch.vec, scratch.up);
      if (scratch.right.lengthSq() < 1e-5) scratch.right.set(1, 0, 0);
      else scratch.right.normalize();
      spacecraft.jwst.root.position
        .copy(planets.earth.root.position)
        .addScaledVector(scratch.vec, 2.35)
        .addScaledVector(scratch.right, Math.cos(elapsedVisual * 0.85) * 0.28)
        .addScaledVector(scratch.up, Math.sin(elapsedVisual * 0.85) * 0.22);
      spacecraft.jwst.modelGroup.lookAt(scratch.vec2);

      // Juno in eccentric elliptical polar orbit matching SPACECRAFT_ORBIT_ELEMENTS (outside Jupiter cloud tops)
      const junoEl = SPACECRAFT_ORBIT_ELEMENTS.juno ?? { a: 4.1, e: 0.34 };
      {
        const M = elapsedVisual * 0.62;
        const e = junoEl.e;
        let E = M + e * Math.sin(M);
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        const nu = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
        const r = junoEl.a * (1 - e * Math.cos(E));
        spacecraft.juno.root.position.set(Math.cos(nu) * r, 0, Math.sin(nu) * r);
      }
      planets.jupiter.root.getWorldPosition(junoFocusScratch);
      spacecraft.juno.modelGroup.lookAt(junoFocusScratch);
      spacecraft.juno.modelGroup.rotateZ(elapsedVisual * 0.45);

      // Hubble Space Telescope in 28.5-deg inclined low Earth orbit
      if (spacecraft.hubble) {
        const hAng = elapsedVisual * 1.18 + 2.1;
        const hR = 1.44;
        const hInc = THREE.MathUtils.degToRad(28.5);
        spacecraft.hubble.root.position.set(
          Math.cos(hAng) * hR,
          Math.sin(hAng) * hR * Math.sin(hInc),
          Math.sin(hAng) * hR * Math.cos(hInc)
        );
        spacecraft.hubble.modelGroup.rotation.y = -hAng + Math.PI * 0.5;
      }

      // Parker Solar Probe sweeping fast along its high-eccentricity ellipse (perihelion 5.71, aphelion 14.69)
      if (spacecraft.parker) {
        const parkerEl = SPACECRAFT_ORBIT_ELEMENTS.parker ?? { a: 10.2, e: 0.44 };
        const M = elapsedVisual * 0.85;
        const e = parkerEl.e;
        let E = M + e * Math.sin(M);
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        const nu = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
        const r = parkerEl.a * (1 - e * Math.cos(E));
        spacecraft.parker.root.position.set(Math.cos(nu) * r, 0, Math.sin(nu) * r);
        spacecraft.parker.modelGroup.lookAt(scratch.vec2);
      }

      // Cassini in eccentric inclined orbit clearing Saturn's outer ring system
      if (spacecraft.cassini) {
        const cassiniEl = SPACECRAFT_ORBIT_ELEMENTS.cassini ?? { a: 6.4, e: 0.22 };
        const M = elapsedVisual * 0.52 + 0.9;
        const e = cassiniEl.e;
        let E = M + e * Math.sin(M);
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        const nu = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
        const r = cassiniEl.a * (1 - e * Math.cos(E));
        spacecraft.cassini.root.position.set(Math.cos(nu) * r, 0, Math.sin(nu) * r);
        planets.saturn.root.getWorldPosition(junoFocusScratch);
        spacecraft.cassini.modelGroup.lookAt(junoFocusScratch);
      }

      // Voyager 1 epoch-driven escape (visual range clamped 10–749 AU) with continuous HGA tracking toward Sun/Earth
      const v1Prop = propagateMissionState('voyager1', simJd);
      const v1Scale = THREE.MathUtils.clamp(v1Prop.distanceAU / 166.4, 0.06, 4.5);
      spacecraft.voyager1.root.position.set(
        v1Prop.sceneDir[0] * 181 * v1Scale,
        v1Prop.sceneDir[1] * 181 * v1Scale + Math.sin(elapsedVisual * 0.35) * 0.22,
        v1Prop.sceneDir[2] * 181 * v1Scale
      );
      // Aim dish at solar origin in world space first, then apply bore-sight spin-stabilized roll
      spacecraft.voyager1.modelGroup.lookAt(scratch.vec2);
      spacecraft.voyager1.modelGroup.rotateZ(elapsedVisual * 0.14);

      // Analytical dual-cone Earth-Moon lunar eclipse tint (copper-red umbra & penumbral dimming)
      const lunaAsm = sceneHandles.moonMap.get('moon');
      if (lunaAsm && planets.earth?.root) {
        const sunPosW = solarGroup.getWorldPosition(eclipseSunScratch);
        const earthPosW = planets.earth.root.getWorldPosition(eclipseEarthScratch);
        const moonPosW = lunaAsm.mesh.getWorldPosition(eclipseMoonScratch);
        const lunarEclipse = computeEclipseShadowFactor(
          [sunPosW.x, sunPosW.y, sunPosW.z],
          CELESTIAL_BODIES.sun.sceneRadius * 0.45,
          [earthPosW.x, earthPosW.y, earthPosW.z],
          CELESTIAL_BODIES.earth.sceneRadius * 1.15,
          [moonPosW.x, moonPosW.y, moonPosW.z]
        );
        const lunaMat = lunaAsm.mesh.material;
        if (lunaMat instanceof THREE.MeshStandardMaterial) {
          const illum = lunarEclipse.illumination;
          const copper = lunarEclipse.obscuration;
          lunaMat.color.setRGB(
            THREE.MathUtils.lerp(0.92, 1.0, illum) * (1 - copper * 0.38),
            THREE.MathUtils.lerp(0.32, 1.0, illum),
            THREE.MathUtils.lerp(0.22, 1.0, illum)
          );
          if (lunarEclipse.inUmbra) {
            lunaMat.emissive.setRGB(0.18, 0.04, 0.02);
          } else if (lunarEclipse.inPenumbra) {
            lunaMat.emissive.setRGB(0.06 * copper, 0.015 * copper, 0.008 * copper);
          } else {
            lunaMat.emissive.setRGB(0, 0, 0);
          }
        }
      }

      for (const sId of SPACECRAFT_ORDER) {
        const craft = spacecraft[sId];
        craft.root.visible = solarDetailAlpha > 0.12;
        if (craft.orbitRing) craft.orbitRing.visible = orbitsVis && solarDetailAlpha > 0.04;
        const sMat = craft.selectionRing.material as THREE.LineBasicMaterial;
        sMat.opacity =
          THREE.MathUtils.damp(
            sMat.opacity,
            curSelected === sId || hoveredId === sId ? 0.92 : 0.0,
            10,
            rawDt
          ) * solarDetailAlpha;
      }
      voyagerRayLine.visible = guidesVis && orbitsVis && solarDetailAlpha > 0.03;
      (voyagerRayLine.material as THREE.LineDashedMaterial).opacity = 0.48 * solarDetailAlpha;

      // Illustrative Comet Borealis (hidden in clean default mode unless Show Illustrative Objects is enabled)
      const cometSt = computeCometState('comet', simJd);
      const cometAhead = computeCometState('comet', simJd + 0.05);
      if (curScaleMode === 'true-1to1') {
        const cm = eclipticAuToTrueScalePosition(cometSt.xAU, cometSt.yAU, cometSt.zAU);
        cometSt.sceneX = cm.sceneX;
        cometSt.sceneY = cm.sceneY;
        cometSt.sceneZ = cm.sceneZ;
        const ca = eclipticAuToTrueScalePosition(cometAhead.xAU, cometAhead.yAU, cometAhead.zAU);
        cometAhead.sceneX = ca.sceneX;
        cometAhead.sceneY = ca.sceneY;
        cometAhead.sceneZ = ca.sceneZ;
      }
      latestStates.comet = cometSt;
      const cometFade = THREE.MathUtils.clamp(solarDetailAlpha * 1.25, 0, 1);
      const cometVisible = illustrativeVis && cometFade > 0.01;
      comet.root.visible = cometVisible;
      comet.tailPoints.visible = cometVisible;
      comet.tailPlumeGroup.visible = cometVisible;
      if (cometVisible) {
        comet.root.scale.setScalar(Math.max(0.01, cometFade));
        comet.tailPlumeGroup.scale.setScalar(Math.max(0.01, cometFade));
        comet.updateComet(
          cometSt,
          cometAhead,
          dtSim,
          ambientTime,
          themeIntensity * cometFade,
          renderer.getPixelRatio(),
          orbitsVis && solarDetailAlpha > 0.02,
          curSelected === 'comet' || hoveredId === 'comet',
          rawDt
        );
        comet.orbitMaterial.opacity = Math.min(
          comet.orbitMaterial.opacity,
          (curSelected === 'comet' || hoveredId === 'comet' ? 0.88 : 0.42) * solarDetailAlpha
        );
      } else {
        comet.orbitLine.visible = false;
        comet.orbitMaterial.opacity = 0;
      }

      if (solarGroup.visible && curViewMode === 'solar' && !isWarping) {
        const camDistToSun = handoffDirScratch
          .subVectors(camera.position, solarGroup.position)
          .length();
        const bridgeVis = solarSkyBridge.update(camDistToSun, rawDt, ambientTime);
        if (!guidesVis) {
          solarSkyBridge.root.visible = false;
        }
        if (showNbInSolar && nbStage) {
          const eqCam = eclipticToIcrsVec3(
            (camera.position.x - solarGroup.position.x) / SOLAR_TO_NB_SCALE,
            (camera.position.y - solarGroup.position.y) / SOLAR_TO_NB_SCALE,
            (camera.position.z - solarGroup.position.z) / SOLAR_TO_NB_SCALE
          );
          nbLocalCamScratch.set(eqCam.x, eqCam.y, eqCam.z);
          nbStage.update(
            dtSim,
            rawDt,
            ambientTime,
            nbLocalCamScratch,
            nbControls,
            null,
            hoveredBridgeId,
            Math.max(
              bridgeVis,
              THREE.MathUtils.smoothstep(camDistToSun, 295, SOLAR_BRIDGE_FADE_END)
            ),
            hoveredCloudId,
            null,
            null,
            camDistToSun
          );
        }
      }
    }

    // =======================================================================
    // 3D SPACETIME METRIC MATRIX VIEWER UPDATE (All Stages + Live Probe)
    // =======================================================================
    spacetimeMatrix.root.visible = matrixVis && !isWarping && !isNeighborhood && !isExtragalactic;
    if (spacetimeMatrix.root.visible) {
      matrixWellsActive.length = 0;
      let matrixScale = 92;
      let probeMassSolar = 1.0;
      let probeKmPerUnit = 149_597_870.7 / 12;
      let probeFloorKm = 696_340;
      let anchorLabel = 'Solar System';

      if (isTon618) {
        matrixCenterScratch.copy(TON618_WORLD_POS);
        matrixScale = 115;
        probeMassSolar = 66_000_000_000;
        probeKmPerUnit = 390_000_000_000 / 4.2;
        probeFloorKm = 195_000_000_000;
        anchorLabel = 'TON 618 (66B M☉)';
        const w0 = matrixWellsPool[0];
        w0.x = TON618_WORLD_POS.x;
        w0.y = TON618_WORLD_POS.y;
        w0.z = TON618_WORLD_POS.z;
        w0.massWeight = 34;
        w0.softening = 14;
        matrixWellsActive.push(w0);
      } else if (isExoticHero) {
        const exSpec = EXOTIC_BODIES_BY_ID[curViewMode];
        const heroSpec = getExoticHeroStageSpec(curViewMode);
        matrixCenterScratch.copy(heroSpec.stagePos);
        matrixScale = 56;
        probeMassSolar = exSpec.massSolar;
        probeFloorKm = exSpec.physicalRadiusKm;
        probeKmPerUnit =
          curViewMode === 'stephenson-218'
            ? exSpec.physicalRadiusKm / 8.4
            : exSpec.physicalRadiusKm * 1.45;
        anchorLabel = exSpec.name;

        const wPrim = matrixWellsPool[0];
        wPrim.x = heroSpec.stagePos.x;
        wPrim.y = heroSpec.stagePos.y;
        wPrim.z = heroSpec.stagePos.z;
        wPrim.massWeight = curViewMode === 'stephenson-218' ? 28 : 30;
        wPrim.softening = curViewMode === 'stephenson-218' ? 8.5 : 5.2;
        matrixWellsActive.push(wPrim);

        if (mwStage) {
          const compPos = mwStage.exoticAssemblies[curViewMode].companionGroup.position;
          const wComp = matrixWellsPool[1];
          wComp.x = heroSpec.stagePos.x + compPos.x;
          wComp.y = heroSpec.stagePos.y + compPos.y;
          wComp.z = heroSpec.stagePos.z + compPos.z;
          wComp.massWeight = curViewMode === 'stephenson-218' ? 5.5 : 9.8;
          wComp.softening = 3.2;
          matrixWellsActive.push(wComp);
        }
      } else if (isGalaxy) {
        matrixCenterScratch.copy(MILKY_WAY_TARGET);
        matrixScale = Math.max(125, Math.min(390, camDistOrigin * 0.62));
        probeMassSolar = 4_300_000;
        probeKmPerUnit = 500 * 9.461e12;
        probeFloorKm = 12_700_000;
        anchorLabel = 'Sagittarius A* / Milky Way';

        const wSgr = matrixWellsPool[0];
        wSgr.x = 0;
        wSgr.y = 0;
        wSgr.z = 0;
        wSgr.massWeight = 32;
        wSgr.softening = 10;
        matrixWellsActive.push(wSgr);

        if (mwStage) {
          const wSol = matrixWellsPool[1];
          wSol.x = mwStage.milkyWay.solarSystemMarker.position.x;
          wSol.y = mwStage.milkyWay.solarSystemMarker.position.y;
          wSol.z = mwStage.milkyWay.solarSystemMarker.position.z;
          wSol.massWeight = 4.2;
          wSol.softening = 5.5;
          matrixWellsActive.push(wSol);

          EXOTIC_ORDER.forEach((eId, idx) => {
            const exPos = mwStage.exoticAssemblies[eId].root.position;
            const w = matrixWellsPool[2 + idx];
            w.x = exPos.x;
            w.y = exPos.y;
            w.z = exPos.z;
            w.massWeight = eId === 'stephenson-218' ? 11.5 : eId === 'neutron-star' ? 8.5 : 6.8;
            w.softening = 5.5;
            matrixWellsActive.push(w);
          });
        }
      } else {
        matrixCenterScratch.copy(solarGroup.position);
        matrixScale = 92;
        probeMassSolar = 1.0;
        probeKmPerUnit = 149_597_870.7 / 12;
        probeFloorKm = 696_340;
        anchorLabel = 'Solar System (Sun)';

        const wSun = matrixWellsPool[0];
        wSun.x = solarGroup.position.x;
        wSun.y = solarGroup.position.y;
        wSun.z = solarGroup.position.z;
        wSun.massWeight = 22;
        wSun.softening = 7.5;
        matrixWellsActive.push(wSun);

        PLANET_ORDER.forEach((pId, idx) => {
          const pPos = planets[pId].root.position;
          const w = matrixWellsPool[1 + idx];
          w.x = solarGroup.position.x + pPos.x;
          w.y = solarGroup.position.y + pPos.y;
          w.z = solarGroup.position.z + pPos.z;
          w.massWeight = PLANET_MASS_WEIGHTS[pId] * 1.45;
          w.softening = 3.6;
          matrixWellsActive.push(w);
        });
      }

      let hasCursorHit = false;
      if (inputController.isPointerInsideCanvas() && !inputController.getIsLookDragging()) {
        inputController.raycaster.setFromCamera(scratch.rayMouse, camera);
        scratch.matrixProbePlane.set(scratch.up, -matrixCenterScratch.y);
        if (inputController.raycaster.ray.intersectPlane(scratch.matrixProbePlane, scratch.matrixProbe)) {
          const dFromCenter = scratch.matrixProbe.distanceTo(matrixCenterScratch);
          if (dFromCenter <= matrixScale * 1.45) {
            hasCursorHit = true;
          }
        }
      }

      spacetimeMatrix.update(
        matrixWellsActive,
        matrixWarp,
        matrixScale,
        ambientTime,
        themeIntensity,
        matrixCenterScratch,
        curMatrixMode,
        hasCursorHit ? scratch.matrixProbe : null
      );

      const distUnits = hasCursorHit
        ? Math.max(0.25, scratch.matrixProbe.distanceTo(matrixCenterScratch))
        : isTon618
          ? 8.4
          : isExoticHero
            ? curViewMode === 'stephenson-218'
              ? 10.5
              : 3.4
            : isGalaxy
              ? 53.34
              : 12.0;

      const physDistKm = distUnits * probeKmPerUnit;
      const metric = computeSpacetimeMetricTelemetry(probeMassSolar, physDistKm, probeFloorKm);
      const physLabel = isGalaxy
        ? `${Math.round(distUnits * 500).toLocaleString('en-US')} ly`
        : isNeighborhood
          ? `${distUnits.toFixed(2)} ly`
          : isTon618
            ? `${Math.round((distUnits / 4.2) * 2600).toLocaleString('en-US')} AU`
            : curViewMode === 'neutron-star' || curViewMode === 'pulsar'
              ? `${physDistKm.toFixed(1)} km`
              : `${(physDistKm / 149_597_870.7).toFixed(2)} AU`;

      latestMatrixProbe = {
        active: true,
        isCursorHover: hasCursorHit,
        distanceUnits: distUnits,
        physicalDistanceLabel: physLabel,
        curvaturePct: metric.curvaturePct,
        escapeVelKmS: metric.escapeVelocityKmS,
        escapeFractionC: metric.escapeFractionC,
        timeDilationFactor: metric.timeDilationFactor,
        anchorLabel,
      };
    } else {
      latestMatrixProbe = null;
    }

    // =======================================================================
    // CAMERA CONTROLS: SEAMLESS FREE-FLY 6-DOF + ORBIT HANDOFF
    // =======================================================================
    if (curCamMode !== prevCamMode) {
      prevCamMode = curCamMode;
      inputController.freeVelocity.set(0, 0, 0);
      if (curCamMode === 'free') {
        controls.enabled = false;
        inputController.syncLookAnglesFromCamera();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      } else {
        inputController.setIsLookDragging(false);
        if (curSelected) {
          getBodyWorldPos(curSelected, controls.target);
        } else {
          camera.getWorldDirection(scratch.forward);
          const focusDist = isNeighborhood
            ? Math.max(0.4, Math.min(25, camera.position.length() * 0.45))
            : Math.max(8, Math.min(180, camera.position.length() * 0.45));
          controls.target.copy(camera.position).addScaledVector(scratch.forward, focusDist);
        }
        controls.enabled = true;
        controls.update();
      }
    }

    if (warpState.active && transitionRef.current.active && transitionRef.current.customPos) {
      warpState.active = false;
      warpStreaksAssembly.warpStreaks.visible = false;
      propsRef.current.onWarpProgress?.({
        active: false,
        progress: 1,
        fromStage: warpState.fromStage,
        toStage: warpState.toStage,
      });
    }

    controls.enabled =
      curCamMode === 'orbit' &&
      !warpState.active &&
      !(seamlessHandoffRef.current.active && seamlessHandoffRef.current.preserveView);

    if (warpState.active) {
      warpState.progress = Math.min(1, warpState.progress + rawDt / warpState.duration);
      const u = warpState.progress;
      // 5th-order quintic smootherstep for zero-jerk departure acceleration and silky arrival braking
      const s = u * u * u * (u * (u * 6 - 15) + 10);
      const omt = 1 - s;

      resolveStageAnchorAndCam(warpState.toStage, scratch.warpEndTarget, scratch.warpEndCam);

      const p0 = warpState.startPos;
      const ctrl1 = warpState.ctrl1;
      const ctrl2 = warpState.ctrl2;
      const p3 = scratch.warpEndCam;

      scratch.camPos
        .copy(p0)
        .multiplyScalar(omt * omt * omt)
        .addScaledVector(ctrl1, 3 * omt * omt * s)
        .addScaledVector(ctrl2, 3 * omt * s * s)
        .addScaledVector(p3, s * s * s);

      // Compute exact cubic Bezier tangent vector for true velocity-aligned relativistic aberration
      relTravelDir
        .set(0, 0, 0)
        .addScaledVector(p0, -3 * omt * omt)
        .addScaledVector(ctrl1, 3 * omt * omt - 6 * omt * s)
        .addScaledVector(ctrl2, 6 * omt * s - 3 * s * s)
        .addScaledVector(p3, 3 * s * s);
      if (relTravelDir.lengthSq() > 1e-6) {
        relTravelDir.normalize();
      } else {
        camera.getWorldDirection(relTravelDir);
      }

      const tRaw = Math.max(0, Math.min(1, (u - 0.16) / 0.58));
      const tLook = tRaw * tRaw * tRaw * (tRaw * (tRaw * 6 - 15) + 10);
      scratch.target.copy(warpState.startTarget).lerp(scratch.warpEndTarget, tLook);

      camera.position.copy(scratch.camPos);
      camera.lookAt(scratch.target);
      controls.target.copy(scratch.target);
      inputController.syncLookAnglesFromCamera();

      // Relativistic optical FOV breathing peaking at mid-transit (skipped under reduced motion)
      if (!prefersReducedMotion) {
        const warpBell = Math.pow(Math.sin(Math.PI * u), 1.45);
        const baseFov = curViewMode === 'solar' ? 46 : 48;
        const targetFov = baseFov + warpBell * 19;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
        warpFovActive = true;
      }

      camera.getWorldDirection(scratch.forward);
      warpStreaksAssembly.warpStreaks.visible = false;

      if (now - lastWarpEmit >= 80 || u >= 1) {
        lastWarpEmit = now;
        propsRef.current.onWarpProgress?.({
          active: u < 1,
          progress: u,
          fromStage: warpState.fromStage,
          toStage: warpState.toStage,
        });
      }

      if (u >= 1) {
        warpState.active = false;
        lastCamNear = -1;
        lastCamFar = -1;
        if (warpFovActive) {
          warpFovActive = false;
          const restFov = curViewMode === 'solar' ? 46 : 48;
          if (Math.abs(camera.fov - restFov) > 0.05) {
            camera.fov = restFov;
            camera.updateProjectionMatrix();
          }
        }
        if (!transitionRef.current.stellarTargetId && !transitionRef.current.customPos) {
          transitionRef.current.active = false;
          transitionRef.current.protectUntil = undefined;
        }
        warpStreaksAssembly.warpStreaks.visible = false;
        controls.enabled = curCamMode === 'orbit';
        controls.target.copy(scratch.warpEndTarget);
        controls.update();
      }
    } else {
      if (!(isNeighborhood && nbFlyActive && nbFlyUseStreaks)) {
        warpStreaksAssembly.warpStreaks.visible = false;
      }

      if (curCamMode === 'free' && !transitionRef.current.active) {
        const lookAlpha = 1 - Math.exp(-32 * rawDt);
        const angles = inputController.getLookAngles();
        const nextYaw = angles.yaw + (angles.targetYaw - angles.yaw) * lookAlpha;
        const nextPitch = angles.pitch + (angles.targetPitch - angles.pitch) * lookAlpha;
        inputController.setLookAngles(nextYaw, nextPitch);
        scratch.euler.set(nextPitch, nextYaw, 0, 'YXZ');
        camera.quaternion.setFromEuler(scratch.euler);
      }

      const keysDown = inputController.keysDown;
      const curShip = propsRef.current.spaceship;
      const isShipActive = Boolean(curShip?.active);

      // When piloting a spaceship, Arrow keys act directly as the nose direction pointer (no right-click required)
      // while W/S control forward/reverse thrust, A/D strafe/bank, and E/Q climb/dive.
      const moveForward = isShipActive
        ? (keysDown.has('KeyW') ? 1 : 0) - (keysDown.has('KeyS') ? 1 : 0)
        : (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) -
          (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
      const moveRight = isShipActive
        ? (keysDown.has('KeyD') ? 1 : 0) - (keysDown.has('KeyA') ? 1 : 0)
        : (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) -
          (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      const moveUp =
        (keysDown.has('KeyE') || keysDown.has('PageUp') ? 1 : 0) -
        (keysDown.has('KeyQ') || keysDown.has('PageDown') ? 1 : 0);

      const hasKeyInput = moveForward !== 0 || moveRight !== 0 || moveUp !== 0;

      shipFrameStrafe = moveRight;
      shipFrameClimb = moveUp;
      shipFrameFwd = moveForward;
      shipFrameKeyBoost =
        keysDown.has('ShiftLeft') ||
        keysDown.has('ShiftRight') ||
        (isShipActive && keysDown.has('Space'));

      // Reset pointer steer anchor once upon entering free-fly or ship mode so clicking launch buttons never snaps the camera
      const inDirectLookMode = curCamMode === 'free';
      if (inDirectLookMode && !wasShipActiveForSteer) {
        inputController.resetPointerSteer();
      }
      wasShipActiveForSteer = inDirectLookMode;

      // Direct 1:1 mouse movement is applied immediately inside inputController.onPointerMove.
      // Here we add only: (1) a gentle outer 5% screen-edge pan when unlocked, and (2) Arrow-key steering in ship mode.
      if (curCamMode === 'free' && !transitionRef.current.active) {
        let dYaw = 0;
        let dPitch = 0;

        // 1. Soft outer-edge pan fallback (allows continuous 360° turning even when Pointer Lock is off)
        if (!document.pointerLockElement && !inputController.getIsLookDragging()) {
          const steer = inputController.getPointerSteer();
          if (steer.active) {
            const edgeThreshold = 0.90;
            const ax = Math.abs(steer.x);
            const ay = Math.abs(steer.y);
            if (ax > edgeThreshold) {
              const t = Math.min(1, (ax - edgeThreshold) / (1 - edgeThreshold));
              dYaw -= Math.sign(steer.x) * t * t * 1.45 * rawDt;
            }
            if (ay > edgeThreshold) {
              const t = Math.min(1, (ay - edgeThreshold) / (1 - edgeThreshold));
              dPitch += Math.sign(steer.y) * t * t * 1.05 * rawDt;
            }
          }
        }

        // 2. Arrow-key direction pointer steering (↑↓ pitch, ←→ yaw; R/T pitch alias) when piloting
        if (isShipActive) {
          const yawTurnRate = 1.85;
          const pitchTurnRate = 1.35;
          const arrowYaw = (keysDown.has('ArrowRight') ? 1 : 0) - (keysDown.has('ArrowLeft') ? 1 : 0);
          const arrowPitch =
            (keysDown.has('ArrowUp') || keysDown.has('KeyR') ? 1 : 0) -
            (keysDown.has('ArrowDown') || keysDown.has('KeyT') ? 1 : 0);
          if (arrowYaw !== 0 || arrowPitch !== 0) {
            dYaw -= arrowYaw * yawTurnRate * rawDt;
            dPitch += arrowPitch * pitchTurnRate * rawDt;
          }
        }

        if (dYaw !== 0 || dPitch !== 0) {
          inputController.nudgeLookAngles(dYaw, dPitch);
        }
      }

      if (curCamMode === 'free' && !transitionRef.current.active) {
        const angles = inputController.getLookAngles();
        if (!shipYawInit) {
          prevShipYaw = angles.yaw;
          prevShipPitch = angles.pitch;
          shipYawInit = true;
        }
        // Normalize angular delta to a 60Hz reference step so ship banking is identical across 30/60/120/144Hz monitors
        const norm60 = (1 / 60) / Math.max(0.004, rawDt);
        shipFrameYawDelta = (angles.yaw - prevShipYaw) * norm60;
        shipFramePitchDelta = (angles.pitch - prevShipPitch) * norm60;
        prevShipYaw = angles.yaw;
        prevShipPitch = angles.pitch;
      } else {
        shipFrameYawDelta = 0;
        shipFramePitchDelta = 0;
        shipYawInit = false;
      }

      if (curCamMode === 'free') {
        const brakeRequested =
          isShipActive &&
          (keysDown.has('KeyZ') ||
            (curShip !== undefined && curShip.brakeNonce !== lastShipBrakeNonce));
        if (curShip && curShip.brakeNonce !== lastShipBrakeNonce) {
          lastShipBrakeNonce = curShip.brakeNonce;
        }

        const shipBoostActive = isShipActive && (shipFrameKeyBoost || Boolean(curShip?.boosting));
        const shipCruiseFwd =
          isShipActive && curShip && curShip.cruise && !brakeRequested
            ? Math.max(0.08, curShip.throttle)
            : 0;
        // Pressing Boost/Shift/Space always drives forward thrust even without holding W or Auto
        const effectiveFwd =
          moveForward !== 0
            ? moveForward
            : shipCruiseFwd > 0
              ? shipCruiseFwd
              : shipBoostActive
                ? 1.0
                : 0;
        const hasFlightThrust =
          !brakeRequested && (hasKeyInput || shipCruiseFwd > 0.001 || shipBoostActive);

        if (brakeRequested) {
          const brakeAlpha = 1 - Math.exp(-16.0 * rawDt);
          inputController.freeVelocity.multiplyScalar(1 - brakeAlpha);
          if (inputController.freeVelocity.lengthSq() < 1e-4) {
            inputController.freeVelocity.set(0, 0, 0);
          }
        } else if (hasFlightThrust) {
          transitionRef.current.active = false;
          const shipBoost = isShipActive && Boolean(curShip?.boosting);
          const boost =
            shipFrameKeyBoost || shipBoost
              ? isShipActive
                ? isNeighborhood
                  ? 2.6
                  : 4.2
                : 3.4
              : keysDown.has('AltLeft') || keysDown.has('AltRight')
                ? 0.25
                : 1.0;

          camera.getWorldDirection(scratch.forward);
          scratch.right.crossVectors(scratch.forward, scratch.up);
          if (scratch.right.lengthSq() < 1e-6) {
            scratch.right.set(1, 0, 0);
          } else {
            scratch.right.normalize();
          }

          scratch.delta.set(0, 0, 0);
          if (effectiveFwd !== 0) scratch.delta.addScaledVector(scratch.forward, effectiveFwd);
          // In ship mode, A/D & Left/Right primarily yaw-steer the nose with a subtle lateral bank drift
          if (moveRight !== 0) {
            scratch.delta.addScaledVector(scratch.right, isShipActive ? moveRight * 0.22 : moveRight);
          }
          if (moveUp !== 0) scratch.delta.addScaledVector(scratch.up, moveUp);
          if (scratch.delta.lengthSq() > 0) {
            const throttleScale = isShipActive && curShip ? 0.5 + curShip.throttle * 2.2 : 1.0;
            const distToTarget = controls.target ? camera.position.distanceTo(controls.target) : camera.position.length();
            const distScaling = isNeighborhood
              ? 1.0
              : Math.min(60.0, Math.max(1.0, Math.pow(distToTarget / 70.0, 0.46)));
            const flyMul = (isNeighborhood ? (isShipActive ? 0.85 : 0.45) : 1.0) * distScaling;
            scratch.delta
              .normalize()
              .multiplyScalar(inputController.getFreeFlySpeed() * flyMul * throttleScale * boost);
          }

          const accelAlpha = 1 - Math.exp(-(isShipActive ? 7.2 : 11.0) * rawDt);
          inputController.freeVelocity.lerp(scratch.delta, accelAlpha);
        } else {
          const coastAlpha = 1 - Math.exp(-(isShipActive ? 3.2 : 7.5) * rawDt);
          inputController.freeVelocity.multiplyScalar(1 - coastAlpha);
          if (inputController.freeVelocity.lengthSq() < 1e-5) {
            inputController.freeVelocity.set(0, 0, 0);
          }
        }

        prevFreeCamPosScratch.copy(camera.position);
        if (inputController.freeVelocity.lengthSq() > 0) {
          camera.position.addScaledVector(inputController.freeVelocity, rawDt);
        }

        // Continuous swept solid-body collision clearance: prow never clips or tunnels through bodies
        collisionPool.reset();
        let shipNearestBodyRadius: number | undefined;
        if (isShipActive) {
          if (curViewMode === 'solar') {
            let bestR: number | undefined;
            let bestSurfaceRatio = Infinity;
            const effSunR = computeEffectiveSolarBodyRadius(
              CELESTIAL_BODIES.sun.sceneRadius,
              sun.root.scale.x || 1
            );
            const dSun = camera.position.distanceTo(solarGroup.position);
            if (dSun < effSunR * 12) {
              bestR = effSunR;
              bestSurfaceRatio = dSun / effSunR;
            }
            for (const pid of PLANET_ORDER) {
              const pAsm = planets[pid];
              const pSpec = CELESTIAL_BODIES[pid];
              if (!pAsm?.root || !pSpec) continue;
              pAsm.root.getWorldPosition(colBodyWorldScratch);
              const effPR = computeEffectiveSolarBodyRadius(pSpec.sceneRadius, pAsm.root.scale.x || 1);
              const dp = camera.position.distanceTo(colBodyWorldScratch);
              if (dp < effPR * 12 && dp / effPR < bestSurfaceRatio) {
                bestSurfaceRatio = dp / effPR;
                bestR = effPR;
              }
              if (dp < 18) {
                const pScale = pAsm.root.scale.x || 1;
                for (const mAsm of pAsm.moons ?? []) {
                  mAsm.mesh.getWorldPosition(colBodyWorldScratch);
                  const effMR = computeEffectiveSolarBodyRadius(mAsm.sceneRadius ?? 0.08, pScale);
                  const dm = camera.position.distanceTo(colBodyWorldScratch);
                  if (dm < effMR * 12 && dm / effMR < bestSurfaceRatio) {
                    bestSurfaceRatio = dm / effMR;
                    bestR = effMR;
                  }
                }
              }
            }
            shipNearestBodyRadius = bestR;
          } else if (curViewMode === 'neighborhood' && nbStage) {
            let bestR: number | undefined;
            let bestDist = Infinity;
            for (const asm of nbStage.assemblies) {
              if (!asm.root.visible) continue;
              asm.root.getWorldPosition(colBodyWorldScratch);
              const d = camera.position.distanceTo(colBodyWorldScratch);
              const effR = Math.max(0.009, asm.primaryMesh?.scale.x || asm.baseVisualRadius * nbControls.starSize);
              if (d < Math.max(4.5, effR * 14) && d < bestDist) {
                bestDist = d;
                bestR = effR;
              }
            }
            shipNearestBodyRadius = bestR;
          }
        }
        const extraShipClearance = isShipActive
          ? computeShipFramingMetrics(camera.near, curShip?.view ?? 'chase', shipNearestBodyRadius).extraCollisionClearance
          : 0.12;
        if (curViewMode === 'solar') {
          const effSunR = computeEffectiveSolarBodyRadius(
            CELESTIAL_BODIES.sun.sceneRadius,
            sun.root.scale.x || 1
          );
          collisionPool.push(
            solarGroup.position.x,
            solarGroup.position.y,
            solarGroup.position.z,
            computeSolidBodyCollisionRadius('sun', effSunR)
          );
          for (const pid of PLANET_ORDER) {
            const pAsm = planets[pid];
            const pSpec = CELESTIAL_BODIES[pid];
            if (!pAsm?.root || !pSpec) continue;
            pAsm.root.getWorldPosition(colBodyWorldScratch);
            const effPlanetR = computeEffectiveSolarBodyRadius(
              pSpec.sceneRadius,
              pAsm.root.scale.x || 1
            );
            collisionPool.push(
              colBodyWorldScratch.x,
              colBodyWorldScratch.y,
              colBodyWorldScratch.z,
              computeSolidBodyCollisionRadius(pid, effPlanetR)
            );
            // Check nearby moons only when close to the planet
            if (camera.position.distanceTo(colBodyWorldScratch) < 18) {
              const pScale = pAsm.root.scale.x || 1;
              for (const mAsm of pAsm.moons ?? []) {
                mAsm.mesh.getWorldPosition(colBodyWorldScratch);
                const effMoonR = computeEffectiveSolarBodyRadius(mAsm.sceneRadius ?? 0.08, pScale);
                collisionPool.push(
                  colBodyWorldScratch.x,
                  colBodyWorldScratch.y,
                  colBodyWorldScratch.z,
                  computeSolidBodyCollisionRadius(mAsm.id, effMoonR)
                );
              }
            }
          }
        } else if (curViewMode === 'neighborhood' && nbStage) {
          for (const asm of nbStage.assemblies) {
            if (!asm.root.visible) continue;
            asm.root.getWorldPosition(colBodyWorldScratch);
            const effStarR = Math.max(
              0.009,
              asm.primaryMesh?.scale.x || asm.baseVisualRadius * nbControls.starSize
            );
            if (camera.position.distanceTo(colBodyWorldScratch) < Math.max(6.0, effStarR * 14)) {
              collisionPool.push(
                colBodyWorldScratch.x,
                colBodyWorldScratch.y,
                colBodyWorldScratch.z,
                effStarR * 1.12
              );
            }
          }
        } else if (isTon618) {
          collisionPool.push(TON618_WORLD_POS.x, TON618_WORLD_POS.y, TON618_WORLD_POS.z, 18.0);
        } else if (isExoticHero) {
          const hs = getExoticHeroStageSpec(curViewMode);
          collisionPool.push(hs.stagePos.x, hs.stagePos.y, hs.stagePos.z, 6.5);
        } else if (isGalaxy) {
          collisionPool.push(MILKY_WAY_TARGET.x, MILKY_WAY_TARGET.y, MILKY_WAY_TARGET.z, 8.5);
        }
        if (collisionPool.count > 0) {
          resolveBodyCollisions(
            camera.position,
            inputController.freeVelocity,
            collisionPool.items,
            collisionPool.count,
            extraShipClearance,
            prevFreeCamPosScratch
          );
        }
      } else if (hasKeyInput) {
        transitionRef.current.active = false;
        const boost = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight') ? 3.0 : 1.0;
        const minStep = isNeighborhood ? 0.14 : 8;
        const stepScale = isNeighborhood ? 0.45 : 0.65;
        const step =
          Math.max(minStep, camera.position.distanceTo(controls.target) * stepScale) *
          boost *
          rawDt;

        camera.getWorldDirection(scratch.forward);
        scratch.right.crossVectors(scratch.forward, scratch.up);
        if (scratch.right.lengthSq() < 1e-6) {
          scratch.right.set(1, 0, 0);
        } else {
          scratch.right.normalize();
        }

        scratch.delta.set(0, 0, 0);
        if (moveForward !== 0) scratch.delta.addScaledVector(scratch.forward, moveForward * step);
        if (moveRight !== 0) scratch.delta.addScaledVector(scratch.right, moveRight * step);
        if (moveUp !== 0) scratch.delta.addScaledVector(scratch.up, moveUp * step);

        camera.position.add(scratch.delta);
        controls.target.add(scratch.delta);
      }

      if (isNeighborhood && nbStage) {
        if (waypointRequestRef.current && waypointRequestRef.current.nonce !== lastWaypointHandled) {
          lastWaypointHandled = waypointRequestRef.current.nonce;
          const wp = waypointRequestRef.current;
          const wpPos = nbStage.setWaypoint(wp.raHours, wp.decDeg, wp.distanceLy);
          const camOffset = wpPos.clone();
          if (camOffset.lengthSq() < 0.01) camOffset.set(2.2, 1.4, 3.2);
          else camOffset.normalize().multiplyScalar(4.2);
          camOffset.y += 1.2;
          transitionRef.current = {
            active: true,
            targetId: null,
            stellarTargetId: null,
            toOverview: false,
            customTarget: wpPos,
            customPos: wpPos.clone().add(camOffset),
          };
          nbFlyActive = false;
        }

        if (transitionRef.current.active) {
          const nextKey = transitionRef.current.customPos
            ? `wp:${lastWaypointHandled}`
            : transitionRef.current.localBodyTargetId && transitionRef.current.stellarTargetId
              ? `loc:${transitionRef.current.stellarTargetId}:${transitionRef.current.localBodyTargetId}`
              : transitionRef.current.stellarTargetId
                ? `st:${transitionRef.current.stellarTargetId}`
                : 'overview';
          if (!nbFlyActive || nextKey !== nbFlyTargetKey) {
            nbFlyActive = true;
            nbFlyElapsed = 0;
            nbFlyTargetKey = nextKey;
            nbFlyStartPos.copy(camera.position);
            nbFlyStartTarget.copy(controls.target);

            if (transitionRef.current.customPos) {
              if (transitionRef.current.customTarget) {
                nbFlyEndTarget.copy(transitionRef.current.customTarget);
              } else {
                nbFlyEndTarget.set(0, 0, 0);
              }
              nbFlyEndPos.copy(transitionRef.current.customPos);
              nbFlyShouldChime = true;
            } else if (transitionRef.current.localBodyTargetId && transitionRef.current.stellarTargetId) {
              const stId = transitionRef.current.stellarTargetId;
              const locId = transitionRef.current.localBodyTargetId;
              if (nbStage.getLocalMemberWorldPos(stId, locId, nbFlyEndTarget)) {
                const focusDist = nbStage.getLocalMemberFocusDistance(stId, locId);
                scratch.vec.copy(camera.position).sub(nbFlyEndTarget);
                if (scratch.vec.lengthSq() < 0.0001) scratch.vec.set(0.55, 0.35, 0.75);
                scratch.vec.normalize();
                nbFlyEndPos.copy(nbFlyEndTarget).addScaledVector(scratch.vec, focusDist);
                nbFlyShouldChime = false;
              } else {
                nbFlyActive = false;
                transitionRef.current.active = false;
              }
            } else if (transitionRef.current.stellarTargetId) {
              const asm = nbStage.byId[transitionRef.current.stellarTargetId];
              if (asm) {
                asm.root.getWorldPosition(nbFlyEndTarget);
                const focusDist = nbStage.getRecommendedFocusDistance(asm.entry.id);
                scratch.vec.copy(camera.position).sub(nbFlyEndTarget);
                if (scratch.vec.lengthSq() < 0.01) scratch.vec.set(0.55, 0.35, 0.75);
                scratch.vec.normalize();
                nbFlyEndPos.copy(nbFlyEndTarget).addScaledVector(scratch.vec, focusDist);
                nbFlyShouldChime = true;
              } else {
                nbFlyActive = false;
                transitionRef.current.active = false;
              }
            } else {
              nbFlyEndTarget.copy(NEIGHBORHOOD_OVERVIEW_TARGET);
              nbFlyEndPos.copy(NEIGHBORHOOD_OVERVIEW_CAM_POS);
              nbFlyShouldChime = false;
            }

            if (nbFlyActive) {
              nbFlyDelta.subVectors(nbFlyEndPos, nbFlyStartPos);
              const chord = nbFlyDelta.length();
              nbFlyDuration = transitionRef.current.localBodyTargetId
                ? THREE.MathUtils.clamp(0.75 + chord * 0.25, 0.85, 1.4)
                : THREE.MathUtils.clamp(1.4 + chord / 210, 1.4, 2.8);
              nbFlyUseStreaks = false;

              nbFlyCtrlPos.copy(nbFlyStartPos).addScaledVector(nbFlyDelta, 0.5);
              if (chord > 0.5 && !transitionRef.current.localBodyTargetId) {
                nbFlySide.crossVectors(nbFlyDelta, scratch.up);
                if (nbFlySide.lengthSq() < 1e-4) nbFlySide.set(1, 0, 0);
                else nbFlySide.normalize();
                nbFlyCtrlPos.addScaledVector(scratch.up, Math.min(36, chord * 0.12));
                nbFlyCtrlPos.addScaledVector(nbFlySide, Math.min(24, chord * 0.08));
              }
              nbFlyDirStart.subVectors(nbFlyStartPos, nbFlyStartTarget);
              nbFlyStartR = Math.max(0.2, nbFlyDirStart.length());
              if (nbFlyDirStart.lengthSq() < 1e-4) nbFlyDirStart.set(0.55, 0.35, 0.75);
              nbFlyDirStart.normalize();
              nbFlyDirEnd.subVectors(nbFlyEndPos, nbFlyEndTarget);
              nbFlyEndR = Math.max(0.2, nbFlyDirEnd.length());
              if (nbFlyDirEnd.lengthSq() < 1e-4) nbFlyDirEnd.set(0.55, 0.35, 0.75);
              nbFlyDirEnd.normalize();
              const radialRatio = Math.max(nbFlyStartR / nbFlyEndR, nbFlyEndR / nbFlyStartR);
              nbFlyUseLogRadial =
                !transitionRef.current.localBodyTargetId &&
                nbFlyStartTarget.distanceTo(nbFlyEndTarget) < 1.2 &&
                radialRatio > 1.8;
            }
          }

          if (nbFlyActive) {
            nbFlyElapsed += rawDt;
            const u = Math.min(1, nbFlyElapsed / nbFlyDuration);
            // 5th-order quintic smootherstep for zero-jerk departure & silky arrival
            const eased = u * u * u * (u * (u * 6 - 15) + 10);
            const ome = 1 - eased;
            if (transitionRef.current.localBodyTargetId && transitionRef.current.stellarTargetId) {
              nbStage.getLocalMemberWorldPos(
                transitionRef.current.stellarTargetId,
                transitionRef.current.localBodyTargetId,
                nbFlyEndTarget
              );
            }
            controls.target.lerpVectors(nbFlyStartTarget, nbFlyEndTarget, eased);
            if (nbFlyUseLogRadial) {
              slerpUnitVectors(nbFlyDirStart, nbFlyDirEnd, eased, zoomDirScratch);
              const curLogR = Math.exp(
                THREE.MathUtils.lerp(Math.log(nbFlyStartR), Math.log(nbFlyEndR), eased)
              );
              camera.position.copy(controls.target).addScaledVector(zoomDirScratch, curLogR);
            } else {
              camera.position
                .copy(nbFlyStartPos)
                .multiplyScalar(ome * ome)
                .addScaledVector(nbFlyCtrlPos, 2 * ome * eased)
                .addScaledVector(nbFlyEndPos, eased * eased);
            }

            warpStreaksAssembly.warpStreaks.visible = false;

            if (curCamMode === 'free') {
              camera.lookAt(controls.target);
              inputController.syncLookAnglesFromCamera();
            }
            if (u >= 1) {
              nbFlyActive = false;
              nbFlyUseStreaks = false;
              nbFlyTargetKey = '';
              lastCamNear = -1;
              lastCamFar = -1;
              transitionRef.current.active = false;
              transitionRef.current.stellarTargetId = null;
              transitionRef.current.localBodyTargetId = null;
              transitionRef.current.customPos = null;
              transitionRef.current.customTarget = null;
              transitionRef.current.protectUntil = undefined;
              if (nbFlyShouldChime) {
                stellarAudio.playFlyToChime();
              }
            }
          }
        } else {
          nbFlyActive = false;
          nbFlyTargetKey = '';
          const curStId = propsRef.current.selectedStellarId;
          const curLocId = propsRef.current.selectedLocalBodyId;
          if (curStId && curLocId && nbStage.getLocalMemberWorldPos(curStId, curLocId, nbWorldMemberScratch)) {
            const locKey = `${curStId}:${curLocId}`;
            if (trackedLocalBodyKey === locKey) {
              scratch.delta.subVectors(nbWorldMemberScratch, nbWorldPrevMemberScratch);
              if (curCamMode === 'orbit') {
                controls.target.add(scratch.delta);
                camera.position.add(scratch.delta);
              }
            } else {
              controls.target.lerp(nbWorldMemberScratch, 1 - Math.exp(-8 * rawDt));
            }
            trackedLocalBodyKey = locKey;
          } else {
            trackedLocalBodyKey = null;
            if (curStId && curCamMode === 'orbit' && nbStage.byId[curStId]) {
              nbStage.byId[curStId].root.getWorldPosition(nbWorldMemberScratch);
              if (camera.position.distanceTo(nbWorldMemberScratch) <= CLUSTER_ESCAPE_RADIUS_LY) {
                controls.target.lerp(nbWorldMemberScratch, 1 - Math.exp(-6 * rawDt));
              }
            }
          }
          if (curCamMode === 'orbit' && nbControls.cameraDrift > 0.001 && !hasKeyInput && !curLocId) {
            scratch.delta.subVectors(camera.position, controls.target);
            const driftDist = scratch.delta.length();
            // Smoothly taper idle orbit drift at large zoom-out radii so huge lever arms don't jitter damping
            const distAtten = 1.0 - THREE.MathUtils.smoothstep(driftDist, 120, 650);
            if (distAtten > 0.01) {
              const angle = rawDt * nbControls.cameraDrift * 0.25 * distAtten;
              const cosA = Math.cos(angle);
              const sinA = Math.sin(angle);
              const nx = scratch.delta.x * cosA - scratch.delta.z * sinA;
              const nz = scratch.delta.x * sinA + scratch.delta.z * cosA;
              scratch.delta.x = nx;
              scratch.delta.z = nz;
              camera.position.copy(controls.target).add(scratch.delta);
            }
          }
        }
      } else if (isExtragalactic && egStage) {
        nbFlyActive = false;
        trackedId = null;
        if (transitionRef.current.active) {
          if (
            transitionRef.current.extragalacticTargetId &&
            egStage.getEntryWorldPos(transitionRef.current.extragalacticTargetId, egFocusTargetScratch)
          ) {
            const focusDist = egStage.getRecommendedFocusDistance(
              transitionRef.current.extragalacticTargetId
            );
            scratch.vec.subVectors(camera.position, controls.target);
            if (scratch.vec.lengthSq() < 1e-4) scratch.vec.set(0.38, 0.36, 0.85);
            scratch.vec.normalize();
            scratch.camPos.copy(egFocusTargetScratch).addScaledVector(scratch.vec, focusDist);
            const egKey = `eg:${transitionRef.current.extragalacticTargetId}`;
            if (lastFocusKey !== egKey) {
              lastFocusKey = egKey;
              focusEaseElapsed = 0;
            }
            focusEaseElapsed += rawDt;
            const egEase = 0.24 + smootherstep(0, 0.42, focusEaseElapsed) * 0.76;
            const arrived = stepLogarithmicCameraTransition({
              cameraPosition: camera.position,
              controlsTarget: controls.target,
              desiredCamPos: scratch.camPos,
              desiredTarget: egFocusTargetScratch,
              cameraDistanceUnits: camDistOrigin,
              dt: rawDt,
              baseRadialLambda: 4.2,
              baseTargetLambda: 5.0,
              baseDirLambda: 4.8,
              minRadius: 4,
              easeScale: egEase,
              scratch: logTransitionScratch,
            });
            if (arrived) {
              transitionRef.current.active = false;
              transitionRef.current.extragalacticTargetId = null;
              lastFocusKey = '';
            }
          } else if (transitionRef.current.toOverview) {
            resolveStageAnchorAndCam(curViewMode, scratch.target, scratch.camPos);
            const egOvKey = `eg-ov:${curViewMode}`;
            if (lastFocusKey !== egOvKey) {
              lastFocusKey = egOvKey;
              focusEaseElapsed = 0;
            }
            focusEaseElapsed += rawDt;
            const egOvEase = 0.24 + smootherstep(0, 0.42, focusEaseElapsed) * 0.76;
            const arrived = stepLogarithmicCameraTransition({
              cameraPosition: camera.position,
              controlsTarget: controls.target,
              desiredCamPos: scratch.camPos,
              desiredTarget: scratch.target,
              cameraDistanceUnits: camDistOrigin,
              dt: rawDt,
              baseRadialLambda: 3.8,
              baseTargetLambda: 4.6,
              baseDirLambda: 4.2,
              minRadius: 4,
              easeScale: egOvEase,
              scratch: logTransitionScratch,
            });
            if (arrived) {
              transitionRef.current.active = false;
              lastFocusKey = '';
            }
          } else {
            transitionRef.current.active = false;
          }
        }
      } else if (transitionRef.current.active && transitionRef.current.customPos) {
        nbFlyActive = false;
        if (
          !transitionRef.current.targetId &&
          (Math.abs(logZoomState.pendingLog) > 1e-4 || Math.abs(logZoomState.velocityLog) > 1e-4)
        ) {
          transitionRef.current.active = false;
        } else {
          const anchor = isTon618
            ? TON618_WORLD_POS
            : isExoticHero
              ? getExoticHeroStageSpec(curViewMode).stagePos
              : isGalaxy
                ? MILKY_WAY_TARGET
                : solarGroup.position;
          scratch.warpA.copy(anchor);
          if (transitionRef.current.customTarget) {
            scratch.warpA.add(transitionRef.current.customTarget);
          }
          scratch.camPos.copy(transitionRef.current.customPos).add(anchor);
          const activeDistUnits = curViewMode === 'solar' ? solarCamDistSun : camDistOrigin;
          if (curCamMode === 'orbit') {
            const customKey = `custom:${curViewMode}:${Math.round(scratch.warpA.x)}:${Math.round(scratch.camPos.x)}`;
            if (lastFocusKey !== customKey) {
              lastFocusKey = customKey;
              focusEaseElapsed = 0;
            }
            focusEaseElapsed += rawDt;
            const customEase = 0.24 + smootherstep(0, 0.42, focusEaseElapsed) * 0.76;
            const arrived = stepLogarithmicCameraTransition({
              cameraPosition: camera.position,
              controlsTarget: controls.target,
              desiredCamPos: scratch.camPos,
              desiredTarget: scratch.warpA,
              cameraDistanceUnits: activeDistUnits,
              dt: rawDt,
              baseRadialLambda: 4.2,
              baseTargetLambda: 5.2,
              baseDirLambda: 4.8,
              minRadius: isGalaxy ? 12 : 0.4,
              easeScale: customEase,
              scratch: logTransitionScratch,
            });
            if (arrived) {
              transitionRef.current.active = false;
              lastFocusKey = '';
            }
          } else {
            const velScale = computeLogDistanceVelocityScale(activeDistUnits, curViewMode);
            const dampAlpha = 1 - Math.exp(-4.6 * velScale * rawDt);
            camera.position.lerp(scratch.camPos, dampAlpha);
            camera.lookAt(scratch.warpA);
            inputController.syncLookAnglesFromCamera();
            if (camera.position.distanceTo(scratch.camPos) < Math.max(0.35, activeDistUnits * 0.004)) {
              transitionRef.current.active = false;
            }
          }
        }
      } else if (curSelected) {
        getBodyWorldPos(curSelected, scratch.target);

        if (trackedId === curSelected && !transitionRef.current.active) {
          scratch.delta.subVectors(scratch.target, scratch.prevFocus);
          if (curCamMode === 'orbit') {
            controls.target.add(scratch.delta);
            camera.position.add(scratch.delta);
          } else if (
            camera.position.distanceTo(scratch.target) <
            Math.max(12, getRecommendedFocusDistance(curSelected) * 2.5)
          ) {
            camera.position.add(scratch.delta);
          }
        }
        trackedId = curSelected;

        if (transitionRef.current.active && transitionRef.current.targetId === curSelected) {
          const camDist = getRecommendedFocusDistance(curSelected);
          if (curSelected === 'ton618') {
            scratch.camPos.copy(TON618_HERO_CAM_POS);
          } else if (isExoticHero && curSelected === curViewMode) {
            const hSpec = getExoticHeroStageSpec(curViewMode);
            scratch.camPos.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
          } else {
            if (curSelected === 'sun') {
              // Fly along the camera's current line of sight toward the Sun so zooming feels natural
              scratch.vec.copy(camera.position).sub(scratch.target);
              if (scratch.vec.lengthSq() < 0.04) {
                scratch.vec.set(0.6, 0.38, 0.85);
              }
              scratch.vec.normalize();
            } else if (curSelected === 'sagittarius-a') {
              scratch.vec.set(0.6, 0.38, 0.85).normalize();
            } else if (curSelected === 'asteroid-belt' || curSelected === 'kuiper-belt') {
              scratch.vec.set(0.25, 0.28, 0.92).normalize();
            } else {
              scratch.vec
                .copy(scratch.target)
                .sub(isGalaxy ? MILKY_WAY_TARGET : solarGroup.position)
                .normalize();
              if (scratch.vec.lengthSq() < 0.01) scratch.vec.set(0, 0, 1);
              scratch.vec2
                .set(
                  scratch.vec.x * 0.72 - scratch.vec.z * 0.69,
                  0.36,
                  scratch.vec.x * 0.69 + scratch.vec.z * 0.72
                )
                .normalize();
              scratch.vec.copy(scratch.vec2);
            }
            scratch.camPos.copy(scratch.target).addScaledVector(scratch.vec, camDist);
          }

          const activeDistUnits = curViewMode === 'solar' ? solarCamDistSun : camDistOrigin;
          if (curCamMode === 'orbit') {
            const bodyKey = `body:${curSelected}`;
            if (lastFocusKey !== bodyKey) {
              lastFocusKey = bodyKey;
              focusEaseElapsed = 0;
            }
            focusEaseElapsed += rawDt;
            const bodyEase = 0.22 + smootherstep(0, 0.46, focusEaseElapsed) * 0.78;
            // Logarithmic radial distance + spherical great-circle arc damping with C2 ease-in start
            const arrived = stepLogarithmicCameraTransition({
              cameraPosition: camera.position,
              controlsTarget: controls.target,
              desiredCamPos: scratch.camPos,
              desiredTarget: scratch.target,
              cameraDistanceUnits: activeDistUnits,
              dt: rawDt,
              baseRadialLambda: 3.6,
              baseTargetLambda: 5.2,
              baseDirLambda: 4.8,
              minRadius: 0.4,
              easeScale: bodyEase,
              scratch: logTransitionScratch,
            });
            if (arrived) {
              transitionRef.current.active = false;
              lastFocusKey = '';
            }
          } else {
            const velScale = computeLogDistanceVelocityScale(activeDistUnits, curViewMode);
            const dampAlpha = 1 - Math.exp(-4.0 * velScale * rawDt);
            camera.position.lerp(scratch.camPos, dampAlpha);
            camera.lookAt(scratch.target);
            inputController.syncLookAnglesFromCamera();
            if (camera.position.distanceTo(scratch.camPos) < Math.max(0.15, camDist * 0.004)) {
              transitionRef.current.active = false;
            }
          }
        }
      } else {
        trackedId = null;
        if (transitionRef.current.active && transitionRef.current.toOverview) {
          const targetCenter = isTon618
            ? TON618_WORLD_POS
            : isExoticHero
              ? getExoticHeroStageSpec(curViewMode).stagePos
              : isGalaxy
                ? MILKY_WAY_TARGET
                : solarGroup.position;
          if (isTon618) {
            scratch.camPos.copy(TON618_HERO_CAM_POS);
          } else if (isExoticHero) {
            const hSpec = getExoticHeroStageSpec(curViewMode);
            scratch.camPos.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
          } else {
            scratch.camPos.copy(isGalaxy ? MILKY_WAY_CAM_POS : OVERVIEW_CAM_POS);
            if (!isGalaxy) scratch.camPos.add(solarGroup.position);
          }

          const activeDistUnits = curViewMode === 'solar' ? solarCamDistSun : camDistOrigin;
          if (curCamMode === 'orbit') {
            const ovKey = `ov:${curViewMode}`;
            if (lastFocusKey !== ovKey) {
              lastFocusKey = ovKey;
              focusEaseElapsed = 0;
            }
            focusEaseElapsed += rawDt;
            const ovEase = 0.22 + smootherstep(0, 0.46, focusEaseElapsed) * 0.78;
            // Pull back along a logarithmic radius & great-circle curve with C2 ease-in start
            const arrived = stepLogarithmicCameraTransition({
              cameraPosition: camera.position,
              controlsTarget: controls.target,
              desiredCamPos: scratch.camPos,
              desiredTarget: targetCenter,
              cameraDistanceUnits: activeDistUnits,
              dt: rawDt,
              baseRadialLambda: 3.1,
              baseTargetLambda: 4.8,
              baseDirLambda: 3.9,
              minRadius: 0.5,
              fallbackDir: OVERVIEW_CAM_POS,
              easeScale: ovEase,
              scratch: logTransitionScratch,
            });
            if (arrived) {
              transitionRef.current.active = false;
              lastFocusKey = '';
            }
          } else {
            const velScale = computeLogDistanceVelocityScale(activeDistUnits, curViewMode);
            const dampAlpha = 1 - Math.exp(-3.6 * velScale * rawDt);
            camera.position.lerp(scratch.camPos, dampAlpha);
            camera.lookAt(targetCenter);
            inputController.syncLookAnglesFromCamera();
            if (camera.position.distanceTo(scratch.camPos) < Math.max(0.45, activeDistUnits * 0.004)) {
              transitionRef.current.active = false;
            }
          }
        }
      }

      if (curCamMode === 'orbit') {
        controls.update();
      }
    }

    // Unified Seamless Zoom Boundary Crossing + Silent Sol Lock Release + Neighbor Cluster Capture/Release
    if (
      now > handoffCooldownUntil &&
      !warpState.active &&
      !transitionRef.current.active &&
      !nbFlyActive
    ) {
      if (curViewMode === 'solar') {
        const camDistToSun = handoffDirScratch
          .subVectors(camera.position, solarGroup.position)
          .length();
        const movingOutward = prevSolarCamDist > 0 && camDistToSun > prevSolarCamDist + 0.01;
        prevSolarCamDist = camDistToSun;
        prevNbCamDist = 0;

        // Silently release planet selection lock when exiting past outer planets / Termination Shock
        const curScaleModeForLock = propsRef.current.scaleMode ?? 'true-1to1';
        const outerReleaseDist = curScaleModeForLock === 'true-1to1' ? 680 : 245;
        const outerRelockDist = curScaleModeForLock === 'true-1to1' ? 590 : 215;
        if (camDistToSun > outerReleaseDist && !solLockReleasedOuter && propsRef.current.selectedId !== null) {
          solLockReleasedOuter = true;
          trackedId = null;
          propsRef.current.onSelectBody(null);
        } else if (camDistToSun <= outerRelockDist) {
          solLockReleasedOuter = false;
        }
        if (camDistToSun > outerReleaseDist && propsRef.current.selectedId === null && curCamMode === 'orbit') {
          controls.target.lerp(solarGroup.position, 1 - Math.exp(-5.0 * rawDt));
        }

        if (!propsRef.current.cosmicTour?.playing && movingOutward && camDistToSun >= SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD) {
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.4, 0.35, 0.85);
          handoffDirScratch.normalize();
          const maxEntryDist = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.12;
          if (camDistToSun > maxEntryDist) {
            camera.position.copy(solarGroup.position).addScaledVector(handoffDirScratch, maxEntryDist);
          }
          attenuateLogZoomAcrossHandoff(logZoomState, now, 0.72, 380, 0.42);
          const dirVec = { x: handoffDirScratch.x, y: handoffDirScratch.y, z: handoffDirScratch.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'neighborhood',
            dirVec,
            targetStellarId: null,
            preserveView: true,
          };
          handoffCooldownUntil = now + 180;
          propsRef.current.onSolarBridgeHandoff?.('neighborhood', dirVec, null, true);
        }
      } else if (curViewMode === 'neighborhood' && nbStage) {
        const curStellar = propsRef.current.selectedStellarId;
        const camDistSol = camera.position.length();
        const movingInwardToSol = prevNbCamDist > 0 && camDistSol < prevNbCamDist - 0.002;
        const movingOutFromSol = prevNbCamDist > 0 && camDistSol > prevNbCamDist + 0.002;
        prevNbCamDist = camDistSol;
        prevSolarCamDist = 0;

        const nearSolAnchor = curCamMode === 'free' || controls.target.length() < 1.6;
        if (
          !propsRef.current.cosmicTour?.playing &&
          movingInwardToSol &&
          nearSolAnchor &&
          camDistSol < NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD
        ) {
          handoffDirScratch.copy(camera.position);
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.4, 0.35, 0.85);
          handoffDirScratch.normalize();
          const minReturnDist = NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * 0.92;
          if (camDistSol < minReturnDist) {
            camera.position.copy(handoffDirScratch).multiplyScalar(minReturnDist);
          }
          attenuateLogZoomAcrossHandoff(logZoomState, now, 0.72, 380, 0.42);
          const dirVec = { x: handoffDirScratch.x, y: handoffDirScratch.y, z: handoffDirScratch.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'solar',
            dirVec,
            targetStellarId: null,
            preserveView: true,
          };
          handoffCooldownUntil = now + 180;
          propsRef.current.onSolarBridgeHandoff?.('solar', dirVec, null, true);
        } else if (curStellar === 'sol') {
          if (movingOutFromSol && camDistSol > CLUSTER_ESCAPE_RADIUS_LY) {
            lastCapturedClusterId = null;
            propsRef.current.onAutoCaptureStellar?.(null);
          }
          prevClusterDist = camDistSol;
        } else if (curStellar) {
          const asm = nbStage.byId[curStellar];
          if (asm) {
            asm.root.getWorldPosition(nbWorldMemberScratch);
            const distToCluster = camera.position.distanceTo(nbWorldMemberScratch);
            if (prevClusterStellarId !== curStellar) {
              prevClusterStellarId = curStellar;
              prevClusterDist = distToCluster;
            } else {
              const movingOutFromCluster = prevClusterDist > 0 && distToCluster > prevClusterDist + 0.005;
              prevClusterDist = distToCluster;
              if (movingOutFromCluster && distToCluster > CLUSTER_ESCAPE_RADIUS_LY) {
                lastCapturedClusterId = null;
                prevClusterStellarId = null;
                propsRef.current.onAutoCaptureStellar?.(null);
              }
            }
          }
        } else if (
          !curStellar &&
          camDistSol > (SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.12) / SOLAR_TO_NB_SCALE + 0.02 &&
          curCamMode === 'orbit' &&
          !propsRef.current.spaceship?.active &&
          controls.target.lengthSq() > 0.64
        ) {
          prevClusterStellarId = null;
          let nearestId: string | null = null;
          let nearestDist = CLUSTER_CAPTURE_RADIUS_LY;
          for (const asm of nbStage.assemblies) {
            if (asm.entry.id === 'sol') continue;
            asm.root.getWorldPosition(nbWorldMemberScratch);
            const d = camera.position.distanceTo(nbWorldMemberScratch);
            if (d < nearestDist) {
              nearestDist = d;
              nearestId = asm.entry.id;
            }
          }
          if (nearestId) {
            lastCapturedClusterId = nearestId;
            prevClusterDist = nearestDist;
            propsRef.current.onAutoCaptureStellar?.(nearestId);
          } else {
            lastCapturedClusterId = null;
            prevClusterDist = 0;
          }
        } else if (
          !curStellar &&
          curCamMode === 'orbit' &&
          !propsRef.current.spaceship?.active &&
          movingInwardToSol &&
          camDistSol >= NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD &&
          camDistSol <= CLUSTER_CAPTURE_RADIUS_LY
        ) {
          lastCapturedClusterId = 'sol';
          prevClusterDist = camDistSol;
          propsRef.current.onAutoCaptureStellar?.('sol');
        } else {
          prevClusterDist = 0;
        }
        if (
          !propsRef.current.cosmicTour?.playing &&
          movingOutFromSol &&
          !curStellar &&
          camDistSol >= 2200
        ) {
          handoffDirScratch.copy(camera.position);
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.38, 0.36, 0.85);
          handoffDirScratch.normalize();
          const dirVec = { x: handoffDirScratch.x, y: handoffDirScratch.y, z: handoffDirScratch.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'milkyway',
            dirVec,
            targetStellarId: null,
            targetDistUnits: 16.5,
            preserveView: true,
          };
          attenuateLogZoomAcrossHandoff(logZoomState, now, 0.42, 620, 0.24);
          inputController.clearOrbitZoomLog();
          handoffCooldownUntil = now + 520;
          propsRef.current.onCosmicTierHandoff?.('milkyway', 16.5, dirVec);
        }
      } else if ((curViewMode === 'milkyway' || isExtragalactic) && !propsRef.current.cosmicTour?.playing) {
        const dOrig = camera.position.length();
        const ladderEps = Math.max(0.04, dOrig * 0.0005);
        const movingOut = prevLadderCamDist > 0 && dOrig > prevLadderCamDist + ladderEps;
        const movingIn = prevLadderCamDist > 0 && dOrig < prevLadderCamDist - ladderEps;
        prevLadderCamDist = dOrig;
        prevSolarCamDist = 0;
        prevNbCamDist = 0;

        // Smoothly re-center orbit target toward origin when pulling far back
        if (curCamMode === 'orbit' && !propsRef.current.selectedExtragalacticId && dOrig > 140) {
          controls.target.lerp(handoffTargetZero.set(0, 0, 0), 1 - Math.exp(-3.5 * rawDt));
        }

        let nextStage: 'neighborhood' | 'milkyway' | ExtragalacticTier | null = null;
        let nextDist = 0;
        const nearOrigin = curCamMode === 'free' || controls.target.length() < 18;

        // Generous hysteresis separation between entry and exit radii prevents oscillation/flicker
        if (curViewMode === 'milkyway') {
          getBodyWorldPos('solar-galactic', scratch.vec);
          const distToOrionSpur = camera.position.distanceTo(scratch.vec);
          const targetDistToOrion = controls.target.distanceTo(scratch.vec);
          const orionEps = Math.max(0.03, distToOrionSpur * 0.0006);
          const movingIntoOrion =
            prevOrionSpurDist > 0 && distToOrionSpur < prevOrionSpurDist - orionEps;
          prevOrionSpurDist = distToOrionSpur;

          // Strictly enter neighborhood ONLY when zooming directly onto the Orion Spur (`solar-galactic`)!
          const focusedOnOrion =
            curCamMode === 'free' || targetDistToOrion < 10.5 || curSelected === 'solar-galactic';
          const enteredViaOrionSpur = movingIntoOrion && focusedOnOrion && distToOrionSpur < 12.0;

          if (enteredViaOrionSpur) {
            nextStage = 'neighborhood';
            nextDist = 1850;
          } else if (movingOut && dOrig >= 540) {
            nextStage = 'localgroup';
            nextDist = 18;
          }
        } else if (curViewMode === 'localgroup') {
          prevOrionSpurDist = 0;
          if (movingIn && nearOrigin && dOrig < 11.5) {
            nextStage = 'milkyway';
            nextDist = 470;
          } else if (movingOut && dOrig >= 325) {
            nextStage = 'virgo';
            nextDist = 19;
          }
        } else if (curViewMode === 'virgo') {
          prevOrionSpurDist = 0;
          if (movingIn && nearOrigin && dOrig < 12.0) {
            nextStage = 'localgroup';
            nextDist = 275;
          } else if (movingOut && dOrig >= 340) {
            nextStage = 'supercluster';
            nextDist = 20;
          }
        } else if (curViewMode === 'supercluster') {
          prevOrionSpurDist = 0;
          if (movingIn && nearOrigin && dOrig < 13.0) {
            nextStage = 'virgo';
            nextDist = 285;
          } else if (movingOut && dOrig >= 385) {
            nextStage = 'cosmicweb';
            nextDist = 22;
          }
        } else if (curViewMode === 'cosmicweb') {
          prevOrionSpurDist = 0;
          if (movingIn && nearOrigin && dOrig < 14.0) {
            nextStage = 'supercluster';
            nextDist = 325;
          } else if (movingOut && dOrig >= 410) {
            nextStage = 'universe';
            nextDist = 26;
          }
        } else if (curViewMode === 'universe') {
          prevOrionSpurDist = 0;
          if (movingIn && nearOrigin && dOrig < 17) {
            nextStage = 'cosmicweb';
            nextDist = 345;
          }
        }

        if (nextStage) {
          if (curViewMode === 'milkyway' && nextStage === 'neighborhood') {
            // Exact relative entry vector into the Orion-Cygnus Spur portal gate (8.178 kpc / 26,670 ly)
            getBodyWorldPos('solar-galactic', scratch.vec);
            handoffDirScratch.subVectors(camera.position, scratch.vec);
          } else {
            handoffDirScratch.copy(camera.position);
          }
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.38, 0.36, 0.85);
          handoffDirScratch.normalize();
          const dirVec = { x: handoffDirScratch.x, y: handoffDirScratch.y, z: handoffDirScratch.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: nextStage,
            dirVec,
            targetStellarId: null,
            targetDistUnits: nextDist,
            preserveView: true,
          };
          attenuateLogZoomAcrossHandoff(logZoomState, now, 0.42, 620, 0.24);
          inputController.clearOrbitZoomLog();
          handoffCooldownUntil = now + 520;
          propsRef.current.onCosmicTierHandoff?.(nextStage, nextDist, dirVec);
        }
      } else {
        prevSolarCamDist = 0;
        prevNbCamDist = 0;
        prevLadderCamDist = 0;
        prevClusterDist = 0;
      }
    } else {
      prevSolarCamDist = 0;
      prevNbCamDist = 0;
      prevLadderCamDist = 0;
      prevClusterDist = 0;
    }

    // Sync frustum post-motion so warp curves, orbit controls, and transitions render with zero 1-frame lag
    syncCameraFrustumForFrame();

    // Always update active spaceship & telemetry regardless of starfield visibility (fixes freeze in extragalactic tiers)
    const activeShipStatePre = propsRef.current.spaceship ?? DEFAULT_SPACESHIP_STATE;
    if (activeShipStatePre.active && !playerShip) {
      playerShip = createPlayerSpaceshipRig(scene, renderer);
    }
    let starRelBeta = 0;
    if (playerShip) {
      const shipScaleMode = propsRef.current.scaleMode ?? 'true-1to1';
      let nearestBodyRadiusForShip: number | undefined;
      if (activeShipStatePre.active) {
        if (curViewMode === 'solar') {
          let bestRatio = Infinity;
          const effSunR = computeEffectiveSolarBodyRadius(
            CELESTIAL_BODIES.sun.sceneRadius,
            sun.root.scale.x || 1
          );
          const dSun = camera.position.distanceTo(solarGroup.position);
          if (dSun < effSunR * 12) {
            bestRatio = dSun / effSunR;
            nearestBodyRadiusForShip = effSunR;
          }
          for (const pid of PLANET_ORDER) {
            const pAsm = planets[pid];
            const pSpec = CELESTIAL_BODIES[pid];
            if (!pAsm?.root || !pSpec) continue;
            pAsm.root.getWorldPosition(colBodyWorldScratch);
            const effPR = computeEffectiveSolarBodyRadius(pSpec.sceneRadius, pAsm.root.scale.x || 1);
            const dp = camera.position.distanceTo(colBodyWorldScratch);
            if (dp < effPR * 12 && dp / effPR < bestRatio) {
              bestRatio = dp / effPR;
              nearestBodyRadiusForShip = effPR;
            }
            if (dp < 18) {
              const pScale = pAsm.root.scale.x || 1;
              for (const mAsm of pAsm.moons ?? []) {
                mAsm.mesh.getWorldPosition(colBodyWorldScratch);
                const effMR = computeEffectiveSolarBodyRadius(mAsm.sceneRadius ?? 0.08, pScale);
                const dm = camera.position.distanceTo(colBodyWorldScratch);
                if (dm < effMR * 12 && dm / effMR < bestRatio) {
                  bestRatio = dm / effMR;
                  nearestBodyRadiusForShip = effMR;
                }
              }
            }
          }
        } else if (curViewMode === 'neighborhood' && nbStage) {
          let bestDist = Infinity;
          for (const asm of nbStage.assemblies) {
            if (!asm.root.visible) continue;
            asm.root.getWorldPosition(colBodyWorldScratch);
            const d = camera.position.distanceTo(colBodyWorldScratch);
            const effR = Math.max(0.009, asm.primaryMesh?.scale.x || asm.baseVisualRadius * nbControls.starSize);
            if (d < Math.max(4.5, effR * 14) && d < bestDist) {
              bestDist = d;
              nearestBodyRadiusForShip = effR;
            }
          }
        }
      }
      const shipStep = playerShip.update({
          camera,
          rawDt,
          ambientTime,
          state: activeShipStatePre,
          viewMode: curViewMode,
          velocity: inputController.freeVelocity,
          yawDelta: shipFrameYawDelta,
          pitchDelta: shipFramePitchDelta,
          strafeInput: shipFrameStrafe,
          climbInput: shipFrameClimb,
          forwardInput: shipFrameFwd,
          keyBoost: shipFrameKeyBoost,
          baseFov: baseShipFov,
          prefersReducedMotion,
          scaleMode: shipScaleMode,
          solarDistUnits: solarCamDistSun,
          nearestBodyRadius: nearestBodyRadiusForShip,
        });
        if (activeShipStatePre.active && !isNeighborhood) {
          starRelBeta = shipStep.relBeta;
        }
        if (activeShipStatePre.active && curViewMode === 'solar') {
          const hudFraming = computeShipFramingMetrics(
            camera.near,
            activeShipStatePre.view,
            nearestBodyRadiusForShip
          );
          if (hudFraming.forwardDist > 0) {
            camera.getWorldDirection(scratch.forward);
            shipHudPosScratch
              .copy(camera.position)
              .addScaledVector(scratch.forward, hudFraming.forwardDist);
          } else {
            shipHudPosScratch.copy(camera.position);
          }

          let bestId: string = 'sun';
          let bestName = 'Sun';
          let bestAltM = Infinity;
          let bestDistScene = Infinity;
          let bestBodyRadiusM = CELESTIAL_RIGID_BODIES.sun.radiusM;
          let bestBodyX = solarGroup.position.x;
          let bestBodyY = solarGroup.position.y;
          let bestBodyZ = solarGroup.position.z;
          const effSunR = computeEffectiveSolarBodyRadius(
            CELESTIAL_BODIES.sun.sceneRadius,
            sun.root.scale.x || 1
          );
          let bestSceneRadius = effSunR;
          let bestRigid = CELESTIAL_RIGID_BODIES.sun;
          let bestNormAlt = Infinity;

          const sunDistScene = shipHudPosScratch.distanceTo(solarGroup.position);
          const sunCollisionR = computeSolidBodyCollisionRadius('sun', effSunR);
          const sunMPerUnit = bestBodyRadiusM / effSunR;
          const sunSurfClearDist = Math.max(
            0,
            sunDistScene - (sunCollisionR + hudFraming.hudHullNoseRadius)
          );
          bestAltM = sunSurfClearDist * sunMPerUnit;
          bestDistScene = sunDistScene;
          bestNormAlt = sunSurfClearDist / effSunR;

          // Order-independent selection: smallest surface clearance measured in effective body radii
          for (const pid of PLANET_ORDER) {
            const pAsm = planets[pid];
            const pSpec = CELESTIAL_BODIES[pid];
            const pRigid = CELESTIAL_RIGID_BODIES[pid];
            if (!pAsm?.root || !pSpec || !pRigid) continue;
            pAsm.root.getWorldPosition(scratch.vec2);
            const dScene = shipHudPosScratch.distanceTo(scratch.vec2);
            const effR = computeEffectiveSolarBodyRadius(
              pSpec.sceneRadius,
              pAsm.root.scale.x || 1
            );
            const colR = computeSolidBodyCollisionRadius(pid, effR);
            const clearScene = Math.max(0, dScene - (colR + hudFraming.hudHullNoseRadius));
            const normAlt = clearScene / effR;
            if (normAlt < bestNormAlt) {
              bestNormAlt = normAlt;
              bestId = pid;
              bestName = pSpec.name;
              bestAltM = clearScene * (pRigid.radiusM / effR);
              bestDistScene = dScene;
              bestBodyRadiusM = pRigid.radiusM;
              bestBodyX = scratch.vec2.x;
              bestBodyY = scratch.vec2.y;
              bestBodyZ = scratch.vec2.z;
              bestSceneRadius = effR;
              bestRigid = pRigid;
            }
          }

          const atmoKgM3 = computeAtmosphereDensityKgM3(bestRigid, bestAltM);
          const shipSpeedScene = inputController.freeVelocity.length();

          // Apply physical atmospheric drag every frame at true rawDt (never throttled to HUD rate)
          if (atmoKgM3 > 1e-5 && shipSpeedScene > 0.01) {
            const dragDamp = Math.exp(-Math.min(2.5, atmoKgM3 * 1.15) * rawDt);
            inputController.freeVelocity.multiplyScalar(dragDamp);
          }

          if (propsRef.current.onSpaceshipTelemetry && now - lastShipHudEmit >= 85) {
            lastShipHudEmit = now;
            const outTel = shipStep.telemetry;
            const rM = bestBodyRadiusM + bestAltM;
            const gravMs2 = bestRigid.gmM3S2 / Math.max(bestBodyRadiusM * bestBodyRadiusM, rM * rM);
            const mPerUnit = bestBodyRadiusM / Math.max(0.012, bestSceneRadius);
            const speedMs = shipSpeedScene * Math.min(mPerUnit, 2.5e5);
            const dragMs2 = 0.5 * atmoKgM3 * speedMs * speedMs * 0.015;

            // Align contact/TTI shell with resolveBodyCollisions + hull prow clearance
            const collisionShellR =
              computeSolidBodyCollisionRadius(bestId, bestSceneRadius) +
              hudFraming.hudHullNoseRadius;
            let contactState: 'clear' | 'atmosphere' | 'impact' = 'clear';
            if (bestDistScene <= collisionShellR * 1.04) {
              contactState = 'impact';
            } else if (atmoKgM3 > 1e-6) {
              contactState = 'atmosphere';
            }

            // Compute closing speed against actual collision shell
            scratch.vec.set(bestBodyX, bestBodyY, bestBodyZ).sub(shipHudPosScratch);
            const distToCenter = Math.max(1e-4, scratch.vec.length());
            scratch.vec.divideScalar(distToCenter);
            const closingScene = inputController.freeVelocity.dot(scratch.vec);
            const tti =
              closingScene > 0.05 && bestDistScene > collisionShellR
                ? (bestDistScene - collisionShellR) / closingScene
                : null;

            // Project velocity direction using orthonormal camera.matrixWorld axes (gimbal-lock free)
            let progradeX = 0;
            let progradeY = 0;
            if (shipSpeedScene > 0.02) {
              scratch.right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
              scratch.vec2.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
              const invSpeed = 1 / shipSpeedScene;
              const vUnitX = inputController.freeVelocity.x * invSpeed;
              const vUnitY = inputController.freeVelocity.y * invSpeed;
              const vUnitZ = inputController.freeVelocity.z * invSpeed;
              const dotR = vUnitX * scratch.right.x + vUnitY * scratch.right.y + vUnitZ * scratch.right.z;
              const dotU = vUnitX * scratch.vec2.x + vUnitY * scratch.vec2.y + vUnitZ * scratch.vec2.z;
              progradeX = Math.max(-1, Math.min(1, dotR * 2.2));
              progradeY = Math.max(-1, Math.min(1, -dotU * 2.2));
            }

            outTel.nearestBodyId = bestId;
            outTel.nearestBodyName = bestName;
            outTel.altitudeKm = bestAltM / 1000;
            outTel.gravityAccelMs2 = gravMs2;
            outTel.dragAccelMs2 = dragMs2;
            outTel.atmosphereDensityKgM3 = atmoKgM3;
            outTel.contactState = contactState;
            outTel.timeToImpactS = tti !== null && Number.isFinite(tti) ? Math.min(9999, tti) : null;
            outTel.progradeOffsetX = progradeX;
            outTel.progradeOffsetY = progradeY;
            propsRef.current.onSpaceshipTelemetry(outTel);
          }
        } else if (
          activeShipStatePre.active &&
          propsRef.current.onSpaceshipTelemetry &&
          now - lastShipHudEmit >= 85
        ) {
          lastShipHudEmit = now;
          propsRef.current.onSpaceshipTelemetry(shipStep.telemetry);
        }
      }
    const dpr = renderer.getPixelRatio();
    if (starfield.points.visible) {
      const parallaxGain =
        curViewMode === 'solar' && !isWarping
          ? THREE.MathUtils.smoothstep(solarCamDistSun, 360, 740)
          : 1.0;
      const mwCamDist = curViewMode === 'milkyway' ? camera.position.length() : 0;
      const nbCamDist = curViewMode === 'neighborhood' ? camera.position.length() : 0;
      // Fade out inner Milky Way band AND individual local stars cleanly as camera exits the galaxy
      const extragalacticMix =
        curViewMode === 'milkyway'
          ? THREE.MathUtils.smoothstep(mwCamDist, 42, 165)
          : 0.0;
      const starGlobalOpacity =
        curViewMode === 'milkyway'
          ? 1.0 - THREE.MathUtils.smoothstep(mwCamDist, 85, 320) * 0.94
          : 1.0;
      // Dark-adapted exposure: reveal more faint deep-field stars as camera zooms OUT
      const starDensityBoost =
        curViewMode === 'solar'
          ? 0.22 + THREE.MathUtils.smoothstep(solarCamDistSun, 28, 560) * 0.78
          : curViewMode === 'neighborhood'
            ? 0.45 + THREE.MathUtils.smoothstep(nbCamDist, 16, 480) * 0.55
            : curViewMode === 'milkyway'
              ? 0.82 + THREE.MathUtils.smoothstep(mwCamDist, 30, 260) * 0.18
              : 0.75;
      camera.getWorldDirection(scratch.forward);
      if (!prefersReducedMotion && warpState.active) {
        const wu = Math.min(1, Math.max(0, warpState.progress));
        starRelBeta = Math.max(starRelBeta, Math.pow(Math.sin(Math.PI * wu), 0.85) * 0.86);
      } else if (!isNeighborhood) {
        // Align relativistic apex with actual ship velocity vector when moving fast (fallback to camera forward)
        const vLenSq = inputController.freeVelocity.lengthSq();
        if (curCamMode === 'free' && vLenSq > 0.25) {
          relTravelDir.copy(inputController.freeVelocity).normalize();
        } else {
          relTravelDir.copy(scratch.forward);
        }
      } else {
        starRelBeta = 0;
        relTravelDir.copy(scratch.forward);
      }
      warpStreaksAssembly.warpStreaks.visible = false;
      const epochDeltaCenturies = (simJd - 2451545.0) / 36525.0;
      starfield.update(
        camera.position,
        scratch.starAnchorPos,
        ambientTime,
        themeIntensity,
        dpr,
        parallaxGain,
        extragalacticMix,
        starGlobalOpacity,
        starDensityBoost,
        starRelBeta,
        relTravelDir,
        epochDeltaCenturies
      );
    }

    // Progressive HiPS / HEALPix all-sky survey plates aligned to ICRS J2000 (inside Milky Way only)
    hipsSkyDome.update(
      isExtragalactic ? 'minimal-stars' : (propsRef.current.skySurvey ?? 'dss2-color'),
      camera,
      now
    );

    // Runtime NASA Trek WMTS quadtree streaming (Moon LRO + switchable Mars Viking / MOLA)
    surfaceTilesController.update({
      active: curViewMode === 'solar' && !isWarping,
      nowMs: now,
      camera,
      viewportHeightPx: renderer.domElement.clientHeight || window.innerHeight,
      marsLayer: propsRef.current.marsLayer ?? 'mars-viking',
      moonAsm: sceneHandles.moonMap.get('moon'),
      marsAsm: planets.mars,
    });

    sceneHandles.pr45Runtime.update({
      simJd,
      elapsedVisual,
      cameraPos: camera.position,
      gpuTier: frameMachine.qualityTier,
      showOrbits: orbitsVis,
      showGuides: guidesVis,
      exposureByPlanet: atmosExposureByPlanet,
    });

    if (sceneHandles.wasmBridge) {
      sceneHandles.wasmBridge.syncCamera({
        camXSunUnits: camera.position.x - solarGroup.position.x,
        camYSunUnits: camera.position.y - solarGroup.position.y,
        camZSunUnits: camera.position.z - solarGroup.position.z,
        metersPerUnit: METERS_PER_SOLAR_SCENE_UNIT,
        simRateDaysPerSec: speedDays,
        paused: !playing || Boolean(propsRef.current.paused),
      });
    }

    gpuTimer.beginFrame();
    renderFrame();
    gpuTimer.endFrame();
    syncFrameBudgetSnapshot(
      frameMachine,
      renderer,
      gpuTimer.pollMs(),
      currentCooldownMs,
      curQualityOverride
    );

    if (exportPngNonceRef.current !== lastExportPngHandled) {
      lastExportPngHandled = exportPngNonceRef.current;
      try {
        const glCanvas = renderer.domElement;
        const outCanvas = document.createElement('canvas');
        outCanvas.width = glCanvas.width;
        outCanvas.height = glCanvas.height;
        const ctx = outCanvas.getContext('2d');
        let dataUrl = glCanvas.toDataURL('image/png');
        if (ctx) {
          ctx.drawImage(glCanvas, 0, 0);
          const fontSize = Math.max(12, Math.round(outCanvas.width * 0.011));
          ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillStyle = 'rgba(226, 232, 240, 0.62)';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          const stamp = `Helios 3D Observatory · ${curViewMode.toUpperCase()} · ${julianDateToDate(simJd).toISOString().slice(0, 10)}`;
          ctx.fillText(stamp, outCanvas.width - 18, outCanvas.height - 14);
          dataUrl = outCanvas.toDataURL('image/png');
        }
        const link = document.createElement('a');
        link.download = `helios-${curViewMode}-${Date.now()}.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // Safe fallback if canvas tainted
      }
    }

    projectAllLabels(
      curSelected,
      hoveredId,
      labelsVis,
      curViewMode,
      constellationsOpacity,
      warpState,
      hoveredStellarId,
      hoveredBridgeId,
      hoveredCloudId,
      hoveredExtragalacticId
    );

    // Update calibrated optical reticles directly via DOM refs every frame (zero React re-renders)
    projectAutoMarkersToDom({
      controller: propsRef.current.autoMarkersControllerRef?.current,
      visible: curViewMode === 'solar' && !isWarping,
      markerMode: propsRef.current.markerMode ?? 'auto',
      scaleMode: propsRef.current.scaleMode ?? 'true-1to1',
      camera,
      viewportWidthPx: renderer.domElement.clientWidth || window.innerWidth,
      viewportHeightPx: renderer.domElement.clientHeight || window.innerHeight,
      solarGroupPos: solarGroup.position,
      sunRoot: sun.root,
      planets,
      latestStates,
      selectedId: curSelected,
      scratchVec: scratch.vec,
    });

    if (now - lastHudEmit >= 250) {
      lastHudEmit = now;
      latestBarycenter = emitHudSnapshot({
        simJd,
        latestStates,
        latestPhysics,
        curGalState,
        latestExoticStates,
        latestMatrixProbe,
        camera,
        viewMode: curViewMode,
        solarGroupPos: solarGroup.position,
        scratchForward: scratch.forward,
        scratchDelta: scratch.delta,
        engineTelemetry: sceneHandles.wasmBridge?.getTelemetry(),
        emitTick,
      });
    }

      consecutiveFrameErrors = 0;
    } catch (err) {
      consecutiveFrameErrors++;
      if (consecutiveFrameErrors === 1) {
        console.error('[simulationTick] Frame error recovered:', err);
      }
      if (consecutiveFrameErrors >= 10) {
        console.error('[simulationTick] Stopping loop after repeated frame errors:', err);
        disposed = true;
        return;
      }
    }

    if (!disposed) {
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }
  }

  const onVisibilityChange = () => {
    isTabHidden = document.hidden;
    if (!isTabHidden && !disposed) {
      lastTime = performance.now();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      frameId = requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (isSoftwareGl) {
    renderFrame();
    projectAllLabels(
      propsRef.current.selectedId,
      null,
      propsRef.current.showLabels,
      propsRef.current.viewMode,
      constellationsOpacity,
      warpState
    );
    afterDraw(tick);
  } else {
    frameId = requestAnimationFrame(tick);
  }

  return () => {
    disposed = true;
    stopAsyncMicroBench();
    gpuTimer.dispose();
    playerShip?.dispose();
    surfaceTilesController.dispose();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  };
}
