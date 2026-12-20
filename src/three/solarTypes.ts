import * as THREE from 'three';
import type {
  FourKSupportResult,
  ResolutionPreset,
  ResolutionStatus,
  SystemSpecInfo,
} from './displayResolution';
import type {
  GpuQualityTier,
  QualityOverride,
  QualityTier,
  QualityTierKnobs,
  StartupGpuProbeResult,
} from './frameBudget';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  CelestialBodyId,
  ExoticBodyId,
  MoonId,
  PlanetId,
  SpacecraftId,
} from '../astronomy/planetsData';
import {
  BodyAstrophysicsTelemetry,
  HeliocentricState,
  SolarBarycenterTelemetry,
} from '../astronomy/ephemeris';
import { ExoticOrbitalTelemetry, GalacticState } from '../astronomy/galactic';
import { MissionPlanResult } from '../astronomy/orbitalMission';
import {
  GravityWellAssembly,
  MoonAssembly,
  PlanetAssembly,
  SolarFlaresAssembly,
  SolarWindAssembly,
  SunAssembly,
} from './celestialModels';
import { CometAssembly } from './cometModels';
import { ConstellationsAssembly } from './constellationModels';
import { DistantStarField } from './distantStarField';
import { ExoticBodyAssembly } from './exoticModels';
import { MilkyWayAssembly } from './milkyWayModels';
import { Ton618Assembly, WarpStreaksAssembly } from './quasarModels';
import { SpacecraftAssembly } from './spacecraftModels';
import { SpacetimeMatrixAssembly, SpacetimeMassWell, SpacetimeMatrixMode } from './spacetimeMatrix';
import { NeighborhoodStageHandles } from './neighborhoodTier';
import { NeighborhoodControlsState } from './stellarModels';
import { SolarSkyBridgeAssembly } from './solarSkyBridge';
import type { ExtragalacticTier } from '../astronomy/extragalacticCatalog';
import type { ExtragalacticStageHandles } from './extragalacticModels';
import type { CosmicWebSettings } from '../astronomy/cosmicWebConfig';
import type { SpaceshipControlState, SpaceshipTelemetry } from './playerSpaceship';
import type { PickedSkyStar } from '../astronomy/starSpatialIndex';
import type {
  AutoMarkersDomController,
  MarkerMode,
  MarsLayerMode,
  ScaleMode,
} from '../components/AutoMarkersOverlay';
import type { EphemerisFrame } from '../astronomy/horizonsVectors';
import type { SkySurveyId } from '../astronomy/healpix';
import type { HipsSkyDomeHandle } from './hipsSkyDome';
import type { TrekTileRuntimeHandle } from './trekTileRuntime';
import type { SolarEngineTelemetry, SolarWasmBridgeHandle } from './solarWasmBridge';

export type DeepSpaceStage = ExoticBodyId | 'ton618';
export type ViewMode =
  | 'solar'
  | 'neighborhood'
  | 'milkyway'
  | ExtragalacticTier
  | DeepSpaceStage;
export type CameraMode = 'orbit' | 'free';
export type GraphicsTheme = 'natural' | 'vibrant' | 'spectral';
export type ExposureMode = 'auto-hdr' | 'physical-irradiance';
export type MilkyWayZoomKind = 'in' | 'out' | 'core' | 'disk' | 'halo';
export type CameraPresetKind =
  | 'ecliptic-top'
  | 'ecliptic-edge'
  | 'north-pole'
  | 'apex'
  | 'ton618-core'
  | 'ton618-disk'
  | 'ton618-jet'
  | 'hero-core'
  | 'hero-disk'
  | 'hero-companion';

export interface SpacetimeMatrixProbe {
  active: boolean;
  isCursorHover: boolean;
  distanceUnits: number;
  physicalDistanceLabel: string;
  curvaturePct: number;
  escapeVelKmS: number;
  escapeFractionC: number;
  timeDilationFactor: number;
  anchorLabel: string;
}

export interface SimulationSnapshot {
  julianDate: number;
  utcDate: Date;
  planetStates: Record<string, HeliocentricState>;
  planetaryPhysics: Record<string, BodyAstrophysicsTelemetry>;
  barycenterOffset: SolarBarycenterTelemetry;
  galacticState: GalacticState;
  exoticStates: Record<string, ExoticOrbitalTelemetry>;
  matrixProbe: SpacetimeMatrixProbe | null;
  cameraAzimuthDeg: number;
  cameraElevationDeg: number;
  cameraDistanceUnits: number;
  engineTelemetry?: SolarEngineTelemetry;
}

