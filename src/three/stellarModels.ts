import * as THREE from 'three';
import {
  computeProperMotionVectorLyPerYear,
  Vec3Coords,
} from '../astronomy/coords';
import {
  STELLAR_CATALOG,
  StellarCatalogEntry,
  StellarSignatureKey,
} from '../astronomy/stellarCatalog';
import { GLSL_SIMPLEX_NOISE_3D, GLSL_VORONOI_3D } from './glslNoise';
import {
  applySolarTextureResolution,
  createFresnelHaloMaterial,
  createSolarPhotosphereMaterial,
} from './celestialModels';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import {
  SOLAR_BRIDGE_FADE_END,
  SOLAR_BRIDGE_FADE_START,
  SOLAR_TO_NB_SCALE,
} from './solarSkyBridge';
import {
  computeTrueRatioRadiusMultiplier,
  STELLAR_PHYSICS_CONFIG,
} from '../astronomy/stellarPhysicsConfig';
import {
  createBetelgeuseGiantCellMaterial,
  createBlackbodyConvectiveStarMaterial,
  createCoolWhiteDwarfMaterial,
  createHotBlackbodyStarMaterial,
  createLuhman16BMaterial,
  createNeutronThermalMaterial,
  createPwnTailBillboardMaterial,
  createVegaOblateMaterial,
  createWise0855DualModeMaterial,
} from './stellarShaders';
import {
  loadFirstAvailableTexture,
  loadNormalizedGltfScene,
  loadRepoTexture,
} from './repoAssets';

function disposeObject3DResources(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.normalMap?.dispose();
      std.roughnessMap?.dispose();
      std.metalnessMap?.dispose();
      std.emissiveMap?.dispose();
      std.bumpMap?.dispose();
      m.dispose();
    }
  });
}

export type StellarScaleMode = 'auto' | 'compressed' | 'true-ratio';
export type WiseViewMode = 'infrared' | 'visible';
export type TextureResolutionMode = '2k' | '8k';

export interface NeighborhoodControlsState {
  starGain: number;
  starSize: number;
  bloom: number;
  exposure: number;
  timeScale: number;
  cameraDrift: number;
  labelRangeLy: number;
  flareBeamIntensity: number;
  showLabels: boolean;
  showScaleRings: boolean;
  pmTimeLapse: boolean;
  enhancedColor: boolean;
  binaryExaggerated: boolean;
  decorativeBackdrop: boolean;
  showGasClouds: boolean;
  unitMode: 'ly' | 'pc';
  quality: 'high' | 'balanced';
  /** Default 2K SDO texture with optional lazy-loaded 8K upgrade */
  textureResolution: TextureResolutionMode;
  /** WISE 0855-0714 dual mode: default JWST false-color IR vs near-black plum Visible */
  wiseViewMode: WiseViewMode;
  /** Overview uses compressed/log radii; focused star switches to true ratios in 'auto' */
  scaleMode: StellarScaleMode;
  /** Pulsar spin slowdown divisor (e.g. 40 => Vela 89ms rotates at 3.56s/rev) */
  pulsarSlowdown: number;
}

export const DEFAULT_NEIGHBORHOOD_CONTROLS: NeighborhoodControlsState = {
  starGain: 1.0,
  starSize: 1.0,
  bloom: 0.42,
  exposure: 1.06,
  timeScale: 1.0,
  cameraDrift: 0.05,
  labelRangeLy: 1200,
  flareBeamIntensity: 1.0,
  showLabels: true,
  showScaleRings: true,
  pmTimeLapse: false,
  enhancedColor: false,
  binaryExaggerated: true,
  decorativeBackdrop: false,
  showGasClouds: false,
  unitMode: 'ly',
  quality: 'high',
  textureResolution: '2k',
  wiseViewMode: 'infrared',
  scaleMode: 'auto',
  pulsarSlowdown: 40,
};

export interface StellarModelCallbacks {
  onFlareBurst?: (entryId: string, intensity: number) => void;
  onPulsarSweep?: (kind: 'vela' | 'geminga', strength: number) => void;
}

export interface LocalClusterMemberHandle {
  id: string;
  name: string;
  classification: string;
  accentColor: string;
  mesh: THREE.Object3D;
  hitProxy: THREE.Mesh;
  selectionRing: THREE.LineLoop;
  focusDistance: number;
}

export interface StellarBodyAssembly {
  entry: StellarCatalogEntry;
  root: THREE.Group;
  primaryGroup: THREE.Group;
  primaryMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  selectionRing: THREE.LineLoop;
  baseVisualRadius: number;
  localMembers: Record<string, LocalClusterMemberHandle>;
  localInteractables: THREE.Object3D[];
  update: (
    dtSim: number,
    rawDt: number,
    ambientTime: number,
    cameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    isSelected: boolean,
    isHovered: boolean,
    selectedLocalBodyId?: string | null,
    hoveredLocalBodyId?: string | null,
    entryGain?: number
  ) => void;
  dispose: () => void;
}

function createSharedSelectionRing(radius: number, hexColor: string): THREE.LineLoop {
  const segs = 64;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(hexColor),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const loop = new THREE.LineLoop(geo, mat);
  loop.rotation.x = Math.PI * 0.14;
  return loop;
}

function createOrbitLoop(radius: number, hexColor: string, opacity = 0.55): THREE.LineLoop {
  const segs = 80;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(hexColor),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineLoop(geo, mat);
}

/**
 * 2. Proxima Centauri (M5.5Ve Flare Star): deep crimson convection + starspots + active flare boost uniform.
 */
