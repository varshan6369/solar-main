import * as THREE from 'three';
import { isTextureImageReady } from './demStreamCache';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';

export const MILKY_WAY_BAR_ANGLE_RAD = THREE.MathUtils.degToRad(27);
export const MILKY_WAY_PITCH_ANGLE_RAD = 0.22;
export const MILKY_WAY_DISK_RADIUS_UNITS = 114;

/**
 * Galactic outer HI & stellar disk vertical warp: beyond R ~ 23 kly (46 scene units),
 * gravitational interaction with the Magellanic system gently warps the outer rim +/-Y.
 */
export function sampleGalacticWarpY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 44) return 0;
  const t = Math.min(1, (r - 44) / 66);
  const smooth = t * t * (3 - 2 * t);
  const theta = Math.atan2(z, x);
  // Subtle S-shaped integral-sign galactic warp peaking near ~3.6 units (1,800 ly)
  return smooth * 3.65 * Math.sin(theta - 0.85) + smooth * smooth * 0.45 * Math.cos(theta * 2.0 + 0.4);
}

/**
 * Analytical spiral arm & bar alignment angle used to orient anisotropic interstellar dust filaments
 * tangentially along spiral shock fronts and leading edges of the 27-degree galactic bar.
 */
export function sampleSpiralTangentAngleRad(x: number, z: number, pitchRad = MILKY_WAY_PITCH_ANGLE_RAD): number {
  const theta = Math.atan2(z, x);
  // Outward spiral tangent = theta + pi/2 - pitch
  return theta + Math.PI * 0.5 - pitchRad;
}

/**
 * Creates a subdivided radial/azimuthal 3D disk geometry displaced by `sampleGalacticWarpY`
 * so the photometric spiral disk bends coherently with outer spiral stars, H-II nebulae, and dust.
 */
