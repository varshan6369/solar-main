import * as THREE from 'three';
import { GLSL_SIMPLEX_NOISE_3D, GLSL_VORONOI_3D } from './glslNoise';

let cachedPhotosphereTex: THREE.Texture | null = null;
/**
 * Lazily loads and caches the real equirectangular NASA SDO solar photosphere texture
 * (`/textures/sun.jpg`) so every star and neutron star wraps authentic 2D granulation
 * instead of noisy procedural marble swirls (zero extra network requests).
 */
export function getSharedPhotosphereTexture(): THREE.Texture {
  if (cachedPhotosphereTex) return cachedPhotosphereTex;
  const loader = new THREE.TextureLoader();
  const tex = loader.load('/textures/sun.jpg');
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedPhotosphereTex = tex;
  return tex;
}

/**
 * GLSL Planckian blackbody(T) approximation valid from 1,000 K to 40,000 K
 * (returns linear-space RGB for ACESFilmicToneMapping + UnrealBloomPass),
 * paired with exact linear limb darkening I(mu) = 1 - u * (1 - mu).
 */
export const GLSL_BLACKBODY = /* glsl */ `
vec3 srgbToLinearApprox(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 blackbody(float tempK) {
  float t = clamp(tempK, 1000.0, 40000.0) / 100.0;
  float r, g, b;

  // Red channel
  if (t <= 66.0) {
    r = 1.0;
  } else {
    float x = t - 60.0;
    r = clamp((329.698727446 * pow(max(x, 0.001), -0.1332047592)) / 255.0, 0.0, 1.0);
  }

  // Green channel
  if (t <= 66.0) {
    g = clamp((99.4708025861 * log(max(t, 1.0)) - 161.1195681661) / 255.0, 0.0, 1.0);
  } else {
    float x = t - 60.0;
    g = clamp((288.1221695283 * pow(max(x, 0.001), -0.0755148492)) / 255.0, 0.0, 1.0);
  }

  // Blue channel
  if (t >= 66.0) {
    b = 1.0;
  } else if (t <= 19.0) {
    b = 0.0;
  } else {
    float x = t - 10.0;
    b = clamp((138.5177312231 * log(max(x, 1.0)) - 305.0447927307) / 255.0, 0.0, 1.0);
  }

  // Deepen ultra-cool brown-dwarf spectrum (1,000–2,000 K) toward dull crimson/magenta-amber
  float coolFactor = 1.0 - smoothstep(1000.0, 2100.0, tempK);
  vec3 srgb = vec3(r, g * mix(1.0, 0.58, coolFactor), b + coolFactor * 0.14);
  return srgbToLinearApprox(clamp(srgb, 0.0, 1.0));
}

float limbDarkening(float mu, float u) {
  float m = clamp(mu, 0.0, 1.0);
  return 1.0 - u * (1.0 - m);
}
`;

