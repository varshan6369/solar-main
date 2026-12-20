import * as THREE from 'three';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';
import { createSoftGlowSpriteTexture } from './proceduralTextures';

export interface WarpStreaksAssembly {
  warpStreaks: THREE.Points;
  updateWarpStreaks: (
    cameraWorldPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    warpStrength: number,
    ambientTime: number,
    pixelRatio: number
  ) => void;
}

export interface Ton618Assembly {
  root: THREE.Group;
  coreGroup: THREE.Group;
  hitProxy: THREE.Mesh;
  intergalacticBridge: THREE.Group;
  warpStreaks: THREE.Points;
  updateTon618: (
    dtSim: number,
    ambientTime: number,
    themeIntensity: number,
    pixelRatio: number,
    cameraWorldPos: THREE.Vector3,
    warpBoost: number
  ) => void;
  updateWarpStreaks: (
    cameraWorldPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    warpStrength: number,
    ambientTime: number,
    pixelRatio: number
  ) => void;
}

const _localCam = new THREE.Vector3();
const _diskUp = new THREE.Vector3(0, 1, 0);
const _billUp = new THREE.Vector3();
const _streakBase = new THREE.Vector3();

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Shared GLSL Accretion Plasma & Special-Relativistic Doppler Beaming kernel
 * used synchronously by BOTH the flat equatorial RingGeometry disk AND the
 * analytical Schwarzschild/Kerr gravitational lensing rear-arch projection.
 */
const GLSL_TON618_DISK_KERNEL = /* glsl */ `
vec4 evalAccretionDisk(vec3 diskPt, float time, vec3 camLocal, float spectrumShift, float isLensed) {
  float r = length(diskPt.xz);
  float rInner = 4.42;
  float rOuter = 35.8;
  float t = clamp((r - rInner) / (rOuter - rInner), 0.0, 1.0);
  if (r < rInner || r > rOuter) return vec4(0.0);

  // Differential Keplerian orbital shear
  float angle = atan(diskPt.z, diskPt.x);
  float omega = 2.05 / pow(max(0.18, t + 0.14), 1.35);
  float sheared = angle - time * omega * 0.55;

  // 3D Simplex Noise MRI turbulent spiral filaments
  vec3 pA = vec3(cos(sheared) * (1.4 + r * 0.16), r * 0.28 - time * 0.28, sin(sheared) * (1.4 + r * 0.16));
  float spiralA = 0.5 + 0.5 * fbm3(pA);
  float spiralB = 0.5 + 0.5 * snoise(pA * 2.2 + vec3(0.0, time * 0.38, 0.0));
  float broadBands = 0.72 + 0.28 * sin(r * 0.92 - spiralA * 3.2 + time * 1.45);

  float innerMelt = smoothstep(rInner, rInner + 0.85, r);
  float outerMelt = pow(1.0 - t, 1.48);
  float plasma = innerMelt * outerMelt * (0.44 + 0.72 * spiralA * 0.65 + 0.48 * spiralB) * broadBands;

  // Special-Relativistic Doppler Beaming: D = 1 / (gamma * (1 - beta * cos(theta))), flux ~ D^3.4
  vec3 tanVel = normalize(vec3(-diskPt.z, 0.0, diskPt.x));
  vec3 toCam = normalize(camLocal - diskPt);
  float beta = 0.58 * (1.0 - t * 0.68);
  float gamma = inversesqrt(max(0.10, 1.0 - beta * beta));
  float cosTheta = clamp(dot(tanVel, toCam), -1.0, 1.0);
  float dopplerD = 1.0 / (gamma * (1.0 - beta * cosTheta));
  float boost = clamp(pow(dopplerD, 3.4), 0.12, 5.2);

  // Blackbody thermal & relativistic Planck color ramp
  vec3 iscoHot = vec3(0.86, 0.97, 1.0);
  vec3 midCyan = vec3(0.32, 0.80, 1.0);
  vec3 goldPlasma = vec3(1.0, 0.78, 0.28);
  vec3 crimsonOuter = vec3(0.92, 0.22, 0.32);
  vec3 violetEdge = vec3(0.45, 0.16, 0.74);

  vec3 baseCol = mix(iscoHot, midCyan, smoothstep(0.0, 0.16, t));
  baseCol = mix(baseCol, goldPlasma, smoothstep(0.14, 0.45, t));
  baseCol = mix(baseCol, crimsonOuter, smoothstep(0.44, 0.78, t));
  baseCol = mix(baseCol, violetEdge, smoothstep(0.75, 1.0, t));

  float shiftFrac = clamp((dopplerD - 1.0) * 1.25, -1.0, 1.0);
  vec3 blueShifted = mix(baseCol, vec3(0.72, 0.96, 1.0), max(0.0, shiftFrac) * 0.64);
  vec3 redShifted = mix(blueShifted, vec3(0.96, 0.20, 0.07), max(0.0, -shiftFrac) * 0.68);
  vec3 finalCol = mix(redShifted, redShifted.bgr * 1.08, spectrumShift * 0.35);

  float iscoFlare = exp(-pow((r - (rInner + 0.65)) * 1.3, 2.0)) * 0.85 * innerMelt;
  float alpha = (plasma * 0.78 + iscoFlare * 0.34) * (0.42 + 0.58 * boost);
  if (isLensed > 0.5) {
    alpha *= 0.88;
  }
  return vec4(finalCol * (0.72 + boost * 0.48), clamp(alpha, 0.0, 0.94));
}
`;

