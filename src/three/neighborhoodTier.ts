import * as THREE from 'three';
import { OBLIQUITY_J2000_RAD, radecToVec3 } from '../astronomy/coords';
import { NAKED_EYE_MAG_LIMIT, STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { HygCatalogObject, loadHygBrightCatalog } from '../astronomy/hygCache';
import { buildRealGasCloudAssemblies, GasCloudsBuildResult } from './gasCloudModels';
import { stellarAudio } from './stellarAudio';
import {
  buildStellarNeighborhoodAssemblies,
  NeighborhoodControlsState,
  StellarBodyAssembly,
} from './stellarModels';
import { SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD } from './solarSkyBridge';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import {
  attachOrbitArcLengthAttribute,
  createKeplerianOrbitMaterial,
  KeplerianOrbitMaterial,
  updateKeplerianOrbitPulse,
} from './orbitPulseShader';

export const NEIGHBORHOOD_SCALE_RINGS_LY = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000] as const;
export const CLUSTER_CAPTURE_RADIUS_LY = 1.65;
export const CLUSTER_ESCAPE_RADIUS_LY = 2.45;

export const NEIGHBORHOOD_OVERVIEW_CAM_POS = new THREE.Vector3(9.5, 8.5, 16.5);
export const NEIGHBORHOOD_OVERVIEW_TARGET = new THREE.Vector3(0, 0, 0);

// Bright J2000 stars strictly for the optional decorative backdrop toggle
const HYG_BRIGHT_ANCHORS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.7525, -16.7161, -1.46, 0.0],
  [6.3992, -52.6957, -0.74, 0.15],
  [14.6601, -60.8351, -0.01, 0.71],
  [14.2610, 19.1824, -0.05, 1.23],
  [18.6156, 38.7837, 0.03, 0.0],
  [5.2782, 45.998, 0.08, 0.8],
  [5.2423, -8.2016, 0.13, -0.03],
  [7.6550, 5.225, 0.34, 0.42],
  [5.9195, 7.4071, 0.42, 1.85],
  [1.6286, -57.2368, 0.46, -0.16],
  [14.0637, -60.373, 0.61, -0.23],
  [19.8464, 8.8683, 0.76, 0.22],
  [12.4433, -63.0991, 0.77, -0.24],
  [4.5987, 16.5093, 0.86, 1.54],
  [16.4901, -26.432, 0.96, 1.83],
  [13.4199, -11.1613, 0.97, -0.23],
  [7.7553, 28.0262, 1.14, 1.0],
  [22.9608, -29.6222, 1.16, 0.09],
  [20.6905, 45.2803, 1.25, 0.09],
  [12.7953, -59.6888, 1.25, -0.23],
  [10.1395, 11.9672, 1.35, -0.11],
  [6.9771, -28.9721, 1.5, -0.21],
  [7.5767, 31.8883, 1.58, 0.03],
  [17.5601, -37.1038, 1.62, -0.22],
  [5.4189, 6.3497, 1.64, -0.22],
  [5.4382, 28.6074, 1.65, -0.13],
  [5.6036, -1.2019, 1.69, -0.18],
  [22.1372, -46.961, 1.74, -0.13],
  [12.9005, 55.9598, 1.77, -0.02],
  [11.0621, 61.751, 1.79, 1.07],
  [2.5303, 89.2641, 1.98, 0.6],
];

export interface NeighborhoodStageHandles {
  root: THREE.Group;
  scaleRingsGroup: THREE.Group;
  decorativeBackdropPoints: THREE.Points;
  gasClouds: GasCloudsBuildResult;
  waypointGroup: THREE.Group;
  sharedSphereGeometry: THREE.SphereGeometry;
  assemblies: StellarBodyAssembly[];
  byId: Record<string, StellarBodyAssembly>;
  interactables: THREE.Object3D[];
  localInteractables: THREE.Object3D[];
  gasCloudInteractables: THREE.Object3D[];
  setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => THREE.Vector3;
  clearWaypoint: () => void;
  setLightsEnabled: (enabled: boolean) => void;
  getRecommendedFocusDistance: (id: string) => number;
  getLocalMemberWorldPos: (stellarId: string, localBodyId: string, out: THREE.Vector3) => boolean;
  getLocalMemberFocusDistance: (stellarId: string, localBodyId: string) => number;
  update: (
    dtSim: number,
    rawDt: number,
    ambientTime: number,
    localCameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    selectedStellarId: string | null,
    hoveredStellarId: string | null,
    visibilityGain?: number,
    hoveredCloudId?: string | null,
    selectedLocalBodyId?: string | null,
    hoveredLocalBodyId?: string | null,
    solarCamDistSun?: number,
    reducedMotion?: boolean
  ) => void;
  dispose: () => void;
}

