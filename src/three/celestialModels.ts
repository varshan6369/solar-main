import * as THREE from 'three';
import { CELESTIAL_BODIES, CelestialBodyId, MoonId, PlanetId, PLANET_ORDER } from '../astronomy/planetsData';
import {
  auToSceneRadius,
  computeOrbitKeyPoints,
  sampleOrbitPath,
  TRUE_AU_SCENE_UNITS,
} from '../astronomy/ephemeris';
import { createMoonTextures, createPlanetTextures, createSoftGlowSpriteTexture } from './proceduralTextures';
import { GLSL_SIMPLEX_NOISE_3D, GLSL_VORONOI_3D } from './glslNoise';
import { loadFirstAvailableTexture, loadNormalizedGltfParts, loadRepoTexture } from './repoAssets';
import {
  AsteroidPhysicsState,
  createAsteroidPhysicsState,
  registerAsteroidBody,
  stepAsteroidCollisionPhysics,
} from './asteroidPhysics';
import {
  createSpatialHashBuffers,
  SolidBodyObstacle,
  stepAsteroidMutualCollisions,
} from '../physics/asteroidSpatialCollisions';
import {
  attachOrbitArcLengthAttribute,
  createKeplerianOrbitMaterial,
  KeplerianOrbitMaterial,
} from './orbitPulseShader';
export { DistantStarField } from './distantStarField';

/**
 * Normalizes a planetary ring texture into a 1D horizontal radial strip (U = innerR -> outerR).
 * - If the loaded image is already a 1D strip (width / height >= 2, e.g. Solar System Scope strips),
 *   returns it unchanged.
 * - If the loaded image is a 2D top-down annular disc (e.g. saturn_ring.png 948x976 or uranus_ring.png 900x900),
 *   radially scans the annulus and builds an azimuth-averaged 1D radial strip CanvasTexture so
 *   RingGeometry `(radialU, 0.5)` UVs and ray-ring planet shadows align accurately.
 */
function normalizeRingTextureToRadialStrip(
  tex: THREE.Texture,
  maxAnisotropy: number
): THREE.Texture {
  const img = tex.image as
    | (HTMLImageElement & { width?: number; height?: number; data?: Uint8Array })
    | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (!img || w <= 0 || h <= 0 || w / h >= 2.0) {
    return tex;
  }

  // Only HTMLImageElement/ImageBitmap/HTMLCanvasElement can be drawn onto 2D canvas
  const isDrawable =
    typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement ||
    typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement ||
    typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
  if (!isDrawable) {
    return tex;
  }

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return tex;

  srcCtx.drawImage(img as CanvasImageSource, 0, 0, w, h);
  const srcData = srcCtx.getImageData(0, 0, w, h).data;
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const maxHalf = Math.min(cx, cy);

  // Detect inner & outer opaque annulus bounds across 16 azimuthal directions
  let rInnerMin = maxHalf;
  let rOuterMax = 0;
  const probeAngles = 16;
  const probeSteps = 256;
  for (let aIdx = 0; aIdx < probeAngles; aIdx++) {
    const theta = (aIdx / probeAngles) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    for (let s = 12; s < probeSteps; s++) {
      const rPx = (s / probeSteps) * maxHalf;
      const px = Math.round(cx + cosT * rPx);
      const py = Math.round(cy + sinT * rPx);
      if (px < 0 || px >= w || py < 0 || py >= h) continue;
      const alpha = srcData[(py * w + px) * 4 + 3];
      if (alpha > 14) {
        if (rPx < rInnerMin) rInnerMin = rPx;
        if (rPx > rOuterMax) rOuterMax = rPx;
      }
    }
  }

  if (rOuterMax <= rInnerMin + 12) {
    rInnerMin = maxHalf * 0.34;
    rOuterMax = maxHalf * 0.96;
  }

  const stripW = 512;
  const stripH = 8;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = stripW;
  outCanvas.height = stripH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return tex;

  const outImg = outCtx.createImageData(stripW, stripH);
  const avgAngles = 12;
  for (let x = 0; x < stripW; x++) {
    const u = x / (stripW - 1);
    const rPx = rInnerMin + u * (rOuterMax - rInnerMin);
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let aAcc = 0;
    let count = 0;
    for (let k = 0; k < avgAngles; k++) {
      const theta = (k / avgAngles) * Math.PI * 2;
      const px = Math.max(0, Math.min(w - 1, Math.round(cx + Math.cos(theta) * rPx)));
      const py = Math.max(0, Math.min(h - 1, Math.round(cy + Math.sin(theta) * rPx)));
      const idx = (py * w + px) * 4;
      rAcc += srcData[idx];
      gAcc += srcData[idx + 1];
      bAcc += srcData[idx + 2];
      aAcc += srcData[idx + 3];
      count++;
    }
    const rVal = Math.round(rAcc / count);
    const gVal = Math.round(gAcc / count);
    const bVal = Math.round(bAcc / count);
    const aVal = Math.round(aAcc / count);
    for (let y = 0; y < stripH; y++) {
      const oIdx = (y * stripW + x) * 4;
      outImg.data[oIdx] = rVal;
      outImg.data[oIdx + 1] = gVal;
      outImg.data[oIdx + 2] = bVal;
      outImg.data[oIdx + 3] = aVal;
    }
  }
  outCtx.putImageData(outImg, 0, 0);

  const stripTex = new THREE.CanvasTexture(outCanvas);
  stripTex.colorSpace = THREE.SRGBColorSpace;
  stripTex.wrapS = THREE.ClampToEdgeWrapping;
  stripTex.wrapT = THREE.ClampToEdgeWrapping;
  stripTex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  stripTex.needsUpdate = true;

  tex.dispose();
  return stripTex;
}

export interface MoonAssembly {
  id: MoonId;
  parentId: PlanetId;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  selectionRing: THREE.LineLoop;
  sceneRadius: number;
  orbitalPeriodDays: number;
  orbitSemiMajorAxis: number;
  orbitEccentricity: number;
  orbitMeanAnomaly: number;
}

export interface PlanetAssembly {
  id: PlanetId;
  root: THREE.Group;
  axialGroup: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  atmosphereMesh?: THREE.Mesh;
  atmosphereOuterMesh?: THREE.Mesh;
  atmosphereUniforms?: {
    uSunPos: { value: THREE.Vector3 };
    uPlanetPos: { value: THREE.Vector3 };
    uTime: { value: number };
    uIntensity: { value: number };
  };
  planetShaderUniforms?: {
    uSunPos: { value: THREE.Vector3 };
    uPlanetPos: { value: THREE.Vector3 };
    uTime: { value: number };
    uCloudRotY: { value: number };
    uNightMap: { value: THREE.Texture | null };
    uHasNightMap: { value: number };
    uSpecMap: { value: THREE.Texture | null };
    uHasSpecMap: { value: number };
    uCloudMap: { value: THREE.Texture | null };
    uHasCloudMap: { value: number };
    uRingMap: { value: THREE.Texture | null };
    uHasRingMap: { value: number };
  };
  ringShadowUniforms?: {
    uSunPos: { value: THREE.Vector3 };
    uPlanetPos: { value: THREE.Vector3 };
    uPlanetRadius: { value: number };
  };
  selectionGroup: THREE.Group;
  selectionRing: THREE.LineLoop;
  selectionTicks: THREE.LineSegments;
  velocityArrow: THREE.ArrowHelper;
  gravityArrow: THREE.ArrowHelper;
  nBodyArrow: THREE.ArrowHelper;
  hitProxy: THREE.Mesh;
  moons: MoonAssembly[];
  orbitLine: THREE.LineLoop;
  orbitMaterial: KeplerianOrbitMaterial;
  orbitGuides?: THREE.Group;
  dropLine?: THREE.Line;
  dropLineMat?: THREE.LineBasicMaterial;
  baseOrbitColor: THREE.Color;
}

export interface SunAssembly {
  root: THREE.Group;
  photosphereMaterial: THREE.ShaderMaterial;
  chromoMaterial: THREE.ShaderMaterial;
  coronaMaterial: THREE.ShaderMaterial;
  prominenceMaterial: THREE.ShaderMaterial;
  prominenceGroup: THREE.Group;
  selectionRing: THREE.LineLoop;
  hitProxy: THREE.Mesh;
}

export interface GravityWellAssembly {
  root: THREE.Group;
  mesh: THREE.Mesh;
  wireMesh: THREE.Mesh;
  basePositions: Float32Array;
  updateGravityWell: (
    planetPositions: Array<{ x: number; z: number; massWeight: number }>,
    themeIntensity: number
  ) => void;
}

export interface SolarWindAssembly {
  points: THREE.Points;
  updateSolarWind: (dt: number, pixelRatio?: number) => void;
  setOpacity: (opacity: number) => void;
}

export interface SolarFlaresAssembly {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  updateSolarFlares: (
    dt: number,
    opacity: number,
    themeIntensity: number,
    pixelRatio: number
  ) => void;
}

