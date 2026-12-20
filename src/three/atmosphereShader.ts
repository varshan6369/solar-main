/**
 * Dual-Mesh Rayleigh + Mie + Ozone Planetary Atmosphere Shader (PR 4).
 *
 * Verbatim upstream licenses & attributions:
 *
 * 1. Dimev/atmosphere-shader (https://github.com/Dimev/atmosphere-shader)
 *    MIT License
 *    Copyright (c) 2019 Dimas "Dimev", "Skythedragon" Leenman
 *    Permission is hereby granted, free of charge, to any person obtaining a copy
 *    of this software and associated documentation files (the "Software"), to deal
 *    in the Software without restriction, including without limitation the rights
 *    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *    copies of the Software, and to permit persons to whom the Software is
 *    furnished to do so, subject to the following conditions:
 *    The above copyright notice and this permission notice shall be included in all
 *    copies or substantial portions of the Software.
 *
 * 2. wwwtyro/glsl-atmosphere (https://github.com/wwwtyro/glsl-atmosphere)
 *    This is free and unencumbered software released into the public domain (Unlicense).
 */

import * as THREE from 'three';
import type { GpuQualityTier, QualityTier } from './frameBudget';

export interface AtmosphereStepTier {
  primarySteps: number;
  secondarySteps: number;
  label: string;
}

export function getAtmosphereStepTier(tier: QualityTier | GpuQualityTier): AtmosphereStepTier {
  if (tier === 'ultra' || tier === 'high') {
    return { primarySteps: 16, secondarySteps: 8, label: '16/8' };
  }
  if (tier === 'medium') {
    return { primarySteps: 10, secondarySteps: 5, label: '10/5' };
  }
  if (tier === 'low' || tier === 'low-power') {
    return { primarySteps: 6, secondarySteps: 3, label: '6/3' };
  }
  return { primarySteps: 4, secondarySteps: 2, label: '4/2' };
}

export type AtmospherePresetKind =
  | 'earth'
  | 'mars'
  | 'venus'
  | 'jupiter'
  | 'saturn'
  | 'titan'
  | 'ice-giant'
  | 'vacuum';

export interface AtmosphereOpticalParams {
  kind: AtmospherePresetKind;
  atmosphereRadiusMult: number;
  rayleighCoeff: [number, number, number];
  mieCoeff: number;
  ozoneCoeff: [number, number, number];
  rayleighScaleHeight: number;
  mieScaleHeight: number;
  mieG: number;
  sunIntensity: number;
  sunsetWarmth: number;
}

export const ATMOSPHERE_PRESETS: Record<AtmospherePresetKind, AtmosphereOpticalParams> = {
  earth: {
    kind: 'earth',
    atmosphereRadiusMult: 1.11,
    rayleighCoeff: [5.5e-6, 13.0e-6, 22.4e-6],
    mieCoeff: 18e-6,
    ozoneCoeff: [2.04e-6, 4.97e-6, 0.214e-6],
    rayleighScaleHeight: 0.26,
    mieScaleHeight: 0.12,
    mieG: 0.76,
    sunIntensity: 22.0,
    sunsetWarmth: 1.0,
  },
  mars: {
    kind: 'mars',
    atmosphereRadiusMult: 1.085,
    // Butterscotch iron-oxide dust forward scatter (CO2 Rayleigh is thin; Mie dust dominates)
    rayleighCoeff: [19.9e-6, 13.0e-6, 5.8e-6],
    mieCoeff: 34e-6,
    ozoneCoeff: [0.0, 0.0, 0.0],
    rayleighScaleHeight: 0.30,
    mieScaleHeight: 0.18,
    mieG: 0.68,
    sunIntensity: 14.5,
    sunsetWarmth: 0.9,
  },
  venus: {
    kind: 'venus',
    atmosphereRadiusMult: 1.105,
    rayleighCoeff: [14.5e-6, 11.8e-6, 5.4e-6],
    mieCoeff: 40e-6,
    ozoneCoeff: [0.0, 0.0, 0.0],
    rayleighScaleHeight: 0.32,
    mieScaleHeight: 0.22,
    mieG: 0.70,
    sunIntensity: 17.5,
    sunsetWarmth: 0.95,
  },
  jupiter: {
    kind: 'jupiter',
    atmosphereRadiusMult: 1.075,
    rayleighCoeff: [18.0e-6, 12.2e-6, 6.8e-6],
    mieCoeff: 22e-6,
    ozoneCoeff: [0.0, 0.0, 0.0],
    rayleighScaleHeight: 0.28,
    mieScaleHeight: 0.16,
    mieG: 0.62,
    sunIntensity: 11.0,
    sunsetWarmth: 0.65,
  },
  saturn: {
    kind: 'saturn',
    atmosphereRadiusMult: 1.075,
    rayleighCoeff: [19.5e-6, 16.5e-6, 8.2e-6],
    mieCoeff: 20e-6,
    ozoneCoeff: [0.0, 0.0, 0.0],
    rayleighScaleHeight: 0.28,
    mieScaleHeight: 0.16,
    mieG: 0.62,
    sunIntensity: 10.5,
    sunsetWarmth: 0.6,
  },
  titan: {
    kind: 'titan',
    atmosphereRadiusMult: 1.11,
    rayleighCoeff: [14.0e-6, 9.2e-6, 3.6e-6],
    mieCoeff: 38e-6,
    ozoneCoeff: [0.0, 0.0, 0.0],
    rayleighScaleHeight: 0.36,
    mieScaleHeight: 0.24,
    mieG: 0.7,
    sunIntensity: 12.0,
    sunsetWarmth: 0.95,
  },
  'ice-giant': {
    kind: 'ice-giant',
    atmosphereRadiusMult: 1.095,
    rayleighCoeff: [4.2e-6, 11.8e-6, 22.5e-6],
    mieCoeff: 14e-6,
    ozoneCoeff: [0.6e-6, 0.2e-6, 0.0],
    rayleighScaleHeight: 0.28,
    mieScaleHeight: 0.14,
    mieG: 0.70,
    sunIntensity: 15.5,
    sunsetWarmth: 0.45,
  },
  vacuum: {
    kind: 'vacuum',
    atmosphereRadiusMult: 1.0,
    rayleighCoeff: [0, 0, 0],
    mieCoeff: 0,
    ozoneCoeff: [0, 0, 0],
    rayleighScaleHeight: 0.1,
    mieScaleHeight: 0.1,
    mieG: 0.0,
    sunIntensity: 0.0,
    sunsetWarmth: 0.0,
  },
};

