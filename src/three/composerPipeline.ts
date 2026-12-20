import * as THREE from 'three';
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { SolarSceneHandles } from './solarTypes';
import { getSharedOpticalTransition } from './tierTransition';

export const FOUR_K_MSAA_PIXEL_THRESHOLD = 4_600_000;
export const QHD_MSAA_PIXEL_THRESHOLD = 2_400_000;
export const MAX_BLOOM_MIP_BASE_PIXELS = 1280 * 720; // 921,600 px -> bright target 640x360

/**
 * Computes hardware-safe MSAA sample count for HalfFloat HDR composer buffers.
 * At true 4K (>= 4.6M px), native sub-pixel density already eliminates jagged edges
 * while disabling 4x MSAA avoids ~800 MB HalfFloat FBOs, MSAA resolve stalls, and WebGL flicker.
 */
export function computeAdaptiveHdrSamples(
  physWidth: number,
  physHeight: number,
  desiredSamples: number,
  maxGpuSamples = 4
): number {
  const safeDesired = Math.max(0, Math.min(desiredSamples, maxGpuSamples));
  if (safeDesired <= 0) return 0;
  const pixels = Math.max(1, physWidth) * Math.max(1, physHeight);
  if (pixels >= FOUR_K_MSAA_PIXEL_THRESHOLD) {
    return 0;
  }
  if (pixels >= QHD_MSAA_PIXEL_THRESHOLD) {
    return Math.min(2, safeDesired);
  }
  return safeDesired;
}

/**
 * Keeps UnrealBloomPass base input bounded so 4K rendering never allocates 11 full-4K HalfFloat targets.
 */