export function createWarpedGalacticDiskGeometry(
  maxRadius = MILKY_WAY_DISK_RADIUS_UNITS,
  radialSegments = 52,
  angularSegments = 128,
  yOffset = 0,
  warpWeight = 1.0
): THREE.BufferGeometry {
  const ringCount = radialSegments + 1;
  const colCount = angularSegments + 1;
  const vertCount = ringCount * colCount;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let ri = 0; ri <= radialSegments; ri++) {
    // Non-linear radial distribution puts higher mesh density near bulge & inner arms
    const uR = ri / radialSegments;
    const r = maxRadius * (0.015 + 0.985 * Math.pow(uR, 1.32));

    for (let ai = 0; ai <= angularSegments; ai++) {
      const uA = ai / angularSegments;
      const theta = uA * Math.PI * 2;
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      const y = sampleGalacticWarpY(x, z) * warpWeight + yOffset;

      const vIdx = ri * colCount + ai;
      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;

      normals[vIdx * 3] = 0;
      normals[vIdx * 3 + 1] = 1;
      normals[vIdx * 3 + 2] = 0;

      uvs[vIdx * 2] = (x / maxRadius) * 0.5 + 0.5;
      uvs[vIdx * 2 + 1] = (z / maxRadius) * 0.5 + 0.5;
    }
  }

  for (let ri = 0; ri < radialSegments; ri++) {
    for (let ai = 0; ai < angularSegments; ai++) {
      const a = ri * colCount + ai;
      const b = (ri + 1) * colCount + ai;
      const c = (ri + 1) * colCount + (ai + 1);
      const d = ri * colCount + (ai + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

let cachedSpitzerDiskTex: THREE.Texture | null = null;
let spitzerDiskRequested = false;
const spitzerDiskWaiters: Array<(tex: THREE.Texture) => void> = [];

function requestSpitzerMilkyWayTexture(onReady: (tex: THREE.Texture) => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (cachedSpitzerDiskTex) {
    onReady(cachedSpitzerDiskTex);
    return;
  }
  spitzerDiskWaiters.push(onReady);
  if (spitzerDiskRequested) return;
  spitzerDiskRequested = true;
  const loader = new THREE.TextureLoader();
  loader.load(
    '/textures/milkyway_spitzer_disk.jpg',
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 4;
      if (isTextureImageReady(tex)) {
        tex.needsUpdate = true;
      }
      cachedSpitzerDiskTex = tex;
      for (const cb of spitzerDiskWaiters.splice(0, spitzerDiskWaiters.length)) {
        cb(tex);
      }
    },
    undefined,
    () => {
      // Procedural SBbc fallback stays active silently if asset fails to load
      spitzerDiskWaiters.length = 0;
    }
  );
}

/**
 * Photorealistic Milky Way SBbc barred-spiral photometric disk shader.
 * Blends the free public-domain NASA/JPL-Caltech/R. Hurt Spitzer Space Telescope map
 * (ssc2008-10a) with infinite-resolution analytical 3D logarithmic spiral filaments,
 * dark shock-front dust absorption, and H-alpha emission knots.
 */
export function createMilkyWayDiskShaderMaterial(options?: {
  opacity?: number;
  layerSeed?: number;
  detailGain?: number;
}): THREE.ShaderMaterial {
  const opacity = options?.opacity ?? 0.92;
  const layerSeed = options?.layerSeed ?? 0.0;
  const detailGain = options?.detailGain ?? 1.0;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: opacity },
      uLayerSeed: { value: layerSeed },
      uDetailGain: { value: detailGain },
      uMaxRadius: { value: MILKY_WAY_DISK_RADIUS_UNITS },
      uBarCos: { value: Math.cos(MILKY_WAY_BAR_ANGLE_RAD) },
      uBarSin: { value: Math.sin(MILKY_WAY_BAR_ANGLE_RAD) },
      uSpitzerMap: { value: null as THREE.Texture | null },
      uHasSpitzerMap: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uLayerSeed;
      uniform float uDetailGain;
      uniform float uMaxRadius;
      uniform float uBarCos;
      uniform float uBarSin;
      uniform sampler2D uSpitzerMap;
      uniform float uHasSpitzerMap;

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      ${GLSL_SIMPLEX_NOISE_3D}

      void main() {
        vec2 p = vLocalPos.xz / uMaxRadius;
        float r = length(p);
        if (r >= 0.995) discard;

        float theta = atan(p.y, p.x);
        float logR = log(max(0.025, r));

        // Co-winding logarithmic coordinates locked identically to sampleLogSpiralPoint(pitch = 0.22 rad)
        float logPhase = logR + 2.65676; // ln(r * 114 / 8)
        float sp4 = theta * 4.0 - logPhase * 17.8823;
        float sp2 = theta * 2.0 - logPhase * 8.94115;

        // Multi-octave 3D FBM sheared along spiral streamlines
        vec3 spiralCoord = vec3(
          cos(sp2 * 0.5) * 1.45 + logPhase * 1.05,
          sin(sp2 * 0.5) * 1.45 - logPhase * 1.05,
          uLayerSeed + r * 2.1
        );
        float warpN = fbm3(spiralCoord * 1.65);
        float fineN = snoise(spiralCoord * 4.4 + vec3(warpN * 1.35)) * 0.5 + 0.5;
        float featherN = fbm3(vec3(p * 6.8 + vec2(warpN * 0.32), uLayerSeed * 1.7));

        float phaseWarp = warpN * 0.62 + (fineN - 0.5) * 0.30;
        float majorArms = pow(max(0.0001, 0.5 + 0.5 * cos(sp2 + phaseWarp * 0.72)), 2.85) * 0.92;
        float minorArms = pow(max(0.0001, 0.5 + 0.5 * cos(sp4 + phaseWarp * 1.02)), 3.35) * 0.58;
        float spurs = pow(max(0.0001, 0.5 + 0.5 * cos(sp4 * 2.0 + r * 10.5 + warpN * 2.2)), 4.6) * 0.28 * fineN;

        // Orion-Cygnus Local Spur bridging Sagittarius & Perseus near Solar radius (r ~ 0.468)
        float angDiff = atan(sin(theta - 0.68), cos(theta - 0.68));
        float orionR = 0.468 + angDiff * 0.095;
        float orionSpur = exp(-pow((r - orionR) / 0.048, 2.0))
                        * exp(-pow(angDiff / 0.46, 2.0))
                        * (0.62 + 0.38 * fineN) * 0.72;

        // Leading/inner-edge dark molecular dust lanes modulated by shredded filaments
        float dustPhase = sp4 + 0.64 + warpN * 0.56;
        float dustFront = pow(max(0.0001, 0.5 + 0.5 * cos(dustPhase)), 4.2);
        float dust = dustFront * exp(-r * 1.55) * (0.58 + 0.42 * clamp(featherN * 0.5 + 0.5, 0.0, 1.0)) * 0.78;

        // 27-degree triaxial boxy/peanut central bar (bar aligned around x*cos + z*sin)
        float bx = p.x * uBarCos + p.y * uBarSin;
        float bz = -p.x * uBarSin + p.y * uBarCos;
        float barDist = pow(max(0.0001, pow(max(1e-4, abs(bx) / 0.225), 2.3) + pow(max(1e-4, abs(bz) / 0.088), 2.3)), 0.435);
        float bar = exp(-barDist * barDist * 2.25) * 0.94;
        float bulge = exp(-r * r * 19.0) * 1.18;
        float innerRing = exp(-pow((r - 0.215) / 0.045, 2.0)) * 0.24 * (0.6 + 0.4 * fineN);

        float radialEnv = exp(-r * 1.85) * smoothstep(0.995, 0.64, r);
        float diskContinuum = radialEnv * (0.18 + 0.10 * (featherN * 0.5 + 0.5));
        float armStream = (majorArms + minorArms + spurs + orionSpur) * (0.76 + 0.42 * fineN);
        float armLight = radialEnv * armStream * (1.0 - dust * 0.85);

        // H-alpha star-forming nebular filaments nestled strictly along luminous arm shock fronts
        float hiiMask = smoothstep(0.46, 0.95, armStream) * smoothstep(0.56, 0.86, fineN) * radialEnv;
        float hiiGlow = hiiMask * (1.0 - dust * 0.6) * 0.95;

        float coreWeight = clamp(bulge + bar * 0.88 + innerRing * 0.35, 0.0, 1.35);

        // Keep fallback procedural brightness matched to Spitzer texture so first entry never flashes white
        vec3 bulgeCol = mix(vec3(0.86, 0.66, 0.36), vec3(0.96, 0.86, 0.64), clamp(bulge * 0.85, 0.0, 1.0));
        vec3 armCol = mix(vec3(0.32, 0.56, 0.90), vec3(0.68, 0.80, 0.96), clamp(fineN * 0.7 + majorArms * 0.35, 0.0, 1.0));
        vec3 diskCol = vec3(0.46, 0.54, 0.70);
        vec3 hiiCol = mix(vec3(0.84, 0.30, 0.48), vec3(0.28, 0.70, 0.86), smoothstep(0.75, 0.96, fineN) * 0.35);

        vec3 procRgb = bulgeCol * (coreWeight * 0.62)
                     + armCol * (armLight * 0.78 * uDetailGain)
                     + diskCol * (diskContinuum * 0.72)
                     + hiiCol * (hiiGlow * 0.75);

        float procAlpha = (coreWeight * 0.52 + armLight * 0.66 + diskContinuum * 0.28 + hiiGlow * 0.38)
                        * (1.0 - dust * 0.46);

        vec3 rgb = procRgb;
        float alpha = procAlpha;

        if (uHasSpitzerMap > 0.001) {
          float spMix = clamp(uHasSpitzerMap, 0.0, 1.0);
          // Rotate UV to align the Spitzer ssc2008-10a central bar with the 3D 27-degree bar axis
          float rot = 0.42;
          float cr = cos(rot);
          float sr = sin(rot);
          vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
          vec2 spUv = rp * 0.485 + 0.5;
          vec3 spCol = texture2D(uSpitzerMap, clamp(spUv, 0.0, 1.0)).rgb;
          float spLum = dot(spCol, vec3(0.2126, 0.7152, 0.0722));
          float spMask = smoothstep(0.012, 0.12, spLum) * smoothstep(0.99, 0.72, r);
          // Natural photographic contrast preserving golden bar, blue arms, pink H-II knots, and baked dust rifts
          vec3 spEnhanced = pow(max(spCol, vec3(1e-4)), vec3(1.06)) * (0.94 + 0.16 * uDetailGain);
          vec3 spRgb = mix(procRgb * 0.42, spEnhanced * 1.05 + procRgb * 0.08, spMask * 0.96);
          float spAlpha = mix(procAlpha * 0.18, clamp(spLum * 1.65 + 0.06, 0.0, 0.92), spMask)
                        * smoothstep(0.995, 0.70, r);
          rgb = mix(procRgb, spRgb, spMix);
          alpha = mix(procAlpha, spAlpha, spMix);
        }

        // Smooth view-angle fade prevents razor-edge cutoff when orbiting dead edge-on
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float absNdotV = abs(dot(normalize(vWorldNormal), viewDir));
        float angleWeight = mix(0.28, 1.0, smoothstep(0.0, 0.30, absNdotV));

        float weight = clamp(alpha * angleWeight * uOpacity * 0.72, 0.0, 0.88);
        if (weight < 0.002) discard;

        // Avoid double-multiplying alpha under AdditiveBlending and keep disk crisp below bloom blowout
        gl_FragColor = vec4(min(rgb, vec3(1.06)), weight);
      }
    `,
  });

  requestSpitzerMilkyWayTexture((tex) => {
    mat.uniforms.uSpitzerMap.value = tex;
    if (typeof requestAnimationFrame !== 'function') {
      mat.uniforms.uHasSpitzerMap.value = 1.0;
      return;
    }
    const startMs = performance.now();
    const fadeDurMs = 380;
    const step = () => {
      const t = Math.min(1, Math.max(0, (performance.now() - startMs) / fadeDurMs));
      const eased = t * t * t * (t * (t * 6 - 15) + 10);
      mat.uniforms.uHasSpitzerMap.value = eased;
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    step();
  });

  return mat;
}

/**
 * 3D Volumetric Boxy/Peanut X-shaped Galactic Bulge Envelope shader.
 * Renders a smooth, zero-hard-edge luminous golden-amber spheroidal & peanut bulge volume
 * around the Milky Way core so oblique and edge-on angles have authentic vertical depth.
 */
export function createBoxyPeanutBulgeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uOpacity: { value: 0.46 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vNormalV;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vLocalPos;
      varying vec3 vNormalV;
      varying vec3 vViewDir;

      void main() {
        float ndotv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        // Deep smooth limb feathering so the bounding ellipsoid never shows a spherical seam
        float limb = pow(max(0.0001, ndotv), 2.65);

        // X-bulge / peanut vertical modulation along major bar axis
        float xNorm = abs(vLocalPos.x);
        float yNorm = abs(vLocalPos.y);
        float rEllip = length(vLocalPos);
        float peanut = 1.0 + 0.34 * exp(-pow((xNorm - 0.36) / 0.24, 2.0)) * smoothstep(0.08, 0.55, yNorm);
        float density = exp(-rEllip * rEllip * 3.1) * peanut;

        vec3 innerCore = vec3(1.0, 0.92, 0.72);
        vec3 outerBulge = vec3(0.92, 0.62, 0.32);
        vec3 col = mix(outerBulge, innerCore, clamp(exp(-rEllip * 2.2), 0.0, 1.0));

        float alpha = limb * density * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.68));
      }
    `,
  });
}