export function createSolarPhotosphereMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunTex: { value: null },
      uHasTex: { value: 0.0 },
      uAlpha: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uSunTex;
      uniform float uHasTex;
      uniform float uAlpha;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      varying vec2 vUv;

      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_VORONOI_3D}

      void main() {
        if (uAlpha <= 0.005) discard;
        vec3 p = vLocalPos * 14.0 + vec3(uTime * 0.045, -uTime * 0.025, uTime * 0.032);
        vec2 cellMacro = voronoi3(p * 0.65);
        vec2 cellMicro = voronoi3(p * 1.9 + vec3(uTime * 0.08));

        // Sharp boiling solar granules (bright cell centers + dark cooler intergranular lanes)
        float granuleMacro = smoothstep(0.02, 0.24, cellMacro.y);
        float granuleMicro = smoothstep(0.02, 0.20, cellMicro.y);
        float gran = granuleMacro * 0.65 + granuleMicro * 0.35;

        float flareFbm = 0.5 + 0.5 * fbm3(vLocalPos * 6.5 - vec3(uTime * 0.065));
        float activeRegion = fbm3(vLocalPos * 3.1 + vec3(0.0, uTime * 0.012, 0.0));
        float sunspotUmbra = smoothstep(0.46, 0.72, activeRegion);
        float faculae = smoothstep(0.30, 0.48, activeRegion) * (1.0 - sunspotUmbra);

        vec3 darkUmbra = vec3(0.32, 0.06, 0.01);
        vec3 intergranular = vec3(0.86, 0.26, 0.03);
        vec3 midPhotosphere = vec3(1.0, 0.66, 0.14);
        vec3 hotPlage = vec3(1.0, 0.98, 0.86);

        float heat = clamp(gran * 0.74 + flareFbm * 0.28 + faculae * 0.34 - sunspotUmbra * 0.68, 0.0, 1.0);
        vec3 procCol = mix(darkUmbra, intergranular, smoothstep(0.0, 0.22, heat));
        procCol = mix(procCol, midPhotosphere, smoothstep(0.22, 0.66, heat));
        procCol = mix(procCol, hotPlage, smoothstep(0.68, 0.98, heat));

        vec2 texUv = vec2(fract(vUv.x + uTime * 0.0022), vUv.y);
        vec3 texCol = texture2D(uSunTex, texUv).rgb;
        vec3 col = mix(procCol, texCol * (0.72 + gran * 0.58 + faculae * 0.45 - sunspotUmbra * 0.42), uHasTex * 0.62);

        // Physically calibrated solar linear limb darkening I(mu) = 1 - u * (1 - mu), u = 0.60
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = 1.0 - 0.60 * (1.0 - ndotv);
        vec3 limbTint = mix(vec3(1.0, 0.50, 0.16), vec3(1.0), pow(max(1e-4, ndotv), 0.55));
        col *= limbTint * limb * 1.16;

        // HDR solar radiance triggers natural UnrealBloomPass above 1.04 threshold; avoid uAlpha^2 darkening under NormalBlending
        gl_FragColor = vec4(min(col * 1.55, vec3(2.8)), uAlpha);
      }
    `,
    transparent: true,
    depthWrite: true,
  });

  applySolarTextureResolution(mat, '2k');

  return mat;
}

export function applySolarTextureResolution(
  mat: THREE.ShaderMaterial,
  resolution: '2k' | '8k'
): void {
  const candidates =
    resolution === '8k'
      ? ['/assets/textures/8k_sun.jpg', '/assets/textures/2k_sun.jpg', '/textures/sun.jpg']
      : ['/assets/textures/2k_sun.jpg', '/textures/sun.jpg'];

  loadFirstAvailableTexture(candidates, {
    srgb: true,
    wrapS: THREE.RepeatWrapping,
  }).then((tex) => {
    if (tex && mat.uniforms?.uSunTex && mat.uniforms?.uHasTex) {
      mat.uniforms.uSunTex.value = tex;
      mat.uniforms.uHasTex.value = 1.0;
    }
  });
}

export function createFresnelHaloMaterial(
  colorHex: string,
  power: number,
  intensity: number,
  isOuterBackside = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
      uIsOuter: { value: isOuterBackside ? 1.0 : 0.0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      uniform float uIsOuter;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float ndotv = dot(normalize(vNormal), normalize(vViewDir));
        float streamer = 0.78 + 0.28 * fbm3(vLocalDir * 4.5 + vec3(uTime * 0.14, -uTime * 0.08, 0.0));
        float eqMask = 0.72 + 0.28 * (1.0 - abs(vLocalDir.y));
        float alpha = 0.0;
        if (uIsOuter > 0.5) {
          float radial = clamp(-ndotv * 1.85, 1e-4, 1.0);
          alpha = pow(radial, uPower) * uIntensity * streamer * eqMask;
        } else {
          float horizonFade = smoothstep(0.0, 0.34, ndotv);
          float rim = max(1e-4, 1.0 - max(0.0, ndotv));
          alpha = pow(rim, uPower) * horizonFade * uIntensity * (0.88 + 0.18 * streamer);
        }
        gl_FragColor = vec4(min(uColor * (1.05 + 0.25 * streamer), vec3(2.4)), clamp(alpha, 0.0, 0.90));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: isOuterBackside ? THREE.BackSide : THREE.FrontSide,
  });
}

interface AtmosphereShaderOptions {
  dayColor: string;
  twilightColor: string;
  planetRadius: number;
  atmoRadius: number;
  scaleHeightFrac: number;
  mieG: number;
  intensity: number;
  isOuter: boolean;
  sharedSunPos: { value: THREE.Vector3 };
  sharedPlanetPos: { value: THREE.Vector3 };
  sharedTime: { value: number };
  sharedIntensity: { value: number };
}

/**
 * Physically integrated Rayleigh + Henyey-Greenstein Mie ray-sphere optical-depth
 * atmospheric scattering shader. Computes true atmospheric path length along the view
 * ray for daylight blue horizons, warm amber sunset terminators, and zero night-side glow.
 */
function createPlanetaryAtmosphereMaterial(opts: AtmosphereShaderOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayColor: { value: new THREE.Color(opts.dayColor) },
      uTwilightColor: { value: new THREE.Color(opts.twilightColor) },
      uPlanetRadius: { value: opts.planetRadius },
      uAtmoRadius: { value: opts.atmoRadius },
      uScaleHeight: { value: (opts.atmoRadius - opts.planetRadius) * opts.scaleHeightFrac },
      uMieG: { value: opts.mieG },
      uBaseIntensity: { value: opts.intensity },
      uIsOuter: { value: opts.isOuter ? 1.0 : 0.0 },
      uSunPos: opts.sharedSunPos,
      uPlanetPos: opts.sharedPlanetPos,
      uTime: opts.sharedTime,
      uThemeIntensity: opts.sharedIntensity,
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uDayColor;
      uniform vec3 uTwilightColor;
      uniform float uPlanetRadius;
      uniform float uAtmoRadius;
      uniform float uScaleHeight;
      uniform float uMieG;
      uniform float uBaseIntensity;
      uniform float uIsOuter;
      uniform vec3 uSunPos;
      uniform vec3 uPlanetPos;
      uniform float uTime;
      uniform float uThemeIntensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      vec2 raySphere(vec3 ro, vec3 rd, float rad) {
        float b = dot(ro, rd);
        float c = dot(ro, ro) - rad * rad;
        float h = b * b - c;
        if (h < 0.0) return vec2(-1.0);
        h = sqrt(h);
        return vec2(-b - h, -b + h);
      }

      void main() {
        vec3 ro = cameraPosition - uPlanetPos;
        vec3 rd = normalize(vWorldPos - cameraPosition);
        vec3 sunDir = normalize(uSunPos - uPlanetPos);

        vec2 atmoHit = raySphere(ro, rd, uAtmoRadius);
        if (atmoHit.y < 0.0) discard;

        float tStart = max(0.0, atmoHit.x);
        float tEnd = atmoHit.y;

        vec2 planetHit = raySphere(ro, rd, uPlanetRadius * 0.996);
        if (uIsOuter > 0.5) {
          // Outer BackSide halo should only shade pixels outside the solid planet silhouette
          if (planetHit.x > 0.0) discard;
        } else {
          if (planetHit.x > 0.0) {
            tEnd = min(tEnd, planetHit.x);
          }
        }

        float rayLen = max(0.0, tEnd - tStart);
        if (rayLen <= 1e-4) discard;

        const int STEPS = 6;
        float stepLen = rayLen / float(STEPS);
        float invH = 1.0 / max(1e-4, uScaleHeight);

        vec3 rayleighAccum = vec3(0.0);
        float mieAccum = 0.0;
        float opticalDepth = 0.0;

        for (int i = 0; i < STEPS; i++) {
          float t = tStart + (float(i) + 0.5) * stepLen;
          vec3 sampleP = ro + rd * t;
          float sampleR = length(sampleP);
          float alt = max(0.0, sampleR - uPlanetRadius);
          float density = exp(-alt * invH);
          opticalDepth += density * stepLen;

          vec3 N = sampleP / max(1e-4, sampleR);
          float sunFacing = dot(N, sunDir);
          float dayLight = smoothstep(-0.20, 0.34, sunFacing);

          // Grazing sunlight path through lower atmosphere reddens terminator via Rayleigh extinction
          float sunGrazing = exp(-pow((sunFacing + 0.03) * 4.8, 2.0));
          vec3 extTint = mix(uDayColor, uTwilightColor, clamp(sunGrazing * 1.28, 0.0, 1.0));
          float transmittance = exp(-opticalDepth * 1.25);

          rayleighAccum += extTint * density * dayLight * transmittance * stepLen;
          mieAccum += density * dayLight * sunGrazing * transmittance * stepLen;
        }

        // Henyey-Greenstein Mie forward scattering peak when looking toward the Sun
        float cosTheta = dot(rd, sunDir);
        float g = uMieG;
        float g2 = g * g;
        float phaseMie = (1.0 - g2) / max(0.07, 4.0 * 3.14159 * pow(max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));

        // Rayleigh dipole phase modulation enhances grazing blue horizon clarity
        float phaseRayleigh = 0.75 * (1.0 + cosTheta * cosTheta * 0.45);

        // Subtle high-latitude polar auroral shimmer animated smoothly with uTime (gated near night/twilight oval)
        vec3 limbDir = normalize(ro + rd * ((tStart + tEnd) * 0.5));
        float polarOval = exp(-pow((abs(limbDir.y) - 0.84) * 9.5, 2.0));
        float auroraWave = 0.5 + 0.5 * sin(atan(limbDir.z, limbDir.x) * 5.0 + uTime * 0.85);
        vec3 auroraTint = mix(vec3(0.14, 0.94, 0.58), vec3(0.45, 0.58, 1.0), auroraWave);
        vec3 auroraGlow = auroraTint * polarOval * (0.4 + 0.6 * auroraWave) * 0.14 * uBaseIntensity;

        float pathNorm = 1.0 / max(0.05, uAtmoRadius - uPlanetRadius);
        vec3 scatter = (rayleighAccum * 2.25 * phaseRayleigh + uTwilightColor * mieAccum * (0.52 + phaseMie * 1.55))
          * pathNorm * uBaseIntensity * uThemeIntensity + auroraGlow;

        float lum = max(scatter.r, max(scatter.g, scatter.b));
        float alpha = clamp(lum * (uIsOuter > 0.5 ? 0.94 : 0.80), 0.0, 0.94);
        if (alpha <= 0.002) discard;

        gl_FragColor = vec4(scatter, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: opts.isOuter ? THREE.BackSide : THREE.FrontSide,
  });
}

function createCircleRingGeometry(radius: number, segments = 96): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** Real J2000 eccentricities for major planetary moons. */
const MOON_ECCENTRICITY: Partial<Record<MoonId, number>> = {
  moon: 0.0549,
  phobos: 0.0151,
  deimos: 0.00033,
  io: 0.0041,
  europa: 0.009,
  ganymede: 0.0013,
  callisto: 0.0074,
  enceladus: 0.0047,
  titan: 0.0288,
  titania: 0.0011,
  triton: 0.00002,
};

/** Focus-centered Keplerian ellipse geometry in the XZ plane: r(ν) = a(1-e²)/(1+e·cos ν). */
function createEllipticalOrbitGeometry(
  semiMajorAxis: number,
  eccentricity: number,
  segments = 64
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const p = semiMajorAxis * (1 - eccentricity * eccentricity);
  for (let i = 0; i < segments; i++) {
    const nu = (i / segments) * Math.PI * 2;
    const rad = p / (1 + eccentricity * Math.cos(nu));
    pts.push(new THREE.Vector3(Math.cos(nu) * rad, 0, Math.sin(nu) * rad));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createReticleTicksGeometry(radius: number, count = 12): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const inner = radius * 1.04;
    const outer = radius * (i % 3 === 0 ? 1.24 : 1.14);
    pts.push(new THREE.Vector3(cos * inner, 0, sin * inner));
    pts.push(new THREE.Vector3(cos * outer, 0, sin * outer));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * True pitch-black (#000000) empty space sky dome with ultra-faint integrated Milky Way
 * surface starlight along the 60.2-deg galactic plane and Great Rift dust extinction.
 */
export function createDeepSpaceNebulaDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(1750, 36, 28);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 1.0 },
      uTintShift: { value: 0.0 },
      uTime: { value: 0.0 },
      uExtragalacticMix: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vec4(clipPos.xy, clipPos.w * 0.9999, clipPos.w);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      uniform float uTintShift;
      uniform float uTime;
      uniform float uExtragalacticMix;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.08 + vec3(3.1, 1.7, 5.2);
          a *= 0.5;
        }
        return v;
      }

      // Renders distant unresolved background galaxies (ellipticals, spirals, dwarf smudges)
      // on the celestial sphere for a scientifically accurate intergalactic deep-field view.
      vec3 sampleDeepFieldGalaxies(vec3 d, float gridScale, float probThresh, float brightness) {
        vec3 p = d * gridScale;
        vec3 cell = floor(p);
        float rnd = hash(cell);
        if (rnd < probThresh) return vec3(0.0);

        vec3 local = fract(p) - 0.5;
        vec3 jit = vec3(
          hash(cell + vec3(1.7, 0.3, 2.1)),
          hash(cell + vec3(3.1, 1.9, 0.7)),
          hash(cell + vec3(0.5, 4.3, 1.3))
        ) - 0.5;
        vec3 delta = local - jit * 0.38;

        // Random orientation axis per background galaxy so disks read tilted/edge-on/face-on
        vec3 axis = normalize(vec3(
          hash(cell + vec3(7.1, 0.0, 0.0)) - 0.5,
          hash(cell + vec3(0.0, 8.3, 0.0)) - 0.5,
          hash(cell + vec3(0.0, 0.0, 9.7)) - 0.5
        ) + vec3(0.001));
        float axial = dot(delta, axis);
        float radial2 = max(0.0, dot(delta, delta) - axial * axial);
        float flatten = 2.4 + hash(cell + vec3(2.9, 5.1, 1.1)) * 4.5;
        float dist2 = radial2 * 22.0 + axial * axial * 22.0 * flatten;
        float core = exp(-dist2 * 5.2);
        float disk = exp(-sqrt(max(0.0, dist2)) * 2.4) * 0.42;
        float shape = (core + disk) * smoothstep(probThresh, 1.0, rnd);

        // Authentic extragalactic color mix: warm golden ellipticals, blue-white spirals, redshifted dwarfs
        float pop = hash(cell + vec3(4.4, 2.2, 6.6));
        vec3 galCol = pop < 0.42
          ? mix(vec3(1.0, 0.84, 0.62), vec3(0.98, 0.72, 0.48), pop * 2.3)
          : pop < 0.80
            ? mix(vec3(0.68, 0.82, 1.0), vec3(0.88, 0.92, 1.0), (pop - 0.42) * 2.6)
            : vec3(0.95, 0.62, 0.44);

        return galCol * shape * brightness;
      }

      void main() {
        vec3 d = normalize(vDir);
        float innerWeight = clamp(1.0 - uExtragalacticMix, 0.0, 1.0);
        float outerWeight = clamp(uExtragalacticMix, 0.0, 1.0);

        vec3 finalCol = vec3(0.0);

        // ── INTERIOR VIEW (Solar / Neighborhood / inside disk): Tilted 60.2° Milky Way Band ──
        if (innerWeight > 0.005) {
          vec3 tilted = vec3(
            d.x * 0.866 - d.y * 0.5,
            d.x * 0.5 + d.y * 0.866,
            d.z
          );
          float absY = abs(tilted.y);
          float band = exp(-absY * 5.2);
          float haloBand = exp(-absY * 2.15);
          vec3 mwBandCol = vec3(0.0);
          float darkRift = 1.0;

          if (haloBand > 0.015) {
            float bulgeDist = length(tilted.xz - vec2(0.82, 0.28));
            float bulgeMask = exp(-pow(bulgeDist * 1.45, 2.0)) * exp(-absY * 3.8);
            float antiCenter = exp(-pow(length(tilted.xz + vec2(0.82, 0.28)) * 1.2, 2.0)) * band;

            float starCloudA = fbm(tilted * 3.8 + vec3(1.2, 0.4, -0.8));
            float starCloudB = noise(tilted * 9.5 + vec3(4.0, -2.0, 1.5)) * 0.62
              + noise(tilted * 21.0 + vec3(7.1, -0.3, 6.7)) * 0.38;
            float cloudMod = 0.48 + 0.72 * (starCloudA * 0.68 + starCloudB * 0.32);

            float riftNoise = fbm(tilted * vec3(4.8, 14.0, 4.8) + vec3(0.6, -1.1, 2.4));
            float riftDetail = noise(tilted * vec3(12.5, 26.0, 12.5));
            float riftStrength = smoothstep(0.38, 0.66, riftNoise * 0.74 + riftDetail * 0.26);
            darkRift = 1.0 - riftStrength * exp(-absY * 11.5) * 0.82;

            vec3 outerStarHaze = vec3(0.052, 0.078, 0.132);
            vec3 innerArmGlow = vec3(0.115, 0.128, 0.168);
            vec3 bulgeStarHaze = vec3(0.285, 0.192, 0.105);
            vec3 h2KnotColor = vec3(0.165, 0.062, 0.108);

            float coreMix = clamp(bulgeMask * 1.45, 0.0, 1.0);
            vec3 bandBase = mix(outerStarHaze, innerArmGlow, band * 0.75);
            bandBase = mix(bandBase, bulgeStarHaze, coreMix);
            bandBase += outerStarHaze * antiCenter * 0.35;

            float h2Mask = smoothstep(0.64, 0.86, starCloudA * 0.65 + starCloudB * 0.35)
              * exp(-absY * 9.0) * (0.4 + 0.6 * coreMix);
            bandBase += h2KnotColor * h2Mask * 0.65;

            mwBandCol = bandBase * cloudMod * (band * 0.88 + haloBand * 0.22);
            if (uTintShift > 0.5) {
              mwBandCol *= vec3(0.86, 1.02, 1.24);
            }
          }

          vec3 cellA = d * 195.0;
          vec3 starCellA = floor(cellA);
          float starProbA = hash(starCellA);
          float microStar = 0.0;
          vec3 starTint = vec3(0.90, 0.93, 1.0);
          if (starProbA > 0.935) {
            vec3 localA = fract(cellA) - 0.5;
            vec3 jitA = vec3(
              hash(starCellA + vec3(1.3, 0.0, 0.0)) - 0.5,
              hash(starCellA + vec3(0.0, 2.7, 0.0)) - 0.5,
              hash(starCellA + vec3(0.0, 0.0, 4.1)) - 0.5
            ) * 0.44;
            vec3 dA = localA - jitA;
            float pinA = exp(-dot(dA, dA) * 36.0);
            float twA = 0.80 + 0.20 * sin(uTime * 1.9 + starProbA * 62.8);
            microStar += smoothstep(0.935, 0.999, starProbA) * pinA * (0.28 + 0.95 * band) * twA;
            float tempSeed = hash(starCellA + vec3(5.2, 1.9, 3.3));
            starTint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.88, 0.72), tempSeed);
          }

          vec3 cellB = d * 95.0 + vec3(13.7, -4.2, 8.9);
          vec3 starCellB = floor(cellB);
          float starProbB = hash(starCellB);
          if (starProbB > 0.968) {
            vec3 localB = fract(cellB) - 0.5;
            vec3 jitB = vec3(
              hash(starCellB + vec3(2.1, 0.0, 0.0)) - 0.5,
              hash(starCellB + vec3(0.0, 3.4, 0.0)) - 0.5,
              hash(starCellB + vec3(0.0, 0.0, 1.7)) - 0.5
            ) * 0.42;
            vec3 dB = localB - jitB;
            float pinB = exp(-dot(dB, dB) * 44.0);
            microStar += smoothstep(0.968, 0.9995, starProbB) * pinB * (0.35 + 0.85 * haloBand);
          }

          vec3 innerCol = mwBandCol * darkRift
            + starTint * microStar * (0.38 + 0.62 * darkRift) * 0.95;
          finalCol += innerCol * innerWeight;
        }

        // ── EXTERIOR VIEW (Outside Milky Way / Intergalactic Space): Deep-Field Background ──
        if (outerWeight > 0.005) {
          // Ultra-deep extragalactic cosmic floor (subtle EBL + dark slate-indigo gradient anisotropy)
          float lgGlow = exp(-pow(length(d - normalize(vec3(-0.48, 0.32, -0.81))) * 1.9, 2.0));
          float virgoGlow = exp(-pow(length(d - normalize(vec3(0.62, 0.44, 0.65))) * 2.4, 2.0));
          float webWisp = fbm(d * 2.6 + vec3(3.2, -1.7, 5.1));
          vec3 egVoid = vec3(0.006, 0.009, 0.017)
            + vec3(0.016, 0.020, 0.036) * webWisp * 0.55
            + vec3(0.028, 0.022, 0.032) * lgGlow * 0.38
            + vec3(0.022, 0.026, 0.044) * virgoGlow * 0.32;

          // Subtle Andromeda (M31) distant tilted spiral smudge in the Local Group direction
          vec3 m31Dir = normalize(vec3(0.54, 0.28, -0.79));
          float m31Dot = dot(d, m31Dir);
          vec3 m31Col = vec3(0.0);
          if (m31Dot > 0.92) {
            vec3 off = d - m31Dir;
            vec3 ax = normalize(vec3(0.6, -0.7, 0.2));
            float major = dot(off, normalize(cross(m31Dir, ax)));
            float minor = dot(off, ax);
            float e = major * major * 220.0 + minor * minor * 1850.0;
            m31Col = mix(vec3(1.0, 0.88, 0.68), vec3(0.72, 0.84, 1.0), smoothstep(0.15, 1.1, e))
              * (exp(-e * 4.5) * 0.42 + exp(-e * 1.4) * 0.14);
          }

          // Multi-scale Hubble/JWST-style distant background galaxy field
          vec3 deepGals = sampleDeepFieldGalaxies(d, 26.0, 0.945, 0.72)
            + sampleDeepFieldGalaxies(d + vec3(5.3, -2.1, 7.7), 58.0, 0.925, 0.48)
            + sampleDeepFieldGalaxies(d + vec3(-4.1, 6.2, -3.5), 108.0, 0.915, 0.26);

          // Crisp sparse distant pinpoint foreground/halo stars
          vec3 egCell = d * 145.0 + vec3(-7.4, 3.8, 11.2);
          vec3 egId = floor(egCell);
          float egProb = hash(egId);
          vec3 egStar = vec3(0.0);
          if (egProb > 0.972) {
            vec3 el = fract(egCell) - 0.5;
            vec3 ej = vec3(
              hash(egId + vec3(1.9, 0.2, 0.5)) - 0.5,
              hash(egId + vec3(0.4, 2.8, 1.1)) - 0.5,
              hash(egId + vec3(0.8, 0.9, 3.7)) - 0.5
            ) * 0.42;
            vec3 ed = el - ej;
            float pin = exp(-dot(ed, ed) * 48.0);
            float temp = hash(egId + vec3(3.3, 1.1, 4.4));
            vec3 st = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.90, 0.74), temp);
            egStar = st * smoothstep(0.972, 0.9995, egProb) * pin * 0.85;
          }

          finalCol += (egVoid + m31Col + deepGals + egStar) * outerWeight;
        }

        gl_FragColor = vec4(clamp(finalCol * uIntensity, vec3(0.0), vec3(2.0)), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'deep-space-nebula';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, material };
}

/**
 * Builds an animated radial Solar Wind particle stream flowing outward from the Sun.
 */
export function createSolarWindParticles(count = 520): SolarWindAssembly {
  const sprite = createSoftGlowSpriteTexture(32, 2.2);
  const positions = new Float32Array(count * 3);
  const angles = new Float32Array(count);
  const radii0 = new Float32Array(count);
  const yOffsets = new Float32Array(count);
  const speeds = new Float32Array(count);

  let seed = 55109;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    angles[i] = rand() * Math.PI * 2;
    radii0[i] = 6.0 + rand() * 146;
    yOffsets[i] = (rand() - 0.5) * 4.5;
    speeds[i] = 9.0 + rand() * 14.0;
    positions[i * 3] = Math.cos(angles[i]) * radii0[i];
    positions[i * 3 + 1] = yOffsets[i];
    positions[i * 3 + 2] = Math.sin(angles[i]) * radii0[i];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
  geo.setAttribute('aRadius0', new THREE.BufferAttribute(radii0, 1));
  geo.setAttribute('aYOffset', new THREE.BufferAttribute(yOffsets, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.45 },
      uPixelRatio: { value: 1.0 },
      uSprite: { value: sprite },
    },
    vertexShader: /* glsl */ `
      attribute float aAngle;
      attribute float aRadius0;
      attribute float aYOffset;
      attribute float aSpeed;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vFade;

      void main() {
        float r = 5.6 + mod((aRadius0 - 5.6) + uTime * aSpeed, 149.4);
        vec3 pos = vec3(
          cos(aAngle) * r,
          aYOffset * (0.25 + r / 120.0),
          sin(aAngle) * r
        );

        float warm = clamp(1.0 - r / 55.0, 0.0, 1.0);
        vColor = vec3(0.28 + warm * 0.72, 0.72 + warm * 0.16, 1.0 - warm * 0.55);
        vFade = smoothstep(5.6, 10.5, r) * (1.0 - smoothstep(138.0, 155.0, r));

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        float dist = max(8.0, -mvPosition.z);
        gl_PointSize = clamp(0.72 * uPixelRatio * (340.0 / dist), 1.0, 14.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform sampler2D uSprite;

      varying vec3 vColor;
      varying float vFade;

      void main() {
        vec4 tex = texture2D(uSprite, gl_PointCoord);
        float alpha = tex.a * uOpacity * vFade;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(vColor * tex.rgb * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'solar-wind';
  points.frustumCulled = false;

  let simTime = 0;
  function updateSolarWind(dt: number, pixelRatio = 1) {
    mat.uniforms.uPixelRatio.value = pixelRatio;
    if (dt <= 0) return;
    simTime += dt;
    mat.uniforms.uTime.value = simTime;
  }

  function setOpacity(opacity: number) {
    mat.uniforms.uOpacity.value = opacity;
  }

  return { points, updateSolarWind, setOpacity };
}

/**
 * Builds an animated Solar Flare Ribbon particle system around the Sun's photosphere.
 * Computes randomized magnetic plasma ribbons entirely on the GPU (zero CPU loop or buffer uploads/frame).
 */
export function createSolarFlareParticles(
  ribbonCount = 22,
  particlesPerRibbon = 44
): SolarFlaresAssembly {
  const sunRadius = CELESTIAL_BODIES.sun.sceneRadius;
  const totalCount = ribbonCount * particlesPerRibbon;

  const positions = new Float32Array(totalCount * 3);
  const ribParams0 = new Float32Array(totalCount * 4); // (ribbonIdx, pFrac, initPhase, duration)

  let seed = 77321;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let r = 0; r < ribbonCount; r++) {
    const duration = 2.8 + rand() * 3.2;
    const initPhase = rand() * duration;
    for (let p = 0; p < particlesPerRibbon; p++) {
      const idx = r * particlesPerRibbon + p;
      const pFrac = p / Math.max(1, particlesPerRibbon - 1);
      positions[idx * 3] = sunRadius;
      ribParams0[idx * 4] = r;
      ribParams0[idx * 4 + 1] = pFrac;
      ribParams0[idx * 4 + 2] = initPhase;
      ribParams0[idx * 4 + 3] = duration;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aRibParams0', new THREE.BufferAttribute(ribParams0, 4));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunRadius: { value: sunRadius },
      uOpacity: { value: 1.0 },
      uThemeIntensity: { value: 1.0 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRibParams0;

      uniform float uTime;
      uniform float uSunRadius;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vSizeFade;

      float hash11(float p) {
        p = fract(p * 0.1031);
        p *= p + 33.33;
        p *= p + p;
        return fract(p);
      }

      void main() {
        float rIdx = aRibParams0.x;
        float pFrac = aRibParams0.y;
        float initPhase = aRibParams0.z;
        float dur = aRibParams0.w;

        float cycleTime = uTime + initPhase;
        float cycle = floor(cycleTime / dur);
        float progress = fract(cycleTime / dur);

        float h1 = hash11(rIdx * 17.31 + cycle * 43.17);
        float h2 = hash11(rIdx * 29.53 + cycle * 61.89);
        float h3 = hash11(rIdx * 41.77 + cycle * 19.43);
        float h4 = hash11(rIdx * 53.19 + cycle * 83.27);
        float h5 = hash11(rIdx * 67.41 + cycle * 37.61);
        float h6 = hash11(rIdx * 79.83 + cycle * 71.13);
        float cShift = hash11(rIdx * 97.13 + cycle * 13.37);

        float az0 = h1 * 6.2831853;
        float lat0 = (h2 - 0.5) * 1.48;
        float tilt = (h3 - 0.5) * 1.35;
        float span = 0.24 + h4 * 0.36;
        float maxH = uSunRadius * (0.12 + h5 * 0.32);
        float curl = (h6 - 0.5) * 0.36;

        float cosTilt = cos(tilt);
        float sinTilt = sin(tilt);
        float ribbonIntensity = sin(progress * 3.14159265);
        float eruptBoost = 0.45 + 0.85 * sin(progress * 2.67035375);

        float headT = min(1.0, progress * 1.35);
        float arcU = pFrac * headT;
        float centered = arcU - 0.5;

        float thetaLocal = centered * span;
        float strandWave = sin(pFrac * 73.1 + progress * 9.0) * 0.012;
        float dAz = thetaLocal * cosTilt + sin(arcU * 6.2831853) * curl * 0.25 + strandWave;
        float dLat = thetaLocal * sinTilt + cos(arcU * 3.14159265) * curl * 0.14 - strandWave * 0.6;

        float az = az0 + dAz;
        float lat = lat0 + dLat;
        float archSin = sin(arcU * 3.14159265);
        float radius = uSunRadius * 0.995 + maxH * archSin * eruptBoost;

        float cosLat = cos(lat);
        vec3 pos = vec3(
          radius * cosLat * cos(az),
          radius * sin(lat),
          radius * cosLat * sin(az)
        );

        float heat = max(0.0, 1.0 - abs(centered) * 1.45) * (0.6 + 0.4 * ribbonIntensity);
        float magentaTint = cShift > 0.65 ? (1.0 - heat) * 0.26 : 0.0;
        vColor = vec3(
          min(1.0, 0.98 + heat * 0.02),
          min(1.0, 0.24 + heat * 0.68 - magentaTint * 0.12),
          min(1.0, 0.04 + pow(heat, 2.2) * 0.72 + magentaTint)
        );

        float arcFade = sin(pFrac * 3.14159265);
        vAlpha = ribbonIntensity * (0.28 + 0.56 * arcFade);

        float aSize = (6.0 + archSin * 8.2) * (0.68 + 0.5 * ribbonIntensity);
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        float dist = max(6.0, -mvPosition.z);
        float rawSize = aSize * uPixelRatio * (48.0 / dist);
        vSizeFade = smoothstep(0.35, 2.2, rawSize);
        gl_PointSize = clamp(rawSize, 0.5, 44.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uThemeIntensity;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vSizeFade;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float edgeFade = smoothstep(1.0, 0.52, d);
        float core = exp(-d * d * 8.5);
        float halo = exp(-d * 2.8) * 0.55 * edgeFade;
        float alpha = clamp((core + halo) * vAlpha * uOpacity * vSizeFade * 0.72, 0.0, 0.92);
        vec3 col = mix(vColor, vec3(1.0, 0.98, 0.88), clamp(core * 0.5, 0.0, 0.75)) * uThemeIntensity;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, material);
  points.name = 'solar-flares';
  points.frustumCulled = false;
  points.renderOrder = 4;

  let flareSimTime = 0;
  function updateSolarFlares(
    dt: number,
    opacity: number,
    themeIntensity: number,
    pixelRatio: number
  ) {
    const visible = opacity > 0.01;
    points.visible = visible;
    material.uniforms.uOpacity.value = opacity;
    material.uniforms.uThemeIntensity.value = themeIntensity;
    material.uniforms.uPixelRatio.value = pixelRatio;

    if (!visible || dt <= 0) return;
    flareSimTime += dt;
    material.uniforms.uTime.value = flareSimTime;
  }

  return { points, material, updateSolarFlares };
}

/**
 * Builds a dynamic polar Spacetime Curvature / Gravitational Well mesh beneath the Solar System.
 * Deforms vertically at the Sun and beneath massive planets in real time.
 */
export function createGravityWellGrid(): GravityWellAssembly {
  const root = new THREE.Group();
  root.name = 'gravity-well';

  const radialSegs = 44;
  const angularSegs = 72;
  const maxR = auToSceneRadius(33);
  const minR = 5.4;

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const basePositions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  for (let ri = 0; ri <= radialSegs; ri++) {
    const t = ri / radialSegs;
    // Quadratic radial spacing gives higher vertex density in the inner solar system
    const r = minR + (maxR - minR) * Math.pow(t, 1.55);
    for (let ai = 0; ai <= angularSegs; ai++) {
      const a = (ai / angularSegs) * Math.PI * 2;
      const idx = (ri * (angularSegs + 1) + ai) * 3;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions[idx] = x;
      positions[idx + 1] = -4.0;
      positions[idx + 2] = z;

      basePositions[idx] = x;
      basePositions[idx + 1] = -4.0;
      basePositions[idx + 2] = z;

      colors[idx] = 0.18;
      colors[idx + 1] = 0.48;
      colors[idx + 2] = 0.88;
    }
  }

  for (let ri = 0; ri < radialSegs; ri++) {
    for (let ai = 0; ai < angularSegs; ai++) {
      const a = ri * (angularSegs + 1) + ai;
      const b = a + 1;
      const c = a + (angularSegs + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(indices);

  const surfaceMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, surfaceMat);

  const wireMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    wireframe: true,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const wireMesh = new THREE.Mesh(geo, wireMat);

  root.add(mesh);
  root.add(wireMesh);

  let prevCount = -1;
  let prevTheme = -1;
  const prevX = new Float32Array(16);
  const prevZ = new Float32Array(16);

  function updateGravityWell(
    planetPositions: Array<{ x: number; z: number; massWeight: number }>,
    themeIntensity: number
  ) {
    const pLen = Math.min(16, planetPositions.length);
    let dirty = prevCount !== pLen || Math.abs(prevTheme - themeIntensity) > 1e-3;
    if (!dirty) {
      for (let p = 0; p < pLen; p++) {
        if (
          Math.abs(prevX[p] - planetPositions[p].x) > 1e-3 ||
          Math.abs(prevZ[p] - planetPositions[p].z) > 1e-3
        ) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty) return;

    prevCount = pLen;
    prevTheme = themeIntensity;
    for (let p = 0; p < pLen; p++) {
      prevX[p] = planetPositions[p].x;
      prevZ[p] = planetPositions[p].z;
    }

    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      const x = basePositions[idx];
      const z = basePositions[idx + 2];
      const rSun = Math.hypot(x, z);

      // Deep central solar potential well (-1 / sqrt(r^2 + softening))
      let potential = 210 / Math.sqrt(rSun * rSun + 42);

      // Local dips beneath planets (especially Jupiter & Saturn)
      for (let p = 0; p < pLen; p++) {
        const pl = planetPositions[p];
        const dx = x - pl.x;
        const dz = z - pl.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 < 240) {
          potential += pl.massWeight / Math.sqrt(dist2 + 3.2);
        }
      }

      const depth = -3.8 - potential;
      positions[idx + 1] = depth;

      // Color gradient: hot amber/gold inside solar well -> vivid magenta/violet -> cool cyan rim
      const heat = Math.min(1, potential / 24);
      const rCol = (0.14 + heat * 0.84) * themeIntensity;
      const gCol = (0.48 + heat * 0.22 - Math.max(0, heat - 0.5) * 0.2) * themeIntensity;
      const bCol = (0.94 - heat * 0.72) * themeIntensity;
      colors[idx] = Math.min(1, rCol);
      colors[idx + 1] = Math.min(1, Math.max(0.08, gCol));
      colors[idx + 2] = Math.min(1, Math.max(0.08, bCol));
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  return {
    root,
    mesh,
    wireMesh,
    basePositions,
    updateGravityWell,
  };
}

/**
 * Builds the Sun as a 5-part composite assembly.
 */
export function createSunAssembly(): SunAssembly {
  const sunData = CELESTIAL_BODIES.sun;
  const r = sunData.sceneRadius;
  const root = new THREE.Group();
  root.name = 'body:sun';

  const photoGeo = new THREE.SphereGeometry(r, 48, 48);
  const photosphereMaterial = createSolarPhotosphereMaterial();
  const photosphereMesh = new THREE.Mesh(photoGeo, photosphereMaterial);
  photosphereMesh.renderOrder = 2;
  root.add(photosphereMesh);

  const chromoGeo = new THREE.SphereGeometry(r * 1.06, 36, 36);
  const chromoMat = createFresnelHaloMaterial('#FB923C', 2.0, 0.92);
  const chromoMesh = new THREE.Mesh(chromoGeo, chromoMat);
  chromoMesh.renderOrder = 2;
  root.add(chromoMesh);

  const coronaGeo = new THREE.SphereGeometry(r * 1.42, 32, 32);
  const coronaMaterial = createFresnelHaloMaterial('#FDE68A', 2.4, 0.62, true);
  const coronaMesh = new THREE.Mesh(coronaGeo, coronaMaterial);
  coronaMesh.renderOrder = 3;
  root.add(coronaMesh);

  const prominenceGroup = new THREE.Group();
  const prominenceMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAlpha;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float arch = sin(vUv.x * 3.14159);
        float flow = 0.58 + 0.42 * sin(vUv.x * 18.0 - uTime * 3.6);
        float edge = pow(max(1e-4, abs(dot(normalize(vNormal), normalize(vViewDir)))), 1.45);
        vec3 col = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.86, 0.42), arch * flow);
        float alpha = arch * edge * (0.45 + 0.55 * flow) * 0.78 * uAlpha;
        gl_FragColor = vec4(min(col * 1.45 * uAlpha, vec3(2.4)), clamp(alpha, 0.0, 0.9));
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const archAngles = [0.2, 1.45, 2.75, 4.1, 5.3];
  archAngles.forEach((az, idx) => {
    const latOffset = (idx % 2 === 0 ? 1 : -1) * 0.28;
    const span = 0.34;
    const p0 = new THREE.Vector3().setFromSphericalCoords(r * 0.98, Math.PI / 2 - latOffset, az - span);
    const pMid = new THREE.Vector3().setFromSphericalCoords(r * 1.25, Math.PI / 2 - latOffset * 0.7, az);
    const p1 = new THREE.Vector3().setFromSphericalCoords(r * 0.98, Math.PI / 2 - latOffset * 1.2, az + span);
    const curve = new THREE.CatmullRomCurve3([p0, pMid, p1]);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.068, 8, false);
    const tubeMesh = new THREE.Mesh(tubeGeo, prominenceMaterial);
    prominenceGroup.add(tubeMesh);
  });
  root.add(prominenceGroup);

  const selectionRing = new THREE.LineLoop(
    createCircleRingGeometry(r * 1.42, 96),
    new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.0,
    })
  );
  root.add(selectionRing);

  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.24, 16, 16),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  hitProxy.userData.bodyId = 'sun' as CelestialBodyId;
  root.add(hitProxy);

  return {
    root,
    photosphereMaterial,
    chromoMaterial: chromoMat,
    coronaMaterial,
    prominenceMaterial,
    prominenceGroup,
    selectionRing,
    hitProxy,
  };
}

/**
 * Builds a Planet as a composite multi-part assembly hydrated with N3rson/Solar-System-3D
 * NASA surface/bump/specular/cloud/night/ring maps, GLB rocky moons (Phobos & Deimos),
 * custom PBR shaders (Earth night-side city lights & planet-cast ring shadows),
 * and orbital physics vectors (velocity, solar gravity, and N-body perturbation).
 */
export function createPlanetAssembly(
  id: PlanetId,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  initialJd: number
): PlanetAssembly {
  const data = CELESTIAL_BODIES[id];
  const r = data.sceneRadius;
  const textures = createPlanetTextures(id, maxAnisotropy, isSoftwareGl);

  const root = new THREE.Group();
  root.name = `body:${id}`;

  const axialGroup = new THREE.Group();
  axialGroup.rotation.z = THREE.MathUtils.degToRad(data.axialTiltDeg);
  root.add(axialGroup);

  const segs = 72;
  const sphereGeo = new THREE.SphereGeometry(r, segs, segs);

  // Exact IAU 2015 rotational flattening (1 - f, where f = (R_eq - R_pol) / R_eq)
  const oblatenessScaleY =
    id === 'saturn'
      ? 0.90204
      : id === 'jupiter'
        ? 0.93513
        : id === 'uranus'
          ? 0.97707
          : id === 'neptune'
            ? 0.98292
            : id === 'mars'
              ? 0.99411
              : id === 'earth'
                ? 0.99665
                : 1.0;

  const isGasOrIceGiant = id === 'jupiter' || id === 'saturn' || id === 'uranus' || id === 'neptune';
  const isRegolithWorld = id === 'mercury' || id === 'mars';
  const hasRings = id === 'saturn' || id === 'uranus';
  // Exact IAU main ring radial spans (Saturn C-to-A outer edge: 1.24–2.27 R_s; Uranus 6-to-epsilon: 1.50–2.00 R_u)
  const ringInnerR = id === 'saturn' ? r * 1.24 : r * 1.50;
  const ringOuterR = id === 'saturn' ? r * 2.27 : r * 2.00;

  const planetShaderUniforms: NonNullable<PlanetAssembly['planetShaderUniforms']> = {
    uSunPos: { value: new THREE.Vector3(0, 0, 0) },
    uPlanetPos: { value: new THREE.Vector3(0, 0, 0) },
    uTime: { value: 0 },
    uCloudRotY: { value: 0 },
    uNightMap: { value: null },
    uHasNightMap: { value: 0.0 },
    uSpecMap: { value: null },
    uHasSpecMap: { value: 0.0 },
    uCloudMap: { value: textures.cloudMap ?? null },
    uHasCloudMap: { value: textures.cloudMap ? 1.0 : 0.0 },
    uRingMap: { value: textures.ringMap ?? null },
    uHasRingMap: { value: textures.ringMap ? 1.0 : 0.0 },
  };

  const surfaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.map,
    bumpMap: textures.bumpMap,
    bumpScale: id === 'mercury' || id === 'mars' ? 0.052 : 0.022,
    roughnessMap: id === 'earth' ? null : textures.roughnessMap,
    roughness: id === 'earth' ? 0.72 : isGasOrIceGiant ? 0.78 : 0.92,
    metalness: id === 'mercury' ? 0.06 : 0.01,
    clearcoat: id === 'earth' ? 0.32 : id === 'uranus' || id === 'neptune' ? 0.1 : 0.0,
    clearcoatRoughness: id === 'earth' ? 0.24 : 0.48,
    sheen: isGasOrIceGiant || id === 'venus' ? 0.22 : 0.0,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(data.accentColor),
    envMapIntensity: 0.025,
  });
  surfaceMat.customProgramCacheKey = () => `planet-photoreal-${id}`;

  if (id === 'earth') {
    surfaceMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = planetShaderUniforms.uSunPos;
      shader.uniforms.uTime = planetShaderUniforms.uTime;
      shader.uniforms.uCloudRotY = planetShaderUniforms.uCloudRotY;
      shader.uniforms.uNightMap = planetShaderUniforms.uNightMap;
      shader.uniforms.uHasNightMap = planetShaderUniforms.uHasNightMap;
      shader.uniforms.uSpecMap = planetShaderUniforms.uSpecMap;
      shader.uniforms.uHasSpecMap = planetShaderUniforms.uHasSpecMap;
      shader.uniforms.uCloudMap = planetShaderUniforms.uCloudMap;
      shader.uniforms.uHasCloudMap = planetShaderUniforms.uHasCloudMap;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vEarthWorldPos;
           varying vec3 vEarthWorldNormal;
           varying vec3 vEarthLocalPos;
           varying vec2 vEarthUv;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vEarthLocalPos = normalize(position);
           vEarthWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vEarthWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);
           vEarthUv = uv;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           uniform float uTime;
           uniform float uCloudRotY;
           uniform sampler2D uNightMap;
           uniform float uHasNightMap;
           uniform sampler2D uSpecMap;
           uniform float uHasSpecMap;
           uniform sampler2D uCloudMap;
           uniform float uHasCloudMap;
           varying vec3 vEarthWorldPos;
           varying vec3 vEarthWorldNormal;
           varying vec3 vEarthLocalPos;
           varying vec2 vEarthUv;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           if (uHasSpecMap > 0.5) {
             float oceanMask = smoothstep(0.22, 0.72, texture2D(uSpecMap, vEarthUv).r);
             roughnessFactor = mix(0.88, 0.13, oceanMask);
           }`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           if (uHasCloudMap > 0.5) {
             vec3 sunDir = normalize(uSunPos - vEarthWorldPos);
             vec3 nW = normalize(vEarthWorldNormal);
             float sunFacing = dot(nW, sunDir);
             if (sunFacing > -0.05) {
               vec2 cloudUv = vec2(fract(vEarthUv.x - uCloudRotY / 6.2831853 + 0.004 * (1.0 - sunFacing)), vEarthUv.y);
               float cloudDen = texture2D(uCloudMap, cloudUv).r;
               float cloudShadow = 1.0 - smoothstep(0.28, 0.85, cloudDen) * 0.52 * smoothstep(-0.05, 0.35, sunFacing);
               reflectedLight.directDiffuse *= cloudShadow;
               reflectedLight.directSpecular *= cloudShadow;
             }
           }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           vec3 sunDirE = normalize(uSunPos - vEarthWorldPos);
           float sunFacingE = dot(normalize(vEarthWorldNormal), sunDirE);
           float nightMask = smoothstep(0.12, -0.22, sunFacingE);
           if (uHasNightMap > 0.5) {
             vec3 cityLights = texture2D(uNightMap, vEarthUv).rgb;
             totalEmissiveRadiance += cityLights * nightMask * vec3(1.22, 0.96, 0.64) * 1.65;
           }
           // Subtle polar aurora oval at magnetic latitudes (|lat| ~ 65-78 deg)
           float absLat = abs(vEarthLocalPos.y);
           float aurBand = exp(-pow((absLat - 0.915) / 0.036, 2.0));
           float lonA = atan(vEarthLocalPos.z, vEarthLocalPos.x);
           float curtain = 0.5 + 0.5 * sin(lonA * 7.0 + uTime * 0.9 + sin(lonA * 3.0 - uTime * 0.4) * 2.2);
           float aurMask = aurBand * pow(curtain, 2.2) * (0.35 + 0.65 * nightMask);
           vec3 aurCol = mix(vec3(0.12, 0.95, 0.56), vec3(0.58, 0.25, 0.98), smoothstep(0.92, 0.96, absLat));
           totalEmissiveRadiance += aurCol * aurMask * 0.42;`
        );
    };
  } else if (isGasOrIceGiant) {
    surfaceMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = planetShaderUniforms.uSunPos;
      shader.uniforms.uPlanetPos = planetShaderUniforms.uPlanetPos;
      shader.uniforms.uTime = planetShaderUniforms.uTime;
      shader.uniforms.uRingMap = planetShaderUniforms.uRingMap;
      shader.uniforms.uHasRingMap = planetShaderUniforms.uHasRingMap;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vGasWorldPos;
           varying vec3 vGasLocalPos;
           varying vec3 vRingAxisWorld;
           varying vec2 vGasUv;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vGasLocalPos = normalize(position);
           vGasWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vRingAxisWorld = normalize((modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
           vGasUv = uv;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           uniform vec3 uPlanetPos;
           uniform float uTime;
           uniform sampler2D uRingMap;
           uniform float uHasRingMap;
           varying vec3 vGasWorldPos;
           varying vec3 vGasLocalPos;
           varying vec3 vRingAxisWorld;
           varying vec2 vGasUv;`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             float latZ = vGasLocalPos.y;
             float shear = sin(latZ * 11.0) * uTime * 0.0032 + cos(latZ * 23.0) * uTime * 0.0014;
             float eddy = sin(vGasUv.x * 32.0 + latZ * 18.0 + uTime * 0.35) * 0.0014;
             vec4 sampledDiffuseColor = texture2D(map, vec2(fract(vGasUv.x + shear), clamp(vGasUv.y + eddy, 0.002, 0.998)));
             diffuseColor *= sampledDiffuseColor;
           #endif`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           ${
             hasRings
               ? `if (uHasRingMap > 0.5) {
                    vec3 toSun = normalize(uSunPos - vGasWorldPos);
                    vec3 rel = vGasWorldPos - uPlanetPos;
                    // Intersect sunlight ray with tilted ring plane (local axial Y axis transformed to world)
                    vec3 ringNormal = normalize(vRingAxisWorld);
                    float denom = dot(toSun, ringNormal);
                    if (abs(denom) > 1e-4) {
                      float tHit = -dot(rel, ringNormal) / denom;
                      if (tHit > 0.0) {
                        vec3 hitP = rel + toSun * tHit;
                        float hr = length(hitP);
                        if (hr > ${ringInnerR.toFixed(3)} && hr < ${ringOuterR.toFixed(3)}) {
                          float ru = (hr - ${ringInnerR.toFixed(3)}) / ${(ringOuterR - ringInnerR).toFixed(3)};
                          float rAlpha = texture2D(uRingMap, vec2(clamp(ru, 0.01, 0.99), 0.5)).a;
                          float rShadow = 1.0 - clamp(rAlpha * 0.92, 0.0, 0.88);
                          reflectedLight.directDiffuse *= rShadow;
                          reflectedLight.directSpecular *= rShadow;
                        }
                      }
                    }
                  }`
               : ''
           }`
        );
    };
  } else if (isRegolithWorld) {
    // Lommel-Seeliger lunar/regolith opposition backscatter flattening for dusty cratered surfaces
    surfaceMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = planetShaderUniforms.uSunPos;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRegWorldPos;
           varying vec3 vRegWorldNormal;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vRegWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vRegWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           varying vec3 vRegWorldPos;
           varying vec3 vRegWorldNormal;`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           vec3 nReg = normalize(vRegWorldNormal);
           vec3 lReg = normalize(uSunPos - vRegWorldPos);
           vec3 vReg = normalize(cameraPosition - vRegWorldPos);
           float ndlReg = max(0.0, dot(nReg, lReg));
           float ndvReg = max(0.05, dot(nReg, vReg));
           float lommel = 1.25 / max(0.32, ndlReg + ndvReg);
           reflectedLight.directDiffuse *= mix(1.0, lommel, 0.34);`
        );
    };
  }

  const surfaceMesh = new THREE.Mesh(sphereGeo, surfaceMat);
  surfaceMesh.scale.y = oblatenessScaleY;
  // Saturn uses analytic Cassini ring shadows on its cloud deck; enable shadow map receiving on Earth only
  // while Saturn & Earth both cast shadows for ring-on-moon and lunar/solar eclipse transits.
  surfaceMesh.castShadow = id === 'earth' || id === 'saturn';
  surfaceMesh.receiveShadow = id === 'earth';
  axialGroup.add(surfaceMesh);

  // Async hydrate NASA/Solar-System-3D/Solar System Scope planetary maps (normal-map preferred with bump fallback)
  const anisoOpts = { maxAnisotropy, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping };
  if (id === 'mercury') {
    loadRepoTexture('/textures/mercury.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
    loadRepoTexture('/textures/mercurybump.jpg', { ...anisoOpts, srgb: false }).then((t) => {
      if (t && !surfaceMat.normalMap) { surfaceMat.bumpMap = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'venus') {
    loadRepoTexture('/textures/venusmap.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
    loadRepoTexture('/textures/venusbump.jpg', { ...anisoOpts, srgb: false }).then((t) => {
      if (t && !surfaceMat.normalMap) { surfaceMat.bumpMap = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'earth') {
    loadRepoTexture('/textures/earth_daymap.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
    loadRepoTexture('/textures/earth_normalmap.png', { ...anisoOpts, srgb: false }).then((t) => {
      if (t) {
        surfaceMat.bumpMap = null;
        surfaceMat.normalMap = t;
        surfaceMat.normalScale.set(0.95, 0.95);
        surfaceMat.needsUpdate = true;
      }
    });
    loadRepoTexture('/textures/earth_specularmap.jpg', { ...anisoOpts, srgb: false }).then((t) => {
      if (t) {
        planetShaderUniforms.uSpecMap.value = t;
        planetShaderUniforms.uHasSpecMap.value = 1.0;
      }
    });
    loadRepoTexture('/textures/earth_nightmap.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) {
        planetShaderUniforms.uNightMap.value = t;
        planetShaderUniforms.uHasNightMap.value = 1.0;
      }
    });
  } else if (id === 'mars') {
    loadRepoTexture('/textures/marsmap.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
    loadRepoTexture('/textures/marsbump.jpg', { ...anisoOpts, srgb: false }).then((t) => {
      if (t && !surfaceMat.normalMap) { surfaceMat.bumpMap = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'jupiter') {
    loadRepoTexture('/textures/jupiter.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'saturn') {
    loadRepoTexture('/textures/saturnmap.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'uranus') {
    loadRepoTexture('/textures/uranus.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
  } else if (id === 'neptune') {
    loadRepoTexture('/textures/neptune.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) { surfaceMat.map = t; surfaceMat.needsUpdate = true; }
    });
  }

  // Translucent Cloud Layers (Earth & Venus)
  let cloudMesh: THREE.Mesh | undefined;
  if (id === 'earth' && textures.cloudMap) {
    const cloudGeo = new THREE.SphereGeometry(r * 1.018, segs, segs);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.cloudMap,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    cloudMesh.renderOrder = 2;
    axialGroup.add(cloudMesh);

    loadRepoTexture('/textures/earth_atmosphere.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) {
        cloudMat.map = t;
        cloudMat.alphaMap = t;
        cloudMat.opacity = 0.84;
        cloudMat.needsUpdate = true;
        planetShaderUniforms.uCloudMap.value = t;
        planetShaderUniforms.uHasCloudMap.value = 1.0;
      }
    });
  } else if (id === 'venus') {
    const venusCloudGeo = new THREE.SphereGeometry(r * 1.015, segs, segs);
    const venusCloudMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.02,
    });
    cloudMesh = new THREE.Mesh(venusCloudGeo, venusCloudMat);
    cloudMesh.renderOrder = 2;
    axialGroup.add(cloudMesh);

    loadRepoTexture('/textures/venus_atmosphere.jpg', { ...anisoOpts, srgb: true }).then((t) => {
      if (t) {
        venusCloudMat.map = t;
        venusCloudMat.alphaMap = t;
        venusCloudMat.opacity = 0.74;
        venusCloudMat.needsUpdate = true;
      }
    });
  }

  let atmosphereMesh: THREE.Mesh | undefined;
  let atmosphereOuterMesh: THREE.Mesh | undefined;
  let atmosphereUniforms: PlanetAssembly['atmosphereUniforms'];
  const atmoConfig: Partial<
    Record<
      PlanetId,
      {
        color: string;
        twilight: string;
        scaleHeight: number;
        mieG: number;
        intensity: number;
        outerScale: number;
      }
    >
  > = {
    venus: { color: '#FDE68A', twilight: '#FB923C', scaleHeight: 0.34, mieG: 0.66, intensity: 0.62, outerScale: 1.11 },
    earth: { color: '#38BDF8', twilight: '#F97316', scaleHeight: 0.28, mieG: 0.76, intensity: 0.84, outerScale: 1.115 },
    mars: { color: '#FB923C', twilight: '#F43F5E', scaleHeight: 0.30, mieG: 0.62, intensity: 0.42, outerScale: 1.09 },
    jupiter: { color: '#FDBA74', twilight: '#F59E0B', scaleHeight: 0.32, mieG: 0.55, intensity: 0.28, outerScale: 1.085 },
    saturn: { color: '#FDE047', twilight: '#F59E0B', scaleHeight: 0.32, mieG: 0.55, intensity: 0.26, outerScale: 1.085 },
    uranus: { color: '#67E8F9', twilight: '#38BDF8', scaleHeight: 0.30, mieG: 0.58, intensity: 0.46, outerScale: 1.095 },
    neptune: { color: '#60A5FA', twilight: '#818CF8', scaleHeight: 0.30, mieG: 0.60, intensity: 0.54, outerScale: 1.10 },
  };
  const cfg = atmoConfig[id];
  if (cfg) {
    const sharedSunPos = { value: new THREE.Vector3(0, 0, 0) };
    const sharedPlanetPos = { value: new THREE.Vector3(0, 0, 0) };
    const sharedTime = { value: 0 };
    const sharedIntensity = { value: 1.0 };
    atmosphereUniforms = {
      uSunPos: sharedSunPos,
      uPlanetPos: sharedPlanetPos,
      uTime: sharedTime,
      uIntensity: sharedIntensity,
    };

    const atmoInnerGeo = new THREE.SphereGeometry(r * 1.028, 40, 40);
    const atmoInnerMat = createPlanetaryAtmosphereMaterial({
      dayColor: cfg.color,
      twilightColor: cfg.twilight,
      planetRadius: r,
      atmoRadius: r * cfg.outerScale,
      scaleHeightFrac: cfg.scaleHeight,
      mieG: cfg.mieG,
      intensity: cfg.intensity * 0.75,
      isOuter: false,
      sharedSunPos,
      sharedPlanetPos,
      sharedTime,
      sharedIntensity,
    });
    atmosphereMesh = new THREE.Mesh(atmoInnerGeo, atmoInnerMat);
    atmosphereMesh.scale.y = oblatenessScaleY;
    atmosphereMesh.renderOrder = 3;
    axialGroup.add(atmosphereMesh);

    const atmoOuterGeo = new THREE.SphereGeometry(r * cfg.outerScale, 40, 40);
    const atmoOuterMat = createPlanetaryAtmosphereMaterial({
      dayColor: cfg.color,
      twilightColor: cfg.twilight,
      planetRadius: r,
      atmoRadius: r * cfg.outerScale,
      scaleHeightFrac: cfg.scaleHeight,
      mieG: cfg.mieG,
      intensity: cfg.intensity * 1.05,
      isOuter: true,
      sharedSunPos,
      sharedPlanetPos,
      sharedTime,
      sharedIntensity,
    });
    atmosphereOuterMesh = new THREE.Mesh(atmoOuterGeo, atmoOuterMat);
    atmosphereOuterMesh.scale.y = oblatenessScaleY;
    atmosphereOuterMesh.renderOrder = 4;
    axialGroup.add(atmosphereOuterMesh);
  }

  // Planetary Ring Systems with Ray-Sphere Planet-Cast Umbra/Penumbra + Ice Phase Scattering
  let ringShadowUniforms: PlanetAssembly['ringShadowUniforms'];
  if ((id === 'saturn' || id === 'uranus') && textures.ringMap) {
    const innerR = ringInnerR;
    const outerR = ringOuterR;
    const ringGeo = new THREE.RingGeometry(innerR, outerR, 144, 2);

    const posAttr = ringGeo.attributes.position;
    const uvAttr = ringGeo.attributes.uv;
    const v3 = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      v3.fromBufferAttribute(posAttr, i);
      const dist = v3.length();
      const radialU = (dist - innerR) / (outerR - innerR);
      uvAttr.setXY(i, radialU, 0.5);
    }
    uvAttr.needsUpdate = true;

    ringShadowUniforms = {
      uSunPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetPos: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetRadius: { value: r },
    };

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.ringMap,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.02,
    });
    ringMat.customProgramCacheKey = () => `planet-ring-photoreal-${id}`;

    ringMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunPos = ringShadowUniforms!.uSunPos;
      shader.uniforms.uPlanetPos = ringShadowUniforms!.uPlanetPos;
      shader.uniforms.uPlanetRadius = ringShadowUniforms!.uPlanetRadius;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRingWorldPos;
           varying float vRingRadialU;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vRingWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vRingRadialU = uv.x;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform vec3 uSunPos;
           uniform vec3 uPlanetPos;
           uniform float uPlanetRadius;
           varying vec3 vRingWorldPos;
           varying float vRingRadialU;`
        )
        .replace(
          '#include <dithering_fragment>',
          `vec3 toSun = normalize(uSunPos - vRingWorldPos);
           vec3 toView = normalize(cameraPosition - vRingWorldPos);
           vec3 relP = vRingWorldPos - uPlanetPos;
           float proj = dot(relP, toSun);
           float shadowFactor = 1.0;
           if (proj < 0.0) {
             float perpDist = length(relP - toSun * proj);
             shadowFactor = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.06, perpDist);
           }
           // Ice crystal opposition surge (Seeliger effect) + forward scattering sheen
           float cosPhase = dot(toSun, toView);
           float oppSurge = 1.0 + 0.28 * pow(max(0.0, cosPhase), 6.0);
           float forwardScatter = 1.0 + 0.24 * pow(max(0.0, -cosPhase), 4.0);
           float microRinglets = 0.92 + 0.08 * sin(vRingRadialU * 220.0);
           gl_FragColor.rgb *= (0.025 + 0.975 * shadowFactor) * oppSurge * forwardScatter * microRinglets;
           #include <dithering_fragment>`
        );
    };

    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.renderOrder = 4;
    if (id === 'saturn') {
      ringMesh.castShadow = true;
      ringMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: textures.ringMap,
        alphaTest: 0.25,
        side: THREE.DoubleSide,
      });
    }
    axialGroup.add(ringMesh);

    const ringUrl = id === 'saturn' ? '/textures/saturn_ring.png' : '/textures/uranus_ring.png';
    loadRepoTexture(ringUrl, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }).then((t) => {
      if (t) {
        const radialTex = normalizeRingTextureToRadialStrip(t, maxAnisotropy);
        ringMat.map = radialTex;
        ringMat.needsUpdate = true;
        if (id === 'saturn' && ringMesh.customDepthMaterial instanceof THREE.MeshDepthMaterial) {
          ringMesh.customDepthMaterial.map = radialTex;
          ringMesh.customDepthMaterial.needsUpdate = true;
        }
        planetShaderUniforms.uRingMap.value = radialTex;
        planetShaderUniforms.uHasRingMap.value = 1.0;
      }
    });
  }

  // Major Moons (NASA surface maps + 3D GLB asteroid moons Phobos & Deimos + Io tidal glow)
  const moons: MoonAssembly[] = [];
  const moonBaseGeo = new THREE.SphereGeometry(1, 24, 24);
  data.moons.forEach((mSpec) => {
    const moonOrbitGroup = new THREE.Group();
    moonOrbitGroup.rotation.x = THREE.MathUtils.degToRad(mSpec.inclinationDeg);

    const orbitRadius = r * mSpec.orbitRadiusMult;
    const moonEcc = MOON_ECCENTRICITY[mSpec.id] ?? 0.004;
    const moonPeriapsis = orbitRadius * (1 - moonEcc);
    const moonOrbitRing = new THREE.LineLoop(
      createEllipticalOrbitGeometry(orbitRadius, moonEcc, 64),
      new THREE.LineBasicMaterial({
        color: mSpec.color,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      })
    );
    moonOrbitGroup.add(moonOrbitRing);

    const moonPivot = new THREE.Group();
    const moonTex = createMoonTextures(mSpec.id, maxAnisotropy, isSoftwareGl);
    const moonMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: moonTex.map,
      bumpMap: moonTex.bumpMap,
      bumpScale: 0.042,
      roughness: mSpec.id === 'enceladus' || mSpec.id === 'europa' ? 0.32 : 0.92,
      metalness: 0.02,
      envMapIntensity: 0.02,
      emissive: mSpec.id === 'io' ? new THREE.Color(0xff5a14) : new THREE.Color(0x000000),
      emissiveIntensity: mSpec.id === 'io' ? 0.24 : 0.0,
    });
    const moonGeo = mSpec.id === 'moon' ? new THREE.SphereGeometry(1, 32, 24) : moonBaseGeo;
    const moonMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(
      moonGeo,
      moonMat
    );
    moonMesh.name = `moon-${mSpec.id}`;
    moonMesh.castShadow = id === 'earth' || id === 'saturn';
    moonMesh.receiveShadow = id === 'earth' || id === 'saturn';
    const moonRadius = Math.max(0.085, r * mSpec.radiusRatio);
    moonMesh.scale.setScalar(moonRadius);
    moonMesh.position.set(moonPeriapsis, 0, 0);
    moonPivot.add(moonMesh);

    // Async hydrate NASA maps & 3D GLB models for specific moons
    const mAniso = { maxAnisotropy, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping };
    if (mSpec.id === 'moon') {
      loadRepoTexture('/textures/moon.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.needsUpdate = true; }
      });
      loadRepoTexture('/textures/moonbump.jpg', { ...mAniso, srgb: false }).then((t) => {
        if (t && !moonMat.normalMap) { moonMat.bumpMap = t; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'io') {
      loadRepoTexture('/textures/jupiterIo.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'europa') {
      loadRepoTexture('/textures/jupiterEuropa.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'ganymede') {
      loadRepoTexture('/textures/jupiterGanymede.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'callisto') {
      loadRepoTexture('/textures/jupiterCallisto.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'enceladus') {
      loadRepoTexture('/textures/haumea.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.roughness = 0.58; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'titan') {
      loadRepoTexture('/textures/venus_atmosphere.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.color.set('#e8b86d'); moonMat.roughness = 0.88; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'titania') {
      loadRepoTexture('/textures/ceres.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.roughness = 0.92; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'triton') {
      loadRepoTexture('/textures/eris.jpg', { ...mAniso, srgb: true }).then((t) => {
        if (t) { moonMat.map = t; moonMat.roughness = 0.74; moonMat.needsUpdate = true; }
      });
    } else if (mSpec.id === 'phobos' || mSpec.id === 'deimos') {
      const glbUrl = mSpec.id === 'phobos' ? '/models/phobos.glb' : '/models/deimos.glb';
      const delayMs = mSpec.id === 'phobos' ? 350 : 650;
      window.setTimeout(() => {
        loadNormalizedGltfParts(glbUrl).then((asset) => {
          if (asset && asset.parts.length > 0) {
            const part = asset.parts[0];
            moonMesh.geometry = part.geometry;
            if (part.map) {
              moonMat.map = part.map;
            }
            if (part.normalMap) {
              moonMat.normalMap = part.normalMap;
              moonMat.bumpMap = null;
            } else if (part.bumpMap) {
              moonMat.bumpMap = part.bumpMap;
            }
            moonMat.roughness = 0.94;
            moonMat.needsUpdate = true;
          }
        });
      }, delayMs);
    }

    const moonSelectionRing = new THREE.LineLoop(
      createCircleRingGeometry(moonRadius * 1.72, 36),
      new THREE.LineBasicMaterial({
        color: mSpec.color,
        transparent: true,
        opacity: 0.0,
      })
    );
    moonSelectionRing.position.set(moonPeriapsis, 0, 0);
    moonPivot.add(moonSelectionRing);

    const moonHitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.32, moonRadius * 1.9), 10, 10),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      })
    );
    moonHitProxy.position.set(moonPeriapsis, 0, 0);
    moonHitProxy.userData.bodyId = mSpec.id as CelestialBodyId;
    moonPivot.add(moonHitProxy);

    moonOrbitGroup.add(moonPivot);
    axialGroup.add(moonOrbitGroup);

    moons.push({
      id: mSpec.id,
      parentId: id,
      pivot: moonPivot,
      mesh: moonMesh,
      hitProxy: moonHitProxy,
      selectionRing: moonSelectionRing,
      sceneRadius: moonRadius,
      orbitalPeriodDays: mSpec.orbitalPeriodDays,
      orbitSemiMajorAxis: orbitRadius,
      orbitEccentricity: moonEcc,
      orbitMeanAnomaly: 0,
    });
  });

  // Tactical 3D Gimbal Reticle Group (outer ring + rotating ticks)
  const reticleRadius = id === 'saturn' ? r * 2.58 : id === 'uranus' ? r * 2.15 : r * 1.48;
  const selectionGroup = new THREE.Group();
  const selectionRing = new THREE.LineLoop(
    createCircleRingGeometry(reticleRadius, 72),
    new THREE.LineBasicMaterial({
      color: data.accentColor,
      transparent: true,
      opacity: 0.0,
    })
  );
  selectionGroup.add(selectionRing);

  const selectionTicks = new THREE.LineSegments(
    createReticleTicksGeometry(reticleRadius, 12),
    new THREE.LineBasicMaterial({
      color: data.accentColor,
      transparent: true,
      opacity: 0.0,
    })
  );
  selectionGroup.add(selectionTicks);
  root.add(selectionGroup);

  // Orbital Physics Vectors (Emerald Velocity Tangent + Amber Solar Gravity + Violet N-Body Perturbation)
  const vecLen = Math.max(2.6, r * 2.3);
  const velocityArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 0, 0),
    vecLen,
    0x34d399,
    vecLen * 0.24,
    vecLen * 0.13
  );
  velocityArrow.visible = false;
  root.add(velocityArrow);

  const gravityArrow = new THREE.ArrowHelper(
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 0),
    vecLen * 0.85,
    0xf59e0b,
    vecLen * 0.22,
    vecLen * 0.12
  );
  gravityArrow.visible = false;
  root.add(gravityArrow);

  const nBodyArrow = new THREE.ArrowHelper(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, 0),
    vecLen * 0.65,
    0xa78bfa,
    vecLen * 0.18,
    vecLen * 0.1
  );
  nBodyArrow.visible = false;
  root.add(nBodyArrow);

  const hitRadius =
    id === 'saturn'
      ? Math.max(2.2, r * 2.15)
      : id === 'uranus'
        ? Math.max(1.8, r * 1.75)
        : Math.max(1.55, r * 1.45);
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(hitRadius, 14, 14),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  hitProxy.userData.bodyId = id as CelestialBodyId;
  root.add(hitProxy);

  const orbitPositions = sampleOrbitPath(id, initialJd, 240);
  const orbitGeo = new THREE.BufferGeometry();
  orbitGeo.setAttribute('position', new THREE.BufferAttribute(orbitPositions, 3));
  attachOrbitArcLengthAttribute(orbitGeo, true);
  const baseOrbitColor = new THREE.Color(data.accentColor);
  const pIdx = Math.max(0, PLANET_ORDER.indexOf(id));
  const orbitMaterial = createKeplerianOrbitMaterial({
    color: baseOrbitColor,
    opacity: 0.34,
    dashCount: Math.round(30 + pIdx * 5),
    dutyCycle: 0.56,
    flowSpeed: Math.max(0.018, 0.062 - pIdx * 0.0055),
    pulseSpeed: Math.max(0.038, 0.115 - pIdx * 0.01),
    phaseOffset: pIdx * 0.19,
  });
  const orbitLine = new THREE.LineLoop(orbitGeo, orbitMaterial);
  orbitLine.name = `orbit:${id}`;

  // Subtle apsis (q perihelion / Q aphelion) and ecliptic node (☊ / ☋) diamond markers (gated by Show guides)
  const orbitGuides = new THREE.Group();
  orbitGuides.name = `orbit-guides:${id}`;
  orbitGuides.visible = false;
  if (data.elements) {
    const keyPts = computeOrbitKeyPoints(data.elements, initialJd, 'comparison');
    const pipSize = 0.18 + pIdx * 0.025;
    const pipGeo = new THREE.SphereGeometry(pipSize, 10, 10);
    const makePip = (
      name: string,
      pt: { sceneX: number; sceneY: number; sceneZ: number },
      hex: number,
      opacity: number
    ) => {
      const m = new THREE.Mesh(
        pipGeo,
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity,
          depthWrite: false,
        })
      );
      m.name = name;
      m.position.set(pt.sceneX, pt.sceneY, pt.sceneZ);
      orbitGuides.add(m);
    };
    makePip('perihelion', keyPts.perihelion, 0xfbbf24, 0.55);
    makePip('aphelion', keyPts.aphelion, 0x60a5fa, 0.42);
    makePip('ascendingNode', keyPts.ascendingNode, 0x94a3b8, 0.34);
    makePip('descendingNode', keyPts.descendingNode, 0x64748b, 0.28);
  }
  orbitLine.add(orbitGuides);

  // Dynamic ecliptic drop-line connecting inclined planet position straight down to y=0 plane
  const dropLineGeo = new THREE.BufferGeometry();
  dropLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const dropLineMat = new THREE.LineBasicMaterial({
    color: data.accentColor,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const dropLine = new THREE.Line(dropLineGeo, dropLineMat);
  dropLine.name = `orbit-dropline:${id}`;
  dropLine.visible = false;
  dropLine.frustumCulled = false;
  orbitLine.add(dropLine);

  return {
    id,
    root,
    axialGroup,
    surfaceMesh,
    cloudMesh,
    atmosphereMesh,
    atmosphereOuterMesh,
    atmosphereUniforms,
    planetShaderUniforms,
    ringShadowUniforms,
    selectionGroup,
    selectionRing,
    selectionTicks,
    velocityArrow,
    gravityArrow,
    nBodyArrow,
    hitProxy,
    moons,
    orbitLine,
    orbitMaterial,
    orbitGuides,
    dropLine,
    dropLineMat,
    baseOrbitColor,
  };
}

export interface AsteroidBeltPhysicsHandle {
  group: THREE.Group;
  state: AsteroidPhysicsState;
  /** Repositions belt bodies cleanly for true-1to1 or compact spacing without distorting rock sizes. */
  setScaleMode: (mode: 'true-1to1' | 'comparison') => void;
  /** Advances belt collision impulses against player vehicle, neighboring asteroids, and solid planets. */
  step: (params: {
    dt: number;
    shipActive: boolean;
    shipSolarPos: THREE.Vector3;
    shipSolarVel: THREE.Vector3;
    outShipRecoil: THREE.Vector3;
    shipRadius?: number;
    obstacles?: ReadonlyArray<SolidBodyObstacle>;
  }) => number;
}

/**
 * Builds the Main Asteroid Belt (2.15 - 3.30 AU) as a Group of instanced rocky meshes
 * with live typed-array collision physics, mutual asteroid-asteroid collisions, solid
 * planet bounce obstacles, hit-flash glow, tumble damping, and impact sparks.
 * Works identically on the sculpted fallback dodecahedra and upgraded GLB rock packs.
 */
function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

function createSculptedRockVariants(baseRadius: number, count = 4): THREE.BufferGeometry[] {
  const variants: THREE.BufferGeometry[] = [];
  for (let v = 0; v < count; v++) {
    const geo =
      v % 2 === 0
        ? new THREE.IcosahedronGeometry(baseRadius, 1) // 80 tris
        : new THREE.DodecahedronGeometry(baseRadius, 0); // 36 tris
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const hash = Math.sin(p.x * 19.3 + p.y * 37.7 + p.z * 53.1 + v * 11.7) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const jitter = 0.78 + frac * 0.44;
      const stretchX = v === 1 ? 1.32 : v === 2 ? 0.84 : 1.08;
      const stretchY = v === 0 ? 0.74 : v === 3 ? 1.18 : 0.88;
      p.multiplyScalar(jitter);
      p.x *= stretchX;
      p.y *= stretchY;
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    variants.push(geo);
  }
  return variants;
}

export function createAsteroidBeltWithPhysics(count = 1800): AsteroidBeltPhysicsHandle {
  const group = new THREE.Group();
  group.name = 'asteroid-belt';

  const state = createAsteroidPhysicsState(count);
  const fallbackGeo = createSculptedRockVariants(0.088, 1)[0];
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.08,
    envMapIntensity: 0.14,
  });

  const rockAU = new Float32Array(count);
  const rockAngle = new Float32Array(count);
  const rockY = new Float32Array(count);
  const matrices: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];
  const dummy = new THREE.Object3D();
  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let curBeltInnerR = auToSceneRadius(2.05);
  let curBeltOuterR = auToSceneRadius(3.45);
  const beltHalfHeight = 1.45;

  for (let i = 0; i < count; i++) {
    const rAU = 2.15 + rand() * 1.15;
    const angle = rand() * Math.PI * 2;
    const spreadY = (rand() - 0.5) * 1.6;
    const rx = rand() * Math.PI;
    const ry = rand() * Math.PI;
    const rz = rand() * Math.PI;
    const sx = 0.6 + rand() * 0.85;
    const sy = 0.5 + rand() * 0.75;
    const sz = 0.6 + rand() * 0.85;

    let rScene = auToSceneRadius(rAU);
    let px = Math.cos(angle) * rScene;
    let py = spreadY;
    let pz = Math.sin(angle) * rScene;
    // Light overlap-avoidance pass keeps initial belt clean with zero frame-1 explosions
    const estR = 0.092 * ((sx + sy + sz) / 3);
    for (let attempt = 0; attempt < 5; attempt++) {
      let overlapped = false;
      for (let j = Math.max(0, i - 48); j < i; j++) {
        const j3 = j * 3;
        const dx = px - state.pos[j3];
        const dy = py - state.pos[j3 + 1];
        const dz = pz - state.pos[j3 + 2];
        const minGap = (estR + state.radius[j]) * 1.18;
        if (dx * dx + dy * dy + dz * dz < minGap * minGap) {
          overlapped = true;
          break;
        }
      }
      if (!overlapped) break;
      const altA = angle + (attempt + 1) * 0.21;
      px = Math.cos(altA) * rScene;
      pz = Math.sin(altA) * rScene;
    }

    rockAU[i] = rAU;
    rockAngle[i] = Math.atan2(pz, px);
    rockY[i] = py;

    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    registerAsteroidBody(state, i, px, py, pz, rx, ry, rz, sx, sy, sz, 0.092);

    const baseColor = new THREE.Color();
    const typeRoll = rand();
    if (typeRoll < 0.5) {
      const s = 0.24 + rand() * 0.14;
      baseColor.setRGB(s, s * 0.95, s * 0.92);
    } else if (typeRoll < 0.85) {
      const s = 0.36 + rand() * 0.18;
      baseColor.setRGB(s * 1.18, s * 0.92, s * 0.68);
    } else {
      const s = 0.42 + rand() * 0.16;
      baseColor.setRGB(s * 1.05, s * 1.02, s * 0.96);
    }
    colors.push(baseColor);
  }

  const fallbackMesh = new THREE.InstancedMesh(fallbackGeo, mat, count);
  for (let i = 0; i < count; i++) {
    fallbackMesh.setMatrixAt(i, matrices[i]);
    fallbackMesh.setColorAt(i, colors[i]);
  }
  fallbackMesh.instanceMatrix.needsUpdate = true;
  if (fallbackMesh.instanceColor) fallbackMesh.instanceColor.needsUpdate = true;
  fallbackMesh.computeBoundingSphere();
  fallbackMesh.frustumCulled = false;
  group.add(fallbackMesh);

  // Active instanced buckets: starts with [fallbackMesh], swapped seamlessly when GLBs load
  let activeMeshes: THREE.InstancedMesh[] = [fallbackMesh];
  let bucketScaleFactor = 1.0; // GLB parts are scaled by 0.118 to match fallback asteroid size
  const wasFlashing = new Uint8Array(count);
  let lastScaleMode: 'true-1to1' | 'comparison' = 'comparison';
  const dirtyIndices: number[] = [];
  const dirtyBuckets = new Uint8Array(12);
  const dirtyColorBuckets = new Uint8Array(12);
  const recoilScratch = { dvx: 0, dvy: 0, dvz: 0 };
  const updateDummy = new THREE.Object3D();
  const flashColorScratch = new THREE.Color();
  const impactFlashTint = new THREE.Color('#ffd38a');
  const spatialHash = createSpatialHashBuffers(count, 1.4, 8192);
  const onMutualImpact = (ev: {
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    speed: number;
  }) => {
    spawnSparks(ev.x, ev.y, ev.z, ev.nx, ev.ny, ev.nz, ev.speed);
  };

  // Pre-allocated impact spark particle pool (96 sparks, zero GC)
  const sparkCount = 96;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkVelocities = new Float32Array(sparkCount * 3);
  const sparkLives = new Float32Array(sparkCount);
  sparkPositions.fill(-99999);
  let sparkCursor = 0;

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkTex = createSoftGlowSpriteTexture(64, 2.8);
  const sparkMat = new THREE.PointsMaterial({
    size: 0.34,
    map: sparkTex,
    color: new THREE.Color('#ffd38a'),
    transparent: true,
    opacity: 0.88,
    alphaTest: 0.01,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.name = 'asteroid-impact-sparks';
  sparkPoints.frustumCulled = false;
  group.add(sparkPoints);

  const spawnSparks = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    speed: number
  ) => {
    const burst = Math.min(18, Math.max(8, Math.round(6 + speed * 0.85)));
    for (let k = 0; k < burst; k++) {
      const idx = sparkCursor % sparkCount;
      sparkCursor++;
      const i3 = idx * 3;
      sparkPositions[i3] = x;
      sparkPositions[i3 + 1] = y;
      sparkPositions[i3 + 2] = z;
      // Pseudo-random spray centered along impact normal (zero Math.random allocation overhead)
      const h1 = Math.sin(idx * 12.9898 + sparkCursor * 78.233) * 43758.5453;
      const h2 = Math.sin(idx * 39.3468 + sparkCursor * 11.135) * 24634.6345;
      const h3 = Math.sin(idx * 73.156 + sparkCursor * 52.235) * 65123.1234;
      const r1 = (h1 - Math.floor(h1)) * 2 - 1;
      const r2 = (h2 - Math.floor(h2)) * 2 - 1;
      const r3 = (h3 - Math.floor(h3)) * 2 - 1;
      const jet = 2.5 + Math.min(10, speed * 0.55);
      sparkVelocities[i3] = nx * jet * 0.85 + r1 * jet * 0.65;
      sparkVelocities[i3 + 1] = ny * jet * 0.85 + r2 * jet * 0.65;
      sparkVelocities[i3 + 2] = nz * jet * 0.85 + r3 * jet * 0.65;
      sparkLives[idx] = 0.55 + Math.abs(r1) * 0.45;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  };

  const step: AsteroidBeltPhysicsHandle['step'] = ({
    dt,
    shipActive,
    shipSolarPos,
    shipSolarVel,
    outShipRecoil,
    shipRadius = 1.15,
    obstacles,
  }) => {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const rotY = group.rotation.y;
    const invBeltScale = 1 / Math.max(0.05, group.scale.x || 1);
    const cosR = Math.cos(-rotY);
    const sinR = Math.sin(-rotY);

    // Transform ship position & velocity from solarGroup-local space into rotating scaled belt-local space
    const sx = (shipSolarPos.x * cosR + shipSolarPos.z * sinR) * invBeltScale;
    const sy = shipSolarPos.y * invBeltScale;
    const sz = (-shipSolarPos.x * sinR + shipSolarPos.z * cosR) * invBeltScale;
    const svx = (shipSolarVel.x * cosR + shipSolarVel.z * sinR) * invBeltScale;
    const svy = shipSolarVel.y * invBeltScale;
    const svz = (-shipSolarVel.x * sinR + shipSolarVel.z * cosR) * invBeltScale;

    dirtyColorBuckets.fill(0);

    const impacts = stepAsteroidCollisionPhysics({
      state,
      dt: safeDt,
      shipActive,
      shipLocalX: sx,
      shipLocalY: sy,
      shipLocalZ: sz,
      shipLocalVx: svx,
      shipLocalVy: svy,
      shipLocalVz: svz,
      shipRadius: shipRadius * invBeltScale,
      shipMass: 3.4,
      restitution: 0.84,
      friction: 0.44,
      linearDragRate: 0.12,
      angularDragRate: 0.10,
      beltInnerR: curBeltInnerR,
      beltOuterR: curBeltOuterR,
      beltHalfHeight,
      outShipRecoil: recoilScratch,
      onImpact: spawnSparks,
      outDirtyIndices: dirtyIndices,
      outDirtyBuckets: dirtyBuckets,
    });

    // Run O(n) spatial-hash mutual asteroid-asteroid collisions + solid planet/Sun bounces
    stepAsteroidMutualCollisions({
      state,
      hash: spatialHash,
      dt: safeDt,
      restitution: 0.84,
      friction: 0.44,
      onlyActivePairs: !shipActive && dirtyIndices.length === 0,
      obstacles,
      onImpact: onMutualImpact,
      outDirtyBuckets: dirtyBuckets,
      outDirtyIndices: dirtyIndices,
    });

    // Rotate recoil back from belt-local space to solarGroup/world space
    if (impacts > 0) {
      const cosW = Math.cos(rotY);
      const sinW = Math.sin(rotY);
      const sScale = Math.max(0.05, group.scale.x || 1);
      outShipRecoil.set(
        (recoilScratch.dvx * cosW + recoilScratch.dvz * sinW) * sScale,
        recoilScratch.dvy * sScale,
        (-recoilScratch.dvx * sinW + recoilScratch.dvz * cosW) * sScale
      );
    } else {
      outShipRecoil.set(0, 0, 0);
    }

    // Update only disturbed asteroid instance matrices & hit-flash colors (zero idle GPU upload cost)
    if (dirtyIndices.length > 0) {
      for (let d = 0; d < dirtyIndices.length; d++) {
        const i = dirtyIndices[d];
        const i3 = i * 3;
        const b = state.bucketIdx[i];
        const local = state.localIdx[i];
        const mesh = activeMeshes[b];
        if (!mesh) continue;
        updateDummy.position.set(state.pos[i3], state.pos[i3 + 1], state.pos[i3 + 2]);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * bucketScaleFactor,
          state.scale[i3 + 1] * bucketScaleFactor,
          state.scale[i3 + 2] * bucketScaleFactor
        );
        updateDummy.updateMatrix();
        mesh.setMatrixAt(local, updateDummy.matrix);
        const flash = state.hitFlash[i];
        if (flash > 0) {
          flashColorScratch.copy(colors[i]).lerp(impactFlashTint, Math.min(1, flash) * 0.78);
          mesh.setColorAt(local, flashColorScratch);
          dirtyColorBuckets[b] = 1;
          wasFlashing[i] = 1;
        } else if (wasFlashing[i] === 1) {
          mesh.setColorAt(local, colors[i]);
          dirtyColorBuckets[b] = 1;
          wasFlashing[i] = 0;
        }
      }
      for (let b = 0; b < activeMeshes.length; b++) {
        const mesh = activeMeshes[b];
        if (!mesh) continue;
        if (dirtyBuckets[b] === 1) {
          mesh.instanceMatrix.needsUpdate = true;
        }
        if (dirtyColorBuckets[b] === 1 && mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
      }
    }

    // Advance impact spark pool
    let anySparkAlive = false;
    for (let s = 0; s < sparkCount; s++) {
      if (sparkLives[s] <= 0) continue;
      anySparkAlive = true;
      sparkLives[s] -= safeDt * 1.45;
      const i3 = s * 3;
      if (sparkLives[s] <= 0) {
        sparkLives[s] = 0;
        sparkPositions[i3] = -99999;
        sparkPositions[i3 + 1] = -99999;
        sparkPositions[i3 + 2] = -99999;
      } else {
        sparkPositions[i3] += sparkVelocities[i3] * safeDt;
        sparkPositions[i3 + 1] += sparkVelocities[i3 + 1] * safeDt;
        sparkPositions[i3 + 2] += sparkVelocities[i3 + 2] * safeDt;
        const sd = Math.exp(-2.4 * safeDt);
        sparkVelocities[i3] *= sd;
        sparkVelocities[i3 + 1] *= sd;
        sparkVelocities[i3 + 2] *= sd;
      }
    }
    if (anySparkAlive) {
      sparkGeo.attributes.position.needsUpdate = true;
    }

    return impacts;
  };

  Promise.all([
    loadNormalizedGltfParts('/models/bennu.glb'),
    loadNormalizedGltfParts('/models/phobos.glb'),
    loadNormalizedGltfParts('/models/deimos.glb'),
    loadNormalizedGltfParts('/models/asteroidPack.glb'),
  ]).then(([bennuAsset, phobosAsset, deimosAsset, packAsset]) => {
    const MAX_BELT_ROCK_TRIS = 120;
    const rawParts = [
      ...(packAsset?.parts ?? []),
      ...(bennuAsset?.parts ?? []),
      ...(phobosAsset?.parts ?? []),
      ...(deimosAsset?.parts ?? []),
    ];
    const lowPolyParts = rawParts.filter((p) => countGeometryTriangles(p.geometry) <= MAX_BELT_ROCK_TRIS);
    const sculptedGeos = createSculptedRockVariants(0.088, 4);
    const variantList =
      lowPolyParts.length >= 2
        ? lowPolyParts.slice(0, 6).map((p) => ({
            geometry: p.geometry,
            map: p.map,
            normalMap: p.normalMap,
            bumpMap: p.bumpMap,
            scaleMult: 0.118,
          }))
        : sculptedGeos.map((geometry) => ({
            geometry,
            map: null,
            normalMap: null,
            bumpMap: null,
            scaleMult: 1.0,
          }));
    const variantCount = variantList.length;
    const buckets: number[][] = Array.from({ length: variantCount }, () => []);
    for (let i = 0; i < count; i++) {
      buckets[i % variantCount].push(i);
    }

    group.remove(fallbackMesh);
    fallbackGeo.dispose();

    const upgradedMeshes: THREE.InstancedMesh[] = [];
    const glbScale = variantList[0]?.scaleMult ?? 1.0;

    for (let v = 0; v < variantCount; v++) {
      const part = variantList[v];
      const indices = buckets[v];
      if (indices.length === 0) continue;
      if (!part.geometry.getAttribute('normal')) {
        part.geometry.computeVertexNormals();
      }

      const vMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: part.map,
        normalMap: part.normalMap,
        bumpMap: part.bumpMap,
        bumpScale: part.bumpMap ? 0.045 : 0,
        roughness: 0.86,
        metalness: 0.12,
        envMapIntensity: 0.24,
      });

      const inst = new THREE.InstancedMesh(part.geometry, vMat, indices.length);
      for (let k = 0; k < indices.length; k++) {
        const srcIdx = indices[k];
        const i3 = srcIdx * 3;
        state.bucketIdx[srcIdx] = v;
        state.localIdx[srcIdx] = k;
        updateDummy.position.set(state.pos[i3], state.pos[i3 + 1], state.pos[i3 + 2]);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * part.scaleMult,
          state.scale[i3 + 1] * part.scaleMult,
          state.scale[i3 + 2] * part.scaleMult
        );
        updateDummy.updateMatrix();
        inst.setMatrixAt(k, updateDummy.matrix);
        inst.setColorAt(k, colors[srcIdx]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.frustumCulled = true;
      group.add(inst);
      upgradedMeshes.push(inst);
    }

    activeMeshes = upgradedMeshes;
    bucketScaleFactor = glbScale;
  });

  const setScaleMode = (mode: 'true-1to1' | 'comparison') => {
    if (mode === lastScaleMode) return;
    lastScaleMode = mode;
    curBeltInnerR = mode === 'true-1to1' ? 2.05 * TRUE_AU_SCENE_UNITS : auToSceneRadius(2.05);
    curBeltOuterR = mode === 'true-1to1' ? 3.45 * TRUE_AU_SCENE_UNITS : auToSceneRadius(3.45);
    state.minRadius = Infinity;
    state.maxRadius = 0;
    dirtyBuckets.fill(0);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const rScene =
        mode === 'true-1to1' ? rockAU[i] * TRUE_AU_SCENE_UNITS : auToSceneRadius(rockAU[i]);
      const px = Math.cos(rockAngle[i]) * rScene;
      const py = rockY[i];
      const pz = Math.sin(rockAngle[i]) * rScene;
      state.basePos[i3] = px;
      state.basePos[i3 + 1] = py;
      state.basePos[i3 + 2] = pz;
      state.pos[i3] = px;
      state.pos[i3 + 1] = py;
      state.pos[i3 + 2] = pz;
      state.vel[i3] = 0;
      state.vel[i3 + 1] = 0;
      state.vel[i3 + 2] = 0;
      state.active[i] = 0;
      state.hitFlash[i] = 0;
      if (rScene < state.minRadius) state.minRadius = rScene;
      if (rScene > state.maxRadius) state.maxRadius = rScene;
      const b = state.bucketIdx[i];
      const local = state.localIdx[i];
      const mesh = activeMeshes[b];
      if (mesh) {
        updateDummy.position.set(px, py, pz);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * bucketScaleFactor,
          state.scale[i3 + 1] * bucketScaleFactor,
          state.scale[i3 + 2] * bucketScaleFactor
        );
        updateDummy.updateMatrix();
        mesh.setMatrixAt(local, updateDummy.matrix);
        dirtyBuckets[b] = 1;
      }
    }
    for (let b = 0; b < activeMeshes.length; b++) {
      if (dirtyBuckets[b] === 1 && activeMeshes[b]) {
        activeMeshes[b].instanceMatrix.needsUpdate = true;
        activeMeshes[b].computeBoundingSphere();
      }
    }
    group.scale.setScalar(1.0);
  };

  return { group, state, setScaleMode, step };
}