/**
 * Builds TON 618 Ultramassive Black Hole & Hyperluminous Quasar (~1,300 AU scale):
 *  1. Pure pitch-black Schwarzschild Event Horizon Shadow (`shadowRadius = 4.2`)
 *  2. Unified Flat Equatorial Accretion Disk + Analytical Lensed Rear-Arch Projection
 *     bending the far-side disk over AND under the black hole with severe D^3.4 Doppler beaming
 *  3. Volumetric 3D Simplex Noise Broad-Line Molecular Particle Torus (zero stiff geometry shells)
 *  4. 1,800 Keplerian Accretion Plasma Particles + 1,400 Helical Jet Particles
 *  5. Twin Perpendicular Relativistic Plasma Jets stretching light-years with 3D Simplex Noise
 *  6. Intergalactic Cosmic Bridge + Deep-Field Host Galaxies + Live Warp Speed Streaks
 */
export function createTon618Assembly(ton618WorldPos: THREE.Vector3): Ton618Assembly {
  const root = new THREE.Group();
  root.name = 'ton618-quasar-stage';
  root.position.copy(ton618WorldPos);

  const coreGroup = new THREE.Group();
  coreGroup.name = 'ton618-core-tilt';
  coreGroup.rotation.set(0.16, 0.0, -0.22);
  root.add(coreGroup);

  const shadowRadius = 4.2;

  // =========================================================================
  // 1-3. UNIFIED KERR-INSPIRED GPU GEODESIC RAYMARCHER
  //      Integrates curved null geodesics with Schwarzschild deflection + Kerr
  //      frame-dragging around the singularity, producing the asymmetric D-shaped
  //      event horizon shadow, bent primary & secondary Einstein disk arches,
  //      gravitational redshift, and D^3.4 Doppler-beamed HDR photon ring.
  // =========================================================================
  const kerrBoundRadius = 39.0;
  const kerrMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uLocalCamPos: { value: new THREE.Vector3(0, 12, 50) },
      uSpectrumShift: { value: 0.0 },
      uWarpBoost: { value: 0.0 },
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
      uniform float uSpectrumShift;
      uniform float uWarpBoost;
      varying vec3 vLocalPos;

      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_TON618_DISK_KERNEL}

      void main() {
        const float R_BOUND = 39.0;
        const float R_HORIZON = 2.95;

        vec3 ro = uLocalCamPos;
        vec3 rd = normalize(vLocalPos - uLocalCamPos);

        float b = dot(ro, rd);
        float c = dot(ro, ro) - R_BOUND * R_BOUND;
        float disc = b * b - c;
        if (disc <= 0.0) discard;

        float sqrtDisc = sqrt(disc);
        float tStart = max(0.0, -b - sqrtDisc);
        float tEnd = -b + sqrtDisc;
        if (tEnd <= tStart) discard;

        vec3 pos = ro + rd * tStart;
        vec3 vel = rd;
        float minR = length(pos);
        vec3 minPos = pos;

        vec3 accumCol = vec3(0.0);
        float trans = 1.0;
        bool captured = false;
        int crossings = 0;

        for (int i = 0; i < 46; i++) {
          float r = length(pos);
          if (r < minR) {
            minR = r;
            minPos = pos;
          }
          if (r < R_HORIZON) {
            captured = true;
            break;
          }
          if (r > R_BOUND + 0.5 && dot(pos, vel) > 0.0) {
            break;
          }
          if (trans < 0.02) {
            break;
          }

          float stepSize = clamp(0.28 * (r - 2.2), 0.16, 2.15);

          vec3 h = cross(pos, vel);
          float h2 = dot(h, h);
          float rInv = 1.0 / max(r, 1.8);
          float rInv5 = rInv * rInv * rInv * rInv * rInv;
          vec3 grav = -1.5 * R_HORIZON * h2 * pos * rInv5;
          vec3 drag = vec3(-pos.z, 0.0, pos.x) * (1.45 / pow(max(r, 2.2), 3.4));
          vec3 accel = grav + drag;

          vec3 nextVel = normalize(vel + accel * stepSize);
          vec3 nextPos = pos + nextVel * stepSize;

          if ((pos.y > 0.0 && nextPos.y <= 0.0) || (pos.y < 0.0 && nextPos.y >= 0.0)) {
            float frac = clamp(abs(pos.y) / max(1e-5, abs(pos.y - nextPos.y)), 0.0, 1.0);
            vec3 crossPt = mix(pos, nextPos, frac);
            crossPt.y = 0.0;
            vec4 dCol = evalAccretionDisk(crossPt, uTime, uLocalCamPos, uSpectrumShift, crossings > 0 ? 1.0 : 0.0);
            if (dCol.a > 0.002) {
              float gravRedshift = sqrt(max(0.22, 1.0 - R_HORIZON / max(3.1, length(crossPt))));
              vec3 hdrDisk = dCol.rgb * gravRedshift * 1.35 * uIntensity;
              accumCol += trans * hdrDisk * dCol.a;
              trans *= (1.0 - dCol.a * 0.86);
              crossings += 1;
            }
          }

          pos = nextPos;
          vel = nextVel;
        }

        float photonRing = 0.0;
        float halo = 0.0;
        if (!captured) {
          float photonDist = abs(minR - 4.08);
          photonRing = exp(-photonDist * 6.5) * 1.45;

          vec3 pTan = normalize(vec3(-minPos.z, 0.0, minPos.x) + vec3(1e-4, 0.0, 0.0));
          vec3 pToCam = normalize(uLocalCamPos - minPos);
          float pCos = clamp(dot(pTan, pToCam), -1.0, 1.0);
          float pDoppler = 1.0 / (1.12 * (1.0 - 0.44 * pCos));
          float pBoost = clamp(pow(pDoppler, 2.6), 0.28, 2.9);

          vec3 photonCol = mix(vec3(0.45, 0.88, 1.0), vec3(1.0, 0.95, 0.86), clamp(photonRing * 0.65, 0.0, 1.0));
          photonCol = mix(photonCol, vec3(0.98, 0.30, 0.12), clamp((1.0 - pDoppler) * 0.55, 0.0, 0.55));
          halo = exp(-max(0.0, minR - 4.1) * 0.24) * 0.14 * uIntensity * (1.0 + uWarpBoost * 0.28);

          accumCol += trans * (
            photonCol * photonRing * (0.55 + 0.45 * pBoost) * (1.12 + 0.35 * uWarpBoost) * uIntensity +
            vec3(0.32, 0.68, 1.0) * halo
          );
        }

        float alpha = captured
          ? 1.0
          : clamp(1.0 - trans + photonRing * 0.52 + halo * 0.65, 0.0, 1.0);

        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(accumCol / max(alpha, 1e-4), alpha);
      }
    `,
  });

  const kerrSphere = new THREE.Mesh(
    new THREE.SphereGeometry(kerrBoundRadius, 44, 32),
    kerrMat
  );
  kerrSphere.renderOrder = 1;
  coreGroup.add(kerrSphere);

  // Depth-only Event Horizon occluder rendered AFTER kerrSphere so foreground accretion
  // and jet particles pass depth test while rear particles behind the shadow are occluded.
  const horizonDepthOccluder = new THREE.Mesh(
    new THREE.SphereGeometry(shadowRadius * 0.92, 32, 32),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true })
  );
  horizonDepthOccluder.renderOrder = 2;
  coreGroup.add(horizonDepthOccluder);

  // =========================================================================
  // 4. VOLUMETRIC MOLECULAR DUST TORUS PARTICLES (Zero Stiff Torus Edge)
  // =========================================================================
  const torusPCount = 900;
  const torusPos = new Float32Array(torusPCount * 3);
  const torusCol = new Float32Array(torusPCount * 3);
  const tmpCol = new THREE.Color();
  for (let i = 0; i < torusPCount; i++) {
    const a = hash1(i * 1.91) * Math.PI * 2;
    const rad = 24.5 + (hash1(i * 3.73) - 0.5) * 10.5;
    const y = (hash1(i * 5.29) - 0.5) * (2.6 + (rad - 19) * 0.42);
    torusPos[i * 3] = Math.cos(a) * rad;
    torusPos[i * 3 + 1] = y;
    torusPos[i * 3 + 2] = Math.sin(a) * rad;
    const warm = hash1(i * 7.11);
    tmpCol.setRGB(0.55 + warm * 0.42, 0.16 + warm * 0.24, 0.68 - warm * 0.44);
    torusCol[i * 3] = tmpCol.r;
    torusCol[i * 3 + 1] = tmpCol.g;
    torusCol[i * 3 + 2] = tmpCol.b;
  }
  const torusGeo = new THREE.BufferGeometry();
  torusGeo.setAttribute('position', new THREE.BufferAttribute(torusPos, 3));
  torusGeo.setAttribute('color', new THREE.BufferAttribute(torusCol, 3));
  const softTorusTex = createSoftGlowSpriteTexture(64, 1.6);
  const torusPoints = new THREE.Points(
    torusGeo,
    new THREE.PointsMaterial({
      size: 4.8,
      map: softTorusTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  torusPoints.frustumCulled = false;
  torusPoints.renderOrder = 3;
  coreGroup.add(torusPoints);

  // =========================================================================
  // 5. 1,800 ORBITING RELATIVISTIC ACCRETION PLASMA PARTICLES
  // =========================================================================
  const diskParticleCount = 1800;
  const dpDummy = new Float32Array(diskParticleCount * 3);
  const dpRadius = new Float32Array(diskParticleCount);
  const dpAngle = new Float32Array(diskParticleCount);
  const dpHeight = new Float32Array(diskParticleCount);
  const dpSpeed = new Float32Array(diskParticleCount);
  const dpColor = new Float32Array(diskParticleCount * 3);

  for (let i = 0; i < diskParticleCount; i++) {
    const t = Math.pow(hash1(i * 1.37), 1.45);
    const r = 4.8 + t * 30.5;
    dpRadius[i] = r;
    dpAngle[i] = hash1(i * 2.91 + 7.1) * Math.PI * 2;
    dpHeight[i] = (hash1(i * 4.13 + 2.3) - 0.5) * (0.28 + t * 2.4);
    dpSpeed[i] = 4.9 / Math.pow(r * 0.22, 1.35);

    if (t < 0.22) {
      tmpCol.setRGB(0.76, 0.96, 1.0);
    } else if (t < 0.55) {
      tmpCol.setRGB(1.0, 0.82, 0.36);
    } else {
      tmpCol.setRGB(0.95, 0.32, 0.48);
    }
    dpColor[i * 3] = tmpCol.r;
    dpColor[i * 3 + 1] = tmpCol.g;
    dpColor[i * 3 + 2] = tmpCol.b;
  }

  const dpGeo = new THREE.BufferGeometry();
  dpGeo.setAttribute('position', new THREE.BufferAttribute(dpDummy, 3));
  dpGeo.setAttribute('aRadius', new THREE.BufferAttribute(dpRadius, 1));
  dpGeo.setAttribute('aAngle', new THREE.BufferAttribute(dpAngle, 1));
  dpGeo.setAttribute('aHeight', new THREE.BufferAttribute(dpHeight, 1));
  dpGeo.setAttribute('aSpeed', new THREE.BufferAttribute(dpSpeed, 1));
  dpGeo.setAttribute('aColor', new THREE.BufferAttribute(dpColor, 3));

  const dpMat = new THREE.ShaderMaterial({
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
        gl_PointSize = clamp((14.0 + 180.0 / max(10.0, aRadius)) * uPixelRatio / max(1.0, -mvPos.z * 0.045), 1.4, 9.0);
        vColor = aColor;
        vAlpha = 0.52 + 0.36 * sin(uTime * 3.0 + aAngle * 4.0);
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
        gl_FragColor = vec4(vColor, soft * vAlpha * 0.72 * uIntensity);
      }
    `,
  });
  const diskParticles = new THREE.Points(dpGeo, dpMat);
  diskParticles.frustumCulled = false;
  diskParticles.renderOrder = 3;
  coreGroup.add(diskParticles);

  // =========================================================================
  // 6. TWIN PERPENDICULAR RELATIVISTIC PLASMA JETS (Light-Year Scale)
  //    Driven by animated 3D Simplex Noise volumetric columns + 1,400 swirling particles
  // =========================================================================
  function createJetMaterial(isInnerCore: boolean): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1.0 },
        uWarpBoost: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vUv = uv;
          vLocalPos = position;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalDir = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform float uWarpBoost;
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;

        ${GLSL_SIMPLEX_NOISE_3D}

        void main() {
          float along = clamp(vUv.y, 0.0, 1.0);
          float fadeBase = smoothstep(0.0, 0.075, along);
          float fadeTip = pow(1.0 - along, ${isInnerCore ? '1.22' : '1.68'});
          float edgeSoft = pow(abs(dot(normalize(vNormalDir), normalize(vViewDir))), ${isInnerCore ? '1.38' : '2.25'});

          // Swirl coordinate twist along helical Poynting-flux jet magnetic field
          float twist = along * 11.0 - uTime * 2.4;
          float ct = cos(twist);
          float st = sin(twist);
          vec3 twistedPos = vec3(
            vLocalPos.x * ct - vLocalPos.z * st,
            vLocalPos.y * 0.14 - uTime * 5.8,
            vLocalPos.x * st + vLocalPos.z * ct
          );

          float plasmaFbm = 0.5 + 0.5 * fbm3(twistedPos * 0.42);
          float shockKnots = 0.64 + 0.36 * sin(along * 28.0 - uTime * 9.5 + plasmaFbm * 3.5);

          vec3 coreCol = vec3(0.86, 0.97, 1.0);
          vec3 midCol = vec3(0.24, 0.72, 1.0);
          vec3 outerCol = vec3(0.66, 0.32, 0.98);
          vec3 col = mix(coreCol, midCol, smoothstep(0.0, 0.32, along));
          col = mix(col, outerCol, smoothstep(0.32, 0.95, along));

          float gain = ${isInnerCore ? '0.68' : '0.28'} * (1.0 + uWarpBoost * 0.45);
          float alpha = fadeBase * fadeTip * edgeSoft * (0.45 + 0.85 * plasmaFbm) * shockKnots * gain * uIntensity;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.86));
        }
      `,
    });
  }

  const jetLen = 135;
  const innerJetMat = createJetMaterial(true);
  const outerJetMat = createJetMaterial(false);

  const innerJetGeo = new THREE.CylinderGeometry(3.8, 0.55, jetLen, 36, 28, true);
  innerJetGeo.translate(0, jetLen * 0.5 + 2.4, 0);
  const outerJetGeo = new THREE.CylinderGeometry(10.5, 1.35, jetLen * 1.12, 36, 28, true);
  outerJetGeo.translate(0, jetLen * 0.56 + 2.2, 0);

  for (const sign of [1, -1]) {
    const jetPole = new THREE.Group();
    if (sign < 0) jetPole.rotation.x = Math.PI;
    const innerMesh = new THREE.Mesh(innerJetGeo, innerJetMat);
    const outerMesh = new THREE.Mesh(outerJetGeo, outerJetMat);
    innerMesh.frustumCulled = false;
    outerMesh.frustumCulled = false;
    innerMesh.renderOrder = 3;
    outerMesh.renderOrder = 3;
    jetPole.add(innerMesh);
    jetPole.add(outerMesh);
    coreGroup.add(jetPole);
  }

  // 1,400 Helical Relativistic Jet Particles streaming light-years along polar axes
  const jetPCount = 1400;
  const jpDummy = new Float32Array(jetPCount * 3);
  const jpSeed = new Float32Array(jetPCount);
  const jpSign = new Float32Array(jetPCount);
  const jpAng = new Float32Array(jetPCount);
  const jpRad = new Float32Array(jetPCount);
  const jpSpd = new Float32Array(jetPCount);

  for (let i = 0; i < jetPCount; i++) {
    jpSeed[i] = hash1(i * 3.17 + 0.9);
    jpSign[i] = i % 2 === 0 ? 1.0 : -1.0;
    jpAng[i] = hash1(i * 5.41 + 1.4) * Math.PI * 2;
    jpRad[i] = 0.22 + Math.sqrt(hash1(i * 2.19 + 8.8));
    jpSpd[i] = 0.38 + hash1(i * 7.73) * 0.54;
  }

  const jpGeo = new THREE.BufferGeometry();
  jpGeo.setAttribute('position', new THREE.BufferAttribute(jpDummy, 3));
  jpGeo.setAttribute('aSeed', new THREE.BufferAttribute(jpSeed, 1));
  jpGeo.setAttribute('aSign', new THREE.BufferAttribute(jpSign, 1));
  jpGeo.setAttribute('aAng', new THREE.BufferAttribute(jpAng, 1));
  jpGeo.setAttribute('aRad', new THREE.BufferAttribute(jpRad, 1));
  jpGeo.setAttribute('aSpd', new THREE.BufferAttribute(jpSpd, 1));

  const jpMat = new THREE.ShaderMaterial({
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
      attribute float aSign;
      attribute float aAng;
      attribute float aRad;
      attribute float aSpd;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vPhase;
      varying float vAlpha;
      void main() {
        float phase = fract(aSeed + uTime * aSpd);
        vPhase = phase;
        float dist = 2.6 + phase * 145.0;
        float spread = (0.42 + phase * 5.8) * aRad;
        float helix = aAng + phase * 13.5 - uTime * 2.4;
        vec3 pos = vec3(cos(helix) * spread, aSign * dist, sin(helix) * spread);
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((13.5 - phase * 6.0) * uPixelRatio / max(1.0, -mvPos.z * 0.045), 1.4, 11.0);
        vAlpha = smoothstep(0.0, 0.08, phase) * pow(1.0 - phase, 1.35);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      varying float vPhase;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 16.0);
        vec3 col = mix(vec3(0.75, 0.95, 1.0), vec3(0.62, 0.36, 1.0), vPhase);
        gl_FragColor = vec4(col, soft * vAlpha * 0.88 * uIntensity);
      }
    `,
  });
  const jetParticles = new THREE.Points(jpGeo, jpMat);
  jetParticles.frustumCulled = false;
  jetParticles.renderOrder = 3;
  coreGroup.add(jetParticles);

  // =========================================================================
  // 7. HIT PROXY & EXTRAGALACTIC HOST GALAXY HALO AROUND TON 618
  // =========================================================================
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(28, 16, 16),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  hitProxy.userData.bodyId = 'ton618';
  coreGroup.add(hitProxy);

  const glowTex = createSoftGlowSpriteTexture(64, 1.6);

  // 8. INTERGALACTIC BRIDGE (kept as lightweight empty group; confetti corridor & filler sprites removed)
  const intergalacticBridge = new THREE.Group();
  intergalacticBridge.name = 'intergalactic-bridge';
  intergalacticBridge.visible = false;

  const { warpStreaks, updateWarpStreaks } = createWarpStreaksAssembly();

  let animTime = 0;

  const updateTon618: Ton618Assembly['updateTon618'] = (
    dtSim,
    ambientTime,
    themeIntensity,
    pixelRatio,
    cameraWorldPos,
    warpBoost
  ) => {
    animTime += dtSim > 0 ? Math.max(0.008, Math.min(0.09, dtSim * 0.65)) : 0;
    const t = animTime + ambientTime * 0.32;

    // Transform camera world position into tilted coreGroup local coordinates
    _localCam.copy(cameraWorldPos);
    coreGroup.worldToLocal(_localCam);

    kerrMat.uniforms.uTime.value = t;
    kerrMat.uniforms.uIntensity.value = themeIntensity;
    kerrMat.uniforms.uLocalCamPos.value.copy(_localCam);
    kerrMat.uniforms.uWarpBoost.value = warpBoost;

    torusPoints.rotation.y = t * 0.08;

    dpMat.uniforms.uTime.value = t;
    dpMat.uniforms.uIntensity.value = themeIntensity;
    dpMat.uniforms.uPixelRatio.value = pixelRatio;

    innerJetMat.uniforms.uTime.value = t;
    innerJetMat.uniforms.uIntensity.value = themeIntensity;
    innerJetMat.uniforms.uWarpBoost.value = warpBoost;

    outerJetMat.uniforms.uTime.value = t;
    outerJetMat.uniforms.uIntensity.value = themeIntensity;
    outerJetMat.uniforms.uWarpBoost.value = warpBoost;

    jpMat.uniforms.uTime.value = t;
    jpMat.uniforms.uIntensity.value = themeIntensity;
    jpMat.uniforms.uPixelRatio.value = pixelRatio;
  };

  return {
    root,
    coreGroup,
    hitProxy,
    intergalacticBridge,
    warpStreaks,
    updateTon618,
    updateWarpStreaks,
  };
}