const SHARED_SPHERE_VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vViewDir;
varying vec3 vLocalDir;
varying vec2 vUv;
void main() {
  vUv = uv;
  vLocalDir = normalize(position);
  vNormal = normalize(normalMatrix * normal);
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

/**
 * Blackbody-driven convective star material for M-dwarfs (Proxima 3040 K,
 * Barnard's 3150 K, TRAPPIST-1 2566 K) and L-type brown dwarf Luhman 16A (1350 K).
 */
export function createBlackbodyConvectiveStarMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
  enhancedHex: string;
  noiseScale: number;
  spotCoverage: number;
}): THREE.ShaderMaterial {
  const photoTex = getSharedPhotosphereTexture();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uEnhancedCol: { value: new THREE.Color(opts.enhancedHex) },
      uEnhanced: { value: 0 },
      uNoiseScale: { value: opts.noiseScale },
      uSpotCoverage: { value: opts.spotCoverage },
      uFlareBoost: { value: 0 },
      uGain: { value: 1.0 },
      uPhotosphereMap: { value: photoTex },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform vec3 uEnhancedCol;
      uniform float uEnhanced;
      uniform float uNoiseScale;
      uniform float uSpotCoverage;
      uniform float uFlareBoost;
      uniform float uGain;
      uniform sampler2D uPhotosphereMap;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying vec2 vUv;
      ${GLSL_BLACKBODY}

      void main() {
        // Real 2D equirectangular photosphere wrapped seamlessly with slow counter-drifting convection layers
        float drift = uTime * 0.0045;
        vec2 uvA = vec2(fract(vUv.x + drift), clamp(vUv.y, 0.004, 0.996));
        vec2 uvB = vec2(fract(vUv.x * 1.5 - drift * 0.65 + 0.37), clamp(vUv.y * 1.15, 0.004, 0.996));
        vec3 texA = texture2D(uPhotosphereMap, uvA).rgb;
        vec3 texB = texture2D(uPhotosphereMap, uvB).rgb;
        float lumA = dot(texA, vec3(0.30, 0.59, 0.11));
        float lumB = dot(texB, vec3(0.30, 0.59, 0.11));
        // Clean granulation contrast (zero marble swirls)
        float gran = smoothstep(0.14, 0.90, lumA * 0.72 + lumB * 0.28);

        // Dark starspot pores derived naturally from low-luminance regions of the real photosphere
        float spotMask = (1.0 - smoothstep(0.18, 0.42 + uSpotCoverage * 0.18, lumA)) * clamp(uSpotCoverage, 0.0, 1.0);

        float localTemp = uTeff * (0.86 + 0.24 * gran - spotMask * 0.26 + uFlareBoost * 0.52);
        vec3 bbCol = blackbody(localTemp);

        vec3 col = mix(bbCol, mix(bbCol, uEnhancedCol, 0.38), uEnhanced);

        // Bright H-alpha / UV-white flare ribbon on active flare bursts (Proxima)
        float flareMask = smoothstep(0.68, 0.92, lumB) * uFlareBoost;
        col += blackbody(14000.0) * flareMask * 1.25;

        // Clean Eddington limb darkening with subtly cooler edge chromaticity
        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        vec3 edgeTint = mix(blackbody(max(1000.0, uTeff * 0.80)), vec3(1.0), 0.38 + 0.62 * mu);
        col *= ld * edgeTint;

        float radiance = uHdr * uGain * (1.0 + uFlareBoost * 0.45);
        gl_FragColor = vec4(col * radiance, 1.0);
      }
    `,
  });
}

/**
 * Hot blackbody star material for Sirius A (9,940 K) and Sirius B (25,000 K DA2 WD).
 */
export function createHotBlackbodyStarMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
  enhancedHex: string;
}): THREE.ShaderMaterial {
  const photoTex = getSharedPhotosphereTexture();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uEnhancedCol: { value: new THREE.Color(opts.enhancedHex) },
      uEnhanced: { value: 0 },
      uGain: { value: 1.0 },
      uPhotosphereMap: { value: photoTex },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform vec3 uEnhancedCol;
      uniform float uEnhanced;
      uniform float uGain;
      uniform sampler2D uPhotosphereMap;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying vec2 vUv;
      ${GLSL_BLACKBODY}

      void main() {
        float drift = uTime * 0.0038;
        vec2 uvA = vec2(fract(vUv.x + drift), clamp(vUv.y, 0.004, 0.996));
        float lum = dot(texture2D(uPhotosphereMap, uvA).rgb, vec3(0.30, 0.59, 0.11));
        float fine = smoothstep(0.20, 0.88, lum);
        // Radiative envelope on hot A/B/WD stars has subtle, crisp granulation
        float localTemp = uTeff * (0.95 + 0.10 * fine);
        vec3 bb = blackbody(localTemp);
        vec3 col = mix(bb, mix(bb, uEnhancedCol, 0.32), uEnhanced);

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        float fresnel = pow(1.0 - mu, 3.2);
        col = col * ld + bb * fresnel * 0.22;

        gl_FragColor = vec4(col * uHdr * uGain, 1.0);
      }
    `,
  });
}

/**
 * Vega (CHARA/MIRC Monnier et al. 2012):
 * Oblate rapid rotator with pole Teff = 10,070 K -> eq Teff = 8,910 K,
 * von Zeipel gravity darkening T proportional to g^0.231.
 */