/**
 * Builds the Main Asteroid Belt (2.15 - 3.30 AU) as a Group of instanced rocky meshes.
 */
export function createAsteroidBeltInstanced(count = 1800): THREE.Group {
  return createAsteroidBeltWithPhysics(count).group;
}

/**
 * Builds the Kuiper Belt (32.5 - 44 AU beyond Neptune) as a Group of instanced icy bodies
 * with full rigid-body collision physics, mutual KBO-KBO collisions, Coulomb friction spin,
 * solid planet bounce obstacles, hit-flash tinting, and cyan-white impact sparks.
 */
export function createKuiperBeltWithPhysics(count = 700): AsteroidBeltPhysicsHandle {
  const group = new THREE.Group();
  group.name = 'kuiper-belt';

  const state = createAsteroidPhysicsState(count);
  const fallbackGeo = createSculptedRockVariants(0.115, 1)[0];
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.06,
    envMapIntensity: 0.16,
  });

  const rockAU = new Float32Array(count);
  const rockAngle = new Float32Array(count);
  const rockY = new Float32Array(count);
  const matrices: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];
  const dummy = new THREE.Object3D();
  let seed = 9187;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let curBeltInnerR = auToSceneRadius(31.8);
  let curBeltOuterR = auToSceneRadius(45.2);
  const beltHalfHeight = 3.6;

  for (let i = 0; i < count; i++) {
    const rAU = 32.5 + rand() * 11.5;
    const rScene = auToSceneRadius(rAU);
    const angle = rand() * Math.PI * 2;
    const spreadY = (rand() - 0.5) * 4.2;
    const px = Math.cos(angle) * rScene;
    const py = spreadY;
    const pz = Math.sin(angle) * rScene;
    const rx = rand() * Math.PI;
    const ry = rand() * Math.PI;
    const rz = rand() * Math.PI;
    const sc = 0.55 + rand() * 0.85;

    rockAU[i] = rAU;
    rockAngle[i] = angle;
    rockY[i] = py;

    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    registerAsteroidBody(state, i, px, py, pz, rx, ry, rz, sc, sc, sc, 0.12);

    const baseColor = new THREE.Color();
    const shade = 0.28 + rand() * 0.22;
    if (rand() > 0.4) {
      baseColor.setRGB(shade * 0.75, shade * 1.02, shade * 1.38);
    } else {
      baseColor.setRGB(shade * 1.05, shade * 0.85, shade * 1.25);
    }
    colors.push(baseColor);
  }

  const fallbackMesh = new THREE.InstancedMesh(fallbackGeo, mat, count);
  for (let i = 0; i < count; i++) {
    fallbackMesh.setMatrixAt(i, matrices[i]);
    fallbackMesh.setColorAt(i, colors[i]);
  }
  fallbackMesh.instanceMatrix.needsUpdate = true;
  if (fallbackMesh.instanceColor) fallbackMesh.instanceColor.needsUpdate = true;
  fallbackMesh.computeBoundingSphere();
  fallbackMesh.frustumCulled = false;
  group.add(fallbackMesh);

  let activeMeshes: THREE.InstancedMesh[] = [fallbackMesh];
  let bucketScaleFactor = 1.0;
  const wasFlashing = new Uint8Array(count);
  let lastScaleMode: 'true-1to1' | 'comparison' = 'comparison';
  const dirtyIndices: number[] = [];
  const dirtyBuckets = new Uint8Array(12);
  const dirtyColorBuckets = new Uint8Array(12);
  const recoilScratch = { dvx: 0, dvy: 0, dvz: 0 };
  const updateDummy = new THREE.Object3D();
  const flashColorScratch = new THREE.Color();
  const impactFlashTint = new THREE.Color('#bae6fd');
  const spatialHash = createSpatialHashBuffers(count, 2.2, 8192);

  // Pre-allocated icy spark particle pool (72 sparks, zero GC)
  const sparkCount = 72;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkVelocities = new Float32Array(sparkCount * 3);
  const sparkLives = new Float32Array(sparkCount);
  sparkPositions.fill(-99999);
  let sparkCursor = 0;

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkTex = createSoftGlowSpriteTexture(64, 2.8);
  const sparkMat = new THREE.PointsMaterial({
    size: 0.42,
    map: sparkTex,
    color: new THREE.Color('#bae6fd'),
    transparent: true,
    opacity: 0.86,
    alphaTest: 0.01,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.name = 'kuiper-impact-sparks';
  sparkPoints.frustumCulled = false;
  group.add(sparkPoints);

  const spawnSparks = (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    speed: number
  ) => {
    const burst = Math.min(14, Math.max(6, Math.round(5 + speed * 0.75)));
    for (let k = 0; k < burst; k++) {
      const idx = sparkCursor % sparkCount;
      sparkCursor++;
      const i3 = idx * 3;
      sparkPositions[i3] = x;
      sparkPositions[i3 + 1] = y;
      sparkPositions[i3 + 2] = z;
      const h1 = Math.sin(idx * 17.31 + sparkCursor * 63.17) * 43758.5453;
      const h2 = Math.sin(idx * 41.73 + sparkCursor * 19.41) * 24634.6345;
      const h3 = Math.sin(idx * 89.29 + sparkCursor * 47.83) * 65123.1234;
      const r1 = (h1 - Math.floor(h1)) * 2 - 1;
      const r2 = (h2 - Math.floor(h2)) * 2 - 1;
      const r3 = (h3 - Math.floor(h3)) * 2 - 1;
      const jet = 2.8 + Math.min(11, speed * 0.55);
      sparkVelocities[i3] = nx * jet * 0.85 + r1 * jet * 0.65;
      sparkVelocities[i3 + 1] = ny * jet * 0.85 + r2 * jet * 0.65;
      sparkVelocities[i3 + 2] = nz * jet * 0.85 + r3 * jet * 0.65;
      sparkLives[idx] = 0.6 + Math.abs(r1) * 0.5;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  };
  const onMutualImpact = (ev: {
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    speed: number;
  }) => {
    spawnSparks(ev.x, ev.y, ev.z, ev.nx, ev.ny, ev.nz, ev.speed);
  };

  const step: AsteroidBeltPhysicsHandle['step'] = ({
    dt,
    shipActive,
    shipSolarPos,
    shipSolarVel,
    outShipRecoil,
    shipRadius = 1.15,
    obstacles,
  }) => {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const rotY = group.rotation.y;
    const invBeltScale = 1 / Math.max(0.05, group.scale.x || 1);
    const cosR = Math.cos(-rotY);
    const sinR = Math.sin(-rotY);

    const sx = (shipSolarPos.x * cosR + shipSolarPos.z * sinR) * invBeltScale;
    const sy = shipSolarPos.y * invBeltScale;
    const sz = (-shipSolarPos.x * sinR + shipSolarPos.z * cosR) * invBeltScale;
    const svx = (shipSolarVel.x * cosR + shipSolarVel.z * sinR) * invBeltScale;
    const svy = shipSolarVel.y * invBeltScale;
    const svz = (-shipSolarVel.x * sinR + shipSolarVel.z * cosR) * invBeltScale;

    dirtyColorBuckets.fill(0);

    const impacts = stepAsteroidCollisionPhysics({
      state,
      dt: safeDt,
      shipActive,
      shipLocalX: sx,
      shipLocalY: sy,
      shipLocalZ: sz,
      shipLocalVx: svx,
      shipLocalVy: svy,
      shipLocalVz: svz,
      shipRadius: shipRadius * invBeltScale,
      shipMass: 3.4,
      restitution: 0.88,
      friction: 0.28,
      linearDragRate: 0.08,
      angularDragRate: 0.07,
      beltInnerR: curBeltInnerR,
      beltOuterR: curBeltOuterR,
      beltHalfHeight,
      outShipRecoil: recoilScratch,
      onImpact: spawnSparks,
      outDirtyIndices: dirtyIndices,
      outDirtyBuckets: dirtyBuckets,
    });

    stepAsteroidMutualCollisions({
      state,
      hash: spatialHash,
      dt: safeDt,
      restitution: 0.88,
      friction: 0.28,
      onlyActivePairs: !shipActive && dirtyIndices.length === 0,
      obstacles,
      onImpact: onMutualImpact,
      outDirtyBuckets: dirtyBuckets,
      outDirtyIndices: dirtyIndices,
    });

    if (impacts > 0) {
      const cosW = Math.cos(rotY);
      const sinW = Math.sin(rotY);
      const sScale = Math.max(0.05, group.scale.x || 1);
      outShipRecoil.set(
        (recoilScratch.dvx * cosW + recoilScratch.dvz * sinW) * sScale,
        recoilScratch.dvy * sScale,
        (-recoilScratch.dvx * sinW + recoilScratch.dvz * cosW) * sScale
      );
    } else {
      outShipRecoil.set(0, 0, 0);
    }

    if (dirtyIndices.length > 0) {
      for (let d = 0; d < dirtyIndices.length; d++) {
        const i = dirtyIndices[d];
        const i3 = i * 3;
        const b = state.bucketIdx[i];
        const local = state.localIdx[i];
        const mesh = activeMeshes[b];
        if (!mesh) continue;
        updateDummy.position.set(state.pos[i3], state.pos[i3 + 1], state.pos[i3 + 2]);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * bucketScaleFactor,
          state.scale[i3 + 1] * bucketScaleFactor,
          state.scale[i3 + 2] * bucketScaleFactor
        );
        updateDummy.updateMatrix();
        mesh.setMatrixAt(local, updateDummy.matrix);
        const flash = state.hitFlash[i];
        if (flash > 0) {
          flashColorScratch.copy(colors[i]).lerp(impactFlashTint, Math.min(1, flash) * 0.72);
          mesh.setColorAt(local, flashColorScratch);
          dirtyColorBuckets[b] = 1;
          wasFlashing[i] = 1;
        } else if (wasFlashing[i] === 1) {
          mesh.setColorAt(local, colors[i]);
          dirtyColorBuckets[b] = 1;
          wasFlashing[i] = 0;
        }
      }
      for (let b = 0; b < activeMeshes.length; b++) {
        const mesh = activeMeshes[b];
        if (!mesh) continue;
        if (dirtyBuckets[b] === 1) mesh.instanceMatrix.needsUpdate = true;
        if (dirtyColorBuckets[b] === 1 && mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
      }
    }

    let anySparkAlive = false;
    for (let s = 0; s < sparkCount; s++) {
      if (sparkLives[s] <= 0) continue;
      anySparkAlive = true;
      sparkLives[s] -= safeDt * 1.35;
      const i3 = s * 3;
      if (sparkLives[s] <= 0) {
        sparkLives[s] = 0;
        sparkPositions[i3] = -99999;
        sparkPositions[i3 + 1] = -99999;
        sparkPositions[i3 + 2] = -99999;
      } else {
        sparkPositions[i3] += sparkVelocities[i3] * safeDt;
        sparkPositions[i3 + 1] += sparkVelocities[i3 + 1] * safeDt;
        sparkPositions[i3 + 2] += sparkVelocities[i3 + 2] * safeDt;
        const sd = Math.exp(-2.1 * safeDt);
        sparkVelocities[i3] *= sd;
        sparkVelocities[i3 + 1] *= sd;
        sparkVelocities[i3 + 2] *= sd;
      }
    }
    if (anySparkAlive) {
      sparkGeo.attributes.position.needsUpdate = true;
    }

    return impacts;
  };

  Promise.all([
    loadNormalizedGltfParts('/models/bennu.glb'),
    loadNormalizedGltfParts('/models/phobos.glb'),
    loadNormalizedGltfParts('/models/deimos.glb'),
    loadNormalizedGltfParts('/models/asteroidPack.glb'),
  ]).then(([bennuAsset, phobosAsset, deimosAsset, packAsset]) => {
    const MAX_BELT_ROCK_TRIS = 120;
    const rawParts = [
      ...(packAsset?.parts ?? []),
      ...(bennuAsset?.parts ?? []),
      ...(phobosAsset?.parts ?? []),
      ...(deimosAsset?.parts ?? []),
    ];
    const lowPolyParts = rawParts.filter((p) => countGeometryTriangles(p.geometry) <= MAX_BELT_ROCK_TRIS);
    const sculptedGeos = createSculptedRockVariants(0.115, 4);
    const variantList =
      lowPolyParts.length >= 2
        ? lowPolyParts.slice(0, 5).map((p) => ({
            geometry: p.geometry,
            map: p.map,
            normalMap: p.normalMap,
            bumpMap: p.bumpMap,
            scaleMult: 0.145,
          }))
        : sculptedGeos.map((geometry) => ({
            geometry,
            map: null,
            normalMap: null,
            bumpMap: null,
            scaleMult: 1.0,
          }));
    const variantCount = variantList.length;
    const buckets: number[][] = Array.from({ length: variantCount }, () => []);
    for (let i = 0; i < count; i++) {
      buckets[i % variantCount].push(i);
    }

    group.remove(fallbackMesh);
    fallbackGeo.dispose();

    const upgradedMeshes: THREE.InstancedMesh[] = [];
    const glbScale = variantList[0]?.scaleMult ?? 1.0;

    for (let v = 0; v < variantCount; v++) {
      const part = variantList[v];
      const indices = buckets[v];
      if (indices.length === 0) continue;
      if (!part.geometry.getAttribute('normal')) {
        part.geometry.computeVertexNormals();
      }

      const vMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: part.map,
        normalMap: part.normalMap,
        bumpMap: part.bumpMap,
        bumpScale: part.bumpMap ? 0.028 : 0,
        roughness: 0.78,
        metalness: 0.05,
        envMapIntensity: 0.16,
      });

      const inst = new THREE.InstancedMesh(part.geometry, vMat, indices.length);
      for (let k = 0; k < indices.length; k++) {
        const srcIdx = indices[k];
        const i3 = srcIdx * 3;
        state.bucketIdx[srcIdx] = v;
        state.localIdx[srcIdx] = k;
        updateDummy.position.set(state.pos[i3], state.pos[i3 + 1], state.pos[i3 + 2]);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * part.scaleMult,
          state.scale[i3 + 1] * part.scaleMult,
          state.scale[i3 + 2] * part.scaleMult
        );
        updateDummy.updateMatrix();
        inst.setMatrixAt(k, updateDummy.matrix);
        inst.setColorAt(k, colors[srcIdx]);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.frustumCulled = true;
      group.add(inst);
      upgradedMeshes.push(inst);
    }

    activeMeshes = upgradedMeshes;
    bucketScaleFactor = glbScale;
  });

  const setScaleMode = (mode: 'true-1to1' | 'comparison') => {
    if (mode === lastScaleMode) return;
    lastScaleMode = mode;
    curBeltInnerR = mode === 'true-1to1' ? 31.8 * TRUE_AU_SCENE_UNITS : auToSceneRadius(31.8);
    curBeltOuterR = mode === 'true-1to1' ? 45.2 * TRUE_AU_SCENE_UNITS : auToSceneRadius(45.2);
    state.minRadius = Infinity;
    state.maxRadius = 0;
    dirtyBuckets.fill(0);
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const rScene =
        mode === 'true-1to1' ? rockAU[i] * TRUE_AU_SCENE_UNITS : auToSceneRadius(rockAU[i]);
      const px = Math.cos(rockAngle[i]) * rScene;
      const py = rockY[i];
      const pz = Math.sin(rockAngle[i]) * rScene;
      state.basePos[i3] = px;
      state.basePos[i3 + 1] = py;
      state.basePos[i3 + 2] = pz;
      state.pos[i3] = px;
      state.pos[i3 + 1] = py;
      state.pos[i3 + 2] = pz;
      state.vel[i3] = 0;
      state.vel[i3 + 1] = 0;
      state.vel[i3 + 2] = 0;
      state.active[i] = 0;
      state.hitFlash[i] = 0;
      if (rScene < state.minRadius) state.minRadius = rScene;
      if (rScene > state.maxRadius) state.maxRadius = rScene;
      const b = state.bucketIdx[i];
      const local = state.localIdx[i];
      const mesh = activeMeshes[b];
      if (mesh) {
        updateDummy.position.set(px, py, pz);
        updateDummy.rotation.set(state.rot[i3], state.rot[i3 + 1], state.rot[i3 + 2]);
        updateDummy.scale.set(
          state.scale[i3] * bucketScaleFactor,
          state.scale[i3 + 1] * bucketScaleFactor,
          state.scale[i3 + 2] * bucketScaleFactor
        );
        updateDummy.updateMatrix();
        mesh.setMatrixAt(local, updateDummy.matrix);
        dirtyBuckets[b] = 1;
      }
    }
    for (let b = 0; b < activeMeshes.length; b++) {
      if (dirtyBuckets[b] === 1 && activeMeshes[b]) {
        activeMeshes[b].instanceMatrix.needsUpdate = true;
        activeMeshes[b].computeBoundingSphere();
      }
    }
    group.scale.setScalar(1.0);
  };

  return { group, state, setScaleMode, step };
}