function createConvectiveFlareMaterial(baseHex: string, enhancedHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlareBoost: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlareBoost;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_VORONOI_3D}
      void main() {
        vec3 p = vLocalPos * 7.5 + vec3(uTime * 0.05, -uTime * 0.03, 0.0);
        vec2 cell = voronoi3(p);
        float gran = smoothstep(0.03, 0.25, cell.y);
        float spotNoise = fbm3(vLocalPos * 3.4 + vec3(0.0, uTime * 0.02, 0.0));
        float darkSpots = smoothstep(0.26, 0.62, spotNoise);
        float activePlage = smoothstep(-0.35, -0.05, spotNoise) * (0.45 + uFlareBoost * 1.4);

        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 umbra = tint * 0.18;
        vec3 warmZone = mix(tint, vec3(1.0, 0.56, 0.36), 0.45);
        vec3 flareHot = vec3(1.0, 0.85, 0.92);

        vec3 col = mix(umbra, warmZone, gran * (1.0 - darkSpots * 0.78));
        col = mix(col, flareHot, clamp(activePlage * 0.45 + uFlareBoost * 0.65, 0.0, 1.0));

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(max(1e-4, ndotv), 0.48);
        col *= (0.42 + 0.78 * limb);

        gl_FragColor = vec4(min(col * (1.15 + uFlareBoost * 1.25) * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

/**
 * 3 & 6. Barnard's Star / TRAPPIST-1 / Luhman 16A: distinct cool photosphere shaders parameterized cleanly.
 */
function createCoolPhotosphereMaterial(
  baseHex: string,
  enhancedHex: string,
  cellFreq: number,
  bandingStrength: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
      uCellFreq: { value: cellFreq },
      uBanding: { value: bandingStrength },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      uniform float uCellFreq;
      uniform float uBanding;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        vec3 p = vLocalPos * uCellFreq + vec3(uTime * 0.04, 0.0, -uTime * 0.03);
        float conv = 0.5 + 0.5 * fbm3(p);
        float latBand = 0.5 + 0.5 * sin(vLocalPos.y * 12.0 + fbm3(vLocalPos * 5.0) * 2.4);
        float pattern = mix(conv, conv * 0.55 + latBand * 0.45, uBanding);

        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 cool = tint * 0.34;
        vec3 hot = mix(tint, vec3(1.0, 0.88, 0.72), 0.38);
        vec3 col = mix(cool, hot, smoothstep(0.18, 0.84, pattern));

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(max(1e-4, ndotv), 0.55);
        col *= (0.45 + 0.72 * limb);

        gl_FragColor = vec4(min(col * 1.18 * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

/**
 * 4. Sirius A (A1V 9,940 K) + 4-point optical diffraction-spike billboard shader.
 */
function createHotStarPhotosphereMaterial(baseHex: string, enhancedHex: string, hdrScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
      uHdrScale: { value: hdrScale },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      uniform float uHdrScale;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float micro = 0.5 + 0.5 * fbm3(vLocalPos * 11.0 + vec3(uTime * 0.06));
        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 col = mix(tint * 0.84, vec3(1.0), micro * 0.45);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(max(1e-4, ndotv), 0.34);
        col *= (0.62 + 0.58 * limb);
        gl_FragColor = vec4(min(col * uHdrScale * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

function createDiffractionSpikeMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float shimmer = 0.94 + 0.06 * sin(uTime * 2.7 + r * 6.0);
        float core = exp(-r * r * 36.0) * 1.45;
        float halo = exp(-r * 6.5) * 0.42;

        float spikeH = exp(-abs(p.y) * 42.0) * exp(-abs(p.x) * 3.1);
        float spikeV = exp(-abs(p.x) * 42.0) * exp(-abs(p.y) * 3.1);
        float diagA = exp(-abs(p.x + p.y) * 46.0) * exp(-r * 5.2) * 0.25;
        float diagB = exp(-abs(p.x - p.y) * 46.0) * exp(-r * 5.2) * 0.25;

        float lum = clamp((core + halo + (spikeH + spikeV) * 0.92 + diagA + diagB) * uIntensity * shimmer * smoothstep(1.0, 0.72, r), 0.0, 2.2);
        vec3 col = mix(uColor, vec3(1.0), clamp(core * 0.65 + (spikeH + spikeV) * 0.35, 0.0, 0.9));
        gl_FragColor = vec4(min(col * lum * 1.35, vec3(2.6)), clamp(lum, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * 5. Vega (A0V Pole-on Oblate Rotator): von Zeipel gravity darkening (10,070 K poles -> 7,900 K equator).
 */
function createVegaGravityDarkeningMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        // Von Zeipel law: local effective temperature scales with surface gravity -> brighter & bluer at poles (|y| -> 1)
        float poleFactor = pow(max(1e-4, abs(vLocalPos.y)), 1.45);
        float tex = 0.5 + 0.5 * fbm3(vLocalPos * 9.0 + vec3(uTime * 0.14, 0.0, 0.0));
        vec3 equatorCol = mix(vec3(0.95, 0.88, 0.78), vec3(0.98, 0.74, 0.44), uEnhanced);
        vec3 poleCol = vec3(0.76, 0.89, 1.0) * 1.55;
        vec3 col = mix(equatorCol * (0.58 + 0.18 * tex), poleCol * (0.92 + 0.12 * tex), poleFactor);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(max(1e-4, ndotv), 0.38);
        col *= (0.55 + 0.65 * limb);

        gl_FragColor = vec4(min(col * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

function createVegaDebrisDiskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float r = length(vLocalPos.xy);
        float normR = clamp((r - 0.24) / 0.22, 0.0, 1.0);
        float edgeMask = smoothstep(0.0, 0.18, normR) * smoothstep(1.0, 0.72, normR);
        float dustNoise = 0.65 + 0.35 * snoise(vec3(vLocalPos.xy * 11.0, uTime * 0.12));
        float rings = 0.78 + 0.22 * sin(normR * 28.0);
        vec3 col = mix(vec3(0.62, 0.82, 1.0), vec3(0.45, 0.62, 0.88), normR);
        float alpha = edgeMask * dustNoise * rings * 0.42 * min(1.3, uGain) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

interface ExoplanetVisualPreset {
  albedoUrl: string;
  bumpUrl?: string;
  tintHex: string;
  roughness: number;
  hasClouds: boolean;
  cloudOpacity?: number;
  atmoHex?: string;
  atmoStrength?: number;
  lavaHeat?: number;
  oblateness?: number;
  hasRing?: boolean;
  spinRate: number;
  seed: number;
}

function resolveExoplanetPreset(id: string, fallbackHex: string, inHz: boolean): ExoplanetVisualPreset {
  const key = id.toLowerCase();
  if (key.includes('proxima') && key.endsWith('d')) {
    return {
      albedoUrl: '/textures/mercury.jpg',
      bumpUrl: '/textures/mercurybump.jpg',
      tintHex: '#c8b8a8',
      roughness: 0.96,
      hasClouds: false,
      lavaHeat: 0.22,
      spinRate: 0.05,
      seed: 11.3,
    };
  }
  if (key.includes('proxima') && key.endsWith('b')) {
    return {
      albedoUrl: '/textures/marsmap.jpg',
      bumpUrl: '/textures/marsbump.jpg',
      tintHex: '#c7a48a',
      roughness: 0.86,
      hasClouds: true,
      cloudOpacity: 0.42,
      atmoHex: '#93c5fd',
      atmoStrength: 0.22,
      spinRate: 0.06,
      seed: 23.7,
    };
  }
  if (key.includes('proxima') && key.endsWith('c')) {
    return {
      albedoUrl: '/textures/eris.jpg',
      tintHex: '#cbd5e1',
      roughness: 0.78,
      hasClouds: false,
      atmoHex: '#a5b4fc',
      atmoStrength: 0.14,
      oblateness: 0.955,
      hasRing: true,
      spinRate: 0.14,
      seed: 37.1,
    };
  }
  if (key === 'trappist-1b') {
    return {
      albedoUrl: '/textures/jupiterIo.jpg',
      tintHex: '#b89474',
      roughness: 0.95,
      hasClouds: false,
      lavaHeat: 0.36,
      spinRate: 0.04,
      seed: 41.2,
    };
  }
  if (key === 'trappist-1c') {
    return {
      albedoUrl: '/textures/venusmap.jpg',
      bumpUrl: '/textures/venusbump.jpg',
      tintHex: '#c9a882',
      roughness: 0.93,
      hasClouds: false,
      atmoHex: '#f59e0b',
      atmoStrength: 0.12,
      lavaHeat: 0.1,
      spinRate: 0.045,
      seed: 53.8,
    };
  }
  if (key === 'trappist-1d') {
    return {
      albedoUrl: '/textures/makemake.jpg',
      tintHex: '#c4a693',
      roughness: 0.84,
      hasClouds: true,
      cloudOpacity: 0.32,
      atmoHex: '#bae6fd',
      atmoStrength: 0.18,
      spinRate: 0.055,
      seed: 67.4,
    };
  }
  if (key === 'trappist-1e') {
    return {
      albedoUrl: '/textures/earth_daymap.jpg',
      bumpUrl: '/textures/earth_normalmap.png',
      tintHex: '#d8e4ec',
      roughness: 0.76,
      hasClouds: true,
      cloudOpacity: 0.52,
      atmoHex: '#60a5fa',
      atmoStrength: 0.26,
      spinRate: 0.08,
      seed: 79.1,
    };
  }
  if (key === 'trappist-1f') {
    return {
      albedoUrl: '/textures/jupiterEuropa.jpg',
      tintHex: '#cbd9e6',
      roughness: 0.72,
      hasClouds: true,
      cloudOpacity: 0.26,
      atmoHex: '#93c5fd',
      atmoStrength: 0.16,
      spinRate: 0.065,
      seed: 89.6,
    };
  }
  if (key === 'trappist-1g') {
    return {
      albedoUrl: '/textures/haumea.jpg',
      tintHex: '#bfc8d4',
      roughness: 0.78,
      hasClouds: false,
      atmoHex: '#a5b4fc',
      atmoStrength: 0.12,
      oblateness: 0.97,
      spinRate: 0.09,
      seed: 101.5,
    };
  }
  if (key === 'trappist-1h') {
    return {
      albedoUrl: '/textures/ceres.jpg',
      tintHex: '#b4bcc6',
      roughness: 0.94,
      hasClouds: false,
      spinRate: 0.05,
      seed: 113.9,
    };
  }
  return {
    albedoUrl: inHz ? '/textures/marsmap.jpg' : '/textures/ceres.jpg',
    tintHex: fallbackHex,
    roughness: 0.88,
    hasClouds: inHz,
    cloudOpacity: 0.3,
    atmoHex: inHz ? '#93c5fd' : undefined,
    atmoStrength: inHz ? 0.18 : 0.0,
    spinRate: 0.06,
    seed: 127.0,
  };
}

/**
 * 6. Realistic textured exoplanet 3D assembly (replaces flat marble-like spheres).
 * Uses real 2K NASA/Solar System Scope planetary maps, rough matte Lommel-Seeliger
 * terrain shading with 3D micro-relief gradients, optional rotating cloud deck,
 * subtle Rayleigh scattering limb, and icy ring system (Proxima c).
 */
function buildRealisticExoplanetAssembly(
  id: string,
  baseHex: string,
  inHz: boolean,
  starLightHex: string,
  sphereGeo: THREE.BufferGeometry,
  disposables: Array<{ dispose: () => void }>
): {
  group: THREE.Group;
  surfaceMat: THREE.ShaderMaterial;
  cloudMesh: THREE.Mesh | null;
  spinRate: number;
  updateStarDir: (x: number, y: number, z: number) => void;
} {
  const preset = resolveExoplanetPreset(id, baseHex, inHz);
  const group = new THREE.Group();
  group.name = `exoplanet-${id}`;

  const surfaceMat = new THREE.ShaderMaterial({
    uniforms: {
      uStarDir: { value: new THREE.Vector3(1, 0, 0) },
      uStarLight: { value: new THREE.Color(starLightHex) },
      uTint: { value: new THREE.Color(preset.tintHex) },
      uAlbedoMap: { value: null as THREE.Texture | null },
      uHasAlbedo: { value: 0.0 },
      uBumpMap: { value: null as THREE.Texture | null },
      uHasBump: { value: 0.0 },
      uAtmoColor: { value: new THREE.Color(preset.atmoHex ?? '#000000') },
      uAtmoStrength: { value: preset.atmoStrength ?? 0.0 },
      uLavaHeat: { value: preset.lavaHeat ?? 0.0 },
      uSeed: { value: preset.seed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vLocalDir = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uStarDir;
      uniform vec3 uStarLight;
      uniform vec3 uTint;
      uniform sampler2D uAlbedoMap;
      uniform float uHasAlbedo;
      uniform sampler2D uBumpMap;
      uniform float uHasBump;
      uniform vec3 uAtmoColor;
      uniform float uAtmoStrength;
      uniform float uLavaHeat;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vLocalDir;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uStarDir);
        vec3 V = normalize(vViewDir);

        // Multi-octave rocky/continental relief for authentic matte planetary micro-texture
        vec3 p = vLocalDir * 5.2 + vec3(uSeed, -uSeed * 0.6, uSeed * 0.35);
        float n1 = snoise(p);
        float n2 = snoise(p * 2.4 + 7.1) * 0.5;
        float n3 = snoise(p * 5.6 - 3.4) * 0.25;
        float fbm = n1 + n2 + n3;

        // Perturb surface normal subtly using finite-difference height or bump map
        float eps = 0.035;
        float gx = snoise(p + vec3(eps, 0.0, 0.0)) - n1;
        float gy = snoise(p + vec3(0.0, eps, 0.0)) - n1;
        float gz = snoise(p + vec3(0.0, 0.0, eps)) - n1;
        vec3 bumpN = normalize(N - vec3(gx, gy, gz) * 0.65);

        vec3 albedo = uTint * (0.76 + 0.28 * fbm);
        if (uHasAlbedo > 0.5) {
          vec3 texCol = texture2D(uAlbedoMap, vUv).rgb;
          // Mild tint harmonization so real mission maps match exoplanet astrophysics
          albedo = texCol * mix(vec3(1.0), uTint * 1.15, 0.28);
        }
        if (uHasBump > 0.5) {
          float bC = texture2D(uBumpMap, vUv).r;
          float bR = texture2D(uBumpMap, vUv + vec2(0.0025, 0.0)).r;
          float bU = texture2D(uBumpMap, vUv + vec2(0.0, 0.004)).r;
          float micro = clamp(1.0 + (bR - bC) * 4.2 + (bU - bC) * 4.2, 0.62, 1.38);
          albedo *= micro;
        }

        // Lommel-Seeliger / Oren-Nayar rough planetary diffuse lighting (matte, zero marble gloss)
        float ndotlRaw = dot(bumpN, L);
        float ndotlMacro = dot(N, L);
        float ndotv = max(0.04, dot(N, V));
        float lambert = max(0.0, ndotlRaw);
        float lommel = lambert / max(0.28, lambert + ndotv * 0.62);
        float terminator = smoothstep(-0.14, 0.16, ndotlMacro);
        float lit = mix(lambert, lommel, 0.52) * terminator;

        // Subtle warm twilight band only on planets with atmospheres
        float twilight = exp(-pow((ndotlMacro + 0.02) / 0.14, 2.0)) * uAtmoStrength * 0.9;
        vec3 twilightCol = vec3(0.85, 0.42, 0.24) * twilight;

        // Crisp dark nightside (minimal starlight scatter so planets feel massive and 3D)
        vec3 nightCol = albedo * 0.032;
        vec3 dayCol = albedo * uStarLight * (lit * 1.18);

        // Optional tectonic lava fissures on hot airless inner rocky worlds (e.g. TRAPPIST-1b, Proxima d)
        vec3 lavaCol = vec3(0.0);
        if (uLavaHeat > 0.01) {
          float crack = 1.0 - abs(snoise(vLocalDir * 11.5 + uSeed));
          float fissure = smoothstep(0.89, 0.985, crack) * smoothstep(-0.2, 0.7, ndotlMacro);
          lavaCol = vec3(1.0, 0.34, 0.08) * fissure * uLavaHeat * 2.2;
        }

        // Delicate dayside-gated Rayleigh atmospheric limb (never a bright neon marble ring)
        float limb = pow(max(1e-4, 1.0 - max(0.0, dot(N, V))), 3.6);
        vec3 atmoRim = uAtmoColor * limb * uAtmoStrength * smoothstep(-0.25, 0.35, ndotlMacro);

        gl_FragColor = vec4(min(nightCol + dayCol + twilightCol + lavaCol + atmoRim, vec3(2.8)), 1.0);
      }
    `,
  });

  const surfaceMesh = new THREE.Mesh(sphereGeo, surfaceMat);
  if (preset.oblateness && preset.oblateness !== 1.0) {
    surfaceMesh.scale.y = preset.oblateness;
  }
  group.add(surfaceMesh);
  disposables.push(surfaceMat);

  void loadRepoTexture(preset.albedoUrl, { srgb: true, maxAnisotropy: 4 }).then((tex) => {
    if (tex) {
      surfaceMat.uniforms.uAlbedoMap.value = tex;
      surfaceMat.uniforms.uHasAlbedo.value = 1.0;
    }
  });
  if (preset.bumpUrl) {
    void loadRepoTexture(preset.bumpUrl, { srgb: false, maxAnisotropy: 4 }).then((tex) => {
      if (tex) {
        surfaceMat.uniforms.uBumpMap.value = tex;
        surfaceMat.uniforms.uHasBump.value = 1.0;
      }
    });
  }

  let cloudMesh: THREE.Mesh | null = null;
  let cloudMat: THREE.ShaderMaterial | null = null;
  if (preset.hasClouds) {
    cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uCloudMap: { value: null as THREE.Texture | null },
        uHasCloud: { value: 0.0 },
        uStarDir: { value: new THREE.Vector3(1, 0, 0) },
        uStarLight: { value: new THREE.Color(starLightHex) },
        uOpacity: { value: preset.cloudOpacity ?? 0.38 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloudMap;
        uniform float uHasCloud;
        uniform vec3 uStarDir;
        uniform vec3 uStarLight;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          if (uHasCloud < 0.5) discard;
          float c = texture2D(uCloudMap, vUv).r;
          float ndotl = smoothstep(-0.12, 0.35, dot(normalize(vWorldNormal), normalize(uStarDir)));
          float alpha = smoothstep(0.22, 0.82, c) * uOpacity * (0.08 + 0.92 * ndotl);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uStarLight * (0.12 + 0.95 * ndotl), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    cloudMesh = new THREE.Mesh(sphereGeo, cloudMat);
    cloudMesh.scale.setScalar(1.022);
    group.add(cloudMesh);
    disposables.push(cloudMat);

    void loadRepoTexture('/textures/earth_atmosphere.jpg', { srgb: true, maxAnisotropy: 4 }).then((tex) => {
      if (tex && cloudMat) {
        cloudMat.uniforms.uCloudMap.value = tex;
        cloudMat.uniforms.uHasCloud.value = 1.0;
      }
    });
  }

  if (preset.hasRing) {
    const ringGeo = new THREE.RingGeometry(1.38, 2.18, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xb6c4d6,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.z = 0.38;
    group.add(ringMesh);
    disposables.push(ringGeo, ringMat);
  }

  return {
    group,
    surfaceMat,
    cloudMesh,
    spinRate: preset.spinRate,
    updateStarDir: (x: number, y: number, z: number) => {
      surfaceMat.uniforms.uStarDir.value.set(x, y, z).normalize();
      if (cloudMat) {
        cloudMat.uniforms.uStarDir.value.set(x, y, z).normalize();
      }
    },
  };
}

/**
 * 7. Betelgeuse (M1-M2 Ia-ab): giant boiling supergranule vertex displacement + Great Dimming dust veil.
 */
function createBetelgeuseSupergiantMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDimming: { value: 0 },
      uPulse: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        vec3 dir = normalize(position);
        float giantCell = snoise(dir * 2.1 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.04));
        float disp = 1.0 + giantCell * 0.095 + uPulse * 0.04;
        vec3 displaced = position * disp;
        vLocalPos = dir;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDimming;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float plume = fbm3(vLocalPos * 2.4 + vec3(uTime * 0.09, -uTime * 0.05, 0.0));
        float hot = smoothstep(-0.25, 0.55, plume);
        vec3 coolCrust = mix(vec3(0.45, 0.09, 0.03), vec3(0.32, 0.05, 0.02), uEnhanced);
        vec3 moltenOrange = vec3(1.0, 0.42, 0.14);
        vec3 brightPlume = vec3(1.0, 0.84, 0.58);
        vec3 col = mix(coolCrust, moltenOrange, smoothstep(0.0, 0.65, hot));
        col = mix(col, brightPlume, smoothstep(0.62, 1.0, hot));

        // 2019-2020 Great Dimming episodic southern-hemisphere silicate dust cloud
        float southPatch = smoothstep(-0.08, -0.58, vLocalPos.y) * smoothstep(-0.3, 0.45, vLocalPos.x + 0.25);
        float dustBreakup = 0.65 + 0.35 * snoise(vLocalPos * 5.2 + vec3(uTime * 0.14));
        float dustMask = clamp(southPatch * dustBreakup * uDimming, 0.0, 0.88);
        col = mix(col, vec3(0.11, 0.04, 0.02), dustMask);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(max(1e-4, ndotv), 0.58);
        col *= (0.42 + 0.78 * limb);

        gl_FragColor = vec4(min(col * 1.25 * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

/**
 * 8. Van Maanen's Star (DZ8 Metal-Line White Dwarf).
 */
function createMetalWhiteDwarfMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float bands = 0.5 + 0.5 * sin(vLocalPos.y * 22.0 + snoise(vLocalPos * 6.0 + uTime * 0.08) * 3.0);
        float caLine = smoothstep(0.68, 0.94, bands);
        vec3 base = mix(vec3(0.84, 0.91, 1.0), vec3(0.66, 0.84, 1.0), uEnhanced);
        vec3 metalTint = vec3(0.42, 0.64, 0.92);
        vec3 col = mix(base * 1.15, metalTint, caLine * 0.45);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.55 + 0.65 * pow(max(1e-4, ndotv), 0.36));
        gl_FragColor = vec4(min(col * 1.32 * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

/**
 * 9. Luhman 16 B (T0.5 patchy molten-iron / silicate storm weather shader).
 */
function createBrownDwarfStormMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        // Rapid 4.87h atmospheric weather jets + patchy cloud holes revealing glowing deep interior
        vec3 p = vec3(vLocalPos.x * 4.5 + uTime * 0.25, vLocalPos.y * 12.0, vLocalPos.z * 4.5 - uTime * 0.2);
        float cloudDeck = fbm3(p);
        float clearings = smoothstep(0.05, 0.48, cloudDeck);
        vec3 coolDeck = mix(vec3(0.26, 0.07, 0.05), vec3(0.18, 0.05, 0.08), uEnhanced);
        vec3 glowingGap = mix(vec3(0.95, 0.36, 0.16), vec3(1.0, 0.56, 0.24), uEnhanced);
        vec3 col = mix(coolDeck, glowingGap, clearings);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.48 + 0.68 * pow(max(1e-4, ndotv), 0.5));
        gl_FragColor = vec4(min(col * 1.08 * uGain, vec3(2.6)), 1.0);
      }
    `,
  });
}

/**
 * 10. WISE 0855−0714 (250 K Y4 Sub-Brown Dwarf): false-color IR ember, ZERO HDR bloom (> 1.0 suppressed).
 */
function createFalseColorIrEmberMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float band = 0.5 + 0.5 * sin(vLocalPos.y * 16.0 + fbm3(vLocalPos * 4.2 + uTime * 0.14) * 3.2);
        vec3 coldVoid = vec3(0.18, 0.02, 0.24);
        vec3 irEmber = vec3(0.84, 0.36, 0.88);
        vec3 col = mix(coldVoid, irEmber, smoothstep(0.18, 0.85, band));
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.42 + 0.55 * pow(max(1e-4, ndotv), 0.55));
        // Strictly capped below UnrealBloomPass threshold (1.06) so this 250 K object never blooms
        col = min(col * min(1.0, uGain), vec3(0.88));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 11. RX J1856.5−3754: 700,000 K pure isotropic thermal neutron star (NO beams).
 */
function createThermalNeutronMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        // Gentle 7.055s X-ray thermal pulse modulation across crustal hotspots
        float pulse = 0.92 + 0.08 * sin(uTime * (6.283185 / 7.055) + vLocalPos.x * 1.4);
        vec3 deepXray = vec3(0.40, 0.86, 0.98);
        vec3 coreWhite = vec3(0.92, 0.98, 1.0);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        vec3 col = mix(deepXray, coreWhite, pow(max(1e-4, ndotv), 0.6)) * pulse;
        gl_FragColor = vec4(min(col * 1.42 * uGain, vec3(2.8)), 1.0);
      }
    `,
  });
}

/**
 * 12 & 13. Vela & Geminga Pulsar Crust + Synchrotron / Gamma Fan Beam Shaders.
 */
function createPulsarCrustMaterial(coreHex: string, crackHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlitchBoost: { value: 0 },
      uGain: { value: 1.0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uCrackColor: { value: new THREE.Color(crackHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGlitchBoost;
      uniform float uGain;
      uniform vec3 uCoreColor;
      uniform vec3 uCrackColor;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_VORONOI_3D}
      void main() {
        vec2 crystal = voronoi3(vLocalPos * 9.0 + vec3(0.0, uTime * 0.25, 0.0));
        float fissure = 1.0 - smoothstep(0.02, 0.14, crystal.y);
        float polarCap = smoothstep(0.65, 0.96, abs(vLocalPos.y));
        vec3 col = mix(uCoreColor, uCrackColor * 1.4, fissure * 0.8 + polarCap * 0.65 + uGlitchBoost * 0.5);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.55 + 0.7 * pow(max(1e-4, ndotv), 0.4));
        gl_FragColor = vec4(min(col * (1.4 + uGlitchBoost * 0.9) * uGain, vec3(3.0)), 1.0);
      }
    `,
  });
}

function createPulsarBeamShader(colorHex: string, isFanBeam: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIsFan: { value: isFanBeam ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform float uIsFan;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float axial = clamp(vUv.y, 0.0, 1.0);
        float fadeOut = pow(max(1e-4, 1.0 - axial), uIsFan > 0.5 ? 1.35 : 1.75) * smoothstep(0.0, 0.08, axial);
        float plasma = 0.68 + 0.32 * snoise(vec3(vLocalPos.x * 2.4, vLocalPos.y * 1.6 - uTime * 3.8, vLocalPos.z * 2.4));
        float fanAz = uIsFan > 0.5 ? (0.45 + 0.55 * abs(sin(vUv.x * 6.283185))) : 1.0;
        float alpha = fadeOut * plasma * fanAz * 0.62 * clamp(uIntensity, 0.0, 2.2);
        vec3 col = min(mix(uColor, vec3(1.0), fadeOut * 0.45) * (1.25 + 0.35 * plasma), vec3(2.4));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function buildStellarNeighborhoodAssemblies(
  callbacks: StellarModelCallbacks = {}
): {
  sharedSphereGeometry: THREE.SphereGeometry;
  assemblies: StellarBodyAssembly[];
  byId: Record<string, StellarBodyAssembly>;
} {
  // ONE shared unit SphereGeometry reused across ALL 15 bodies (+ TRAPPIST-1 planets)
  const sharedSphereGeometry = new THREE.SphereGeometry(1, 48, 36);
  // ONE shared soft radial glow sprite texture reused across stellar coronas & particle clouds
  const softGlowTex = createSoftGlowSpriteTexture(64, 1.85);
  let sharedTexRegistered = false;

  const createCoronaSprite = (
    hexColor: string,
    baseOpacity: number,
    disposablesList: Array<{ dispose: () => void }>
  ): { sprite: THREE.Sprite; mat: THREE.SpriteMaterial } => {
    const mat = new THREE.SpriteMaterial({
      map: softGlowTex,
      color: new THREE.Color(hexColor),
      transparent: true,
      opacity: baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    disposablesList.push(mat);
    return { sprite, mat };
  };

  // Reusable scratch vectors across update() (ZERO per-frame new THREE.*)
  const scratchDirToCam = new THREE.Vector3();
  const scratchBeamAxisWorld = new THREE.Vector3();
  const scratchCamLocal = new THREE.Vector3();
  const scratchUp = new THREE.Vector3(0, 1, 0);
  const scratchQuat = new THREE.Quaternion();
  const scratchControls: NeighborhoodControlsState = { ...DEFAULT_NEIGHBORHOOD_CONTROLS };

  const assemblies: StellarBodyAssembly[] = [];
  const byId: Record<string, StellarBodyAssembly> = {};

  for (const entry of STELLAR_CATALOG) {
    const root = new THREE.Group();
    root.name = `stellar-${entry.id}`;
    root.position.set(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);

    const primaryGroup = new THREE.Group();
    root.add(primaryGroup);

    let baseVisualRadius = 0.18;
    if (entry.id === 'sol') baseVisualRadius = 0.22;
    else if (entry.id === 'betelgeuse') baseVisualRadius = 0.42;
    else if (entry.id === 'sirius' || entry.id === 'vega') baseVisualRadius = 0.22;
    else if (entry.id === 'proxima-centauri' || entry.id === 'trappist-1') baseVisualRadius = 0.095;
    else if (entry.id === 'barnards-star') baseVisualRadius = 0.14;
    else if (entry.category === 'neutron') baseVisualRadius = 0.11;
    else if (entry.category === 'dwarf') baseVisualRadius = 0.12;

    const hitRadius = Math.max(0.24, baseVisualRadius * 1.9);
    const hitGeo = new THREE.SphereGeometry(hitRadius, 14, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitProxy = new THREE.Mesh(hitGeo, hitMat);
    hitProxy.userData.stellarId = entry.id;
    root.add(hitProxy);

    const selectionRing = createSharedSelectionRing(baseVisualRadius * 2.4, entry.accentColor);
    root.add(selectionRing);

    const disposables: Array<{ dispose: () => void }> = [
      hitGeo,
      hitMat,
      selectionRing.geometry,
      selectionRing.material as THREE.Material,
    ];
    if (!sharedTexRegistered) {
      sharedTexRegistered = true;
      disposables.push(softGlowTex);
    }

    const localMembers: Record<string, LocalClusterMemberHandle> = {};
    const localInteractables: THREE.Object3D[] = [];
    const registerLocalMember = (
      memberId: string,
      name: string,
      classification: string,
      accentColor: string,
      mesh: THREE.Object3D,
      visualRadius: number,
      focusDistance: number,
      ringParent?: THREE.Object3D
    ) => {
      const mHitGeo = new THREE.SphereGeometry(Math.max(0.08, visualRadius * 2.8), 10, 8);
      const mHitMat = new THREE.MeshBasicMaterial({ visible: false });
      const mHit = new THREE.Mesh(mHitGeo, mHitMat);
      mHit.userData.stellarId = entry.id;
      mHit.userData.localBodyId = memberId;
      mHit.userData.localBodyName = name;
      mHit.userData.localBodyClass = classification;
      mHit.userData.localBodyAccent = accentColor;
      mesh.add(mHit);

      const mSelRing = createSharedSelectionRing(Math.max(0.08, visualRadius * 2.2), accentColor);
      if (ringParent) {
        ringParent.add(mSelRing);
      } else {
        mesh.add(mSelRing);
      }

      disposables.push(mHitGeo, mHitMat, mSelRing.geometry, mSelRing.material as THREE.Material);
      localMembers[memberId] = {
        id: memberId,
        name,
        classification,
        accentColor,
        mesh,
        hitProxy: mHit,
        selectionRing: mSelRing,
        focusDistance,
      };
      localInteractables.push(mHit);
    };

    let primaryMesh!: THREE.Mesh;
    let updateBody!: (
      dtSim: number,
      rawDt: number,
      ambientTime: number,
      cameraPos: THREE.Vector3,
      controls: NeighborhoodControlsState,
      isSelected: boolean,
      isHovered: boolean
    ) => void;

    const sig: StellarSignatureKey = entry.signatureKey;
    const phys = STELLAR_PHYSICS_CONFIG[entry.id];
    const trueRatioMultTarget = computeTrueRatioRadiusMultiplier(entry.id, baseVisualRadius);
    let currentScaleMult = 1.0;
    let isDisposed = false;
    const loadedExternalObjects: THREE.Object3D[] = [];

    const getDynamicRadius = (
      controls: NeighborhoodControlsState,
      isSelected: boolean,
      rawDt: number
    ): number => {
      const wantTrue =
        controls.scaleMode === 'true-ratio' ||
        (controls.scaleMode === 'auto' && isSelected);
      const targetMult = wantTrue ? trueRatioMultTarget : 1.0;
      currentScaleMult = THREE.MathUtils.damp(currentScaleMult, targetMult, 6, rawDt);
      return baseVisualRadius * currentScaleMult * controls.starSize;
    };

    if (sig === 'sol-granulation') {
      const photMat = createSolarPhotosphereMaterial();
      let appliedSolTexRes: TextureResolutionMode = '2k';
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, photMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const coronaMat = createFresnelHaloMaterial('#FFAA33', 2.4, 0.72, false);
      const coronaMesh = new THREE.Mesh(sharedSphereGeometry, coronaMat);
      coronaMesh.scale.setScalar(baseVisualRadius * 1.18);
      primaryGroup.add(coronaMesh);

      const glow = createCoronaSprite('#FDE047', 0.48, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.6);
      primaryGroup.add(glow.sprite);

      const youAreHereRing = createOrbitLoop(0.42, '#38BDF8', 0);
      root.add(youAreHereRing);

      const ring1Mat = youAreHereRing.material as THREE.LineBasicMaterial;
      disposables.push(photMat, coronaMat, youAreHereRing.geometry, ring1Mat);

      const solFadeMinLy = 520 / SOLAR_TO_NB_SCALE;               // 1.04 ly
      const solFadeMaxLy = 640 / SOLAR_TO_NB_SCALE;               // 1.28 ly
      const solarExactSunLy = 4.8 / SOLAR_TO_NB_SCALE;            // 0.0096 ly (exact 4.8-unit Sun match)
      const solExitRefLy = 1.84;                                  // 920 units (clears 44 AU Kuiper outer edge)

      primaryMesh.renderOrder = 2;

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected, isHovered) => {
        if (controls.textureResolution !== appliedSolTexRes) {
          appliedSolTexRes = controls.textureResolution;
          applySolarTextureResolution(photMat, appliedSolTexRes);
        }
        const camDist = camPos.length();
        const solOrbAlpha = THREE.MathUtils.smoothstep(camDist, solFadeMinLy, solFadeMaxLy);
        primaryGroup.visible = solOrbAlpha > 0.01;
        hitProxy.visible = camDist > 0.85;

        // Maintain exact 4.8-unit Solar radius up to 1.52 ly, then grow sub-linearly (d^0.56)
        // so apparent screen size (effRadius / camDist) strictly SHRINKS as you move away from Sol.
        const distScale =
          camDist <= solExitRefLy
            ? 1.0
            : Math.min(0.11 / solarExactSunLy, Math.pow(camDist / solExitRefLy, 0.46));
        // Slight +1.2% radial lift during Sun->Sol crossfade (520..700 units) eliminates concentric Z-fighting
        const overlapLift =
          1.0 +
          0.012 *
            THREE.MathUtils.smoothstep(camDist, solFadeMinLy, 580 / SOLAR_TO_NB_SCALE) *
            (1.0 - THREE.MathUtils.smoothstep(camDist, 660 / SOLAR_TO_NB_SCALE, 720 / SOLAR_TO_NB_SCALE));
        const effRadius = solarExactSunLy * distScale * controls.starSize * overlapLift;
        const farGlowMult = 2.6 + THREE.MathUtils.smoothstep(camDist, 4.0, 120.0) * 2.4;

        photMat.depthWrite = solOrbAlpha >= 0.99;
        photMat.uniforms.uTime.value = ambientTime;
        photMat.uniforms.uAlpha.value = solOrbAlpha;
        coronaMat.uniforms.uTime.value = ambientTime;
        coronaMat.uniforms.uIntensity.value = 0.58 * controls.starGain * THREE.MathUtils.smoothstep(camDist, 1.0, 1.32);
        primaryMesh.scale.setScalar(effRadius);
        coronaMesh.scale.setScalar(effRadius * 1.38);
        glow.sprite.scale.setScalar(effRadius * farGlowMult);
        glow.mat.opacity = THREE.MathUtils.clamp(
          (0.36 + 0.04 * Math.sin(ambientTime * 1.5)) * controls.starGain * solOrbAlpha,
          0.0,
          0.78
        );
        const focusGain = (isSelected || isHovered) && camDist > 1.8;
        ring1Mat.opacity = THREE.MathUtils.damp(ring1Mat.opacity, focusGain ? 0.52 : 0.0, 8, rawDt);
        youAreHereRing.visible = ring1Mat.opacity > 0.01;
        primaryGroup.rotation.y = ambientTime * 0.18;
      };
    } else if (sig === 'proxima-flare-hz') {
      const mat = createBlackbodyConvectiveStarMaterial({
        teffK: phys?.teffK ?? 3040,
        limbU: phys?.limbDarkeningU ?? 0.68,
        hdrIntensity: phys?.hdrIntensity ?? 1.24,
        enhancedHex: entry.enhancedColorHex,
        noiseScale: 8.5,
        spotCoverage: 0.42,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#FB7185', 0.45, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.4);
      primaryGroup.add(glow.sprite);

      // Compact Proxima Centauri planetary ring cluster (d, b [HZ], c <= 0.44 ly)
      const proxPlanetsGroup = new THREE.Group();
      proxPlanetsGroup.rotation.x = Math.PI * 0.18;
      proxPlanetsGroup.rotation.z = 0.09;
      root.add(proxPlanetsGroup);

      const proxSpecs = entry.proximaPlanets ?? [];
      const proxSizes = [0.018, 0.024, 0.028];
      const proxLogMin = Math.log(0.022);
      const proxLogMax = Math.log(1.65);
      const proxBodies = proxSpecs.map((spec, idx) => {
        const logT = THREE.MathUtils.clamp(
          (Math.log(Math.max(0.022, spec.semiMajorAxisAu)) - proxLogMin) / (proxLogMax - proxLogMin),
          0,
          1
        );
        const orbitR = 0.17 + logT * 0.42;
        const pRadius = proxSizes[idx] ?? 0.022;
        const ring = createOrbitLoop(
          orbitR,
          spec.inHabitableZone ? '#2DD4BF' : spec.colorHex,
          0
        );
        proxPlanetsGroup.add(ring);
        const ringMat = ring.material as THREE.LineBasicMaterial;

        const exo = buildRealisticExoplanetAssembly(
          spec.id,
          spec.colorHex,
          spec.inHabitableZone,
          '#ffd6b0',
          sharedSphereGeometry,
          disposables
        );
        exo.group.scale.setScalar(pRadius);
        proxPlanetsGroup.add(exo.group);

        // NOTE: mHit attached to pMesh gets parent scale pRadius, so create dedicated anchor node for unscaled proxy + reticle
        const pAnchor = new THREE.Group();
        proxPlanetsGroup.add(pAnchor);
        registerLocalMember(
          spec.id,
          spec.name,
          spec.classification,
          spec.colorHex,
          pAnchor,
          pRadius,
          0.55
        );

        disposables.push(ring.geometry, ringMat);
        return { spec, orbitR, pRadius, ringMat, exo, pAnchor, phase: idx * 2.1 + 0.5 };
      });

      // Coronal flare shockwave ring that expands outward during stochastic flares
      const shockRing = createOrbitLoop(baseVisualRadius * 1.15, '#FB7185', 0);
      shockRing.rotation.x = Math.PI * 0.28;
      primaryGroup.add(shockRing);
      const shockMat = shockRing.material as THREE.LineBasicMaterial;

      // Stochastic H-alpha magnetic flare loop arc
      const arcCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.85, 0.1, 0),
        new THREE.Vector3(1.55, 0.62, 0.2),
        new THREE.Vector3(1.32, -0.22, -0.15),
        new THREE.Vector3(0.82, -0.35, 0),
      ]);
      const flareGeo = new THREE.TubeGeometry(arcCurve, 28, 0.055, 8, false);
      const flareMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#FB4D6D'),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flareArcMesh = new THREE.Mesh(flareGeo, flareMat);
      flareArcMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(flareArcMesh);

      disposables.push(mat, shockRing.geometry, shockMat, flareGeo, flareMat);

      let flareStrength = 0;
      let flareProgress = 1;
      let nextFlareTimer = 3.2;

      updateBody = (dtSim, rawDt, ambientTime, camPos, controls, isSelected, isHovered) => {
        if (dtSim > 0 || isSelected) {
          nextFlareTimer -= rawDt * (0.6 + controls.timeScale * 0.4);
          if (nextFlareTimer <= 0) {
            flareStrength = 1.0;
            flareProgress = 0;
            nextFlareTimer = 3.8 + Math.random() * 5.2;
            flareArcMesh.rotation.y = Math.random() * Math.PI * 2;
            flareArcMesh.rotation.z = (Math.random() - 0.5) * 1.1;
            shockRing.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
            if (isSelected) {
              callbacks.onFlareBurst?.(entry.id, controls.flareBeamIntensity);
            }
          }
        }
        flareStrength = Math.max(0, flareStrength - rawDt * 0.72);
        flareProgress = Math.min(1, flareProgress + rawDt * 0.85);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uFlareBoost.value = flareStrength * controls.flareBeamIntensity;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        flareMat.opacity = Math.min(0.95, flareStrength * 0.9 * controls.flareBeamIntensity);
        shockRing.scale.setScalar((1.0 + flareProgress * 3.4) * controls.starSize);
        shockMat.opacity =
          flareProgress < 1
            ? (1 - flareProgress) * 0.62 * Math.min(1.4, controls.flareBeamIntensity)
            : 0;

        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        glow.sprite.scale.setScalar(
          baseVisualRadius * (4.4 + flareStrength * 1.8) * farGlowBoost * controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          (0.42 + flareStrength * 0.36) * controls.starGain,
          0.12,
          0.9
        );

        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;
        proxPlanetsGroup.visible = clusterGain > 0.015;
        for (const pb of proxBodies) {
          if (dtSim > 0) {
            pb.phase += (rawDt * (pb.spec.periodDays > 100 ? 6.5 : 3.2) * controls.timeScale) / Math.max(2, Math.sqrt(pb.spec.periodDays));
          }
          const targetOp = (pb.spec.inHabitableZone ? 0.65 : 0.36) * clusterGain;
          pb.ringMat.opacity = THREE.MathUtils.damp(pb.ringMat.opacity, targetOp, 8, rawDt);
          const r = pb.orbitR * controls.starSize;
          const x = Math.cos(pb.phase) * r;
          const z = Math.sin(pb.phase) * r;
          pb.exo.group.position.set(x, 0, z);
          pb.exo.group.scale.setScalar(pb.pRadius * Math.max(0.01, clusterGain) * controls.starSize);
          pb.exo.group.rotation.y += rawDt * pb.exo.spinRate;
          if (pb.exo.cloudMesh) pb.exo.cloudMesh.rotation.y += rawDt * 0.045;
          pb.pAnchor.position.set(x, 0, z);
          pb.exo.updateStarDir(-x, 0, -z);
        }
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        primaryMesh.scale.setScalar(dynR);
        flareArcMesh.scale.setScalar(dynR);
        primaryGroup.rotation.y += rawDt * 0.14;
      };
    } else if (sig === 'barnard-proper-motion') {
      const mat = createBlackbodyConvectiveStarMaterial({
        teffK: phys?.teffK ?? 3150,
        limbU: phys?.limbDarkeningU ?? 0.66,
        hdrIntensity: phys?.hdrIntensity ?? 1.18,
        enhancedHex: entry.enhancedColorHex,
        noiseScale: 8.2,
        spotCoverage: 0.14,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#FB923C', 0.42, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.5);
      primaryGroup.add(glow.sprite);

      // Compute sky-tangent proper motion vector (10.36"/yr)
      const pmVec: Vec3Coords = entry.properMotion
        ? computeProperMotionVectorLyPerYear(
            entry.raHours,
            entry.decDeg,
            entry.distanceLy,
            entry.properMotion.muRaStarMasYr,
            entry.properMotion.muDecMasYr
          )
        : { x: 0, y: 1, z: 0 };
      const pmDir = new THREE.Vector3(pmVec.x, pmVec.y, pmVec.z);
      if (pmDir.lengthSq() > 1e-16) pmDir.normalize();
      else pmDir.set(0, 1, 0);

      // Gradient fading proper-motion wake (16 segments fading softly toward both tails)
      const spanHalf = 1.45;
      const wakeSegments = 16;
      const trailPositions = new Float32Array((wakeSegments + 1) * 3);
      const trailColors = new Float32Array((wakeSegments + 1) * 3);
      for (let i = 0; i <= wakeSegments; i++) {
        const u = i / wakeSegments;
        const s = u * 2 - 1;
        trailPositions[i * 3] = pmDir.x * s * spanHalf;
        trailPositions[i * 3 + 1] = pmDir.y * s * spanHalf;
        trailPositions[i * 3 + 2] = pmDir.z * s * spanHalf;
        // Center peak brightening fading smoothly to zero at ends
        const fade = Math.sin(u * Math.PI);
        trailColors[i * 3] = 0.18 * fade;
        trailColors[i * 3 + 1] = 0.85 * fade;
        trailColors[i * 3 + 2] = 0.78 * fade;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
      trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      root.add(trailLine);

      // Soft luminous motion beacon along proper-motion wake
      const markerMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color('#FDE047'),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const markerSprite = new THREE.Sprite(markerMat);
      markerSprite.scale.setScalar(0.24);
      root.add(markerSprite);

      disposables.push(mat, trailGeo, trailMat, markerMat);

      let pmPhase = 0;

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        primaryMesh.scale.setScalar(dynR);
        glow.sprite.scale.setScalar(dynR * 4.5 * farGlowBoost);
        glow.mat.opacity = THREE.MathUtils.clamp(0.42 * controls.starGain, 0.1, 0.82);
        primaryGroup.rotation.y += rawDt * 0.12;

        const showTrail = controls.pmTimeLapse || isSelected || isHovered;
        trailMat.opacity = THREE.MathUtils.damp(trailMat.opacity, showTrail ? 0.82 : 0, 8, rawDt);
        trailLine.visible = trailMat.opacity > 0.01;
        markerSprite.visible = controls.pmTimeLapse || isSelected;
        if (controls.pmTimeLapse) {
          pmPhase = (pmPhase + rawDt * 0.35 * controls.timeScale) % 1;
          const t = pmPhase * 2 - 1;
          markerSprite.position.copy(pmDir).multiplyScalar(t * spanHalf);
        } else {
          markerSprite.position.copy(pmDir).multiplyScalar(0.5);
        }
      };
    } else if (sig === 'sirius-binary-diffraction') {
      const matA = createHotBlackbodyStarMaterial({
        teffK: phys?.teffK ?? 9940,
        limbU: phys?.limbDarkeningU ?? 0.45,
        hdrIntensity: phys?.hdrIntensity ?? 1.72,
        enhancedHex: entry.enhancedColorHex,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, matA);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glowA = createCoronaSprite('#E0F2FE', 0.62, disposables);
      glowA.sprite.scale.setScalar(baseVisualRadius * 4.8);
      primaryGroup.add(glowA.sprite);

      // Compact 4-point optical diffraction-spike billboard plane (Sirius A brilliance)
      const spikeGeo = new THREE.PlaneGeometry(1.8, 1.8);
      const spikeMat = createDiffractionSpikeMaterial('#CAD7FF');
      const spikePlane = new THREE.Mesh(spikeGeo, spikeMat);
      primaryGroup.add(spikePlane);

      // Sirius B (DA2 ~25,000 K Earth-sized white dwarf companion, 0.0084 R☉, intense bloom, ~50 yr orbit)
      const compSpec = entry.companion!;
      const matB = createHotBlackbodyStarMaterial({
        teffK: phys?.companionTeffK ?? 25000,
        limbU: 0.42,
        hdrIntensity: phys?.companionHdrIntensity ?? 2.85,
        enhancedHex: '#67E8F9',
      });
      const siriusBMesh = new THREE.Mesh(sharedSphereGeometry, matB);
      const siriusBRadius = 0.044;
      siriusBMesh.scale.setScalar(siriusBRadius);
      root.add(siriusBMesh);

      const glowB = createCoronaSprite('#67E8F9', 0.56, disposables);
      glowB.sprite.scale.setScalar(siriusBRadius * 4.4);
      root.add(glowB.sprite);

      const orbitRing = createOrbitLoop(1, '#93C5FD', 0);
      root.add(orbitRing);
      const orbitMat = orbitRing.material as THREE.LineBasicMaterial;

      const siriusBAnchor = new THREE.Group();
      root.add(siriusBAnchor);
      registerLocalMember(
        compSpec.id,
        compSpec.name,
        compSpec.spectralClass,
        '#67E8F9',
        siriusBAnchor,
        siriusBRadius,
        0.58
      );

      disposables.push(matA, spikeGeo, spikeMat, matB, orbitRing.geometry, orbitMat);

      let binaryAngle = 0.85;
      let currentSep = compSpec.exaggeratedSceneSep;

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;

        matA.uniforms.uTime.value = ambientTime;
        matA.uniforms.uGain.value = controls.starGain;
        matA.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        matB.uniforms.uTime.value = ambientTime;
        matB.uniforms.uGain.value = controls.starGain;
        matB.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        const dynRA = getDynamicRadius(controls, isSelected, rawDt);
        const wantTrueB =
          controls.scaleMode === 'true-ratio' ||
          (controls.scaleMode === 'auto' && isSelected);
        // Sirius B is Earth-sized (0.0084 R☉ vs 1.711 R☉): tiny pinpoint sphere + strong HDR bloom in true-ratio mode
        const dynRB = (wantTrueB ? 0.015 : siriusBRadius) * controls.starSize;
        primaryMesh.scale.setScalar(dynRA);
        glowA.sprite.scale.setScalar(dynRA * 4.8 * farGlowBoost);
        glowA.mat.opacity = THREE.MathUtils.clamp(0.62 * controls.starGain, 0.2, 0.92);
        siriusBMesh.visible = clusterGain > 0.02;
        glowB.sprite.visible = clusterGain > 0.02;
        siriusBMesh.scale.setScalar(dynRB * Math.max(0.01, clusterGain));
        glowB.sprite.scale.setScalar(
          (wantTrueB ? siriusBRadius * 6.2 : siriusBRadius * 4.4) *
            controls.starSize *
            Math.max(0.01, clusterGain)
        );
        glowB.mat.opacity = THREE.MathUtils.clamp(
          (wantTrueB ? 0.85 : 0.62) * controls.starGain * clusterGain,
          0,
          0.96
        );

        spikeMat.uniforms.uTime.value = ambientTime;
        spikeMat.uniforms.uIntensity.value = 0.88 * controls.starGain;
        spikePlane.scale.setScalar(controls.starSize);
        spikePlane.lookAt(cameraPos);

        const targetSep = controls.binaryExaggerated ? compSpec.exaggeratedSceneSep : 0.20;
        currentSep = THREE.MathUtils.damp(currentSep, targetSep, 6, rawDt);
        orbitRing.scale.setScalar(currentSep);

        orbitMat.opacity = THREE.MathUtils.damp(
          orbitMat.opacity,
          0.48 * clusterGain,
          8,
          rawDt
        );
        orbitRing.visible = orbitMat.opacity > 0.01;

        // Eccentric binary approximation (e = 0.5914) with Keplerian speed modulation dθ/dt ∝ 1/r^1.65
        const ecc = compSpec.eccentricity;
        const rPrev = (currentSep * (1 - ecc * ecc)) / (1 + ecc * Math.cos(binaryAngle));
        if (dtSim > 0) {
          const keplerRate = Math.pow(currentSep / Math.max(0.1, rPrev), 1.65);
          binaryAngle += dtSim * 0.24 * controls.timeScale * keplerRate;
        }
        const r = (currentSep * (1 - ecc * ecc)) / (1 + ecc * Math.cos(binaryAngle));
        const bx = Math.cos(binaryAngle) * r;
        const bz = Math.sin(binaryAngle) * r;
        siriusBMesh.position.set(bx, 0, bz);
        glowB.sprite.position.set(bx, 0, bz);
        siriusBAnchor.position.set(bx, 0, bz);
      };
    } else if (sig === 'vega-oblate-gravity-darkening') {
      // CHARA/MIRC (Monnier 2012): R_pole = 2.418 R☉, R_eq = 2.726 R☉ (ratio 0.8870),
      // Teff pole 10,070 K -> eq 8,910 K, T ∝ g^0.231, pole tilted ~6° toward viewer, P_rot = 0.71 d
      const vegaOblateRatio =
        (phys?.radiusPoleSolar ?? 2.418) / (phys?.radiusEqSolar ?? 2.726);
      const mat = createVegaOblateMaterial({
        teffPoleK: phys?.teffPoleK ?? 10070,
        teffEqK: phys?.teffEqK ?? 8910,
        beta: phys?.gravityDarkeningBeta ?? 0.231,
        limbU: phys?.limbDarkeningU ?? 0.44,
        hdrIntensity: phys?.hdrIntensity ?? 1.66,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.set(
        baseVisualRadius,
        baseVisualRadius * vegaOblateRatio,
        baseVisualRadius
      );
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#BAE6FD', 0.54, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.6);
      primaryGroup.add(glow.sprite);

      // Orient Vega's spin pole tilted ~6° toward Sol (viewer)
      const dirToSol = new THREE.Vector3(-entry.positionLy.x, -entry.positionLy.y, -entry.positionLy.z).normalize();
      primaryGroup.quaternion.setFromUnitVectors(scratchUp, dirToSol);
      primaryGroup.rotateX(THREE.MathUtils.degToRad(phys?.polarTiltDeg ?? 6.0));

      // Compact icy circumstellar debris disk in Vega's equatorial plane (<= 0.46 ly)
      const diskGeo = new THREE.RingGeometry(0.24, 0.46, 72, 2);
      const diskMat = createVegaDebrisDiskMaterial();
      const diskMesh = new THREE.Mesh(diskGeo, diskMat);
      diskMesh.rotation.x = Math.PI * 0.5;
      primaryGroup.add(diskMesh);

      // 180 orbiting icy planetesimal / dust grains with differential Keplerian rotation
      const debrisCount = 180;
      const debrisPos = new Float32Array(debrisCount * 3);
      const debrisRadii = new Float32Array(debrisCount);
      const debrisAngles = new Float32Array(debrisCount);
      const debrisY = new Float32Array(debrisCount);
      let vSeed = 4099;
      const vRand = () => {
        vSeed = (vSeed * 1664525 + 1013904223) >>> 0;
        return vSeed / 4294967296;
      };
      for (let i = 0; i < debrisCount; i++) {
        const r = 0.26 + Math.pow(vRand(), 0.85) * 0.20;
        const a = vRand() * Math.PI * 2;
        const y = (vRand() - 0.5) * 0.03;
        debrisRadii[i] = r;
        debrisAngles[i] = a;
        debrisY[i] = y;
        debrisPos[i * 3] = Math.cos(a) * r;
        debrisPos[i * 3 + 1] = y;
        debrisPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const debrisGeo = new THREE.BufferGeometry();
      const debrisPosAttr = new THREE.BufferAttribute(debrisPos, 3);
      debrisGeo.setAttribute('position', debrisPosAttr);
      const debrisMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#BAE6FD'),
        size: 0.042,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const debrisPts = new THREE.Points(debrisGeo, debrisMat);
      primaryGroup.add(debrisPts);

      disposables.push(mat, diskGeo, diskMat, debrisGeo, debrisMat);

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        diskMat.uniforms.uTime.value = ambientTime;
        diskMat.uniforms.uGain.value = controls.starGain;
        diskMat.uniforms.uOpacity.value = clusterGain;
        debrisMat.opacity = 0.72 * clusterGain;
        diskMesh.visible = clusterGain > 0.02;
        debrisPts.visible = false;

        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        primaryMesh.scale.set(dynR, dynR * vegaOblateRatio, dynR);
        glow.sprite.scale.setScalar(dynR * 4.6 * farGlowBoost);
        glow.mat.opacity = THREE.MathUtils.clamp(0.54 * controls.starGain, 0.16, 0.88);
        diskMesh.scale.setScalar(controls.starSize);
        debrisPts.scale.setScalar(controls.starSize);
        // P_rot = 0.71 d mapped cleanly to accelerated visual spin
        const vegaSpinRate = (1.0 / (phys?.rotationPeriodDays ?? 0.71)) * 0.85 * (0.4 + controls.timeScale * 0.6);
        primaryMesh.rotation.y += rawDt * vegaSpinRate;

        if (debrisPts.visible) {
          const rateScale = rawDt * (0.28 + controls.timeScale * 0.24);
          for (let i = 0; i < debrisCount; i++) {
            const r = debrisRadii[i];
            debrisAngles[i] += rateScale / Math.pow(r * 2.2, 1.35);
            const a = debrisAngles[i];
            debrisPos[i * 3] = Math.cos(a) * r;
            debrisPos[i * 3 + 1] = debrisY[i] + Math.sin(ambientTime * 1.1 + i) * 0.004;
            debrisPos[i * 3 + 2] = Math.sin(a) * r;
          }
          debrisPosAttr.needsUpdate = true;
        }
      };
    } else if (sig === 'trappist-1-transiting-system') {
      const mat = createBlackbodyConvectiveStarMaterial({
        teffK: phys?.teffK ?? 2566,
        limbU: phys?.limbDarkeningU ?? 0.72,
        hdrIntensity: phys?.hdrIntensity ?? 1.16,
        enhancedHex: entry.enhancedColorHex,
        noiseScale: 9.5,
        spotCoverage: 0.28,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#F97316', 0.42, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.4);
      primaryGroup.add(glow.sprite);

      // Optional manual-download Sketchfab CC BY GLB (/public/assets/models/trappist1_system.glb)
      let optionalTrapGlb: THREE.Group | null = null;
      loadNormalizedGltfScene('/assets/models/trappist1_system.glb').then((scene) => {
        if (!scene) return;
        if (isDisposed) {
          disposeObject3DResources(scene);
          return;
        }
        scene.scale.setScalar(0.42);
        scene.visible = false;
        root.add(scene);
        loadedExternalObjects.push(scene);
        optionalTrapGlb = scene;
      });

      const planetsGroup = new THREE.Group();
      // Tilt edge-on toward Sol so transits across the stellar disk are visually clear
      const dirToSol = new THREE.Vector3(-entry.positionLy.x, -entry.positionLy.y, -entry.positionLy.z).normalize();
      const tiltQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirToSol);
      planetsGroup.quaternion.copy(tiltQuat);
      planetsGroup.rotateX(0.08);
      root.add(planetsGroup);

      const tSpecs = entry.trappistPlanets ?? [];
      const tMinAu = tSpecs[0]?.semiMajorAxisAu ?? 0.01154;
      const tMaxAu = tSpecs[tSpecs.length - 1]?.semiMajorAxisAu ?? 0.06189;
      const tSpanAu = Math.max(1e-4, tMaxAu - tMinAu);
      const tPlanets = tSpecs.map((spec, idx) => {
        const auFrac = THREE.MathUtils.clamp((spec.semiMajorAxisAu - tMinAu) / tSpanAu, 0, 1);
        const orbitR = 0.13 + auFrac * 0.36;
        const ring = createOrbitLoop(
          orbitR,
          spec.inHabitableZone ? '#2DD4BF' : '#64748B',
          0
        );
        planetsGroup.add(ring);
        const ringMat = ring.material as THREE.LineBasicMaterial;

        const pRadius = 0.014 + spec.radiusEarth * 0.0045;
        const exo = buildRealisticExoplanetAssembly(
          `trappist-1${spec.letter}`,
          spec.colorHex,
          spec.inHabitableZone,
          '#ffcca3',
          sharedSphereGeometry,
          disposables
        );
        exo.group.scale.setScalar(pRadius);
        planetsGroup.add(exo.group);

        const pAnchor = new THREE.Group();
        planetsGroup.add(pAnchor);
        registerLocalMember(
          `trappist-1${spec.letter}`,
          `TRAPPIST-1${spec.letter}`,
          spec.inHabitableZone ? 'Temperate Rocky (HZ)' : 'Resonant Exoplanet',
          spec.colorHex,
          pAnchor,
          pRadius,
          0.50
        );

        disposables.push(ring.geometry, ringMat);
        return { spec, orbitR, pRadius, ringMat, exo, pAnchor, phase: idx * 1.1 };
      });

      disposables.push(mat);

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;

        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        primaryMesh.scale.setScalar(dynR);
        glow.sprite.scale.setScalar(dynR * 4.4 * farGlowBoost);
        glow.mat.opacity = THREE.MathUtils.clamp(0.42 * controls.starGain, 0.12, 0.82);
        primaryGroup.rotation.y += rawDt * 0.22;

        if (optionalTrapGlb) {
          optionalTrapGlb.visible = clusterGain > 0.15;
          optionalTrapGlb.scale.setScalar(0.46 * controls.starSize * clusterGain);
          optionalTrapGlb.rotation.y += rawDt * 0.08 * controls.timeScale;
        }
        planetsGroup.visible = clusterGain > 0.015;
        for (const tp of tPlanets) {
          if (dtSim > 0) {
            tp.phase += (rawDt * 4.5 * controls.timeScale) / tp.spec.periodDays;
          }
          const targetOp = (tp.spec.inHabitableZone ? 0.65 : 0.36) * clusterGain;
          tp.ringMat.opacity = THREE.MathUtils.damp(tp.ringMat.opacity, targetOp, 8, rawDt);

          const r = tp.orbitR * controls.starSize;
          const x = Math.cos(tp.phase) * r;
          const z = Math.sin(tp.phase) * r;
          tp.exo.group.position.set(x, 0, z);
          tp.exo.group.scale.setScalar(tp.pRadius * Math.max(0.01, clusterGain) * controls.starSize);
          tp.exo.group.rotation.y += rawDt * tp.exo.spinRate;
          if (tp.exo.cloudMesh) tp.exo.cloudMesh.rotation.y += rawDt * 0.05;
          tp.pAnchor.position.set(x, 0, z);
          tp.exo.updateStarDir(-x, 0, -z);
        }
      };
    } else if (sig === 'betelgeuse-convective-dimming') {
      // ALMA potw1726a / potw2634a morphology: ~3,600 K, 764 R☉, 2-3 giant convection cells
      const mat = createBetelgeuseGiantCellMaterial({
        teffK: phys?.teffK ?? 3600,
        limbU: phys?.limbDarkeningU ?? 0.78,
        hdrIntensity: phys?.hdrIntensity ?? 1.38,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const haloMat = createFresnelHaloMaterial('#F97316', 2.2, 0.55, false);
      const haloMesh = new THREE.Mesh(sharedSphereGeometry, haloMat);
      haloMesh.scale.setScalar(baseVisualRadius * 1.24);
      primaryGroup.add(haloMesh);

      const glow = createCoronaSprite('#FB923C', 0.58, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.8);
      primaryGroup.add(glow.sprite);

      // Optional manual-download Sketchfab CC BY GLB (/public/assets/models/betelgeuse_artistic.glb)
      let optionalBetelGlb: THREE.Group | null = null;
      loadNormalizedGltfScene('/assets/models/betelgeuse_artistic.glb').then((scene) => {
        if (!scene) return;
        if (isDisposed) {
          disposeObject3DResources(scene);
          return;
        }
        primaryGroup.add(scene);
        loadedExternalObjects.push(scene);
        optionalBetelGlb = scene;
        primaryMesh.visible = false;
      });

      // 220 outflowing silicate/circumstellar mass-loss plume dust particles
      const plumeCount = 220;
      const plumePos = new Float32Array(plumeCount * 3);
      const plumeDir = new Float32Array(plumeCount * 3);
      const plumeProgress = new Float32Array(plumeCount);
      const plumeSpeed = new Float32Array(plumeCount);
      let bSeed = 88421;
      const bRand = () => {
        bSeed = (bSeed * 1664525 + 1013904223) >>> 0;
        return bSeed / 4294967296;
      };
      for (let i = 0; i < plumeCount; i++) {
        const az = bRand() * Math.PI * 2;
        const el = Math.asin(2 * bRand() - 1);
        const dx = Math.cos(az) * Math.cos(el);
        const dy = Math.sin(el);
        const dz = Math.sin(az) * Math.cos(el);
        plumeDir[i * 3] = dx;
        plumeDir[i * 3 + 1] = dy;
        plumeDir[i * 3 + 2] = dz;
        plumeProgress[i] = bRand();
        plumeSpeed[i] = 0.08 + bRand() * 0.12;
        const r = baseVisualRadius * (1.06 + plumeProgress[i] * 1.1);
        plumePos[i * 3] = dx * r;
        plumePos[i * 3 + 1] = dy * r;
        plumePos[i * 3 + 2] = dz * r;
      }
      const plumeGeo = new THREE.BufferGeometry();
      const plumePosAttr = new THREE.BufferAttribute(plumePos, 3);
      plumeGeo.setAttribute('position', plumePosAttr);
      const plumeMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#FB923C'),
        size: 0.09,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const plumePts = new THREE.Points(plumeGeo, plumeMat);
      root.add(plumePts);

      disposables.push(mat, haloMat, plumeGeo, plumeMat);

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected) => {
        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 220) * 1.65;
        const pulse = Math.sin(ambientTime * 0.72);
        // Periodic replay of the 2019-2020 Great Dimming dust occultation cycle
        const dimWave = 0.5 + 0.5 * Math.sin(ambientTime * 0.32 - 0.8);
        const dimming = Math.pow(dimWave, 2.2);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uPulse.value = pulse;
        mat.uniforms.uDimming.value = dimming;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        haloMat.uniforms.uTime.value = ambientTime;
        haloMat.uniforms.uIntensity.value = (0.52 - dimming * 0.25) * controls.starGain;
        glow.sprite.scale.setScalar(baseVisualRadius * (4.8 + pulse * 0.22) * farGlowBoost * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp((0.55 - dimming * 0.18) * controls.starGain, 0.16, 0.88);

        plumePts.visible = false;

        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        primaryMesh.scale.setScalar(dynR);
        if (optionalBetelGlb) {
          optionalBetelGlb.scale.setScalar(dynR * 1.05);
        }
        haloMesh.scale.setScalar(dynR * 1.26);
        glow.sprite.scale.setScalar(dynR * (4.8 + pulse * 0.22) * farGlowBoost);
        primaryGroup.rotation.y += rawDt * 0.06;
      };
    } else if (sig === 'van-maanen-metal-accretion') {
      // Featureless cool DZ8 white dwarf (~6,000 K, ~0.011 R☉): tiny sphere + intense bloom in true-ratio mode
      const mat = createCoolWhiteDwarfMaterial({
        teffK: phys?.teffK ?? 6000,
        limbU: phys?.limbDarkeningU ?? 0.56,
        hdrIntensity: phys?.hdrIntensity ?? 2.35,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#E0F2FE', 0.56, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.2);
      primaryGroup.add(glow.sprite);

      // Compact spiraling rocky debris accretion stream particles (<= 0.46 ly)
      const count = 160;
      const pos = new Float32Array(count * 3);
      const phases = new Float32Array(count);
      const radii = new Float32Array(count);
      const heights = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const r = 0.16 + t * 0.30;
        const a = t * Math.PI * 10;
        const y = (Math.random() - 0.5) * 0.025;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = Math.sin(a) * r;
        phases[i] = a;
        radii[i] = r;
        heights[i] = y;
      }
      const streamGeo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pos, 3);
      streamGeo.setAttribute('position', posAttr);
      const streamMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: '#93C5FD',
        size: 0.048,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const streamPts = new THREE.Points(streamGeo, streamMat);
      streamPts.rotation.x = 0.35;
      root.add(streamPts);

      disposables.push(mat, streamGeo, streamMat);

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        const wantTrueWd =
          controls.scaleMode === 'true-ratio' ||
          (controls.scaleMode === 'auto' && isSelected);
        primaryMesh.scale.setScalar(dynR);
        glow.sprite.scale.setScalar(
          (wantTrueWd ? baseVisualRadius * 5.8 : dynR * 4.8) * farGlowBoost * controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          (wantTrueWd ? 0.78 : 0.48) * controls.starGain,
          0.14,
          0.95
        );
        primaryGroup.rotation.y += rawDt * 0.32;

        streamPts.visible = false;
        streamMat.opacity = 0;
        if (streamPts.visible) {
          // Differential Keplerian shear (inner debris orbits faster than outer stream)
          const shearRate = rawDt * (0.28 + controls.timeScale * 0.32);
          for (let i = 0; i < count; i++) {
            const r = radii[i];
            phases[i] -= shearRate / Math.pow(r * 2.5, 1.5);
            const a = phases[i];
            pos[i * 3] = Math.cos(a) * r;
            pos[i * 3 + 1] = heights[i] + Math.sin(ambientTime * 1.4 + i) * 0.004;
            pos[i * 3 + 2] = Math.sin(a) * r;
          }
          posAttr.needsUpdate = true;
          streamPts.scale.setScalar(controls.starSize);
        }
      };
    } else if (sig === 'luhman-16-weather-bands') {
      // Luhman 16A (~1,350 K, ~1 R_Jup) + Luhman 16B (~1,210 K, ~1 R_Jup, VLT Doppler map)
      const matA = createBlackbodyConvectiveStarMaterial({
        teffK: phys?.teffK ?? 1350,
        limbU: phys?.limbDarkeningU ?? 0.54,
        hdrIntensity: phys?.hdrIntensity ?? 0.96,
        enhancedHex: entry.enhancedColorHex,
        noiseScale: 7.2,
        spotCoverage: 0.58,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, matA);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glowA = createCoronaSprite('#FB923C', 0.34, disposables);
      glowA.sprite.scale.setScalar(baseVisualRadius * 4.2);
      primaryGroup.add(glowA.sprite);

      const compSpec = entry.companion!;
      const matB = createLuhman16BMaterial({
        teffK: phys?.companionTeffK ?? 1210,
        limbU: phys?.limbDarkeningU ?? 0.54,
        hdrIntensity: phys?.companionHdrIntensity ?? 0.92,
      });
      const meshB = new THREE.Mesh(sharedSphereGeometry, matB);
      meshB.scale.setScalar(baseVisualRadius * 0.96);
      root.add(meshB);

      // Lazy-load real VLT/CRIRES Doppler weather map (I. Crossfield / MPIA, ESO eso1404)
      loadFirstAvailableTexture(
        ['/assets/textures/luhman16b_map.jpg', '/assets/textures/luhman16b_map.png'],
        { srgb: true, wrapS: THREE.RepeatWrapping }
      ).then((tex) => {
        if (!tex) return;
        if (isDisposed) {
          tex.dispose();
          return;
        }
        matB.uniforms.uWeatherMap.value = tex;
        matB.uniforms.uHasWeatherMap.value = 1.0;
      });

      const glowB = createCoronaSprite('#FDBA74', 0.32, disposables);
      glowB.sprite.scale.setScalar(baseVisualRadius * 3.8);
      root.add(glowB.sprite);

      const orbitRing = createOrbitLoop(1, '#FB923C', 0);
      root.add(orbitRing);
      const orbitMat = orbitRing.material as THREE.LineBasicMaterial;

      const luhmanBAnchor = new THREE.Group();
      root.add(luhmanBAnchor);
      registerLocalMember(
        compSpec.id,
        compSpec.name,
        compSpec.spectralClass,
        '#FDBA74',
        luhmanBAnchor,
        baseVisualRadius * 0.92,
        0.52
      );

      disposables.push(matA, matB, orbitRing.geometry, orbitMat);

      let binAngle = 0.4;
      let currentSep = compSpec.exaggeratedSceneSep;

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 160) * 1.45;
        const proxBloom = 1.0 - THREE.MathUtils.smoothstep(camDist, 1.8, 3.2);
        const clusterGain = isSelected ? 1.0 : isHovered ? Math.max(proxBloom, 0.72) : proxBloom;

        matA.uniforms.uTime.value = ambientTime;
        matA.uniforms.uGain.value = controls.starGain;
        matA.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        matB.uniforms.uTime.value = ambientTime;
        matB.uniforms.uGain.value = controls.starGain;
        matB.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        primaryMesh.scale.setScalar(dynR);
        glowA.sprite.scale.setScalar(dynR * 4.2 * farGlowBoost);
        meshB.visible = clusterGain > 0.02;
        glowB.sprite.visible = clusterGain > 0.02;
        meshB.scale.setScalar(dynR * 0.98 * Math.max(0.01, clusterGain));
        glowB.sprite.scale.setScalar(dynR * 3.8 * Math.max(0.01, clusterGain));
        glowB.mat.opacity = THREE.MathUtils.clamp(0.32 * controls.starGain * clusterGain, 0, 0.72);

        const targetSep = controls.binaryExaggerated ? compSpec.exaggeratedSceneSep : 0.18;
        currentSep = THREE.MathUtils.damp(currentSep, targetSep, 6, rawDt);
        orbitRing.scale.setScalar(currentSep);

        orbitMat.opacity = THREE.MathUtils.damp(orbitMat.opacity, 0.45 * clusterGain, 8, rawDt);
        orbitRing.visible = orbitMat.opacity > 0.01;

        if (dtSim > 0) {
          binAngle += dtSim * 0.42 * controls.timeScale;
        }
        primaryGroup.position.set(-Math.cos(binAngle) * currentSep * 0.45, 0, -Math.sin(binAngle) * currentSep * 0.45);
        const bx = Math.cos(binAngle) * currentSep * 0.55;
        const bz = Math.sin(binAngle) * currentSep * 0.55;
        meshB.position.set(bx, 0, bz);
        glowB.sprite.position.set(bx, 0, bz);
        luhmanBAnchor.position.set(bx, 0, bz);
        meshB.rotation.y += rawDt * 0.72;
      };
    } else if (sig === 'wise-0855-cold-ember') {
      // WISE 0855-0714 (Y4, 276±9 K, water-ice clouds):
      // DUAL MODE: default 'infrared' (JWST false-color glowing Jupiter bands + patchy ice clouds, non-blooming)
      // vs 'visible' (near-black plum sphere, ZERO visible thermal emission — NEVER blackbody-shaded!)
      const mat = createWise0855DualModeMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);
      disposables.push(mat);

      let irBlend = 1.0;
      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls, isSelected) => {
        const targetIr = controls.wiseViewMode === 'visible' ? 0.0 : 1.0;
        irBlend = THREE.MathUtils.damp(irBlend, targetIr, 8, rawDt);
        const dynR = getDynamicRadius(controls, isSelected, rawDt);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uIrMode.value = irBlend;
        primaryMesh.scale.setScalar(dynR);
        primaryGroup.rotation.y += rawDt * 0.35;
        primaryMesh.rotation.z = Math.sin(ambientTime * 0.6) * 0.04;
      };
    } else if (sig === 'rx-j1856-thermal-only') {
      // RX J1856.5-3754 (~0.7 MK, ~10–14 km): quiet thermal emitter, STRICTLY NO BEAMS
      const mat = createNeutronThermalMaterial({
        teffK: phys?.teffK ?? 700_000,
        limbU: phys?.limbDarkeningU ?? 0.35,
        hdrIntensity: phys?.hdrIntensity ?? 3.1,
        tintHex: '#67E8F9',
        hasPolarCaps: false,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const haloMat = createFresnelHaloMaterial('#67E8F9', 2.8, 0.56, false);
      const haloMesh = new THREE.Mesh(sharedSphereGeometry, haloMat);
      haloMesh.scale.setScalar(baseVisualRadius * 1.45);
      primaryGroup.add(haloMesh);

      const glow = createCoronaSprite('#67E8F9', 0.62, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 6.4);
      primaryGroup.add(glow.sprite);

      disposables.push(mat, haloMat);

      updateBody = (_dtSim, rawDt, ambientTime, camPos, controls, isSelected) => {
        const camDist = scratchCamLocal.copy(camPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 200) * 1.6;
        const pulse = 0.94 + 0.06 * Math.sin(ambientTime * ((Math.PI * 2) / 7.055));
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        const wantTrue =
          controls.scaleMode === 'true-ratio' ||
          (controls.scaleMode === 'auto' && isSelected);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        haloMat.uniforms.uTime.value = ambientTime;
        haloMat.uniforms.uIntensity.value = (wantTrue ? 0.85 : 0.56) * pulse * controls.starGain;
        glow.sprite.scale.setScalar(
          (wantTrue ? baseVisualRadius * 7.2 : dynR * 5.6) * farGlowBoost * controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          (wantTrue ? 0.84 : 0.56) * pulse * controls.starGain,
          0.16,
          0.96
        );
        primaryMesh.scale.setScalar(dynR);
        haloMesh.scale.setScalar(dynR * (wantTrue ? 2.4 : 1.45));
        primaryGroup.rotation.y += (rawDt * (Math.PI * 2)) / 7.055;
      };
    } else if (sig === 'vela-fast-pulsar-glitch') {
      // Vela Pulsar (~1 MK, ~12 km, P = 89 ms): tilted lighthouse beams + ~0.7c polar jets
      // + lazy-loaded Chandra GLB light-year-scale remnant nebula (/public/assets/models/vela_remnant.glb)
      const crustMat = createNeutronThermalMaterial({
        teffK: phys?.teffK ?? 1_000_000,
        limbU: phys?.limbDarkeningU ?? 0.32,
        hdrIntensity: phys?.hdrIntensity ?? 3.4,
        tintHex: '#38BDF8',
        hasPolarCaps: true,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, crustMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#38BDF8', 0.66, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 6.0);
      primaryGroup.add(glow.sprite);

      const spinGroup = new THREE.Group();
      root.add(spinGroup);

      // Magnetic dipole tilted 32 degrees from spin axis (two lighthouse beam cones)
      const dipoleGroup = new THREE.Group();
      dipoleGroup.rotation.z = THREE.MathUtils.degToRad(32);
      spinGroup.add(dipoleGroup);

      const coneGeo = new THREE.ConeGeometry(0.24, 1.85, 24, 1, true);
      const beamMat = createPulsarBeamShader('#38BDF8', false);

      const northCone = new THREE.Mesh(coneGeo, beamMat);
      northCone.position.y = 0.925;
      northCone.rotation.x = Math.PI;
      dipoleGroup.add(northCone);

      const southCone = new THREE.Mesh(coneGeo, beamMat);
      southCone.position.y = -0.925;
      dipoleGroup.add(southCone);

      // Collimated ~0.7c relativistic polar jets aligned along the spin axis
      const jetGeo = new THREE.CylinderGeometry(0.012, 0.055, 2.35, 16, 1, true);
      const jetMat = createPulsarBeamShader('#BAE6FD', false);
      const northJet = new THREE.Mesh(jetGeo, jetMat);
      northJet.position.y = 1.25;
      root.add(northJet);
      const southJet = new THREE.Mesh(jetGeo, jetMat);
      southJet.position.y = -1.25;
      southJet.rotation.x = Math.PI;
      root.add(southJet);

      // Lazy-load Smithsonian Voyager Chandra Vela Remnant GLB (fallback to stylized GLB, then procedural PWN)
      let remnantGlb: THREE.Group | null = null;
      (async () => {
        const primary = await loadNormalizedGltfScene('/assets/models/vela_remnant.glb');
        const loaded =
          primary ?? (await loadNormalizedGltfScene('/assets/models/vela_pulsar_stylized.glb'));
        if (!loaded) return;
        if (isDisposed) {
          disposeObject3DResources(loaded);
          return;
        }
        // Style remnant shell as a translucent light-year-scale Chandra X-ray ejecta nebula
        loaded.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            const std = m as THREE.MeshStandardMaterial;
            if (!std) return;
            std.transparent = true;
            std.opacity = 0.42;
            std.depthWrite = false;
            std.blending = THREE.AdditiveBlending;
            std.needsUpdate = true;
          });
        });
        loaded.scale.setScalar(2.4);
        root.add(loaded);
        loadedExternalObjects.push(loaded);
        remnantGlb = loaded;
      })();

      // Procedural Pulsar Wind Nebula equatorial plasma stream (also enriches GLB center)
      const pwnCount = 160;
      const pwnPos = new Float32Array(pwnCount * 3);
      const pwnAngles = new Float32Array(pwnCount);
      const pwnRadii = new Float32Array(pwnCount);
      const pwnY = new Float32Array(pwnCount);
      for (let i = 0; i < pwnCount; i++) {
        const frac = i / pwnCount;
        const r = 0.22 + frac * 0.95;
        const a = frac * Math.PI * 12;
        const y = ((i % 9) - 4) * 0.025;
        pwnRadii[i] = r;
        pwnAngles[i] = a;
        pwnY[i] = y;
        pwnPos[i * 3] = Math.cos(a) * r;
        pwnPos[i * 3 + 1] = y;
        pwnPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const pwnGeo = new THREE.BufferGeometry();
      const pwnPosAttr = new THREE.BufferAttribute(pwnPos, 3);
      pwnGeo.setAttribute('position', pwnPosAttr);
      const pwnMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#7DD3FC'),
        size: 0.075,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pwnPts = new THREE.Points(pwnGeo, pwnMat);
      root.add(pwnPts);

      disposables.push(crustMat, coneGeo, beamMat, jetGeo, jetMat, pwnGeo, pwnMat);

      let glitchBoost = 0;
      let nextGlitchTimer = 6.5;
      let prevBeamAlign = 0;
      const velaPeriodSec = (phys?.spinPeriodMs ?? 89) / 1000; // 0.089 s

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected) => {
        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 240) * 1.8;
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        const wantTrue =
          controls.scaleMode === 'true-ratio' ||
          (controls.scaleMode === 'auto' && isSelected);

        if (dtSim > 0 || isSelected) {
          nextGlitchTimer -= rawDt * (0.5 + controls.timeScale * 0.5);
          if (nextGlitchTimer <= 0) {
            glitchBoost = 1.0;
            nextGlitchTimer = 6.5 + Math.random() * 6.5;
          }
        }
        glitchBoost = Math.max(0, glitchBoost - rawDt * 0.85);

        // Exact real spin period (89 ms) divided by user-selected slowdown factor (no 11 Hz strobe!)
        const slowdown = Math.max(10, controls.pulsarSlowdown || 40);
        const omega = ((Math.PI * 2) / velaPeriodSec / slowdown) * (1.0 + glitchBoost * 0.22);
        spinGroup.rotation.y += rawDt * omega;
        primaryGroup.rotation.y = spinGroup.rotation.y;

        crustMat.uniforms.uTime.value = ambientTime;
        crustMat.uniforms.uGlitchBoost.value = glitchBoost;
        crustMat.uniforms.uGain.value = controls.starGain;

        beamMat.uniforms.uTime.value = ambientTime;
        beamMat.uniforms.uIntensity.value = (1.0 + glitchBoost * 0.75) * controls.flareBeamIntensity;
        jetMat.uniforms.uTime.value = ambientTime * 2.2;
        jetMat.uniforms.uIntensity.value = (0.72 + glitchBoost * 0.45) * controls.flareBeamIntensity;

        northJet.scale.setScalar(controls.starSize);
        southJet.scale.setScalar(controls.starSize);
        if (remnantGlb) {
          remnantGlb.scale.setScalar(2.4 * controls.starSize);
          remnantGlb.rotation.y += rawDt * 0.015;
        }

        glow.sprite.scale.setScalar(
          (wantTrue ? baseVisualRadius * 7.6 : dynR * (5.6 + glitchBoost * 1.6)) *
            farGlowBoost *
            controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          ((wantTrue ? 0.82 : 0.56) + glitchBoost * 0.32) * controls.starGain,
          0.18,
          0.96
        );

        pwnMat.opacity = THREE.MathUtils.clamp(
          (remnantGlb ? 0.28 : 0.48 + glitchBoost * 0.35) * controls.flareBeamIntensity,
          0.12,
          0.9
        );
        pwnPts.scale.setScalar(controls.starSize);
        if (camDist < 22) {
          const pwnStep = rawDt * (0.85 + glitchBoost * 1.2) * (0.4 + controls.timeScale * 0.6);
          for (let i = 0; i < pwnCount; i++) {
            pwnRadii[i] += pwnStep * 0.32;
            if (pwnRadii[i] > 1.2) {
              pwnRadii[i] = 0.22;
            }
            pwnAngles[i] += pwnStep / Math.pow(pwnRadii[i] * 1.5, 0.9);
            const a = pwnAngles[i];
            const r = pwnRadii[i];
            pwnPos[i * 3] = Math.cos(a) * r;
            pwnPos[i * 3 + 1] = pwnY[i] * (0.6 + r * 0.4);
            pwnPos[i * 3 + 2] = Math.sin(a) * r;
          }
          pwnPosAttr.needsUpdate = true;
        }

        primaryMesh.scale.setScalar(dynR);
        dipoleGroup.scale.setScalar(controls.starSize);

        // Fire audio tick ONLY when beam pole sweeps closest to observer sightline
        if (isSelected) {
          scratchDirToCam.subVectors(cameraPos, root.position).normalize();
          scratchBeamAxisWorld.set(0, 1, 0).applyQuaternion(dipoleGroup.getWorldQuaternion(scratchQuat)).normalize();
          const align = Math.abs(scratchBeamAxisWorld.dot(scratchDirToCam));
          if (align > 0.72 && prevBeamAlign <= 0.72) {
            callbacks.onPulsarSweep?.('vela', controls.flareBeamIntensity);
          }
          prevBeamAlign = align;
        } else {
          prevBeamAlign = 0;
        }
      };
    } else {
      // 13. Geminga (~0.5 MK, ~12 km, P = 237 ms):
      // Radio-quiet gamma-ray pulsar: gamma fan beams ONLY + 3 Chandra PWN tail billboards
      // (2 lateral tails + 1 axial tail)
      const crustMat = createNeutronThermalMaterial({
        teffK: phys?.teffK ?? 500_000,
        limbU: phys?.limbDarkeningU ?? 0.35,
        hdrIntensity: phys?.hdrIntensity ?? 3.15,
        tintHex: '#C084FC',
        hasPolarCaps: true,
      });
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, crustMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#E879F9', 0.62, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.8);
      primaryGroup.add(glow.sprite);

      const spinGroup = new THREE.Group();
      root.add(spinGroup);

      const dipoleGroup = new THREE.Group();
      dipoleGroup.rotation.z = THREE.MathUtils.degToRad(48);
      spinGroup.add(dipoleGroup);

      // Radio-quiet wide GeV gamma-ray slot-gap fan beams
      const fanGeo = new THREE.PlaneGeometry(2.2, 1.4, 1, 1);
      const fanMat = createPulsarBeamShader('#E879F9', true);
      const fanA = new THREE.Mesh(fanGeo, fanMat);
      const fanB = new THREE.Mesh(fanGeo, fanMat);
      fanB.rotation.y = Math.PI * 0.5;
      dipoleGroup.add(fanA, fanB);

      // Chandra X-ray Pulsar Wind Nebula tail billboards: 2 lateral tails + 1 central axial tail
      const pwnTailsGroup = new THREE.Group();
      root.add(pwnTailsGroup);
      const tailGeo = new THREE.PlaneGeometry(0.68, 2.25);
      tailGeo.translate(0, 1.125, 0); // anchor head at pulsar origin

      const latMatL = createPwnTailBillboardMaterial('#A855F7', 0.62);
      const latMatR = createPwnTailBillboardMaterial('#A855F7', 0.62);
      const axialMat = createPwnTailBillboardMaterial('#38BDF8', 0.55);

      const makeCrossedTail = (mat: THREE.ShaderMaterial, angleZ: number, lengthScale: number) => {
        const g = new THREE.Group();
        g.rotation.z = angleZ;
        const p1 = new THREE.Mesh(tailGeo, mat);
        const p2 = new THREE.Mesh(tailGeo, mat);
        p2.rotation.y = Math.PI * 0.5;
        g.add(p1, p2);
        g.scale.set(1, lengthScale, 1);
        return g;
      };

      const lateralTailL = makeCrossedTail(latMatL, THREE.MathUtils.degToRad(26), 1.05);
      const lateralTailR = makeCrossedTail(latMatR, THREE.MathUtils.degToRad(-26), 1.05);
      const axialTail = makeCrossedTail(axialMat, 0, 0.88);
      pwnTailsGroup.add(lateralTailL, lateralTailR, axialTail);
      pwnTailsGroup.rotation.set(0.32, 0.45, -0.55);

      // Lazy-load Chandra Geminga PWN image (/public/assets/textures/geminga_pwn.jpg)
      loadFirstAvailableTexture(
        ['/assets/textures/geminga_pwn.jpg', '/assets/textures/geminga_pwn.png'],
        { srgb: true, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping }
      ).then((tex) => {
        if (!tex) return;
        if (isDisposed) {
          tex.dispose();
          return;
        }
        for (const m of [latMatL, latMatR, axialMat]) {
          m.uniforms.uTex.value = tex;
          m.uniforms.uHasTex.value = 1.0;
        }
      });

      const gwnCount = 120;
      const gwnPos = new Float32Array(gwnCount * 3);
      const gwnAngles = new Float32Array(gwnCount);
      const gwnRadii = new Float32Array(gwnCount);
      const gwnY = new Float32Array(gwnCount);
      for (let i = 0; i < gwnCount; i++) {
        const frac = i / gwnCount;
        const r = 0.22 + frac * 0.90;
        const a = frac * Math.PI * 10;
        const y = ((i % 7) - 3) * 0.03;
        gwnRadii[i] = r;
        gwnAngles[i] = a;
        gwnY[i] = y;
        gwnPos[i * 3] = Math.cos(a) * r;
        gwnPos[i * 3 + 1] = y;
        gwnPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const gwnGeo = new THREE.BufferGeometry();
      const gwnPosAttr = new THREE.BufferAttribute(gwnPos, 3);
      gwnGeo.setAttribute('position', gwnPosAttr);
      const gwnMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#E879F9'),
        size: 0.072,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const gwnPts = new THREE.Points(gwnGeo, gwnMat);
      root.add(gwnPts);

      disposables.push(
        crustMat,
        fanGeo,
        fanMat,
        tailGeo,
        latMatL,
        latMatR,
        axialMat,
        gwnGeo,
        gwnMat
      );

      let prevAlign = 0;
      const gemingaPeriodSec = (phys?.spinPeriodMs ?? 237) / 1000; // 0.237 s

      updateBody = (_dtSim, rawDt, ambientTime, cameraPos, controls, isSelected) => {
        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const farGlowBoost = 1.0 + THREE.MathUtils.smoothstep(camDist, 12, 240) * 1.8;
        const dynR = getDynamicRadius(controls, isSelected, rawDt);
        const wantTrue =
          controls.scaleMode === 'true-ratio' ||
          (controls.scaleMode === 'auto' && isSelected);

        // Exact real spin period (237 ms) divided by user-selected slowdown factor
        const slowdown = Math.max(10, controls.pulsarSlowdown || 40);
        const omega = (Math.PI * 2) / gemingaPeriodSec / slowdown;
        spinGroup.rotation.y += rawDt * omega;
        primaryGroup.rotation.y = spinGroup.rotation.y;

        crustMat.uniforms.uTime.value = ambientTime;
        crustMat.uniforms.uGain.value = controls.starGain;
        fanMat.uniforms.uTime.value = ambientTime;
        fanMat.uniforms.uIntensity.value = controls.flareBeamIntensity;

        latMatL.uniforms.uTime.value = ambientTime;
        latMatR.uniforms.uTime.value = ambientTime;
        axialMat.uniforms.uTime.value = ambientTime * 1.3;
        const tailAlpha = THREE.MathUtils.clamp(0.56 * controls.flareBeamIntensity, 0.12, 0.88);
        latMatL.uniforms.uOpacity.value = tailAlpha;
        latMatR.uniforms.uOpacity.value = tailAlpha;
        axialMat.uniforms.uOpacity.value = tailAlpha * 0.9;
        pwnTailsGroup.scale.setScalar(controls.starSize);

        glow.sprite.scale.setScalar(
          (wantTrue ? baseVisualRadius * 7.2 : dynR * 5.6) * farGlowBoost * controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          (wantTrue ? 0.82 : 0.54) * controls.starGain,
          0.16,
          0.95
        );
        gwnMat.opacity = THREE.MathUtils.clamp(0.42 * controls.flareBeamIntensity, 0.12, 0.78);
        gwnPts.scale.setScalar(controls.starSize);
        if (camDist < 22) {
          const gwnStep = rawDt * 0.68 * (0.4 + controls.timeScale * 0.6);
          for (let i = 0; i < gwnCount; i++) {
            gwnRadii[i] += gwnStep * 0.28;
            if (gwnRadii[i] > 1.15) {
              gwnRadii[i] = 0.22;
            }
            gwnAngles[i] -= gwnStep / Math.pow(gwnRadii[i] * 1.5, 0.85);
            const a = gwnAngles[i];
            const r = gwnRadii[i];
            gwnPos[i * 3] = Math.cos(a) * r;
            gwnPos[i * 3 + 1] = gwnY[i] * (0.6 + r * 0.4);
            gwnPos[i * 3 + 2] = Math.sin(a) * r;
          }
          gwnPosAttr.needsUpdate = true;
        }

        primaryMesh.scale.setScalar(dynR);
        dipoleGroup.scale.setScalar(controls.starSize);

        if (isSelected) {
          scratchCamLocal.copy(cameraPos).sub(root.position).normalize();
          scratchBeamAxisWorld.set(1, 0, 0).applyQuaternion(dipoleGroup.getWorldQuaternion(scratchQuat)).normalize();
          const align = Math.abs(scratchBeamAxisWorld.dot(scratchCamLocal));
          if (align > 0.78 && prevAlign <= 0.78) {
            callbacks.onPulsarSweep?.('geminga', controls.flareBeamIntensity);
          }
          prevAlign = align;
        } else {
          prevAlign = 0;
        }
      };
    }

    const assembly: StellarBodyAssembly = {
      entry,
      root,
      primaryGroup,
      primaryMesh,
      hitProxy,
      selectionRing,
      baseVisualRadius,
      localMembers,
      localInteractables,
      update: (
        dtSim,
        rawDt,
        ambientTime,
        cameraPos,
        controls,
        isSelected,
        isHovered,
        selectedLocalBodyId = null,
        hoveredLocalBodyId = null,
        entryGain = 1.0
      ) => {
        if (entry.id !== 'sol') {
          if (entryGain <= 0.004) {
            root.visible = false;
            hitProxy.visible = false;
            return;
          }
          root.visible = true;
          hitProxy.visible = entryGain > 0.25;
          primaryGroup.scale.setScalar(entryGain);
        } else {
          root.visible = true;
          primaryGroup.scale.setScalar(1);
        }

        const effControls =
          entry.id !== 'sol' && entryGain < 0.999
            ? Object.assign(scratchControls, controls, {
                starGain: controls.starGain * entryGain,
                flareBeamIntensity: controls.flareBeamIntensity * entryGain,
              })
            : controls;

        const ringMat = selectionRing.material as THREE.LineBasicMaterial;
        ringMat.opacity = THREE.MathUtils.damp(
          ringMat.opacity,
          (isSelected && !selectedLocalBodyId ? 0.92 : isHovered ? 0.6 : 0) *
            (entry.id === 'sol' ? 1 : entryGain),
          10,
          rawDt
        );
        selectionRing.scale.setScalar(effControls.starSize);
        if (ringMat.opacity > 0.02) {
          selectionRing.rotation.y += rawDt * 0.6;
        }
        updateBody(dtSim, rawDt, ambientTime, cameraPos, effControls, isSelected, isHovered);

        const localActive = isSelected || isHovered;
        const nearCluster = scratchCamLocal.copy(cameraPos).sub(root.position).length() < 3.2;
        for (const key in localMembers) {
          const lm = localMembers[key];
          lm.hitProxy.visible = (localActive || nearCluster) && entryGain > 0.5;
          const mSel = selectedLocalBodyId === lm.id;
          const mHov = hoveredLocalBodyId === lm.id;
          const lMat = lm.selectionRing.material as THREE.LineBasicMaterial;
          lMat.opacity = THREE.MathUtils.damp(lMat.opacity, mSel ? 0.95 : mHov ? 0.65 : 0, 10, rawDt);
          if (lMat.opacity > 0.02) {
            lm.selectionRing.rotation.y += rawDt * 0.9;
          }
        }
      },
      dispose: () => {
        isDisposed = true;
        for (const obj of loadedExternalObjects) {
          disposeObject3DResources(obj);
          obj.parent?.remove(obj);
        }
        loadedExternalObjects.length = 0;
        for (const d of disposables) {
          d.dispose();
        }
      },
    };

    assemblies.push(assembly);
    byId[entry.id] = assembly;
  }

  return { sharedSphereGeometry, assemblies, byId };
}
