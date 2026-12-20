import * as THREE from 'three';
import {
  CelestialBodyId,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  ExoticBodyId,
  ExoticBodySpec,
} from '../astronomy/planetsData';
import {
  computeExoticGalacticMotionState,
  computeLocalCompanionState,
  ExoticOrbitalTelemetry,
  getExoticHeroStageSpec,
  sampleExoticGalacticOrbitPath,
  sampleLocalCompanionOrbitPath,
} from '../astronomy/galactic';
import { GLSL_SIMPLEX_NOISE_3D, GLSL_VORONOI_3D } from './glslNoise';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import { loadNormalizedGltfScene } from './repoAssets';
import {
  attachOrbitArcLengthAttribute,
  createKeplerianOrbitMaterial,
  KeplerianOrbitMaterial,
  updateKeplerianOrbitPulse,
} from './orbitPulseShader';

export interface ExoticBodyAssembly {
  id: ExoticBodyId;
  spec: ExoticBodySpec;
  /** Compact Milky Way galactic map marker (mounted inside milkyWay.root) */
  root: THREE.Group;
  coreGroup: THREE.Group;
  orbitLine: THREE.LineLoop;
  orbitMaterial: KeplerianOrbitMaterial;
  baseOrbitColor: THREE.Color;
  galacticVelocityArrow: THREE.ArrowHelper;
  galacticGravityArrow: THREE.ArrowHelper;
  selectionGroup: THREE.Group;
  selectionRing: THREE.LineLoop;
  selectionTicks: THREE.LineSegments;
  hitProxy: THREE.Mesh;

  /** Full TON 618-scale deep-space Hero Stage (mounted in scene world coordinates) */
  heroRoot: THREE.Group;
  heroCoreGroup: THREE.Group;
  heroHitProxy: THREE.Mesh;
  transitBridge: THREE.Group;
  companionOrbitLine: THREE.LineLoop;
  companionOrbitMaterial: THREE.LineBasicMaterial;
  companionGroup: THREE.Group;
  companionMesh: THREE.Mesh;
  companionVelocityArrow: THREE.ArrowHelper;
  companionGravityArrow: THREE.ArrowHelper;

  update: (
    simDays: number,
    galacticTimeMyr: number,
    dtSim: number,
    speedDays: number,
    ambientTime: number,
    themeIntensity: number,
    pixelRatio: number,
    cameraWorldPos: THREE.Vector3,
    orbitsVis: boolean,
    vectorsVis: boolean,
    isHighlighted: boolean,
    isSelected: boolean,
    isHeroActive: boolean,
    rawDt: number
  ) => ExoticOrbitalTelemetry;
}

export type ExoticSystemAssemblies = Record<ExoticBodyId, ExoticBodyAssembly>;

// Pre-allocated scratch math helpers (zero GC inside tick loop)
const _galAhead = new THREE.Vector3();
const _galVel = new THREE.Vector3();
const _galGrav = new THREE.Vector3();
const _compAhead = new THREE.Vector3();
const _compVel = new THREE.Vector3();
const _compGrav = new THREE.Vector3();
const _localCam = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _billRight = new THREE.Vector3();
const _billUp = new THREE.Vector3();
const _diskUp = new THREE.Vector3(0, 1, 0);
const _streamP0 = new THREE.Vector3();
const _streamP1 = new THREE.Vector3();
const _streamP2 = new THREE.Vector3();
const _streamPt = new THREE.Vector3();
const _magPoleWorld = new THREE.Vector3();
const _toCamWorld = new THREE.Vector3();
const _heroCenterWorld = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createSelectionReticle(radius: number, accentHex: string): {
  group: THREE.Group;
  ring: THREE.LineLoop;
  ticks: THREE.LineSegments;
} {
  const group = new THREE.Group();
  const ringPts: THREE.Vector3[] = [];
  const segs = 64;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
  const ringMat = new THREE.LineBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ring = new THREE.LineLoop(ringGeo, ringMat);
  group.add(ring);

  const tickPts: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    tickPts.push(new THREE.Vector3(ca * (radius * 0.88), 0, sa * (radius * 0.88)));
    tickPts.push(new THREE.Vector3(ca * (radius * 1.16), 0, sa * (radius * 1.16)));
  }
  const ticksGeo = new THREE.BufferGeometry().setFromPoints(tickPts);
  const ticksMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ticks = new THREE.LineSegments(ticksGeo, ticksMat);
  group.add(ticks);

  return { group, ring, ticks };
}

function buildDipolarFieldLoop(
  radiusScale: number,
  azimuthRad: number,
  tubeRadius: number,
  colorHex: number
): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const steps = 44;
  const ca = Math.cos(azimuthRad);
  const sa = Math.sin(azimuthRad);
  for (let i = 0; i <= steps; i++) {
    const theta = 0.16 + (i / steps) * (Math.PI - 0.32);
    const s = Math.sin(theta);
    const r = radiusScale * s * s;
    const planar = r * s;
    const y = r * Math.cos(theta);
    pts.push(new THREE.Vector3(planar * ca, y, planar * sa));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 40, tubeRadius, 8, false);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * View-aligned General-Relativistic Gravitational Lensing Einstein Ring & Background
 * Starlight Arc Distortion shader for compact relativistic stars (Neutron Star & Pulsar).
 */