export function createVegaOblateMaterial(opts: {
  teffPoleK: number;
  teffEqK: number;
  beta: number;
  limbU: number;
  hdrIntensity: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeffPole: { value: opts.teffPoleK },
      uTeffEq: { value: opts.teffEqK },
      uBeta: { value: opts.beta },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uEnhanced: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeffPole;
      uniform float uTeffEq;
      uniform float uBeta;
      uniform float uLimbU;
      uniform float uHdr;
      uniform float uEnhanced;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_BLACKBODY}

      void main() {
        // Latitude factor: 1.0 at spin pole (|y|=1), 0.0 at equator (y=0)
        float cosTheta = abs(normalize(vLocalDir).y);
        float sin2 = 1.0 - cosTheta * cosTheta;

        // Effective surface gravity drops toward equator due to centrifugal force:
        // g_eff(theta) / g_pole ~ 1 - omega_frac * sin^2(theta)
        // Matched so T_eq / T_pole = (g_eq / g_pole)^beta = 8910 / 10070
        float targetRatio = uTeffEq / uTeffPole;
        float gRatioEq = pow(targetRatio, 1.0 / max(uBeta, 0.05));
        float gRel = mix(1.0, gRatioEq, sin2);
        float teffLocal = uTeffPole * pow(max(gRel, 0.05), uBeta);

        // Subtle radiative shimmer bands along rotational latitude
        float band = fbm3(vec3(vLocalDir.x * 6.0, vLocalDir.y * 10.0, vLocalDir.z * 6.0) + vec3(uTime * 0.22, 0.0, 0.0));
        teffLocal += band * 95.0;

        vec3 bb = blackbody(teffLocal);
        // Bolometric flux scales strongly with T^4 (compressed gently for display legibility)
        float fluxScale = pow(teffLocal / uTeffPole, 2.6);

        // In Enhanced Color mode, accentuate the hot polar cap vs cooler amber-tinted equator
        vec3 enhPole = vec3(0.72, 0.88, 1.0);
        vec3 enhEq = vec3(1.0, 0.80, 0.56);
        vec3 enhCol = mix(enhEq, enhPole, pow(cosTheta, 1.15));
        vec3 col = mix(bb, mix(bb, enhCol, 0.55), uEnhanced) * fluxScale;

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        col *= ld;

        gl_FragColor = vec4(col * uHdr * uGain, 1.0);
      }
    `,
  });
}

/**
 * Van Maanen's Star: featureless cool DZ8 white dwarf (~6,000 K),
 * crisp blackbody sphere + limb darkening + high HDR emissive bloom.
 */
export function createCoolWhiteDwarfMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uEnhanced: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform float uEnhanced;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      ${GLSL_BLACKBODY}

      void main() {
        // Featureless degenerate helium atmosphere (no convective spots)
        vec3 bb = blackbody(uTeff);
        vec3 col = mix(bb, bb * vec3(0.88, 0.96, 1.12), uEnhanced);

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        float rim = pow(1.0 - mu, 3.2) * 0.22;
        gl_FragColor = vec4((col * ld + col * rim) * uHdr * uGain, 1.0);
      }
    `,
  });
}

/**
 * Luhman 16B (~1,210 K T1 brown dwarf):
 * Supports wrapping the real VLT/CRIRES Doppler weather map (/assets/textures/luhman16b_map.jpg)
 * recolored dull magenta / ochre (bright = hot deep cloud gaps), with seamless
 * patchy-cloud procedural fallback when the file is absent.
 */