/**
 * Standalone relativistic warp speed-streak stars used during direct deep-space transits.
 */
export function createWarpStreaksAssembly(): WarpStreaksAssembly {
  const streakCount = 420;
  const streakPos = new Float32Array(streakCount * 3);
  const streakSeed = new Float32Array(streakCount);
  const streakRadial = new Float32Array(streakCount * 2);

  for (let i = 0; i < streakCount; i++) {
    streakSeed[i] = hash1(i * 2.57 + 4.1);
    const a = hash1(i * 6.13) * Math.PI * 2;
    const rad = 4.0 + Math.pow(hash1(i * 3.89), 0.75) * 46.0;
    streakRadial[i * 2] = Math.cos(a) * rad;
    streakRadial[i * 2 + 1] = Math.sin(a) * rad;
  }

  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  streakGeo.setAttribute('aSeed', new THREE.BufferAttribute(streakSeed, 1));
  streakGeo.setAttribute('aRadial', new THREE.BufferAttribute(streakRadial, 2));

  const streakMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCamPos: { value: new THREE.Vector3() },
      uForward: { value: new THREE.Vector3(0, 0, -1) },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uWarpStrength: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aSeed;
      attribute vec2 aRadial;
      uniform vec3 uCamPos;
      uniform vec3 uForward;
      uniform vec3 uRight;
      uniform vec3 uUp;
      uniform float uWarpStrength;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        float zPhase = fract(aSeed - uTime * (1.2 + uWarpStrength * 2.8));
        float dist = 4.0 + zPhase * 125.0;
        vec3 worldPos = uCamPos
          + uForward * dist
          + uRight * aRadial.x
          + uUp * aRadial.y;
        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((4.5 + uWarpStrength * 14.0) * uPixelRatio / max(1.0, -mvPos.z * 0.08), 1.5, 16.0);
        vAlpha = uWarpStrength * smoothstep(0.0, 0.15, zPhase) * (1.0 - zPhase);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 14.0);
        vec3 col = mix(vec3(0.45, 0.85, 1.0), vec3(0.95, 0.72, 1.0), vSeed);
        gl_FragColor = vec4(col, soft * vAlpha * 0.9);
      }
    `,
  });
  const warpStreaks = new THREE.Points(streakGeo, streakMat);
  warpStreaks.frustumCulled = false;
  warpStreaks.visible = false;

  const updateWarpStreaks: WarpStreaksAssembly['updateWarpStreaks'] = (
    cameraWorldPos,
    forwardDir,
    warpStrength,
    ambientTime,
    pixelRatio
  ) => {
    warpStreaks.visible = warpStrength > 0.02;
    if (!warpStreaks.visible) return;

    _streakBase.crossVectors(forwardDir, _diskUp);
    if (_streakBase.lengthSq() < 1e-6) _streakBase.set(1, 0, 0);
    else _streakBase.normalize();
    _billUp.crossVectors(_streakBase, forwardDir).normalize();

    streakMat.uniforms.uCamPos.value.copy(cameraWorldPos);
    streakMat.uniforms.uForward.value.copy(forwardDir);
    streakMat.uniforms.uRight.value.copy(_streakBase);
    streakMat.uniforms.uUp.value.copy(_billUp);
    streakMat.uniforms.uWarpStrength.value = warpStrength;
    streakMat.uniforms.uTime.value = ambientTime;
    streakMat.uniforms.uPixelRatio.value = pixelRatio;
  };

  return { warpStreaks, updateWarpStreaks };
}
