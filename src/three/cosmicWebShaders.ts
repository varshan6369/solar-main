import * as THREE from 'three';
import {
  CLUSTER_SWARM_CONFIG,
  COSMIC_WEB_BUDGETS,
  COSMIC_WEB_MODE_PRESETS,
  COSMIC_WEB_PALETTES,
  CosmicWebSettings,
  FilamentLinkDef,
  getScaledCosmicWebBudget,
  GpuQualityTier,
  SUPERCLUSTER_THERMAL_HUBS,
  UNIVERSE_WEB_CMB_CLAMP_RATIO,
  VORONOI_WEB_CONFIG,
} from '../astronomy/cosmicWebConfig';

/** Fast deterministic PRNG (Mulberry32) so cosmic structure is reproducible across loads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lightweight 3D trigonometric pseudo-curl displacement for organic neural filaments. */
function curlDisplace(
  x: number,
  y: number,
  z: number,
  freq: number,
  amp: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const fx = x * freq;
  const fy = y * freq;
  const fz = z * freq;
  const dx = Math.sin(fy * 1.13 + fz * 0.77) + 0.5 * Math.cos(fy * 2.31 - fx * 1.41);
  const dy = Math.sin(fz * 1.07 + fx * 0.89) + 0.5 * Math.cos(fz * 2.19 - fy * 1.53);
  const dz = Math.sin(fx * 1.19 + fy * 0.71) + 0.5 * Math.cos(fx * 2.27 - fz * 1.37);
  return out.set(dx * amp, dy * amp, dz * amp);
}

/** Hard spherical clamp so ZERO vertices can ever escape the Observable Universe CMB horizon. */
function clampInsideSphere(v: THREE.Vector3, maxR: number, rng: () => number): void {
  const r = v.length();
  if (r > maxR) {
    v.multiplyScalar((maxR * (0.93 + 0.06 * rng())) / r);
  }
}

export interface UpdatableWebLayer {
  group: THREE.Group;
  update: (
    ambientTime: number,
    rawDt: number,
    pixelRatio: number,
    settings: CosmicWebSettings,
    reducedMotion: boolean
  ) => void;
  dispose: () => void;
}

export interface FilamentPaletteOverride {
  voidEdge: string;
  filament: string;
  ridge: string;
  nodeCore: string;
  optBlue?: string;
  optGold?: string;
}