/**
 * High-dynamic-range Gaussian Stellar PSF ShaderMaterial with subtle 4-point diffraction
 * spikes strictly for bright O/B supergiant knots and globular cluster cores.
 */
export function createGalacticStarShaderMaterial(baseOpacity = 0.94): THREE.ShaderMaterial {
  const defaultPr =
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: baseOpacity },
      uTime: { value: 0 },
      uPixelRatio: { value: defaultPr },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBright;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vBright;
      varying float vSpikeMask;

      void main() {
        vColor = aColor;
        float twinkle = 0.92 + 0.08 * sin(uTime * 1.35 + position.x * 0.57 + position.z * 0.71);
        vBright = aBright * twinkle;
        vSpikeMask = smoothstep(0.94, 1.25, aBright);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = max(8.0, -mvPos.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (195.0 / dist), 1.3, 20.0 * uPixelRatio);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vBright;
      varying float vSpikeMask;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float edgeFade = smoothstep(1.0, 0.52, d);
        float core = exp(-d * d * 20.0);
        float halo = exp(-d * 4.4) * 0.42 * edgeFade;

        // Subtle optical diffraction flares only on the brightest OB stars & clusters
        float spikeX = exp(-abs(uv.y) * 34.0) * exp(-abs(uv.x) * 6.5);
        float spikeY = exp(-abs(uv.x) * 34.0) * exp(-abs(uv.y) * 6.5);
        float spikes = (spikeX + spikeY) * 0.28 * vSpikeMask * edgeFade;

        float lum = (core + halo + spikes) * vBright * uOpacity;
        vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.46, 0.0, 0.74));
        gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Volumetric Procedural FBM H-II Emission Nebulae Shader (H-alpha rose-crimson + O-III cyan cores).
 * Replaces round dots with organic glowing ionized star-forming clouds along spiral shock fronts.
 */