export function createLuhman16BMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uEnhanced: { value: 0 },
      uGain: { value: 1.0 },
      uWeatherMap: { value: null },
      uHasWeatherMap: { value: 0 },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform float uEnhanced;
      uniform float uGain;
      uniform sampler2D uWeatherMap;
      uniform float uHasWeatherMap;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying vec2 vUv;
      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_BLACKBODY}

      void main() {
        float t = uTime * 0.08;
        // Procedural patchy iron/silicate cloud deck fallback
        vec3 q = vec3(vLocalDir.x * 3.8, vLocalDir.y * 7.2, vLocalDir.z * 3.8);
        float bands = 0.5 + 0.5 * sin(vLocalDir.y * 14.0 + fbm3(q + vec3(t, 0.0, 0.0)) * 2.8);
        float patches = 0.5 + 0.5 * fbm3(vLocalDir * 4.6 + vec3(-t * 0.6, t * 0.15, t * 0.4));
        float procGap = smoothstep(0.32, 0.78, bands * 0.48 + patches * 0.52);

        // Real VLT Doppler surface map (Mercator/equirectangular luminance: bright = cloud gaps)
        vec2 mapUv = vec2(fract(vUv.x), clamp(vUv.y, 0.01, 0.99));
        vec3 rawTex = texture2D(uWeatherMap, mapUv).rgb;
        float texLum = dot(rawTex, vec3(0.299, 0.587, 0.114));
        float gapFactor = mix(procGap, smoothstep(0.16, 0.86, texLum), uHasWeatherMap);

        // Recolor dull magenta (thick cool cloud deck) -> warm ochre / glowing amber (deep cloud gaps)
        vec3 cloudDeck = vec3(0.11, 0.032, 0.068);      // dull magenta-plum silicate clouds
        vec3 midOchre  = vec3(0.46, 0.16, 0.10);        // dusky ochre
        vec3 hotGap    = mix(vec3(0.95, 0.44, 0.16), blackbody(uTeff + 420.0), 0.35);

        vec3 col = mix(cloudDeck, midOchre, smoothstep(0.0, 0.55, gapFactor));
        col = mix(col, hotGap, smoothstep(0.48, 1.0, gapFactor));

        // Optional enhanced contrast boost
        col = mix(col, pow(max(col, vec3(0.0)), vec3(0.82)) * 1.18, uEnhanced);

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        col *= (0.35 + 0.65 * ld);

        gl_FragColor = vec4(col * uHdr * uGain, 1.0);
      }
    `,
  });
}

/**
 * WISE 0855-0714 (Y4 sub-brown dwarf, Teff = 276 ± 9 K, water-ice clouds):
 * DUAL MODE:
 *  - uIrMode = 1.0 (default): "Infrared false-color (JWST view)" — glowing Jupiter-like
 *    zonal bands + patchy bright water-ice clouds, strictly capped below bloom threshold (<0.92).
 *  - uIrMode = 0.0: "Visible" — near-black plum sphere with ZERO visible thermal emission
 *    (NEVER blackbody-shaded!). Only faint ambient interstellar scatter rim so silhouette reads.
 */
export function createWise0855DualModeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uIrMode: { value: 1.0 }, // 1 = JWST Infrared false-color (default), 0 = Visible
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uIrMode;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        float t = uTime * 0.06;
        vec3 d = normalize(vLocalDir);
        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));

        // Zonal Jupiter-like band structure + turbulent water-ice cloud vortices
        float shear = fbm3(vec3(d.x * 5.0 + t, d.y * 9.0, d.z * 5.0 - t * 0.5));
        float latBand = sin(d.y * 22.0 + shear * 2.4);
        float fineBand = sin(d.y * 44.0 - shear * 1.6);
        float bandPattern = 0.5 + 0.35 * latBand + 0.15 * fineBand;

        float iceClouds = smoothstep(0.46, 0.82, fbm3(vec3(d.x * 6.5 - t * 0.8, d.y * 11.0, d.z * 6.5) + vec3(shear * 0.8)));

        // Mode A: Infrared false-color (JWST ~4.5 um thermal glow through cloud breaks)
        vec3 irDeepPlum = vec3(0.09, 0.025, 0.085);
        vec3 irBandRust = vec3(0.44, 0.12, 0.22);
        vec3 irWarmGlow = vec3(0.84, 0.34, 0.14);
        vec3 irCloudIce = vec3(0.76, 0.72, 0.88); // patchy bright water-ice clouds in false-color

        vec3 irCol = mix(irDeepPlum, irBandRust, smoothstep(0.15, 0.65, bandPattern));
        irCol = mix(irCol, irWarmGlow, smoothstep(0.55, 0.92, bandPattern) * (1.0 - iceClouds * 0.65));
        irCol = mix(irCol, irCloudIce, iceClouds * 0.48);
        irCol *= (0.34 + 0.66 * pow(mu, 0.58));
        // Strictly cap below UnrealBloomPass threshold (1.04)
        irCol = min(irCol * clamp(uGain, 0.5, 1.15), vec3(0.90));

        // Mode B: Visible light (276 K has zero visible thermal emission — NEVER blackbody-shade!)
        vec3 visBase = vec3(0.014, 0.006, 0.020);
        vec3 visBand = vec3(0.028, 0.012, 0.038);
        vec3 visRim  = vec3(0.075, 0.042, 0.095); // subtle faint starlight scatter at horizon
        float rim = pow(1.0 - mu, 3.0);
        vec3 visCol = mix(visBase, visBand, bandPattern * 0.45 + iceClouds * 0.25) * (0.4 + 0.6 * mu) + visRim * rim;

        vec3 finalCol = mix(visCol, irCol, clamp(uIrMode, 0.0, 1.0));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

/**
 * Betelgeuse (~3,600 K, 764 R☉, ALMA potw1726a / potw2634a morphology):
 * Driven by 2–3 giant boiling supergranule convection cells + vertex pulsation
 * + periodic asymmetric silicate dust occultation (Great Dimming).
 */
export function createBetelgeuseGiantCellMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uPulse: { value: 0 },
      uDimming: { value: 0 },
      uEnhanced: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying float vCellHeight;
      ${GLSL_VORONOI_3D}
      void main() {
        vec3 dir = normalize(position);
        vLocalDir = dir;
        // 2-3 giant convective domes across the entire stellar hemisphere
        float giantCell = 1.0 - voronoi3(dir * 1.65 + vec3(uTime * 0.035, -uTime * 0.022, uTime * 0.018)).x;
        float subCell = 1.0 - voronoi3(dir * 3.4 - vec3(uTime * 0.05, uTime * 0.03, 0.0)).x;
        float dome = clamp(giantCell * 0.72 + subCell * 0.28, 0.0, 1.0);
        vCellHeight = dome;

        vec3 displaced = position * (1.0 + (dome - 0.45) * 0.085 + uPulse * 0.022);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform float uDimming;
      uniform float uEnhanced;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying float vCellHeight;
      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_VORONOI_3D}
      ${GLSL_BLACKBODY}

      void main() {
        vec3 d = normalize(vLocalDir);
        float t = uTime * 0.04;

        // 2-3 dominant ALMA-like supergranules + cooling intergranular lanes
        float vGiant = 1.0 - voronoi3(d * 1.65 + vec3(t * 0.85, -t * 0.55, t * 0.45)).x;
        float vMid = fbm3(d * 3.8 + vec3(-t, t * 0.6, 0.0)) * 0.5 + 0.5;
        float upwell = smoothstep(0.18, 0.88, vGiant * 0.68 + vMid * 0.32 + vCellHeight * 0.12);

        // Temperature contrast across giant cells (~2,900 K dark lanes -> ~4,150 K hot upwelling cores)
        float localTemp = mix(uTeff - 720.0, uTeff + 560.0, upwell);
        vec3 bb = blackbody(localTemp);

        // Asymmetric southern-hemisphere silicate dust cloud (2019–2020 Great Dimming)
        float dustNoise = fbm3(d * 2.8 + vec3(0.4, -0.7, t * 0.35));
        float southMask = smoothstep(0.18, -0.58, d.y + dustNoise * 0.32);
        float dustVeil = southMask * uDimming * 0.72;
        vec3 dustTint = vec3(0.10, 0.025, 0.012);

        vec3 col = mix(bb, dustTint, dustVeil);
        col = mix(col, mix(col, vec3(1.0, 0.38, 0.12), 0.30), uEnhanced);

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        // Extended tenuous chromospheric limb glow
        float rimGlow = pow(1.0 - mu, 2.6) * (1.0 - dustVeil * 0.65) * 0.24;
        col = col * (0.28 + 0.72 * ld) + blackbody(2400.0) * rimGlow;

        gl_FragColor = vec4(col * uHdr * uGain, 1.0);
      }
    `,
  });
}

