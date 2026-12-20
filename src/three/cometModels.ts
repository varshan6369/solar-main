import * as THREE from 'three';
import {
  computeCometTailActivity,
  computeRadiationPressureUPa,
  HeliocentricState,
  sampleCometOrbitPath,
} from '../astronomy/ephemeris';
import { COMETS_BY_ID } from '../astronomy/planetsData';
import { loadNormalizedGltfParts } from './repoAssets';
import {
  attachOrbitArcLengthAttribute,
  createKeplerianOrbitMaterial,
  KeplerianOrbitMaterial,
  updateKeplerianOrbitPulse,
} from './orbitPulseShader';

export interface CometAssembly {
  root: THREE.Group;
  nucleusMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  selectionGroup: THREE.Group;
  selectionRing: THREE.LineLoop;
  orbitLine: THREE.LineLoop;
  orbitMaterial: KeplerianOrbitMaterial;
  tailPoints: THREE.Points;
  tailPlumeGroup: THREE.Group;
  updateComet: (
    state: HeliocentricState,
    aheadState: HeliocentricState,
    dtSim: number,
    ambientTime: number,
    themeIntensity: number,
    pixelRatio: number,
    orbitsVisible: boolean,
    emphasized: boolean,
    rawDt: number
  ) => void;
}

const _cometPos = new THREE.Vector3();
const _cometAhead = new THREE.Vector3();
const _antiSun = new THREE.Vector3();
const _antiVel = new THREE.Vector3();
const _dustAxis = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

function hash3(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  let accum = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const wx = dx === 0 ? 1 - ux : ux;
        const wy = dy === 0 ? 1 - uy : uy;
        const wz = dz === 0 ? 1 - uz : uz;
        accum += wx * wy * wz * hash3(ix + dx, iy + dy, iz + dz);
      }
    }
  }
  return accum;
}

function createNucleusTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 128;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  const aImg = actx.createImageData(w, h);
  const bImg = bctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const phi = v * Math.PI;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const theta = u * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);

      const n1 = valueNoise3D(nx * 3.2 + 1.4, ny * 3.2 - 0.8, nz * 3.2 + 2.1);
      const n2 = valueNoise3D(nx * 7.5 - 2.2, ny * 7.5 + 1.7, nz * 7.5 - 0.9);
      const n3 = valueNoise3D(nx * 15.0 + 4.0, ny * 15.0, nz * 15.0 + 3.2);
      const ridge = Math.abs(n2 - 0.5) * 2.0;

      // Dark porous carbonaceous crust with bright exposed water-ice vents
      const iceVent = Math.max(0, (n1 * 0.65 + (1 - ridge) * 0.35 - 0.66) * 3.4);
      const crust = 24 + n1 * 34 + n3 * 18;

      const r = Math.min(255, Math.round(crust + iceVent * 155));
      const g = Math.min(255, Math.round(crust * 1.06 + iceVent * 205));
      const b = Math.min(255, Math.round(crust * 1.2 + iceVent * 235));

      const idx = (y * w + x) * 4;
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      const heightByte = Math.max(0, Math.min(255, Math.round((n1 * 0.6 + n2 * 0.3 + n3 * 0.1) * 255)));
      bImg.data[idx] = heightByte;
      bImg.data[idx + 1] = heightByte;
      bImg.data[idx + 2] = heightByte;
      bImg.data[idx + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.anisotropy = Math.min(4, maxAnisotropy);

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.anisotropy = Math.min(4, maxAnisotropy);

  return { albedo, bump };
}

function createSculptedNucleusGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.24, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const len = v.length() || 1;
    const nx = v.x / len;
    const ny = v.y / len;
    const nz = v.z / len;

    // Bilobed peanut elongation + craggy craters
    const lobeStretch = 1.0 + 0.34 * nx * nx - 0.14 * ny * ny;
    const pinch = 1.0 - 0.18 * Math.exp(-nx * nx * 9.0);
    const n1 = valueNoise3D(nx * 2.6 + 2.1, ny * 2.6 - 1.3, nz * 2.6 + 0.7);
    const n2 = valueNoise3D(nx * 6.4 - 0.9, ny * 6.4 + 2.4, nz * 6.4 - 1.8);
    const disp = lobeStretch * pinch * (0.82 + n1 * 0.28 + n2 * 0.12);

    v.multiplyScalar(disp);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createComaShaderMaterial(inner: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: inner ? THREE.FrontSide : THREE.BackSide,
    uniforms: {
      uColorCore: { value: new THREE.Color(inner ? 0xe0f2fe : 0x38bdf8) },
      uColorEdge: { value: new THREE.Color(inner ? 0x38bdf8 : 0x0284c7) },
      uActivity: { value: 0.7 },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalDir = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      uniform float uActivity;
      uniform float uTime;
      uniform float uIntensity;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vNormalDir), normalize(vViewDir)));
        float radial = ${inner ? 'pow(ndv, 1.8)' : 'pow(ndv, 2.5)'};
        float pulse = 0.92 + 0.08 * sin(uTime * 2.6);
        vec3 col = mix(uColorEdge, uColorCore, radial);
        float alpha = radial * (${inner ? '0.62' : '0.38'}) * (0.25 + uActivity * 0.95) * pulse * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}