export function createHiiNebulaShaderMaterial(baseOpacity = 0.62): THREE.ShaderMaterial {
  const defaultPr =
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: baseOpacity },
      uTime: { value: 0 },
      uPixelRatio: { value: defaultPr },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBright;
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vBright;
      varying float vSeed;

      void main() {
        vColor = aColor;
        vBright = aBright * (0.94 + 0.06 * sin(uTime * 0.8 + aSeed * 19.0));
        vSeed = aSeed;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = max(10.0, -mvPos.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (240.0 / dist), 3.0, 42.0 * uPixelRatio);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vBright;
      varying float vSeed;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float ang = vSeed * 6.28318;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 ruv = vec2(ca * uv.x - sa * uv.y, sa * uv.x + ca * uv.y);
        ruv.y *= 1.38;

        float d = length(ruv) * 2.0;
        if (d > 1.0) discard;

        vec2 np = ruv * 4.2 + vec2(vSeed * 17.3, vSeed * 9.7);
        float f = vnoise(np) * 0.62 + vnoise(np * 2.3 + 4.1) * 0.38;
        float radial = pow(max(0.0001, 1.0 - d), 1.85) * smoothstep(1.0, 0.65, d);
        float wisp = smoothstep(0.24, 0.85, f + (1.0 - d) * 0.32);
        float lum = radial * wisp * vBright * uOpacity;
        if (lum < 0.002) discard;

        // Hot O-III / young OB cluster core transitioning into rose H-alpha halo
        vec3 hotCore = mix(vColor, vec3(0.68, 0.90, 1.0), 0.38);
        vec3 col = mix(vColor, hotCore, smoothstep(0.55, 0.08, d) * 0.65);
        gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 0.72));
      }
    `,
  });
}

/**
 * Anisotropic Tangential Interstellar Dark Molecular Dust Shader (NormalBlending).
 * Orients each filament tangent to its spiral arm or bar shock front so the galaxy's
 * Great Rift and inner arm extinction lanes form natural dark swept tendrils.
 */
export function createDarkDustShaderMaterial(): THREE.ShaderMaterial {
  const defaultPr =
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uPixelRatio: { value: defaultPr },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aOpacity;
      attribute float aSeed;
      attribute vec3 aTangent;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;
      varying float vScreenAngle;
      varying float vStretch;

      void main() {
        vColor = aColor;
        vOpacity = aOpacity;
        vSeed = aSeed;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec4 clip0 = projectionMatrix * mvPos;
        vec4 mvTan = modelViewMatrix * vec4(position + aTangent, 1.0);
        vec4 clip1 = projectionMatrix * mvTan;
        vec2 ndc0 = clip0.xy / max(0.001, abs(clip0.w));
        vec2 ndc1 = clip1.xy / max(0.001, abs(clip1.w));
        vec2 screenDir = ndc1 - ndc0;
        vScreenAngle = length(screenDir) > 1e-5 ? atan(screenDir.y, screenDir.x) : 0.0;

        vec3 mvTangentDir = normalize((modelViewMatrix * vec4(aTangent, 0.0)).xyz);
        vec3 toCamDir = normalize(-mvPos.xyz);
        float endOn = abs(dot(mvTangentDir, toCamDir));
        vStretch = mix(1.75, 1.05, endOn);

        float dist = max(10.0, -mvPos.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (275.0 / dist), 3.0, 56.0 * uPixelRatio);
        gl_Position = clip0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;
      varying float vScreenAngle;
      varying float vStretch;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Right-handed screen coords (+X right, +Y up)
        vec2 uv = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
        float ca = cos(-vScreenAngle);
        float sa = sin(-vScreenAngle);
        vec2 ruv = vec2(ca * uv.x - sa * uv.y, sa * uv.x + ca * uv.y);
        vec2 stretched = vec2(ruv.x / vStretch, ruv.y * 1.48);
        float d = length(stretched) * 2.0;
        if (d > 1.0) discard;

        vec2 np = vec2(stretched.x * 3.4 + vSeed * 21.0, stretched.y * 6.2 - vSeed * 13.0);
        float n1 = vnoise(np);
        float n2 = vnoise(np * 2.2 + vec2(3.7, 7.1));
        float wisp = 0.50 + 0.50 * (n1 * 0.65 + n2 * 0.35);

        float radial = pow(max(0.0001, 1.0 - d), 1.55) * smoothstep(1.0, 0.68, d);
        float alpha = radial * wisp * vOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor, clamp(alpha, 0.0, 0.90));
      }
    `,
  });
}