export interface NeighborhoodWaypointRequest {
  raHours: number;
  decDeg: number;
  distanceLy: number;
  label: string;
  nonce: number;
}

export interface CosmicScaleSeekRequest {
  u: number;
  nonce: number;
  focusEarth?: boolean;
}

export interface CosmicTourRuntimeState {
  playing: boolean;
  direction: 'out' | 'in';
  speed: 0.5 | 1 | 2;
}

export interface SeamlessHandoffState {
  active: boolean;
  toStage: 'solar' | 'neighborhood' | 'milkyway' | ExtragalacticTier;
  dirVec: { x: number; y: number; z: number };
  targetStellarId: string | null;
  targetDistUnits?: number;
  preserveView?: boolean;
  consumedStage?: ViewMode;
  consumedAt?: number;
}

export interface SolarSystemCanvasProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  helicalMode: boolean;
  graphicsTheme: GraphicsTheme;
  exposureMode: ExposureMode;
  resolutionPreset?: ResolutionPreset;
  qualityOverride?: QualityOverride;
  onResolutionMeta?: (meta: FourKSupportResult) => void;
  onResolutionStatus?: (status: ResolutionStatus) => void;
  onQualityStatus?: (status: {
    tier: QualityTier;
    autoTier: QualityTier;
    renderScale: number;
    probeMs: number;
  }) => void;
  selectedId: CelestialBodyId | null;
  selectedStellarId: string | null;
  selectedLocalBodyId: string | null;
  selectedExtragalacticId?: string | null;
  extragalacticFocusNonce?: number;
  cosmicScaleSeekRequest?: CosmicScaleSeekRequest | null;
  cosmicTour?: CosmicTourRuntimeState;
  cosmicWebSettings?: CosmicWebSettings;
  neighborhoodControls: NeighborhoodControlsState;
  neighborhoodFlyNonce: number;
  neighborhoodWaypoint: NeighborhoodWaypointRequest | null;
  exportPngNonce: number;
  isPlaying: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showGuides?: boolean;
  showIllustrative?: boolean;
  showBelts: boolean;
  showLabels: boolean;
  showGravityWell: boolean;
  showSpacetimeMatrix: boolean;
  matrixMode: SpacetimeMatrixMode;
  matrixWarpStrength: number;
  showVectors: boolean;
  showConstellations: boolean;
  showSolarFlares: boolean;
  trueScalePlanets?: boolean;
  scaleMode?: ScaleMode;
  markerMode?: MarkerMode;
  skySurvey?: SkySurveyId;
  marsLayer?: MarsLayerMode;
  ephemerisFrame?: EphemerisFrame;
  autoMarkersControllerRef?: React.MutableRefObject<AutoMarkersDomController | null>;
  overviewNonce: number;
  flyToNonce: number;
  syncLiveNonce: number;
  destinationWarpNonce: number;
  cameraPresetRequest: { preset: CameraPresetKind; nonce: number } | null;
  zoomRequest: { factor: number; nonce: number } | null;
  milkyWayZoomRequest: { kind: MilkyWayZoomKind; nonce: number } | null;
  epochJumpRequest: { jd: number; nonce: number } | null;
  onSelectBody: (id: CelestialBodyId | null) => void;
  onSelectStellarId: (id: string | null) => void;
  onSelectLocalBody: (localBodyId: string | null, parentStellarId?: string | null) => void;
  onSelectExtragalacticId?: (id: string | null) => void;
  onPickSkyStar?: (star: PickedSkyStar | null) => void;
  onAutoCaptureStellar?: (stellarId: string | null) => void;
  onSolarBridgeHandoff?: (
    toStage: 'solar' | 'neighborhood',
    dirVec: { x: number; y: number; z: number },
    targetStellarId?: string | null,
    silentRelease?: boolean
  ) => void;
  onCosmicTierHandoff?: (
    toStage: 'solar' | 'neighborhood' | 'milkyway' | ExtragalacticTier,
    targetDistUnits: number,
    dirVec: { x: number; y: number; z: number }
  ) => void;
  onUserInterruptTour?: () => void;
  onSimulationTick: (snapshot: SimulationSnapshot) => void;
  onFlySpeedChange?: (speed: number) => void;
  onWarpProgress?: (status: {
    active: boolean;
    progress: number;
    fromStage: ViewMode;
    toStage: ViewMode;
  }) => void;
  roomPeers?: ReadonlyArray<{
    id: string;
    callsign: string;
    color: string;
    tier: string;
    exoplanetName: string | null;
    exoplanetMode?: 'orbit' | 'surface' | null;
    cameraPos: [number, number, number] | null;
    cameraTarget: [number, number, number] | null;
    shipActive?: boolean;
    shipHull?: string;
    shipBoosting?: boolean;
  }>;
  selfPeerId?: string | null;
  peerWarpRequest?: {
    pos: [number, number, number];
    target: [number, number, number];
    nonce: number;
  } | null;
  remoteCameraPose?: {
    pos: [number, number, number];
    target: [number, number, number];
  } | null;
  followLeader?: boolean;
  onUserBreakFollow?: () => void;
  onCameraPose?: (pos: [number, number, number], target: [number, number, number]) => void;
  spaceship?: SpaceshipControlState;
  onSpaceshipTelemetry?: (telemetry: SpaceshipTelemetry) => void;
  missionPlan?: MissionPlanResult | null;
  missionArcVisible?: boolean;
  missionProgress?: number;
  paused?: boolean;
}