export function createDualAtmosphereShell(
  planetRadius: number,
  preset: AtmospherePresetKind,
  gpuTier: QualityTier | GpuQualityTier = 'high'
): THREE.Mesh | null {
  if (preset === 'vacuum') return null;
  const p = ATMOSPHERE_PRESETS[preset];
  const steps = getAtmosphereStepTier(gpuTier);
  const outerR = planetRadius * p.atmosphereRadiusMult;

  const geo = new THREE.SphereGeometry(outerR, 64, 40);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uPlanetCenter: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetRadius: { value: planetRadius },
      uAtmosRadius: { value: outerR },
      uRayleigh: { value: new THREE.Vector3(...p.rayleighCoeff).multiplyScalar(1e5) },
      uMie: { value: p.mieCoeff * 1e5 },
      uOzone: { value: new THREE.Vector3(...p.ozoneCoeff).multiplyScalar(1e5) },
      uHR: { value: p.rayleighScaleHeight },
      uHM: { value: p.mieScaleHeight },
      uG: { value: p.mieG },
      uIntensity: { value: p.sunIntensity * 0.082 },
      uSunsetWarmth: { value: p.sunsetWarmth },
      uPrimarySteps: { value: steps.primarySteps },
      uSecondarySteps: { value: steps.secondarySteps },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      // Adapted from Dimev/atmosphere-shader (MIT, Copyright (c) 2019 Dimas "Dimev" Leenman)
      // and wwwtyro/glsl-atmosphere (Unlicense / Public Domain)
      uniform vec3 uSunDir;
      uniform vec3 uPlanetCenter;
      uniform float uPlanetRadius;
      uniform float uAtmosRadius;
      uniform vec3 uRayleigh;
      uniform float uMie;
      uniform vec3 uOzone;
      uniform float uHR;
      uniform float uHM;
      uniform float uG;
      uniform float uIntensity;
      uniform float uSunsetWarmth;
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
        vec3 ro = cameraPosition - uPlanetCenter;
        vec3 rd = normalize(vWorldPos - cameraPosition);
        vec3 sunDir = normalize(uSunDir);

        vec2 atmoHit = raySphere(ro, rd, uAtmosRadius);
        if (atmoHit.x > atmoHit.y || atmoHit.y < 0.0) discard;
        float tStart = max(atmoHit.x, 0.0);
        float tEnd = atmoHit.y;

        // BackSide outer halo should illuminate strictly outside the solid planet silhouette
        vec2 planetHit = raySphere(ro, rd, uPlanetRadius * 0.996);
        if (planetHit.x > 0.0) discard;

        float raySpan = max(0.0001, tEnd - tStart);
        float thickness = max(0.0001, uAtmosRadius - uPlanetRadius);
        float stepLen = raySpan / float(max(uPrimarySteps, 2));
        float mu = dot(rd, sunDir);
        float g2 = uG * uG;
        float phaseR = (3.0 / (16.0 * PI)) * (1.0 + mu * mu) * 4.2;
        float phaseM = (3.0 / (8.0 * PI)) * ((1.0 - g2) * (1.0 + mu * mu)) /
                       max(0.04, (2.0 + g2) * pow(max(0.02, 1.0 + g2 - 2.0 * uG * mu), 1.5)) * 1.45;

        // Closest approach altitude produces smooth limb fade so outer shell never shows a hard sphere edge
        float bClosest = dot(ro, rd);
        vec3 closestPt = ro - rd * bClosest;
        float limbAltNorm = clamp((length(closestPt) - uPlanetRadius) / thickness, 0.0, 1.0);
        float limbEnvelope = pow(max(1e-4, 1.0 - limbAltNorm), 1.65);

        vec3 totalR = vec3(0.0);
        vec3 totalM = vec3(0.0);
        float odR = 0.0;
        float odM = 0.0;

        for (int i = 0; i < 16; i++) {
          if (i >= uPrimarySteps) break;
          float t = tStart + (float(i) + 0.5) * stepLen;
          vec3 p = ro + rd * t;
          float pLen = length(p);
          float hNorm = clamp((pLen - uPlanetRadius) / thickness, 0.0, 1.0);
          float dR = exp(-hNorm / max(0.06, uHR)) * (stepLen / thickness);
          float dM = exp(-hNorm / max(0.05, uHM)) * (stepLen / thickness);
          odR += dR;
          odM += dM;

          vec3 nUp = p / max(0.0001, pLen);
          float sunDot = dot(nUp, sunDir);
          float dayGate = smoothstep(-0.24, 0.28, sunDot);
          float twilightBand = exp(-pow((sunDot + 0.03) * 4.4, 2.0)) * uSunsetWarmth;

          vec2 sunHit = raySphere(p, sunDir, uAtmosRadius);
          float jLen = max(0.0, sunHit.y) / float(max(uSecondarySteps, 1));
          float lOdR = 0.0;
          float lOdM = 0.0;
          for (int j = 0; j < 8; j++) {
            if (j >= uSecondarySteps) break;
            vec3 lp = p + sunDir * (float(j) + 0.5) * jLen;
            float lh = clamp((length(lp) - uPlanetRadius) / thickness, 0.0, 1.0);
            lOdR += exp(-lh / max(0.06, uHR)) * (jLen / thickness);
            lOdM += exp(-lh / max(0.05, uHM)) * (jLen / thickness);
          }

          // Moderated optical attenuation keeps bright luminous Apollo/ISS limb scatter without crushing to black
          vec3 tau = (uRayleigh * (odR + lOdR) + vec3(uMie * 0.45) * (odM + lOdM) + uOzone * (odR + lOdR)) * 0.26;
          vec3 atten = exp(-clamp(tau, 0.0, 5.5));
          vec3 warmShift = mix(vec3(1.0), vec3(1.38, 0.72, 0.42), clamp(twilightBand * 0.85, 0.0, 0.85));
          totalR += dR * dayGate * atten * warmShift;
          totalM += dM * (dayGate * 0.55 + twilightBand * 0.95) * atten;
        }

        vec3 col = uIntensity * limbEnvelope * (totalR * uRayleigh * phaseR + totalM * vec3(1.0, 0.82, 0.65) * (uMie * 0.14) * phaseM);
        float lum = max(col.r, max(col.g, col.b));
        float alpha = clamp(lum * 1.12, 0.0, 0.92);
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `dual-atmosphere-${preset}`;
  mesh.renderOrder = 4;
  mesh.userData.atmospherePreset = preset;
  mesh.userData.stepTier = steps.label;
  return mesh;
}

