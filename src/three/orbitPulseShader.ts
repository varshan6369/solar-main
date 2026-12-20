/**
 * Reusable GLSL pulsing dash-offset shader for Keplerian orbit trajectories.
 *
 * Exposes `.color` (THREE.Color) and `.opacity` (number) getter/setter properties
 * mirroring THREE.LineBasicMaterial so existing simulation code remains drop-in compatible.
 */
import * as THREE from 'three';

export interface KeplerianOrbitMaterial extends THREE.ShaderMaterial {
  color: THREE.Color;
  opacity: number;
  uniforms: {
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
    uFade: { value: number };
    uTime: { value: number };
    uDashCount: { value: number };
    uDutyCycle: { value: number };
    uFlowSpeed: { value: number };
    uPulseSpeed: { value: number };
    uEmphasis: { value: number };
    uPhaseOffset: { value: number };
    uDepthFade: { value: number };
    uBodyArc: { value: number };
  };
}

export interface KeplerianOrbitMaterialOptions {
  color: THREE.Color | string | number;
  opacity?: number;
  fade?: number;
  dashCount?: number;
  dutyCycle?: number;
  flowSpeed?: number;
  pulseSpeed?: number;
  phaseOffset?: number;
  depthFade?: number;
  depthWrite?: boolean;
  bodyArc?: number;
}

/**
 * Computes normalized cumulative arc-length `[0..1)` along a BufferGeometry's
 * `position` attribute (closing the loop back to vertex 0) and writes it to `aArc`.
 * Non-finite coordinates are safely treated as zero-length segments so NaN never propagates.
 */
export function attachOrbitArcLengthAttribute(
  geometry: THREE.BufferGeometry,
  closed = true
): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return;

  const n = posAttr.count;
  const arc = new Float32Array(n);
  let total = 0;

  for (let i = 1; i < n; i++) {
    const dx = posAttr.getX(i) - posAttr.getX(i - 1);
    const dy = posAttr.getY(i) - posAttr.getY(i - 1);
    const dz = posAttr.getZ(i) - posAttr.getZ(i - 1);
    const seg = Math.hypot(dx, dy, dz);
    if (Number.isFinite(seg) && seg > 0) {
      total += seg;
    }
    arc[i] = total;
  }

  if (closed && n > 2) {
    const dx = posAttr.getX(0) - posAttr.getX(n - 1);
    const dy = posAttr.getY(0) - posAttr.getY(n - 1);
    const dz = posAttr.getZ(0) - posAttr.getZ(n - 1);
    const seg = Math.hypot(dx, dy, dz);
    if (Number.isFinite(seg) && seg > 0) {
      total += seg;
    }
  }

  const invTotal = Number.isFinite(total) && total > 1e-6 ? 1 / total : 0;
  for (let i = 0; i < n; i++) {
    const norm = arc[i] * invTotal;
    arc[i] = Number.isFinite(norm) ? Math.min(Math.max(norm, 0), 0.999999) : 0;
  }

  const existing = geometry.getAttribute('aArc') as THREE.BufferAttribute | undefined;
  if (existing && existing.count === n) {
    existing.copyArray(arc);
    existing.needsUpdate = true;
  } else {
    geometry.setAttribute('aArc', new THREE.BufferAttribute(arc, 1));
  }
}