/**
 * EHT-calibrated Relativistic Schwarzschild Null-Geodesic Accretion Raymarcher
 * for Sagittarius A* (R_h = 0.92, R_photon = 1.38).
 */
export function createSgrAAccretionShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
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
      uniform float uTime;
      varying vec3 vWorldPos;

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

      vec4 sampleSgrDisk(vec3 pt, vec3 camPos, float t) {
        float r = length(pt.xz);
        const float rIn = 1.44;
        const float rOut = 7.0;
        if (r < rIn || r > rOut) return vec4(0.0);
        float u = (r - rIn) / (rOut - rIn);
        float ang = atan(pt.z, pt.x);
        float omega = 1.75 / pow(max(0.22, u + 0.16), 1.35);
        float sheared = ang - t * omega * 0.48;
        vec2 uvA = vec2(cos(sheared) * (1.8 + r * 0.58), sin(sheared) * (1.8 + r * 0.58));
        float turb = noise2(uvA * 1.15 + vec2(r * 0.7, -t * 0.18)) * 0.65
                   + noise2(uvA * 2.55 - vec2(t * 0.24, r * 1.25)) * 0.35;
        float spiral = 0.58 + 0.42 * sin(sheared * 2.0 + r * 2.75 - turb * 2.4);
        float env = smoothstep(rIn, rIn + 0.40, r) * pow(max(0.0001, 1.0 - u), 1.55);

        // Relativistic Doppler beaming: approaching plasma edge shines noticeably hotter & brighter
        float xzLen = length(pt.xz);
        vec3 tanVel = xzLen > 1e-4 ? vec3(-pt.z / xzLen, 0.0, pt.x / xzLen) : vec3(1.0, 0.0, 0.0);
        vec3 toCamDelta = camPos - pt;
        float toCamLen = length(toCamDelta);
        vec3 toCam = toCamLen > 1e-4 ? (toCamDelta / toCamLen) : vec3(0.0, 1.0, 0.0);
        float beta = 0.48 * (1.0 - u * 0.60);
        float gamma = inversesqrt(max(0.18, 1.0 - beta * beta));
        float D = 1.0 / (gamma * (1.0 - beta * clamp(dot(tanVel, toCam), -0.98, 0.98)));
        float beam = clamp(pow(max(0.01, D), 2.95), 0.22, 3.8);

        vec3 innerCol = vec3(1.0, 0.96, 0.85);
        vec3 midCol = vec3(1.0, 0.68, 0.24);
        vec3 outerCol = vec3(0.78, 0.25, 0.06);
        vec3 col = mix(innerCol, midCol, smoothstep(0.0, 0.36, u));
        col = mix(col, outerCol, smoothstep(0.34, 1.0, u));
        col = mix(col, vec3(1.0, 0.98, 0.92), clamp((D - 1.0) * 0.58, 0.0, 0.48));

        float a = env * spiral * (0.48 + 0.52 * turb) * (0.45 + 0.55 * beam) * 0.90;
        return vec4(col * (0.76 + 0.44 * beam), clamp(a, 0.0, 0.96));
      }

      void main() {
        const float R_BOUND = 7.4;
        const float R_HORIZON = 0.92;
        const float R_PHOTON = 1.38;

        vec3 ro = cameraPosition;
        vec3 exitPt = vWorldPos;
        float camToExit = length(exitPt - ro);
        vec3 rd = camToExit > 1e-4 ? (exitPt - ro) / camToExit : vec3(0.0, 0.0, -1.0);
        float camDist = length(ro);

        // Compute entry directly from the BackSide exit point (avoids dot(ro,ro) float cancellation at d > 150)
        float bExit = dot(exitPt, rd);
        if (bExit <= 0.001) discard;
        float chord = 2.0 * bExit;
        vec3 pos = exitPt - rd * min(chord, camToExit);
        vec3 vel = rd;

        vec3 accum = vec3(0.0);
        float trans = 1.0;
        float minR = length(pos);
        bool captured = false;

        for (int i = 0; i < 44; i++) {
          float r = length(pos);
          minR = min(minR, r);
          if (r < R_HORIZON) {
            captured = true;
            break;
          }
          if (r > R_BOUND + 0.25 && dot(pos, vel) > 0.0) break;
          if (trans < 0.03) break;

          float hStep = clamp(0.20 * (r - 0.72), 0.065, 0.64);
          vec3 L = cross(pos, vel);
          float L2 = dot(L, L);
          vec3 acc = -1.38 * L2 * pos / pow(max(r, 0.5), 5.0);
          vec3 nextVel = normalize(vel + acc * hStep);
          vec3 nextPos = pos + nextVel * hStep;

          if (pos.y * nextPos.y <= 0.0 && abs(nextPos.y - pos.y) > 1e-5) {
            float frac = clamp(-pos.y / (nextPos.y - pos.y), 0.0, 1.0);
            vec3 hit = mix(pos, nextPos, frac);
            vec4 dSample = sampleSgrDisk(hit, ro, uTime);
            accum += dSample.rgb * dSample.a * trans;
            trans *= (1.0 - dSample.a * 0.82);
          }

          pos = nextPos;
          vel = nextVel;
        }

        // Smooth transition from full-contrast EHT shadow up close (Core view) to luminous nuclear bulge anchor at galaxy overview
        float closeShadow = smoothstep(85.0, 26.0, camDist);
        float farGlow = 1.0 - closeShadow;

        float photonRing = exp(-pow((minR - R_PHOTON) * 8.4, 2.0)) * (captured ? mix(0.85, 0.50, closeShadow) : 1.05);
        accum += vec3(1.08, 0.94, 0.62) * photonRing * trans;

        // At overview scales (>80 units = >40 kly), keep the nuclear cusp luminous rather than punching a giant black disk
        float nuclearCusp = exp(-minR * minR * 0.55) * farGlow * 0.85;
        accum += vec3(1.0, 0.88, 0.64) * nuclearCusp;
        accum = clamp(accum, vec3(0.0), vec3(2.4));

        float diskAlpha = clamp(1.0 - trans + photonRing * 0.68, 0.0, 1.0);
        float shadowAlpha = mix(clamp(nuclearCusp + diskAlpha * 0.72, 0.0, 0.92), 1.0, closeShadow);
        float alpha = captured ? shadowAlpha : clamp(diskAlpha + nuclearCusp * 0.6, 0.0, 0.96);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(accum, alpha);
      }
    `,
  });
}
