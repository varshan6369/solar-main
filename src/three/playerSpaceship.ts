import * as THREE from 'three';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import { loadNormalizedGltfScene } from './repoAssets';
import type { ViewMode } from './solarTypes';
import type { ScaleMode } from '../components/AutoMarkersOverlay';
import { METERS_PER_SOLAR_SCENE_UNIT } from '../astronomy/ephemeris';
import { AU_KM, SPEED_OF_LIGHT_MS } from '../astronomy/floatingOrigin';
import { GALACTIC_KLY_PER_SCENE_UNIT } from '../astronomy/galactic';
import {
  EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT,
  UNIVERSE_GLY_PER_SCENE_UNIT,
} from '../astronomy/extragalacticCatalog';

const KM_PER_SOLAR_UNIT = METERS_PER_SOLAR_SCENE_UNIT / 1000;
const C_KM_S = SPEED_OF_LIGHT_MS / 1000;
const MIN_TRUE_RATIO_PLANET_MULT = 0.015;

export type ShipHullId =
  | 'interceptor'
  | 'cruiser'
  | 'saturnv'
  | 'starship'
  | 'falcon'
  | 'sentinel'
  | 'hubble'
  | 'jwst'
  | 'iss'
  | 'parker'
  | 'voyager'
  | 'cassini'
  | 'juno'
  | 'valkyrie'
  | 'solaris'
  | 'hyperion'
  | 'phantom'
  | 'europa_clipper';

export const SHIP_HULL_IDS: ReadonlyArray<ShipHullId> = [
  'interceptor',
  'cruiser',
  'saturnv',
  'starship',
  'falcon',
  'sentinel',
  'hubble',
  'jwst',
  'iss',
  'parker',
  'voyager',
  'cassini',
  'juno',
  'valkyrie',
  'solaris',
  'hyperion',
  'phantom',
  'europa_clipper',
];
export type ShipCameraView = 'chase' | 'cockpit' | 'wing' | 'top' | 'cinematic';

export const SHIP_CAMERA_VIEWS: ReadonlyArray<{
  id: ShipCameraView;
  label: string;
  short: string;
}> = [
  { id: 'chase', label: 'Chase', short: 'Chase' },
  { id: 'cockpit', label: 'Cockpit', short: 'Cockpit' },
  { id: 'wing', label: 'Wing Cam', short: 'Wing' },
  { id: 'top', label: 'Tactical Top', short: 'Top' },
  { id: 'cinematic', label: 'Front 3/4', short: 'Front' },
];

export const SHIP_HULL_CATALOG: ReadonlyArray<{
  id: ShipHullId;
  label: string;
  sub: string;
  glbUrl?: string;
  scale?: number;
  rot?: [number, number, number];
}> = [
  {
    id: 'parker',
    label: 'Parker Probe',
    sub: 'NASA 3D · Fastest Human Craft',
    glbUrl: '/models/parker.glb',
    scale: 1.75,
    rot: [Math.PI * 0.5, 0, 0],
  },
  {
    id: 'voyager',
    label: 'Voyager 1',
    sub: 'NASA 3D · Interstellar Explorer',
    glbUrl: '/models/voyager1.glb',
    scale: 2.0,
    rot: [Math.PI * 0.5, 0, 0],
  },
  {
    id: 'jwst',
    label: 'James Webb',
    sub: 'NASA 3D · Gold Mirror Observatory',
    glbUrl: '/models/jwst.glb',
    scale: 2.1,
    rot: [0, Math.PI, 0],
  },
  {
    id: 'iss',
    label: 'ISS Station',
    sub: 'NASA 3D · Orbital Research Station',
    glbUrl: '/models/iss.glb',
    scale: 2.35,
    rot: [0, Math.PI * 0.5, 0],
  },
  {
    id: 'hubble',
    label: 'Hubble Telescope',
    sub: 'NASA 3D · Orbital Space Telescope',
    glbUrl: '/models/hubble.glb',
    scale: 2.0,
    rot: [Math.PI * 0.5, 0, 0],
  },
  {
    id: 'cassini',
    label: 'Cassini',
    sub: 'NASA 3D · Saturn Orbiter',
    glbUrl: '/models/cassini.glb',
    scale: 1.85,
    rot: [Math.PI * 0.5, 0, 0],
  },
  {
    id: 'juno',
    label: 'Juno',
    sub: 'NASA 3D · Triple Solar-Wing Probe',
    glbUrl: '/models/juno.glb',
    scale: 2.2,
    rot: [Math.PI * 0.5, 0, 0],
  },
  {
    id: 'europa_clipper',
    label: 'Europa Clipper',
    sub: 'NASA 3D · Dual-Wing Ocean-World Probe',
    glbUrl: '/models/europa_clipper.glb',
    scale: 2.1,
    rot: [Math.PI * 0.5, 0, 0],
  },
  { id: 'interceptor', label: 'Interceptor', sub: 'Aerospace Delta Craft' },
  { id: 'cruiser', label: 'Aether Cruiser', sub: 'Dual-Ring Deep-Space Ship' },
  { id: 'saturnv', label: 'Saturn V Rocket', sub: 'Apollo Heavy-Lift 3-Stage Rocket' },
  { id: 'starship', label: 'Heavy Starship', sub: 'Stainless Heatshield Rocket' },
  { id: 'falcon', label: 'Orbital Booster', sub: 'Reusable Two-Stage Rocket' },
  { id: 'sentinel', label: 'Comm Satellite', sub: 'Dual-Array Ka-Band Satellite' },
  { id: 'valkyrie', label: 'Valkyrie X-Wing', sub: 'Forward-Swept Quad-Wing Fighter' },
  { id: 'solaris', label: 'Solaris Sailer', sub: 'Golden Hex Solar-Sail Cruiser' },
  { id: 'hyperion', label: 'Hyperion Corvette', sub: 'Twin-Nacelle Warp Explorer' },
  { id: 'phantom', label: 'Phantom Needle', sub: 'Stealth Manta Recon Craft' },
];

export interface SpaceshipControlState {
  active: boolean;
  hull: ShipHullId;
  view: ShipCameraView;
  /** Manual cruise throttle 0..1 */
  throttle: number;
  /** Auto-forward cruise toggle */
  cruise: boolean;
  /** HUD boost/warp toggle or hold */
  boosting: boolean;
  /** Increment to trigger full inertial brake stop */
  brakeNonce: number;
  /** Increment to trigger a dramatic warp-streak burst (e.g. tier jump) */
  warpBurstNonce: number;
}

export const DEFAULT_SPACESHIP_STATE: SpaceshipControlState = {
  active: false,
  hull: 'parker',
  view: 'chase',
  throttle: 0.35,
  cruise: false,
  boosting: false,
  brakeNonce: 0,
  warpBurstNonce: 0,
};

export interface SpaceshipTelemetry {
  speedLabel: string;
  warpFactor: number;
  relBeta?: number;
  rollDeg: number;
  pitchDeg: number;
  headingDeg: number;
  tierIndex: number;
  tierName: string;
  boosting: boolean;
  warpActive: boolean;
  speedNorm: number;
  nearestBodyId?: string;
  nearestBodyName?: string;
  altitudeKm?: number;
  gravityAccelMs2?: number;
  dragAccelMs2?: number;
  atmosphereDensityKgM3?: number;
  contactState?: 'clear' | 'atmosphere' | 'impact';
  timeToImpactS?: number | null;
  deltaVMs?: number;
  progradeOffsetX?: number;
  progradeOffsetY?: number;
  scaleNote?: string;
}

export interface ShipFramingMetrics {
  anchorDist: number;
  shipScale: number;
  forwardDist: number;
  noseHalfLen: number;
  extraCollisionClearance: number;
  hudHullNoseRadius: number;
}

/**
 * Computes exact true Sun-to-planet scale multiplier for a planet's `p.root` mesh so its
 * rendered radius matches `(diameterKm / sunDiameterKm) * sunSceneRadius` without artificial
 * clamping distortion on terrestrial planets.
 */
export function computePlanetTrueRatioMultiplier(
  diameterKm: number,
  baseSceneRadius: number,
  sunDiameterKm: number,
  sunSceneRadius: number
): number {
  const safeBaseR = Math.max(0.05, baseSceneRadius);
  const safeSunKm = Math.max(1, sunDiameterKm);
  const ratio = (Math.max(1, diameterKm) / safeSunKm) * (sunSceneRadius / safeBaseR);
  return Math.max(MIN_TRUE_RATIO_PLANET_MULT, ratio);
}

/**
 * Effective world-space scene radius of a Solar System body given its active root scale.
 */
export function computeEffectiveSolarBodyRadius(
  baseSceneRadius: number,
  renderScale = 1
): number {
  return Math.max(0.012, baseSceneRadius * Math.max(0.012, renderScale));
}

/**
 * Solid-body collision shell radius tight to the visible photosphere/crust/cloud-top
 * so neither spacecraft nor HUD hits oversized invisible force fields.
 */
export function computeSolidBodyCollisionRadius(
  bodyId: string,
  effectiveSceneRadius: number
): number {
  const r = Math.max(0.012, effectiveSceneRadius);
  if (bodyId === 'sun') return r * 1.08;
  return r * 1.04;
}

/**
 * Shared spacecraft framing & collision clearance geometry.
 * Ensures the attached hull remains sleek and bounded across all 8 tiers while matching
 * collision hold-off to the ship's actual forward prow reach (zero surface clipping).
 */