export function createKeplerianOrbitMaterial(
  opts: KeplerianOrbitMaterialOptions
): KeplerianOrbitMaterial {
  const colorVal = opts.color instanceof THREE.Color ? opts.color.clone() : new THREE.Color(opts.color);
  const initialOpacity = opts.opacity ?? 0.38;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: opts.depthWrite ?? false,
    // NormalBlending avoids white-hot HDR pileups and flickering where orbits cross
    blending: THREE.NormalBlending,
    uniforms: {
      uColor: { value: colorVal },
      uOpacity: { value: initialOpacity },
      uFade: { value: opts.fade ?? 1.0 },
      uTime: { value: 0 },
      uDashCount: { value: opts.dashCount ?? 42 },
      uDutyCycle: { value: opts.dutyCycle ?? 0.56 },
      uFlowSpeed: { value: opts.flowSpeed ?? 0.045 },
      uPulseSpeed: { value: opts.pulseSpeed ?? 0.09 },
      uEmphasis: { value: 0 },
      uPhaseOffset: { value: opts.phaseOffset ?? 0 },
      uDepthFade: { value: opts.depthFade ?? 0.34 },
      uBodyArc: { value: opts.bodyArc ?? -1 },
    },
    vertexShader: /* glsl */ `
      attribute float aArc;
      varying vec2 vArcVec;
      varying float vViewDist;
      const float TAU = 6.28318530718;
      void main() {
        // Embed normalized arc [0..1) on the unit circle so closed LineLoop wraparound
        // (0.99 -> 0.0) interpolates across a tiny chord instead of sweeping backwards.
        float ang = TAU * aArc;
        vArcVec = vec2(cos(ang), sin(ang));
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFade;
      uniform float uTime;
      uniform float uDashCount;
      uniform float uDutyCycle;
      uniform float uFlowSpeed;
      uniform float uPulseSpeed;
      uniform float uEmphasis;
      uniform float uPhaseOffset;
      uniform float uDepthFade;
      uniform float uBodyArc;

      varying vec2 vArcVec;
      varying float vViewDist;

      const float TAU = 6.28318530718;

      void main() {
        if (uFade <= 0.004 || uOpacity <= 0.004) discard;

        // Recover seam-free continuous phase in [0..1)
        float rawPhase = atan(vArcVec.y, vArcVec.x) / TAU;
        float vArc = rawPhase < 0.0 ? rawPhase + 1.0 : rawPhase;

        // Observatory ephemeris track: crisp base + silky prograde flowing pulse + trailing wake
        float baseTrack = mix(0.40, 0.64, uEmphasis);
        float wake = 0.0;
        float headHighlight = 0.0;

        // Smooth prograde primary flow wave gliding around the loop
        float flowCoord = fract(vArc - uTime * uFlowSpeed + uPhaseOffset);
        float flowPulse = pow(0.5 + 0.5 * cos(TAU * flowCoord), 3.2) * 0.54;
        // Secondary harmonic glint for perceptible orbital rhythm at low sim speeds
        float fineWave = pow(0.5 + 0.5 * cos(TAU * (vArc * 3.0 - uTime * uPulseSpeed * 1.15 + uPhaseOffset * 1.7)), 6.0) * 0.30;

        if (uBodyArc >= 0.0) {
          // Distance trailing behind the live orbiting body (0 right behind -> 1 just ahead)
          float behind = fract(uBodyArc - vArc);
          // Smooth exponential trailing wake across ~230° of the past trajectory
          wake = exp(-behind * 3.2) * (1.0 - smoothstep(0.64, 0.94, behind));
          // Crisp highlight right behind the live osculating body position
          headHighlight = exp(-behind * 28.0) * (0.48 + 0.36 * uEmphasis);
        } else {
          wake = flowPulse * 0.72;
        }

        // Gentle distance attenuation across outer ellipses so far arcs stay balanced
        float depthScale = 1.0 - uDepthFade * 0.58 * smoothstep(140.0, 900.0, vViewDist);

        float alpha = uOpacity * uFade * (
          baseTrack
          + wake * (0.58 + 0.34 * uEmphasis)
          + flowPulse * 0.52
          + fineWave * 0.62
          + headHighlight * 0.48
        ) * depthScale;

        alpha = clamp(alpha, 0.0, 0.88);
        if (alpha <= 0.004) discard;

        // Slightly brighten flowing crests & trailing head while staying strictly below bloom threshold (1.08)
        float crestMix = clamp(headHighlight * 0.55 + wake * 0.18 + flowPulse * 0.22 + fineWave * 0.26 + uEmphasis * 0.10, 0.0, 0.68);
        vec3 baseTint = mix(uColor, vec3(0.92, 0.96, 1.0), crestMix);
        float lumGain = 0.86 + wake * 0.14 + flowPulse * 0.14 + fineWave * 0.10 + headHighlight * 0.16;
        vec3 outColor = clamp(baseTint * lumGain, vec3(0.0), vec3(0.92));

        gl_FragColor = vec4(outColor, alpha);
      }
    `,
  }) as KeplerianOrbitMaterial;

  // Expose drop-in `.color` and `.opacity` accessors compatible with LineBasicMaterial consumers
  Object.defineProperty(mat, 'color', {
    get() {
      return mat.uniforms.uColor.value;
    },
    set(val: THREE.Color) {
      mat.uniforms.uColor.value.copy(val);
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(mat, 'opacity', {
    get() {
      return mat.uniforms.uOpacity.value;
    },
    set(val: number) {
      mat.uniforms.uOpacity.value = val;
    },
    enumerable: true,
    configurable: true,
  });

  return mat;
}

export function isKeplerianOrbitMaterial(
  mat: THREE.Material | undefined | null
): mat is KeplerianOrbitMaterial {
  return Boolean(mat && mat instanceof THREE.ShaderMaterial && 'uDashCount' in mat.uniforms);
}

/**
 * Updates animated uniforms on a Keplerian orbit material without allocations.
 */
export function updateKeplerianOrbitPulse(
  mat: THREE.Material | undefined | null,
  time: number,
  emphasis: number,
  reducedMotion = false,
  bodyArc?: number
): void {
  if (!isKeplerianOrbitMaterial(mat)) return;
  mat.uniforms.uTime.value = reducedMotion ? 0 : time;
  mat.uniforms.uEmphasis.value = THREE.MathUtils.clamp(emphasis, 0, 1);
  if (typeof bodyArc === 'number' && Number.isFinite(bodyArc)) {
    mat.uniforms.uBodyArc.value = ((bodyArc % 1) + 1) % 1;
  }
}