export function computeBoundedBloomSize(
  physWidth: number,
  physHeight: number,
  maxPixels = MAX_BLOOM_MIP_BASE_PIXELS
): { width: number; height: number } {
  const w = Math.max(1, Math.round(physWidth));
  const h = Math.max(1, Math.round(physHeight));
  const area = w * h;
  if (area <= maxPixels) {
    return { width: w, height: h };
  }
  const scale = Math.sqrt(maxPixels / area);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export function shouldSkipTargetResize(
  curWidth: number,
  curHeight: number,
  curSamples: number,
  nextWidth: number,
  nextHeight: number,
  nextSamples: number
): boolean {
  return (
    curWidth === nextWidth &&
    curHeight === nextHeight &&
    curSamples === nextSamples
  );
}

export interface SolarFlareDprMetrics {
  pointSizeCap: number;
  luminanceScale: number;
}

/**
 * Computes hardware-safe point sprite cap and additive energy normalization
 * so solar flares stay fibrous orange-gold coronal arcs at 4K instead of white blobs.
 */
export function computeSolarFlareDprMetrics(pixelRatio: number): SolarFlareDprMetrics {
  const pr = Math.max(1, Math.min(3.5, Number.isFinite(pixelRatio) ? pixelRatio : 1));
  return {
    pointSizeCap: Math.round(13.5 * Math.min(pr, 2.0) * 10) / 10,
    luminanceScale: Math.round((1 / Math.pow(pr, 0.42)) * 1000) / 1000,
  };
}

/**
 * Refines `handles.solarFlares` shader & per-frame DPR scaling without modifying frozen
 * `celestialModels.ts`: prevents 968 overlapping additive points from stacking into
 * solid white circular discs over the Sun photosphere at overview distances and 4K DPR.
 */
export function installSolarFlareStabilizer(handles: SolarSceneHandles): () => void {
  const { solarFlares } = handles;
  if (!solarFlares?.material || !solarFlares.updateSolarFlares) {
    return () => {};
  }

  const mat = solarFlares.material;
  const origVertexShader = mat.vertexShader;
  const origFragmentShader = mat.fragmentShader;
  const origUpdate = solarFlares.updateSolarFlares;

  if (!mat.uniforms.uPointCap) {
    mat.uniforms.uPointCap = { value: 14.0 };
  }
  if (!mat.uniforms.uLumScale) {
    mat.uniforms.uLumScale = { value: 0.72 };
  }

  mat.vertexShader = /* glsl */ `
    attribute vec4 aRibParams0;

    uniform float uTime;
    uniform float uSunRadius;
    uniform float uPixelRatio;
    uniform float uPointCap;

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
      float maxH = uSunRadius * (0.10 + h5 * 0.26);
      float curl = (h6 - 0.5) * 0.36;

      float cosTilt = cos(tilt);
      float sinTilt = sin(tilt);
      float ribbonIntensity = sin(progress * 3.14159265);
      float eruptBoost = 0.45 + 0.80 * sin(progress * 2.67035375);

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
      float magentaTint = cShift > 0.65 ? (1.0 - heat) * 0.22 : 0.0;
      vColor = vec3(
        min(1.0, 0.98 + heat * 0.02),
        min(1.0, 0.22 + heat * 0.56 - magentaTint * 0.12),
        min(1.0, 0.03 + pow(heat, 2.4) * 0.36 + magentaTint)
      );

      float arcFade = sin(pFrac * 3.14159265);
      vAlpha = ribbonIntensity * (0.24 + 0.50 * arcFade);

      float aSize = (3.4 + archSin * 4.6) * (0.65 + 0.45 * ribbonIntensity);
      vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
      float dist = max(6.0, -mvPosition.z);
      float prScale = sqrt(max(1.0, uPixelRatio));
      float rawSize = aSize * prScale * (44.0 / dist);
      // Dissolve thick overlapping particles gracefully at full-system overview distances
      float farFade = smoothstep(235.0, 68.0, dist);
      vSizeFade = smoothstep(0.45, 2.4, rawSize) * (0.22 + 0.78 * farFade);
      gl_PointSize = clamp(rawSize, 0.6, max(4.0, uPointCap));
      gl_Position = projectionMatrix * mvPosition;
    }
  `;

  mat.fragmentShader = /* glsl */ `
    uniform float uOpacity;
    uniform float uThemeIntensity;
    uniform float uLumScale;

    varying vec3 vColor;
    varying float vAlpha;
    varying float vSizeFade;

    void main() {
      vec2 uv = gl_PointCoord - vec2(0.5);
      float d = length(uv) * 2.0;
      if (d > 1.0) discard;

      float edgeFade = smoothstep(1.0, 0.45, d);
      float core = exp(-d * d * 14.0);
      float halo = exp(-d * 4.2) * 0.36 * edgeFade;
      float alpha = clamp((core + halo) * vAlpha * uOpacity * vSizeFade * 0.34 * uLumScale, 0.0, 0.58);
      if (alpha <= 0.002) discard;

      // Preserve rich amber-orange coronal plasma hue so additive ribbons don't blow out to white blobs
      vec3 col = mix(vColor, vec3(1.0, 0.84, 0.46), clamp(core * 0.42, 0.0, 0.55)) * uThemeIntensity;
      gl_FragColor = vec4(clamp(col * alpha, vec3(0.0), vec3(0.68)), alpha);
    }
  `;
  mat.needsUpdate = true;

  solarFlares.updateSolarFlares = (dt, opacity, themeIntensity, pixelRatio) => {
    const metrics = computeSolarFlareDprMetrics(pixelRatio);
    mat.uniforms.uPointCap.value = metrics.pointSizeCap;
    mat.uniforms.uLumScale.value = metrics.luminanceScale;
    origUpdate(dt, opacity, themeIntensity, pixelRatio);
  };

  return () => {
    solarFlares.updateSolarFlares = origUpdate;
    mat.vertexShader = origVertexShader;
    mat.fragmentShader = origFragmentShader;
    mat.needsUpdate = true;
  };
}

/**
 * Wraps live EffectComposer, UnrealBloomPass, and WebGLRenderer resize calls on SolarSceneHandles
 * (without modifying SHA-locked sceneSetup.ts / simulationTick.ts) to:
 * 1. Keep canvas CSS size strictly fluid (`updateStyle = false`).
 * 2. Coalesce redundant setPixelRatio + setSize + reset calls into at most one FBO resize.
 * 3. Enforce single-buffered MSAA (never multisampling unused writeBuffer RT1) and 0x MSAA at 4K.
 * 4. Keep UnrealBloomPass cleanly bounded below 1280x720 mip base.
 * 5. Stabilize solar flare sprites at 4K DPR so coronal arcs never blow out into white circles.
 */
export function installAdaptiveComposerPipeline(handles: SolarSceneHandles): () => void {
  const { renderer, composer, bloomPass } = handles;
  const maxGpuSamples = Math.max(0, handles.systemSpecs.maxSamples ?? 0);
  const baseRequestedSamples = Math.min(
    handles.initialQualityKnobs.msaaSamples,
    maxGpuSamples
  );

  // 1. Preserve CSS 100% sizing & deduplicate redundant drawingBuffer resizes
  const origRendererSetSize = renderer.setSize.bind(renderer);
  const origRendererSetPixelRatio = renderer.setPixelRatio.bind(renderer);
  const curDrawSize = new THREE.Vector2();
  let lastCssW = handles.container.clientWidth || window.innerWidth;
  let lastCssH = Math.max(1, handles.container.clientHeight || window.innerHeight);

  renderer.setPixelRatio = (value: number) => {
    const nextPr = Math.max(0.5, Number.isFinite(value) ? value : 1);
    if (Math.abs(renderer.getPixelRatio() - nextPr) > 1e-4) {
      origRendererSetPixelRatio(nextPr);
    }
  };

  renderer.setSize = (width: number, height: number, _updateStyle?: boolean) => {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    lastCssW = safeW;
    lastCssH = safeH;
    const pr = renderer.getPixelRatio();
    const expectPw = Math.max(1, Math.floor(safeW * pr));
    const expectPh = Math.max(1, Math.floor(safeH * pr));
    renderer.getDrawingBufferSize(curDrawSize);
    if (curDrawSize.x === expectPw && curDrawSize.y === expectPh) {
      return;
    }
    origRendererSetSize(safeW, safeH, false);
  };

  // 2. Bound & deduplicate UnrealBloomPass mip chain allocations
  let origBloomSetSize: ((w: number, h: number) => void) | null = null;
  if (bloomPass) {
    origBloomSetSize = bloomPass.setSize.bind(bloomPass);
    bloomPass.setSize = (width: number, height: number) => {
      const bounded = computeBoundedBloomSize(width, height);
      if (
        bloomPass.resolution.x === bounded.width &&
        bloomPass.resolution.y === bounded.height
      ) {
        return;
      }
      bloomPass.resolution.set(bounded.width, bounded.height);
      origBloomSetSize!(bounded.width, bounded.height);
    };
  }

  // 3. Optimize EffectComposer resize / reset / MSAA FBO management
  let origComposerSetSize: ((w: number, h: number) => void) | null = null;
  let origComposerSetPixelRatio: ((pr: number) => void) | null = null;
  let origComposerReset: ((rt?: THREE.WebGLRenderTarget) => void) | null = null;
  let origComposerRender: ((deltaTime?: number) => void) | null = null;
  let transitionPass: ShaderPass | null = null;

  const ensureAdaptiveTargets = (
    comp: EffectComposer,
    pw: number,
    ph: number,
    desiredSamples: number
  ) => {
    const targetSamples = computeAdaptiveHdrSamples(
      pw,
      ph,
      desiredSamples,
      maxGpuSamples
    );
    const rt1 = comp.renderTarget1;
    const rt2 = comp.renderTarget2;

    // RenderPass / UnrealBloomPass / OutputPass render strictly into readBuffer (rt2),
    // while rt1 (writeBuffer) stays untouched unless a future pass swaps. Keep rt1 at samples=0!
    if (rt1.samples !== 0) {
      const freshRt1 = new THREE.WebGLRenderTarget(pw, ph, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      freshRt1.texture.name = 'EffectComposer.rt1';
      if (comp.writeBuffer === rt1) comp.writeBuffer = freshRt1;
      rt1.dispose();
      comp.renderTarget1 = freshRt1;
    } else if (rt1.width !== pw || rt1.height !== ph) {
      rt1.setSize(pw, ph);
    }

    if (rt2.samples !== targetSamples) {
      const freshRt2 = new THREE.WebGLRenderTarget(pw, ph, {
        type: THREE.HalfFloatType,
        samples: targetSamples,
      });
      freshRt2.texture.name = 'EffectComposer.rt2';
      if (comp.readBuffer === rt2) comp.readBuffer = freshRt2;
      rt2.dispose();
      comp.renderTarget2 = freshRt2;
      handles.hdrTarget = freshRt2;
    } else if (rt2.width !== pw || rt2.height !== ph) {
      rt2.setSize(pw, ph);
    }

    for (let i = 0; i < comp.passes.length; i++) {
      comp.passes[i].setSize(pw, ph);
    }
  };

  if (composer) {
    origComposerSetSize = composer.setSize.bind(composer);
    origComposerSetPixelRatio = composer.setPixelRatio.bind(composer);
    origComposerReset = composer.reset.bind(composer);

    let desiredMsaa = baseRequestedSamples;

    const compInternal = composer as EffectComposer & {
      _width: number;
      _height: number;
      _pixelRatio: number;
    };

    composer.setPixelRatio = (pixelRatio: number) => {
      const safePr = Math.max(0.5, Number.isFinite(pixelRatio) ? pixelRatio : 1);
      if (Math.abs(compInternal._pixelRatio - safePr) <= 1e-4) {
        return;
      }
      compInternal._pixelRatio = safePr;
      composer.setSize(compInternal._width || lastCssW, compInternal._height || lastCssH);
    };

    composer.setSize = (width: number, height: number) => {
      const safeW = Math.max(1, Math.round(width));
      const safeH = Math.max(1, Math.round(height));
      compInternal._width = safeW;
      compInternal._height = safeH;
      const pw = Math.max(1, Math.floor(safeW * compInternal._pixelRatio));
      const ph = Math.max(1, Math.floor(safeH * compInternal._pixelRatio));
      const targetSamples = computeAdaptiveHdrSamples(
        pw,
        ph,
        desiredMsaa,
        maxGpuSamples
      );
      if (
        shouldSkipTargetResize(
          composer.renderTarget2.width,
          composer.renderTarget2.height,
          composer.renderTarget2.samples,
          pw,
          ph,
          targetSamples
        ) &&
        composer.renderTarget1.samples === 0 &&
        composer.renderTarget1.width === pw &&
        composer.renderTarget1.height === ph
      ) {
        return;
      }
      ensureAdaptiveTargets(composer, pw, ph, desiredMsaa);
    };

    composer.reset = (renderTarget?: THREE.WebGLRenderTarget) => {
      if (renderTarget) {
        desiredMsaa = Math.max(0, Math.min(renderTarget.samples ?? 0, maxGpuSamples));
        const pw = Math.max(1, Math.floor(renderTarget.width));
        const ph = Math.max(1, Math.floor(renderTarget.height));
        const adaptiveSamples = computeAdaptiveHdrSamples(
          pw,
          ph,
          desiredMsaa,
          maxGpuSamples
        );
        if (renderTarget.samples !== adaptiveSamples) {
          renderTarget.samples = adaptiveSamples;
        }
        // Adopt the caller-supplied renderTarget cleanly rather than disposing it out from under sceneSetup.ts
        const prevRt2 = composer.renderTarget2;
        if (prevRt2 !== renderTarget) {
          if (composer.readBuffer === prevRt2) {
            composer.readBuffer = renderTarget;
          }
          composer.renderTarget2 = renderTarget;
          handles.hdrTarget = renderTarget;
          prevRt2.dispose();
        }
        if (
          composer.renderTarget1.samples !== 0 ||
          composer.renderTarget1.width !== pw ||
          composer.renderTarget1.height !== ph
        ) {
          ensureAdaptiveTargets(composer, pw, ph, desiredMsaa);
        }
        return;
      }
      origComposerReset!(renderTarget);
      // Enforce RT1 samples=0 and RT2 adaptiveSamples immediately after reset
      const pw = composer.renderTarget2.width;
      const ph = composer.renderTarget2.height;
      ensureAdaptiveTargets(composer, pw, ph, desiredMsaa);
    };

    // Install zero-overhead optical tier transition pass right before OutputPass
    transitionPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uRadialStrength: { value: 0.0 },
        uExposurePulse: { value: 0.0 },
        uVeilAlpha: { value: 0.0 },
        uDirection: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uRadialStrength;
        uniform float uExposurePulse;
        uniform float uVeilAlpha;
        uniform float uDirection;
        varying vec2 vUv;

        void main() {
          vec2 centered = vUv - vec2(0.5);
          float dist = length(centered);
          float blurAmp = uRadialStrength * 0.036 * (0.35 + 0.65 * dist);

          vec3 col = texture2D(tDiffuse, vUv).rgb;
          if (blurAmp > 0.0005) {
            vec2 dir = centered * (uDirection >= 0.0 ? -1.0 : 1.0);
            vec3 acc = col * 0.34;
            acc += texture2D(tDiffuse, vUv + dir * blurAmp * 0.45).rgb * 0.24;
            acc += texture2D(tDiffuse, vUv + dir * blurAmp * 0.90).rgb * 0.18;
            acc += texture2D(tDiffuse, vUv + dir * blurAmp * 1.45).rgb * 0.13;
            acc += texture2D(tDiffuse, vUv + dir * blurAmp * 2.05).rgb * 0.11;

            // Subtle optical chromatic fringe only on outer edge during rapid scale warp
            float ca = blurAmp * 0.28 * dist;
            if (ca > 0.0002) {
              acc.r = mix(acc.r, texture2D(tDiffuse, vUv + dir * ca).r, 0.55);
              acc.b = mix(acc.b, texture2D(tDiffuse, vUv - dir * ca).b, 0.55);
            }
            col = acc;
          }

          // Smooth exposure adjustment and deep-space indigo optical dissolve veil
          col *= max(0.25, 1.0 + uExposurePulse);
          vec3 deepVeil = vec3(0.014, 0.022, 0.052) * (1.0 + 0.25 * max(0.0, 1.0 - dist * 1.4));
          col = mix(col, deepVeil, clamp(uVeilAlpha, 0.0, 0.88));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    transitionPass.enabled = false;
    // Insert strictly before OutputPass so ACESFilmic tone mapping + sRGB happen once on the result
    const insertIdx = Math.max(0, composer.passes.length - 1);
    composer.passes.splice(insertIdx, 0, transitionPass);

    origComposerRender = composer.render.bind(composer);
    composer.render = (deltaTime?: number) => {
      let wasActive = false;
      if (transitionPass) {
        const opt = getSharedOpticalTransition();
        wasActive =
          opt.radialStrength > 0.002 ||
          opt.veilAlpha > 0.002 ||
          Math.abs(opt.exposurePulse) > 0.002;
        transitionPass.enabled = wasActive;
        if (wasActive) {
          transitionPass.uniforms.uRadialStrength.value = opt.radialStrength;
          transitionPass.uniforms.uExposurePulse.value = opt.exposurePulse;
          transitionPass.uniforms.uVeilAlpha.value = opt.veilAlpha;
          transitionPass.uniforms.uDirection.value = opt.directionSign === 0 ? 1.0 : opt.directionSign;
        }
      }
      origComposerRender!(deltaTime);
      if (wasActive && composer.readBuffer !== composer.renderTarget2) {
        composer.swapBuffers();
      }
    };

    // Tune initial buffers immediately (crucial if app launches straight into 4K preset)
    const initPr = renderer.getPixelRatio();
    compInternal._pixelRatio = initPr;
    compInternal._width = lastCssW;
    compInternal._height = lastCssH;
    ensureAdaptiveTargets(
      composer,
      Math.max(1, Math.floor(lastCssW * initPr)),
      Math.max(1, Math.floor(lastCssH * initPr)),
      desiredMsaa
    );
  }

  // Normalize initial bloom buffer immediately if needed
  if (bloomPass) {
    renderer.getDrawingBufferSize(curDrawSize);
    bloomPass.setSize(curDrawSize.x, curDrawSize.y);
  }

  const disposeFlareStabilizer = installSolarFlareStabilizer(handles);

  return () => {
    disposeFlareStabilizer();
    renderer.setSize = origRendererSetSize;
    renderer.setPixelRatio = origRendererSetPixelRatio;
    if (bloomPass && origBloomSetSize) {
      bloomPass.setSize = origBloomSetSize;
    }
    if (composer && origComposerSetSize && origComposerSetPixelRatio && origComposerReset) {
      composer.setSize = origComposerSetSize;
      composer.setPixelRatio = origComposerSetPixelRatio;
      composer.reset = origComposerReset;
      if (origComposerRender) {
        composer.render = origComposerRender;
      }
      if (transitionPass) {
        const idx = composer.passes.indexOf(transitionPass);
        if (idx !== -1) composer.passes.splice(idx, 1);
        transitionPass.dispose?.();
        transitionPass = null;
      }
    }
  };
}