export function computeShipFramingMetrics(
  cameraNear: number,
  shipView: ShipCameraView,
  nearestBodyRadius?: number
): ShipFramingMetrics {
  const safeNear = Math.max(0.002, Number.isFinite(cameraNear) ? cameraNear : 0.08);
  const baseAnchorDist = Math.min(6.4, Math.max(1.85, safeNear * 3.1));
  const baseShipScale = Math.min(0.95, baseAnchorDist * 0.165);

  let shipScale = baseShipScale;
  let anchorDist = baseAnchorDist;
  if (typeof nearestBodyRadius === 'number' && Number.isFinite(nearestBodyRadius) && nearestBodyRadius > 0) {
    // Full hull length is 2 * noseHalfLen = 2.9 * shipScale.
    // Cap hull length at ~17% of the visited star/planet/moon radius (~8.5% of diameter)
    // so the spacecraft is unmistakably dwarfed by stars and celestial bodies.
    const maxScaleForBody = Math.max(0.0005, nearestBodyRadius * 0.058);
    if (maxScaleForBody < shipScale) {
      shipScale = maxScaleForBody;
      anchorDist = Math.max(shipScale * 5.2, shipScale / 0.165, safeNear * 1.45 + shipScale * 1.6);
    }
  }
  const noseHalfLen = shipScale * 1.45;

  if (shipView === 'cockpit') {
    const cockpitClearance =
      typeof nearestBodyRadius === 'number' && nearestBodyRadius > 0 && shipScale < baseShipScale
        ? Math.max(0.004, Math.min(1.2, shipScale * 1.6))
        : Math.max(0.18, Math.min(1.2, safeNear * 1.6));
    return {
      anchorDist,
      shipScale,
      forwardDist: 0,
      noseHalfLen,
      extraCollisionClearance: cockpitClearance,
      hudHullNoseRadius: cockpitClearance,
    };
  }

  const forwardDist =
    shipView === 'wing'
      ? anchorDist * 0.76
      : shipView === 'top'
        ? anchorDist * 1.18
        : shipView === 'cinematic'
          ? anchorDist * 1.12
          : anchorDist;

  return {
    anchorDist,
    shipScale,
    forwardDist,
    noseHalfLen,
    extraCollisionClearance: forwardDist + noseHalfLen,
    hudHullNoseRadius: noseHalfLen,
  };
}

export const UNIVERSE_TIERS: ReadonlyArray<{
  id: ViewMode;
  index: number;
  short: string;
  name: string;
  span: string;
}> = [
  { id: 'solar', index: 1, short: 'Solar', name: 'Solar System', span: '100 AU' },
  { id: 'neighborhood', index: 2, short: 'Stars', name: 'Stellar Neighborhood', span: '2,000 ly' },
  { id: 'milkyway', index: 3, short: 'Milky Way', name: 'Milky Way Galaxy', span: '105 kly' },
  { id: 'localgroup', index: 4, short: 'Local Grp', name: 'Local Group', span: '10 Mly' },
  { id: 'virgo', index: 5, short: 'Virgo', name: 'Virgo Supercluster', span: '110 Mly' },
  { id: 'supercluster', index: 6, short: 'Laniakea', name: 'Laniakea Supercluster', span: '520 Mly' },
  { id: 'cosmicweb', index: 7, short: 'Web', name: 'Cosmic Web', span: '2.5 Gly' },
  { id: 'universe', index: 8, short: 'Universe', name: 'Observable Universe', span: '93 Gly' },
];

/**
 * Returns local km-per-scene-unit in Solar System view:
 * - `true-1to1`: constant linear `AU_KM / TRUE_AU_SCENE_UNITS` across the entire heliocentric frame.
 * - `comparison`: local radial tangent scale derived from `r_scene(r_AU) = 5.2 + 13.6 * r_AU^0.62`.
 */
export function computeSolarSpeedScaleKmPerUnit(
  scaleMode: ScaleMode = 'true-1to1',
  sunDistSceneUnits = 18.8
): number {
  if (scaleMode !== 'comparison') {
    return KM_PER_SOLAR_UNIT;
  }
  const safeScene = Math.max(5.5, Number.isFinite(sunDistSceneUnits) ? sunDistSceneUnits : 18.8);
  const rAU = Math.pow((safeScene - 5.2) / 13.6, 1 / 0.62);
  const clampedAU = Math.max(0.08, Math.min(80, rAU));
  const localUnitsPerAU = 13.6 * 0.62 * Math.pow(clampedAU, 0.62 - 1);
  return AU_KM / Math.max(0.5, localUnitsPerAU);
}

export function formatShipPhysicalSpeed(
  viewMode: ViewMode,
  unitsPerSec: number,
  options?: { scaleMode?: ScaleMode; sunDistSceneUnits?: number }
): string {
  const s = Math.max(0, unitsPerSec);
  if (s < 0.001) return '0 km/s';
  switch (viewMode) {
    case 'solar': {
      const kmPerUnit = computeSolarSpeedScaleKmPerUnit(
        options?.scaleMode ?? 'true-1to1',
        options?.sunDistSceneUnits
      );
      const kmS = s * kmPerUnit;
      const fracC = kmS / C_KM_S;
      if (fracC >= 1.2) return `${fracC.toFixed(1)} c`;
      if (fracC >= 0.1) return `${fracC.toFixed(2)} c`;
      return `${Math.round(kmS).toLocaleString('en-US')} km/s`;
    }
    case 'neighborhood': {
      // Neighborhood uses light-years directly (1 unit = 1 ly)
      const lyS = s;
      if (lyS < 0.1) return `${(lyS * 365.25).toFixed(1)} ld/s`;
      return `${lyS.toFixed(2)} ly/s`;
    }
    case 'milkyway': {
      // Authoritative galactic map: 1 scene unit = 500 ly = 0.50 kly
      const klyS = s * GALACTIC_KLY_PER_SCENE_UNIT;
      if (klyS < 1) return `${Math.round(klyS * 1000)} ly/s`;
      return `${klyS.toFixed(2)} kly/s`;
    }
    case 'localgroup': {
      const mlyS = s * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.localgroup;
      if (mlyS < 0.5) return `${Math.round(mlyS * 1000)} kly/s`;
      return `${mlyS.toFixed(2)} Mly/s`;
    }
    case 'virgo':
      return `${(s * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.virgo).toFixed(1)} Mly/s`;
    case 'supercluster':
      return `${(s * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.supercluster).toFixed(0)} Mly/s`;
    case 'cosmicweb': {
      const mlyS = s * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.cosmicweb;
      const glyS = mlyS / 1000;
      if (glyS < 0.15) return `${Math.round(mlyS)} Mly/s`;
      return `${glyS.toFixed(2)} Gly/s`;
    }
    case 'universe':
      return `${(s * UNIVERSE_GLY_PER_SCENE_UNIT).toFixed(2)} Gly/s`;
    default: {
      const c = s * 0.18;
      return c >= 1 ? `${c.toFixed(1)} c` : `${Math.round(c * C_KM_S).toLocaleString('en-US')} km/s`;
    }
  }
}

export function getTierMeta(viewMode: ViewMode): { index: number; name: string } {
  const found = UNIVERSE_TIERS.find((t) => t.id === viewMode);
  if (found) return { index: found.index, name: found.name };
  if (viewMode === 'pulsar') return { index: 0, name: 'Crab Pulsar' };
  if (viewMode === 'neutron-star') return { index: 0, name: 'Neutron Star' };
  if (viewMode === 'stephenson-218') return { index: 0, name: 'Stephenson 2-18' };
  if (viewMode === 'ton618') return { index: 0, name: 'TON 618 Quasar' };
  return { index: 1, name: 'Solar System' };
}