export interface CanvasRuntimeProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  helicalMode: boolean;
  graphicsTheme: GraphicsTheme;
  exposureMode: ExposureMode;
  resolutionPreset?: ResolutionPreset;
  qualityOverride?: QualityOverride;
  onResolutionStatus?: (status: ResolutionStatus) => void;
  onQualityStatus?: (status: {
    tier: QualityTier;
    autoTier: QualityTier;
    renderScale: number;
    probeMs: number;
  }) => void;
  selectedId: CelestialBodyId | null;
  selectedStellarId: string | null;
  selectedLocalBodyId: string | null;
  selectedExtragalacticId?: string | null;
  cosmicTour?: CosmicTourRuntimeState;
  cosmicWebSettings?: CosmicWebSettings;
  neighborhoodControls: NeighborhoodControlsState;
  isPlaying: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showGuides?: boolean;
  showIllustrative?: boolean;
  showBelts: boolean;
  showLabels: boolean;
  showGravityWell: boolean;
  showSpacetimeMatrix: boolean;
  matrixMode: SpacetimeMatrixMode;
  matrixWarpStrength: number;
  showVectors: boolean;
  showConstellations: boolean;
  showSolarFlares: boolean;
  trueScalePlanets?: boolean;
  scaleMode?: ScaleMode;
  markerMode?: MarkerMode;
  skySurvey?: SkySurveyId;
  marsLayer?: MarsLayerMode;
  ephemerisFrame?: EphemerisFrame;
  autoMarkersControllerRef?: React.MutableRefObject<AutoMarkersDomController | null>;
  onSelectBody: (id: CelestialBodyId | null) => void;
  onSelectStellarId: (id: string | null) => void;
  onSelectLocalBody: (localBodyId: string | null, parentStellarId?: string | null) => void;
  onSelectExtragalacticId?: (id: string | null) => void;
  onPickSkyStar?: (star: PickedSkyStar | null) => void;
  onAutoCaptureStellar?: (stellarId: string | null) => void;
  onSolarBridgeHandoff?: (
    toStage: 'solar' | 'neighborhood',
    dirVec: { x: number; y: number; z: number },
    targetStellarId?: string | null,
    silentRelease?: boolean
  ) => void;
  onCosmicTierHandoff?: (
    toStage: 'solar' | 'neighborhood' | 'milkyway' | ExtragalacticTier,
    targetDistUnits: number,
    dirVec: { x: number; y: number; z: number }
  ) => void;
  onUserInterruptTour?: () => void;
  onSimulationTick: (snapshot: SimulationSnapshot) => void;
  onFlySpeedChange?: (speed: number) => void;
  onWarpProgress?: (status: {
    active: boolean;
    progress: number;
    fromStage: ViewMode;
    toStage: ViewMode;
  }) => void;
  spaceship?: SpaceshipControlState;
  onSpaceshipTelemetry?: (telemetry: SpaceshipTelemetry) => void;
  paused?: boolean;
}

export interface TransitionState {
  active: boolean;
  targetId: CelestialBodyId | null;
  stellarTargetId?: string | null;
  localBodyTargetId?: string | null;
  extragalacticTargetId?: string | null;
  toOverview: boolean;
  customPos: THREE.Vector3 | null;
  customTarget: THREE.Vector3 | null;
  protectUntil?: number;
}

export interface WarpRequestState {
  nonce: number;
  fromStage: ViewMode;
  toStage: ViewMode;
}