/**
 * Builds the Kuiper Belt (32.5 - 44 AU beyond Neptune) as an instanced Group.
 */
export function createKuiperBeltInstanced(count = 520): THREE.Group {
  return createKuiperBeltWithPhysics(count).group;
}

export function createEclipticReferenceGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ecliptic-grid';

  const auMarks = [1, 5, 10, 20, 30];
  auMarks.forEach((au) => {
    const r = auToSceneRadius(au);
    const ring = new THREE.LineLoop(
      createCircleRingGeometry(r, 128),
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      })
    );
    ring.userData.au = au;
    ring.position.y = -0.02;
    group.add(ring);
  });

  const maxR = auToSceneRadius(32);
  const axisGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-maxR, -0.02, 0),
    new THREE.Vector3(maxR, -0.02, 0),
    new THREE.Vector3(0, -0.02, -maxR),
    new THREE.Vector3(0, -0.02, maxR),
  ]);
  const axisLines = new THREE.LineSegments(
    axisGeo,
    new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    })
  );
  axisLines.userData.maxAu = 32;
  group.add(axisLines);

  return group;
}

export function buildAllPlanetAssemblies(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  initialJd: number
): Record<PlanetId, PlanetAssembly> {
  const map = {} as Record<PlanetId, PlanetAssembly>;
  for (const id of PLANET_ORDER) {
    map[id] = createPlanetAssembly(id, maxAnisotropy, isSoftwareGl, initialJd);
  }
  return map;
}