function createEinsteinLensingMaterial(
  planeHalfExtent: number,
  shadowR: number,
  primaryHex: THREE.Color,
  secondaryHex: THREE.Color,
  withBackgroundArcs: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uEdgeTilt: { value: 0.78 },
      uHalfExtent: { value: planeHalfExtent },
      uShadowR: { value: shadowR },
      uColPrimary: { value: primaryHex },
      uColSecondary: { value: secondaryHex },
      uWithArcs: { value: withBackgroundArcs ? 1.0 : 0.45 },
    },
    vertexShader: `
      varying vec2 vPlaneUv;
      void main() {
        vPlaneUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uEdgeTilt;
      uniform float uHalfExtent;
      uniform float uShadowR;
      uniform vec3 uColPrimary;
      uniform vec3 uColSecondary;
      uniform float uWithArcs;
      varying vec2 vPlaneUv;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        float r = length(vPlaneUv) * uHalfExtent;
        if (r < uShadowR * 0.85 || r > uHalfExtent * 0.96) discard;
        float shadowSoft = smoothstep(uShadowR * 0.94, uShadowR * 1.18, r);
        float outerFade = smoothstep(uHalfExtent * 0.96, uHalfExtent * 0.65, r);

        float angle = atan(vPlaneUv.y, vPlaneUv.x);

        // Razor photon sphere & primary Einstein ring around Schwarzschild deflection radius
        float rPhoton = uShadowR * 1.24;
        float photonRing = exp(-abs(r - rPhoton) * 2.85) * shadowSoft;

        // Upper & lower lensed arches bending light over & under the compact star
        float polarWeight = pow(abs(sin(angle)), 0.78);
        float archPrimary = exp(-pow((r - uShadowR * 1.62) / (uShadowR * 0.72), 2.0))
          * polarWeight * (0.34 + 0.66 * uEdgeTilt);
        float archSecondary = exp(-pow((r - uShadowR * 2.38) / (uShadowR * 1.05), 2.0))
          * polarWeight * 0.38 * uEdgeTilt;

        // Lensed background Einstein starlight arcs (sheared tangential crescents outside photon ring)
        float starCell = sin(angle * 7.0 + uTime * 0.28) * cos(angle * 11.0 - uTime * 0.19);
        float einsteinArc = exp(-pow((r - uShadowR * 3.15) / (uShadowR * 0.36), 2.0))
          * smoothstep(0.45, 0.95, starCell) * uWithArcs * 0.78;
        float outerEinsteinArc = exp(-pow((r - uShadowR * 4.4) / (uShadowR * 0.44), 2.0))
          * smoothstep(0.58, 0.97, sin(angle * 5.0 - 1.2 + uTime * 0.14)) * uWithArcs * 0.48;

        // Relativistic swirl plasma streaks driven by 3D Simplex Noise
        float swirl = 0.5 + 0.5 * snoise(vec3(cos(angle) * 2.2, sin(angle) * 2.2, r * 0.45 - uTime * 1.1));
        float modF = 0.66 + 0.52 * swirl;

        // Special-relativistic D^3 Doppler beaming across photon ring horizontal axis
        float betaLens = 0.34;
        float gammaLens = inversesqrt(max(0.15, 1.0 - betaLens * betaLens));
        float cosThetaLens = clamp(-vPlaneUv.x, -1.0, 1.0);
        float dopplerD = 1.0 / (gammaLens * (1.0 - betaLens * cosThetaLens));
        float doppler = clamp(pow(dopplerD, 3.0), 0.34, 2.5);

        // Spacetime distortion halo fading smoothly outward
        float halo = exp(-max(0.0, r - uShadowR) * (1.5 / max(1.0, uShadowR))) * 0.26 * shadowSoft;

        vec3 col = mix(vec3(0.88, 0.97, 1.0), uColPrimary, clamp((r - rPhoton) / (uShadowR * 1.8), 0.0, 1.0));
        col = mix(col, uColSecondary, clamp((r - uShadowR * 2.2) / (uShadowR * 2.5), 0.0, 1.0));
        col = mix(col, vec3(0.75, 0.96, 1.0), clamp((dopplerD - 1.0) * 0.5, 0.0, 0.42));
        col = mix(col, vec3(0.98, 0.3, 0.14), clamp((1.0 - dopplerD) * 0.5, 0.0, 0.42));

        float alpha = (photonRing * 0.96 + archPrimary * 0.78 + archSecondary + einsteinArc + outerEinsteinArc + halo)
          * modF * (0.55 + 0.45 * doppler) * 0.72 * uIntensity * shadowSoft * outerFade;

        gl_FragColor = vec4(col * (0.88 + doppler * 0.34 + photonRing * 0.4), clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

function orientBillboardTowardCamera(
  plane: THREE.Mesh,
  parentGroup: THREE.Group,
  cameraWorldPos: THREE.Vector3
): number {
  _localCam.copy(cameraWorldPos);
  parentGroup.worldToLocal(_localCam);
  _camDir.copy(_localCam).normalize();
  if (_camDir.lengthSq() < 1e-6) _camDir.set(0, 0, 1);
  _billRight.crossVectors(_diskUp, _camDir);
  if (_billRight.lengthSq() < 1e-6) {
    _billRight.set(1, 0, 0);
  } else {
    _billRight.normalize();
  }
  _billUp.crossVectors(_camDir, _billRight).normalize();
  const m = plane.matrix;
  m.makeBasis(_billRight, _billUp, _camDir);
  plane.quaternion.setFromRotationMatrix(m);
  return 1.0 - Math.min(1.0, Math.abs(_camDir.y) * 0.92);
}

/**
 * Builds composite PBR + custom-GLSL 3D assemblies for:
 *  - Crab Pulsar (PSR B0531+21): Hyper-dense crystalline crust PBR + 30° dual-axis lighthouse beams + 3D Simplex Noise
 *  - Neutron Star (Scorpius X-1): Crystalline PBR crust + Simplex Noise Keplerian Doppler disk + Einstein lensing + Roche stream
 *  - Stephenson 2-18 (RSGC2-18): 3D Simplex Noise convective supergiant photosphere + volumetric chromosphere + wind dust
 */
export function buildExoticAssemblies(): ExoticSystemAssemblies {
  const softGlowTex = createSoftGlowSpriteTexture(64, 2.2);
  const assemblies = {} as ExoticSystemAssemblies;

  for (const id of EXOTIC_ORDER) {
    const spec = EXOTIC_BODIES_BY_ID[id];
    const stageSpec = getExoticHeroStageSpec(id);

    // =========================================================================
    // PART A: COMPACT MILKY WAY MARKER & J2000 GALACTOCENTRIC ORBIT
    // =========================================================================
    const root = new THREE.Group();
    root.name = `exotic-mw-marker-${id}`;
    const coreGroup = new THREE.Group();
    root.add(coreGroup);

    const galOrbitPositions = sampleExoticGalacticOrbitPath(id, 192);
    const galOrbitGeo = new THREE.BufferGeometry();
    galOrbitGeo.setAttribute('position', new THREE.BufferAttribute(galOrbitPositions, 3));
    attachOrbitArcLengthAttribute(galOrbitGeo, true);
    const baseOrbitColor = new THREE.Color(spec.accentColor);
    const orbitMaterial = createKeplerianOrbitMaterial({
      color: baseOrbitColor.clone(),
      opacity: 0.34,
      dashCount: 48,
      dutyCycle: 0.54,
      flowSpeed: 0.032,
      pulseSpeed: 0.075,
      phaseOffset: EXOTIC_ORDER.indexOf(id) * 0.23,
      depthWrite: false,
    });
    const orbitLine = new THREE.LineLoop(galOrbitGeo, orbitMaterial);
    orbitLine.name = `exotic-gal-orbit-${id}`;
    orbitLine.frustumCulled = false;

    const beaconCore = new THREE.Mesh(
      new THREE.SphereGeometry(id === 'stephenson-218' ? 0.92 : 0.62, 24, 24),
      new THREE.MeshBasicMaterial({ color: spec.accentColor })
    );
    coreGroup.add(beaconCore);

    const beaconRingPts: THREE.Vector3[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      beaconRingPts.push(new THREE.Vector3(Math.cos(a) * 2.1, 0, Math.sin(a) * 2.1));
    }
    const beaconRing = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(beaconRingPts),
      new THREE.LineBasicMaterial({
        color: spec.secondaryColor,
        transparent: true,
        opacity: 0.72,
      })
    );
    coreGroup.add(beaconRing);

    const beaconGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: spec.accentColor,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beaconGlow.scale.set(5.2, 5.2, 1);
    coreGroup.add(beaconGlow);

    const galacticVelocityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, 0),
      8.5,
      0x34d399,
      1.8,
      0.95
    );
    root.add(galacticVelocityArrow);

    const galacticGravityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 0, 0),
      6.8,
      0xf59e0b,
      1.5,
      0.8
    );
    root.add(galacticGravityArrow);

    const reticle = createSelectionReticle(3.1, spec.accentColor);
    root.add(reticle.group);

    const hitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(3.8, 12, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
    );
    hitProxy.userData.bodyId = id as CelestialBodyId;
    root.add(hitProxy);

    // PART B: Transit bridge kept as a lightweight hidden placeholder (confetti corridor removed)
    const transitBridge = new THREE.Group();
    transitBridge.name = `exotic-transit-bridge-${id}`;
    transitBridge.visible = false;
    const tmpC = new THREE.Color();

    // =========================================================================
    // PART C: FULL TON 618-SCALE DEEP-SPACE HERO STAGE ASSEMBLY
    // =========================================================================
    const heroRoot = new THREE.Group();
    heroRoot.name = `exotic-hero-${id}`;
    heroRoot.position.copy(stageSpec.stagePos);

    const heroCoreGroup = new THREE.Group();
    heroRoot.add(heroCoreGroup);

    // Dedicated local Hero PBR Light Rig so MeshPhysicalMaterial specular/clearcoat gleam accurately
    const heroFillLight = new THREE.PointLight(
      id === 'stephenson-218' ? 0xff7b42 : 0x7dd3fc,
      id === 'stephenson-218' ? 3.2 : 2.6,
      140,
      0.6
    );
    heroFillLight.position.set(16, 14, 22);
    heroRoot.add(heroFillLight);

    const heroHitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(id === 'stephenson-218' ? 16 : 14, 16, 16),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
    );
    heroHitProxy.userData.bodyId = id as CelestialBodyId;
    heroRoot.add(heroHitProxy);

    // Local Keplerian Binary / Outer Companion in Hero Stage
    const compPositions = sampleLocalCompanionOrbitPath(spec.companionOrbit, 128, 1.0);
    const compGeo = new THREE.BufferGeometry();
    compGeo.setAttribute('position', new THREE.BufferAttribute(compPositions, 3));
    const companionOrbitMaterial = new THREE.LineBasicMaterial({
      color: spec.companionOrbit.accentColor,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const companionOrbitLine = new THREE.LineLoop(compGeo, companionOrbitMaterial);
    companionOrbitLine.frustumCulled = false;
    heroRoot.add(companionOrbitLine);

    const companionGroup = new THREE.Group();
    const companionMesh = new THREE.Mesh(
      new THREE.SphereGeometry(spec.companionOrbit.sceneRadius, 36, 36),
      new THREE.MeshPhysicalMaterial({
        color: spec.companionOrbit.accentColor,
        emissive: spec.companionOrbit.accentColor,
        emissiveIntensity: id === 'stephenson-218' ? 0.38 : 0.92,
        roughness: id === 'stephenson-218' ? 0.42 : 0.24,
        metalness: 0.12,
        clearcoat: id === 'stephenson-218' ? 0.35 : 0.15,
      })
    );
    companionGroup.add(companionMesh);

    const compHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: spec.companionOrbit.accentColor,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    compHalo.scale.setScalar(spec.companionOrbit.sceneRadius * 3.8);
    companionGroup.add(compHalo);

    const companionVelocityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, 0),
      4.5,
      0x38bdf8,
      1.05,
      0.55
    );
    companionGroup.add(companionVelocityArrow);

    const companionGravityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 0, 0),
      3.8,
      0xfb7185,
      0.9,
      0.48
    );
    companionGroup.add(companionGravityArrow);
    heroRoot.add(companionGroup);

    let updateHeroSpecific: (
      ambientTime: number,
      dtSim: number,
      themeIntensity: number,
      pixelRatio: number,
      cameraWorldPos: THREE.Vector3,
      compLocalPos: THREE.Vector3
    ) => void;

    if (id === 'pulsar') {
      // -----------------------------------------------------------------------
      // CRAB PULSAR HERO:
      //  - Hyper-dense Crystalline Iron Crust PBR (`MeshPhysicalMaterial` + 3D Simplex Noise)
      //  - Dual-axis rotation: physical spin axis (spinTilt -> spinRotor) offset by 30° from magnetic dipole axis
      //  - Twin collimated relativistic radiation beams using 3D Simplex Noise + Dynamic Lighthouse Sweep
      //  - View-aligned Einstein Lensing + Dipole Loops + Volumetric PWN Equatorial Wind
      // -----------------------------------------------------------------------
      const spinAxisGroup = new THREE.Group();
      spinAxisGroup.rotation.z = THREE.MathUtils.degToRad(16);
      heroCoreGroup.add(spinAxisGroup);

      // Official NASA Chandra X-Ray Observatory 3D Crab Nebula (M1) shell (strictly inside hero view)
      const chandraShellMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uInnerColor: { value: new THREE.Color(0x38bdf8) },
          uMidColor: { value: new THREE.Color(0x818cf8) },
          uOuterColor: { value: new THREE.Color(0xf97316) },
          uOpacity: { value: 0.62 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vRad;
          void main() {
            vRad = length(position);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uInnerColor;
          uniform vec3 uMidColor;
          uniform vec3 uOuterColor;
          uniform float uOpacity;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vRad;
          void main() {
            float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
            float fresnel = pow(1.0 - ndv, 1.35);
            float t = smoothstep(0.14, 0.94, vRad);
            vec3 col = mix(uInnerColor, uMidColor, smoothstep(0.0, 0.45, t));
            col = mix(col, uOuterColor, smoothstep(0.42, 1.0, t));
            float a = (0.14 + 0.86 * fresnel) * uOpacity;
            gl_FragColor = vec4(col * (0.85 + 0.55 * fresnel) * a, clamp(a, 0.0, 0.92));
          }
        `,
      });
      void loadNormalizedGltfScene('/models/crab_nebula.glb').then((crabGroup) => {
        if (!crabGroup) return;
        crabGroup.name = 'chandra-crab-nebula-m1';
        crabGroup.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          m.material = chandraShellMat;
          m.renderOrder = 2;
        });
        crabGroup.scale.setScalar(29.0);
        crabGroup.rotation.set(0.28, -0.4, 0.14);
        heroCoreGroup.add(crabGroup);
      });

      // Spins around physical spin axis Ω
      const spinRotorGroup = new THREE.Group();
      spinAxisGroup.add(spinRotorGroup);

      // Magnetic dipole axis inclined by exactly 30° from the physical spin axis Ω
      const magneticDipoleGroup = new THREE.Group();
      magneticDipoleGroup.rotation.z = THREE.MathUtils.degToRad(30);
      spinRotorGroup.add(magneticDipoleGroup);

      const crustUniforms = {
        uTime: { value: 0 },
        uThemeIntensity: { value: 1.0 },
      };

      const crustMat = new THREE.MeshPhysicalMaterial({
        color: 0x3b82f6,
        metalness: 0.9,
        roughness: 0.22,
        clearcoat: 0.92,
        clearcoatRoughness: 0.14,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 1.15,
      });

      crustMat.onBeforeCompile = (shader) => {
        shader.uniforms.uCrustTime = crustUniforms.uTime;
        shader.uniforms.uCrustTheme = crustUniforms.uThemeIntensity;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vCrustLocal;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vCrustLocal = normalize(position);`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform float uCrustTime;
             uniform float uCrustTheme;
             varying vec3 vCrustLocal;
             ${GLSL_SIMPLEX_NOISE_3D}`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
             float latticeN = abs(snoise(vCrustLocal * 11.5));
             float fissureMask = smoothstep(0.02, 0.14, latticeN);
             roughnessFactor = clamp(mix(0.08, 0.36, fissureMask), 0.06, 0.45);`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             float cN1 = snoise(vCrustLocal * 9.5 + vec3(0.0, uCrustTime * 0.25, 0.0));
             float cFbm = fbm3(vCrustLocal * 16.0 - vec3(uCrustTime * 0.15));
             float crack = 1.0 - smoothstep(0.015, 0.12, abs(cN1));
             float polarCap = smoothstep(0.72, 0.97, abs(vCrustLocal.y));
             vec3 crystalline = mix(vec3(0.10, 0.45, 0.95), vec3(0.55, 0.92, 1.0), 0.5 + 0.5 * cFbm);
             vec3 stressGlow = vec3(0.85, 0.98, 1.0) * crack * 1.45;
             vec3 poleGlow = vec3(1.0, 0.99, 0.95) * polarCap * 2.4;
             totalEmissiveRadiance = (crystalline * 0.95 + stressGlow + poleGlow) * uCrustTheme;`
          );
      };

      const crustMesh = new THREE.Mesh(new THREE.SphereGeometry(1.65, 64, 64), crustMat);
      magneticDipoleGroup.add(crustMesh);

      // Polar magnetospheric flare sprites mounted at ±Y magnetic poles for lighthouse flash
      const northFlare = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softGlowTex,
          color: 0xe0f7ff,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      northFlare.position.set(0, 1.85, 0);
      northFlare.scale.set(6.5, 6.5, 1);
      magneticDipoleGroup.add(northFlare);

      const southFlare = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softGlowTex,
          color: 0xe0f7ff,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      southFlare.position.set(0, -1.85, 0);
      southFlare.scale.set(6.5, 6.5, 1);
      magneticDipoleGroup.add(southFlare);

      // View-aligned Einstein Gravitational Lensing Ring & Starlight Bending Halo
      const lensMat = createEinsteinLensingMaterial(
        14.0,
        1.78,
        new THREE.Color(0x38bdf8),
        new THREE.Color(0xa78bfa),
        true
      );
      const lensPlane = new THREE.Mesh(new THREE.PlaneGeometry(28, 28), lensMat);
      lensPlane.renderOrder = 1;
      heroCoreGroup.add(lensPlane);

      // Twin Collimated Relativistic Radiation Beams (3D Simplex Noise Plasma + Lighthouse Sweep)
      function createPulsarBeamMat(isInner: boolean): THREE.ShaderMaterial {
        return new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uThemeIntensity: { value: 1.0 },
            uSweepBoost: { value: 0.0 },
          },
          vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vViewDir;
            varying vec3 vLocalPos;
            void main() {
              vUv = uv;
              vLocalPos = position;
              vNormal = normalize(normalMatrix * normal);
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vViewDir = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uThemeIntensity;
            uniform float uSweepBoost;
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vViewDir;
            varying vec3 vLocalPos;

            ${GLSL_SIMPLEX_NOISE_3D}

            void main() {
              float along = clamp(vUv.y, 0.0, 1.0);
              float baseMelt = smoothstep(0.0, 0.075, along);
              float axial = pow(1.0 - along, ${isInner ? '1.10' : '1.52'});
              float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), ${isInner ? '1.25' : '2.15'});

              // Animated 3D Simplex Noise plasma column advecting outward at relativistic velocity
              vec3 noiseCoord = vec3(vLocalPos.x * 1.45, vLocalPos.y * 0.28 - uTime * 6.8, vLocalPos.z * 1.45);
              float nCoarse = fbm3(noiseCoord);
              float nFine = snoise(noiseCoord * 2.4 - vec3(0.0, uTime * 4.5, 0.0));
              float plasmaTex = clamp(0.62 + 0.42 * nCoarse + 0.24 * nFine, 0.15, 1.45);

              // Magnetospheric pulse filaments
              float wave = 0.78 + 0.22 * sin(along * 24.0 - uTime * 15.0 + nCoarse * 3.2);
              float lighthouseGain = 1.0 + uSweepBoost * 0.95;

              float alpha = axial * baseMelt * edge * plasmaTex * wave
                * ${isInner ? '0.82' : '0.38'} * lighthouseGain * uThemeIntensity;

              vec3 coreCyan = vec3(0.64, 0.96, 1.0);
              vec3 synchrotronViolet = vec3(0.58, 0.44, 1.0);
              vec3 col = mix(coreCyan, synchrotronViolet, smoothstep(0.12, 0.92, along));
              col = mix(col, vec3(1.0, 0.99, 0.96), clamp(uSweepBoost * (1.0 - along * 0.6) * 0.55, 0.0, 0.65));

              gl_FragColor = vec4(col * lighthouseGain, clamp(alpha, 0.0, 0.90));
            }
          `,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
      }

      const innerBeamMat = createPulsarBeamMat(true);
      const outerBeamMat = createPulsarBeamMat(false);
      // Taper slightly as the collimated beam exits the magnetosphere
      const innerBeamGeo = new THREE.CylinderGeometry(2.6, 0.28, 42, 40, 28, true);
      innerBeamGeo.translate(0, 21 + 1.4, 0);
      const outerBeamGeo = new THREE.CylinderGeometry(5.8, 0.62, 46, 40, 28, true);
      outerBeamGeo.translate(0, 23 + 1.2, 0);

      for (const s of [1, -1]) {
        const pole = new THREE.Group();
        if (s < 0) pole.rotation.z = Math.PI;
        const mIn = new THREE.Mesh(innerBeamGeo, innerBeamMat);
        const mOut = new THREE.Mesh(outerBeamGeo, outerBeamMat);
        mIn.frustumCulled = false;
        mOut.frustumCulled = false;
        mIn.renderOrder = 2;
        mOut.renderOrder = 2;
        pole.add(mIn, mOut);
        magneticDipoleGroup.add(pole);
      }

      // 8 Dipolar Magnetic Field Loops anchored to Magnetic Dipole Axis
      for (let k = 0; k < 8; k++) {
        const az = (k / 8) * Math.PI * 2;
        magneticDipoleGroup.add(
          buildDipolarFieldLoop(5.6, az, 0.068, k % 2 === 0 ? 0x38bdf8 : 0xa78bfa)
        );
      }

      // 640 Relativistic Synchrotron Beam Particles shooting out of magnetic poles
      const beamPCount = 640;
      const bpDummy = new Float32Array(beamPCount * 3);
      const bpSeed = new Float32Array(beamPCount);
      const bpSign = new Float32Array(beamPCount);
      const bpAng = new Float32Array(beamPCount);
      const bpRad = new Float32Array(beamPCount);
      for (let i = 0; i < beamPCount; i++) {
        bpSeed[i] = hash1(i * 2.19 + 1.7);
        bpSign[i] = i % 2 === 0 ? 1.0 : -1.0;
        bpAng[i] = hash1(i * 5.71) * Math.PI * 2;
        bpRad[i] = 0.16 + Math.sqrt(hash1(i * 3.83)) * 0.92;
      }
      const bpGeo = new THREE.BufferGeometry();
      bpGeo.setAttribute('position', new THREE.BufferAttribute(bpDummy, 3));
      bpGeo.setAttribute('aSeed', new THREE.BufferAttribute(bpSeed, 1));
      bpGeo.setAttribute('aSign', new THREE.BufferAttribute(bpSign, 1));
      bpGeo.setAttribute('aAng', new THREE.BufferAttribute(bpAng, 1));
      bpGeo.setAttribute('aRad', new THREE.BufferAttribute(bpRad, 1));
      const bpMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uPixelRatio: { value: 1.0 },
          uSweepBoost: { value: 0.0 },
        },
        vertexShader: `
          attribute float aSeed;
          attribute float aSign;
          attribute float aAng;
          attribute float aRad;
          uniform float uTime;
          uniform float uPixelRatio;
          varying float vPhase;
          varying float vAlpha;
          void main() {
            float phase = fract(aSeed + uTime * 0.78);
            vPhase = phase;
            float dist = 1.65 + phase * 42.0;
            float spread = (0.22 + phase * 2.35) * aRad;
            float helix = aAng + phase * 7.5 - uTime * 3.4;
            vec3 pos = vec3(cos(helix) * spread, aSign * dist, sin(helix) * spread);
            vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mvPos;
            gl_PointSize = clamp((10.5 - phase * 5.2) * uPixelRatio / max(1.0, -mvPos.z * 0.055), 1.4, 9.5);
            vAlpha = smoothstep(0.0, 0.08, phase) * pow(1.0 - phase, 1.35);
          }
        `,
        fragmentShader: `
          uniform float uIntensity;
          uniform float uSweepBoost;
          varying float vPhase;
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - vec2(0.5);
            float r2 = dot(c, c);
            if (r2 > 0.25) discard;
            float soft = exp(-r2 * 16.0);
            vec3 col = mix(vec3(0.68, 0.96, 1.0), vec3(0.68, 0.42, 1.0), vPhase);
            gl_FragColor = vec4(col * (1.0 + uSweepBoost * 0.65), soft * vAlpha * 0.85 * uIntensity);
          }
        `,
      });
      const beamParticles = new THREE.Points(bpGeo, bpMat);
      beamParticles.frustumCulled = false;
      magneticDipoleGroup.add(beamParticles);

      // Equatorial Pulsar Wind Nebula Volumetric Ring Shader (smooth Fresnel radial envelope, no hard torus edges)
      const pwnShaderMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
        },
        vertexShader: `
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec3 vLocalPos;
          ${GLSL_SIMPLEX_NOISE_3D}
          void main() {
            float r = length(vLocalPos.xz);
            float env = exp(-pow((r - 6.4) / 2.2, 2.0));
            float ang = atan(vLocalPos.z, vLocalPos.x);
            float fil = 0.5 + 0.5 * fbm3(vec3(cos(ang) * 2.5, r * 0.4 - uTime * 0.8, sin(ang) * 2.5));
            float alpha = env * fil * 0.32 * uIntensity;
            vec3 col = mix(vec3(0.32, 0.84, 1.0), vec3(0.64, 0.42, 0.98), clamp((r - 4.2) / 5.5, 0.0, 1.0));
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.52));
          }
        `,
      });
      const pwnDiskGeo = new THREE.RingGeometry(3.4, 11.8, 96, 12);
      pwnDiskGeo.rotateX(-Math.PI / 2);
      const pwnDisk = new THREE.Mesh(pwnDiskGeo, pwnShaderMat);
      spinAxisGroup.add(pwnDisk);

      const windCount = 720;
      const windPos = new Float32Array(windCount * 3);
      for (let i = 0; i < windCount; i++) {
        const a = hash1(i * 1.71) * Math.PI * 2;
        const r = 3.2 + Math.pow(hash1(i * 3.11), 0.72) * 10.2;
        windPos[i * 3] = Math.cos(a) * r;
        windPos[i * 3 + 1] = (hash1(i * 5.23) - 0.5) * 1.5;
        windPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const windGeo = new THREE.BufferGeometry();
      windGeo.setAttribute('position', new THREE.BufferAttribute(windPos, 3));
      const windPoints = new THREE.Points(
        windGeo,
        new THREE.PointsMaterial({
          size: 0.48,
          map: softGlowTex,
          color: 0xa78bfa,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      spinAxisGroup.add(windPoints);

      // Synchrotron Pulsar Wind Nebula (PWN) Wisps / Inner Shock Arcs (Chandra X-ray style)
      const pwnWispMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
        },
        vertexShader: `
          varying vec3 vLocalPos;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vLocalPos = position;
            vNormal = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec3 vLocalPos;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          ${GLSL_SIMPLEX_NOISE_3D}
          void main() {
            float r = length(vLocalPos.xz);
            float ang = atan(vLocalPos.z, vLocalPos.x);
            float wisp = 0.5 + 0.5 * fbm3(vec3(cos(ang) * 3.2, r * 0.6 - uTime * 0.45, sin(ang) * 3.2));
            float rings = pow(0.5 + 0.5 * sin(r * 3.4 - uTime * 1.8 + wisp * 2.5), 2.5);
            float env = exp(-pow((r - 8.2) / 3.4, 2.0));
            float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.65);
            vec3 col = mix(vec3(0.28, 0.88, 1.0), vec3(0.68, 0.48, 1.0), clamp((r - 5.0) / 7.5, 0.0, 1.0));
            float alpha = env * rings * wisp * edge * 0.46 * uIntensity;
            gl_FragColor = vec4(col * 1.35, clamp(alpha, 0.0, 0.68));
          }
        `,
      });
      const pwnWispGeo = new THREE.RingGeometry(4.2, 14.5, 96, 12);
      pwnWispGeo.rotateX(-Math.PI / 2);
      const pwnWispTop = new THREE.Mesh(pwnWispGeo, pwnWispMat);
      pwnWispTop.position.y = 1.65;
      const pwnWispBot = new THREE.Mesh(pwnWispGeo, pwnWispMat);
      pwnWispBot.position.y = -1.65;
      spinAxisGroup.add(pwnWispTop, pwnWispBot);

      updateHeroSpecific = (ambientTime, dtSim, themeIntensity, pixelRatio, cameraWorldPos) => {
        crustUniforms.uTime.value = ambientTime;
        crustUniforms.uThemeIntensity.value = themeIntensity;
        pwnWispMat.uniforms.uTime.value = ambientTime;
        pwnWispMat.uniforms.uIntensity.value = themeIntensity;

        // Spin around physical axis Ω while magnetic axis stays locked at 30° offset
        const sweepRate = dtSim > 0 ? 4.8 : 0.65;
        spinRotorGroup.rotation.y += sweepRate * (dtSim > 0 ? Math.min(0.05, dtSim) : 0.016);

        // Compute dynamic lighthouse sweep alignment between magnetic pole vector and camera vector
        magneticDipoleGroup.getWorldQuaternion(_tmpQuat);
        _magPoleWorld.set(0, 1, 0).applyQuaternion(_tmpQuat).normalize();
        heroCoreGroup.getWorldPosition(_heroCenterWorld);
        _toCamWorld.subVectors(cameraWorldPos, _heroCenterWorld).normalize();
        const beamAlign = Math.abs(_magPoleWorld.dot(_toCamWorld));
        const sweepBoost = Math.pow(beamAlign, 2.2);

        innerBeamMat.uniforms.uTime.value = ambientTime;
        innerBeamMat.uniforms.uThemeIntensity.value = themeIntensity;
        innerBeamMat.uniforms.uSweepBoost.value = sweepBoost;

        outerBeamMat.uniforms.uTime.value = ambientTime;
        outerBeamMat.uniforms.uThemeIntensity.value = themeIntensity;
        outerBeamMat.uniforms.uSweepBoost.value = sweepBoost;

        bpMat.uniforms.uTime.value = ambientTime;
        bpMat.uniforms.uIntensity.value = themeIntensity;
        bpMat.uniforms.uPixelRatio.value = pixelRatio;
        bpMat.uniforms.uSweepBoost.value = sweepBoost;

        const flareScale = 6.2 + sweepBoost * 7.5;
        northFlare.scale.set(flareScale, flareScale, 1);
        southFlare.scale.set(flareScale, flareScale, 1);
        (northFlare.material as THREE.SpriteMaterial).opacity = 0.5 + sweepBoost * 0.42;
        (southFlare.material as THREE.SpriteMaterial).opacity = 0.5 + sweepBoost * 0.42;

        pwnShaderMat.uniforms.uTime.value = ambientTime;
        pwnShaderMat.uniforms.uIntensity.value = themeIntensity;

        const edgeTilt = orientBillboardTowardCamera(lensPlane, heroCoreGroup, cameraWorldPos);
        lensMat.uniforms.uTime.value = ambientTime;
        lensMat.uniforms.uIntensity.value = themeIntensity;
        lensMat.uniforms.uEdgeTilt.value = edgeTilt;

        windPoints.rotation.y += 1.15 * (dtSim > 0 ? Math.min(0.05, dtSim) : 0.008);
      };
    } else if (id === 'neutron-star') {
      // -----------------------------------------------------------------------
      // NEUTRON STAR HERO (Scorpius X-1):
      //  - PBR Crystalline Neutron Crust (`MeshPhysicalMaterial` + 3D Simplex Noise starquakes)
      //  - Einstein Lensing + 3D Simplex Noise Doppler Beaming Disk + 900 Particles + Jets + Roche Stream
      // -----------------------------------------------------------------------
      const nsGroup = new THREE.Group();
      nsGroup.rotation.set(0.14, 0, -0.2);
      heroCoreGroup.add(nsGroup);

      const coreUniforms = {
        uTime: { value: 0 },
        uThemeIntensity: { value: 1.0 },
      };

      const coreMat = new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        metalness: 0.88,
        roughness: 0.2,
        clearcoat: 0.9,
        clearcoatRoughness: 0.15,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 1.25,
      });

      coreMat.onBeforeCompile = (shader) => {
        shader.uniforms.uNsTime = coreUniforms.uTime;
        shader.uniforms.uNsTheme = coreUniforms.uThemeIntensity;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vNsLocal;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vNsLocal = normalize(position);`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform float uNsTime;
             uniform float uNsTheme;
             varying vec3 vNsLocal;
             ${GLSL_SIMPLEX_NOISE_3D}`
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
             float quakeN = snoise(vNsLocal * 8.5 + vec3(uNsTime * 0.35, -uNsTime * 0.22, 0.0));
             float fissure = 1.0 - smoothstep(0.02, 0.12, abs(quakeN));
             float magmaFbm = 0.5 + 0.5 * fbm3(vNsLocal * 14.0 - vec3(uNsTime * 0.12));
             vec3 surfaceGlow = mix(vec3(0.28, 0.78, 1.0), vec3(0.88, 0.98, 1.0), magmaFbm * 0.72);
             totalEmissiveRadiance = (surfaceGlow * 1.15 + vec3(1.0, 0.95, 0.98) * fissure * 1.8) * uNsTheme;`
          );
      };

      const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(1.45, 64, 64), coreMat);
      nsGroup.add(coreSphere);

      // General-Relativistic Einstein Lensing Ring + Background Starlight Arcs
      const lensMat = createEinsteinLensingMaterial(
        17.0,
        1.72,
        new THREE.Color(0x22d3ee),
        new THREE.Color(0xf472b6),
        true
      );
      const lensPlane = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), lensMat);
      lensPlane.renderOrder = 1;
      heroCoreGroup.add(lensPlane);

      // Keplerian 3D Simplex Noise + Relativistic Doppler Beaming Accretion Disk
      const diskMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uLocalCamPos: { value: new THREE.Vector3(0, 12, 40) },
        },
        vertexShader: `
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          uniform vec3 uLocalCamPos;
          varying vec3 vLocalPos;

          ${GLSL_SIMPLEX_NOISE_3D}

          void main() {
            float r = length(vLocalPos.xz);
            float t = clamp((r - 2.5) / 13.8, 0.0, 1.0);
            if (r < 2.45 || r > 16.4) discard;

            float angle = atan(vLocalPos.z, vLocalPos.x);
            float omega = 2.4 / pow(max(0.18, t + 0.14), 1.35);
            float sheared = angle - uTime * omega * 0.65;

            vec3 pSpiral = vec3(cos(sheared) * (1.2 + r * 0.24), r * 0.42 - uTime * 0.32, sin(sheared) * (1.2 + r * 0.24));
            float spiralA = 0.5 + 0.5 * fbm3(pSpiral);
            float spiralB = 0.5 + 0.5 * snoise(pSpiral * 2.15 + vec3(0.0, uTime * 0.4, 0.0));
            float density = smoothstep(0.0, 0.09, t) * pow(1.0 - t, 1.35);
            float plasma = density * (0.48 + 0.72 * spiralA * 0.65 + 0.48 * spiralB);

            vec3 tanVel = normalize(vec3(-vLocalPos.z, 0.0, vLocalPos.x));
            vec3 toCam = normalize(uLocalCamPos - vLocalPos);
            float beta = 0.48 * (1.0 - t * 0.7);
            float gamma = inversesqrt(max(0.12, 1.0 - beta * beta));
            float cosTheta = clamp(dot(tanVel, toCam), -1.0, 1.0);
            float dopplerD = 1.0 / (gamma * (1.0 - beta * cosTheta));
            float boost = clamp(pow(dopplerD, 3.2), 0.18, 3.8);

            vec3 hot = vec3(0.84, 0.98, 1.0);
            vec3 mid = vec3(0.96, 0.45, 0.78);
            vec3 outer = vec3(0.98, 0.55, 0.18);
            vec3 baseCol = mix(hot, mix(mid, outer, smoothstep(0.28, 0.92, t)), smoothstep(0.05, 0.85, t));

            float shiftFrac = clamp((dopplerD - 1.0) * 1.15, -1.0, 1.0);
            vec3 shifted = mix(baseCol, vec3(0.72, 0.96, 1.0), max(0.0, shiftFrac) * 0.56);
            shifted = mix(shifted, vec3(0.98, 0.26, 0.10), max(0.0, -shiftFrac) * 0.60);

            float innerMelt = smoothstep(2.45, 3.1, r);
            float alpha = (plasma * 0.84 * innerMelt) * (0.48 + 0.52 * boost) * uIntensity;
            gl_FragColor = vec4(shifted * (0.82 + boost * 0.44), clamp(alpha, 0.0, 0.92));
          }
        `,
      });
      const diskGeo = new THREE.RingGeometry(2.45, 16.2, 160, 32);
      diskGeo.rotateX(-Math.PI / 2);
      const diskMesh = new THREE.Mesh(diskGeo, diskMat);
      diskMesh.renderOrder = 2;
      nsGroup.add(diskMesh);

      // 900 Orbiting Relativistic Accretion Plasma Particles
      const npCount = 900;
      const npDummy = new Float32Array(npCount * 3);
      const npRadius = new Float32Array(npCount);
      const npAngle = new Float32Array(npCount);
      const npHeight = new Float32Array(npCount);
      const npSpeed = new Float32Array(npCount);
      const npColor = new Float32Array(npCount * 3);
      for (let i = 0; i < npCount; i++) {
        const t = Math.pow(hash1(i * 1.43), 1.4);
        const r = 2.7 + t * 13.4;
        npRadius[i] = r;
        npAngle[i] = hash1(i * 3.19 + 4.1) * Math.PI * 2;
        npHeight[i] = (hash1(i * 5.01) - 0.5) * (0.25 + t * 1.3);
        npSpeed[i] = 3.8 / Math.pow(r * 0.35, 1.35);
        if (t < 0.25) tmpC.setRGB(0.75, 0.96, 1.0);
        else if (t < 0.62) tmpC.setRGB(0.96, 0.52, 0.82);
        else tmpC.setRGB(0.98, 0.62, 0.24);
        npColor[i * 3] = tmpC.r;
        npColor[i * 3 + 1] = tmpC.g;
        npColor[i * 3 + 2] = tmpC.b;
      }
      const npGeo = new THREE.BufferGeometry();
      npGeo.setAttribute('position', new THREE.BufferAttribute(npDummy, 3));
      npGeo.setAttribute('aRadius', new THREE.BufferAttribute(npRadius, 1));
      npGeo.setAttribute('aAngle', new THREE.BufferAttribute(npAngle, 1));
      npGeo.setAttribute('aHeight', new THREE.BufferAttribute(npHeight, 1));
      npGeo.setAttribute('aSpeed', new THREE.BufferAttribute(npSpeed, 1));
      npGeo.setAttribute('aColor', new THREE.BufferAttribute(npColor, 3));
      const npMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uPixelRatio: { value: 1.0 },
        },
        vertexShader: `
          attribute float aRadius;
          attribute float aAngle;
          attribute float aHeight;
          attribute float aSpeed;
          attribute vec3 aColor;
          uniform float uTime;
          uniform float uPixelRatio;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            float ang = aAngle + uTime * aSpeed;
            vec3 pos = vec3(cos(ang) * aRadius, aHeight, sin(ang) * aRadius);
            vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mvPos;
            gl_PointSize = clamp((10.0 + 70.0 / max(2.0, aRadius)) * uPixelRatio / max(1.0, -mvPos.z * 0.05), 1.4, 8.5);
            vColor = aColor;
            vAlpha = 0.55 + 0.35 * sin(uTime * 3.0 + aAngle * 4.0);
          }
        `,
        fragmentShader: `
          uniform float uIntensity;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - vec2(0.5);
            float r2 = dot(c, c);
            if (r2 > 0.25) discard;
            float soft = exp(-r2 * 16.0);
            gl_FragColor = vec4(vColor, soft * vAlpha * 0.78 * uIntensity);
          }
        `,
      });
      const diskParticles = new THREE.Points(npGeo, npMat);
      diskParticles.frustumCulled = false;
      nsGroup.add(diskParticles);

      // Twin X-Ray Polar Jets with 3D Simplex Noise & Smooth Fresnel Edge Attenuation
      const fluxGeo = new THREE.CylinderGeometry(2.1, 0.25, 28, 32, 20, true);
      fluxGeo.translate(0, 14 + 1.2, 0);
      const fluxMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            vUv = uv;
            vLocalPos = position;
            vNormal = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          ${GLSL_SIMPLEX_NOISE_3D}
          void main() {
            float along = clamp(vUv.y, 0.0, 1.0);
            float baseMelt = smoothstep(0.0, 0.08, along);
            float tipFade = pow(1.0 - along, 1.5);
            float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.75);
            float plasma = 0.65 + 0.35 * fbm3(vec3(vLocalPos.x * 1.3, vLocalPos.y * 0.32 - uTime * 5.2, vLocalPos.z * 1.3));
            vec3 col = mix(vec3(0.55, 0.95, 1.0), vec3(0.28, 0.68, 1.0), along);
            float alpha = baseMelt * tipFade * edge * plasma * 0.45 * uIntensity;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
          }
        `,
      });
      const northFlux = new THREE.Mesh(fluxGeo, fluxMat);
      const southFlux = new THREE.Mesh(fluxGeo, fluxMat);
      southFlux.rotation.z = Math.PI;
      nsGroup.add(northFlux, southFlux);

      // Dynamic Volumetric Glowing Roche-Lobe Tidal Accretion Stream Ribbon + Disk Impact Hotspot
      const streamSegments = 52;
      const streamVertCount = (streamSegments + 1) * 2;
      const streamPositions = new Float32Array(streamVertCount * 3);
      const streamUvs = new Float32Array(streamVertCount * 2);
      const streamIndices: number[] = [];
      for (let i = 0; i <= streamSegments; i++) {
        const u = i / streamSegments;
        streamUvs[i * 4] = u;
        streamUvs[i * 4 + 1] = 0;
        streamUvs[i * 4 + 2] = u;
        streamUvs[i * 4 + 3] = 1;
        if (i < streamSegments) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          streamIndices.push(a, c, b, b, c, d);
        }
      }
      const streamGeo = new THREE.BufferGeometry();
      streamGeo.setAttribute('position', new THREE.BufferAttribute(streamPositions, 3));
      streamGeo.setAttribute('uv', new THREE.BufferAttribute(streamUvs, 2));
      streamGeo.setIndex(streamIndices);

      const streamMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uIntensity;
          varying vec2 vUv;
          ${GLSL_SIMPLEX_NOISE_3D}
          void main() {
            float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
            float edge = pow(across, 1.8);
            float ends = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
            float flow = 0.5 + 0.5 * fbm3(vec3(vUv.x * 8.0 - uTime * 2.8, vUv.y * 3.0, uTime * 0.4));
            vec3 donorCol = vec3(1.0, 0.54, 0.18);
            vec3 impactCol = vec3(0.75, 0.96, 1.0);
            vec3 col = mix(donorCol, impactCol, smoothstep(0.45, 0.98, vUv.x));
            float alpha = edge * ends * (0.45 + 0.75 * flow) * 0.88 * uIntensity;
            gl_FragColor = vec4(col * (1.25 + 0.55 * vUv.x), clamp(alpha, 0.0, 0.94));
          }
        `,
      });
      const streamRibbon = new THREE.Mesh(streamGeo, streamMat);
      streamRibbon.frustumCulled = false;
      heroRoot.add(streamRibbon);

      const impactHotspot = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softGlowTex,
          color: 0xe0f7ff,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      impactHotspot.scale.set(5.8, 5.8, 1);
      heroRoot.add(impactHotspot);

      updateHeroSpecific = (ambientTime, dtSim, themeIntensity, pixelRatio, cameraWorldPos, compLocalPos) => {
        coreUniforms.uTime.value = ambientTime;
        coreUniforms.uThemeIntensity.value = themeIntensity;
        coreSphere.rotation.y += (dtSim > 0 ? 3.5 : 0.45) * (dtSim > 0 ? Math.min(0.05, dtSim) : 0.016);

        const edgeTilt = orientBillboardTowardCamera(lensPlane, heroCoreGroup, cameraWorldPos);
        lensMat.uniforms.uTime.value = ambientTime;
        lensMat.uniforms.uIntensity.value = themeIntensity;
        lensMat.uniforms.uEdgeTilt.value = edgeTilt;

        _localCam.copy(cameraWorldPos);
        nsGroup.worldToLocal(_localCam);
        diskMat.uniforms.uTime.value = ambientTime;
        diskMat.uniforms.uIntensity.value = themeIntensity;
        diskMat.uniforms.uLocalCamPos.value.copy(_localCam);

        fluxMat.uniforms.uTime.value = ambientTime;
        fluxMat.uniforms.uIntensity.value = themeIntensity;

        npMat.uniforms.uTime.value = ambientTime;
        npMat.uniforms.uIntensity.value = themeIntensity;
        npMat.uniforms.uPixelRatio.value = pixelRatio;

        streamMat.uniforms.uTime.value = ambientTime;
        streamMat.uniforms.uIntensity.value = themeIntensity;

        // Curved tidal gas ribbon from V818 Sco Donor Companion into outer disk rim hotspot
        _streamP0.copy(compLocalPos);
        _streamP2.copy(compLocalPos).normalize().multiplyScalar(11.4);
        _streamP1.copy(_streamP0).lerp(_streamP2, 0.48);
        _streamP1.x += -compLocalPos.z * 0.32;
        _streamP1.z += compLocalPos.x * 0.32;
        impactHotspot.position.copy(_streamP2);
        const hsPulse = 5.0 + Math.sin(ambientTime * 6.5) * 0.9;
        impactHotspot.scale.set(hsPulse, hsPulse, 1);

        for (let i = 0; i <= streamSegments; i++) {
          const t = i / streamSegments;
          const omt = 1 - t;
          _streamPt
            .copy(_streamP0)
            .multiplyScalar(omt * omt)
            .addScaledVector(_streamP1, 2 * omt * t)
            .addScaledVector(_streamP2, t * t);
          const halfW = 0.28 + Math.sin(t * Math.PI) * 0.38;
          const vIdx = i * 6;
          streamPositions[vIdx] = _streamPt.x;
          streamPositions[vIdx + 1] = _streamPt.y - halfW;
          streamPositions[vIdx + 2] = _streamPt.z;
          streamPositions[vIdx + 3] = _streamPt.x;
          streamPositions[vIdx + 4] = _streamPt.y + halfW;
          streamPositions[vIdx + 5] = _streamPt.z;
        }
        streamGeo.attributes.position.needsUpdate = true;
      };
    } else {
      // -----------------------------------------------------------------------
      // STEPHENSON 2-18 HERO:
      //  - ~1,840 (+310 / −360) R_sun Red Supergiant (Siebert et al., doi:10.48550/arXiv.2609.31362; spectrum-fit estimate)
      //  - Analytical finite-difference perturbed normals + HDR convective upwellings
      //  - Volumetric BackSide H-alpha chromosphere & multi-shell silicate dust wind
      // -----------------------------------------------------------------------
      const rsgMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uThemeIntensity: { value: 1.0 },
        },
        vertexShader: `
          uniform float uTime;
          varying vec3 vNormal;
          varying vec3 vLocal;
          varying vec3 vViewPos;
          ${GLSL_SIMPLEX_NOISE_3D}
          ${GLSL_VORONOI_3D}

          float evalBoil(vec3 dir) {
            vec2 vor = voronoi3(dir * 3.1 + vec3(uTime * 0.06, -uTime * 0.04, uTime * 0.05));
            float cellDome = smoothstep(0.0, 0.32, vor.y) * (1.0 - vor.x * 0.45);
            float f = fbm3(dir * 3.4 + vec3(uTime * 0.12, -uTime * 0.09, 0.0));
            return cellDome * 0.62 + f * 0.28;
          }

          void main() {
            vLocal = normalize(position);
            float h0 = evalBoil(vLocal);
            vec3 displaced = position + normal * h0 * 0.72;

            // Perturb normal via tangent finite differences so boiling cells have genuine 3D relief
            vec3 upRef = abs(vLocal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
            vec3 tanU = normalize(cross(upRef, vLocal));
            vec3 tanV = cross(vLocal, tanU);
            float eps = 0.025;
            float hx = evalBoil(normalize(vLocal + tanU * eps));
            float hy = evalBoil(normalize(vLocal + tanV * eps));
            vec3 perturbedN = normalize(normal - tanU * ((hx - h0) / eps) * 0.06 - tanV * ((hy - h0) / eps) * 0.06);

            vNormal = normalize(normalMatrix * perturbedN);
            vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
            vViewPos = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uThemeIntensity;
          varying vec3 vNormal;
          varying vec3 vLocal;
          varying vec3 vViewPos;
          ${GLSL_SIMPLEX_NOISE_3D}
          ${GLSL_VORONOI_3D}
          void main() {
            vec3 N = normalize(vNormal);
            vec3 V = normalize(vViewPos);
            float ndv = max(0.0, dot(N, V));

            vec2 vor = voronoi3(vLocal * 3.1 + vec3(uTime * 0.06, -uTime * 0.04, uTime * 0.05));
            float macroCell = smoothstep(0.03, 0.30, vor.y);
            float fineCell = 0.5 + 0.5 * fbm3(vLocal * 8.5 - vec3(uTime * 0.18));
            float granule = clamp(macroCell * 0.72 + fineCell * 0.34, 0.0, 1.0);

            vec3 coolConvectiveLane = vec3(0.18, 0.015, 0.015);
            vec3 photosphere = vec3(0.92, 0.20, 0.06);
            vec3 hotUpwelling = vec3(1.0, 0.78, 0.34);
            vec3 base = mix(coolConvectiveLane, photosphere, smoothstep(0.08, 0.62, granule));
            base = mix(base, hotUpwelling, smoothstep(0.66, 0.96, granule));

            // Realistic red supergiant limb darkening + HDR hot cell emission
            float limb = pow(ndv, 0.52);
            float hdrBoost = 1.05 + smoothstep(0.75, 0.98, granule) * 0.55;
            vec3 col = base * (0.36 + 0.88 * limb) * hdrBoost * uThemeIntensity;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      const photosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(8.4, 84, 84), rsgMat);
      heroCoreGroup.add(photosphereMesh);

      // Smooth BackSide radial-decay chromosphere (zero hard shell rim)
      const chromosphereMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uThemeIntensity: { value: 1.0 },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vLocal;
          void main() {
            vLocal = normalize(position);
            vNormal = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uThemeIntensity;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vLocal;
          ${GLSL_SIMPLEX_NOISE_3D}
          void main() {
            float ndv = dot(normalize(vNormal), normalize(vViewPos));
            float radial = clamp(-ndv * 2.1, 0.0, 1.0);
            float wisp = 0.72 + 0.32 * fbm3(vLocal * 4.8 + vec3(uTime * 0.16, -uTime * 0.1, 0.0));
            float env = pow(radial, 2.35) * wisp;
            vec3 col = mix(vec3(0.95, 0.25, 0.14), vec3(1.0, 0.68, 0.28), radial);
            gl_FragColor = vec4(col * 1.22 * uThemeIntensity, clamp(env * 0.65, 0.0, 0.84));
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      });
      const chromosphereShell = new THREE.Mesh(new THREE.SphereGeometry(11.6, 48, 48), chromosphereMat);
      heroCoreGroup.add(chromosphereShell);

      // 950 Outflowing Supergiant Silicate Stellar-Wind Dust Particles
      const dustCount = 950;
      const dustDummy = new Float32Array(dustCount * 3);
      const dustSeed = new Float32Array(dustCount);
      const dustDir = new Float32Array(dustCount * 3);
      const dustCol = new Float32Array(dustCount * 3);
      for (let i = 0; i < dustCount; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / dustCount);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        dustSeed[i] = hash1(i * 4.31);
        const dx = Math.sin(phi) * Math.cos(theta);
        const dy = Math.cos(phi) * 0.78;
        const dz = Math.sin(phi) * Math.sin(theta);
        dustDir[i * 3] = dx;
        dustDir[i * 3 + 1] = dy;
        dustDir[i * 3 + 2] = dz;
        const warmRoll = hash1(i * 6.17);
        tmpC.setRGB(0.98, 0.34 + warmRoll * 0.34, 0.16 + warmRoll * 0.18);
        dustCol[i * 3] = tmpC.r;
        dustCol[i * 3 + 1] = tmpC.g;
        dustCol[i * 3 + 2] = tmpC.b;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dustDummy, 3));
      dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
      dustGeo.setAttribute('aDir', new THREE.BufferAttribute(dustDir, 3));
      dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));

      const dustMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 1.0 },
          uPixelRatio: { value: 1.0 },
        },
        vertexShader: `
          attribute float aSeed;
          attribute vec3 aDir;
          attribute vec3 aColor;
          uniform float uTime;
          uniform float uPixelRatio;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            float phase = fract(aSeed + uTime * 0.06);
            float r = 9.2 + phase * 14.5;
            vec3 pos = aDir * r;
            vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mvPos;
            gl_PointSize = clamp((10.0 - phase * 4.0) * uPixelRatio / max(1.0, -mvPos.z * 0.045), 1.4, 9.5);
            vColor = aColor;
            vAlpha = smoothstep(0.0, 0.18, phase) * pow(1.0 - phase, 1.35);
          }
        `,
        fragmentShader: `
          uniform float uIntensity;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - vec2(0.5);
            float r2 = dot(c, c);
            if (r2 > 0.25) discard;
            float soft = exp(-r2 * 14.0);
            gl_FragColor = vec4(vColor, soft * vAlpha * 0.62 * uIntensity);
          }
        `,
      });
      const dustHalo = new THREE.Points(dustGeo, dustMat);
      dustHalo.frustumCulled = false;
      heroCoreGroup.add(dustHalo);

      updateHeroSpecific = (ambientTime, dtSim, themeIntensity, pixelRatio) => {
        rsgMat.uniforms.uTime.value = ambientTime;
        rsgMat.uniforms.uThemeIntensity.value = themeIntensity;
        chromosphereMat.uniforms.uTime.value = ambientTime;
        chromosphereMat.uniforms.uThemeIntensity.value = themeIntensity;
        dustMat.uniforms.uTime.value = ambientTime;
        dustMat.uniforms.uIntensity.value = themeIntensity;
        dustMat.uniforms.uPixelRatio.value = pixelRatio;

        const spin = dtSim > 0 ? Math.min(0.05, dtSim) * 0.12 : 0.002;
        photosphereMesh.rotation.y += spin;
        dustHalo.rotation.y -= spin * 0.35;
      };
    }

    let visualCompanionDays = 0;
    let companionInitialized = false;

    const update: ExoticBodyAssembly['update'] = (
      simDays,
      galacticTimeMyr,
      dtSim,
      speedDays,
      ambientTime,
      themeIntensity,
      pixelRatio,
      cameraWorldPos,
      orbitsVis,
      vectorsVis,
      isHighlighted,
      isSelected,
      isHeroActive,
      rawDt
    ) => {
      // 1. J2000-anchored Galactocentric motion in Milky Way
      const galState = computeExoticGalacticMotionState(id, galacticTimeMyr);
      const galAhead = computeExoticGalacticMotionState(id, galacticTimeMyr + 0.08);
      root.position.set(galState.sceneX, galState.sceneY, galState.sceneZ);

      beaconRing.rotation.y = ambientTime * 0.6;
      orbitLine.visible = orbitsVis;
      orbitMaterial.opacity = THREE.MathUtils.damp(
        orbitMaterial.opacity,
        isSelected ? 0.92 : isHighlighted ? 0.72 : 0.34,
        10,
        rawDt
      );
      updateKeplerianOrbitPulse(
        orbitMaterial,
        ambientTime,
        isSelected ? 1.0 : isHighlighted ? 0.55 : 0.1
      );

      galacticVelocityArrow.visible = vectorsVis;
      galacticGravityArrow.visible = vectorsVis;
      if (vectorsVis) {
        _galAhead.set(galAhead.sceneX, galAhead.sceneY, galAhead.sceneZ);
        _galVel.subVectors(_galAhead, root.position);
        if (_galVel.lengthSq() > 1e-8) {
          _galVel.normalize();
          galacticVelocityArrow.setDirection(_galVel);
        }
        _galGrav.copy(root.position).negate();
        if (_galGrav.lengthSq() > 1e-8) {
          _galGrav.normalize();
          galacticGravityArrow.setDirection(_galGrav);
        }
      }

      const reticleMat = reticle.ring.material as THREE.LineBasicMaterial;
      const ticksMat = reticle.ticks.material as THREE.LineBasicMaterial;
      reticleMat.opacity = THREE.MathUtils.damp(
        reticleMat.opacity,
        isSelected ? 0.92 : isHighlighted ? 0.58 : 0.0,
        10,
        rawDt
      );
      ticksMat.opacity = reticleMat.opacity * 0.85;
      if (reticleMat.opacity > 0.02) {
        reticle.group.rotation.y += rawDt * 0.65;
      }

      // 2. Local Two-Body Keplerian Companion State in Hero Stage
      if (!companionInitialized) {
        companionInitialized = true;
        visualCompanionDays = simDays;
      } else if (dtSim > 0) {
        const maxVisualStep =
          spec.companionOrbit.orbitalPeriodDays < 5
            ? Math.min(speedDays * dtSim, spec.companionOrbit.orbitalPeriodDays * 0.055 * 60 * dtSim)
            : speedDays * dtSim;
        visualCompanionDays += maxVisualStep;
      } else {
        visualCompanionDays = simDays;
      }

      const compPhysState = computeLocalCompanionState(spec.companionOrbit, simDays);
      const compVisualState = computeLocalCompanionState(spec.companionOrbit, visualCompanionDays);
      const compVisualAhead = computeLocalCompanionState(
        spec.companionOrbit,
        visualCompanionDays + Math.min(0.02, spec.companionOrbit.orbitalPeriodDays * 0.015)
      );

      if (isHeroActive || heroRoot.visible) {
        const showComp = spec.hasConfirmedCompanion;
        companionGroup.visible = showComp;
        companionGroup.position.set(
          compVisualState.localX,
          compVisualState.localY,
          compVisualState.localZ
        );
        companionOrbitLine.visible = showComp && orbitsVis;
        companionOrbitMaterial.opacity = showComp
          ? THREE.MathUtils.damp(
              companionOrbitMaterial.opacity,
              isSelected || isHighlighted ? 0.85 : 0.55,
              10,
              rawDt
            )
          : 0;

        companionVelocityArrow.visible = showComp && vectorsVis;
        companionGravityArrow.visible = showComp && vectorsVis;
        if (showComp && vectorsVis) {
          _compAhead.set(compVisualAhead.localX, compVisualAhead.localY, compVisualAhead.localZ);
          _compVel.subVectors(_compAhead, companionGroup.position);
          if (_compVel.lengthSq() > 1e-8) {
            _compVel.normalize();
            companionVelocityArrow.setDirection(_compVel);
          }
          _compGrav.copy(companionGroup.position).negate();
          if (_compGrav.lengthSq() > 1e-8) {
            _compGrav.normalize();
            companionGravityArrow.setDirection(_compGrav);
          }
        }

        updateHeroSpecific(
          ambientTime,
          dtSim,
          themeIntensity,
          pixelRatio,
          cameraWorldPos,
          companionGroup.position
        );
      }

      return {
        xLy: galState.xLy,
        yLy: galState.yLy,
        zLy: galState.zLy,
        sceneX: galState.sceneX,
        sceneY: galState.sceneY,
        sceneZ: galState.sceneZ,
        galacticRadiusLy: galState.radiusLy,
        galacticVelocityKmS: galState.velocityKmS,
        companionDistanceAU: compPhysState.distanceAU,
        companionVelocityKmS: compPhysState.velocityKmS,
        companionLocalX: compVisualState.localX,
        companionLocalY: compVisualState.localY,
        companionLocalZ: compVisualState.localZ,
        companionTrueAnomalyDeg: compPhysState.trueAnomalyDeg,
      };
    };

    assemblies[id] = {
      id,
      spec,
      root,
      coreGroup,
      orbitLine,
      orbitMaterial,
      baseOrbitColor,
      galacticVelocityArrow,
      galacticGravityArrow,
      selectionGroup: reticle.group,
      selectionRing: reticle.ring,
      selectionTicks: reticle.ticks,
      hitProxy,
      heroRoot,
      heroCoreGroup,
      heroHitProxy,
      transitBridge,
      companionOrbitLine,
      companionOrbitMaterial,
      companionGroup,
      companionMesh,
      companionVelocityArrow,
      companionGravityArrow,
      update,
    };
  }

  return assemblies;
}