export interface WarpState {
  active: boolean;
  fromStage: ViewMode;
  toStage: ViewMode;
  progress: number;
  duration: number;
  startPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  ctrl1: THREE.Vector3;
  ctrl2: THREE.Vector3;
}

export interface MilkyWayStageHandles {
  milkyWay: MilkyWayAssembly;
  milkyWayInteractables: THREE.Object3D[];
  exoticAssemblies: Record<ExoticBodyId, ExoticBodyAssembly>;
  constellations: ConstellationsAssembly;
}

export interface Ton618StageHandles {
  ton618: Ton618Assembly;
  ton618Interactables: THREE.Object3D[];
}

export interface SolarSceneHandles {
  container: HTMLDivElement;
  viewportEl: HTMLElement;
  prefersReducedMotion: boolean;
  isSoftwareGl: boolean;
  isMobileDevice: boolean;
  maxRenderDim: number;
  systemSpecs: SystemSpecInfo;
  fourKSupport: FourKSupportResult;
  initialGpuTier: GpuQualityTier;
  initialQualityTier: QualityTier;
  initialQualityKnobs: QualityTierKnobs;
  gpuProbe: StartupGpuProbeResult;
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  envTex: THREE.Texture | null;
  getEnvTex: () => THREE.Texture | null;
  vizFillLight: THREE.HemisphereLight;
  camera: THREE.PerspectiveCamera;
  hdrTarget: THREE.WebGLRenderTarget | null;
  composer: EffectComposer | null;
  bloomPass: UnrealBloomPass | null;
  controls: OrbitControls;
  nebulaDome: {
    mesh: THREE.Mesh;
    material: THREE.ShaderMaterial;
  };
  hipsSkyDome: HipsSkyDomeHandle;
  trekTileRuntime: TrekTileRuntimeHandle;
  starfield: DistantStarField;
  solarGroup: THREE.Group;
  solarLight: THREE.PointLight;
  focalShadowLight: THREE.DirectionalLight;
  eclipticGrid: THREE.Group;
  gravityWell: GravityWellAssembly;
  solarWind: SolarWindAssembly;
  asteroidBelt: THREE.Group;
  asteroidBeltPhysics: {
    group: THREE.Group;
    setScaleMode: (mode: 'true-1to1' | 'comparison') => void;
    step: (params: {
      dt: number;
      shipActive: boolean;
      shipSolarPos: THREE.Vector3;
      shipSolarVel: THREE.Vector3;
      outShipRecoil: THREE.Vector3;
      shipRadius?: number;
      obstacles?: ReadonlyArray<{
        x: number;
        y: number;
        z: number;
        radius: number;
        restitution: number;
      }>;
    }) => number;
  };
  kuiperBelt: THREE.Group;
  kuiperBeltPhysics: {
    group: THREE.Group;
    setScaleMode: (mode: 'true-1to1' | 'comparison') => void;
    step: (params: {
      dt: number;
      shipActive: boolean;
      shipSolarPos: THREE.Vector3;
      shipSolarVel: THREE.Vector3;
      outShipRecoil: THREE.Vector3;
      shipRadius?: number;
      obstacles?: ReadonlyArray<{
        x: number;
        y: number;
        z: number;
        radius: number;
        restitution: number;
      }>;
    }) => number;
  };
  sun: SunAssembly;
  solarFlares: SolarFlaresAssembly;
  planets: Record<PlanetId, PlanetAssembly>;
  planetInteractables: THREE.Object3D[];
  moonMap: Map<MoonId, MoonAssembly>;
  comet: CometAssembly;
  spacecraft: Record<SpacecraftId, SpacecraftAssembly>;
  voyagerRayLine: THREE.Line;
  solarSkyBridge: SolarSkyBridgeAssembly;
  helicalGroup: THREE.Group;
  sunHelicalPositions: Float32Array;
  sunHelicalGeo: THREE.BufferGeometry;
  planetHelicalTrails: Record<
    string,
    { positions: Float32Array; geo: THREE.BufferGeometry; line: THREE.Line }
  >;
  spacetimeMatrix: SpacetimeMatrixAssembly;
  matrixWellsPool: SpacetimeMassWell[];
  matrixWellsActive: SpacetimeMassWell[];
  matrixCenterScratch: THREE.Vector3;
  warpStreaksAssembly: WarpStreaksAssembly;
  initialJd: number;
  latestStates: Record<string, HeliocentricState>;
  latestPhysics: Record<string, BodyAstrophysicsTelemetry>;
  latestExoticStates: Record<string, ExoticOrbitalTelemetry>;
  latestBarycenter: SolarBarycenterTelemetry;
  massInputs: Array<{ x: number; z: number; massWeight: number }>;
  getMilkyWayStage: () => MilkyWayStageHandles | null;
  ensureMilkyWayStage: () => MilkyWayStageHandles;
  getTon618Stage: () => Ton618StageHandles | null;
  ensureTon618Stage: () => Ton618StageHandles;
  getNeighborhoodStage: () => NeighborhoodStageHandles | null;
  ensureNeighborhoodStage: () => NeighborhoodStageHandles;
  getExtragalacticStage: () => ExtragalacticStageHandles | null;
  ensureExtragalacticStage: () => ExtragalacticStageHandles;
  setHdrMsaaSamplesZero: () => void;
  restoreHdrMsaaSamples: () => void;
  pr45Runtime: import('./pr45Runtime').Pr45RuntimeHandle;
  wasmBridge: SolarWasmBridgeHandle | null;
  disposeScene: () => void;
}