/** Shared GLSL filament particle shader blending Dark Matter, Thermal Gas, and Optical light. */
function createFilamentShaderMaterial(
  pointScale: number,
  farFadeStart: number,
  farFadeEnd: number,
  paletteOverride?: FilamentPaletteOverride
): THREE.ShaderMaterial {
  const dm = paletteOverride ?? COSMIC_WEB_PALETTES.darkMatter;
  const th = COSMIC_WEB_PALETTES.thermalGas;
  const op = COSMIC_WEB_PALETTES.optical;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uDmWeight: { value: 0.78 },
      uThWeight: { value: 0.42 },
      uOptWeight: { value: 0.92 },
      uFilamentIntensity: { value: 1.08 },
      uThermalIntensity: { value: 1.0 },
      uNodeGlow: { value: 1.12 },
      uFlowSpeed: { value: 0.85 },
      uPointScale: { value: pointScale },
      uFarStart: { value: farFadeStart },
      uFarEnd: { value: farFadeEnd },
      // Palette uniforms (editable from cosmicWebConfig.ts)
      uDmVoid: { value: new THREE.Color(dm.voidEdge) },
      uDmFil: { value: new THREE.Color(dm.filament) },
      uDmRidge: { value: new THREE.Color(dm.ridge) },
      uDmNode: { value: new THREE.Color(dm.nodeCore) },
      uThCool: { value: new THREE.Color(th.coolInfall) },
      uThWarm: { value: new THREE.Color(th.warmFilament) },
      uThHot: { value: new THREE.Color(th.hotCore) },
      uThPeak: { value: new THREE.Color(th.agnWhite) },
      uOptBlue: { value: new THREE.Color(paletteOverride?.optBlue ?? op.spiralBlue) },
      uOptGold: { value: new THREE.Color(paletteOverride?.optGold ?? op.warmGold) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aDensity;  // 0 = diffuse sheet/halo, 1 = dense filament spine / cluster node
      attribute float aFlowT;    // 0 -> 1 oriented toward heavier gravitational hub
      attribute float aSeed;     // per-particle variation & thermal phase

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlowSpeed;
      uniform float uPointScale;
      uniform float uFarStart;
      uniform float uFarEnd;
      uniform float uNodeGlow;

      varying float vDensity;
      varying float vFlowPulse;
      varying float vSeed;
      varying float vDistFade;

      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(8.0, -mv.z);

        // Gentle gravitational accretion pulse drifting strictly toward massive nodes (aFlowT -> 1)
        float waveArg = fract(aFlowT * 2.0 - uTime * 0.085 * uFlowSpeed + aSeed);
        float pulse = exp(-pow((waveArg - 0.5) * 6.5, 2.0));
        vFlowPulse = uFlowSpeed > 0.001 ? pulse * (0.18 + 0.36 * aDensity) : 0.0;

        float nodeBoost = mix(1.0, 1.0 + 0.42 * (uNodeGlow - 0.8), smoothstep(0.58, 1.0, aDensity));
        float pr = min(2.0, max(1.0, uPixelRatio));
        float rawSize = aSize * 0.56 * nodeBoost * (1.0 + vFlowPulse * 0.24) * pr * (uPointScale / d);
        gl_PointSize = clamp(rawSize, 0.85, 6.2 * pr);

        vDensity = aDensity;
        vSeed = aSeed;
        vDistFade = smoothstep(uFarEnd, uFarStart, d);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDmWeight;
      uniform float uThWeight;
      uniform float uOptWeight;
      uniform float uFilamentIntensity;
      uniform float uThermalIntensity;
      uniform float uNodeGlow;

      uniform vec3 uDmVoid;
      uniform vec3 uDmFil;
      uniform vec3 uDmRidge;
      uniform vec3 uDmNode;
      uniform vec3 uThCool;
      uniform vec3 uThWarm;
      uniform vec3 uThHot;
      uniform vec3 uThPeak;
      uniform vec3 uOptBlue;
      uniform vec3 uOptGold;

      varying float vDensity;
      varying float vFlowPulse;
      varying float vSeed;
      varying float vDistFade;

      void main() {
        if (vDistFade <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;

        // Crisp core + delicate filament dust apron so particles weave lacy neural tendrils without blobby white orbs
        float core = exp(-r * r * 15.0);
        float soft = exp(-r * 3.1) * smoothstep(1.0, 0.20, r);
        float shape = mix(soft * 0.72, core * 0.78 + soft * 0.46, vDensity);

        // 1) Millennium Dark Matter palette (deep ultraviolet -> royal violet -> magenta-rose -> blazing gold-white node)
        vec3 dmCol = mix(uDmVoid, uDmFil, smoothstep(0.04, 0.36, vDensity));
        dmCol = mix(dmCol, uDmRidge, smoothstep(0.36, 0.70, vDensity));
        dmCol = mix(dmCol, uDmNode, smoothstep(0.70, 0.95, vDensity));

        // 2) IllustrisTNG Thermal Gas palette (sapphire infall -> magenta WHIM -> amber core -> white peak)
        vec3 thCol = mix(uThCool, uThWarm, smoothstep(0.12, 0.52, vDensity));
        thCol = mix(thCol, uThHot, smoothstep(0.52, 0.82, vDensity));
        thCol = mix(thCol, uThPeak, smoothstep(0.84, 1.0, vDensity));

        // 3) Optical galaxy-light palette (cool blue spirals in filaments, warm golden ellipticals in cores)
        vec3 opCol = mix(uOptBlue, uOptGold, smoothstep(0.28, 0.86, vDensity * 0.78 + vSeed * 0.28));

        float wSum = max(0.001, uDmWeight + uThWeight * uThermalIntensity + uOptWeight);
        vec3 blendedCol = (
          dmCol * uDmWeight +
          thCol * (uThWeight * uThermalIntensity) +
          opCol * uOptWeight
        ) / wSum;

        // Brighten along flowing accretion wave crests and supercluster intersections (guarded pow + HDR clamp)
        float nodeAmp = mix(0.22, 0.62 * uNodeGlow, pow(max(1e-4, vDensity), 1.42));
        float lum = shape * (nodeAmp + vFlowPulse * 0.28) * uFilamentIntensity * vDistFade;
        if (lum <= 0.003) discard;

        // Keep peaks velvety violet-lavender (never clipping into flat white orbs) unless optical/thermal dominates
        float whiteTint = clamp(core * smoothstep(0.74, 1.0, vDensity) * mix(0.12, 0.34, clamp(uOptWeight + uThWeight, 0.0, 1.0)), 0.0, 0.38);
        vec3 finalCol = mix(blendedCol, vec3(0.92, 0.84, 1.0), whiteTint);
        vec3 hdr = clamp(finalCol * lum, vec3(0.0), vec3(0.86));
        gl_FragColor = vec4(hdr, clamp(lum, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
}

/** Shared GLSL volumetric animated fBM thermal ICM & AGN shock-heating bubble shader. */
function createThermalHaloMaterial(
  pointScale: number,
  maxPixelSize: number,
  paletteOverride?: FilamentPaletteOverride
): THREE.ShaderMaterial {
  const th = COSMIC_WEB_PALETTES.thermalGas;
  const dm = paletteOverride ?? COSMIC_WEB_PALETTES.darkMatter;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: 0.55 },
      uThermalWeight: { value: 0.42 },
      uNodeGlow: { value: 1.12 },
      uAnimate: { value: 1.0 },
      uPointScale: { value: pointScale },
      uMaxPx: { value: maxPixelSize },
      uCoreCol: { value: new THREE.Color(paletteOverride ? dm.nodeCore : th.agnWhite) },
      uHotCol: { value: new THREE.Color(paletteOverride ? dm.ridge : th.hotCore) },
      uOutflowCol: { value: new THREE.Color(paletteOverride ? dm.voidEdge : th.outflowRed) },
      uDmNodeCol: { value: new THREE.Color(dm.nodeCore) },
      uDmRimCol: { value: new THREE.Color(dm.filament) },
    },
    vertexShader: /* glsl */ `
      attribute float aRadius;
      attribute float aIntensity;
      attribute float aHotBias;
      attribute float aSeed;

      uniform float uPixelRatio;
      uniform float uPointScale;
      uniform float uMaxPx;
      uniform float uTime;
      uniform float uAnimate;

      varying float vIntensity;
      varying float vHotBias;
      varying float vSeed;
      varying float vBreath;

      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(14.0, -mv.z);
        float breath = 1.0 + uAnimate * 0.055 * sin(uTime * 0.48 + aSeed * 12.56);
        float pr = min(2.0, max(1.0, uPixelRatio));
        gl_PointSize = clamp(aRadius * breath * pr * (uPointScale / d), 3.0, uMaxPx * pr);
        vIntensity = aIntensity * smoothstep(1150.0, 220.0, d);
        vHotBias = aHotBias;
        vSeed = aSeed;
        vBreath = breath;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uThermalWeight;
      uniform float uNodeGlow;
      uniform float uAnimate;
      uniform vec3 uCoreCol;
      uniform vec3 uHotCol;
      uniform vec3 uOutflowCol;
      uniform vec3 uDmNodeCol;
      uniform vec3 uDmRimCol;

      varying float vIntensity;
      varying float vHotBias;
      varying float vSeed;
      varying float vBreath;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * noise2(p);
          p = m * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        if (uOpacity <= 0.004 || vIntensity <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;

        // Rotate UV deterministically per node + drift slowly for living shock-heated ICM turbulence
        float ang = vSeed * 6.2831;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 ruv = vec2(ca * uv.x - sa * uv.y, sa * uv.x + ca * uv.y);
        float t = uTime * 0.11 * uAnimate;

        float turb = fbm(ruv * 2.6 + vec2(vSeed * 17.0 + t, vSeed * 31.0 - t * 0.7));
        float radialSpokes = 0.5 + 0.5 * sin(atan(ruv.y, ruv.x) * 5.0 + turb * 3.8);

        float edgeFade = smoothstep(1.0, 0.22, r);
        float softEdge = edgeFade * sqrt(max(0.0, edgeFade));
        float core = exp(-r * r * 18.0);
        float innerShock = exp(-r * 3.6) * (0.58 + 0.56 * turb) * edgeFade;
        float agnBubble = exp(-r * 2.55) * (0.26 + 0.74 * turb * radialSpokes) * softEdge;

        // Blend thermal outflow palette vs dark-matter / silver-white halo
        vec3 thCol = mix(uOutflowCol, uHotCol, smoothstep(0.22, 0.72, innerShock + turb * 0.25));
        thCol = mix(thCol, uCoreCol, clamp(core * 1.15, 0.0, 1.0));
        vec3 dmCol = mix(uDmRimCol, uDmNodeCol, clamp(core * 1.1 + innerShock * 0.55, 0.0, 1.0));

        float thMix = clamp(uThermalWeight * 0.85, 0.0, 1.0);
        vec3 col = mix(dmCol, thCol, thMix);

        float haloLum = (core * 0.36 + innerShock * 0.26 * vHotBias + agnBubble * 0.16 * thMix) * edgeFade;
        float finalLum = haloLum * vIntensity * uOpacity * uNodeGlow * vBreath;
        if (finalLum <= 0.003) discard;

        gl_FragColor = vec4(clamp(col * finalLum, vec3(0.0), vec3(0.62)), clamp(finalLum, 0.0, 0.85));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * 1) LOCAL GROUP TIDAL STREAMS
 *    - Magellanic Stream HI gas & stripped star arch linking LMC/SMC around the Milky Way halo
 *    - Faint M31 <-> Milky Way mutual gravitational infall bridge (~110 km/s)
 */
export function createLocalGroupTidalStreams(
  mwPos: THREE.Vector3,
  m31Pos: THREE.Vector3,
  lmcPos: THREE.Vector3,
  smcPos: THREE.Vector3,
  isMobile: boolean
): UpdatableWebLayer {
  const budget = isMobile ? COSMIC_WEB_BUDGETS.mobile : COSMIC_WEB_BUDGETS.desktop;
  const total = budget.localGroupStreamParticles;
  const rng = mulberry32(0x10ca1923);

  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const alpha = new Float32Array(total);
  const flowT = new Float32Array(total);
  const seed = new Float32Array(total);

  // Build smooth 3D Magellanic Stream curve trailing behind LMC/SMC around MW
  const tailDir = lmcPos.clone().sub(mwPos).normalize();
  const magPts = [
    smcPos.clone().add(new THREE.Vector3(0.4, -0.6, 0.5)),
    smcPos.clone(),
    lmcPos.clone(),
    lmcPos.clone().lerp(mwPos, 0.35).add(new THREE.Vector3(-2.6, -4.4, 2.8)),
    mwPos.clone().addScaledVector(tailDir, -6.5).add(new THREE.Vector3(-3.8, -6.2, 4.4)),
    mwPos.clone().addScaledVector(tailDir, -11.5).add(new THREE.Vector3(-1.2, -7.8, 6.2)),
  ];
  const magCurve = new THREE.CatmullRomCurve3(magPts);

  // Build M31 <-> MW tidal infall bridge curve
  const midBridge = mwPos.clone().lerp(m31Pos, 0.5).add(new THREE.Vector3(0, 4.8, -1.8));
  const bridgeCurve = new THREE.QuadraticBezierCurve3(mwPos, midBridge, m31Pos);

  const magCount = Math.floor(total * 0.56);
  const tmp = new THREE.Vector3();
  const tmpCurl = new THREE.Vector3();
  const cHI = new THREE.Color('#67e8f9');
  const cMagStar = new THREE.Color('#c4b5fd');
  const cBridgeBlue = new THREE.Color('#93c5fd');
  const cBridgeGold = new THREE.Color('#fde68a');
  const cOut = new THREE.Color();

  for (let i = 0; i < total; i++) {
    const isMag = i < magCount;
    if (isMag) {
      const t = rng();
      magCurve.getPoint(t, tmp);
      const spread = 0.55 + Math.sin(t * Math.PI) * 1.45;
      curlDisplace(tmp.x, tmp.y, tmp.z, 0.32, spread * 0.55, tmpCurl);
      tmp.add(tmpCurl);
      tmp.x += (rng() - 0.5) * spread;
      tmp.y += (rng() - 0.5) * spread * 0.72;
      tmp.z += (rng() - 0.5) * spread;

      const isStar = rng() < 0.25;
      cOut.copy(isStar ? cMagStar : cHI).lerp(new THREE.Color('#38bdf8'), rng() * 0.45);
      size[i] = isStar ? 1.8 + rng() * 2.4 : 3.2 + rng() * 5.2;
      alpha[i] = (isStar ? 0.42 : 0.20) * Math.sin(Math.min(1, t * 0.92 + 0.06) * Math.PI);
      flowT[i] = t;
    } else {
      const t = rng();
      bridgeCurve.getPoint(t, tmp);
      // Taper tighter near MW (t=0) and M31 (t=1), fan gently in mid-bridge
      const pinch = Math.sin(t * Math.PI);
      const spread = 1.6 + pinch * 4.8;
      curlDisplace(tmp.x, tmp.y, tmp.z, 0.08, spread * 0.45, tmpCurl);
      tmp.add(tmpCurl);
      tmp.x += (rng() - 0.5) * spread;
      tmp.y += (rng() - 0.5) * spread * 0.65;
      tmp.z += (rng() - 0.5) * spread;

      cOut.copy(cBridgeBlue).lerp(cBridgeGold, Math.pow(1 - pinch, 1.8) * 0.65);
      size[i] = 1.5 + rng() * 3.8;
      alpha[i] = (0.14 + 0.18 * (1 - pinch * 0.45)) * (0.55 + 0.45 * rng());
      // Bidirectional infall: t < 0.5 flows toward MW, t >= 0.5 flows toward M31
      flowT[i] = t < 0.5 ? 1.0 - t * 2.0 : (t - 0.5) * 2.0;
    }

    pos[i * 3] = tmp.x;
    pos[i * 3 + 1] = tmp.y;
    pos[i * 3 + 2] = tmp.z;
    col[i * 3] = cOut.r;
    col[i * 3 + 1] = cOut.g;
    col[i * 3 + 2] = cOut.b;
    seed[i] = rng();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aFlowT', new THREE.BufferAttribute(flowT, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uFlowSpeed: { value: 0.85 },
      uFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      attribute float aFlowT;
      attribute float aSeed;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlowSpeed;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(5.0, -mv.z);
        float wave = fract(aFlowT * 1.5 - uTime * 0.09 * uFlowSpeed + aSeed);
        float pulse = uFlowSpeed > 0.001 ? exp(-pow((wave - 0.5) * 5.5, 2.0)) * 0.45 : 0.0;
        gl_PointSize = clamp(aSize * uPixelRatio * (110.0 / d), 1.1, 10.5);
        vColor = aColor;
        vAlpha = aAlpha * (1.0 + pulse) * smoothstep(420.0, 80.0, d);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFade;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.004 || uFade <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;
        float g = exp(-r * r * 5.2) * smoothstep(1.0, 0.25, r);
        float a = g * vAlpha * uFade;
        gl_FragColor = vec4(vColor * a, clamp(a, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'local-group-tidal-streams';
  pts.frustumCulled = false;
  pts.renderOrder = -2;

  const group = new THREE.Group();
  group.name = 'local-group-streams-layer';
  group.add(pts);

  return {
    group,
    update: (ambientTime, _rawDt, pixelRatio, settings, reducedMotion) => {
      mat.uniforms.uTime.value = ambientTime;
      mat.uniforms.uPixelRatio.value = pixelRatio;
      mat.uniforms.uFlowSpeed.value = reducedMotion ? 0 : settings.flowSpeed;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * 2) VIRGO / LANIAKEA SUPERCLUSTER ORGANIC GALAXY-FILAMENT ATLAS + THERMAL ICM HALOS
 *    Batched into 2 draw calls total (1 Points for all filaments, 1 Points for all thermal hubs).
 */
export function createSuperclusterFilamentWeb(
  posById: Map<string, THREE.Vector3>,
  links: readonly FilamentLinkDef[],
  isMobile: boolean,
  customHubs?: ReadonlyArray<{ id: string; radius: number; intensity: number; hotBias: number }>,
  particleCountOverride?: number,
  paletteOverride?: FilamentPaletteOverride
): UpdatableWebLayer {
  const budget = isMobile ? COSMIC_WEB_BUDGETS.mobile : COSMIC_WEB_BUDGETS.desktop;
  const rng = mulberry32(customHubs ? 0x2023cf09 : 0x2023cf04);

  const validLinks = links.filter((l) => posById.has(l.from) && posById.has(l.to));
  const totalWeight = validLinks.reduce((acc, l) => acc + l.weight, 0) || 1;
  const totalParticles = particleCountOverride ?? budget.superclusterFilamentParticles;

  const pos = new Float32Array(totalParticles * 3);
  const size = new Float32Array(totalParticles);
  const density = new Float32Array(totalParticles);
  const flowT = new Float32Array(totalParticles);
  const seed = new Float32Array(totalParticles);

  const tmp = new THREE.Vector3();
  const tmpCurl = new THREE.Vector3();
  const perpA = new THREE.Vector3();
  const perpB = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);

  let cursor = 0;
  for (let li = 0; li < validLinks.length; li++) {
    const link = validLinks[li];
    const p0 = posById.get(link.from)!;
    const p2 = posById.get(link.to)!;
    const p1 = p0
      .clone()
      .lerp(p2, 0.5)
      .add(
        new THREE.Vector3(
          (rng() - 0.5) * link.spread * 2.2,
          link.archY ?? 0,
          (rng() - 0.5) * link.spread * 2.2
        )
      );
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const count =
      li === validLinks.length - 1
        ? totalParticles - cursor
        : Math.max(80, Math.round((link.weight / totalWeight) * totalParticles));

    for (let k = 0; k < count && cursor < totalParticles; k++, cursor++) {
      // Slightly denser near endpoints (gravitational node accretion!)
      let t = rng();
      if (rng() < 0.35) {
        t = t < 0.5 ? Math.pow(t * 2, 1.55) * 0.5 : 1 - Math.pow((1 - t) * 2, 1.55) * 0.5;
      }
      curve.getPoint(t, tmp);
      curve.getTangent(t, tangent).normalize();
      if (Math.abs(tangent.y) > 0.92) upRef.set(1, 0, 0);
      else upRef.set(0, 1, 0);
      perpA.crossVectors(tangent, upRef).normalize();
      perpB.crossVectors(tangent, perpA).normalize();

      // Pinch tighter at cluster hubs, fan organically into braided sub-filaments in between
      const midEnv = Math.sin(t * Math.PI);
      const isSpine = rng() < 0.42;
      const braidIdx = k % 3;
      const braidAngle = t * Math.PI * 3.0 + braidIdx * 2.094;
      const u1 = Math.max(1e-4, rng());
      const gaussR = Math.sqrt(-2 * Math.log(u1)) * (isSpine ? 0.36 : 0.95);
      const rad = gaussR * link.spread * (0.48 + 0.78 * midEnv);
      const theta = rng() * Math.PI * 2;

      tmp.addScaledVector(perpA, Math.cos(theta) * rad + Math.cos(braidAngle) * link.spread * 0.32 * midEnv);
      tmp.addScaledVector(perpB, Math.sin(theta) * rad + Math.sin(braidAngle) * link.spread * 0.28 * midEnv);
      curlDisplace(tmp.x, tmp.y, tmp.z, 0.045, link.spread * 0.58 * (0.35 + 0.65 * midEnv), tmpCurl);
      tmp.add(tmpCurl);

      pos[cursor * 3] = tmp.x;
      pos[cursor * 3 + 1] = tmp.y;
      pos[cursor * 3 + 2] = tmp.z;

      const endDensity = Math.pow(1 - midEnv, 1.5);
      const coreProx = Math.exp(-gaussR * gaussR * 0.9);
      const dVal = THREE.MathUtils.clamp(
        (0.18 + 0.52 * coreProx + 0.44 * endDensity) * (0.72 + 0.28 * link.thermal),
        0.05,
        1.0
      );
      density[cursor] = dVal;
      size[cursor] = isSpine ? 1.7 + Math.pow(rng(), 2.2) * 4.4 : 1.2 + rng() * 3.2;
      flowT[cursor] = t;
      seed[cursor] = rng();
    }
  }

  const filGeo = new THREE.BufferGeometry();
  filGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  filGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  filGeo.setAttribute('aDensity', new THREE.BufferAttribute(density, 1));
  filGeo.setAttribute('aFlowT', new THREE.BufferAttribute(flowT, 1));
  filGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const filMat = createFilamentShaderMaterial(220.0, 260.0, 960.0, paletteOverride);
  const filPts = new THREE.Points(filGeo, filMat);
  filPts.name = 'supercluster-filament-web';
  filPts.frustumCulled = false;
  filPts.renderOrder = -2;

  // Thermal ICM & AGN feedback halo sprites at major Virgo/Laniakea hubs
  const activeHubs = (customHubs ?? SUPERCLUSTER_THERMAL_HUBS).filter((h) => posById.has(h.id));
  const hPos = new Float32Array(activeHubs.length * 3);
  const hRad = new Float32Array(activeHubs.length);
  const hInt = new Float32Array(activeHubs.length);
  const hHot = new Float32Array(activeHubs.length);
  const hSeed = new Float32Array(activeHubs.length);

  for (let i = 0; i < activeHubs.length; i++) {
    const hub = activeHubs[i];
    const p = posById.get(hub.id)!;
    hPos[i * 3] = p.x;
    hPos[i * 3 + 1] = p.y;
    hPos[i * 3 + 2] = p.z;
    hRad[i] = hub.radius;
    hInt[i] = hub.intensity;
    hHot[i] = hub.hotBias;
    hSeed[i] = rng();
  }

  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
  haloGeo.setAttribute('aRadius', new THREE.BufferAttribute(hRad, 1));
  haloGeo.setAttribute('aIntensity', new THREE.BufferAttribute(hInt, 1));
  haloGeo.setAttribute('aHotBias', new THREE.BufferAttribute(hHot, 1));
  haloGeo.setAttribute('aSeed', new THREE.BufferAttribute(hSeed, 1));

  const haloMat = createThermalHaloMaterial(300.0, isMobile ? 75.0 : 110.0, paletteOverride);
  const haloPts = new THREE.Points(haloGeo, haloMat);
  haloPts.name = 'supercluster-thermal-halos';
  haloPts.frustumCulled = false;
  haloPts.renderOrder = -3;

  const group = new THREE.Group();
  group.name = 'supercluster-cosmic-web-layer';
  group.add(haloPts);
  group.add(filPts);

  let curDm = COSMIC_WEB_MODE_PRESETS.composite.darkMatterWeight;
  let curTh = COSMIC_WEB_MODE_PRESETS.composite.thermalWeight;
  let curOpt = COSMIC_WEB_MODE_PRESETS.composite.opticalWeight;
  let curHaloBoost = COSMIC_WEB_MODE_PRESETS.composite.thermalHaloBoost;

  return {
    group,
    update: (ambientTime, rawDt, pixelRatio, settings, reducedMotion) => {
      const preset = COSMIC_WEB_MODE_PRESETS[settings.mode];
      const damp = 6.5;
      curDm = THREE.MathUtils.damp(curDm, preset.darkMatterWeight, damp, rawDt);
      curTh = THREE.MathUtils.damp(curTh, preset.thermalWeight, damp, rawDt);
      curOpt = THREE.MathUtils.damp(curOpt, preset.opticalWeight, damp, rawDt);
      curHaloBoost = THREE.MathUtils.damp(curHaloBoost, preset.thermalHaloBoost, damp, rawDt);

      filMat.uniforms.uTime.value = ambientTime;
      filMat.uniforms.uPixelRatio.value = pixelRatio;
      filMat.uniforms.uDmWeight.value = curDm;
      filMat.uniforms.uThWeight.value = curTh;
      filMat.uniforms.uOptWeight.value = curOpt;
      filMat.uniforms.uFilamentIntensity.value = settings.filamentIntensity * 0.92;
      filMat.uniforms.uThermalIntensity.value = settings.thermalIntensity;
      filMat.uniforms.uNodeGlow.value = settings.nodeGlow;
      filMat.uniforms.uFlowSpeed.value = reducedMotion ? 0 : settings.flowSpeed;

      haloMat.uniforms.uTime.value = ambientTime;
      haloMat.uniforms.uPixelRatio.value = pixelRatio;
      haloMat.uniforms.uOpacity.value = curHaloBoost * settings.thermalIntensity * 0.58;
      haloMat.uniforms.uThermalWeight.value = curTh;
      haloMat.uniforms.uNodeGlow.value = settings.nodeGlow;
      haloMat.uniforms.uAnimate.value = reducedMotion ? 0 : 1;
    },
    dispose: () => {
      filGeo.dispose();
      filMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
}

/**
 * Helper: finds indices and squared distances of the 3 nearest 3D Voronoi void seeds.
 * Fast zero-allocation inner loop (~120 ops for 40 seeds).
 */
function findNearest3Seeds(
  px: number,
  py: number,
  pz: number,
  seeds: ReadonlyArray<{ x: number; y: number; z: number; weight: number }>,
  outIdx: Int32Array
): void {
  let i0 = 0;
  let i1 = 1;
  let i2 = 2;
  let d0 = Infinity;
  let d1 = Infinity;
  let d2 = Infinity;
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const dx = px - s.x;
    const dy = py - s.y;
    const dz = pz - s.z;
    // Slight multiplicative radius bias so hero voids (like Boötes) carve wider cavernous cells
    const d = (dx * dx + dy * dy + dz * dz) * s.weight;
    if (d < d0) {
      d2 = d1; i2 = i1;
      d1 = d0; i1 = i0;
      d0 = d;  i0 = i;
    } else if (d < d1) {
      d2 = d1; i2 = i1;
      d1 = d;  i1 = i;
    } else if (d < d2) {
      d2 = d;  i2 = i;
    }
  }
  outIdx[0] = i0;
  outIdx[1] = i1;
  outIdx[2] = i2;
}

/**
 * Projects a 3D point onto the exact equidistant triple-junction line of 3 Voronoi seeds
 * (`|x - a| = |x - b| = |x - c|`). Returns false if the 3 seeds are nearly collinear.
 */
function projectToVoronoiEdge(
  p: THREE.Vector3,
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
  out: THREE.Vector3
): boolean {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z;
  // Normal to triangle plane (direction of Voronoi triple-junction edge line)
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const n2 = nx * nx + ny * ny + nz * nz;
  if (n2 < 1e-3) return false;

  const ab2 = abx * abx + aby * aby + abz * abz;
  const ac2 = acx * acx + acy * acy + acz * acz;
  // 3D triangle circumcenter relative to `a`: ((ac2*(ab x n)) + (ab2*(n x ac))) / (2*|n|^2)
  const abxnX = aby * nz - abz * ny;
  const abxnY = abz * nx - abx * nz;
  const abxnZ = abx * ny - aby * nx;
  const nxacX = ny * acz - nz * acy;
  const nxacY = nz * acx - nx * acz;
  const nxacZ = nx * acy - ny * acx;
  const inv = 0.5 / n2;
  const cx = a.x + (abxnX * ac2 + nxacX * ab2) * inv;
  const cy = a.y + (abxnY * ac2 + nxacY * ab2) * inv;
  const cz = a.z + (abxnZ * ac2 + nxacZ * ab2) * inv;

  // Slide `p` onto the line through circumcenter `c` parallel to `n`
  const invN = 1.0 / Math.sqrt(n2);
  const ux = nx * invN, uy = ny * invN, uz = nz * invN;
  const t = (p.x - cx) * ux + (p.y - cy) * uy + (p.z - cz) * uz;
  out.set(cx + ux * t, cy + uy * t, cz + uz * t);
  return true;
}

interface VoronoiWebBuildOptions {
  seedValue: number;
  maxRadius: number;
  voidCellCount: number;
  totalParticles: number;
  haloCount: number;
  landmarkNodes: ReadonlyArray<{ pos: THREE.Vector3; massWeight: number }>;
  anchoredVoids: ReadonlyArray<{ pos: THREE.Vector3; radius: number }>;
  flattenY: number;
  pointScale: number;
  farFadeStart: number;
  farFadeEnd: number;
  haloPointScale: number;
  haloMaxPx: number;
  preferVioletInComposite: boolean;
  layerName: string;
  clampHardToSphere: boolean;
}

/**
 * Shared TRUE 3D VORONOI COSMIC WEB generator.
 * Projects particles directly onto real 3D Voronoi cell faces (walls), triple-junction edges (spines),
 * and 4-cell vertices (golden supercluster knots) — guaranteeing genuinely EMPTY, PITCH-BLACK
 * cavernous voids with zero wireframe cages or solid blob meshes.
 */
function buildTrueVoronoiWebLayer(opts: VoronoiWebBuildOptions): UpdatableWebLayer {
  const rng = mulberry32(opts.seedValue);
  const maxR = opts.maxRadius;
  const cfg = VORONOI_WEB_CONFIG;

  // 1) Seed 3D Voronoi void centers (anchored real voids first, then Poisson-spaced cavities)
  const voidSeeds: Array<{ x: number; y: number; z: number; weight: number; minClearR: number }> = [];
  for (const av of opts.anchoredVoids) {
    voidSeeds.push({
      x: av.pos.x,
      y: av.pos.y,
      z: av.pos.z,
      weight: 0.76, // expands cell slightly so hero voids feel cavernously stark
      minClearR: av.radius * 0.88,
    });
  }

  const targetVoids = Math.max(18, opts.voidCellCount);
  const approxCellSpacing = maxR * Math.pow(3.2 / targetVoids, 1 / 3) * 0.78;
  const minSpaceSq = approxCellSpacing * approxCellSpacing;
  let guard = 0;
  while (voidSeeds.length < targetVoids && guard < targetVoids * 28) {
    guard++;
    const r = maxR * (0.14 + 0.82 * Math.cbrt(rng()));
    const th = rng() * Math.PI * 2;
    const ph = Math.acos(2 * rng() - 1);
    const x = r * Math.sin(ph) * Math.cos(th);
    const y = r * Math.cos(ph) * opts.flattenY;
    const z = r * Math.sin(ph) * Math.sin(th);
    // Keep hero landmark superclusters on Voronoi walls instead of buried inside void centers
    if (opts.landmarkNodes.some((lm) => {
      const dx = lm.pos.x - x, dy = lm.pos.y - y, dz = lm.pos.z - z;
      return dx * dx + dy * dy + dz * dz < 36 * 36;
    })) continue;
    if (voidSeeds.some((s) => {
      const dx = s.x - x, dy = s.y - y, dz = s.z - z;
      return dx * dx + dy * dy + dz * dz < minSpaceSq;
    })) continue;
    voidSeeds.push({
      x,
      y,
      z,
      weight: 0.88 + rng() * 0.28,
      minClearR: approxCellSpacing * (0.36 + rng() * 0.14),
    });
  }

  // Helper to verify a point isn't strictly inside any hero anchored void core
  const isInsideAnchoredVoid = (v: THREE.Vector3): boolean => {
    for (let i = 0; i < opts.anchoredVoids.length; i++) {
      const av = opts.anchoredVoids[i];
      const dx = v.x - av.pos.x, dy = v.y - av.pos.y, dz = v.z - av.pos.z;
      const rClear = av.radius * 0.86;
      if (dx * dx + dy * dy + dz * dz < rClear * rClear) return true;
    }
    return false;
  };

  // 2) Harvest true Voronoi vertices (points where 3+ triple-junction ridges intersect) + real landmarks
  const knots: Array<{ pos: THREE.Vector3; mass: number }> = [];
  for (const lm of opts.landmarkNodes) {
    const p = lm.pos.clone();
    if (opts.clampHardToSphere) clampInsideSphere(p, maxR * 0.95, rng);
    knots.push({ pos: p, mass: lm.massWeight });
  }

  const nearestIdx = new Int32Array(3);
  const probe = new THREE.Vector3();
  const proj = new THREE.Vector3();
  const curl = new THREE.Vector3();

  // Sample candidate triple-junction intersections to locate natural Voronoi vertex hubs
  const targetKnots = Math.min(230, opts.landmarkNodes.length + Math.round(targetVoids * 3.4));
  let kGuard = 0;
  while (knots.length < targetKnots && kGuard < targetKnots * 28) {
    kGuard++;
    const r = maxR * Math.pow(rng(), 0.36);
    const th = rng() * Math.PI * 2;
    const ph = Math.acos(2 * rng() - 1);
    probe.set(
      r * Math.sin(ph) * Math.cos(th),
      r * Math.cos(ph) * opts.flattenY,
      r * Math.sin(ph) * Math.sin(th)
    );
    findNearest3Seeds(probe.x, probe.y, probe.z, voidSeeds, nearestIdx);
    const s0 = voidSeeds[nearestIdx[0]];
    const s1 = voidSeeds[nearestIdx[1]];
    const s2 = voidSeeds[nearestIdx[2]];
    if (!projectToVoronoiEdge(probe, s0, s1, s2, proj)) continue;
    if (proj.length() > maxR * 0.94) continue;
    // Check that s0, s1, s2 are still reasonably close (true Voronoi edge point, not far outside)
    const d0 = Math.hypot(proj.x - s0.x, proj.y - s0.y, proj.z - s0.z);
    if (d0 > approxCellSpacing * 1.48) continue;
    if (isInsideAnchoredVoid(proj)) continue;
    // Slight organic curl warp so vertex knots sit directly on the warped filament intersections
    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqPrimary, cfg.curlAmpPrimary * 0.55, curl);
    proj.add(curl);
    if (opts.clampHardToSphere) clampInsideSphere(proj, maxR * 0.94, rng);
    if (knots.some((k) => k.pos.distanceToSquared(proj) < 23 * 23)) continue;
    knots.push({ pos: proj.clone(), mass: 0.45 + Math.pow(rng(), 2.1) * 1.75 });
  }

  // 3) Allocate batched GPU particle arrays
  const total = opts.totalParticles;
  const pos = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const density = new Float32Array(total);
  const flowT = new Float32Array(total);
  const seed = new Float32Array(total);

  const spineBudget = Math.floor(total * cfg.layerRatios.spines);
  const wallBudget = Math.floor(total * cfg.layerRatios.walls);
  const knotBudget = Math.floor(total * cfg.layerRatios.knots);

  let cursor = 0;
  const edgeDir = new THREE.Vector3();
  const perpA = new THREE.Vector3();
  const perpB = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);

  // PASS A: Triple-junction Voronoi filament spines (crisp vivid magenta-violet/rose neural ridges)
  let sGuard = 0;
  while (cursor < spineBudget && sGuard < spineBudget * 5) {
    sGuard++;
    const r = maxR * Math.pow(rng(), 0.35);
    const th = rng() * Math.PI * 2;
    const ph = Math.acos(2 * rng() - 1);
    probe.set(
      r * Math.sin(ph) * Math.cos(th),
      r * Math.cos(ph) * opts.flattenY,
      r * Math.sin(ph) * Math.sin(th)
    );
    findNearest3Seeds(probe.x, probe.y, probe.z, voidSeeds, nearestIdx);
    const s0 = voidSeeds[nearestIdx[0]];
    const s1 = voidSeeds[nearestIdx[1]];
    const s2 = voidSeeds[nearestIdx[2]];
    if (!projectToVoronoiEdge(probe, s0, s1, s2, proj)) continue;
    if (proj.length() > maxR * 0.99) continue;

    // Verify no 4th void seed is significantly closer (guarantees a true cavity-framing ridge!)
    const dEdgeSq = (proj.x - s0.x) ** 2 + (proj.y - s0.y) ** 2 + (proj.z - s0.z) ** 2;
    if (dEdgeSq > (approxCellSpacing * 1.55) ** 2) continue;
    let occluded = false;
    const testSq = dEdgeSq * 0.78;
    for (let vi = 0; vi < voidSeeds.length; vi++) {
      if (vi === nearestIdx[0] || vi === nearestIdx[1] || vi === nearestIdx[2]) continue;
      const sv = voidSeeds[vi];
      const dv = (proj.x - sv.x) ** 2 + (proj.y - sv.y) ** 2 + (proj.z - sv.z) ** 2;
      if (dv < testSq) { occluded = true; break; }
    }
    if (occluded) continue;

    // Warp straight Voronoi edge into organic braided neural filament with multi-octave curl
    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqPrimary, cfg.curlAmpPrimary * 0.55, curl);
    proj.add(curl);
    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqFine, cfg.curlAmpFine, curl);
    proj.add(curl);

    // Local tangent/normal frame along the triple-junction spine for braided multi-strand tendrils
    edgeDir.set(s1.x - s0.x, s1.y - s0.y, s1.z - s0.z).normalize();
    if (Math.abs(edgeDir.y) > 0.92) upRef.set(1, 0, 0);
    else upRef.set(0, 1, 0);
    perpA.crossVectors(edgeDir, upRef).normalize();
    perpB.crossVectors(edgeDir, perpA).normalize();

    const baseX = proj.x;
    const baseY = proj.y;
    const baseZ = proj.z;
    const twistPhase = (baseX + baseY + baseZ) * 0.085;

    // Distance to nearest supercluster knot boosts brightness & drives infall flowT -> 1
    let minKnotD2 = Infinity;
    for (let ki = 0; ki < knots.length; ki++) {
      const kd2 = knots[ki].pos.distanceToSquared(proj);
      if (kd2 < minKnotD2) minKnotD2 = kd2;
    }
    const knotProx = Math.exp(-minKnotD2 / (38 * 38));

    // Emit 2-3 tightly intertwined braided sub-strands per accepted Voronoi ridge sample
    const strandCount = rng() < 0.55 ? 3 : 2;
    for (let st = 0; st < strandCount && cursor < spineBudget; st++) {
      const isCoreStrand = st === 0;
      const u1 = Math.max(1e-4, rng());
      const gR = Math.sqrt(-2 * Math.log(u1)) * (isCoreStrand ? 0.85 : 2.35);
      const braidAng = twistPhase + st * 2.094395 + (rng() - 0.5) * 0.55;
      const braidOff = isCoreStrand ? 0.55 : 1.65 + st * 0.95;

      proj.set(
        baseX + perpA.x * (Math.cos(braidAng) * braidOff + Math.cos(braidAng * 1.7) * gR * 0.55)
              + perpB.x * (Math.sin(braidAng) * braidOff + Math.sin(braidAng * 1.7) * gR * 0.55),
        baseY + perpA.y * (Math.cos(braidAng) * braidOff + Math.cos(braidAng * 1.7) * gR * 0.55)
              + perpB.y * (Math.sin(braidAng) * braidOff + Math.sin(braidAng * 1.7) * gR * 0.55),
        baseZ + perpA.z * (Math.cos(braidAng) * braidOff + Math.cos(braidAng * 1.7) * gR * 0.55)
              + perpB.z * (Math.sin(braidAng) * braidOff + Math.sin(braidAng * 1.7) * gR * 0.55)
      );

      if (isInsideAnchoredVoid(proj)) continue;
      if (opts.clampHardToSphere) clampInsideSphere(proj, maxR, rng);

      const coreProx = Math.exp(-gR * gR * 0.26);
      pos[cursor * 3] = proj.x;
      pos[cursor * 3 + 1] = proj.y;
      pos[cursor * 3 + 2] = proj.z;
      density[cursor] = THREE.MathUtils.clamp(
        (isCoreStrand ? 0.38 : 0.22) + coreProx * 0.42 + knotProx * 0.50,
        0.14,
        1.0
      );
      size[cursor] = isCoreStrand ? 2.1 + Math.pow(rng(), 2.1) * 4.2 : 1.55 + rng() * 2.8;
      flowT[cursor] = Math.min(0.98, 0.14 + knotProx * 0.84);
      seed[cursor] = rng();
      cursor++;
    }
  }

  // PASS B: Delicate Voronoi cell walls / void-bounding sheets (deep royal-purple wispy foam framing pitch-black voids)
  const wallEnd = spineBudget + wallBudget;
  let wGuard = 0;
  while (cursor < wallEnd && wGuard < wallBudget * 4) {
    wGuard++;
    const r = maxR * Math.pow(rng(), 0.35);
    const th = rng() * Math.PI * 2;
    const ph = Math.acos(2 * rng() - 1);
    probe.set(
      r * Math.sin(ph) * Math.cos(th),
      r * Math.cos(ph) * opts.flattenY,
      r * Math.sin(ph) * Math.sin(th)
    );
    findNearest3Seeds(probe.x, probe.y, probe.z, voidSeeds, nearestIdx);
    const s0 = voidSeeds[nearestIdx[0]];
    const s1 = voidSeeds[nearestIdx[1]];

    // Project directly onto perpendicular bisector plane of (s0, s1)
    const mx = (s0.x + s1.x) * 0.5;
    const my = (s0.y + s1.y) * 0.5;
    const mz = (s0.z + s1.z) * 0.5;
    let nx = s1.x - s0.x, ny = s1.y - s0.y, nz = s1.z - s0.z;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen; ny /= nLen; nz /= nLen;
    const signedDist = (probe.x - mx) * nx + (probe.y - my) * ny + (probe.z - mz) * nz;
    const sheetJitter = (rng() + rng() - 1) * 3.4;
    proj.set(
      probe.x - nx * (signedDist - sheetJitter),
      probe.y - ny * (signedDist - sheetJitter),
      probe.z - nz * (signedDist - sheetJitter)
    );
    if (proj.length() > maxR * 0.99) continue;

    // Dual-harmonic modulation so wall particles clump into lacy spiderweb striations framing dark voids
    const laceA = Math.sin(proj.x * 0.088 + proj.z * 0.064) * Math.cos(proj.y * 0.094 - proj.x * 0.058);
    const laceB = Math.sin(proj.z * 0.14 - proj.y * 0.11) * 0.45;
    const lace = laceA + laceB;
    if (lace < -0.24 && rng() < 0.74) continue;

    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqPrimary, cfg.curlAmpPrimary * 0.55, curl);
    proj.add(curl);
    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqFine * 1.25, cfg.curlAmpFine * 0.85, curl);
    proj.add(curl);

    if (isInsideAnchoredVoid(proj)) continue;
    if (opts.clampHardToSphere) clampInsideSphere(proj, maxR, rng);

    pos[cursor * 3] = proj.x;
    pos[cursor * 3 + 1] = proj.y;
    pos[cursor * 3 + 2] = proj.z;
    // Lower density -> lush royal-violet (#2d0c68 -> #8b2ce0) contrasting starkly against pitch-black voids
    density[cursor] = THREE.MathUtils.clamp(0.08 + (lace + 1.0) * 0.17 + rng() * 0.15, 0.05, 0.54);
    size[cursor] = 1.45 + rng() * 2.8;
    flowT[cursor] = rng() * 0.55;
    seed[cursor] = rng();
    cursor++;
  }

  // PASS C: Blazing golden-amber/white Voronoi vertex supercluster knots + radial tributary filaments
  const knotEnd = wallEnd + knotBudget;
  const branchDir = new THREE.Vector3();
  while (cursor < knotEnd && knots.length > 0) {
    const ki = Math.floor(Math.pow(rng(), 1.35) * knots.length);
    const kn = knots[ki];
    if (rng() < 0.48) {
      // Dense NFW-like golden supercluster intersection burst
      const u1 = Math.max(1e-4, rng());
      const rad = Math.sqrt(-2 * Math.log(u1)) * (2.2 + kn.mass * 3.4);
      const th = rng() * Math.PI * 2;
      const ph = Math.acos(2 * rng() - 1);
      proj.set(
        kn.pos.x + rad * Math.sin(ph) * Math.cos(th),
        kn.pos.y + rad * Math.cos(ph),
        kn.pos.z + rad * Math.sin(ph) * Math.sin(th)
      );
      if (opts.clampHardToSphere) clampInsideSphere(proj, maxR, rng);
      pos[cursor * 3] = proj.x;
      pos[cursor * 3 + 1] = proj.y;
      pos[cursor * 3 + 2] = proj.z;
      density[cursor] = THREE.MathUtils.clamp(0.68 + Math.exp(-rad * 0.16) * 0.32, 0.42, 1.0);
      size[cursor] = 2.0 + Math.pow(rng(), 1.9) * 4.8;
      flowT[cursor] = 0.94;
      seed[cursor] = rng();
      cursor++;
    } else {
      // Curled neural tributary stream fanning directly into the blazing vertex knot
      const th = rng() * Math.PI * 2;
      const ph = Math.acos(2 * rng() - 1);
      branchDir.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
      const len = 16 + rng() * 42;
      const segs = 9 + Math.floor(rng() * 9);
      for (let s = 0; s < segs && cursor < knotEnd; s++) {
        const u = (s + rng() * 0.65) / segs;
        proj.copy(kn.pos).addScaledVector(branchDir, u * len);
        curlDisplace(proj.x, proj.y, proj.z, 0.054, 6.4 * u, curl);
        proj.add(curl);
        if (isInsideAnchoredVoid(proj)) break;
        if (opts.clampHardToSphere) clampInsideSphere(proj, maxR, rng);
        pos[cursor * 3] = proj.x;
        pos[cursor * 3 + 1] = proj.y;
        pos[cursor * 3 + 2] = proj.z;
        density[cursor] = THREE.MathUtils.clamp(0.90 * (1 - u * 0.68), 0.18, 0.98);
        size[cursor] = 1.65 + (1 - u) * 3.1;
        flowT[cursor] = 1.0 - u;
        seed[cursor] = rng();
        cursor++;
      }
    }
  }

  // PASS D: Crisp micro-galaxy tracer dots embedded along the brightest spine bridges between nearby knots
  while (cursor < total && knots.length > 1) {
    const ka = knots[Math.floor(rng() * knots.length)];
    // Find a close neighbor knot that doesn't cut through a hero anchored void
    let kb = knots[0];
    let bestD2 = Infinity;
    for (let t = 0; t < 12; t++) {
      const cand = knots[Math.floor(rng() * knots.length)];
      if (cand === ka) continue;
      const d2 = ka.pos.distanceToSquared(cand.pos);
      if (d2 < bestD2 && d2 < (maxR * 0.34) ** 2) {
        bestD2 = d2;
        kb = cand;
      }
    }
    const u = rng();
    proj.copy(ka.pos).lerp(kb.pos, u);
    const env = Math.sin(u * Math.PI);
    curlDisplace(proj.x, proj.y, proj.z, cfg.curlFreqPrimary * 1.4, 8.5 * env, curl);
    proj.add(curl);
    proj.x += (rng() - 0.5) * 3.8;
    proj.y += (rng() - 0.5) * 3.8;
    proj.z += (rng() - 0.5) * 3.8;
    if (isInsideAnchoredVoid(proj)) {
      proj.copy(ka.pos).addScaledVector(curl, 0.4);
    }
    if (opts.clampHardToSphere) clampInsideSphere(proj, maxR, rng);
    pos[cursor * 3] = proj.x;
    pos[cursor * 3 + 1] = proj.y;
    pos[cursor * 3 + 2] = proj.z;
    density[cursor] = THREE.MathUtils.clamp(0.56 + (1 - env) * 0.42, 0.35, 1.0);
    size[cursor] = 1.6 + Math.pow(rng(), 2.4) * 4.2;
    flowT[cursor] = ka.mass <= kb.mass ? u : 1.0 - u;
    seed[cursor] = rng();
    cursor++;
  }

  const filGeo = new THREE.BufferGeometry();
  filGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  filGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  filGeo.setAttribute('aDensity', new THREE.BufferAttribute(density, 1));
  filGeo.setAttribute('aFlowT', new THREE.BufferAttribute(flowT, 1));
  filGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const filMat = createFilamentShaderMaterial(opts.pointScale, opts.farFadeStart, opts.farFadeEnd);
  const filPts = new THREE.Points(filGeo, filMat);
  filPts.name = `${opts.layerName}-voronoi-filaments`;
  filPts.frustumCulled = false;
  filPts.renderOrder = -2;

  // 4) Volumetric animated fBM thermal ICM & golden vertex intersection glow sprites
  const sortedKnots = [...knots].sort((a, b) => b.mass - a.mass);
  const haloCount = Math.min(opts.haloCount, sortedKnots.length);
  const hPos = new Float32Array(haloCount * 3);
  const hRad = new Float32Array(haloCount);
  const hInt = new Float32Array(haloCount);
  const hHot = new Float32Array(haloCount);
  const hSeed = new Float32Array(haloCount);

  for (let i = 0; i < haloCount; i++) {
    const kn = sortedKnots[i];
    const p = kn.pos.clone();
    if (opts.clampHardToSphere) clampInsideSphere(p, maxR * 0.93, rng);
    hPos[i * 3] = p.x;
    hPos[i * 3 + 1] = p.y;
    hPos[i * 3 + 2] = p.z;
    const isHero = i < opts.landmarkNodes.length + 11;
    hRad[i] = isHero ? 42 + kn.mass * 26 : 18 + kn.mass * 16;
    hInt[i] = isHero ? 1.12 + Math.min(0.48, kn.mass * 0.24) : 0.48 + kn.mass * 0.28;
    hHot[i] = isHero ? 1.0 : 0.62 + rng() * 0.34;
    hSeed[i] = rng();
  }

  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
  haloGeo.setAttribute('aRadius', new THREE.BufferAttribute(hRad, 1));
  haloGeo.setAttribute('aIntensity', new THREE.BufferAttribute(hInt, 1));
  haloGeo.setAttribute('aHotBias', new THREE.BufferAttribute(hHot, 1));
  haloGeo.setAttribute('aSeed', new THREE.BufferAttribute(hSeed, 1));

  const haloMat = createThermalHaloMaterial(
    opts.haloPointScale,
    opts.haloMaxPx,
    opts.preferVioletInComposite ? COSMIC_WEB_PALETTES.darkMatter : undefined
  );
  const haloPts = new THREE.Points(haloGeo, haloMat);
  haloPts.name = `${opts.layerName}-voronoi-halos`;
  haloPts.frustumCulled = false;
  haloPts.renderOrder = -3;

  const group = new THREE.Group();
  group.name = opts.layerName;
  group.add(haloPts);
  group.add(filPts);

  let curDm = opts.preferVioletInComposite ? 1.48 : COSMIC_WEB_MODE_PRESETS.composite.darkMatterWeight;
  let curTh = opts.preferVioletInComposite ? 0.06 : COSMIC_WEB_MODE_PRESETS.composite.thermalWeight;
  let curOpt = opts.preferVioletInComposite ? 0.14 : COSMIC_WEB_MODE_PRESETS.composite.opticalWeight;
  let curHaloBoost = opts.preferVioletInComposite ? 0.28 : COSMIC_WEB_MODE_PRESETS.composite.thermalHaloBoost;

  return {
    group,
    update: (ambientTime, rawDt, pixelRatio, settings, reducedMotion) => {
      const preset = COSMIC_WEB_MODE_PRESETS[settings.mode];
      const damp = 6.5;
      const targetDm =
        opts.preferVioletInComposite && settings.mode === 'composite' ? 1.48 : preset.darkMatterWeight;
      const targetTh =
        opts.preferVioletInComposite && settings.mode === 'composite' ? 0.06 : preset.thermalWeight;
      const targetOpt =
        opts.preferVioletInComposite && settings.mode === 'composite' ? 0.14 : preset.opticalWeight;
      const targetHalo =
        opts.preferVioletInComposite && settings.mode === 'composite' ? 0.28 : preset.thermalHaloBoost;

      curDm = THREE.MathUtils.damp(curDm, targetDm, damp, rawDt);
      curTh = THREE.MathUtils.damp(curTh, targetTh, damp, rawDt);
      curOpt = THREE.MathUtils.damp(curOpt, targetOpt, damp, rawDt);
      curHaloBoost = THREE.MathUtils.damp(curHaloBoost, targetHalo, damp, rawDt);

      filMat.uniforms.uTime.value = ambientTime;
      filMat.uniforms.uPixelRatio.value = pixelRatio;
      filMat.uniforms.uDmWeight.value = curDm;
      filMat.uniforms.uThWeight.value = curTh;
      filMat.uniforms.uOptWeight.value = curOpt;
      filMat.uniforms.uFilamentIntensity.value =
        settings.filamentIntensity * (opts.preferVioletInComposite ? 1.18 : 1.02);
      filMat.uniforms.uThermalIntensity.value = settings.thermalIntensity;
      filMat.uniforms.uNodeGlow.value =
        settings.nodeGlow * (opts.preferVioletInComposite ? 1.08 : 1.06);
      filMat.uniforms.uFlowSpeed.value = reducedMotion ? 0 : settings.flowSpeed;

      haloMat.uniforms.uTime.value = ambientTime;
      haloMat.uniforms.uPixelRatio.value = pixelRatio;
      haloMat.uniforms.uOpacity.value = curHaloBoost * settings.thermalIntensity * 0.48;
      haloMat.uniforms.uThermalWeight.value = curTh;
      haloMat.uniforms.uNodeGlow.value =
        settings.nodeGlow * (opts.preferVioletInComposite ? 1.05 : 1.04);
      haloMat.uniforms.uAnimate.value = reducedMotion ? 0 : 1;
    },
    dispose: () => {
      filGeo.dispose();
      filMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
}

/**
 * 3) OBSERVABLE UNIVERSE TRUE 3D VORONOI COSMIC WEB
 *    - Genuine 3D Voronoi cell walls, triple-junction filament spines, and golden vertex intersections
 *    - Real pitch-black cavernous voids (anchored by Boötes Supervoid + 37 Voronoi void cells)
 *    - Hard-clamped strictly inside `cmbRadius * UNIVERSE_WEB_CMB_CLAMP_RATIO` (ZERO leak!)
 */
export function createUniverseCosmicWeb(
  cmbRadius: number,
  landmarkNodes: ReadonlyArray<{ pos: THREE.Vector3; massWeight: number }>,
  bootesPos: THREE.Vector3 | null,
  bootesRadius: number,
  isMobile: boolean,
  gpuTier?: GpuQualityTier
): UpdatableWebLayer {
  const budget = getScaledCosmicWebBudget(isMobile, gpuTier);
  const anchoredVoids = bootesPos ? [{ pos: bootesPos.clone(), radius: bootesRadius * 1.15 }] : [];
  return buildTrueVoronoiWebLayer({
    seedValue: 0x9300b421,
    maxRadius: cmbRadius * UNIVERSE_WEB_CMB_CLAMP_RATIO,
    voidCellCount: budget.universeVoidCount,
    totalParticles: budget.universeFilamentParticles + budget.universeTendrilParticles,
    haloCount: budget.universeThermalHalos,
    landmarkNodes,
    anchoredVoids,
    flattenY: 1.0,
    pointScale: 280.0,
    farFadeStart: 420.0,
    farFadeEnd: 1460.0,
    haloPointScale: 320.0,
    haloMaxPx: isMobile ? 72.0 : 105.0,
    preferVioletInComposite: true,
    layerName: 'universe-voronoi-web-layer',
    clampHardToSphere: true,
  });
}

/**
 * 4) LOCAL GROUP DEEP-FIELD BACKGROUND GALAXIES
 *    Subtle Hubble Ultra Deep Field-style shell of distant tilted galaxies behind the Local Group
 *    so the tier has rich astronomical depth instead of an empty black void.
 */
export function createLocalGroupDeepFieldBackdrop(isMobile: boolean): UpdatableWebLayer {
  const budget = isMobile ? COSMIC_WEB_BUDGETS.mobile : COSMIC_WEB_BUDGETS.desktop;
  const count = budget.localGroupDeepFieldCount;
  const rng = mulberry32(0x48554446);

  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const tilt = new Float32Array(count);
  const axisRatio = new Float32Array(count);

  const cTmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    // Distant spherical shell (540..1380 u) well beyond Local Group zero-velocity surface (180 u)
    const r = 540 + Math.pow(rng(), 0.72) * 840;
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    // Slight concentration along the Supergalactic plane (y compressed gently for 35% of galaxies)
    const isPlane = rng() < 0.35;
    const yScale = isPlane ? 0.24 : 1.0;
    const vx = Math.sin(phi) * Math.cos(theta);
    const vy = Math.cos(phi) * yScale;
    const vz = Math.sin(phi) * Math.sin(theta);
    const norm = Math.hypot(vx, vy, vz) || 1;

    pos[i * 3] = (vx / norm) * r;
    pos[i * 3 + 1] = (vy / norm) * r;
    pos[i * 3 + 2] = (vz / norm) * r;

    const roll = rng();
    if (roll < 0.42) {
      // Distant blue-white star-forming spiral
      cTmp.setHSL(0.58 + rng() * 0.06, 0.45, 0.58 + rng() * 0.22);
    } else if (roll < 0.78) {
      // Warm cream/amber elliptical
      cTmp.setHSL(0.09 + rng() * 0.05, 0.52, 0.56 + rng() * 0.22);
    } else {
      // Faint redshifted distant galaxy
      cTmp.setHSL(0.03 + rng() * 0.04, 0.58, 0.42 + rng() * 0.18);
    }
    const dim = 0.24 + Math.pow(rng(), 2.2) * 0.52;
    col[i * 3] = cTmp.r * dim;
    col[i * 3 + 1] = cTmp.g * dim;
    col[i * 3 + 2] = cTmp.b * dim;

    size[i] = 1.6 + Math.pow(rng(), 2.6) * 5.8;
    tilt[i] = rng() * Math.PI;
    axisRatio[i] = 0.28 + rng() * 0.68;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aTilt', new THREE.BufferAttribute(tilt, 1));
  geo.setAttribute('aRatio', new THREE.BufferAttribute(axisRatio, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: 1 },
      uFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aTilt;
      attribute float aRatio;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTilt;
      varying float vRatio;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio, 1.4, 10.5);
        vColor = aColor;
        vTilt = aTilt;
        vRatio = aRatio;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFade;
      varying vec3 vColor;
      varying float vTilt;
      varying float vRatio;
      void main() {
        if (uFade <= 0.004) discard;
        vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
        float c = cos(vTilt);
        float s = sin(vTilt);
        vec2 q = vec2(p.x * c - p.y * s, (p.x * s + p.y * c) / max(0.22, vRatio));
        float r = length(q);
        if (r > 1.0) discard;
        // Soft Sérsic-like elliptical/spiral profile with tiny bright nucleus
        float core = exp(-r * r * 14.0);
        float disk = exp(-r * 3.4) * smoothstep(1.0, 0.25, r);
        float a = (core * 0.85 + disk * 0.48) * uFade;
        gl_FragColor = vec4(vColor * a, clamp(a, 0.0, 0.85));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'local-group-deep-field';
  pts.frustumCulled = false;
  pts.renderOrder = -6;

  const group = new THREE.Group();
  group.name = 'local-group-deep-field-layer';
  group.add(pts);

  return {
    group,
    update: (_ambientTime, _rawDt, pixelRatio) => {
      mat.uniforms.uPixelRatio.value = pixelRatio;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * 5) DEDICATED COSMIC WEB FLYTHROUGH TIER (`cosmicweb`)
 *    True 3D Voronoi neural filament walls (royal purple -> vivid magenta-rose) converging into
 *    blazing golden-amber/white supercluster intersections enclosing stark pitch-black cavernous voids.
 */
export function createCosmicWebFlythroughLayer(
  landmarkNodes: ReadonlyArray<{ pos: THREE.Vector3; weight: number }>,
  isMobile: boolean,
  anchoredVoids: ReadonlyArray<{ pos: THREE.Vector3; radius: number }> = [],
  gpuTier?: GpuQualityTier
): UpdatableWebLayer {
  const budget = getScaledCosmicWebBudget(isMobile, gpuTier);
  return buildTrueVoronoiWebLayer({
    seedValue: 0xc05a1c77,
    maxRadius: 390,
    voidCellCount: budget.cosmicWebVoidCount,
    totalParticles: budget.cosmicWebFilamentParticles + budget.cosmicWebTendrilParticles,
    haloCount: budget.cosmicWebThermalHalos,
    landmarkNodes: landmarkNodes.map((n) => ({ pos: n.pos, massWeight: n.weight })),
    anchoredVoids,
    flattenY: 0.84,
    pointScale: 295.0,
    farFadeStart: 360.0,
    farFadeEnd: 1320.0,
    haloPointScale: 310.0,
    haloMaxPx: isMobile ? 72.0 : 105.0,
    preferVioletInComposite: true,
    layerName: 'cosmicweb-voronoi-flythrough-layer',
    clampHardToSphere: false,
  });
}

export interface ClusterSwarmDescriptor {
  center: THREE.Vector3;
  radius: number;
  count: number;
  coreColorHex: string;
  outerColorHex: string;
  flattenY?: number;
  swirlSpeed?: number;
  isIrregular?: boolean;
  hasJet?: boolean;
  /** Optional 3D curve for Great Walls & Large Quasar Groups (replaces solid TubeGeometry) */
  ribbonCurve?: THREE.Curve<THREE.Vector3>;
  /** Optional local rotation (radians) for tilted dwarf/spiral halos */
  tiltEuler?: [number, number, number];
}

/**
 * 6) GPU-ANIMATED SWIRLING MICRO-GALAXY CLUSTER SWARM SYSTEM
 *    Eliminates every solid sphere & tube blob across Local Group, Virgo, Laniakea,
 *    Cosmic Web, and Observable Universe. Batched into 1 single draw call per tier!
 *    Fragment shader renders tilted 2-arm micro-spirals, warm Sérsic ellipticals,
 *    and incandescent BCG core peaks with differential Keplerian/virial orbital swirl.
 */
export function createGalaxyClusterSwarm(
  descriptors: ReadonlyArray<ClusterSwarmDescriptor>,
  layerName: string,
  pointScale = 230.0,
  maxPx = 24.0,
  seedInit = 0x57a91321
): UpdatableWebLayer {
  const rng = mulberry32(seedInit);
  const total = descriptors.reduce((acc, d) => acc + Math.max(1, d.count), 0);

  const pos = new Float32Array(total * 3); // local offset from cluster center (swirled in vertex shader)
  const centerArr = new Float32Array(total * 3);
  const colArr = new Float32Array(total * 3);
  const orbitArr = new Float32Array(total * 4); // [swirlSpeed, phase, breathAmp, isRibbon(0|1)]
  const galArr = new Float32Array(total * 4);   // [tilt, axisRatio, morph(0=BCG,1=Ellip,2=Spiral), size]
  const brightArr = new Float32Array(total);

  const cCore = new THREE.Color();
  const cOuter = new THREE.Color();
  const cWarm = new THREE.Color('#fff5d6');
  const cBlue = new THREE.Color('#9bc8ff');
  const cPink = new THREE.Color('#f472b6');
  const cOut = new THREE.Color();
  const tmp = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const euler = new THREE.Euler();

  let cursor = 0;
  for (const desc of descriptors) {
    cCore.set(desc.coreColorHex);
    cOuter.set(desc.outerColorHex);
    const flatY = desc.flattenY ?? 0.68;
    const baseSwirl = desc.swirlSpeed ?? CLUSTER_SWARM_CONFIG.baseSwirlSpeed;
    const hasTilt = Boolean(desc.tiltEuler);
    if (desc.tiltEuler) {
      euler.set(desc.tiltEuler[0], desc.tiltEuler[1], desc.tiltEuler[2]);
      rotMat.makeRotationFromEuler(euler);
    }

    const jetCount = desc.hasJet ? Math.min(48, Math.floor(desc.count * 0.08)) : 0;

    for (let k = 0; k < desc.count && cursor < total; k++, cursor++) {
      const isJet = k < jetCount;
      let ox = 0, oy = 0, oz = 0;
      let morph = 1;
      let pSize = 2.4;
      let pBright = 0.7;
      let swirl = baseSwirl;
      let isRibbon = 0;

      if (desc.ribbonCurve) {
        // Great Wall / LQG curved particle ribbon with multi-knot density concentrations
        isRibbon = 1;
        let t = rng();
        // Concentrate mildly around 4 gravitational supercluster knots along the wall
        const knotTs = [0.15, 0.42, 0.68, 0.88];
        if (rng() < 0.42) {
          const kt = knotTs[k % knotTs.length];
          const u1 = Math.max(1e-4, rng());
          t = THREE.MathUtils.clamp(kt + Math.sqrt(-2 * Math.log(u1)) * Math.cos(rng() * Math.PI * 2) * 0.065, 0.01, 0.99);
        }
        desc.ribbonCurve.getPoint(t, tmp);
        const u1 = Math.max(1e-4, rng());
        const spread = Math.sqrt(-2 * Math.log(u1)) * desc.radius * (rng() < 0.55 ? 0.08 : 0.19);
        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        ox = tmp.x + spread * Math.sin(ph) * Math.cos(th);
        oy = tmp.y + spread * Math.cos(ph) * 0.72;
        oz = tmp.z + spread * Math.sin(ph) * Math.sin(th);

        let knotProx = 0;
        for (const kt of knotTs) {
          knotProx = Math.max(knotProx, Math.exp(-((t - kt) ** 2) / 0.0045));
        }
        morph = knotProx > 0.7 && rng() < 0.35 ? 0 : rng() < 0.52 ? 1 : 2;
        pSize = (morph === 0 ? 5.4 : 2.1 + Math.pow(rng(), 2.0) * 4.4) * (0.75 + knotProx * 0.65);
        pBright = 0.34 + knotProx * 0.62 + rng() * 0.22;
        cOut.copy(cOuter).lerp(cCore, knotProx * 0.75 + rng() * 0.25);
        if (morph === 0) cOut.lerp(cWarm, 0.55);
        swirl = (0.025 + rng() * 0.03) * (rng() < 0.5 ? 1 : -1);
      } else if (isJet) {
        // Subtle bipolar relativistic plasma jet (e.g., M87* at Virgo core)
        const side = k % 2 === 0 ? 1 : -1;
        const jt = Math.pow(rng(), 1.35);
        const jLen = desc.radius * 1.45 * jt * side;
        const jSpread = (0.12 + jt * 0.42) * (desc.radius * 0.08);
        ox = jLen * 0.62 + (rng() - 0.5) * jSpread;
        oy = jLen * 0.76 + (rng() - 0.5) * jSpread;
        oz = jLen * 0.18 + (rng() - 0.5) * jSpread;
        morph = 0;
        pSize = 1.8 + (1 - jt) * 2.8;
        pBright = (1 - jt * 0.72) * 0.78;
        cOut.set('#7dd3fc').lerp(cWarm, (1 - jt) * 0.45);
        swirl = 0.02;
      } else {
        // NFW radial concentration profile around cluster center
        const isCoreBcg = k < jetCount + Math.max(3, Math.floor(desc.count * 0.045));
        const u = isCoreBcg
          ? Math.pow(rng(), 2.6) * 0.24
          : Math.pow(rng(), CLUSTER_SWARM_CONFIG.nfwExponent);
        const r = desc.radius * (0.04 + u * 1.55);
        const theta = rng() * Math.PI * 2;
        const cosPhi = 2 * rng() - 1;
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));

        if (desc.isIrregular) {
          // Clumpy barred irregular morphology (LMC/SMC/NGC 6822)
          const clump = k % 3;
          const cx = (clump - 1) * desc.radius * 0.28;
          const cz = ((clump % 2) - 0.5) * desc.radius * 0.18;
          ox = cx + r * sinPhi * Math.cos(theta) * 0.95;
          oy = r * cosPhi * flatY * 0.55;
          oz = cz + r * sinPhi * Math.sin(theta) * 0.62;
        } else {
          ox = r * sinPhi * Math.cos(theta);
          oy = r * cosPhi * flatY;
          oz = r * sinPhi * Math.sin(theta);
        }

        if (hasTilt) {
          tmp.set(ox, oy, oz).applyMatrix4(rotMat);
          ox = tmp.x; oy = tmp.y; oz = tmp.z;
        }

        const coreProx = Math.exp(-u * 4.2);
        if (isCoreBcg) {
          morph = 0; // soft glowing BCG core peak
          pSize = (2.8 + coreProx * 3.6) * Math.min(1.22, Math.max(0.55, desc.radius / 12));
          pBright = 0.36 + coreProx * 0.42;
          cOut.copy(cCore).lerp(cWarm, 0.35 + rng() * 0.25);
        } else {
          // Outer virial halo: mix of tilted spiral & elliptical micro-galaxies
          const mRoll = rng();
          morph = mRoll < 0.44 ? 2 : 1;
          pSize = (1.6 + Math.pow(rng(), 2.1) * 4.6) * (0.65 + (1 - u) * 0.55);
          pBright = (0.28 + (1 - u) * 0.64) * (0.72 + rng() * 0.36);
          if (desc.isIrregular && rng() < 0.18) {
            cOut.copy(cPink);
          } else if (morph === 2 && rng() < 0.62) {
            cOut.copy(cOuter).lerp(cBlue, 0.48 + rng() * 0.35);
          } else {
            cOut.copy(cOuter).lerp(cCore, coreProx * 0.72 + rng() * 0.2);
          }
        }
        // Differential Keplerian/virial orbital swirl (inner orbits faster, outer slower)
        const dirSign = rng() < 0.88 ? 1 : -1;
        swirl = (baseSwirl / Math.sqrt(0.28 + u * 2.4)) * (0.75 + rng() * 0.5) * dirSign;
      }

      pos[cursor * 3] = ox;
      pos[cursor * 3 + 1] = oy;
      pos[cursor * 3 + 2] = oz;
      centerArr[cursor * 3] = desc.center.x;
      centerArr[cursor * 3 + 1] = desc.center.y;
      centerArr[cursor * 3 + 2] = desc.center.z;
      colArr[cursor * 3] = cOut.r;
      colArr[cursor * 3 + 1] = cOut.g;
      colArr[cursor * 3 + 2] = cOut.b;

      orbitArr[cursor * 4] = swirl;
      orbitArr[cursor * 4 + 1] = rng() * Math.PI * 2;
      orbitArr[cursor * 4 + 2] = CLUSTER_SWARM_CONFIG.breathAmp * (0.5 + rng());
      orbitArr[cursor * 4 + 3] = isRibbon;

      galArr[cursor * 4] = rng() * Math.PI;
      galArr[cursor * 4 + 1] = morph === 0 ? 0.88 : 0.30 + rng() * 0.58;
      galArr[cursor * 4 + 2] = morph;
      galArr[cursor * 4 + 3] = pSize;
      brightArr[cursor] = pBright;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCenter', new THREE.BufferAttribute(centerArr, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colArr, 3));
  geo.setAttribute('aOrbit', new THREE.BufferAttribute(orbitArr, 4));
  geo.setAttribute('aGal', new THREE.BufferAttribute(galArr, 4));
  geo.setAttribute('aBright', new THREE.BufferAttribute(brightArr, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uAnimate: { value: 1 },
      uNodeGlow: { value: 1.12 },
      uPointScale: { value: pointScale },
      uMaxPx: { value: maxPx },
      uBreathFreq: { value: CLUSTER_SWARM_CONFIG.breathFreq },
      uFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute vec3 aColor;
      attribute vec4 aOrbit; // swirlSpeed, phase, breathAmp, isRibbon
      attribute vec4 aGal;   // tilt, axisRatio, morph, size
      attribute float aBright;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uAnimate;
      uniform float uNodeGlow;
      uniform float uPointScale;
      uniform float uMaxPx;
      uniform float uBreathFreq;

      varying vec3 vColor;
      varying vec4 vGal;
      varying float vBright;

      void main() {
        vec3 offset = position;
        float t = uTime * uAnimate;
        float breath = 1.0 + aOrbit.z * sin(t * uBreathFreq + aOrbit.y);

        if (aOrbit.w < 0.5) {
          // Swirling virial orbit around cluster center (Y-axis differential rotation + tiny inclination bob)
          float ang = t * aOrbit.x;
          float ca = cos(ang);
          float sa = sin(ang);
          offset = vec3(
            offset.x * ca - offset.z * sa,
            offset.y + sin(t * abs(aOrbit.x) * 1.4 + aOrbit.y) * 0.14 * uAnimate,
            offset.x * sa + offset.z * ca
          ) * breath;
        } else {
          // Subtle thermal shimmer along Great Wall Voronoi ridges
          offset *= (1.0 + (breath - 1.0) * 0.35);
        }

        vec3 worldP = aCenter + offset;
        vec4 mv = modelViewMatrix * vec4(worldP, 1.0);
        float d = max(8.0, -mv.z);
        float isCore = 1.0 - step(0.5, aGal.z);
        float glowBoost = mix(1.0, 0.82 + 0.28 * uNodeGlow, isCore);
        float pr = min(2.0, max(1.0, uPixelRatio));
        gl_PointSize = clamp(aGal.w * 0.56 * glowBoost * pr * (uPointScale / d), 1.1, uMaxPx * 0.52 * pr);

        vColor = aColor;
        vGal = vec4(aGal.x + t * aOrbit.x * 0.35, aGal.y, aGal.z, aOrbit.y);
        vBright = aBright * glowBoost * smoothstep(1350.0, 180.0, d);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFade;
      varying vec3 vColor;
      varying vec4 vGal;
      varying float vBright;

      void main() {
        if (vBright <= 0.004 || uFade <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float rOut = length(uv);
        if (rOut > 1.0) discard;
        float outerMask = smoothstep(1.0, 0.42, rOut);

        float ang = vGal.x;
        float c = cos(ang);
        float s = sin(ang);
        vec2 rot = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);
        float ar = max(0.22, vGal.y);
        vec2 diskUv = vec2(rot.x, rot.y / ar);
        float rDisk = length(diskUv);
        float morph = vGal.z;

        float lum = 0.0;
        vec3 col = vColor;

        if (morph < 0.5) {
          // 0: Soft glowing BCG core peak (tight exponential Gaussian without white sphere blobbing)
          float core = exp(-rOut * rOut * 18.0);
          float halo = exp(-rOut * 4.4) * outerMask;
          lum = core * 0.38 + halo * 0.16;
          col = mix(vColor, vec3(1.0, 0.94, 0.84), clamp(core * 0.35, 0.0, 0.45));
        } else if (morph < 1.5) {
          // 1: Warm Sérsic elliptical micro-galaxy (de Vaucouleurs r^1/4-like falloff)
          float prof = exp(-4.4 * pow(max(0.01, rDisk), 0.62));
          float nuc = exp(-rDisk * rDisk * 20.0);
          lum = (prof * 0.58 + nuc * 0.52) * outerMask;
          col = mix(vColor, vec3(1.0, 0.95, 0.86), clamp(nuc * 0.45, 0.0, 0.60));
        } else {
          // 2: Tilted 2-arm logarithmic spiral micro-galaxy sprite
          float bulge = exp(-dot(rot, rot) * 26.0);
          float disk = exp(-rDisk * 3.2) * smoothstep(1.0, 0.2, rDisk);
          float theta = atan(diskUv.y, diskUv.x);
          float arm = pow(0.5 + 0.5 * cos(2.0 * theta - log(max(0.04, rDisk)) * 4.8 + vGal.w), 1.6);
          float modDisk = mix(1.0, 0.34 + 0.96 * arm, smoothstep(0.12, 0.38, rDisk));
          lum = (bulge * 0.86 + disk * 0.54 * modDisk) * outerMask;
          col = mix(vColor, vec3(1.0, 0.93, 0.80), clamp(bulge * 0.60, 0.0, 0.72));
        }

        float finalLum = lum * vBright * uFade;
        if (finalLum <= 0.003) discard;
        gl_FragColor = vec4(clamp(col * finalLum, vec3(0.0), vec3(0.62)), clamp(finalLum, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = layerName;
  pts.frustumCulled = false;
  pts.renderOrder = -1;

  const group = new THREE.Group();
  group.name = `${layerName}-group`;
  group.add(pts);

  return {
    group,
    update: (ambientTime, _rawDt, pixelRatio, settings, reducedMotion) => {
      mat.uniforms.uTime.value = ambientTime;
      mat.uniforms.uPixelRatio.value = pixelRatio;
      mat.uniforms.uAnimate.value = reducedMotion ? 0 : Math.max(0.25, settings.flowSpeed);
      mat.uniforms.uNodeGlow.value = settings.nodeGlow;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * 7) DELICATE VOID BOUNDARY RIM WISPS
 *    Replaces solid `voidCore` spheres & wireframe icosahedrons with faint dark-ultraviolet
 *    matter-shell wisps outlining the empty, pitch-black interior of named cosmic voids (e.g. Boötes).
 */
export function createVoidBoundaryWisps(
  center: THREE.Vector3,
  radius: number,
  count: number,
  seedInit = 0xb007e5
): UpdatableWebLayer {
  const rng = mulberry32(seedInit);
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const alpha = new Float32Array(count);
  const curl = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const th = rng() * Math.PI * 2;
    const ph = Math.acos(2 * rng() - 1);
    const r = radius * (0.96 + rng() * 0.14);
    v.set(
      center.x + r * Math.sin(ph) * Math.cos(th),
      center.y + r * Math.cos(ph),
      center.z + r * Math.sin(ph) * Math.sin(th)
    );
    curlDisplace(v.x, v.y, v.z, 0.045, radius * 0.09, curl);
    v.add(curl);
    // Keep strictly outside the empty void core
    const rel = v.clone().sub(center);
    if (rel.length() < radius * 0.94) {
      rel.normalize().multiplyScalar(radius * 0.95);
      v.copy(center).add(rel);
    }
    pos[i * 3] = v.x;
    pos[i * 3 + 1] = v.y;
    pos[i * 3 + 2] = v.z;
    size[i] = 1.6 + rng() * 2.8;
    alpha[i] = 0.08 + rng() * 0.16;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: 1 },
      uColor: { value: new THREE.Color('#4B1FD1') },
      uFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = max(20.0, -mv.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / d), 1.0, 6.5);
        vAlpha = aAlpha * smoothstep(1400.0, 320.0, d);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFade;
      varying float vAlpha;
      void main() {
        if (uFade <= 0.004) discard;
        vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;
        float g = exp(-r * r * 5.0) * smoothstep(1.0, 0.3, r);
        float a = g * vAlpha * uFade;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'void-boundary-rim-wisps';
  pts.frustumCulled = false;
  pts.renderOrder = -2;

  const group = new THREE.Group();
  group.add(pts);

  return {
    group,
    update: (_t, _dt, pixelRatio) => {
      mat.uniforms.uPixelRatio.value = pixelRatio;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * 8) VOLUMETRIC 3D RAY-MARCHED COSMIC WEB SPHERE / SURROUND DOME
 *    Replaces the shiny Fresnel "3D globe" around the Observable Universe with a dense,
 *    velvety, multi-octave royal-indigo / electric-violet / magenta cellular sponge volume
 *    that matches the ScienceClic reference video verbatim.
 *
 *    - When `isBackgroundDome === false` (Observable Universe): marches strictly inside the
 *      sphere chord `[max(0, tEnter), tExit]` with soft fibrous edge falloff to pure #000000
 *      black void — ZERO hard globe rim, ZERO Fresnel specular shell, ZERO wireframe.
 *    - When `isBackgroundDome === true` (Cosmic Web flythrough): surrounds the camera with
 *      a continuous lacy 3D cosmic-web tapestry behind the discrete 104k Voronoi filaments.
 *
 *    Uses built-in `cameraPosition` uniform so zero edits to `simulationTick.ts` are needed.
 */
export function createVolumetricCosmicWebSphereLayer(
  radius: number,
  layerName: string,
  isBackgroundDome: boolean,
  gpuTier: GpuQualityTier = 'high'
): UpdatableWebLayer {
  const geo = new THREE.SphereGeometry(radius, gpuTier === 'low' ? 32 : 48, gpuTier === 'low' ? 24 : 36);
  const dm = COSMIC_WEB_PALETTES.darkMatter;
  const th = COSMIC_WEB_PALETTES.thermalGas;
  const maxSteps = isBackgroundDome
    ? gpuTier === 'low'
      ? 4
      : gpuTier === 'medium'
        ? 6
        : 8
    : gpuTier === 'low'
      ? 8
      : gpuTier === 'medium'
        ? 14
        : 20;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: radius },
      uTime: { value: 0 },
      uIntensity: { value: 1.38 },
      uNodeGlow: { value: 1.18 },
      uThermalMix: { value: 0.0 },
      uFlowSpeed: { value: 0.8 },
      uIsDome: { value: isBackgroundDome ? 1.0 : 0.0 },
      uMaxSteps: { value: maxSteps },
      uVoidEdge: { value: new THREE.Color(dm.voidEdge) },
      uFilament: { value: new THREE.Color(dm.filament) },
      uRidge: { value: new THREE.Color(dm.ridge) },
      uNodeCore: { value: new THREE.Color(dm.nodeCore) },
      uThCool: { value: new THREE.Color(th.coolInfall) },
      uThHot: { value: new THREE.Color(th.hotCore) },
      uFade: { value: 1.0 },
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
      uniform float uRadius;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uNodeGlow;
      uniform float uThermalMix;
      uniform float uFlowSpeed;
      uniform float uIsDome;
      uniform float uMaxSteps;
      uniform vec3 uVoidEdge;
      uniform vec3 uFilament;
      uniform vec3 uRidge;
      uniform vec3 uNodeCore;
      uniform vec3 uThCool;
      uniform vec3 uThHot;
      uniform float uFade;

      varying vec3 vWorldPos;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Fast 3D domain-warped cellular gyroid producing interconnected sponge filaments & dark voids
      float gyroid(vec3 p) {
        return dot(sin(p), cos(p.yzx));
      }

      float webDensity(vec3 p, float tDrift) {
        vec3 w = p * 0.0185;
        // Domain warp straight symmetry into organic braided cosmic web tendrils
        vec3 warp = vec3(
          sin(w.y * 1.43 + w.z * 0.91 + tDrift * 0.25),
          sin(w.z * 1.37 + w.x * 1.07 - tDrift * 0.20),
          sin(w.x * 1.29 + w.y * 1.19 + tDrift * 0.18)
        ) * 1.35;
        vec3 q = w + warp * 0.62;

        // 3 octaves of cellular ridge foam (abs(gyroid) -> 0 on void walls/filaments, >1 inside voids)
        float g1 = abs(gyroid(q * 1.65));
        float g2 = abs(gyroid(q * 3.45 + vec3(2.1, -1.7, 3.3) + warp * 0.45));
        float g3 = abs(gyroid(q * 7.10 + vec3(-4.2, 5.1, -1.9)));

        // Invert into crisp filament walls + triple-junction intersection ridges
        float w1 = exp(-g1 * 3.2);
        float w2 = exp(-g2 * 3.9);
        float w3 = exp(-g3 * 4.4);

        // Multiply lower octaves gently to carve genuinely black spongy voids between purple filaments
        float sponge = w1 * (0.48 + 0.85 * w2) + w2 * w3 * 0.88 + w1 * w3 * 0.42;
        // Sparse vivid magenta-violet knots where all 3 scales intersect
        float knots = pow(max(1e-4, w1 * w2 * (0.45 + 0.55 * w3)), 1.35) * 1.75;
        return clamp(sponge * 0.72 + knots * 0.55, 0.0, 2.2);
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);
        float jitter = hash12(gl_FragCoord.xy + fract(uTime) * 17.0);
        float tDrift = uTime * 0.08 * uFlowSpeed;

        if (uIsDome > 0.5) {
          // Cosmic Web surround tapestry: infinite velvety indigo-violet cellular sponge behind discrete filaments
          vec3 accum = vec3(0.0);
          float weightSum = 0.0;
          const int DOME_MAX_STEPS = 8;
          float domeSteps = clamp(uMaxSteps, 4.0, 8.0);
          float domeGain = 8.0 / domeSteps;
          for (int i = 0; i < DOME_MAX_STEPS; i++) {
            if (float(i) >= domeSteps) break;
            float fi = (float(i) + jitter) / domeSteps;
            float dist = mix(95.0, uRadius * 0.92, fi * fi * 0.65 + fi * 0.35);
            vec3 sp = ro + rd * dist;
            float d = webDensity(sp * 0.82, tDrift);
            // Carve stark black voids while keeping lacy interconnected violet ridges bright
            float ridge = smoothstep(0.16, 0.92, d);
            float hot = smoothstep(0.72, 1.48, d);
            vec3 col = mix(uVoidEdge, uFilament, smoothstep(0.12, 0.52, d));
            col = mix(col, uRidge, smoothstep(0.45, 0.88, d));
            col = mix(col, uNodeCore, hot * uNodeGlow * 0.65);

            vec3 thCol = mix(uThCool, uRidge, smoothstep(0.25, 0.75, d));
            thCol = mix(thCol, uThHot, hot);
            col = mix(col, thCol, uThermalMix);

            float fade = sin(fi * 3.14159) * (0.45 + 0.55 * (1.0 - fi)) * domeGain;
            accum += col * ridge * fade * 0.34;
            weightSum += ridge * fade * 0.20;
          }
          float alpha = clamp(weightSum * uIntensity * 0.96, 0.0, 0.92) * uFade;
          if (alpha < 0.004) discard;
          vec3 straightCol = clamp((accum / max(weightSum, 0.02)) * (0.54 + 0.28 * uIntensity), vec3(0.0), vec3(1.12));
          gl_FragColor = vec4(straightCol, alpha);
          return;
        }

        // Observable Universe: dense 3D volumetric ray-marched Cosmic Web sphere (NO shiny globe shell!)
        float b = dot(ro, rd);
        float c = dot(ro, ro) - uRadius * uRadius;
        float disc = b * b - c;
        if (disc <= 0.0) discard;
        float sqrtDisc = sqrt(disc);
        float tEnter = max(0.0, -b - sqrtDisc);
        float tExit = -b + sqrtDisc;
        if (tExit <= tEnter + 0.01) discard;

        // Normalize outer chord thickness so outer boundary is soft fibrous web foam, never a sharp glass rim
        float chordLen = tExit - tEnter;
        float camDist = length(ro);
        float insideBlend = smoothstep(uRadius * 0.92, uRadius * 1.18, camDist);

        // Inside the sphere, keep far volume subtly softer so discrete 114k Voronoi filaments stay hero
        float modeDensity = mix(0.28, 1.0, insideBlend);
        const int VOL_MAX_STEPS = 20;
        float volSteps = clamp(uMaxSteps, 6.0, 20.0);
        float stepLen = chordLen / volSteps;

        vec3 accumCol = vec3(0.0);
        float transmittance = 1.0;

        for (int i = 0; i < VOL_MAX_STEPS; i++) {
          if (float(i) >= volSteps) break;
          float t = tEnter + (float(i) + jitter) * stepLen;
          // Fade out very close to camera when flying inside
          float nearFade = smoothstep(14.0, 95.0, t);
          vec3 sp = ro + rd * t;
          float normR = length(sp) / uRadius;

          // Noise-eroded outer boundary so the Observable Universe edge is woven from cosmic filaments
          float edgePerturb = (sin(sp.x * 0.045) * cos(sp.y * 0.041) + cos(sp.z * 0.049) * sin(sp.x * 0.037)) * 0.022;
          float edgeMask = 1.0 - smoothstep(0.90, 1.01, normR + edgePerturb);
          if (edgeMask <= 0.002) continue;

          // Finer cellular scale when viewed from outside as the 90-93 Gly observable sphere (matches video zoom_08-11!)
          float scaleFreq = mix(1.05, 1.48, insideBlend);
          float d = webDensity(sp * scaleFreq, tDrift);

          // Rich dark-indigo void walls + crisp electric-violet filaments + subtle magenta-violet intersections
          float filamentMask = smoothstep(0.14, 0.96, d);
          float knotMask = smoothstep(0.76, 1.52, d);

          vec3 col = mix(uVoidEdge, uFilament, smoothstep(0.10, 0.50, d));
          col = mix(col, uRidge, smoothstep(0.42, 0.86, d));
          col = mix(col, uNodeCore, knotMask * clamp(uNodeGlow * 0.58, 0.0, 0.85));

          vec3 thCol = mix(uThCool, uRidge, smoothstep(0.20, 0.72, d));
          thCol = mix(thCol, uThHot, knotMask);
          col = mix(col, thCol, uThermalMix);

          float sampleAlpha = (0.045 + 0.165 * filamentMask + 0.08 * knotMask) * edgeMask * nearFade * modeDensity;
          float stepAlpha = clamp(sampleAlpha * (stepLen / (uRadius * 0.115)), 0.0, 0.58);

          // Front-to-back emission + absorption (rich velvety depth without blowing out to white!)
          float depthAtten = mix(1.0, 0.72, float(i) / volSteps);
          accumCol += transmittance * col * (stepAlpha * uIntensity * 1.12 * depthAtten);
          transmittance *= (1.0 - stepAlpha * 0.74);
          if (transmittance < 0.025) break;
        }

        // Subtle deep indigo core backing so cosmic voids stay rich dark velvet inside the Observable Universe sphere
        float chordNorm = clamp(chordLen / (uRadius * 2.0), 0.0, 1.0);
        float coreFill = pow(max(1e-4, chordNorm), 1.45) * insideBlend * 0.16;
        vec3 baseFill = uVoidEdge * coreFill * (1.0 - (1.0 - transmittance) * 0.65);
        float finalAlpha = clamp((1.0 - transmittance) + coreFill * 0.55, 0.0, 0.96) * uFade;
        if (finalAlpha < 0.005) discard;
        // Un-premultiply accumulated emission so Three.js NormalBlending performs exact front-to-back compositing
        vec3 finalCol = clamp((accumCol + baseFill) / max(finalAlpha / max(uFade, 0.005), 0.015), vec3(0.0), vec3(1.22));
        gl_FragColor = vec4(finalCol, finalAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = layerName;
  mesh.renderOrder = isBackgroundDome ? -6 : -3;
  mesh.frustumCulled = false;

  const group = new THREE.Group();
  group.name = `${layerName}-group`;
  group.add(mesh);

  let curThMix = 0;

  return {
    group,
    update: (ambientTime, rawDt, pixelRatio, settings, reducedMotion) => {
      const targetTh = settings.mode === 'thermal-gas' ? 0.85 : 0.0;
      curThMix = THREE.MathUtils.damp(curThMix, targetTh, 6.0, rawDt);
      const pr = Math.max(0.75, Number.isFinite(pixelRatio) ? pixelRatio : 1);
      const prFactor = pr > 1.35 ? Math.max(0.55, 1.35 / pr) : 1.0;
      const minSteps = isBackgroundDome ? 5 : 10;
      mat.uniforms.uMaxSteps.value = Math.max(minSteps, Math.round(maxSteps * prFactor));
      mat.uniforms.uTime.value = ambientTime;
      mat.uniforms.uIntensity.value = settings.filamentIntensity;
      mat.uniforms.uNodeGlow.value = settings.nodeGlow;
      mat.uniforms.uThermalMix.value = curThMix;
      mat.uniforms.uFlowSpeed.value = reducedMotion ? 0 : settings.flowSpeed;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
