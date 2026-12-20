import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { loadIfFlagEnabled, resolveRenderingFlags } from './featureFlags';
import { VIZ_FILL_DISCLOSURE, VIZ_FILL_INTENSITY } from './pr45Runtime';
import {
  computeShadowMapSpec,
  computeTargetPixelRatio,
  detectIsMobileDevice,
  queryMaxWebglRenderDimension,
  readBrowserSystemSpecs,
  type ResolutionPreset,
  type ResolutionStatus,
} from './displayResolution';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import {
  classifyExoplanet,
  ExoplanetDerivedPhysics,
  ExoplanetRecord,
} from '../astronomy/exoplanets';
import {
  buildAnimatedLander,
  buildAuroraCurtains,
  buildAutonomousRover,
  buildBiomeAnimatedFx,
  buildDisplacedRockGeometry,
  buildSurfaceDetailTextures,
  fbm2,
  hash2,
  LanderRig,
  loadCompanionMoon,
  loadOrbitalRelaySpacecraft,
  ridged2,
  RoverRig,
  sampleTerrainHeight,
  upgradeRocksWithNasaGlb,
} from './exoplanetSurfaceModels';

export type SurfaceCameraMode = 'orbit' | 'rover' | 'walk';

export interface ExoplanetViewportProps {
  planet: ExoplanetRecord;
  mode: 'orbit' | 'surface';
  starElevationDeg: number;
  surfaceCameraMode?: SurfaceCameraMode;
  animationsPlaying?: boolean;
  remoteCameraPose?: {
    pos: [number, number, number];
    target: [number, number, number];
  } | null;
  followLeader?: boolean;
  onUserBreakFollow?: () => void;
  onCameraPose?: (pos: [number, number, number], target: [number, number, number]) => void;
  resolutionPreset?: ResolutionPreset;
  onResolutionStatus?: (status: ResolutionStatus) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildOrbitalPlanetTextures(phys: ExoplanetDerivedPhysics): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture | null;
  clouds: THREE.CanvasTexture | null;
} {
  const w = 512;
  const h = 256;
  const s = phys.seed & 0xffff;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(w, h);

  let emCanvas: HTMLCanvasElement | null = null;
  let emCtx: CanvasRenderingContext2D | null = null;
  let emImg: ImageData | null = null;
  if (phys.biome === 'lava-world') {
    emCanvas = document.createElement('canvas');
    emCanvas.width = w;
    emCanvas.height = h;
    emCtx = emCanvas.getContext('2d')!;
    emImg = emCtx.createImageData(w, h);
  }

  const c1 = new THREE.Color(phys.terrainPrimaryHex);
  const c2 = new THREE.Color(phys.terrainSecondaryHex);
  const c3 = new THREE.Color(phys.terrainAccentHex);
  const cLiq = phys.liquidHex ? new THREE.Color(phys.liquidHex) : null;
  const tmp = new THREE.Color();

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const u = px / w;
      const lon = u * Math.PI * 2;
      const sx = cosLat * Math.cos(lon);
      const sz = cosLat * Math.sin(lon);
      const idx = (py * w + px) * 4;

      if (phys.biome === 'gas-giant' || phys.biome === 'mini-neptune') {
        const turb = fbm2(sx * 3.1 + 10, sz * 3.1 + sinLat * 4.5, s, 4);
        const band = Math.sin((sinLat * 9.5 + turb * 2.4) * Math.PI * 0.5) * 0.5 + 0.5;
        const storm = ridged2(sx * 4.2 + turb, sz * 4.2 + sinLat * 2.2, s + 44, 3);
        tmp.copy(c1).lerp(c2, band).lerp(c3, Math.pow(storm, 2.2) * 0.55);
        const bv = Math.round(band * 180 + storm * 75);
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
        bImg.data[idx + 3] = 255;
      } else {
        const n = fbm2(sx * 2.4 + 4, sz * 2.4 + sinLat * 2.4, s, 5);
        const r = ridged2(sx * 4.0 - 3, sz * 4.0 + sinLat * 3.2, s + 19, 3);
        const elev = n * 0.72 + r * 0.28;
        const polar = Math.abs(sinLat);

        if (phys.biome === 'lava-world') {
          const crack = 1 - Math.abs(fbm2(sx * 6.5, sz * 6.5 + sinLat * 6.5, s + 7, 4) * 2 - 1);
          const hot = crack > 0.84 || elev < 0.34;
          tmp.copy(c1).lerp(c2, elev);
          if (hot) {
            const glow = Math.min(1, Math.max(0, (crack - 0.82) * 5.2 + (elev < 0.34 ? 0.65 : 0)));
            tmp.lerp(c3, glow);
            if (emImg) {
              emImg.data[idx] = Math.round(255 * glow);
              emImg.data[idx + 1] = Math.round(112 * glow * glow);
              emImg.data[idx + 2] = Math.round(22 * glow * glow);
              emImg.data[idx + 3] = 255;
            }
          } else if (emImg) {
            emImg.data[idx] = emImg.data[idx + 1] = emImg.data[idx + 2] = 0;
            emImg.data[idx + 3] = 255;
          }
        } else if (
          cLiq &&
          ((phys.biome === 'ocean-hycean' && elev < 0.64) ||
            (phys.biome === 'temperate-rocky' && elev < 0.48))
        ) {
          const depth = elev / (phys.biome === 'ocean-hycean' ? 0.64 : 0.48);
          tmp.copy(cLiq).multiplyScalar(0.55 + depth * 0.65);
          if (polar > 0.82) tmp.lerp(c3, (polar - 0.82) * 5.2);
        } else {
          tmp.copy(c1).lerp(c2, Math.min(1, elev * 1.15));
          if (elev > 0.72 || polar > 0.78) {
            tmp.lerp(c3, Math.max((elev - 0.72) * 3.1, (polar - 0.78) * 4.0));
          }
        }
        const bv = Math.max(0, Math.min(255, Math.round(elev * 255)));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
        bImg.data[idx + 3] = 255;
      }

      aImg.data[idx] = Math.round(tmp.r * 255);
      aImg.data[idx + 1] = Math.round(tmp.g * 255);
      aImg.data[idx + 2] = Math.round(tmp.b * 255);
      aImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;

  let emissive: THREE.CanvasTexture | null = null;
  if (emCanvas && emCtx && emImg) {
    emCtx.putImageData(emImg, 0, 0);
    emissive = new THREE.CanvasTexture(emCanvas);
    emissive.colorSpace = THREE.SRGBColorSpace;
    emissive.wrapS = THREE.RepeatWrapping;
  }

  let clouds: THREE.CanvasTexture | null = null;
  if (phys.hasClouds && phys.biome !== 'gas-giant' && phys.biome !== 'mini-neptune') {
    const cCanvas = document.createElement('canvas');
    cCanvas.width = w;
    cCanvas.height = h;
    const cCtx = cCanvas.getContext('2d')!;
    const cImg = cCtx.createImageData(w, h);
    const tint = new THREE.Color(phys.cloudTintHex);
    for (let py = 0; py < h; py++) {
      const lat = (py / (h - 1) - 0.5) * Math.PI;
      const cosLat = Math.cos(lat);
      const sinLat = Math.sin(lat);
      for (let px = 0; px < w; px++) {
        const lon = (px / w) * Math.PI * 2;
        const n = fbm2(
          cosLat * Math.cos(lon) * 3.8 + 20,
          cosLat * Math.sin(lon) * 3.8 + sinLat * 4.5,
          s + 313,
          4
        );
        const alpha = THREE.MathUtils.smoothstep(n, 0.51, 0.78);
        const idx = (py * w + px) * 4;
        cImg.data[idx] = Math.round(tint.r * 255);
        cImg.data[idx + 1] = Math.round(tint.g * 255);
        cImg.data[idx + 2] = Math.round(tint.b * 255);
        cImg.data[idx + 3] = Math.round(alpha * 215);
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    clouds = new THREE.CanvasTexture(cCanvas);
    clouds.colorSpace = THREE.SRGBColorSpace;
    clouds.wrapS = THREE.RepeatWrapping;
  }

  return { albedo, bump, emissive, clouds };
}

interface ExoAtmoOptics {
  rayleigh: THREE.Vector3; // Scaled scattering coeffs (x1e5)
  mie: number; // Scaled aerosol scatter coeff (x1e5)
  ozone: THREE.Vector3; // Scaled Chappuis absorption (x1e5)
  hR: number; // Normalized Rayleigh scale height
  hM: number; // Normalized Mie scale height
  mieG: number; // Henyey-Greenstein anisotropy g
  intensity: number; // Orbital shell intensity
  sunsetTint: THREE.Color; // Peak low-elevation sunset/sunrise hue
  beltOfVenus: THREE.Color; // Anti-solar twilight opposition tint
  opticalDepthScale: number; // Surface airmass density multiplier
}

function getExoAtmoOptics(phys: ExoplanetDerivedPhysics): ExoAtmoOptics {
  switch (phys.biome) {
    case 'desert-rocky':
      // Thin CO2 + suspended iron-oxide dust: warm butterscotch day, dusty blue-amber Mie sunset
      return {
        rayleigh: new THREE.Vector3(1.99, 1.35, 0.57),
        mie: 4.4,
        ozone: new THREE.Vector3(0.0, 0.0, 0.0),
        hR: 0.28,
        hM: 0.16,
        mieG: 0.68,
        intensity: 1.05,
        sunsetTint: new THREE.Color('#d97736'),
        beltOfVenus: new THREE.Color('#647fa3'),
        opticalDepthScale: 0.85,
      };
    case 'lava-world':
      // Volcanic SO2 / silicate haze: incandescent amber-crimson horizon scattering
      return {
        rayleigh: new THREE.Vector3(2.2, 0.92, 0.42),
        mie: 5.2,
        ozone: new THREE.Vector3(0.15, 0.05, 0.0),
        hR: 0.24,
        hM: 0.19,
        mieG: 0.72,
        intensity: 1.25,
        sunsetTint: new THREE.Color('#ff5a1f'),
        beltOfVenus: new THREE.Color('#4d2336'),
        opticalDepthScale: 1.15,
      };
    case 'ice-world':
      // Cold crisp nitrogen/methane haze: pale cyan-white day, rose-amber low sunset
      return {
        rayleigh: new THREE.Vector3(0.45, 1.28, 2.35),
        mie: 1.6,
        ozone: new THREE.Vector3(0.14, 0.36, 0.02),
        hR: 0.2,
        hM: 0.075,
        mieG: 0.74,
        intensity: 1.12,
        sunsetTint: new THREE.Color('#f4a282'),
        beltOfVenus: new THREE.Color('#7aa3d9'),
        opticalDepthScale: 0.92,
      };
    case 'ocean-hycean':
      // Thick H2O/N2/H2 maritime atmosphere: vivid cerulean sky, rich scarlet-gold sunset
      return {
        rayleigh: new THREE.Vector3(0.52, 1.38, 2.48),
        mie: 2.35,
        ozone: new THREE.Vector3(0.24, 0.54, 0.03),
        hR: 0.24,
        hM: 0.1,
        mieG: 0.77,
        intensity: 1.4,
        sunsetTint: new THREE.Color('#ff7b3b'),
        beltOfVenus: new THREE.Color('#b0729e'),
        opticalDepthScale: 1.2,
      };
    case 'mini-neptune':
    case 'gas-giant':
      // Deep H2/He + ammonia/methane haze decks: heavy Mie forward scattering & golden rims
      return {
        rayleigh: new THREE.Vector3(0.38, 1.08, 2.1),
        mie: 3.1,
        ozone: new THREE.Vector3(0.12, 0.18, 0.0),
        hR: 0.3,
        hM: 0.18,
        mieG: 0.73,
        intensity: 1.22,
        sunsetTint: new THREE.Color('#f59e56'),
        beltOfVenus: new THREE.Color('#5a6fa8'),
        opticalDepthScale: 1.35,
      };
    case 'temperate-rocky':
    default:
      // Earth-like N2/O2 + trace ozone: azure Rayleigh zenith, golden-crimson sunset & rose Belt of Venus
      return {
        rayleigh: new THREE.Vector3(0.55, 1.3, 2.24),
        mie: 2.1,
        ozone: new THREE.Vector3(0.204, 0.497, 0.0214),
        hR: 0.22,
        hM: 0.085,
        mieG: 0.758,
        intensity: 1.42,
        sunsetTint: new THREE.Color('#ff7e3a'),
        beltOfVenus: new THREE.Color('#c47c9b'),
        opticalDepthScale: 1.05,
      };
  }
}

const _tmpVec = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _chaseDesired = new THREE.Vector3();
const _dynSunColor = new THREE.Color();
const _dynFogColor = new THREE.Color();
const _dynHorizonDay = new THREE.Color();
const _dynNightColor = new THREE.Color();
const _dynRimColor = new THREE.Color();

const ExoplanetViewport: React.FC<ExoplanetViewportProps> = ({
  planet,
  mode,
  starElevationDeg,
  surfaceCameraMode = 'orbit',
  animationsPlaying = true,
  remoteCameraPose,
  followLeader,
  onUserBreakFollow,
  onCameraPose,
  resolutionPreset = 'auto',
  onResolutionStatus,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const starElevRef = useRef<number>(starElevationDeg);
  const camModeRef = useRef<SurfaceCameraMode>(surfaceCameraMode);
  const animPlayingRef = useRef<boolean>(animationsPlaying);
  const remotePoseRef = useRef(remoteCameraPose);
  const followRef = useRef(Boolean(followLeader));
  const onBreakFollowRef = useRef(onUserBreakFollow);
  const onPoseRef = useRef(onCameraPose);
  const resPresetRef = useRef<ResolutionPreset>(resolutionPreset);
  const onResStatusRef = useRef(onResolutionStatus);
  const [entryFlash, setEntryFlash] = useState(false);

  starElevRef.current = starElevationDeg;
  camModeRef.current = surfaceCameraMode;
  animPlayingRef.current = animationsPlaying;
  remotePoseRef.current = remoteCameraPose;
  followRef.current = Boolean(followLeader);
  onBreakFollowRef.current = onUserBreakFollow;
  onPoseRef.current = onCameraPose;
  resPresetRef.current = resolutionPreset;
  onResStatusRef.current = onResolutionStatus;

  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      setEntryFlash(true);
      const t = window.setTimeout(() => setEntryFlash(false), 520);
      return () => window.clearTimeout(t);
    }
  }, [mode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const phys = classifyExoplanet(planet);
    const isSoftwareGl = detectSoftwareGl();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isMobileDevice = detectIsMobileDevice();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = mode === 'surface' ? 1.1 : 1.15;
    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    const maxRenderDim = queryMaxWebglRenderDimension(renderer.getContext());
    const initialTier = isSoftwareGl ? 'fallback' : 'high';
    const systemSpecs = readBrowserSystemSpecs(
      false,
      isSoftwareGl,
      initialTier,
      maxRenderDim
    );
    renderer.setPixelRatio(
      computeTargetPixelRatio({
        cssWidth: initW,
        cssHeight: initH,
        devicePixelRatio: window.devicePixelRatio || 1,
        isSoftwareGl,
        gpuTier: isSoftwareGl ? 'minimal' : 'high',
        maxRenderDim,
        resolutionPreset: resPresetRef.current,
        systemSpecs,
      })
    );
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    if (onResStatusRef.current) {
      const initBuf = new THREE.Vector2();
      renderer.getDrawingBufferSize(initBuf);
      onResStatusRef.current({
        width: initBuf.x,
        height: initBuf.y,
        pixelRatio: renderer.getPixelRatio(),
        preset: resPresetRef.current,
      });
    }
    renderer.shadowMap.enabled = !isSoftwareGl && mode === 'surface';
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.environment = null;
    const vizFill = new THREE.HemisphereLight(0x8aa4d6, 0x161922, VIZ_FILL_INTENSITY);
    vizFill.name = 'visualization-fill-light';
    vizFill.userData.disclosure = VIZ_FILL_DISCLOSURE;
    scene.add(vizFill);

    const flags = resolveRenderingFlags();
    const disposables: Array<{ dispose: () => void }> = [];
    let disposed = false;
    loadIfFlagEnabled(flags.enableSvsSpaceIbl, async () => {
      const loader = new EXRLoader();
      const raw = await loader.loadAsync('/textures/svs_milkyway_1k.exr');
      if (disposed) { raw.dispose(); return null; }
      raw.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromEquirectangular(raw);
      raw.dispose();
      pmrem.dispose();
      if (disposed) { envRT.dispose(); return null; }
      scene.environment = envRT.texture;
      disposables.push(envRT);
      return envRT;
    }).catch(() => {});

    const camera = new THREE.PerspectiveCamera(
      mode === 'surface' ? 58 : 42,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      1500
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;

    const onControlStart = () => {
      if (followRef.current) {
        onBreakFollowRef.current?.();
      }
    };
    controls.addEventListener('start', onControlStart);

    const starColor = new THREE.Color(phys.starColorHex);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const isDisposed = () => disposed;

    // Animated node handles
    let globeMesh: THREE.Mesh | null = null;
    let cloudMesh: THREE.Mesh | null = null;
    let skyMat: THREE.ShaderMaterial | null = null;
    let liquidMat: THREE.ShaderMaterial | null = null;
    let cloudSeaMat: THREE.ShaderMaterial | null = null;
    let keyLight: THREE.DirectionalLight | null = null;
    let rimLight: THREE.DirectionalLight | null = null;
    let hemiLight: THREE.HemisphereLight | null = null;
    let atmoOptics: ExoAtmoOptics | null = null;
    let dustPoints: THREE.Points | null = null;
    let dustBaseY: Float32Array | null = null;
    let landerRig: LanderRig | null = null;
    let roverRig: RoverRig | null = null;
    let auroraRig: { group: THREE.Group; update: (elapsed: number, elev: number) => void } | null = null;
    let biomeFxRig: { group: THREE.Group; update: (elapsed: number, dt: number) => void } | null = null;
    let relayOrbiter: THREE.Group | null = null;
    let companionMoon: THREE.Group | null = null;
    let terrainTimeUniform: { value: number } | null = null;
    let upperCloudPuffs: THREE.InstancedMesh | null = null;
    let stormFlashLight: THREE.PointLight | null = null;

    if (mode === 'orbit') {
      scene.background = new THREE.Color('#04060c');
      camera.position.set(18, 9.5, 31);
      controls.target.set(0, 0, 0);
      controls.minDistance = 15.5;
      controls.maxDistance = 95;

      // Crisp background starfield
      const starCount = 3200;
      const starPos = new Float32Array(starCount * 3);
      const starCol = new Float32Array(starCount * 3);
      const cTmp = new THREE.Color();
      for (let i = 0; i < starCount; i++) {
        const u = hash2(i, 1, phys.seed);
        const v = hash2(i, 2, phys.seed);
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const rad = 380 + hash2(i, 3, phys.seed) * 180;
        starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
        starPos[i * 3 + 1] = rad * Math.cos(phi);
        starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
        const tint = hash2(i, 4, phys.seed);
        cTmp.setHSL(
          tint < 0.3 ? 0.6 : tint > 0.7 ? 0.09 : 0.56,
          0.26,
          0.66 + hash2(i, 5, phys.seed) * 0.32
        );
        starCol[i * 3] = cTmp.r;
        starCol[i * 3 + 1] = cTmp.g;
        starCol[i * 3 + 2] = cTmp.b;
      }
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      sGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
      const starSpriteTex = createSoftGlowSpriteTexture(32, 2.2);
      disposables.push(starSpriteTex);
      const sMat = new THREE.PointsMaterial({
        size: 1.85,
        map: starSpriteTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        alphaTest: 0.01,
        depthWrite: false,
      });
      scene.add(new THREE.Points(sGeo, sMat));
      disposables.push(sGeo, sMat);

      keyLight = new THREE.DirectionalLight(starColor, 3.2);
      keyLight.position.set(110, 26, 65);
      scene.add(keyLight);
      scene.add(new THREE.HemisphereLight('#6082a8', '#0a0f1c', 0.25));

      const starVisualR = THREE.MathUtils.clamp(5.5 + phys.apparentStarDeg * 0.55, 5.5, 19);
      const starGeo = new THREE.SphereGeometry(starVisualR, 32, 24);
      const starMat = new THREE.MeshBasicMaterial({ color: starColor });
      const starMesh = new THREE.Mesh(starGeo, starMat);
      starMesh.position.set(175, 42, -135);
      scene.add(starMesh);
      disposables.push(starGeo, starMat);

      const coronaGeo = new THREE.SphereGeometry(starVisualR * 2.2, 24, 18);
      const coronaMat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: starColor } },
        vertexShader: `
          varying vec3 vNorm;
          varying vec3 vView;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNorm = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec3 vNorm;
          varying vec3 vView;
          void main() {
            float d = max(0.0, dot(vNorm, vView));
            float a = pow(d, 3.3) * 0.68;
            gl_FragColor = vec4(uColor * 1.25, a);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const corona = new THREE.Mesh(coronaGeo, coronaMat);
      corona.position.copy(starMesh.position);
      scene.add(corona);
      disposables.push(coronaGeo, coronaMat);

      const textures = buildOrbitalPlanetTextures(phys);
      textures.albedo.anisotropy = maxAniso;
      textures.bump.anisotropy = maxAniso;
      disposables.push(textures.albedo, textures.bump);
      if (textures.emissive) disposables.push(textures.emissive);
      if (textures.clouds) disposables.push(textures.clouds);

      const orbitOptics = getExoAtmoOptics(phys);
      const orbitSunDir = new THREE.Vector3(110, 26, 65).normalize();

      const gGeo = new THREE.SphereGeometry(11.5, 72, 48);
      const gMat = new THREE.MeshStandardMaterial({
        map: textures.albedo,
        bumpMap: textures.bump,
        bumpScale: phys.biome === 'gas-giant' ? 0.08 : 0.38,
        roughness: phys.biome === 'ocean-hycean' ? 0.38 : phys.biome === 'ice-world' ? 0.44 : 0.82,
        metalness: phys.biome === 'ocean-hycean' ? 0.16 : 0.04,
        emissive: textures.emissive ? new THREE.Color('#ff5a14') : new THREE.Color('#000000'),
        emissiveMap: textures.emissive ?? undefined,
        emissiveIntensity: textures.emissive ? 1.65 : 0,
      });

      // Physical Rayleigh/Mie terminator sunrise/sunset glow & aerial limb haze on planet surface
      gMat.onBeforeCompile = (shader) => {
        shader.uniforms.uSurfSunDir = { value: orbitSunDir };
        shader.uniforms.uSunsetTint = { value: orbitOptics.sunsetTint };
        shader.uniforms.uAtmoZenith = { value: new THREE.Color(phys.skyZenithHex) };
        shader.uniforms.uAtmoOpacity = { value: phys.atmosphereOpacity };
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vOrbitWorldPos;
             varying vec3 vOrbitWorldNorm;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vec4 owp = modelMatrix * vec4(transformed, 1.0);
             vOrbitWorldPos = owp.xyz;
             vOrbitWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform vec3 uSurfSunDir;
             uniform vec3 uSunsetTint;
             uniform vec3 uAtmoZenith;
             uniform float uAtmoOpacity;
             varying vec3 vOrbitWorldPos;
             varying vec3 vOrbitWorldNorm;`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             vec3 oN = normalize(vOrbitWorldNorm);
             vec3 oV = normalize(cameraPosition - vOrbitWorldPos);
             float oNdotL = dot(oN, normalize(uSurfSunDir));
             float oRim = pow(1.0 - max(0.0, dot(oN, oV)), 2.8);
             float termBand = exp(-pow((oNdotL + 0.04) * 5.2, 2.0));
             float dayMask = smoothstep(-0.22, 0.55, oNdotL);
             // Warm Rayleigh-depleted sunrise/sunset fringe hugging the terminator
             totalEmissiveRadiance += uSunsetTint * termBand * (0.14 + 0.36 * oRim) * uAtmoOpacity;
             // Subtle blue Rayleigh aerial perspective wash along the sunlit planetary limb
             totalEmissiveRadiance += uAtmoZenith * oRim * dayMask * 0.28 * uAtmoOpacity;`
          );
      };

      globeMesh = new THREE.Mesh(gGeo, gMat);
      scene.add(globeMesh);
      disposables.push(gGeo, gMat);

      if (textures.clouds) {
        const cGeo = new THREE.SphereGeometry(11.76, 64, 40);
        const cMat = new THREE.MeshStandardMaterial({
          map: textures.clouds,
          transparent: true,
          opacity: 0.74,
          depthWrite: false,
          roughness: 0.92,
        });
        cloudMesh = new THREE.Mesh(cGeo, cMat);
        scene.add(cloudMesh);
        disposables.push(cGeo, cMat);
      }

      // Single-scattering ray-marched Rayleigh + Henyey-Greenstein Mie + Ozone atmosphere shell
      const atmoOuterR = 12.68;
      const atmoGeo = new THREE.SphereGeometry(atmoOuterR, 64, 42);
      const atmoSteps = isSoftwareGl ? 10 : 16;
      const atmoLightSteps = isSoftwareGl ? 4 : 6;
      const atmoMat = new THREE.ShaderMaterial({
        uniforms: {
          uSunDir: { value: orbitSunDir },
          uStarColor: { value: starColor },
          uPlanetRadius: { value: 11.48 },
          uAtmosRadius: { value: atmoOuterR },
          uRayleigh: { value: orbitOptics.rayleigh },
          uMie: { value: orbitOptics.mie },
          uOzone: { value: orbitOptics.ozone },
          uHR: { value: orbitOptics.hR },
          uHM: { value: orbitOptics.hM },
          uG: { value: orbitOptics.mieG },
          uIntensity: { value: orbitOptics.intensity * Math.max(0.45, phys.atmosphereOpacity) },
          uPrimarySteps: { value: atmoSteps },
          uSecondarySteps: { value: atmoLightSteps },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          // Derived from Dimev/atmosphere-shader (MIT) & wwwtyro/glsl-atmosphere (Unlicense)
          uniform vec3 uSunDir;
          uniform vec3 uStarColor;
          uniform float uPlanetRadius;
          uniform float uAtmosRadius;
          uniform vec3 uRayleigh;
          uniform float uMie;
          uniform vec3 uOzone;
          uniform float uHR;
          uniform float uHM;
          uniform float uG;
          uniform float uIntensity;
          uniform int uPrimarySteps;
          uniform int uSecondarySteps;
          varying vec3 vWorldPos;

          const float PI = 3.14159265359;

          vec2 raySphere(vec3 ro, vec3 rd, float r) {
            float b = dot(ro, rd);
            float c = dot(ro, ro) - r * r;
            float d = b * b - c;
            if (d < 0.0) return vec2(1e5, -1e5);
            float s = sqrt(d);
            return vec2(-b - s, -b + s);
          }

          void main() {
            vec3 ro = cameraPosition;
            vec3 rd = normalize(vWorldPos - cameraPosition);
            vec3 sunDir = normalize(uSunDir);

            vec2 atmoHit = raySphere(ro, rd, uAtmosRadius);
            if (atmoHit.x > atmoHit.y || atmoHit.y < 0.0) discard;
            float tStart = max(atmoHit.x, 0.0);
            float tEnd = atmoHit.y;

            vec2 planetHit = raySphere(ro, rd, uPlanetRadius * 0.996);
            if (planetHit.x > 0.0 && planetHit.x < tEnd) {
              tEnd = planetHit.x;
            }

            float thickness = max(0.001, uAtmosRadius - uPlanetRadius);
            float stepLen = (tEnd - tStart) / float(max(uPrimarySteps, 2));
            float mu = dot(rd, sunDir);
            float g2 = uG * uG;
            float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
            float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) /
                           max(0.001, (2.0 + g2) * pow(max(0.0001, 1.0 + g2 - 2.0 * uG * mu), 1.5));

            vec3 totalR = vec3(0.0);
            vec3 totalM = vec3(0.0);
            float odR = 0.0;
            float odM = 0.0;

            for (int i = 0; i < 16; i++) {
              if (i >= uPrimarySteps) break;
              float t = tStart + (float(i) + 0.5) * stepLen;
              vec3 p = ro + rd * t;
              float hNorm = clamp((length(p) - uPlanetRadius) / thickness, 0.0, 1.0);
              float dR = exp(-hNorm / max(0.02, uHR)) * (stepLen / thickness);
              float dM = exp(-hNorm / max(0.02, uHM)) * (stepLen / thickness);
              odR += dR;
              odM += dM;

              vec2 sunHit = raySphere(p, sunDir, uAtmosRadius);
              float jLen = max(0.0, sunHit.y) / float(max(uSecondarySteps, 1));
              float lOdR = 0.0;
              float lOdM = 0.0;
              for (int j = 0; j < 6; j++) {
                if (j >= uSecondarySteps) break;
                vec3 lp = p + sunDir * (float(j) + 0.5) * jLen;
                float lh = clamp((length(lp) - uPlanetRadius) / thickness, 0.0, 1.0);
                lOdR += exp(-lh / max(0.02, uHR)) * (jLen / thickness);
                lOdM += exp(-lh / max(0.02, uHM)) * (jLen / thickness);
              }

              vec3 tau = uRayleigh * (odR + lOdR) + vec3(uMie * 1.1) * (odM + lOdM) + uOzone * (odR + lOdR);
              vec3 atten = exp(-clamp(tau, 0.0, 18.0));
              totalR += dR * atten;
              totalM += dM * atten;
            }

            vec3 scatterCol = uIntensity * uStarColor * (totalR * uRayleigh * phaseR + totalM * uMie * phaseM);
            float alpha = clamp(length(scatterCol) * 1.35, 0.0, 0.96);
            gl_FragColor = vec4(scatterCol, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(atmoGeo, atmoMat));
      disposables.push(atmoGeo, atmoMat);

      const ringGeo = new THREE.RingGeometry(16.2, 16.28, 96);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(ringGeo, ringMat));
      disposables.push(ringGeo, ringMat);

      // Load real free NASA spacecraft GLB orbiting the exoplanet
      void loadOrbitalRelaySpacecraft(phys.seed, isDisposed).then((craft) => {
        if (!craft || isDisposed()) return;
        craft.scale.setScalar(1.35);
        relayOrbiter = craft;
        scene.add(craft);
      });

      // Load real free NASA companion moon GLB
      void loadCompanionMoon(phys.seed, isDisposed).then((moon) => {
        if (!moon || isDisposed()) return;
        moon.scale.setScalar(1.4);
        companionMoon = moon;
        scene.add(moon);
      });
    } else {
      // ── UPGRADED SURFACE LANDING / UPPER CLOUD DECK MODE ───────────────────
      const horizonCol = new THREE.Color(phys.skyHorizonHex);
      const zenithCol = new THREE.Color(phys.skyZenithHex);
      scene.background = horizonCol.clone();
      scene.fog = new THREE.FogExp2(horizonCol.getHex(), phys.canLandSolid ? 0.0076 : 0.0062);

      camera.position.set(-9.5, phys.canLandSolid ? 4.8 : 19, 14.5);
      controls.target.set(3.2, phys.canLandSolid ? 2.2 : 10, -10);
      controls.minDistance = 3.5;
      controls.maxDistance = phys.canLandSolid ? 58 : 90;
      controls.maxPolarAngle = phys.canLandSolid ? Math.PI * 0.49 : Math.PI * 0.56;

      // Physically inspired optical-depth Rayleigh + Henyey-Greenstein Mie + Ozone sky dome
      // with authentic golden/crimson sunset/sunrise glow, Belt of Venus twilight opposition,
      // sunlit drifting cirrus clouds, and twinkling twilight/night zenith stars.
      atmoOptics = getExoAtmoOptics(phys);
      const skyGeo = new THREE.SphereGeometry(540, 56, 36);
      const apparentRad = THREE.MathUtils.clamp(
        ((phys.apparentStarDeg * Math.PI) / 180) * 0.65,
        0.015,
        0.22
      );
      skyMat = new THREE.ShaderMaterial({
        uniforms: {
          uZenith: { value: zenithCol },
          uHorizon: { value: horizonCol },
          uStarColor: { value: starColor },
          uSunsetTint: { value: atmoOptics.sunsetTint.clone() },
          uBeltOfVenus: { value: atmoOptics.beltOfVenus.clone() },
          uRayleigh: { value: atmoOptics.rayleigh.clone() },
          uMie: { value: atmoOptics.mie },
          uOzone: { value: atmoOptics.ozone.clone() },
          uMieG: { value: atmoOptics.mieG },
          uOpticalScale: { value: atmoOptics.opticalDepthScale },
          uCloudTint: { value: new THREE.Color(phys.cloudTintHex) },
          uHasClouds: { value: phys.hasClouds ? 1.0 : 0.25 },
          uSunDir: { value: new THREE.Vector3(0.4, 0.35, -0.84).normalize() },
          uStarAngularRad: { value: apparentRad },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uStarColor;
          uniform vec3 uSunsetTint;
          uniform vec3 uBeltOfVenus;
          uniform vec3 uRayleigh;
          uniform float uMie;
          uniform vec3 uOzone;
          uniform float uMieG;
          uniform float uOpticalScale;
          uniform vec3 uCloudTint;
          uniform float uHasClouds;
          uniform vec3 uSunDir;
          uniform float uStarAngularRad;
          uniform float uTime;
          varying vec3 vDir;

          const float PI = 3.14159265359;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          float fbmCloud(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = p * 2.08 + vec2(1.7, -1.2);
              a *= 0.5;
            }
            return v;
          }

          float hash31(vec3 p) {
            p = fract(p * 0.1031);
            p += dot(p, p.yzx + 33.33);
            return fract((p.x + p.y) * p.z);
          }

          // Kasten-Young style relative optical airmass approximation
          float airmass(float cosZenith) {
            float cz = max(0.02, cosZenith);
            return min(18.0, 1.0 / (cz + 0.15 * pow(max(0.0, cz * 90.0 + 3.885), -1.253)));
          }

          void main() {
            vec3 d = normalize(vDir);
            vec3 sunN = normalize(uSunDir);
            float h = clamp(d.y, 0.0, 1.0);
            float sunElev = sunN.y;
            float cosAng = dot(d, sunN);
            float ang = acos(clamp(cosAng, -1.0, 1.0));

            float dayFactor = smoothstep(-0.14, 0.32, sunElev);
            // Golden-hour / twilight peak centered around star elevation -4° to +16°
            float sunsetFactor = exp(-pow((sunElev - 0.045) * 5.6, 2.0));
            float civilTwilight = smoothstep(-0.24, 0.06, sunElev) * (1.0 - smoothstep(0.08, 0.34, sunElev));

            // Optical-depth Rayleigh transmittance along solar path & view ray
            float sunAir = airmass(max(0.02, sunElev + 0.08)) * uOpticalScale * 0.18;
            float viewAir = airmass(max(0.02, h + 0.06)) * uOpticalScale * 0.16;
            vec3 betaExt = uRayleigh + vec3(uMie * 0.18) + uOzone * 0.65;
            vec3 sunTransmit = exp(-betaExt * sunAir * 0.85);
            vec3 viewTransmit = exp(-betaExt * viewAir * 0.42);

            // Rayleigh & Henyey-Greenstein Mie phase functions
            float g = clamp(uMieG, 0.1, 0.92);
            float g2 = g * g;
            float phaseR = 3.0 / (16.0 * PI) * (1.0 + cosAng * cosAng);
            float phaseM = (1.0 / (4.0 * PI)) * (1.0 - g2) /
                           max(0.004, pow(max(0.001, 1.0 + g2 - 2.0 * g * cosAng), 1.5));

            // Base Rayleigh sky gradient blended between night, twilight indigo, and biome day
            vec3 nightZenith = uZenith * 0.08;
            vec3 nightHorizon = uHorizon * 0.10;
            vec3 twilightZenith = mix(nightZenith, vec3(0.06, 0.11, 0.28), 0.72);
            vec3 baseZenith = mix(nightZenith, uZenith, dayFactor);
            baseZenith = mix(baseZenith, twilightZenith, civilTwilight * 0.58);
            vec3 baseHorizon = mix(nightHorizon, uHorizon, dayFactor);

            vec3 sky = mix(baseHorizon, baseZenith, pow(h, 0.48));

            // Physical Rayleigh wavelength scattering contribution modulated by solar transmittance
            float rHeightMask = exp(-h * 2.2) * 0.72 + 0.28;
            sky += (uRayleigh * 0.24) * phaseR * sunTransmit * uStarColor * rHeightMask * (0.25 + 0.75 * dayFactor);

            // Horizon sunset / sunrise incandescent band (strongest near solar azimuth, wrapping full horizon)
            float horizonBand = exp(-h * 6.4);
            float sunAzGlow = pow(max(0.0, cosAng * 0.5 + 0.5), 2.4);
            vec3 sunsetGrad = mix(uSunsetTint, uStarColor * sunTransmit * 1.45, 0.35 + 0.35 * pow(max(0.0, cosAng), 3.0));
            sky += sunsetGrad * horizonBand * (0.22 + 1.05 * sunAzGlow) * sunsetFactor * (0.55 + 0.45 * uOpticalScale);

            // Anti-solar "Belt of Venus" rose/violet twilight arch opposite the setting/rising star
            float antiSolar = pow(max(0.0, -cosAng), 2.2);
            float venusArch = exp(-pow((h - 0.12) * 7.8, 2.0));
            sky += uBeltOfVenus * antiSolar * venusArch * civilTwilight * 0.58;

            // Deep Earth-shadow twilight darkening hugging the very low anti-solar horizon
            float earthShadow = antiSolar * exp(-h * 14.0) * civilTwilight;
            sky *= (1.0 - earthShadow * 0.48);

            // Mie forward-scattering solar aureole & low-elevation forward haze glow
            float mieGlow = phaseM * (0.045 + 0.16 * uMie * 0.22) * (0.4 + 0.6 * viewTransmit.r);
            float aureole = exp(-ang * 4.2) * 0.42 + exp(-ang * 15.0) * 0.68;
            vec3 mieColor = mix(uStarColor * sunTransmit, uSunsetTint * 1.25, sunsetFactor * 0.55);
            sky += mieColor * (mieGlow + aureole * 0.82) * smoothstep(-0.18, 0.06, d.y + 0.12) * smoothstep(-0.22, 0.08, sunElev);

            // Limb-darkened & atmospherically reddened host star disc
            float disc = 1.0 - smoothstep(uStarAngularRad * 0.82, uStarAngularRad * 1.06, ang);
            float limb = clamp(1.0 - (ang / max(0.001, uStarAngularRad)), 0.0, 1.0);
            vec3 discCol = mix(uStarColor, uStarColor * sunTransmit * 1.35 + uSunsetTint * 0.35, sunsetFactor * 0.72);
            sky = mix(sky, discCol * (1.35 + 0.95 * pow(limb, 0.42)), disc * smoothstep(-0.04, 0.02, d.y));

            // Animated high-altitude cirrus clouds under-lit by golden-crimson sunrise/sunset rays
            if (d.y > 0.03 && uHasClouds > 0.05) {
              vec2 cuv = d.xz / (d.y + 0.22) * 1.35 + vec2(uTime * 0.018, uTime * 0.006);
              float cn = fbmCloud(cuv);
              float cMask = smoothstep(0.48, 0.82, cn) * smoothstep(0.03, 0.26, d.y) * uHasClouds;
              vec3 cDay = uCloudTint * (0.24 + 0.76 * dayFactor);
              vec3 cSunset = mix(uSunsetTint * 1.35, uStarColor * 1.3, 0.25);
              vec3 cLit = mix(cDay, cSunset, sunsetFactor * (0.42 + 0.58 * sunAzGlow));
              cLit += uStarColor * pow(max(0.0, cosAng), 5.0) * 0.55 * smoothstep(-0.12, 0.12, sunElev);
              sky = mix(sky, cLit, cMask * 0.50);
            }

            // Crisp twilight / night zenith stars
            float starVis = smoothstep(0.12, 0.65, h) * (1.0 - dayFactor * 0.82);
            if (starVis > 0.02) {
              vec3 cell = floor(d * 220.0);
              float rnd = hash31(cell);
              if (rnd > 0.996) {
                float b = (rnd - 0.996) / 0.004;
                float twinkle = 0.78 + 0.22 * sin(uTime * 3.5 + rnd * 90.0);
                sky += vec3(0.88, 0.93, 1.0) * b * twinkle * starVis;
              }
            }

            gl_FragColor = vec4(sky, 1.0);
          }
        `,
        side: THREE.BackSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(skyGeo, skyMat));
      disposables.push(skyGeo, skyMat);

      // Animated alien aurora curtains
      auroraRig = buildAuroraCurtains(phys);
      scene.add(auroraRig.group);

      // Meteor streaks intentionally disabled to keep alien skies clean of unwanted artifacts

      // Real free NASA companion moon suspended in the alien sky
      void loadCompanionMoon(phys.seed, isDisposed).then((moon) => {
        if (!moon || isDisposed()) return;
        moon.scale.setScalar(13.5);
        moon.position.set(-140, 86, -245);
        companionMoon = moon;
        scene.add(moon);
      });

      // Real free NASA reconnaissance spacecraft gliding smoothly across high sky
      void loadOrbitalRelaySpacecraft(phys.seed, isDisposed).then((craft) => {
        if (!craft || isDisposed()) return;
        craft.scale.setScalar(2.4);
        craft.position.set(-90, 56, -110);
        relayOrbiter = craft;
        scene.add(craft);
      });

      // Balanced 3-point warm/cool outdoor lighting rig
      keyLight = new THREE.DirectionalLight(starColor, 2.85);
      const shadowSpec = computeShadowMapSpec(
        isMobileDevice,
        isSoftwareGl,
        isSoftwareGl ? 'fallback' : 'high',
        resPresetRef.current
      );
      keyLight.castShadow = shadowSpec.enabled;
      if (keyLight.castShadow) {
        keyLight.shadow.mapSize.set(shadowSpec.mapSize, shadowSpec.mapSize);
        keyLight.shadow.camera.near = 1;
        keyLight.shadow.camera.far = 180;
        keyLight.shadow.camera.left = -42;
        keyLight.shadow.camera.right = 42;
        keyLight.shadow.camera.top = 42;
        keyLight.shadow.camera.bottom = -42;
        keyLight.shadow.bias = shadowSpec.bias;
        keyLight.shadow.normalBias = shadowSpec.normalBias;
        keyLight.shadow.radius = shadowSpec.radius;
      }
      scene.add(keyLight);

      rimLight = new THREE.DirectionalLight(phys.skyHorizonHex, 0.55);
      rimLight.position.set(-45, 22, 60);
      scene.add(rimLight);

      hemiLight = new THREE.HemisphereLight(phys.skyHorizonHex, phys.terrainPrimaryHex, 0.72);
      scene.add(hemiLight);

      if (phys.canLandSolid) {
        // High-detail procedural heightfield terrain with slope stratification & tileable PBR micro-detail
        const size = 360;
        const segs = isSoftwareGl ? 112 : 168;
        const tGeo = new THREE.PlaneGeometry(size, size, segs, segs);
        tGeo.rotateX(-Math.PI / 2);

        const pos = tGeo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const cLow = new THREE.Color(phys.terrainPrimaryHex);
        const cMid = new THREE.Color(phys.terrainSecondaryHex);
        const cHigh = new THREE.Color(phys.terrainAccentHex);
        const cTmp = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          const y = sampleTerrainHeight(x, z, phys);
          pos.setY(i, y);

          const micro = hash2(Math.round(x * 2), Math.round(z * 2), phys.seed + 5) * 0.1 - 0.05;
          const strata = Math.sin(y * 1.45) * 0.06;
          if (phys.biome === 'lava-world') {
            const lavaNear = THREE.MathUtils.clamp(1 - (y + 1.1) / 2.4, 0, 1);
            cTmp.copy(cLow).lerp(cMid, THREE.MathUtils.clamp(y / 14, 0, 1));
            cTmp.lerp(cHigh, lavaNear * 0.48);
          } else {
            const tMid = THREE.MathUtils.clamp((y + 1.6) / 9.5, 0, 1);
            const tHigh = THREE.MathUtils.clamp((y - 7.2) / 10.5, 0, 1);
            cTmp.copy(cLow).lerp(cMid, tMid).lerp(cHigh, tHigh);
          }
          cTmp.offsetHSL(0, 0, micro + strata);
          colors[i * 3] = cTmp.r;
          colors[i * 3 + 1] = cTmp.g;
          colors[i * 3 + 2] = cTmp.b;
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        tGeo.computeVertexNormals();

        const detailTex = buildSurfaceDetailTextures(phys, maxAniso);
        disposables.push(detailTex.bumpMap, detailTex.roughnessMap);

        const tMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          bumpMap: detailTex.bumpMap,
          bumpScale: phys.biome === 'ice-world' ? 0.22 : 0.45,
          roughnessMap: detailTex.roughnessMap,
          roughness: phys.biome === 'ice-world' ? 0.45 : 0.92,
          metalness: phys.biome === 'ice-world' ? 0.16 : 0.05,
        });

        // Inject custom GLSL slope stratification, frost/wet-shoreline, & pulsing magma veins
        terrainTimeUniform = { value: 0 };
        const isLava = phys.biome === 'lava-world';
        const hasWater = Boolean(phys.liquidHex && !isLava);
        const isFrosty = phys.biome === 'ice-world' || phys.biome === 'temperate-rocky';
        const uTimeRef = terrainTimeUniform;

        tMat.onBeforeCompile = (shader) => {
          shader.uniforms.uSurfTime = uTimeRef;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
               varying vec3 vSurfWorldPos;
               varying vec3 vSurfWorldNorm;`
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
               vec4 swp = modelMatrix * vec4(transformed, 1.0);
               vSurfWorldPos = swp.xyz;
               vSurfWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
               uniform float uSurfTime;
               varying vec3 vSurfWorldPos;
               varying vec3 vSurfWorldNorm;`
            )
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
               float slope = 1.0 - clamp(vSurfWorldNorm.y, 0.0, 1.0);
               float band = sin(vSurfWorldPos.y * 3.1 + sin(vSurfWorldPos.x * 0.12) * 1.4) * 0.5 + 0.5;
               diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.76 + 0.34 * band), smoothstep(0.18, 0.55, slope) * 0.65);
               ${
                 isFrosty
                   ? `float frost = smoothstep(5.5, 13.0, vSurfWorldPos.y) * smoothstep(0.45, 0.12, slope);
                      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.98), frost * 0.55);`
                   : ''
               }
               ${
                 hasWater
                   ? `float wet = 1.0 - smoothstep(-0.2, 0.85, vSurfWorldPos.y);
                      diffuseColor.rgb *= (1.0 - wet * 0.32);`
                   : ''
               }`
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
               ${
                 isLava
                   ? `float crack = sin(vSurfWorldPos.x * 0.55 + sin(vSurfWorldPos.z * 0.42)) * cos(vSurfWorldPos.z * 0.48);
                      float vein = smoothstep(0.72, 0.95, abs(crack)) * (1.0 - smoothstep(-0.8, 3.2, vSurfWorldPos.y));
                      float pulse = 0.65 + 0.35 * sin(uSurfTime * 2.2 + vSurfWorldPos.x * 0.3);
                      totalEmissiveRadiance += vec3(1.5, 0.42, 0.06) * vein * pulse;`
                   : ''
               }`
            );
        };

        const terrain = new THREE.Mesh(tGeo, tMat);
        terrain.receiveShadow = !isSoftwareGl;
        scene.add(terrain);
        disposables.push(tGeo, tMat);

        // Gerstner-displaced animated liquid ocean / convective magma sea
        if (phys.liquidHex) {
          const wSegs = isSoftwareGl ? 32 : 68;
          const wGeo = new THREE.PlaneGeometry(360, 360, wSegs, wSegs);
          wGeo.rotateX(-Math.PI / 2);
          liquidMat = new THREE.ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uBaseColor: { value: new THREE.Color(phys.liquidHex) },
              uSkyColor: { value: horizonCol },
              uStarColor: { value: starColor },
              uSunDir: { value: new THREE.Vector3(0.4, 0.35, -0.84).normalize() },
              uIsLava: { value: isLava ? 1.0 : 0.0 },
            },
            vertexShader: `
              uniform float uTime;
              uniform float uIsLava;
              varying vec3 vWorldPos;
              varying float vCrest;
              void main() {
                vec3 p = position;
                float amp = uIsLava > 0.5 ? 0.08 : 0.22;
                float w1 = sin(p.x * 0.16 + uTime * 1.15) * cos(p.z * 0.14 - uTime * 0.85);
                float w2 = sin((p.x * 0.24 - p.z * 0.21) + uTime * 1.65) * 0.55;
                float h = (w1 + w2) * amp;
                p.y += h;
                vCrest = smoothstep(0.12, 0.34, h);
                vec4 wp = modelMatrix * vec4(p, 1.0);
                vWorldPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
              }
            `,
            fragmentShader: `
              uniform float uTime;
              uniform vec3 uBaseColor;
              uniform vec3 uSkyColor;
              uniform vec3 uStarColor;
              uniform vec3 uSunDir;
              uniform float uIsLava;
              varying vec3 vWorldPos;
              varying float vCrest;

              float wave(vec2 p, float t) {
                return sin(p.x * 0.5 + t * 1.25) * cos(p.y * 0.42 - t * 0.95) * 0.5
                     + sin((p.x + p.y) * 0.92 - t * 1.8) * 0.25
                     + cos((p.x - p.y * 1.3) * 1.4 + t * 2.1) * 0.12;
              }

              void main() {
                vec2 p = vWorldPos.xz;
                float dist = length(vWorldPos - cameraPosition);
                float fogF = 1.0 - exp(-pow(dist * 0.0076, 2.0));

                if (uIsLava > 0.5) {
                  float w = wave(p * 0.3, uTime * 0.42) * 0.5 + 0.5;
                  float w2 = wave(p * 0.72 + vec2(3.1, -uTime * 0.18), uTime * 0.3) * 0.5 + 0.5;
                  float crust = smoothstep(0.3, 0.78, w * 0.7 + w2 * 0.3);
                  vec3 col = mix(vec3(0.09, 0.04, 0.04), vec3(1.5, 0.44, 0.06), crust);
                  col = mix(col, vec3(2.0, 1.3, 0.42), pow(crust, 3.8));
                  gl_FragColor = vec4(mix(col, uSkyColor, clamp(fogF, 0.0, 1.0)), 1.0);
                  return;
                }

                float w1 = wave(p, uTime);
                float w2 = wave(p + vec2(0.32, 0.0), uTime);
                float w3 = wave(p + vec2(0.0, 0.32), uTime);
                vec3 norm = normalize(vec3((w1 - w2) * 0.24, 1.0, (w1 - w3) * 0.24));
                vec3 viewDir = normalize(cameraPosition - vWorldPos);
                float fresnel = pow(1.0 - max(0.0, dot(norm, viewDir)), 3.0);
                vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
                float spec = pow(max(0.0, dot(norm, halfVec)), 96.0);
                float sparkle = pow(max(0.0, dot(norm, halfVec)), 28.0) * 0.28;
                vec3 col = mix(uBaseColor * 0.82, uSkyColor * 0.96, 0.22 + fresnel * 0.72);
                col += vec3(0.82, 0.93, 0.98) * vCrest * 0.18;
                col += uStarColor * (spec * 1.65 + sparkle);
                gl_FragColor = vec4(mix(col, uSkyColor, clamp(fogF, 0.0, 1.0)), 0.96);
              }
            `,
            transparent: !isLava,
          });
          const water = new THREE.Mesh(wGeo, liquidMat);
          water.position.y = isLava ? -0.95 : -0.15;
          scene.add(water);
          disposables.push(wGeo, liquidMat);
        }

        // Instanced geological rocks — starts with displaced procedural mesh, upgrades async to real NASA GLB!
        const rockCount = 175;
        const rGeo = buildDisplacedRockGeometry(phys.seed, phys.biome === 'ice-world');
        const rMat = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          bumpMap: detailTex.bumpMap,
          bumpScale: 0.28,
          roughness: phys.biome === 'ice-world' ? 0.26 : 0.84,
          metalness: phys.biome === 'ice-world' ? 0.22 : 0.08,
        });
        const rocks = new THREE.InstancedMesh(rGeo, rMat, rockCount);
        rocks.castShadow = !isSoftwareGl;
        rocks.receiveShadow = !isSoftwareGl;
        const dummy = new THREE.Object3D();
        const rBase = new THREE.Color(phys.terrainSecondaryHex);
        const rTint = new THREE.Color();
        let placed = 0;
        for (let i = 0; i < rockCount * 3 && placed < rockCount; i++) {
          const ang = hash2(i, 11, phys.seed) * Math.PI * 2;
          const rad = 14 + hash2(i, 12, phys.seed) * 105;
          const rx = Math.cos(ang) * rad;
          const rz = Math.sin(ang) * rad;
          const ry = sampleTerrainHeight(rx, rz, phys);
          if (phys.liquidHex && ry < (phys.biome === 'lava-world' ? -0.35 : 0.28)) continue;
          const isMonolith = i % 17 === 0 && rad > 28;
          const sx = isMonolith
            ? 2.8 + hash2(i, 13, phys.seed) * 2.6
            : 0.45 + hash2(i, 13, phys.seed) * 1.95;
          const sy = sx * (isMonolith ? 1.45 : 0.65 + hash2(i, 14, phys.seed) * 0.9);
          const sz = sx * (0.72 + hash2(i, 15, phys.seed) * 0.56);
          dummy.position.set(rx, ry - 0.18, rz);
          dummy.rotation.set(
            (hash2(i, 16, phys.seed) - 0.5) * 0.32,
            hash2(i, 17, phys.seed) * Math.PI * 2,
            (hash2(i, 18, phys.seed) - 0.5) * 0.32
          );
          dummy.scale.set(sx, sy, sz);
          dummy.updateMatrix();
          rocks.setMatrixAt(placed, dummy.matrix);
          rTint.copy(rBase).offsetHSL(0, 0, (hash2(i, 19, phys.seed) - 0.5) * 0.18);
          rocks.setColorAt(placed, rTint);
          placed++;
        }
        rocks.count = placed;
        rocks.instanceMatrix.needsUpdate = true;
        if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
        rocks.computeBoundingSphere();
        scene.add(rocks);
        disposables.push(rMat);

        // Hot-swap rock geometry with free NASA Bennu / Phobos / AsteroidPack GLB
        void upgradeRocksWithNasaGlb(rocks, phys, isDisposed);

        // Upgraded 11-part animated scientific lander with sweeping LIDAR scan cone
        landerRig = buildAnimatedLander(phys);
        scene.add(landerRig.group);

        // Autonomous 6-wheel patrolling rover hugging true terrain normal
        roverRig = buildAutonomousRover(phys);
        scene.add(roverRig.group);

        // Biome-specific animated FX (cryo-geysers, volcanic vents, dust devil, or wind-swaying fronds)
        biomeFxRig = buildBiomeAnimatedFx(phys);
        scene.add(biomeFxRig.group);
      } else {
        // ── UPPER CLOUD DECK FOR GAS GIANTS / MINI-NEPTUNES ──────────────────
        const cGeo = new THREE.PlaneGeometry(480, 480, 56, 56);
        cGeo.rotateX(-Math.PI / 2);
        cloudSeaMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uFlash: { value: 0 },
            uColA: { value: new THREE.Color(phys.terrainPrimaryHex) },
            uColB: { value: new THREE.Color(phys.terrainSecondaryHex) },
            uColC: { value: new THREE.Color(phys.terrainAccentHex) },
            uSky: { value: horizonCol },
          },
          vertexShader: `
            uniform float uTime;
            varying vec3 vWp;
            void main() {
              vec3 p = position;
              p.y += sin(p.x * 0.045 + uTime * 0.45) * cos(p.z * 0.04 - uTime * 0.3) * 3.6;
              vec4 wp = modelMatrix * vec4(p, 1.0);
              vWp = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uFlash;
            uniform vec3 uColA;
            uniform vec3 uColB;
            uniform vec3 uColC;
            uniform vec3 uSky;
            varying vec3 vWp;

            float n2(vec2 p) {
              return sin(p.x) * cos(p.y) * 0.5 + 0.5;
            }

            void main() {
              vec2 uv = vWp.xz * 0.042 + vec2(uTime * 0.22, 0.0);
              float swirl = n2(uv) * 0.5 + n2(uv * 2.1 + vec2(1.7, -uTime * 0.12)) * 0.3 + n2(uv * 4.3) * 0.2;
              float band = sin(vWp.z * 0.062 + swirl * 4.2) * 0.5 + 0.5;
              vec3 col = mix(uColA, uColB, band);
              col = mix(col, uColC, smoothstep(0.58, 0.92, swirl) * 0.78);

              // Deep internal storm lightning pulse
              float cell = exp(-length(vWp.xz - vec2(-22.0, -48.0)) * 0.032);
              col += vec3(0.75, 0.88, 1.0) * cell * uFlash * 1.4;

              float dist = length(vWp - cameraPosition);
              float fogF = 1.0 - exp(-pow(dist * 0.0062, 2.0));
              gl_FragColor = vec4(mix(col, uSky, clamp(fogF, 0.0, 1.0)), 1.0);
            }
          `,
        });
        const deck = new THREE.Mesh(cGeo, cloudSeaMat);
        deck.position.y = 0;
        scene.add(deck);
        disposables.push(cGeo, cloudSeaMat);

        // Drifting sunlit instanced ammonia cloud puffs above the main deck
        const puffGeo = new THREE.IcosahedronGeometry(3.2, 1);
        const puffMat = new THREE.MeshStandardMaterial({
          color: phys.cloudTintHex,
          roughness: 0.95,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        });
        upperCloudPuffs = new THREE.InstancedMesh(puffGeo, puffMat, 48);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < 48; i++) {
          dummy.position.set(
            (hash2(i, 81, phys.seed) - 0.5) * 180,
            4 + hash2(i, 82, phys.seed) * 10,
            (hash2(i, 83, phys.seed) - 0.5) * 180
          );
          dummy.scale.set(
            2.2 + hash2(i, 84, phys.seed) * 3.5,
            0.45 + hash2(i, 85, phys.seed) * 0.5,
            1.4 + hash2(i, 86, phys.seed) * 2.2
          );
          dummy.updateMatrix();
          upperCloudPuffs.setMatrixAt(i, dummy.matrix);
        }
        upperCloudPuffs.instanceMatrix.needsUpdate = true;
        upperCloudPuffs.computeBoundingSphere();
        scene.add(upperCloudPuffs);
        disposables.push(puffGeo, puffMat);

        stormFlashLight = new THREE.PointLight('#bae6fd', 0, 140, 1.4);
        stormFlashLight.position.set(-22, 12, -48);
        scene.add(stormFlashLight);
      }

      // Drifting atmospheric dust / ember / ice-crystal particles
      const dustCount = 380;
      const dPos = new Float32Array(dustCount * 3);
      dustBaseY = new Float32Array(dustCount);
      for (let i = 0; i < dustCount; i++) {
        dPos[i * 3] = (hash2(i, 30, phys.seed) - 0.5) * 100;
        const y = (phys.canLandSolid ? 0.6 : 6) + hash2(i, 31, phys.seed) * 20;
        dPos[i * 3 + 1] = y;
        dustBaseY[i] = y;
        dPos[i * 3 + 2] = (hash2(i, 32, phys.seed) - 0.5) * 100;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      const dustSpriteTex = createSoftGlowSpriteTexture(48, 2.4);
      disposables.push(dustSpriteTex);
      const dMat = new THREE.PointsMaterial({
        color: phys.biome === 'lava-world' ? '#ff944d' : phys.cloudTintHex,
        map: dustSpriteTex,
        size: phys.biome === 'lava-world' ? 0.44 : 0.34,
        transparent: true,
        opacity: phys.biome === 'lava-world' ? 0.82 : 0.45,
        alphaTest: 0.01,
        depthWrite: false,
      });
      dustPoints = new THREE.Points(dGeo, dMat);
      scene.add(dustPoints);
      disposables.push(dGeo, dMat);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(
        computeTargetPixelRatio({
          cssWidth: w,
          cssHeight: h,
          devicePixelRatio: window.devicePixelRatio || 1,
          isMobileDevice,
          isSoftwareGl,
          gpuTier: isSoftwareGl ? 'fallback' : 'high',
          maxRenderDim,
          resolutionPreset: resPresetRef.current,
          systemSpecs,
        })
      );
      renderer.setSize(w, h, false);
      if (onResStatusRef.current) {
        const drawBuf = new THREE.Vector2();
        renderer.getDrawingBufferSize(drawBuf);
        onResStatusRef.current({
          width: drawBuf.x,
          height: drawBuf.y,
          pixelRatio: renderer.getPixelRatio(),
          preset: resPresetRef.current,
        });
      }
    };
    let resizeRafId = 0;
    const scheduleResize = () => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        onResize();
      });
    };
    const resizeObs = new ResizeObserver(scheduleResize);
    resizeObs.observe(container);
    window.addEventListener('resize', scheduleResize);

    let frameId = 0;
    let lastTime = performance.now();
    let simElapsed = 0;
    let lastPoseEmit = 0;
    let prevCamMode: SurfaceCameraMode = camModeRef.current;
    let lastResPreset: ResolutionPreset = resPresetRef.current;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 90);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const rawDt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      const activeDt = animPlayingRef.current && !prefersReducedMotion ? rawDt : 0;
      simElapsed += activeDt;

      if (globeMesh) {
        globeMesh.rotation.y += activeDt * 0.055;
      }
      if (cloudMesh) {
        cloudMesh.rotation.y += activeDt * 0.082;
      }
      if (mode === 'orbit') {
        if (relayOrbiter) {
          const oa = simElapsed * 0.24;
          relayOrbiter.position.set(
            Math.cos(oa) * 16.4,
            Math.sin(oa * 1.2) * 3.8,
            Math.sin(oa) * 16.4
          );
          relayOrbiter.lookAt(0, 0, 0);
        }
        if (companionMoon) {
          const ma = simElapsed * 0.07 + 1.8;
          companionMoon.position.set(
            Math.cos(ma) * 29,
            Math.sin(ma) * 4.5 + 3,
            Math.sin(ma) * 29
          );
          companionMoon.rotation.y += activeDt * 0.14;
        }
      }

      if (mode === 'surface') {
        const elevRad = THREE.MathUtils.degToRad(starElevRef.current);
        const az = 0.42;
        _sunDir
          .set(
            Math.cos(elevRad) * Math.sin(az),
            Math.sin(elevRad),
            -Math.cos(elevRad) * Math.cos(az)
          )
          .normalize();
        const sinElev = Math.sin(elevRad);
        const dayF = THREE.MathUtils.smoothstep(sinElev, -0.14, 0.32);
        const sunsetF = Math.exp(-Math.pow((sinElev - 0.045) * 5.6, 2));
        if (atmoOptics) {
          _dynHorizonDay.set(phys.skyHorizonHex);
          _dynNightColor.copy(_dynHorizonDay).multiplyScalar(0.12);
          _dynFogColor
            .copy(_dynNightColor)
            .lerp(_dynHorizonDay, dayF)
            .lerp(atmoOptics.sunsetTint, sunsetF * 0.56);
          if (scene.fog instanceof THREE.FogExp2) {
            scene.fog.color.copy(_dynFogColor);
          }
          if (scene.background instanceof THREE.Color) {
            scene.background.copy(_dynFogColor);
          }
          _dynSunColor
            .copy(starColor)
            .lerp(atmoOptics.sunsetTint, sunsetF * 0.65);
          _dynRimColor
            .copy(_dynHorizonDay)
            .lerp(atmoOptics.beltOfVenus, sunsetF * 0.55);
        }
        if (skyMat) {
          skyMat.uniforms.uSunDir.value.copy(_sunDir);
          skyMat.uniforms.uTime.value = simElapsed;
        }
        if (keyLight) {
          keyLight.position.copy(_sunDir).multiplyScalar(85);
          keyLight.intensity = THREE.MathUtils.clamp(0.32 + dayF * 2.45 + sunsetF * 0.9, 0.25, 3.25);
          if (atmoOptics) keyLight.color.copy(_dynSunColor);
        }
        if (rimLight) {
          rimLight.intensity = THREE.MathUtils.clamp(0.22 + dayF * 0.35 + sunsetF * 0.28, 0.18, 0.72);
          if (atmoOptics) rimLight.color.copy(_dynRimColor);
        }
        if (hemiLight && atmoOptics) {
          hemiLight.color.copy(_dynFogColor);
          hemiLight.intensity = THREE.MathUtils.clamp(0.24 + dayF * 0.5 + sunsetF * 0.18, 0.2, 0.85);
        }
        if (terrainTimeUniform) {
          terrainTimeUniform.value = simElapsed;
        }
        if (liquidMat) {
          liquidMat.uniforms.uTime.value = simElapsed;
          liquidMat.uniforms.uSunDir.value.copy(_sunDir);
          if (atmoOptics) {
            liquidMat.uniforms.uSkyColor.value.copy(_dynFogColor);
            liquidMat.uniforms.uStarColor.value.copy(_dynSunColor);
          }
        }
        if (cloudSeaMat) {
          cloudSeaMat.uniforms.uTime.value = simElapsed;
          const stormPulse =
            Math.pow(Math.max(0, Math.sin(simElapsed * 1.7) * Math.sin(simElapsed * 5.3)), 18) *
            1.4;
          cloudSeaMat.uniforms.uFlash.value = stormPulse;
          if (stormFlashLight) stormFlashLight.intensity = stormPulse * 28;
        }
        if (upperCloudPuffs && activeDt > 0) {
          upperCloudPuffs.position.x = (simElapsed * 1.4) % 40;
        }
        if (auroraRig) {
          auroraRig.update(simElapsed, starElevRef.current);
        }
        if (landerRig) {
          landerRig.update(simElapsed, activeDt);
        }
        if (roverRig) {
          roverRig.update(simElapsed, activeDt);
        }
        if (biomeFxRig) {
          biomeFxRig.update(simElapsed, activeDt);
        }
        if (companionMoon) {
          companionMoon.rotation.y += activeDt * 0.04;
        }
        if (relayOrbiter) {
          const rx = ((simElapsed * 4.2) % 280) - 140;
          relayOrbiter.position.set(rx, 54 + Math.sin(simElapsed * 0.15) * 4, -108);
          relayOrbiter.rotation.y = Math.PI * 0.5;
          relayOrbiter.rotation.z = Math.sin(simElapsed * 0.3) * 0.08;
        }
        // Meteor streaks disabled
        if (dustPoints && dustBaseY && activeDt > 0) {
          const pAttr = dustPoints.geometry.attributes.position as THREE.BufferAttribute;
          const windSpd = phys.biome === 'desert-rocky' ? 2.8 : phys.biome === 'lava-world' ? 1.4 : 0.85;
          for (let i = 0; i < dustBaseY.length; i++) {
            let x = pAttr.getX(i) + activeDt * windSpd;
            if (x > 50) x = -50;
            pAttr.setX(i, x);
            pAttr.setY(i, dustBaseY[i] + Math.sin(simElapsed * 0.9 + i) * 0.45);
          }
          pAttr.needsUpdate = true;
        }

        // Surface camera mode choreography (Orbit / Rover Chase / Eye-level Walk)
        if (!followRef.current) {
          const cMode = camModeRef.current;
          if (cMode === 'rover' && roverRig) {
            _chaseDesired
              .copy(roverRig.position)
              .addScaledVector(roverRig.forward, -5.8);
            _chaseDesired.y += 2.75;
            const lambda = 4.2;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _chaseDesired.x, lambda, rawDt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _chaseDesired.y, lambda, rawDt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _chaseDesired.z, lambda, rawDt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, roverRig.position.x, lambda, rawDt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, roverRig.position.y + 0.9, lambda, rawDt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, roverRig.position.z, lambda, rawDt);
          } else if (cMode === 'walk' && prevCamMode !== 'walk' && phys.canLandSolid) {
            const wy = sampleTerrainHeight(-4, 8, phys);
            camera.position.set(-4, Math.max(0.5, wy) + 1.85, 8);
            controls.target.set(5.4, Math.max(0.5, wy) + 2.0, -4.8);
          } else if (cMode === 'orbit' && prevCamMode !== 'orbit') {
            camera.position.set(-9.5, phys.canLandSolid ? 4.8 : 19, 14.5);
            controls.target.set(3.2, phys.canLandSolid ? 2.2 : 10, -10);
          }
          prevCamMode = cMode;
        }
      }

      // Smooth remote tour-leader camera sync
      if (followRef.current && remotePoseRef.current) {
        const rp = remotePoseRef.current;
        _tmpVec.set(rp.pos[0], rp.pos[1], rp.pos[2]);
        _tmpTarget.set(rp.target[0], rp.target[1], rp.target[2]);
        const lambda = 6.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _tmpVec.x, lambda, rawDt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _tmpVec.y, lambda, rawDt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _tmpVec.z, lambda, rawDt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _tmpTarget.x, lambda, rawDt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _tmpTarget.y, lambda, rawDt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _tmpTarget.z, lambda, rawDt);
      }

      if (resPresetRef.current !== lastResPreset) {
        lastResPreset = resPresetRef.current;
        onResize();
        if (keyLight && keyLight.castShadow) {
          const nextShadow = computeShadowMapSpec(
            isMobileDevice,
            isSoftwareGl,
            isSoftwareGl ? 'fallback' : 'high',
            lastResPreset
          );
          if (nextShadow.enabled && keyLight.shadow.mapSize.x !== nextShadow.mapSize) {
            keyLight.shadow.map?.dispose();
            keyLight.shadow.map = null;
            keyLight.shadow.mapSize.set(nextShadow.mapSize, nextShadow.mapSize);
            keyLight.shadow.bias = nextShadow.bias;
            keyLight.shadow.normalBias = nextShadow.normalBias;
            keyLight.shadow.radius = nextShadow.radius;
            renderer.shadowMap.needsUpdate = true;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (!followRef.current && onPoseRef.current && now - lastPoseEmit > 100) {
        lastPoseEmit = now;
        onPoseRef.current(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z]
        );
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(resizeRafId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      window.removeEventListener('resize', scheduleResize);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // Ignore disposal errors
        }
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [planet, mode]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#04060c]">
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          entryFlash ? 'opacity-80' : 'opacity-0'
        }`}
        style={{
          background:
            mode === 'surface'
              ? 'radial-gradient(circle at center, rgba(245,158,11,0.28), rgba(5,7,13,0.92))'
              : 'radial-gradient(circle at center, rgba(56,189,248,0.22), rgba(5,7,13,0.92))',
        }}
      />
    </div>
  );
};

export default ExoplanetViewport;