function createTailConeMaterial(
  colorBaseHex: number,
  colorTipHex: number,
  opacityScale: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColorBase: { value: new THREE.Color(colorBaseHex) },
      uColorTip: { value: new THREE.Color(colorTipHex) },
      uActivity: { value: 0.7 },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uOpacityScale: { value: opacityScale },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalDir = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorBase;
      uniform vec3 uColorTip;
      uniform float uActivity;
      uniform float uTime;
      uniform float uIntensity;
      uniform float uOpacityScale;
      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        float along = clamp(vUv.y, 0.0, 1.0);
        float fadeIn = smoothstep(0.0, 0.18, along);
        float fadeOut = pow(1.0 - along, 2.0);
        float edgeSoft = pow(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 2.35);
        float waveA = sin(vUv.x * 37.699 - uTime * 3.8 + along * 9.0);
        float waveB = cos(vUv.x * 62.8318 + uTime * 2.3 - along * 14.0);
        float streak = 0.80 + 0.14 * waveA + 0.08 * waveB;
        vec3 col = mix(uColorBase, uColorTip, along);
        float alpha = fadeIn * fadeOut * edgeSoft * streak * uOpacityScale * (0.14 + uActivity * 0.86) * uIntensity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
      }
    `,
  });
}

export function createCometAssembly(
  maxAnisotropy: number,
  _isSoftwareGl: boolean,
  initialJd: number
): CometAssembly {
  const spec = COMETS_BY_ID.comet;
  const root = new THREE.Group();
  root.name = 'comet-borealis';

  // 1. Sculpted Icy/Carbonaceous Nucleus
  const { albedo, bump } = createNucleusTextures(maxAnisotropy);
  const nucleusGeo = createSculptedNucleusGeometry();
  const nucleusMat = new THREE.MeshStandardMaterial({
    map: albedo,
    bumpMap: bump,
    bumpScale: 0.035,
    roughness: 0.86,
    metalness: 0.08,
  });
  const nucleusMesh = new THREE.Mesh(nucleusGeo, nucleusMat);
  root.add(nucleusMesh);

  // Hot-swap comet nucleus with real ESA/Rosetta 67P bilobed comet nucleus (/models/67p.glb), falling back to /models/bennu.glb
  void loadNormalizedGltfParts('/models/67p.glb')
    .then((asset) => asset ?? loadNormalizedGltfParts('/models/bennu.glb'))
    .then((asset) => {
      const part = asset?.parts[0];
      if (!part) return;
      const prevGeo = nucleusMesh.geometry;
      const clonedGeo = part.geometry.clone();
      clonedGeo.scale(0.32, 0.25, 0.38);
      nucleusMesh.geometry = clonedGeo;
      if (part.normalMap) {
        nucleusMat.normalMap = part.normalMap;
        nucleusMat.needsUpdate = true;
      }
      prevGeo.dispose();
    })
    .catch(() => {
      // Keep fallback nucleus geometry if GLB decode fails
    });

  // 2. Dual-layer Glowing Coma
  const innerComaMat = createComaShaderMaterial(true);
  const innerComa = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 24), innerComaMat);
  root.add(innerComa);

  const outerComaMat = createComaShaderMaterial(false);
  const outerComa = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 24), outerComaMat);
  root.add(outerComa);

  // 3. Selection Reticle & Hit Proxy
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 16, 16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.userData.bodyId = 'comet';
  root.add(hitProxy);

  const selectionGroup = new THREE.Group();
  const ringPts: THREE.Vector3[] = [];
  const ringR = 0.95;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.cos(a) * ringR, 0, Math.sin(a) * ringR));
  }
  const selectionRing = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(ringPts),
    new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
    })
  );
  selectionGroup.add(selectionRing);
  root.add(selectionGroup);

  // 4. Elliptical Inclined Keplerian Orbit Line (pulsing dash-offset trajectory)
  const orbitPositions = sampleCometOrbitPath('comet', initialJd, 256);
  const orbitGeo = new THREE.BufferGeometry();
  orbitGeo.setAttribute('position', new THREE.BufferAttribute(orbitPositions, 3));
  attachOrbitArcLengthAttribute(orbitGeo, true);
  const orbitMaterial = createKeplerianOrbitMaterial({
    color: new THREE.Color(spec.accentColor),
    opacity: 0.42,
    dashCount: 54,
    dutyCycle: 0.52,
    flowSpeed: 0.055,
    pulseSpeed: 0.12,
    phaseOffset: 0.27,
  });
  const orbitLine = new THREE.LineLoop(orbitGeo, orbitMaterial);
  orbitLine.name = 'comet-orbit';
  orbitLine.visible = false;

  // 5. Volumetric Dual-Tail Plume Sheath (Ion Plasma Plume + Curved Dust Plume)
  // Built in unit height (+Y from 0..1) so scaling Y stretches cleanly from nucleus outward
  const tailPlumeGroup = new THREE.Group();
  tailPlumeGroup.name = 'comet-tail-plume';

  const ionGeo = new THREE.CylinderGeometry(1.15, 0.10, 1, 24, 12, true);
  ionGeo.translate(0, 0.5, 0);
  const ionPlumeMat = createTailConeMaterial(0x7dd3fc, 0x6366f1, 0.28);
  const ionPlumeMesh = new THREE.Mesh(ionGeo, ionPlumeMat);
  ionPlumeMesh.frustumCulled = false;
  tailPlumeGroup.add(ionPlumeMesh);

  const dustGeo = new THREE.CylinderGeometry(2.1, 0.12, 1, 24, 12, true);
  dustGeo.translate(0, 0.5, 0);
  const dustPlumeMat = createTailConeMaterial(0xfef3c7, 0xfbbf24, 0.22);
  const dustPlumeMesh = new THREE.Mesh(dustGeo, dustPlumeMat);
  dustPlumeMesh.frustumCulled = false;
  tailPlumeGroup.add(dustPlumeMesh);

  // 6. Streaming Dual-Tail GPU Particle Emitter (520 particles)
  const particleCount = 520;
  const dummyPos = new Float32Array(particleCount * 3);
  const seeds = new Float32Array(particleCount);
  const streams = new Float32Array(particleCount);
  const radials = new Float32Array(particleCount * 2);
  const speeds = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    seeds[i] = hash3(i * 1.13, 0.7, 3.1);
    streams[i] = i < 230 ? 0.0 : 1.0; // 230 ion plasma particles + 290 dust particles
    const angle = hash3(i * 2.31, 4.9, 1.2) * Math.PI * 2;
    const radius = Math.sqrt(hash3(i * 0.77, 8.3, 5.4));
    radials[i * 2] = Math.cos(angle) * radius;
    radials[i * 2 + 1] = Math.sin(angle) * radius;
    speeds[i] = streams[i] < 0.5 ? 0.44 + hash3(i, 1.7, 9.1) * 0.36 : 0.24 + hash3(i, 6.2, 2.8) * 0.24;
  }

  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
  tailGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  tailGeo.setAttribute('aStream', new THREE.BufferAttribute(streams, 1));
  tailGeo.setAttribute('aRadial', new THREE.BufferAttribute(radials, 2));
  tailGeo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const tailMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCometPos: { value: new THREE.Vector3() },
      uAntiSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uAntiVelDir: { value: new THREE.Vector3(0, 0, 1) },
      uTailLength: { value: 14.0 },
      uActivity: { value: 0.7 },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute float aSeed;
      attribute float aStream;
      attribute vec2 aRadial;
      attribute float aSpeed;
      uniform vec3 uCometPos;
      uniform vec3 uAntiSunDir;
      uniform vec3 uAntiVelDir;
      uniform float uTailLength;
      uniform float uActivity;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vPhase;
      varying float vStream;
      varying float vAlpha;
      void main() {
        float phase = fract(aSeed + uTime * aSpeed);
        vPhase = phase;
        vStream = aStream;

        // Build orthonormal frame perpendicular to anti-solar direction
        vec3 refUp = abs(uAntiSunDir.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 right = normalize(cross(refUp, uAntiSunDir));
        vec3 orthoUp = cross(uAntiSunDir, right);

        // Ion tail shoots straight anti-solar; dust tail curves gradually toward -velocity
        vec3 streamDir = aStream < 0.5
          ? uAntiSunDir
          : normalize(mix(uAntiSunDir, uAntiVelDir, phase * 0.46));

        float tailSpan = aStream < 0.5 ? uTailLength * 1.15 : uTailLength * 0.92;
        float dist = 0.14 + phase * tailSpan;
        float coneSpread = aStream < 0.5
          ? (0.14 + phase * (0.45 + uActivity * 0.65))
          : (0.20 + phase * (0.85 + uActivity * 1.35));

        vec3 worldPos = uCometPos
          + streamDir * dist
          + (right * aRadial.x + orthoUp * aRadial.y) * coneSpread;

        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mvPos;

        float baseSize = aStream < 0.5 ? (11.0 + uActivity * 10.0) : (14.0 + uActivity * 12.0);
        gl_PointSize = clamp(baseSize * (1.0 - phase * 0.5) * uPixelRatio / max(1.0, -mvPos.z * 0.07), 1.4, 10.5);

        float fadeIn = smoothstep(0.0, 0.14, phase);
        float fadeOut = pow(1.0 - phase, 1.5);
        vAlpha = fadeIn * fadeOut * (0.14 + uActivity * 0.78);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      varying float vPhase;
      varying float vStream;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);

        vec3 ionCol = mix(vec3(0.45, 0.86, 1.0), vec3(0.48, 0.54, 0.98), vPhase);
        vec3 dustCol = mix(vec3(1.0, 0.96, 0.82), vec3(0.95, 0.78, 0.45), vPhase);
        vec3 col = vStream < 0.5 ? ionCol : dustCol;

        gl_FragColor = vec4(col, soft * vAlpha * uIntensity);
      }
    `,
  });

  const tailPoints = new THREE.Points(tailGeo, tailMat);
  tailPoints.name = 'comet-tail-particles';
  tailPoints.frustumCulled = false;

  let smoothedActivity = computeCometTailActivity(1.05);

  const updateComet: CometAssembly['updateComet'] = (
    state,
    aheadState,
    dtSim,
    ambientTime,
    themeIntensity,
    pixelRatio,
    orbitsVisible,
    emphasized,
    rawDt
  ) => {
    _cometPos.set(state.sceneX, state.sceneY, state.sceneZ);
    _cometAhead.set(aheadState.sceneX, aheadState.sceneY, aheadState.sceneZ);

    root.position.copy(_cometPos);

    // Tumble icy nucleus slowly as simulation advances
    if (dtSim > 0) {
      nucleusMesh.rotation.y += dtSim * 0.55;
      nucleusMesh.rotation.x += dtSim * 0.24;
    }

    // Distance-driven sublimation activity [0.04, 1.0]
    const targetActivity = computeCometTailActivity(state.distanceAU);
    smoothedActivity = THREE.MathUtils.damp(smoothedActivity, targetActivity, 8, rawDt);

    // Dynamic coma expansion near perihelion
    const comaScale = 0.42 + smoothedActivity * 1.15;
    innerComa.scale.setScalar(comaScale);
    outerComa.scale.setScalar(comaScale * (0.9 + smoothedActivity * 0.35));

    innerComaMat.uniforms.uActivity.value = smoothedActivity;
    innerComaMat.uniforms.uTime.value = ambientTime;
    innerComaMat.uniforms.uIntensity.value = themeIntensity;

    outerComaMat.uniforms.uActivity.value = smoothedActivity;
    outerComaMat.uniforms.uTime.value = ambientTime;
    outerComaMat.uniforms.uIntensity.value = themeIntensity;

    // Anti-solar radial unit vector & anti-velocity tangent unit vector
    _antiSun.copy(_cometPos);
    if (_antiSun.lengthSq() < 1e-6) {
      _antiSun.set(1, 0, 0);
    } else {
      _antiSun.normalize();
    }

    _antiVel.subVectors(_cometPos, _cometAhead);
    if (_antiVel.lengthSq() < 1e-8) {
      _antiVel.copy(_antiSun);
    } else {
      _antiVel.normalize();
    }

    // Solar radiation pressure P_rad = (1 + A) * S(r) / c in micro-Pascals (~4.72 uPa at 1 AU)
    const radPressureUPa = computeRadiationPressureUPa(state.distanceAU, 0.04);
    const srpNorm = Math.min(1.35, Math.sqrt(radPressureUPa / 4.72) * 0.55);

    // Dynamic tail length grows steeply toward perihelion with radiation pressure boost
    const tailLen = (1.6 + Math.pow(smoothedActivity, 1.25) * 25.0) * (0.88 + srpNorm * 0.34);

    // Update volumetric plumes positioned at the comet in solarGroup space
    tailPlumeGroup.position.copy(_cometPos);
    ionPlumeMesh.quaternion.setFromUnitVectors(_upAxis, _antiSun);
    ionPlumeMesh.scale.set(0.55 + smoothedActivity * 0.75, tailLen * 1.05, 0.55 + smoothedActivity * 0.75);

    // Higher radiation pressure sweeps dust grains straighter along the anti-solar vector
    const dustLagBlend = THREE.MathUtils.clamp(0.36 - srpNorm * 0.16, 0.14, 0.36);
    _dustAxis.copy(_antiSun).lerp(_antiVel, dustLagBlend).normalize();
    dustPlumeMesh.quaternion.setFromUnitVectors(_upAxis, _dustAxis);
    dustPlumeMesh.scale.set(0.65 + smoothedActivity * 1.05, tailLen * 0.82, 0.65 + smoothedActivity * 1.05);

    ionPlumeMat.uniforms.uActivity.value = smoothedActivity;
    ionPlumeMat.uniforms.uTime.value = ambientTime;
    ionPlumeMat.uniforms.uIntensity.value = themeIntensity;

    dustPlumeMat.uniforms.uActivity.value = smoothedActivity;
    dustPlumeMat.uniforms.uTime.value = ambientTime;
    dustPlumeMat.uniforms.uIntensity.value = themeIntensity;

    // Update GPU tail particles
    tailMat.uniforms.uCometPos.value.copy(_cometPos);
    tailMat.uniforms.uAntiSunDir.value.copy(_antiSun);
    tailMat.uniforms.uAntiVelDir.value.copy(_antiVel);
    tailMat.uniforms.uTailLength.value = tailLen;
    tailMat.uniforms.uActivity.value = smoothedActivity;
    tailMat.uniforms.uTime.value = ambientTime;
    tailMat.uniforms.uIntensity.value = themeIntensity;
    tailMat.uniforms.uPixelRatio.value = pixelRatio;

    // Selection reticle & elliptical orbit visibility with pulsing dash-offset
    orbitLine.visible = orbitsVisible;
    orbitMaterial.opacity = THREE.MathUtils.damp(
      orbitMaterial.opacity,
      emphasized ? 0.88 : 0.42,
      10,
      rawDt
    );
    updateKeplerianOrbitPulse(orbitMaterial, ambientTime, emphasized ? 1.0 : 0.22);

    const selMat = selectionRing.material as THREE.LineBasicMaterial;
    selMat.opacity = THREE.MathUtils.damp(selMat.opacity, emphasized ? 0.92 : 0.0, 10, rawDt);
    if (selMat.opacity > 0.02) {
      selectionGroup.rotation.y += rawDt * 0.8;
    }
  };

  return {
    root,
    nucleusMesh,
    hitProxy,
    selectionGroup,
    selectionRing,
    orbitLine,
    orbitMaterial,
    tailPoints,
    tailPlumeGroup,
    updateComet,
  };
}