/** Custom additive GLSL pulsing plasma thruster plume shader. */
function createPlasmaPlumeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uThrust: { value: 0.3 },
      uWarp: { value: 0.0 },
      uColorCore: { value: new THREE.Color('#e0f2fe') },
      uColorMid: { value: new THREE.Color('#38bdf8') },
      uColorWarp: { value: new THREE.Color('#a78bfa') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform float uThrust;
      uniform float uWarp;

      void main() {
        vUv = uv;
        vec3 pos = position;
        // Taper & subtle plasma flutter along cone length (uv.y = 1 at nozzle, 0 at tip)
        float distFromNozzle = 1.0 - uv.y;
        float flutter = sin(uTime * 38.0 - distFromNozzle * 18.0) * 0.045 * distFromNozzle * (0.4 + uThrust + uWarp);
        pos.x *= 1.0 + flutter;
        pos.z *= 1.0 - flutter * 0.8;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform float uThrust;
      uniform float uWarp;
      uniform vec3 uColorCore;
      uniform vec3 uColorMid;
      uniform vec3 uColorWarp;

      void main() {
        float axial = smoothstep(0.0, 0.92, vUv.y);
        float coreFade = pow(max(1e-4, axial), 1.5);
        float shockRings = 0.72 + 0.28 * sin(vUv.y * 34.0 + uTime * 46.0);
        float rim = pow(max(1e-4, abs(dot(vNormal, vViewDir))), 0.65);
        vec3 outerCol = mix(uColorMid, uColorWarp, clamp(uWarp * 0.85, 0.0, 1.0));
        vec3 col = mix(outerCol, uColorCore, pow(max(1e-4, axial), 3.0) * (0.65 + 0.35 * rim));
        float intensity = (0.14 + uThrust * 0.52 + uWarp * 0.35) * coreFade * shockRings * rim;
        gl_FragColor = vec4(min(col * (0.78 + uWarp * 0.32), vec3(2.2)), clamp(intensity, 0.0, 0.72));
      }
    `,
  });
}

/** Custom additive GLSL shimmering Alcubierre warp-field ring shader. */
function createWarpRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.4 },
      uWarp: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uWarp;
      void main() {
        float pulse = 0.55 + 0.45 * sin(vUv.x * 25.1327 - uTime * (6.0 + uWarp * 18.0));
        float fresnel = pow(max(1e-4, 1.0 - max(0.0, abs(dot(vNormal, vViewDir)))), 1.4);
        vec3 cCyan = vec3(0.22, 0.78, 0.99);
        vec3 cViolet = vec3(0.72, 0.55, 1.0);
        vec3 cWhite = vec3(0.94, 0.98, 1.0);
        vec3 col = mix(cCyan, cViolet, clamp(uWarp * 0.8 + fresnel * 0.3, 0.0, 1.0));
        col = mix(col, cWhite, fresnel * 0.55 * pulse);
        float alpha = (0.22 + uIntensity * 0.45 + uWarp * 0.48) * (0.5 + 0.5 * pulse) * (0.45 + 0.55 * fresnel);
        gl_FragColor = vec4(min(col * (1.2 + uWarp * 1.1), vec3(2.4)), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/** Translucent Fresnel bow-shock warp shield ahead of the ship during boost/warp. */
function createWarpBubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform float uStrength;
      void main() {
        if (uStrength < 0.01) discard;
        // Forward in ship space is -Z
        float bowMask = smoothstep(0.65, -1.0, vLocalPos.z);
        float fresnel = pow(max(1e-4, 1.0 - max(0.0, dot(vNormal, vViewDir))), 2.4);
        float ripples = 0.65 + 0.35 * sin(vLocalPos.z * 16.0 - uTime * 28.0);
        vec3 col = mix(vec3(0.22, 0.74, 0.98), vec3(0.75, 0.62, 1.0), 0.35 + 0.35 * ripples);
        col += vec3(0.35, 0.45, 0.55) * pow(max(1e-4, fresnel), 2.0);
        float alpha = bowMask * fresnel * ripples * uStrength * 0.52;
        gl_FragColor = vec4(min(col, vec3(2.2)), clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}

export interface PlayerSpaceshipRig {
  root: THREE.Group;
  update: (params: {
    camera: THREE.PerspectiveCamera;
    rawDt: number;
    ambientTime: number;
    state: SpaceshipControlState;
    viewMode: ViewMode;
    velocity: THREE.Vector3;
    yawDelta: number;
    pitchDelta: number;
    strafeInput: number;
    climbInput: number;
    forwardInput: number;
    keyBoost: boolean;
    baseFov: number;
    prefersReducedMotion: boolean;
    scaleMode?: ScaleMode;
    solarDistUnits?: number;
    nearestBodyRadius?: number;
  }) => {
    warpStreakStrength: number;
    relBeta: number;
    telemetry: SpaceshipTelemetry;
  };
  dispose: () => void;
}

export function createPlayerSpaceshipRig(
  scene: THREE.Scene,
  _renderer: THREE.WebGLRenderer
): PlayerSpaceshipRig {
  const root = new THREE.Group();
  root.name = 'player-spaceship-rig';
  root.visible = false;

  const shipPivot = new THREE.Group();
  root.add(shipPivot);

  // Ship hulls are lit exclusively by the scene's existing solarLight + PMREM IBL environment
  // (no extra PointLights added to scene, avoiding global PBR shader recompilation and planet bleed).

  // Ultra-realistic aerospace PBR material palette (weathered matte ceramic, carbon heatshield, Kapton MLI, stainless)
  const matHullWhite = new THREE.MeshStandardMaterial({
    color: '#9aa6b5',
    metalness: 0.24,
    roughness: 0.58,
    envMapIntensity: 1.05,
  });
  const matHullStainless = new THREE.MeshStandardMaterial({
    color: '#8e99a8',
    metalness: 0.88,
    roughness: 0.30,
    envMapIntensity: 1.35,
  });
  const matHullSlate = new THREE.MeshStandardMaterial({
    color: '#2c3749',
    metalness: 0.58,
    roughness: 0.52,
    envMapIntensity: 1.15,
  });
  const matHullDark = new THREE.MeshStandardMaterial({
    color: '#18202d',
    metalness: 0.38,
    roughness: 0.72,
    envMapIntensity: 0.95,
  });
  const matSolarCell = new THREE.MeshStandardMaterial({
    color: '#152e4f',
    emissive: '#0a1f3a',
    emissiveIntensity: 0.24,
    metalness: 0.68,
    roughness: 0.26,
    envMapIntensity: 1.25,
  });
  const matAccentGold = new THREE.MeshStandardMaterial({
    color: '#b5862a',
    metalness: 0.88,
    roughness: 0.34,
    envMapIntensity: 1.35,
  });
  const matAccentCyan = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.55,
    metalness: 0.2,
    roughness: 0.35,
    envMapIntensity: 1.0,
  });
  const matCanopy = new THREE.MeshPhysicalMaterial({
    color: '#0b192c',
    emissive: '#0a2742',
    emissiveIntensity: 0.2,
    metalness: 0.24,
    roughness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.92,
    envMapIntensity: 1.35,
  });
  const matStrobeRed = new THREE.MeshBasicMaterial({ color: '#e11d48' });
  const matStrobeGreen = new THREE.MeshBasicMaterial({ color: '#10b981' });

  const plumeMat = createPlasmaPlumeMaterial();
  const warpRingMat = createWarpRingMaterial();
  const warpBubbleMat = createWarpBubbleMaterial();
  const glowTex = createSoftGlowSpriteTexture(128, 2.2);
  const plumeSprites: THREE.Sprite[] = [];
  const plumeCones: THREE.Mesh[] = [];
  const strobeMeshes: THREE.Mesh[] = [];

  const addPlume = (parent: THREE.Object3D, x: number, y: number, z: number, radius: number, len: number) => {
    const coneGeo = new THREE.ConeGeometry(radius, len, 16, 8, true);
    // Point tip toward +Z (behind ship, since ship faces -Z)
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, len * 0.5);
    const cone = new THREE.Mesh(coneGeo, plumeMat);
    cone.position.set(x, y, z);
    parent.add(cone);
    plumeCones.push(cone);

    const spMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(spMat);
    sp.position.set(x, y, z + 0.06);
    sp.scale.set(radius * 4.4, radius * 4.4, 1);
    parent.add(sp);
    plumeSprites.push(sp);
  };

  // =========================================================================
  // HULL 1: HELIOS INTERCEPTOR (14-part beveled delta starfighter, faces -Z)
  // =========================================================================
  const interceptor = new THREE.Group();
  interceptor.name = 'ship-interceptor';
  {
    // Main sculpted fuselage
    const fuseGeo = new THREE.CylinderGeometry(0.16, 0.34, 1.9, 8);
    fuseGeo.rotateX(Math.PI / 2);
    fuseGeo.scale(1.18, 0.62, 1.0);
    const fuse = new THREE.Mesh(fuseGeo, matHullWhite);
    fuse.position.set(0, 0, 0.05);
    interceptor.add(fuse);

    // Tapered nose cone
    const noseGeo = new THREE.ConeGeometry(0.18, 0.92, 8);
    noseGeo.rotateX(-Math.PI / 2);
    noseGeo.scale(1.06, 0.56, 1.0);
    const nose = new THREE.Mesh(noseGeo, matHullWhite);
    nose.position.set(0, -0.02, -1.35);
    interceptor.add(nose);

    // Nose titanium sensor spike
    const spikeGeo = new THREE.CylinderGeometry(0.012, 0.028, 0.28, 8);
    spikeGeo.rotateX(Math.PI / 2);
    const spike = new THREE.Mesh(spikeGeo, matAccentGold);
    spike.position.set(0, -0.02, -1.86);
    interceptor.add(spike);

    // Dorsal armor spine
    const spineGeo = new THREE.BoxGeometry(0.18, 0.12, 1.35);
    const spine = new THREE.Mesh(spineGeo, matHullSlate);
    spine.position.set(0, 0.16, 0.28);
    interceptor.add(spine);

    // Cyan reactor strip along dorsal spine
    const stripGeo = new THREE.BoxGeometry(0.055, 0.03, 0.85);
    const strip = new THREE.Mesh(stripGeo, matAccentCyan);
    strip.position.set(0, 0.225, 0.34);
    interceptor.add(strip);

    // Tinted panoramic cockpit canopy
    const canopyGeo = new THREE.SphereGeometry(0.24, 18, 12);
    canopyGeo.scale(0.88, 0.58, 2.05);
    const canopy = new THREE.Mesh(canopyGeo, matCanopy);
    canopy.position.set(0, 0.14, -0.44);
    interceptor.add(canopy);

    // Swept beveled delta wings (left & right)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0.24, 0.55);
    wingShape.lineTo(1.56, -0.58);
    wingShape.lineTo(1.56, -0.82);
    wingShape.lineTo(0.24, -0.62);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.018,
      bevelSegments: 2,
    });
    wingGeo.rotateX(-Math.PI / 2);

    const rightWing = new THREE.Mesh(wingGeo, matHullWhite);
    rightWing.position.set(0, -0.03, 0.22);
    interceptor.add(rightWing);

    const leftWing = rightWing.clone();
    leftWing.scale.x = -1;
    interceptor.add(leftWing);

    // Dark leading-edge armor inlays + angled vertical winglets
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.46, 0);
    finShape.lineTo(0.14, 0.42);
    finShape.lineTo(-0.04, 0.36);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 1,
    });
    finGeo.rotateY(Math.PI / 2);

    for (const side of [-1, 1] as const) {
      // Twin canted tail stabilizers
      const tail = new THREE.Mesh(finGeo, matHullSlate);
      tail.position.set(side * 0.42, 0.08, 0.86);
      tail.rotation.z = side * -0.34;
      interceptor.add(tail);

      // Wingtip sensor pods
      const podGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.62, 10);
      podGeo.rotateX(Math.PI / 2);
      const pod = new THREE.Mesh(podGeo, matHullDark);
      pod.position.set(side * 1.56, -0.01, 0.88);
      interceptor.add(pod);

      // Blinking port (red) / starboard (green) navigation strobes
      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.038, 10, 8),
        side < 0 ? matStrobeRed : matStrobeGreen
      );
      strobe.position.set(side * 1.56, 0.045, 0.92);
      interceptor.add(strobe);
      strobeMeshes.push(strobe);

      // Twin turbo-ion engine nacelles
      const nacGeo = new THREE.CylinderGeometry(0.145, 0.165, 0.92, 14);
      nacGeo.rotateX(Math.PI / 2);
      const nac = new THREE.Mesh(nacGeo, matHullSlate);
      nac.position.set(side * 0.28, -0.02, 0.62);
      interceptor.add(nac);

      const nozGeo = new THREE.CylinderGeometry(0.125, 0.155, 0.18, 14);
      nozGeo.rotateX(Math.PI / 2);
      const noz = new THREE.Mesh(nozGeo, matHullDark);
      noz.position.set(side * 0.28, -0.02, 1.12);
      interceptor.add(noz);

      const ringGeo = new THREE.TorusGeometry(0.118, 0.018, 8, 18);
      const ring = new THREE.Mesh(ringGeo, matAccentCyan);
      ring.position.set(side * 0.28, -0.02, 1.19);
      interceptor.add(ring);

      addPlume(interceptor, side * 0.28, -0.02, 1.2, 0.125, 1.55);
    }

    // Center ventral auxiliary booster
    const auxGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.44, 12);
    auxGeo.rotateX(Math.PI / 2);
    const aux = new THREE.Mesh(auxGeo, matHullDark);
    aux.position.set(0, -0.14, 0.84);
    interceptor.add(aux);
    addPlume(interceptor, 0, -0.14, 1.06, 0.08, 1.05);
  }
  shipPivot.add(interceptor);

  // =========================================================================
  // HULL 2: AETHER WARP CRUISER (Alcubierre dual-ring explorer, faces -Z)
  // =========================================================================
  const cruiser = new THREE.Group();
  cruiser.name = 'ship-cruiser';
  cruiser.visible = false;
  const centrifugeGroup = new THREE.Group();
  {
    // Axial engineering spine
    const spineGeo = new THREE.CylinderGeometry(0.16, 0.22, 2.3, 14);
    spineGeo.rotateX(Math.PI / 2);
    const spine = new THREE.Mesh(spineGeo, matHullWhite);
    spine.position.set(0, 0, 0.05);
    cruiser.add(spine);

    // Forward command dish / observation module
    const dishGeo = new THREE.SphereGeometry(0.56, 24, 14);
    dishGeo.scale(1.18, 0.34, 1.28);
    const dish = new THREE.Mesh(dishGeo, matHullWhite);
    dish.position.set(0, 0.06, -0.96);
    cruiser.add(dish);

    const bridgeGeo = new THREE.CylinderGeometry(0.14, 0.22, 0.14, 16);
    const bridge = new THREE.Mesh(bridgeGeo, matCanopy);
    bridge.position.set(0, 0.22, -0.92);
    cruiser.add(bridge);

    const dishTrim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.022, 8, 32), matAccentCyan);
    dishTrim.rotation.x = Math.PI / 2;
    dishTrim.scale.set(1.06, 1.12, 1.0);
    dishTrim.position.set(0, 0.06, -0.96);
    cruiser.add(dishTrim);

    // Rotating habitat centrifuge ring
    centrifugeGroup.position.set(0, 0, -0.12);
    const habRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.065, 12, 28), matHullSlate);
    centrifugeGroup.add(habRing);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.96, 0.05), matHullWhite);
      spoke.rotation.z = (i * Math.PI) / 4;
      centrifugeGroup.add(spoke);
    }
    cruiser.add(centrifugeGroup);

    // Dual Alcubierre warp-field collector rings (structural + glowing GLSL field)
    for (const zPos of [0.36, 0.86]) {
      const outer = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.062, 14, 42), matHullWhite);
      outer.position.set(0, 0, zPos);
      cruiser.add(outer);

      const field = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.042, 12, 42), warpRingMat);
      field.position.set(0, 0, zPos);
      cruiser.add(field);
    }

    // 3 radial pylons linking spine to warp rings
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 + Math.PI / 2;
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.94, 0.66), matHullSlate);
      pylon.position.set(Math.cos(angle) * 0.48, Math.sin(angle) * 0.48, 0.61);
      pylon.rotation.z = angle - Math.PI / 2;
      cruiser.add(pylon);
    }

    // Port & starboard gold thermal radiators + strobes
    for (const side of [-1, 1] as const) {
      const rad = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.025, 0.48), matAccentGold);
      rad.position.set(side * 1.24, 0, 0.61);
      cruiser.add(rad);

      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.042, 10, 8),
        side < 0 ? matStrobeRed : matStrobeGreen
      );
      strobe.position.set(side * 1.52, 0.04, 0.61);
      cruiser.add(strobe);
      strobeMeshes.push(strobe);
    }

    // Triple rear drive bells
    const driveOffsets: Array<[number, number, number]> = [
      [0, 0.04, 1.24],
      [-0.22, -0.06, 1.22],
      [0.22, -0.06, 1.22],
    ];
    for (const [x, y, z] of driveOffsets) {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.115, 0.22, 12), matHullDark);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(x, y, z);
      cruiser.add(bell);
      addPlume(cruiser, x, y, z + 0.1, x === 0 ? 0.11 : 0.075, x === 0 ? 1.45 : 1.05);
    }
  }
  shipPivot.add(cruiser);

  // =========================================================================
  // HULL 3: SATURN V MOON ROCKET (S-IC / S-II / S-IVB / CSM / LET, faces -Z)
  // =========================================================================
  const saturnv = new THREE.Group();
  saturnv.name = 'ship-saturnv';
  saturnv.visible = false;
  {
    const sic = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.15, 20), matHullWhite);
    sic.rotation.x = Math.PI / 2;
    sic.position.z = 0.72;
    saturnv.add(sic);

    // Classic Apollo black roll-pattern bands & interstage
    const bandLower = new THREE.Mesh(new THREE.CylinderGeometry(0.244, 0.244, 0.24, 20), matHullDark);
    bandLower.rotation.x = Math.PI / 2;
    bandLower.position.z = 1.1;
    saturnv.add(bandLower);

    const inter1 = new THREE.Mesh(new THREE.CylinderGeometry(0.244, 0.244, 0.18, 20), matHullDark);
    inter1.rotation.x = Math.PI / 2;
    inter1.position.z = 0.12;
    saturnv.add(inter1);

    const sii = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.68, 20), matHullWhite);
    sii.rotation.x = Math.PI / 2;
    sii.position.z = -0.3;
    saturnv.add(sii);

    const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.22, 20), matHullDark);
    taper.rotation.x = Math.PI / 2;
    taper.position.z = -0.74;
    saturnv.add(taper);

    const sivb = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.44, 18), matHullWhite);
    sivb.rotation.x = Math.PI / 2;
    sivb.position.z = -1.06;
    saturnv.add(sivb);

    const sla = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.24, 18), matHullWhite);
    sla.rotation.x = Math.PI / 2;
    sla.position.z = -1.39;
    saturnv.add(sla);

    const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.2, 16), matHullStainless);
    sm.rotation.x = Math.PI / 2;
    sm.position.z = -1.6;
    saturnv.add(sm);

    const cm = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 16), matHullStainless);
    cm.rotation.x = -Math.PI / 2;
    cm.position.z = -1.78;
    saturnv.add(cm);

    const les = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.36, 8), matHullWhite);
    les.rotation.x = Math.PI / 2;
    les.position.z = -2.02;
    saturnv.add(les);

    // 4 S-IC stabilizing fins + fairings
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.24, 0.28), matHullDark);
      fin.position.set(Math.cos(ang) * 0.3, Math.sin(ang) * 0.3, 1.18);
      fin.rotation.z = ang - Math.PI / 2;
      saturnv.add(fin);
    }

    // 5 F-1 engine bells + plumes
    const f1Offsets: Array<[number, number]> = [
      [0, 0],
      [0.14, 0.14],
      [-0.14, 0.14],
      [0.14, -0.14],
      [-0.14, -0.14],
    ];
    for (const [x, y] of f1Offsets) {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.072, 0.16, 12), matHullSlate);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(x, y, 1.36);
      saturnv.add(bell);
    }
    addPlume(saturnv, 0, 0, 1.44, 0.19, 1.8);
  }
  shipPivot.add(saturnv);

  // =========================================================================
  // HULL 4: HEAVY STAINLESS STARSHIP (steel + ceramic heatshield, faces -Z)
  // =========================================================================
  const starship = new THREE.Group();
  starship.name = 'ship-starship';
  starship.visible = false;
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.65, 24), matHullStainless);
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.2;
    starship.add(body);

    // Black ceramic hexagonal-tile heatshield belly (ventral half)
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.286, 0.286, 1.64, 18, 1, true, Math.PI * 0.5, Math.PI),
      matHullDark
    );
    shield.rotation.x = Math.PI / 2;
    shield.rotation.y = Math.PI * 0.5;
    shield.position.z = 0.2;
    starship.add(shield);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.28, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), matHullStainless);
    nose.scale.set(1, 2.35, 1);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -0.62;
    starship.add(nose);

    const noseShield = new THREE.Mesh(
      new THREE.SphereGeometry(0.285, 18, 12, Math.PI, Math.PI, 0, Math.PI * 0.5),
      matHullDark
    );
    noseShield.scale.set(1, 2.34, 1);
    noseShield.rotation.x = -Math.PI / 2;
    noseShield.position.z = -0.62;
    starship.add(noseShield);

    // Forward & aft aero flaps
    for (const side of [-1, 1] as const) {
      const fwdFlap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.42), matHullDark);
      fwdFlap.position.set(side * 0.31, -0.02, -0.82);
      fwdFlap.rotation.y = side * 0.35;
      starship.add(fwdFlap);

      const aftFlap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.032, 0.68), matHullDark);
      aftFlap.position.set(side * 0.42, -0.04, 0.68);
      aftFlap.rotation.y = side * 0.14;
      starship.add(aftFlap);
    }

    // 3 Raptor vacuum engine bells
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 + Math.PI / 2;
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.095, 0.18, 14), matHullSlate);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(Math.cos(ang) * 0.13, Math.sin(ang) * 0.13, 1.08);
      starship.add(bell);
    }
    addPlume(starship, 0, 0, 1.16, 0.18, 1.65);
  }
  shipPivot.add(starship);

  // =========================================================================
  // HULL 5: ORBITAL BOOSTER ROCKET (reusable 2-stage + grid fins, faces -Z)
  // =========================================================================
  const falcon = new THREE.Group();
  falcon.name = 'ship-falcon';
  falcon.visible = false;
  {
    const stage1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.75, 18), matHullWhite);
    stage1.rotation.x = Math.PI / 2;
    stage1.position.z = 0.45;
    falcon.add(stage1);

    const interstage = new THREE.Mesh(new THREE.CylinderGeometry(0.164, 0.164, 0.28, 18), matHullDark);
    interstage.rotation.x = Math.PI / 2;
    interstage.position.z = -0.52;
    falcon.add(interstage);

    const stage2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.48, 18), matHullWhite);
    stage2.rotation.x = Math.PI / 2;
    stage2.position.z = -0.9;
    falcon.add(stage2);

    const fairingBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.18, 18), matHullWhite);
    fairingBase.rotation.x = Math.PI / 2;
    fairingBase.position.z = -1.23;
    falcon.add(fairingBase);

    const fairingBody = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.42, 18), matHullWhite);
    fairingBody.rotation.x = Math.PI / 2;
    fairingBody.position.z = -1.53;
    falcon.add(fairingBody);

    const fairingNose = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), matHullWhite);
    fairingNose.scale.set(1, 1.6, 1);
    fairingNose.rotation.x = -Math.PI / 2;
    fairingNose.position.z = -1.74;
    falcon.add(fairingNose);

    // 4 titanium grid fins & 4 folded carbon landing legs
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const gf = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.14), matHullSlate);
      gf.position.set(Math.cos(ang) * 0.22, Math.sin(ang) * 0.22, -0.45);
      gf.rotation.z = ang;
      falcon.add(gf);

      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.032, 0.52), matHullDark);
      leg.position.set(Math.cos(ang) * 0.175, Math.sin(ang) * 0.175, 1.05);
      leg.rotation.z = ang + Math.PI / 2;
      falcon.add(leg);
    }

    const octaweb = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.12, 16), matHullDark);
    octaweb.rotation.x = Math.PI / 2;
    octaweb.position.z = 1.36;
    falcon.add(octaweb);
    addPlume(falcon, 0, 0, 1.44, 0.14, 1.55);
  }
  shipPivot.add(falcon);

  // =========================================================================
  // HULL 6: DEEP-SPACE COMM SATELLITE (Kapton bus + dual solar arrays, -Z)
  // =========================================================================
  const sentinel = new THREE.Group();
  sentinel.name = 'ship-sentinel';
  sentinel.visible = false;
  {
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.88, 6), matAccentGold);
    bus.rotation.x = Math.PI / 2;
    sentinel.add(bus);

    const aftRing = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.14, 12), matHullSlate);
    aftRing.rotation.x = Math.PI / 2;
    aftRing.position.z = 0.5;
    sentinel.add(aftRing);

    const highGain = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.08, 0.16, 24), matHullWhite);
    highGain.rotation.x = -Math.PI / 2;
    highGain.position.set(0, 0.04, -0.56);
    sentinel.add(highGain);

    const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.036, 0.34, 10), matHullSlate);
    feedHorn.rotation.x = Math.PI / 2;
    feedHorn.position.set(0, 0.04, -0.76);
    sentinel.add(feedHorn);

    // Dual articulated blue-silicon solar array wings with aluminum trusses
    for (const side of [-1, 1] as const) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8), matHullStainless);
      boom.rotation.z = Math.PI / 2;
      boom.position.set(side * 0.5, 0, 0.05);
      sentinel.add(boom);

      for (let p = 0; p < 3; p++) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.018, 0.44), matSolarCell);
        panel.position.set(side * (0.94 + p * 0.55), 0, 0.05);
        sentinel.add(panel);

        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.535, 0.012, 0.455), matHullSlate);
        frame.position.set(side * (0.94 + p * 0.55), -0.008, 0.05);
        sentinel.add(frame);
      }

      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 8, 8),
        side < 0 ? matStrobeRed : matStrobeGreen
      );
      strobe.position.set(side * 2.34, 0.035, 0.05);
      sentinel.add(strobe);
      strobeMeshes.push(strobe);
    }

    // Side Ka-band relay dish
    const subDish = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.05, 0.09, 18), matHullWhite);
    subDish.position.set(0, 0.48, -0.1);
    subDish.rotation.x = -0.35;
    sentinel.add(subDish);

    // Subtle xenon Hall-effect ion thruster plume
    addPlume(sentinel, 0, 0, 0.6, 0.08, 0.95);
  }
  shipPivot.add(sentinel);

  // =========================================================================
  // HULL 7: VALKYRIE X-WING (forward-swept quad-wing delta fighter, faces -Z)
  // =========================================================================
  const matAccentViolet = new THREE.MeshStandardMaterial({
    color: '#c084fc',
    emissive: '#9333ea',
    emissiveIntensity: 0.72,
    metalness: 0.25,
    roughness: 0.3,
  });
  const matSailGold = new THREE.MeshPhysicalMaterial({
    color: '#d9a441',
    emissive: '#6e450c',
    emissiveIntensity: 0.22,
    metalness: 0.78,
    roughness: 0.22,
    clearcoat: 0.6,
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide,
  });

  const valkyrie = new THREE.Group();
  valkyrie.name = 'ship-valkyrie';
  valkyrie.visible = false;
  {
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.28, 2.1, 6),
      matHullDark
    );
    core.rotation.x = Math.PI / 2;
    core.scale.set(1.18, 0.68, 1.0);
    valkyrie.add(core);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.17, 1.05, 6), matHullSlate);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1.05, 0.62, 1.0);
    nose.position.set(0, -0.02, -1.52);
    valkyrie.add(nose);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), matCanopy);
    canopy.scale.set(0.86, 0.54, 1.95);
    canopy.position.set(0, 0.14, -0.45);
    valkyrie.add(canopy);

    const dorsalSpine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1.35), matHullStainless);
    dorsalSpine.position.set(0, 0.18, 0.42);
    valkyrie.add(dorsalSpine);

    // Quad X-canted forward-swept wings + wingtip plasma cannon pods
    for (const sideX of [-1, 1] as const) {
      for (const sideY of [-1, 1] as const) {
        const wingPivot = new THREE.Group();
        wingPivot.position.set(sideX * 0.18, sideY * 0.08, 0.36);
        wingPivot.rotation.z = sideX * sideY * 0.38;

        const wing = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.036, 0.52), matHullSlate);
        wing.position.set(sideX * 0.78, 0, -0.22);
        wing.rotation.y = sideX * 0.36;
        wingPivot.add(wing);

        const trim = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.042, 0.06), matAccentCyan);
        trim.position.set(sideX * 0.78, 0, -0.46);
        trim.rotation.y = sideX * 0.36;
        wingPivot.add(trim);

        const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.92, 8), matHullStainless);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(sideX * 1.48, 0, -0.48);
        wingPivot.add(pod);

        const tip = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 8, 8),
          sideX < 0 ? matStrobeRed : matStrobeGreen
        );
        tip.position.set(sideX * 1.48, 0, -0.94);
        wingPivot.add(tip);
        if (sideY > 0) strobeMeshes.push(tip);

        valkyrie.add(wingPivot);
      }
    }

    // Triple rear plasma afterburners
    for (const ox of [-0.26, 0, 0.26]) {
      const oy = ox === 0 ? 0.04 : -0.02;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.24, 12), matHullDark);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(ox, oy, 1.12);
      valkyrie.add(nozzle);
      addPlume(valkyrie, ox, oy, 1.24, ox === 0 ? 0.105 : 0.08, ox === 0 ? 1.55 : 1.2);
    }
  }
  shipPivot.add(valkyrie);

  // =========================================================================
  // HULL 8: SOLARIS SAILER (golden hexagonal gossamer solar-sail cruiser, -Z)
  // =========================================================================
  const solaris = new THREE.Group();
  solaris.name = 'ship-solaris';
  solaris.visible = false;
  const solarisSailGroup = new THREE.Group();
  {
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.24, 2.35, 8), matHullStainless);
    spire.rotation.x = Math.PI / 2;
    spire.position.z = -0.1;
    solaris.add(spire);

    const bowOrb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), matAccentGold);
    bowOrb.position.set(0, 0, -1.32);
    solaris.add(bowOrb);

    const reactorBand = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 10, 24), matAccentCyan);
    reactorBand.position.set(0, 0, 0.92);
    solaris.add(reactorBand);

    const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 12), matAccentGold);
    coreGlow.rotation.x = Math.PI / 2;
    coreGlow.position.set(0, 0, 0.25);
    solaris.add(coreGlow);

    // 6 translucent hexagonal golden solar sail petals arranged radially
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0.24);
    petalShape.lineTo(0.46, 0.72);
    petalShape.lineTo(0.32, 1.92);
    petalShape.lineTo(-0.32, 1.92);
    petalShape.lineTo(-0.46, 0.72);
    petalShape.closePath();
    const petalGeo = new THREE.ShapeGeometry(petalShape);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const arm = new THREE.Group();
      arm.rotation.z = ang;

      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, 1.98, 6), matHullStainless);
      spar.position.set(0, 1.02, 0.22);
      spar.rotation.x = 0.28;
      arm.add(spar);

      const sail = new THREE.Mesh(petalGeo, matSailGold);
      sail.position.set(0, 0.06, 0.22);
      sail.rotation.x = 0.28;
      arm.add(sail);

      solarisSailGroup.add(arm);
    }
    solaris.add(solarisSailGroup);

    const xenonNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.22, 16), matHullDark);
    xenonNozzle.rotation.x = Math.PI / 2;
    xenonNozzle.position.z = 1.1;
    solaris.add(xenonNozzle);
    addPlume(solaris, 0, 0, 1.22, 0.14, 1.65);
  }
  shipPivot.add(solaris);

  // =========================================================================
  // HULL 9: HYPERION CORVETTE (heavy twin-nacelle warp explorer, faces -Z)
  // =========================================================================
  const hyperion = new THREE.Group();
  hyperion.name = 'ship-hyperion';
  hyperion.visible = false;
  const hyperionRadar = new THREE.Group();
  {
    const prow = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 1.75), matHullWhite);
    prow.position.set(0, 0, -0.35);
    hyperion.add(prow);

    const prowBevel = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.85, 4), matHullSlate);
    prowBevel.rotation.x = -Math.PI / 2;
    prowBevel.rotation.z = Math.PI / 4;
    prowBevel.scale.set(1.18, 0.52, 1.0);
    prowBevel.position.set(0, 0, -1.62);
    hyperion.add(prowBevel);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.26, 0.68), matHullStainless);
    bridge.position.set(0, 0.27, -0.2);
    hyperion.add(bridge);

    const bridgeWindow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.06), matAccentCyan);
    bridgeWindow.position.set(0, 0.31, -0.54);
    hyperion.add(bridgeWindow);

    // Rotating dorsal sensor array
    hyperionRadar.position.set(0, 0.48, -0.15);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.22, 8), matHullDark);
    hyperionRadar.add(mast);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.04, 0.08, 16), matAccentGold);
    dish.position.set(0, 0.14, 0);
    dish.rotation.x = 0.5;
    hyperionRadar.add(dish);
    hyperion.add(hyperionRadar);

    // Twin outboard warp nacelles + plasma rails + quad ion drives
    for (const side of [-1, 1] as const) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.09, 0.36), matHullSlate);
      pylon.position.set(side * 0.68, 0.04, 0.24);
      pylon.rotation.z = side * 0.2;
      hyperion.add(pylon);

      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.25, 12), matHullWhite);
      nacelle.rotation.x = Math.PI / 2;
      nacelle.position.set(side * 1.12, 0.14, 0.48);
      hyperion.add(nacelle);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 1.92), matAccentCyan);
      rail.position.set(side * 1.12, 0.29, 0.46);
      hyperion.add(rail);

      const ram = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), matAccentGold);
      ram.position.set(side * 1.12, 0.14, -0.64);
      hyperion.add(ram);

      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 8),
        side < 0 ? matStrobeRed : matStrobeGreen
      );
      strobe.position.set(side * 1.32, 0.14, 0.45);
      hyperion.add(strobe);
      strobeMeshes.push(strobe);

      addPlume(hyperion, side * 1.12, 0.14, 1.62, 0.14, 1.6);
      addPlume(hyperion, side * 0.28, -0.02, 0.85, 0.09, 1.15);
    }

    const aftBlock = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.3, 0.56), matHullDark);
    aftBlock.position.set(0, 0, 0.56);
    hyperion.add(aftBlock);
  }
  shipPivot.add(hyperion);

  // =========================================================================
  // HULL 10: PHANTOM NEEDLE (stealth manta-ray recon craft, faces -Z)
  // =========================================================================
  const phantom = new THREE.Group();
  phantom.name = 'ship-phantom';
  phantom.visible = false;
  {
    const mantaShape = new THREE.Shape();
    mantaShape.moveTo(0, 1.85);
    mantaShape.lineTo(0.32, 0.72);
    mantaShape.lineTo(1.78, -0.58);
    mantaShape.lineTo(1.22, -0.82);
    mantaShape.lineTo(0.45, -0.52);
    mantaShape.lineTo(0, -0.95);
    mantaShape.lineTo(-0.45, -0.52);
    mantaShape.lineTo(-1.22, -0.82);
    mantaShape.lineTo(-1.78, -0.58);
    mantaShape.lineTo(-0.32, 0.72);
    mantaShape.closePath();

    const mantaGeo = new THREE.ExtrudeGeometry(mantaShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    mantaGeo.rotateX(-Math.PI / 2);
    mantaGeo.translate(0, -0.07, 0);
    const mantaHull = new THREE.Mesh(mantaGeo, matHullDark);
    phantom.add(mantaHull);

    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), matCanopy);
    visor.scale.set(1.05, 0.45, 2.2);
    visor.position.set(0, 0.11, -0.62);
    phantom.add(visor);

    // Glowing violet stealth chevron trim
    for (const side of [-1, 1] as const) {
      const chevron = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.032, 0.055), matAccentViolet);
      chevron.position.set(side * 0.72, 0.12, -0.15);
      chevron.rotation.y = side * -0.74;
      phantom.add(chevron);

      const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.46, 0.62), matHullSlate);
      vTail.position.set(side * 0.56, 0.22, 0.64);
      vTail.rotation.z = side * -0.55;
      phantom.add(vTail);

      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.034, 8, 8),
        side < 0 ? matStrobeRed : matStrobeGreen
      );
      strobe.position.set(side * 1.72, 0.02, 0.58);
      phantom.add(strobe);
      strobeMeshes.push(strobe);

      addPlume(phantom, side * 0.28, 0.0, 0.92, 0.095, 1.48);
    }

    const pitot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.022, 0.62, 6), matHullStainless);
    pitot.rotation.x = Math.PI / 2;
    pitot.position.set(0, -0.01, -2.08);
    phantom.add(pitot);
  }
  shipPivot.add(phantom);

  // =========================================================================
  // HULL 3: NASA CASSINI GLB (real free bundled NASA 3D model + fallback)
  // =========================================================================
  const cassini = new THREE.Group();
  cassini.name = 'ship-cassini';
  cassini.visible = false;
  const cassiniFallback = new THREE.Group();
  {
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.9, 10), matAccentGold);
    bus.rotation.x = Math.PI / 2;
    cassiniFallback.add(bus);

    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.12, 0.22, 22),
      matHullWhite
    );
    dish.rotation.x = -Math.PI / 2;
    dish.position.set(0, 0, -0.52);
    cassiniFallback.add(dish);

    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.35, 8), matHullSlate);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(0.65, 0.05, 0.1);
    cassiniFallback.add(boom);
  }
  cassini.add(cassiniFallback);
  addPlume(cassini, 0, 0, 0.72, 0.11, 1.4);
  for (const side of [-1, 1] as const) {
    const strobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 8),
      side < 0 ? matStrobeRed : matStrobeGreen
    );
    strobe.position.set(side * 0.78, 0.12, 0.15);
    cassini.add(strobe);
    strobeMeshes.push(strobe);
  }
  shipPivot.add(cassini);

  const nasaSlots = new Map<
    ShipHullId,
    { group: THREE.Group; loaded: boolean; url: string; scale: number; rot: [number, number, number] }
  >();
  let disposed = false;

  for (const spec of SHIP_HULL_CATALOG) {
    if (!spec.glbUrl) continue;
    if (spec.id === 'cassini') {
      nasaSlots.set('cassini', {
        group: cassini,
        loaded: false,
        url: spec.glbUrl,
        scale: spec.scale ?? 1.85,
        rot: spec.rot ?? [Math.PI * 0.5, 0, 0],
      });
      continue;
    }
    const g = new THREE.Group();
    g.name = `ship-${spec.id}`;
    g.visible = false;
    const fb = cassiniFallback.clone();
    fb.name = 'fallback';
    g.add(fb);
    addPlume(g, 0, 0, 0.78, 0.1, 1.35);
    shipPivot.add(g);
    nasaSlots.set(spec.id, {
      group: g,
      loaded: false,
      url: spec.glbUrl,
      scale: spec.scale ?? 1.9,
      rot: spec.rot ?? [Math.PI * 0.5, 0, 0],
    });
  }

  const ensureNasaHullGlb = (hullId: ShipHullId) => {
    const slot = nasaSlots.get(hullId);
    if (!slot || slot.loaded || disposed) return;
    slot.loaded = true;
    void loadNormalizedGltfScene(slot.url)
      .then((m) => m ?? loadNormalizedGltfScene('/models/voyager1.glb'))
      .then((model) => {
        if (disposed || !model) return;
        model.scale.setScalar(slot.scale);
        model.rotation.set(slot.rot[0], slot.rot[1], slot.rot[2]);
        // Calibrate NASA GLB PBR materials so they look crisp and realistic, not washed-out bright
        model.traverse((node) => {
          if (node instanceof THREE.Mesh && node.material) {
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
                m.envMapIntensity = Math.max(0.85, Math.min(m.envMapIntensity ?? 1, 1.2));
                if (m.emissiveIntensity > 0.35) m.emissiveIntensity = 0.35;
                m.roughness = Math.max(m.roughness, 0.28);
                m.color.multiplyScalar(0.92);
                m.needsUpdate = true;
              }
            }
          }
        });
        slot.group.add(model);
        if (hullId === 'cassini') {
          cassiniFallback.visible = false;
        } else {
          const fb = slot.group.getObjectByName('fallback');
          if (fb) fb.visible = false;
        }
      })
      .catch(() => {
        // Keep clean procedural fallback
      });
  };

  // Bow-shock warp bubble surrounding active hull
  const bubbleGeo = new THREE.SphereGeometry(1.72, 24, 18);
  bubbleGeo.scale(1.05, 0.62, 1.32);
  const warpBubble = new THREE.Mesh(bubbleGeo, warpBubbleMat);
  warpBubble.position.set(0, 0, -0.15);
  warpBubble.visible = false;
  shipPivot.add(warpBubble);

  scene.add(root);

  // Damped spring state for organic banking & flight feel
  let bankRoll = 0;
  let pitchOffset = 0;
  let yawOffset = 0;
  let recoilZ = 0;
  let smoothThrust = 0.2;
  let smoothWarp = 0;
  let warpBurstEnergy = 0;
  let lastWarpBurstNonce = 0;
  let smoothFov = 48;
  let wasActive = false;

  const fwdScratch = new THREE.Vector3();
  const rightScratch = new THREE.Vector3();
  const upScratch = new THREE.Vector3();

  const update: PlayerSpaceshipRig['update'] = ({
    camera,
    rawDt,
    ambientTime,
    state,
    viewMode,
    velocity,
    yawDelta,
    pitchDelta,
    strafeInput,
    climbInput,
    forwardInput,
    keyBoost,
    baseFov,
    prefersReducedMotion,
    scaleMode,
    solarDistUnits,
    nearestBodyRadius,
  }) => {
    const dt = Math.min(0.06, Math.max(0.001, rawDt));

    if (state.warpBurstNonce !== lastWarpBurstNonce) {
      lastWarpBurstNonce = state.warpBurstNonce;
      warpBurstEnergy = 1.0;
    }

    if (!state.active) {
      if (wasActive) {
        wasActive = false;
        root.visible = false;
        if (Math.abs(camera.fov - baseFov) > 0.05) {
          camera.fov = baseFov;
          camera.updateProjectionMatrix();
        }
      }
      return {
        warpStreakStrength: 0,
        relBeta: 0,
        telemetry: {
          speedLabel: '0 km/s',
          warpFactor: 0,
          relBeta: 0,
          rollDeg: 0,
          pitchDeg: 0,
          headingDeg: 0,
          tierIndex: getTierMeta(viewMode).index,
          tierName: getTierMeta(viewMode).name,
          boosting: false,
          warpActive: false,
          speedNorm: 0,
        },
      };
    }

    if (!wasActive) {
      wasActive = true;
      smoothFov = camera.fov || baseFov;
    }

    // Active hull visibility (on-demand NASA GLB fetch only when selected)
    interceptor.visible = state.hull === 'interceptor';
    cruiser.visible = state.hull === 'cruiser';
    saturnv.visible = state.hull === 'saturnv';
    starship.visible = state.hull === 'starship';
    falcon.visible = state.hull === 'falcon';
    sentinel.visible = state.hull === 'sentinel';
    valkyrie.visible = state.hull === 'valkyrie';
    solaris.visible = state.hull === 'solaris';
    hyperion.visible = state.hull === 'hyperion';
    phantom.visible = state.hull === 'phantom';
    for (const [id, slot] of nasaSlots) {
      slot.group.visible = state.hull === id;
    }
    if (nasaSlots.has(state.hull)) ensureNasaHullGlb(state.hull);

    root.visible = state.view !== 'cockpit';

    const speed = velocity.length();
    const refMaxSpeed = viewMode === 'neighborhood' ? 32 : 260;
    const speedNorm = Math.min(1, speed / refMaxSpeed);
    const isBoosting = state.boosting || keyBoost;

    // Decay tier-jump warp burst smoothly
    warpBurstEnergy = Math.max(0, warpBurstEnergy - dt * 1.15);

    const targetThrust = Math.min(
      1.0,
      Math.max(
        0.12,
        (state.cruise ? state.throttle : 0) +
          (forwardInput > 0 ? 0.55 : forwardInput < 0 ? 0.05 : 0) +
          speedNorm * 0.45 +
          (isBoosting ? 0.65 : 0)
      )
    );
    smoothThrust = THREE.MathUtils.damp(smoothThrust, targetThrust, 8.0, dt);

    const isNeighborhoodMode = viewMode === 'neighborhood';
    const targetWarp = isNeighborhoodMode
      ? 0
      : Math.min(
          1.0,
          Math.max(
            warpBurstEnergy,
            isBoosting ? 0.88 : speedNorm > 0.55 ? (speedNorm - 0.55) * 1.65 : 0
          )
        );
    smoothWarp = isNeighborhoodMode
      ? 0
      : THREE.MathUtils.damp(smoothWarp, targetWarp, 6.2, dt);

    // Dynamic chase FOV expansion on boost/warp (disabled in Stellar Neighborhood for glitch-free flight)
    const desiredFov =
      prefersReducedMotion || isNeighborhoodMode
        ? baseFov
        : baseFov + smoothWarp * 15 + smoothThrust * 2.5;
    smoothFov = THREE.MathUtils.damp(smoothFov, desiredFov, 6.0, dt);
    if (Math.abs(camera.fov - smoothFov) > 0.03) {
      camera.fov = smoothFov;
      camera.updateProjectionMatrix();
    }

    // Banking & organic flight attitude relative to camera (yawDelta/pitchDelta are 60Hz-normalized)
    const targetRoll = THREE.MathUtils.clamp(
      -strafeInput * 0.46 + yawDelta * 16.5,
      -0.68,
      0.68
    );
    const targetPitch = THREE.MathUtils.clamp(
      climbInput * 0.16 + pitchDelta * 9.5,
      -0.32,
      0.32
    );
    const targetYaw = THREE.MathUtils.clamp(
      -strafeInput * 0.14 + yawDelta * 6.4,
      -0.28,
      0.28
    );
    bankRoll = THREE.MathUtils.damp(bankRoll, targetRoll, 9.0, dt);
    pitchOffset = THREE.MathUtils.damp(pitchOffset, targetPitch, 9.5, dt);
    yawOffset = THREE.MathUtils.damp(yawOffset, targetYaw, 9.0, dt);
    recoilZ = THREE.MathUtils.damp(
      recoilZ,
      isBoosting ? -0.34 : forwardInput > 0 ? -0.14 : forwardInput < 0 ? 0.16 : 0,
      6.5,
      dt
    );

    if (root.visible) {
      // Bounded scale synchronized with collision clearance & nearest star/planet radius
      // so the hull is never larger than the celestial body being visited.
      const framing = computeShipFramingMetrics(camera.near, state.view, nearestBodyRadius);
      const anchorDist = framing.anchorDist;
      const shipScale = framing.shipScale;

      camera.getWorldDirection(fwdScratch);
      upScratch.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
      rightScratch.crossVectors(fwdScratch, upScratch).normalize();

      const vib =
        !prefersReducedMotion && smoothWarp > 0.1
          ? Math.sin(ambientTime * 68) * 0.0045 * smoothWarp * anchorDist
          : 0;
      const idleBob = prefersReducedMotion
        ? 0
        : Math.sin(ambientTime * 2.1) * 0.01 * anchorDist;

      let forwardDist = framing.forwardDist + recoilZ * shipScale * 1.35;
      let downDist = anchorDist * 0.145 - climbInput * shipScale * 0.2 - idleBob;
      let sideShift = strafeInput * shipScale * 0.3 - yawOffset * shipScale * 0.85 + vib;
      let extraPitch = 0.04;
      let extraYaw = 0;

      if (state.view === 'wing') {
        // Tight over-starboard-wing shoulder cam showing fuselage & thruster glow
        forwardDist = framing.forwardDist + recoilZ * shipScale * 0.9;
        downDist = anchorDist * 0.06 - idleBob * 0.6;
        sideShift = -anchorDist * 0.28 + vib;
        extraPitch = 0.02;
        extraYaw = -0.14;
      } else if (state.view === 'top') {
        // Elevated tactical overhead view looking down across wings & flight vector
        forwardDist = framing.forwardDist + recoilZ * shipScale * 1.0;
        downDist = anchorDist * 0.38 - idleBob * 0.5;
        sideShift = strafeInput * shipScale * 0.2 + vib;
        extraPitch = 0.22;
      } else if (state.view === 'cinematic') {
        // Dramatic front-three-quarter hero angle looking back across prow & canopy
        forwardDist = framing.forwardDist + recoilZ * shipScale * 0.75;
        downDist = anchorDist * 0.08 - idleBob * 0.8;
        sideShift = anchorDist * 0.18 + vib;
        extraPitch = -0.06;
        extraYaw = Math.PI - 0.38;
      }

      root.position
        .copy(camera.position)
        .addScaledVector(fwdScratch, forwardDist)
        .addScaledVector(upScratch, -downDist)
        .addScaledVector(rightScratch, sideShift);
      root.quaternion.copy(camera.quaternion);
      root.scale.setScalar(shipScale);

      shipPivot.rotation.set(pitchOffset + extraPitch, yawOffset + extraYaw, bankRoll, 'YXZ');

      // Rotate cruiser habitat centrifuge ring & subtle new-hull animations
      if (cruiser.visible && !prefersReducedMotion) {
        centrifugeGroup.rotation.z += dt * (0.65 + smoothThrust * 0.9);
      }
      if (solaris.visible && !prefersReducedMotion) {
        solarisSailGroup.rotation.z += dt * (0.14 + smoothThrust * 0.2);
      }
      if (hyperion.visible && !prefersReducedMotion) {
        hyperionRadar.rotation.y += dt * 1.15;
      }

      // Update plasma exhaust plumes & glow lights
      plumeMat.uniforms.uTime.value = ambientTime;
      plumeMat.uniforms.uThrust.value = smoothThrust;
      plumeMat.uniforms.uWarp.value = smoothWarp;
      const plumeLenScale = 0.35 + smoothThrust * 0.95 + smoothWarp * 1.35;
      const plumeRadScale = 0.8 + smoothThrust * 0.28 + smoothWarp * 0.22;
      for (const cone of plumeCones) {
        cone.scale.set(plumeRadScale, plumeRadScale, plumeLenScale);
      }
      for (const sp of plumeSprites) {
        const mat = sp.material as THREE.SpriteMaterial;
        mat.opacity = 0.16 + smoothThrust * 0.24 + smoothWarp * 0.12;
        mat.color.set(smoothWarp > 0.45 ? '#93c5fd' : '#7dd3fc');
      }
      matAccentCyan.emissiveIntensity = 0.45 + smoothThrust * 0.45 + smoothWarp * 0.45;
      matAccentCyan.emissive.set(smoothWarp > 0.45 ? '#60a5fa' : '#0284c7');

      // Update Alcubierre ring shader on cruiser
      warpRingMat.uniforms.uTime.value = ambientTime;
      warpRingMat.uniforms.uIntensity.value = smoothThrust * 0.5;
      warpRingMat.uniforms.uWarp.value = smoothWarp * 0.5;

      // Keep artificial warp bubble disabled for ultra-realistic appearance
      warpBubble.visible = false;

      // Blink port/starboard wingtip navigation strobes cleanly
      const blinkOn = Math.sin(ambientTime * 4.4) > 0.72;
      for (const st of strobeMeshes) {
        st.scale.setScalar(blinkOn ? 1.25 : 0.72);
      }
    }

    // Heading & pitch telemetry
    camera.getWorldDirection(fwdScratch);
    const headingDeg = ((Math.atan2(fwdScratch.x, -fwdScratch.z) * 180) / Math.PI + 360) % 360;
    const pitchDeg = (Math.asin(Math.max(-1, Math.min(1, fwdScratch.y))) * 180) / Math.PI;
    const tierMeta = getTierMeta(viewMode);
    const warpFactor = isNeighborhoodMode
      ? 0
      : smoothWarp > 0.04
        ? Math.min(9.9, 1.0 + smoothWarp * 8.9)
        : Math.min(0.99, speedNorm * 0.99);
    // Effective relativistic velocity beta = v/c driving real catalog star aberration & Doppler shift
    // Disabled in Stellar Neighborhood so flying between stars never triggers warp streaks or glitching.
    const relBeta =
      prefersReducedMotion || isNeighborhoodMode
        ? 0
        : THREE.MathUtils.clamp(
            speedNorm * 0.42 + smoothWarp * 0.46,
            0,
            0.86
          );

    const speedLabel = formatShipPhysicalSpeed(viewMode, speed, {
      scaleMode,
      sunDistSceneUnits: solarDistUnits,
    });
    const scaleNote =
      viewMode === 'solar' && scaleMode === 'comparison'
        ? 'Compressed radial scale'
        : undefined;

    return {
      warpStreakStrength: 0,
      relBeta,
      telemetry: {
        speedLabel,
        warpFactor,
        relBeta,
        rollDeg: (bankRoll * 180) / Math.PI,
        pitchDeg,
        headingDeg,
        tierIndex: tierMeta.index,
        tierName: tierMeta.name,
        boosting: isBoosting,
        warpActive: smoothWarp > 0.25,
        speedNorm,
        scaleNote,
      },
    };
  };

  const dispose = () => {
    disposed = true;
    scene.remove(root);
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      } else if (obj instanceof THREE.Sprite) {
        obj.material?.dispose();
      }
    });
    glowTex.dispose();
  };

  return { root, update, dispose };
}

/**
 * Lightweight, physically lit independent 3D spacecraft spawned for each remote peer in a
 * multiplayer exploration room (faces -Z so `lookAt` / quaternion matches camera heading).
 */
export function createRemotePeerShipMesh(colorHex: string, hullId?: string): THREE.Group {
  const group = new THREE.Group();
  group.name = `remote-peer-ship-${hullId || 'interceptor'}`;

  const matBody = new THREE.MeshStandardMaterial({
    color: '#93a0b0',
    metalness: 0.34,
    roughness: 0.56,
  });
  const matDark = new THREE.MeshStandardMaterial({
    color: '#1b2432',
    metalness: 0.52,
    roughness: 0.68,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: colorHex || '#38bdf8',
    emissive: colorHex || '#38bdf8',
    emissiveIntensity: 0.65,
    roughness: 0.32,
    metalness: 0.25,
  });

  const fallbackGroup = new THREE.Group();
  fallbackGroup.name = 'peer-fallback';

  const isRocket = hullId === 'saturnv' || hullId === 'starship' || hullId === 'falcon';
  const isSat =
    hullId === 'sentinel' ||
    hullId === 'jwst' ||
    hullId === 'iss' ||
    hullId === 'hubble' ||
    hullId === 'solaris';

  if (isRocket) {
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.8, 12), matBody);
    stage.rotation.x = Math.PI / 2;
    fallbackGroup.add(stage);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 12), matDark);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -1.2;
    fallbackGroup.add(nose);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.16, 12), matAccent);
    band.rotation.x = Math.PI / 2;
    band.position.z = 0.2;
    fallbackGroup.add(band);
  } else if (isSat) {
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.72, 6), matBody);
    bus.rotation.x = Math.PI / 2;
    fallbackGroup.add(bus);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.03, 0.42), matDark);
    fallbackGroup.add(wing);
    const beacon = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 8, 16), matAccent);
    beacon.position.z = -0.38;
    fallbackGroup.add(beacon);
  } else {
    const fuse = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.9, 6), matBody);
    fuse.rotation.x = -Math.PI / 2;
    fuse.scale.set(1.0, 1.0, 0.52);
    fallbackGroup.add(fuse);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.56), matDark);
    wing.position.set(0, -0.02, 0.38);
    fallbackGroup.add(wing);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 1.05), matAccent);
    stripe.position.set(0, 0.11, 0.18);
    fallbackGroup.add(stripe);
  }
  group.add(fallbackGroup);

  // Upgrade remote teammate craft with cached real NASA 3D GLB asset
  const catalogSpec = SHIP_HULL_CATALOG.find((h) => h.id === hullId);
  const resolvedGlbUrl = catalogSpec?.glbUrl ?? '/models/parker.glb';
  const resolvedScale = (catalogSpec?.scale ?? 1.75) * 0.78;
  const resolvedRot = catalogSpec?.rot ?? ([Math.PI * 0.5, 0, 0] as [number, number, number]);
  void loadNormalizedGltfScene(resolvedGlbUrl)
    .then((model) => {
      if (!model || !group.parent) return;
      model.scale.setScalar(resolvedScale);
      model.rotation.set(resolvedRot[0], resolvedRot[1], resolvedRot[2]);
      group.add(model);
      fallbackGroup.visible = false;
    })
    .catch(() => {
      // Keep fallback mesh if GLB unavailable
    });

  // Subtle color-coded transponder ring so teammates remain visually identifiable
  const transponderRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.025, 8, 28),
    matAccent
  );
  transponderRing.rotation.x = Math.PI / 2;
  group.add(transponderRing);

  const engineOrb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshBasicMaterial({ color: colorHex || '#38bdf8' })
  );
  engineOrb.position.set(0, 0, 1.02);
  group.add(engineOrb);

  const boostPlume = new THREE.Mesh(
    new THREE.ConeGeometry(0.19, 1.45, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  boostPlume.rotation.x = Math.PI / 2;
  boostPlume.position.set(0, 0, 1.72);
  boostPlume.visible = false;
  group.add(boostPlume);
  group.userData.boostPlume = boostPlume;
  group.userData.engineOrb = engineOrb;

  return group;
}