/**
 * Updates step tier uniform in-place without shader recompilation.
 */
export function updateDualAtmosphereTier(
  mesh: THREE.Mesh | null,
  tier: QualityTier | GpuQualityTier
): void {
  if (!mesh) return;
  const mat = mesh.material;
  if (!(mat instanceof THREE.ShaderMaterial)) return;
  const steps = getAtmosphereStepTier(tier);
  mat.uniforms.uPrimarySteps.value = steps.primarySteps;
  mat.uniforms.uSecondarySteps.value = steps.secondarySteps;
  mesh.userData.stepTier = steps.label;
}

/**
 * Surface sky dome shader: Mars butterscotch dust dome (wwwtyro-derived),
 * Moon black starfield vacuum (returns null — no sky dome),
 * Earth-analog Rayleigh/Mie sky (Poly Haven CC0 remains strictly OFF by default).
 */
export function createSurfaceSkyDome(
  kind: 'mars' | 'moon' | 'earth-analog'
): THREE.ShaderMaterial | null {
  if (kind === 'moon') return null; // Vacuum: starfield only
  const isMars = kind === 'mars';
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.45, 0.35, -0.82).normalize() },
      uZenith: { value: new THREE.Color(isMars ? 0x6b452e : 0x0b2c68) },
      uHorizon: { value: new THREE.Color(isMars ? 0xd99b66 : 0x7cb8e8) },
      uSunsetTint: { value: new THREE.Color(isMars ? 0x5c8ab5 : 0xf4a261) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      // Surface dome derived from wwwtyro/glsl-atmosphere (Unlicense)
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunsetTint;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float elev = clamp(d.y, 1e-4, 1.0);
        float sunMu = max(dot(d, normalize(uSunDir)), 1e-4);
        float lowSun = smoothstep(0.38, -0.05, uSunDir.y);
        vec3 sky = mix(uHorizon, uZenith, pow(elev, 0.52));
        // Mars blue sunset Mie forward scatter; Earth warm sunset
        sky += uSunsetTint * pow(sunMu, 6.0) * (0.28 + 0.55 * lowSun);
        // Subtle Mie solar aureole
        sky += vec3(1.0, 0.94, 0.85) * pow(sunMu, 64.0) * 0.45;
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}