export function createNeighborhoodStage(): NeighborhoodStageHandles {
  const root = new THREE.Group();
  root.name = 'stellar-neighborhood-stage';
  // Align ICRS Equatorial coordinates into Solar Ecliptic scene axes (zero rotation snap across zoom handoff)
  root.rotation.x = -OBLIQUITY_J2000_RAD;
  root.visible = false;

  // Calibrated subtle scene lights scoped exclusively to full Tier 2 mode.
  // Kept hidden while previewed inside Solar mode so Three.js never recompiles all Solar PBR shaders on zoom-out.
  const keyLight = new THREE.DirectionalLight(0xfff4ea, 0.9);
  keyLight.position.set(120, 180, 90);
  keyLight.visible = false;
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
  rimLight.position.set(-140, -60, -120);
  rimLight.visible = false;
  const fillLight = new THREE.AmbientLight(0x1e293b, 0.35);
  fillLight.visible = false;
  root.add(keyLight, rimLight, fillLight);

  // Crisp Equatorial Distance Scale Rings with subtle light-year axis labels
  const scaleRingsGroup = new THREE.Group();
  scaleRingsGroup.name = 'neighborhood-scale-rings';
  scaleRingsGroup.visible = true;
  root.add(scaleRingsGroup);

  const ringDisposables: Array<{ dispose: () => void }> = [];

  const createRingDistanceSprite = (radius: number, isMajor: boolean): THREE.Sprite | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${isMajor ? '600' : '500'} 22px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isMajor ? 'rgba(125, 211, 252, 0.78)' : 'rgba(148, 163, 184, 0.60)';
    ctx.fillText(`${radius.toLocaleString('en-US')} ly`, canvas.width * 0.5, canvas.height * 0.5);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      opacity: isMajor ? 0.72 : 0.48,
    });
    const sprite = new THREE.Sprite(mat);
    const h = Math.max(0.24, radius * 0.048);
    sprite.scale.set(h * (canvas.width / canvas.height), h, 1);
    sprite.position.set(radius, h * 0.35, 0);
    ringDisposables.push(tex, mat);
    return sprite;
  };

  const animatedRingMats: Array<{ mat: KeplerianOrbitMaterial; isMajor: boolean }> = [];
  NEIGHBORHOOD_SCALE_RINGS_LY.forEach((radius, idx) => {
    const segs = radius >= 250 ? 160 : radius >= 10 ? 112 : 96;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    attachOrbitArcLengthAttribute(geo, true);
    const isMajor =
      radius === 1 || radius === 5 || radius === 10 || radius === 100 || radius === 1000;
    const mat = createKeplerianOrbitMaterial({
      color: isMajor ? 0x38bdf8 : 0x64748b,
      opacity: isMajor ? 0.24 : 0.13,
      flowSpeed: Math.max(0.016, 0.052 - idx * 0.0038),
      pulseSpeed: Math.max(0.032, 0.088 - idx * 0.0055),
      phaseOffset: idx * 0.17,
      depthFade: 0.22,
      depthWrite: false,
    });
    const loop = new THREE.LineLoop(geo, mat);
    scaleRingsGroup.add(loop);
    animatedRingMats.push({ mat, isMajor });
    ringDisposables.push(geo, mat);

    const label = createRingDistanceSprite(radius, isMajor);
    if (label) {
      scaleRingsGroup.add(label);
    }
  });

  // Sol Origin Equatorial Crosshairs (±1000 ly axes along ICRS +X Vernal Equinox and -Z RA=6h)
  const crossGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-1000, 0, 0),
    new THREE.Vector3(1000, 0, 0),
    new THREE.Vector3(0, 0, -1000),
    new THREE.Vector3(0, 0, 1000),
    new THREE.Vector3(0, -180, 0),
    new THREE.Vector3(0, 180, 0),
  ]);
  const crossMat = new THREE.LineBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const crossLines = new THREE.LineSegments(crossGeo, crossMat);
  scaleRingsGroup.add(crossLines);
  ringDisposables.push(crossGeo, crossMat);

  // Real, scientifically mapped interstellar molecular & ionized gas clouds (ICRS J2000)
  const gasClouds = buildRealGasCloudAssemblies();
  root.add(gasClouds.root);

  // Optional Faint Decorative HYG Bright-Star Backdrop
  let disposed = false;
  const maxBackdropStars = 5000;
  const bgPos = new Float32Array(maxBackdropStars * 3);
  const bgCol = new Float32Array(maxBackdropStars * 3);
  const activeCount = HYG_BRIGHT_ANCHORS.length;

  const writeStar = (slot: number, raH: number, decD: number, mag: number) => {
    const v = radecToVec3(raH, decD, 2400);
    bgPos[slot * 3] = v.x;
    bgPos[slot * 3 + 1] = v.y;
    bgPos[slot * 3 + 2] = v.z;
    const lum = Math.max(0.12, Math.min(0.65, 0.52 - mag * 0.07));
    bgCol[slot * 3] = lum * 0.85;
    bgCol[slot * 3 + 1] = lum * 0.92;
    bgCol[slot * 3 + 2] = lum;
  };

  for (let i = 0; i < HYG_BRIGHT_ANCHORS.length; i++) {
    const [ra, dec, mag] = HYG_BRIGHT_ANCHORS[i];
    writeStar(i, ra, dec, mag);
  }

  const bgGeo = new THREE.BufferGeometry();
  const bgPosAttr = new THREE.BufferAttribute(bgPos, 3);
  const bgColAttr = new THREE.BufferAttribute(bgCol, 3);
  bgGeo.setAttribute('position', bgPosAttr);
  bgGeo.setAttribute('color', bgColAttr);
  bgGeo.setDrawRange(0, activeCount);

  const bgSpriteTex = createSoftGlowSpriteTexture(32, 2.2);
  const bgMat = new THREE.PointsMaterial({
    size: 3.4,
    sizeAttenuation: false,
    map: bgSpriteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.52,
    alphaTest: 0.01,
    depthWrite: false,
  });
  const decorativeBackdropPoints = new THREE.Points(bgGeo, bgMat);
  decorativeBackdropPoints.name = 'hyg-decorative-backdrop';
  decorativeBackdropPoints.visible = false;
  decorativeBackdropPoints.frustumCulled = false;
  root.add(decorativeBackdropPoints);

  // Persistent 3D World-Space Orion-Spur & Galactic-Disk Field Stars (18,000 stars in 1 GPU draw call).
  // Uses a progressive `aRevealTier` attribute so zooming OUT smoothly *increases* star density
  // from ~3,200 crisp local stars up to 18,000 deep Orion-Spur / galactic-arm pinpoints.
  const fieldStarCount = 18_000;
  const fsPos = new Float32Array(fieldStarCount * 3);
  const fsCol = new Float32Array(fieldStarCount * 3);
  const fsSize = new Float32Array(fieldStarCount);
  const fsBright = new Float32Array(fieldStarCount);
  const fsKind = new Float32Array(fieldStarCount); // 0=MS, 1=O/B supergiant, 2=K/M giant, 3=binary, 4=white dwarf
  const fsPhase = new Float32Array(fieldStarCount);
  const fsReveal = new Float32Array(fieldStarCount); // 0=always visible close-up, 1=revealed at wide zoom-out

  {
    let seed = 0x71b3e9a5;
    const rng = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // 18 realistic 3D open-cluster / OB-association pockets across local & wider Orion Spur
    const pockets: Array<{ x: number; y: number; z: number; spread: number; young: boolean; tier: number }> = [];
    for (let p = 0; p < 18; p++) {
      const dist = p < 8
        ? 68 + Math.pow(rng(), 0.7) * 720
        : 520 + Math.pow(rng(), 0.65) * 3200;
      const theta = rng() * Math.PI * 2;
      const yOff = (rng() - 0.5) * (dist > 600 ? 280 : 140);
      pockets.push({
        x: Math.cos(theta) * dist,
        y: yOff,
        z: Math.sin(theta) * dist,
        spread: 16 + rng() * (dist > 600 ? 85 : 38),
        young: rng() < 0.72,
        tier: p < 8 ? 0.08 + rng() * 0.35 : 0.42 + rng() * 0.48,
      });
    }

    // Authentic natural Planckian blackbody tints (white-hot center blends outward into subtle B-V wing)
    const pickRgb = (specRoll: number): [number, number, number] => {
      if (specRoll < 0.08) return [0.70, 0.85, 1.0];      // O/B sapphire blue-white
      if (specRoll < 0.25) return [0.86, 0.93, 1.0];      // A crisp ice-white
      if (specRoll < 0.54) return [0.97, 0.98, 1.0];      // F pure white
      if (specRoll < 0.77) return [1.0, 0.96, 0.89];      // G solar warm ivory
      if (specRoll < 0.91) return [1.0, 0.88, 0.72];      // K subtle champagne-gold
      return [1.0, 0.76, 0.57];                           // M warm pale amber-apricot
    };

    for (let i = 0; i < fieldStarCount; i++) {
      const frac = i / fieldStarCount;
      // Tier 0 (0..0.18): crisp nearby/mid field always visible (~3,240 stars)
      // Tier 1 (0.18..0.55): mid Orion-Spur disk stars revealed as camera pulls out (~6,660 stars)
      // Tier 2 (0.55..1.00): dense outer galactic-disk & neighboring arm stars (~8,100 stars)
      const isTier0 = frac < 0.18;
      const isTier1 = frac >= 0.18 && frac < 0.55;
      const inPocket = rng() < 0.13;

      let x = 0;
      let y = 0;
      let z = 0;
      let specRoll = rng();
      let revealTier = 0;

      if (inPocket) {
        const pk = pockets[Math.floor(rng() * pockets.length)];
        const u1 = Math.max(1e-5, rng());
        const u2 = rng();
        const g1 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        const u3 = Math.max(1e-5, rng());
        const u4 = rng();
        const g2 = Math.sqrt(-2 * Math.log(u3)) * Math.cos(2 * Math.PI * u4);
        const g3 = Math.sqrt(-2 * Math.log(u3)) * Math.sin(2 * Math.PI * u4);
        x = pk.x + g1 * pk.spread * 0.45;
        y = pk.y + g2 * pk.spread * 0.38;
        z = pk.z + g3 * pk.spread * 0.45;
        specRoll = pk.young ? rng() * 0.34 : 0.45 + rng() * 0.55;
        revealTier = Math.min(0.96, Math.max(0.0, pk.tier + (rng() - 0.5) * 0.18));
      } else {
        const minR = isTier0 ? 15.5 : isTier1 ? 42 : 120;
        const maxR = isTier0 ? 1850 : isTier1 ? 3400 : 5400;
        const expPow = isTier0 ? 0.68 : isTier1 ? 0.62 : 0.55;
        const logR = Math.log(minR) + Math.pow(rng(), expPow) * (Math.log(maxR) - Math.log(minR));
        const r = Math.exp(logR);

        // Add subtle Orion-Spur / neighboring spiral-arm density clustering in deep zoom-out tiers
        let phi = rng() * Math.PI * 2;
        if (!isTier0 && rng() < 0.44) {
          const armBase = rng() < 0.5 ? 0.62 : Math.PI + 0.62;
          const spiralTwist = Math.log(Math.max(40, r) / 40) * 0.42;
          phi = armBase + spiralTwist + (rng() + rng() - 1.0) * 0.78;
        }
        const u = rng() * 2 - 1;
        const sq = Math.sqrt(Math.max(0, 1 - u * u));
        // Natural galactic thin/thick disk flattening beyond ~110 ly (isotropic inside Local Bubble)
        const thinness = isTier0 ? 0.32 : isTier1 ? 0.24 : 0.18;
        const diskFlat = r > 110
          ? THREE.MathUtils.lerp(1.0, thinness, Math.min(1, (r - 110) / 900))
          : 1.0;
        x = sq * Math.cos(phi) * r;
        y = u * r * diskFlat;
        z = sq * Math.sin(phi) * r;

        revealTier = isTier0
          ? rng() * 0.16
          : isTier1
            ? 0.16 + rng() * 0.40
            : 0.50 + rng() * 0.48;
      }

      fsPos[i * 3] = x;
      fsPos[i * 3 + 1] = y;
      fsPos[i * 3 + 2] = z;

      const [cr, cg, cb] = pickRgb(specRoll);
      fsCol[i * 3] = cr;
      fsCol[i * 3 + 1] = cg;
      fsCol[i * 3 + 2] = cb;

      // Steep Salpeter-like luminosity spread: ultra-crisp faint pinpoints + rare luminous giants
      const lumPow = isTier0 ? 4.0 : isTier1 ? 4.5 : 4.9;
      const lumRoll = Math.pow(rng(), lumPow);
      const tierSizeScale = isTier0 ? 1.0 : isTier1 ? 0.88 : 0.78;
      fsSize[i] = (1.15 + lumRoll * 11.2) * tierSizeScale;
      fsBright[i] = (isTier0 ? 0.26 : isTier1 ? 0.21 : 0.17) + lumRoll * 1.18;
      fsPhase[i] = rng() * Math.PI * 2;
      fsReveal[i] = revealTier;

      if (specRoll < 0.12 && lumRoll > 0.22) {
        fsKind[i] = 1.0; // O/B blue supergiant with sapphire reflection halo + first Airy ring
      } else if (specRoll > 0.80 && lumRoll > 0.20) {
        fsKind[i] = 2.0; // Evolved K/M warm giant with gentle pulsation
      } else if (lumRoll > 0.36 && rng() < 0.18) {
        fsKind[i] = 3.0; // Tight contrasting visual binary pair
        fsSize[i] = Math.max(fsSize[i], 6.4);
      } else if (specRoll < 0.22 && lumRoll < 0.08 && rng() < 0.14) {
        fsKind[i] = 4.0; // Ultra-tight diamond white dwarf pinpoint
      } else {
        fsKind[i] = 0.0;
      }
    }
  }

  const fieldStarsGeo = new THREE.BufferGeometry();
  fieldStarsGeo.setAttribute('position', new THREE.BufferAttribute(fsPos, 3));
  fieldStarsGeo.setAttribute('aColor', new THREE.BufferAttribute(fsCol, 3));
  fieldStarsGeo.setAttribute('aSize', new THREE.BufferAttribute(fsSize, 1));
  fieldStarsGeo.setAttribute('aBright', new THREE.BufferAttribute(fsBright, 1));
  fieldStarsGeo.setAttribute('aKind', new THREE.BufferAttribute(fsKind, 1));
  fieldStarsGeo.setAttribute('aPhase', new THREE.BufferAttribute(fsPhase, 1));
  fieldStarsGeo.setAttribute('aRevealTier', new THREE.BufferAttribute(fsReveal, 1));

  const fieldStarsMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uZoomReveal: { value: 0.22 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBright;
      attribute float aKind;
      attribute float aPhase;
      attribute float aRevealTier;

      uniform float uTime;
      uniform float uGain;
      uniform float uZoomReveal;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPhase;
      varying float vFlare;
      varying float vChroma;

      void main() {
        // Progressive zoom-out reveal: smoothly fades in deeper tiers as user zooms out
        float tierMask = smoothstep(aRevealTier - 0.06, aRevealTier + 0.16, uZoomReveal);
        if (tierMask <= 0.002) {
          vAlpha = 0.0;
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(0.5, -mv.z);

        // Extended far cutoff so zooming out NEVER thins out the surrounding starfield
        float nearFade = smoothstep(2.5, 11.5, d);
        float farFade = smoothstep(8200.0, 4400.0, d);
        float distScale = clamp(96.0 / pow(d, 0.54), 0.36, 2.30);

        // Asynchronous multi-harmonic scintillation across all stars
        float speed = 0.65 + fract(sin(aPhase * 12.9898) * 43758.5453) * 1.65;
        float w1 = sin(uTime * speed + aPhase);
        float w2 = sin(uTime * speed * 1.61803 + aPhase * 2.41);
        float w3 = sin(uTime * speed * 0.47 + aPhase * 0.83);
        float wave = 0.52 * w1 + 0.30 * w2 + 0.18 * w3;
        float amp = (aKind > 1.5 && aKind < 2.5) ? 0.24 : 0.15;
        float glint = pow(max(0.0, 0.5 + 0.5 * sin(uTime * speed * 0.79 + aPhase * 3.71)), 8.0)
                      * smoothstep(0.30, 1.15, aBright) * 0.38;
        float pulse = clamp(1.0 + wave * amp + glint, 0.68, 1.54);

        float kindScale = aKind > 3.5 ? 0.82 : (aKind > 2.5 ? 1.24 : (aKind > 0.5 ? 1.18 : 0.92));
        float sizeBreath = 0.94 + 0.06 * pulse + glint * 0.18;
        // Subtle zoom exposure lift keeps distant galactic disk stars crisp & legible when pulled far back
        float zoomBoost = mix(1.0, 1.24, uZoomReveal);
        float computedSize = aSize * kindScale * distScale * sizeBreath * uPixelRatio * 0.46;
        gl_PointSize = clamp(computedSize, 0.9, 13.8);

        // Delicate rotated 4-point telescopic spider diffraction spikes on bright stars & glints
        vFlare = clamp(smoothstep(3.4, 8.6, computedSize / max(1.0, uPixelRatio)) + glint * 0.85, 0.0, 1.18);
        vChroma = wave * 0.09;
        vColor = aColor;
        vAlpha = aBright * nearFade * farFade * tierMask * pulse * zoomBoost * uGain;
        vKind = aKind;
        vPhase = aPhase;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPhase;
      varying float vFlare;
      varying float vChroma;

      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;
        float edge = smoothstep(1.0, 0.38, d);
        float r2 = d * d;

        vec3 tint = vColor * vec3(1.0 + vChroma * 0.40, 1.0, 1.0 - vChroma * 0.40);
        vec3 col = tint;
        float lum = 0.0;

        if (vKind > 3.5) {
          // Class 4: Compact diamond white dwarf (razor-tight Airy core + micro cross)
          float core = exp(-r2 * 96.0);
          float wing = pow(1.0 + r2 * 28.0, -2.3) * 0.24 * edge;
          float microCross = (exp(-abs(uv.x) * 68.0) + exp(-abs(uv.y) * 68.0)) * exp(-d * 6.5) * 0.18;
          lum = core + wing + microCross;
          col = mix(vec3(0.76, 0.90, 1.0), vec3(1.0), clamp(core * 0.90, 0.0, 0.98));
        } else if (vKind > 2.5) {
          // Class 3: Resolved contrasting visual binary pair (primary + secondary)
          vec2 sep = vec2(cos(vPhase), sin(vPhase)) * 0.16;
          float d1 = length((uv - sep) * 2.0);
          float d2 = length((uv + sep) * 2.0);
          float p = exp(-d1 * d1 * 76.0) + pow(1.0 + d1 * d1 * 18.0, -2.1) * 0.24;
          float s = (exp(-d2 * d2 * 92.0) + pow(1.0 + d2 * d2 * 22.0, -2.2) * 0.18) * 0.66;
          vec3 comp = tint.r > tint.b ? vec3(0.74, 0.89, 1.0) : vec3(1.0, 0.87, 0.70);
          lum = (p + s) * edge;
          col = mix(mix(tint, vec3(1.0), clamp(p * 0.80, 0.0, 0.96)), comp, s / max(1e-4, p + s));
        } else if (vKind > 1.5) {
          // Class 2: Evolved K/M giant (incandescent ivory core + smooth warm Moffat chromospheric aura)
          float core = exp(-r2 * 64.0);
          float moffat = pow(1.0 + r2 * 11.0, -1.95) * 0.36 * edge;
          lum = core + moffat;
          vec3 limbCol = tint * vec3(1.04, 0.88, 0.74);
          col = mix(limbCol, vec3(1.0, 0.98, 0.93), clamp(core * 0.88, 0.0, 0.97));
        } else if (vKind > 0.5) {
          // Class 1: Hot O/B blue supergiant (white-hot core + Moffat sapphire halo + crisp 1st Airy ring)
          float core = exp(-r2 * 72.0);
          float moffat = pow(1.0 + r2 * 12.5, -2.0) * 0.32 * edge;
          float airyRing = exp(-pow((d - 0.33) * 19.0, 2.0)) * 0.085 * edge;
          lum = core + moffat + airyRing;
          vec3 sapphire = mix(tint, vec3(0.68, 0.85, 1.0), 0.36);
          col = mix(sapphire, vec3(1.0), clamp(core * 0.90, 0.0, 0.98));
        } else {
          // Class 0: Precision Main-Sequence Airy + Moffat pinpoint (zero hard round edges)
          float core = exp(-r2 * 78.0);
          float moffat = pow(1.0 + r2 * 16.0, -2.15) * 0.22 * edge;
          lum = core + moffat;
          col = mix(tint, vec3(1.0), clamp(core * 0.84, 0.0, 0.96));
        }

        // Precision 4-point telescopic spider diffraction spikes with subtle secondary diagonals
        if (vFlare > 0.02) {
          float ang = (vPhase - 3.14159) * 0.06;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
          float ax = abs(ruv.x) * 2.0;
          float ay = abs(ruv.y) * 2.0;
          float spikeH = exp(-ay * 52.0) * exp(-ax * 3.4);
          float spikeV = exp(-ax * 52.0) * exp(-ay * 3.4);
          float diag = (exp(-abs(ruv.x - ruv.y) * 66.0) + exp(-abs(ruv.x + ruv.y) * 66.0)) * exp(-d * 5.6) * 0.16;
          float spikes = (spikeH + spikeV + diag) * 0.38 * vFlare * edge;
          lum += spikes;
          col = mix(col, vec3(1.0), clamp(spikes * 0.72, 0.0, 0.82));
        }

        float a = lum * vAlpha;
        if (a <= 0.003) discard;
        gl_FragColor = vec4(col * a, clamp(a, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const fieldStarsPoints = new THREE.Points(fieldStarsGeo, fieldStarsMat);
  fieldStarsPoints.name = 'orion-spur-3d-field-stars';
  fieldStarsPoints.frustumCulled = false;
  fieldStarsPoints.renderOrder = -3;
  root.add(fieldStarsPoints);

  void (async () => {
    try {
      const rows = await loadHygBrightCatalog();
      if (!Array.isArray(rows) || disposed) return;
      const count = Math.min(maxBackdropStars, rows.length);
      for (let i = 0; i < count; i++) {
        const r = rows[i];
        if (Array.isArray(r)) {
          writeStar(i, r[0] ?? 0, r[1] ?? 0, r[2] ?? 5.5);
        } else if (r && typeof r === 'object') {
          const obj = r as HygCatalogObject;
          writeStar(i, obj.raHours ?? obj.ra ?? 0, obj.decDeg ?? obj.dec ?? 0, obj.mag ?? 5.5);
        }
      }
      bgPosAttr.needsUpdate = true;
      bgColAttr.needsUpdate = true;
      bgGeo.setDrawRange(0, count);
    } catch {
      // Keep built-in HYG anchors cleanly
    }
  })();

  // Coordinate-Jump Custom Waypoint Marker
  const waypointGroup = new THREE.Group();
  waypointGroup.visible = false;
  root.add(waypointGroup);

  const wpPts: THREE.Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    wpPts.push(new THREE.Vector3(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9));
  }
  const wpRingGeo = new THREE.BufferGeometry().setFromPoints(wpPts);
  const wpRingMat = new THREE.LineBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const wpRing = new THREE.LineLoop(wpRingGeo, wpRingMat);
  const wpRing2 = new THREE.LineLoop(wpRingGeo, wpRingMat);
  wpRing2.rotation.x = Math.PI * 0.5;
  waypointGroup.add(wpRing, wpRing2);

  // Build all 13 catalog entries / 15 bodies sharing ONE unit SphereGeometry
  const { sharedSphereGeometry, assemblies, byId } = buildStellarNeighborhoodAssemblies({
    onFlareBurst: (_id, intensity) => {
      stellarAudio.playFlareCrackle(intensity);
    },
    onPulsarSweep: (kind, strength) => {
      stellarAudio.playPulsarTick(kind, strength);
    },
  });

  const interactables: THREE.Object3D[] = [];
  const localInteractables: THREE.Object3D[] = [];
  for (const asm of assemblies) {
    root.add(asm.root);
    interactables.push(asm.hitProxy);
    for (const obj of asm.localInteractables) {
      localInteractables.push(obj);
    }
  }

  const getRecommendedFocusDistance = (id: string): number => {
    const entry = STELLAR_CATALOG_BY_ID[id];
    if (!entry) return 1.85;
    if (id === 'sol') return 1.55;
    if (id === 'betelgeuse') return 1.95;
    if (id === 'proxima-centauri' || id === 'trappist-1' || id === 'sirius' || id === 'luhman-16') return 1.65;
    if (id === 'vela-pulsar' || id === 'geminga') return 1.85;
    if (id === 'barnards-star') return 1.85;
    return 1.55;
  };

  const getLocalMemberWorldPos = (
    stellarId: string,
    localBodyId: string,
    out: THREE.Vector3
  ): boolean => {
    const asm = byId[stellarId];
    const lm = asm?.localMembers[localBodyId];
    if (!lm) return false;
    lm.mesh.getWorldPosition(out);
    return true;
  };

  const getLocalMemberFocusDistance = (stellarId: string, localBodyId: string): number => {
    const asm = byId[stellarId];
    const lm = asm?.localMembers[localBodyId];
    return lm ? lm.focusDistance : 0.45;
  };

  const waypointWorldPos = new THREE.Vector3();

  return {
    root,
    scaleRingsGroup,
    decorativeBackdropPoints,
    gasClouds,
    waypointGroup,
    sharedSphereGeometry,
    assemblies,
    byId,
    interactables,
    localInteractables,
    gasCloudInteractables: gasClouds.interactables,
    setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => {
      const coords = radecToVec3(raHours, decDeg, distanceLy);
      waypointGroup.position.set(coords.x, coords.y, coords.z);
      waypointGroup.visible = true;
      root.updateMatrixWorld(true);
      return waypointGroup.getWorldPosition(waypointWorldPos).clone();
    },
    clearWaypoint: () => {
      waypointGroup.visible = false;
    },
    setLightsEnabled: (enabled: boolean) => {
      if (keyLight.visible !== enabled) {
        keyLight.visible = enabled;
        rimLight.visible = enabled;
        fillLight.visible = enabled;
      }
    },
    getRecommendedFocusDistance,
    getLocalMemberWorldPos,
    getLocalMemberFocusDistance,
    update: (
      dtSim,
      rawDt,
      ambientTime,
      localCameraPos,
      controls,
      selectedStellarId,
      hoveredStellarId,
      visibilityGain = 1.0,
      hoveredCloudId = null,
      selectedLocalBodyId = null,
      hoveredLocalBodyId = null,
      solarCamDistSun = undefined,
      reducedMotion = false
    ) => {
      scaleRingsGroup.visible =
        solarCamDistSun === undefined && controls.showScaleRings && visibilityGain > 0.15;
      if (scaleRingsGroup.visible) {
        for (let i = 0; i < animatedRingMats.length; i++) {
          const entry = animatedRingMats[i];
          entry.mat.uniforms.uFade.value = visibilityGain;
          updateKeplerianOrbitPulse(
            entry.mat,
            ambientTime,
            entry.isMajor ? 0.42 : 0.16,
            reducedMotion
          );
        }
      }
      decorativeBackdropPoints.visible =
        solarCamDistSun === undefined && controls.decorativeBackdrop && visibilityGain > 0.25;
      // Persistent 3D Orion-Spur field stars stay anchored in true 3D light-year space,
      // progressively revealing deeper galactic-disk star tiers as the user zooms OUT.
      const camDistLy = localCameraPos.length();
      const zoomReveal =
        solarCamDistSun === undefined
          ? 0.20 + THREE.MathUtils.smoothstep(camDistLy, 18, 620) * 0.80
          : 0.14 + THREE.MathUtils.smoothstep(solarCamDistSun, 260, SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD) * 0.42;
      const fieldGain =
        solarCamDistSun === undefined
          ? visibilityGain * (0.86 + THREE.MathUtils.smoothstep(camDistLy, 30, 520) * 0.28)
          : THREE.MathUtils.smoothstep(solarCamDistSun, 240, 620) * visibilityGain * 0.76;
      fieldStarsPoints.visible = fieldGain > 0.005;
      if (fieldStarsPoints.visible) {
        fieldStarsMat.uniforms.uTime.value = ambientTime;
        fieldStarsMat.uniforms.uGain.value = fieldGain;
        fieldStarsMat.uniforms.uZoomReveal.value = zoomReveal;
        fieldStarsMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2.0);
      }
      // Keep volumetric interstellar gas clouds exclusively in 1:1 Neighborhood space (they are gated past 14 ly anyway)
      const cloudGain = solarCamDistSun === undefined ? visibilityGain : 0;
      gasClouds.root.visible = controls.showGasClouds && cloudGain > 0.005;
      if (gasClouds.root.visible) {
        gasClouds.update(ambientTime, localCameraPos, controls, cloudGain, hoveredCloudId);
      }
      if (waypointGroup.visible) {
        waypointGroup.rotation.y += rawDt * 0.9;
      }

      for (const asm of assemblies) {
        // In 500x-scaled outer Solar preview, keep assemblies <= 90 ly (<= 45,000 units) for sharp depth precision;
        // bright distant anchors like Betelgeuse are already rendered at exact J2000 RA/Dec by DistantStarField.
        if (solarCamDistSun !== undefined && asm.entry.distanceLy > 90) {
          asm.root.visible = false;
          continue;
        }
        const entryGain =
          solarCamDistSun === undefined || asm.entry.id === 'sol'
            ? 1.0
            : asm.entry.apparentMagFromSol <= NAKED_EYE_MAG_LIMIT
              ? THREE.MathUtils.smoothstep(solarCamDistSun, 285, 580)
              : THREE.MathUtils.smoothstep(solarCamDistSun, 340, 660);
        asm.update(
          dtSim,
          rawDt,
          ambientTime,
          localCameraPos,
          controls,
          selectedStellarId === asm.entry.id,
          hoveredStellarId === asm.entry.id,
          selectedStellarId === asm.entry.id ? selectedLocalBodyId : null,
          hoveredLocalBodyId,
          entryGain
        );
      }
    },
    dispose: () => {
      disposed = true;
      sharedSphereGeometry.dispose();
      bgGeo.dispose();
      bgMat.dispose();
      fieldStarsGeo.dispose();
      fieldStarsMat.dispose();
      wpRingGeo.dispose();
      wpRingMat.dispose();
      gasClouds.dispose();
      for (const d of ringDisposables) d.dispose();
      for (const asm of assemblies) asm.dispose();
    },
  };
}