export interface SharedScratch {
  vec: THREE.Vector3;
  vec2: THREE.Vector3;
  vel: THREE.Vector3;
  grav: THREE.Vector3;
  nBody: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  target: THREE.Vector3;
  camPos: THREE.Vector3;
  prevFocus: THREE.Vector3;
  delta: THREE.Vector3;
  warpA: THREE.Vector3;
  warpDir: THREE.Vector3;
  warpSide: THREE.Vector3;
  warpEndTarget: THREE.Vector3;
  warpEndCam: THREE.Vector3;
  matrixProbe: THREE.Vector3;
  matrixProbePlane: THREE.Plane;
  euler: THREE.Euler;
  rayMouse: THREE.Vector2;
  starAnchorPos: THREE.Vector3;
}

export function createSharedScratch(): SharedScratch {
  return {
    vec: new THREE.Vector3(),
    vec2: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    grav: new THREE.Vector3(),
    nBody: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(0, 1, 0),
    target: new THREE.Vector3(),
    camPos: new THREE.Vector3(),
    prevFocus: new THREE.Vector3(),
    delta: new THREE.Vector3(),
    warpA: new THREE.Vector3(),
    warpDir: new THREE.Vector3(),
    warpSide: new THREE.Vector3(),
    warpEndTarget: new THREE.Vector3(),
    warpEndCam: new THREE.Vector3(),
    matrixProbe: new THREE.Vector3(),
    matrixProbePlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
    rayMouse: new THREE.Vector2(),
    starAnchorPos: new THREE.Vector3(),
  };
}

export function isExoticView(mode: ViewMode): mode is ExoticBodyId {
  return mode === 'pulsar' || mode === 'neutron-star' || mode === 'stephenson-218';
}

export function isDeepSpaceView(mode: ViewMode): mode is DeepSpaceStage {
  return mode === 'ton618' || isExoticView(mode);
}

export function isExtragalacticView(mode: ViewMode): mode is ExtragalacticTier {
  return (
    mode === 'localgroup' ||
    mode === 'virgo' ||
    mode === 'supercluster' ||
    mode === 'cosmicweb' ||
    mode === 'universe'
  );
}

// Relative planetary mass weights for dynamic Spacetime Gravity Well dips
export const PLANET_MASS_WEIGHTS: Record<PlanetId, number> = {
  mercury: 0.45,
  venus: 0.9,
  earth: 1.0,
  mars: 0.55,
  jupiter: 11.5,
  saturn: 6.2,
  uranus: 2.6,
  neptune: 2.8,
};

export const OVERVIEW_CAM_POS = new THREE.Vector3(34, 108, 198);
export const OVERVIEW_TARGET = new THREE.Vector3(0, 0, 0);
export const MILKY_WAY_CAM_POS = new THREE.Vector3(24, 96, 118);
export const MILKY_WAY_TARGET = new THREE.Vector3(0, 0, 0);
export const TON618_WORLD_POS = new THREE.Vector3(-240, 120, -1380);
export const TON618_HERO_OFFSET = new THREE.Vector3(16, 17, 68);
export const TON618_HERO_CAM_POS = TON618_WORLD_POS.clone().add(TON618_HERO_OFFSET);

export const HELICAL_APEX_DIR = new THREE.Vector3(0.32, 0.87, 0.37).normalize();
export const HELICAL_TRAIL_LEN = 180;