/**
 * High-temperature neutron star thermal emitter (RX J1856 ~0.7 MK, Vela ~1 MK, Geminga ~0.5 MK).
 * Clamps blackbody chromaticity to the Rayleigh-Jeans blue-white limit (40,000 K)
 * and drives strong HDR emissive intensity for selective UnrealBloomPass haloing.
 */
export function createNeutronThermalMaterial(opts: {
  teffK: number;
  limbU: number;
  hdrIntensity: number;
  tintHex: string;
  hasPolarCaps: boolean;
}): THREE.ShaderMaterial {
  const photoTex = getSharedPhotosphereTexture();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTeff: { value: opts.teffK },
      uLimbU: { value: opts.limbU },
      uHdr: { value: opts.hdrIntensity },
      uTint: { value: new THREE.Color(opts.tintHex) },
      uPolarCaps: { value: opts.hasPolarCaps ? 1.0 : 0.0 },
      uGlitchBoost: { value: 0 },
      uGain: { value: 1.0 },
      uPhotosphereMap: { value: photoTex },
    },
    vertexShader: SHARED_SPHERE_VERT,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTeff;
      uniform float uLimbU;
      uniform float uHdr;
      uniform vec3 uTint;
      uniform float uPolarCaps;
      uniform float uGlitchBoost;
      uniform float uGain;
      uniform sampler2D uPhotosphereMap;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalDir;
      varying vec2 vUv;
      ${GLSL_BLACKBODY}

      void main() {
        // Real wrapped equirectangular texture remapped into high-contrast magnetized iron crust
        vec2 uvA = vec2(fract(vUv.x + uTime * 0.012), clamp(vUv.y, 0.004, 0.996));
        float crustLum = dot(texture2D(uPhotosphereMap, uvA).rgb, vec3(0.30, 0.59, 0.11));
        float veins = smoothstep(0.28, 0.84, crustLum);

        // Above 40,000 K, visible tail saturates to Rayleigh-Jeans blue-white
        vec3 rj = blackbody(min(uTeff, 40000.0));
        vec3 coolCrust = mix(rj * 0.58, uTint * 0.72, 0.45);
        vec3 hotVein = mix(rj * 1.15, vec3(0.86, 0.95, 1.0), 0.42);
        vec3 base = mix(coolCrust, hotVein, veins * 0.72 + 0.18);

        float mu = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float ld = limbDarkening(mu, uLimbU);
        float rim = pow(1.0 - mu, 3.0) * 0.28;

        // Relativistic magnetic polar hotspots (bright cyan-white caps for pulsars)
        float polar = pow(abs(normalize(vLocalDir).y), 7.5) * uPolarCaps;
        vec3 col = base * (0.48 + 0.52 * ld) + uTint * rim + vec3(0.95, 0.98, 1.0) * polar * (1.25 + uGlitchBoost * 1.4);

        float radiance = uHdr * uGain * (1.0 + uGlitchBoost * 0.65);
        gl_FragColor = vec4(col * radiance, 1.0);
      }
    `,
  });
}

/**
 * Additive billboard shader for Geminga's Chandra X-ray pulsar wind nebula tails
 * (2 lateral tails + 1 axial tail). Uses /assets/textures/geminga_pwn.jpg when
 * downloaded, with a crisp elongated synchrotron-tail procedural fallback.
 */
export function createPwnTailBillboardMaterial(tintHex: string, opacity = 0.62): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: null },
      uHasTex: { value: 0 },
      uTint: { value: new THREE.Color(tintHex) },
      uOpacity: { value: opacity },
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
      uniform sampler2D uTex;
      uniform float uHasTex;
      uniform vec3 uTint;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        // vUv.y runs 0 (head at pulsar) -> 1 (downstream tail tip)
        float along = vUv.y;
        float across = abs(vUv.x - 0.5) * 2.0;

        float widthEnv = mix(0.28, 0.92, pow(along, 0.65));
        float crossFade = exp(-pow(across / max(widthEnv, 0.05), 2.0) * 3.2);
        float headFade = smoothstep(0.0, 0.08, along);
        float tailFade = pow(max(0.0, 1.0 - along), 1.65);
        float ripple = 0.86 + 0.14 * sin(along * 18.0 - uTime * 2.4);
        float procAlpha = headFade * tailFade * crossFade * ripple;

        vec3 texCol = texture2D(uTex, vUv).rgb;
        float texLum = dot(texCol, vec3(0.3, 0.59, 0.11));
        float radialMask = smoothstep(1.0, 0.25, across) * headFade * tailFade;

        vec3 col = mix(uTint * (1.25 - along * 0.45), mix(texCol, uTint, 0.35) * 1.45, uHasTex);
        float alpha = mix(procAlpha, smoothstep(0.06, 0.72, texLum) * radialMask, uHasTex) * uOpacity;

        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}
