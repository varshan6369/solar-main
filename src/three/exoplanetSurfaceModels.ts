import * as THREE from 'three';
import { ExoplanetDerivedPhysics } from '../astronomy/exoplanets';
import { loadNormalizedGltfParts, loadNormalizedGltfScene } from './repoAssets';
import { createSoftGlowSpriteTexture } from './proceduralTextures';

let _sharedSoftDotTex: THREE.CanvasTexture | null = null;
function getSharedSoftDotTex(): THREE.CanvasTexture {
  if (!_sharedSoftDotTex) {
    _sharedSoftDotTex = createSoftGlowSpriteTexture(48, 2.4);
  }
  return _sharedSoftDotTex;
}

// ── Deterministic Fast Seeded Noise ──────────────────────────────────────────
export function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function smoothNoise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2(x: number, z: number, seed: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise2(x * freq, z * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return value / norm;
}

export function ridged2(x: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = smoothNoise2(x * freq, z * freq, seed + i * 131);
    const r = 1 - Math.abs(n * 2 - 1);
    value += amp * r * r;
    norm += amp;
    amp *= 0.48;
    freq *= 2.12;
  }
  return value / norm;
}

export function sampleTerrainHeight(x: number, z: number, phys: ExoplanetDerivedPhysics): number {
  const s = phys.seed & 0xffff;
  const dist = Math.hypot(x, z);
  const clearFactor = THREE.MathUtils.smoothstep(dist, 6, 24);
  const ridgeRing =
    THREE.MathUtils.smoothstep(dist, 26, 74) * (1 - THREE.MathUtils.smoothstep(dist, 128, 198));
  const detail = (smoothNoise2(x * 0.24, z * 0.24, s + 409) - 0.5) * 0.35 * clearFactor;

  if (phys.biome === 'lava-world') {
    const base = fbm2(x * 0.032, z * 0.032, s, 4);
    const crag = ridged2(x * 0.048, z * 0.048, s + 50, 4);
    const h =
      (base * 6.4 + crag * 18.5 * ridgeRing) * clearFactor -
      2.2 * (1 - Math.min(1, crag * 1.4)) +
      detail;
    return dist < 13 ? Math.max(0.85, h * 0.28 + 1.15) : h;
  }
  if (phys.biome === 'ocean-hycean') {
    const shelf = fbm2(x * 0.025, z * 0.025, s, 5);
    const peak = ridged2(x * 0.042, z * 0.042, s + 21, 3);
    const h = (shelf - 0.56) * 21 + peak * 11 * ridgeRing + detail;
    const landingPad = Math.exp(-(dist * dist) / 310) * 3.85;
    return h * clearFactor + landingPad * (1 - clearFactor * 0.62);
  }
  if (phys.biome === 'ice-world') {
    const sheet = fbm2(x * 0.026, z * 0.026, s, 4);
    const spires = ridged2(x * 0.055, z * 0.055, s + 77, 4);
    const terrace = Math.floor(spires * 5) / 5 * 0.25 + spires * 0.75;
    return (sheet * 4.5 + terrace * 19 * ridgeRing) * clearFactor + detail * 0.7;
  }
  if (phys.biome === 'desert-rocky') {
    const dunes = Math.sin(x * 0.085 + fbm2(x * 0.03, z * 0.03, s, 3) * 4.8) * 1.85;
    const mesa = Math.min(1, Math.max(0, (fbm2(x * 0.022, z * 0.022, s + 33, 4) - 0.44) * 2.85));
    const stepped = Math.floor(mesa * 4) / 4 * 0.48 + mesa * 0.52;
    return (dunes + stepped * 20 * ridgeRing) * clearFactor + detail * 0.6;
  }
  // temperate-rocky
  const hills = fbm2(x * 0.028, z * 0.028, s, 5);
  const mtns = ridged2(x * 0.038, z * 0.038, s + 99, 4);
  const h = (hills - 0.35) * 11.5 + mtns * 21 * ridgeRing + detail;
  return dist < 14 ? Math.max(0.45, h * clearFactor + 0.7) : h * clearFactor + 0.45;
}

export function sampleTerrainNormal(
  x: number,
  z: number,
  phys: ExoplanetDerivedPhysics,
  out: THREE.Vector3
): THREE.Vector3 {
  const eps = 0.6;
  const hL = sampleTerrainHeight(x - eps, z, phys);
  const hR = sampleTerrainHeight(x + eps, z, phys);
  const hD = sampleTerrainHeight(x, z - eps, phys);
  const hU = sampleTerrainHeight(x, z + eps, phys);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

/**
 * Generates seamless procedural tileable micro-detail bump & roughness maps
 * for close-up planetary regolith, fractured ice, volcanic basalt, or wind-rippled sand.
 */
export function buildSurfaceDetailTextures(
  phys: ExoplanetDerivedPhysics,
  maxAnisotropy: number
): { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const s = (phys.seed & 0xffff) + 701;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let py = 0; py < size; py++) {
    const v = py / size;
    const ay = v * Math.PI * 2;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const ax = u * Math.PI * 2;
      // Seamless torus sampling via trig mapping
      const nx = Math.cos(ax) * 2.2 + 5;
      const nz = Math.sin(ax) * 2.2 + Math.cos(ay) * 2.2 + 5;
      const fine = fbm2(nx * 2.1, nz * 2.1 + Math.sin(ay) * 2.1, s, 4);
      const grain = hash2(px, py, s + 31) * 0.18;

      let heightVal = fine * 0.82 + grain;
      let roughVal = 0.78 + (1 - fine) * 0.18;

      if (phys.biome === 'desert-rocky') {
        const ripple = Math.sin(u * Math.PI * 24 + fine * 3.2) * 0.5 + 0.5;
        heightVal = ripple * 0.58 + fine * 0.28 + grain * 0.6;
        roughVal = 0.84 + ripple * 0.12;
      } else if (phys.biome === 'ice-world') {
        const crack = Math.abs(fbm2(nx * 3.4, nz * 3.4 + Math.sin(ay) * 3.4, s + 9, 3) * 2 - 1);
        heightVal = THREE.MathUtils.smoothstep(crack, 0.02, 0.25) * 0.75 + grain * 0.35;
        roughVal = crack < 0.08 ? 0.76 : 0.24 + fine * 0.22;
      } else if (phys.biome === 'lava-world') {
        const crag = ridged2(nx * 2.8, nz * 2.8 + Math.sin(ay) * 2.8, s + 17, 3);
        heightVal = crag * 0.78 + grain;
        roughVal = 0.62 + (1 - crag) * 0.34;
      }

      const idx = (py * size + px) * 4;
      const bv = Math.max(0, Math.min(255, Math.round(heightVal * 255)));
      const rv = Math.max(0, Math.min(255, Math.round(roughVal * 255)));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(28, 28);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(28, 28);
  roughnessMap.anisotropy = maxAnisotropy;

  return { bumpMap, roughnessMap };
}

/**
 * Generates an organic displaced fallback rock geometry (before real NASA GLB replaces it).
 */
export function buildDisplacedRockGeometry(seed: number, spiky = false): THREE.BufferGeometry {
  const geo = spiky
    ? new THREE.ConeGeometry(0.95, 3.3, 7, 3)
    : new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = fbm2(x * 1.9 + y * 1.1 + 3, z * 1.9 - y * 0.8 + 7, seed & 0xffff, 3);
    const scale = spiky ? 0.78 + n * 0.44 : 0.68 + n * 0.56;
    const flatten = !spiky && y < 0 ? 0.62 : 1.0;
    pos.setXYZ(i, x * scale, y * scale * flatten, z * scale);
  }
  geo.translate(0, spiky ? 1.1 : 0.36, 0);
  geo.computeVertexNormals();
  return geo;
}

export interface LanderRig {
  group: THREE.Group;
  update: (elapsed: number, dt: number) => void;
}

/**
 * Composite 11-part animated scientific lander with sweeping LIDAR scan cone,
 * tracking parabolic dish, blinking strobe beacon, and contact scorch decal.
 */
export function buildAnimatedLander(phys: ExoplanetDerivedPhysics): LanderRig {
  const group = new THREE.Group();

  const goldFoil = new THREE.MeshStandardMaterial({
    color: '#d8a63c',
    metalness: 0.88,
    roughness: 0.24,
  });
  const titanium = new THREE.MeshStandardMaterial({
    color: '#d2dbe6',
    metalness: 0.78,
    roughness: 0.34,
  });
  const darkCarbon = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.42,
    roughness: 0.68,
  });
  const copper = new THREE.MeshStandardMaterial({
    color: '#b87344',
    metalness: 0.85,
    roughness: 0.3,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: '#0f2847',
    metalness: 0.72,
    roughness: 0.18,
  });
  const beaconMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });

  // Ground scorch / contact shadow pad (polygonOffset prevents Z-fighting)
  const padTexCanvas = document.createElement('canvas');
  padTexCanvas.width = 128;
  padTexCanvas.height = 128;
  const pCtx = padTexCanvas.getContext('2d')!;
  const grad = pCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(6, 8, 12, 0.78)');
  grad.addColorStop(0.5, 'rgba(12, 16, 22, 0.42)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  pCtx.fillStyle = grad;
  pCtx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(padTexCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.06;
  group.add(contactShadow);

  // 1. Engine descent bell underneath bus
  const bellPts = [
    new THREE.Vector2(0.18, 0.65),
    new THREE.Vector2(0.28, 0.42),
    new THREE.Vector2(0.48, 0.0),
  ];
  const bell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 18), darkCarbon);
  bell.position.y = 0.56;
  group.add(bell);

  // 2. Primary octagonal MLI gold descent stage bus
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.38, 0.94, 8), goldFoil);
  bus.position.y = 1.52;
  bus.castShadow = true;
  group.add(bus);

  // 3. Recessed thermal radiator bands
  const radiator = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.33, 0.24, 8), copper);
  radiator.position.y = 1.62;
  group.add(radiator);

  // 4. Upper pressurized avionics collar + science deck
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.12, 0.48, 8), titanium);
  collar.position.y = 2.22;
  collar.castShadow = true;
  group.add(collar);

  // 5. Spherical helium/propellant side tanks
  const tankGeo = new THREE.SphereGeometry(0.26, 14, 12);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tank = new THREE.Mesh(tankGeo, titanium);
    tank.position.set(Math.cos(a) * 1.18, 1.25, Math.sin(a) * 1.18);
    group.add(tank);
  }

  // 6. Rotating LIDAR & weather sensor mast
  const mastPivot = new THREE.Group();
  mastPivot.position.set(0.36, 2.46, 0.2);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 1.18, 8), darkCarbon);
  mast.position.y = 0.58;
  mastPivot.add(mast);

  const sensorHead = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.22), titanium);
  sensorHead.position.y = 1.16;
  mastPivot.add(sensorHead);

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), beaconMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 1.16, 0.13);
  mastPivot.add(lens);

  // Sweeping translucent holographic LIDAR scan cone
  const scanMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#38bdf8') } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float distFade = pow(vUv.y, 1.45);
        float pulse = 0.55 + 0.45 * sin(vUv.y * 28.0 - uTime * 5.0);
        float a = distFade * pulse * 0.22;
        gl_FragColor = vec4(uColor * 1.3, a);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const scanCone = new THREE.Mesh(new THREE.ConeGeometry(1.75, 8.5, 16, 1, true), scanMat);
  scanCone.rotation.x = -Math.PI * 0.41;
  scanCone.position.set(0, 0.02, 4.1);
  mastPivot.add(scanCone);

  // Top strobe beacon lens
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), beaconMat);
  beacon.position.y = 1.34;
  mastPivot.add(beacon);
  group.add(mastPivot);

  // 7. Animated tracking high-gain parabolic dish
  const dishPivot = new THREE.Group();
  dishPivot.position.set(-0.52, 2.58, -0.22);
  const dishPts = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(0.32, 0.06),
    new THREE.Vector2(0.64, 0.23),
    new THREE.Vector2(0.84, 0.38),
  ];
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 20), titanium);
  dish.rotation.x = 0.72;
  dishPivot.add(dish);
  const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.42, 8), copper);
  feedHorn.position.set(0, 0.2, 0.2);
  feedHorn.rotation.x = 0.72;
  dishPivot.add(feedHorn);
  group.add(dishPivot);

  // 8. Dual articulated solar array wings
  for (const side of [-1, 1]) {
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 6), titanium);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(side * 1.32, 1.82, 0);
    group.add(boom);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.045, 0.72), panelMat);
    wing.position.set(side * 2.38, 1.84, 0);
    wing.rotation.z = side * -0.14;
    wing.castShadow = true;
    group.add(wing);
  }

  // 9. Four shock-strut landing legs with wide articulated footpads
  const strutGeo = new THREE.CylinderGeometry(0.058, 0.048, 1.85, 8);
  const braceGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.15, 6);
  const padGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.09, 12);
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const strut = new THREE.Mesh(strutGeo, titanium);
    strut.position.set(Math.cos(ang) * 1.48, 0.78, Math.sin(ang) * 1.48);
    strut.lookAt(Math.cos(ang) * 0.92, 1.62, Math.sin(ang) * 0.92);
    strut.rotateX(Math.PI / 2);
    group.add(strut);

    const brace = new THREE.Mesh(braceGeo, darkCarbon);
    brace.position.set(Math.cos(ang) * 1.24, 0.96, Math.sin(ang) * 1.24);
    brace.lookAt(Math.cos(ang) * 0.85, 1.25, Math.sin(ang) * 0.85);
    brace.rotateX(Math.PI / 2);
    group.add(brace);

    const pad = new THREE.Mesh(padGeo, darkCarbon);
    pad.position.set(Math.cos(ang) * 1.88, 0.045, Math.sin(ang) * 1.88);
    group.add(pad);
  }

  // Subtle warm work-lamp glow pool on the ground
  const workLight = new THREE.PointLight('#38bdf8', 2.4, 14, 1.8);
  workLight.position.set(0, 1.8, 0.4);
  group.add(workLight);

  const lx = 5.4;
  const lz = -4.8;
  const ly = sampleTerrainHeight(lx, lz, phys);
  group.position.set(lx, phys.liquidHex ? Math.max(0.08, ly) : ly, lz);
  group.rotation.y = -0.65;

  return {
    group,
    update(elapsed: number, _dt: number) {
      mastPivot.rotation.y = Math.sin(elapsed * 0.52) * 1.35;
      dishPivot.rotation.y = Math.sin(elapsed * 0.18) * 0.65 + 0.3;
      dishPivot.rotation.z = Math.cos(elapsed * 0.22) * 0.14;
      scanMat.uniforms.uTime.value = elapsed;
      const pulse = Math.pow(Math.sin(elapsed * 2.8) * 0.5 + 0.5, 4.0);
      beaconMat.color.setRGB(0.22 + pulse * 0.78, 0.74 + pulse * 0.26, 1.0);
      workLight.intensity = 1.6 + pulse * 1.4;
    },
  };
}

export interface RoverRig {
  group: THREE.Group;
  position: THREE.Vector3;
  forward: THREE.Vector3;
  update: (elapsed: number, dt: number) => void;
}

const _roverNorm = new THREE.Vector3();
const _roverUp = new THREE.Vector3(0, 1, 0);
const _roverQuatAlign = new THREE.Quaternion();
const _roverYawQuat = new THREE.Quaternion();

/**
 * Autonomous 6-wheel scientific exploration rover patrolling smoothly around the
 * landing clearing while hugging the true procedural terrain normal and kicking up dust.
 */
export function buildAutonomousRover(phys: ExoplanetDerivedPhysics): RoverRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const whiteChassis = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.42,
    roughness: 0.38,
  });
  const goldFoil = new THREE.MeshStandardMaterial({
    color: '#d4a33b',
    metalness: 0.85,
    roughness: 0.28,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.65,
    roughness: 0.55,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    metalness: 0.55,
    roughness: 0.72,
  });
  const opticMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fef3c7' });

  // Chassis box
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.46, 1.68), whiteChassis);
  chassis.position.y = 0.68;
  chassis.castShadow = true;
  body.add(chassis);

  // Gold belly thermal shield
  const belly = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.16, 1.46), goldFoil);
  belly.position.y = 0.42;
  body.add(belly);

  // Rear RTG nuclear battery pack (angled warm radiator fins)
  const rtg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.72, 8), darkMetal);
  rtg.rotation.x = -0.62;
  rtg.position.set(0, 0.82, -0.92);
  body.add(rtg);

  // Front articulated stereo camera mast
  const camPivot = new THREE.Group();
  camPivot.position.set(0.24, 0.91, 0.52);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.78, 8), whiteChassis);
  mast.position.y = 0.39;
  camPivot.add(mast);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.22), whiteChassis);
  head.position.y = 0.82;
  camPivot.add(head);
  const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 10), opticMat);
  eye.rotation.x = Math.PI / 2;
  eye.position.set(0, 0.82, 0.12);
  camPivot.add(eye);
  body.add(camPivot);

  // Dual forward LED headlamps + point glow
  for (const side of [-0.38, 0.38]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.06), lampMat);
    lamp.position.set(side, 0.68, 0.85);
    body.add(lamp);
  }
  const headLight = new THREE.PointLight('#fef3c7', 2.2, 11, 1.7);
  headLight.position.set(0, 0.72, 1.4);
  body.add(headLight);

  // 6 individually rotating wheels + rocker-bogie side struts
  const wheels: THREE.Mesh[] = [];
  const wGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.19, 14);
  wGeo.rotateZ(Math.PI / 2);
  const zOffsets = [0.68, 0.0, -0.68];
  for (const side of [-0.74, 0.74]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.48), darkMetal);
    bar.position.set(side * 0.88, 0.42, 0);
    body.add(bar);
    for (const zo of zOffsets) {
      const w = new THREE.Mesh(wGeo, wheelMat);
      w.position.set(side, 0.24, zo);
      w.castShadow = true;
      body.add(w);
      wheels.push(w);
    }
  }

  // Trailing dust wake particles behind rear wheels
  const wakeCount = 24;
  const wakePos = new Float32Array(wakeCount * 3);
  const wakeAge = new Float32Array(wakeCount);
  for (let i = 0; i < wakeCount; i++) {
    wakeAge[i] = i / wakeCount;
    wakePos[i * 3 + 1] = -999;
  }
  const wakeGeo = new THREE.BufferGeometry();
  wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3));
  const wakeMat = new THREE.PointsMaterial({
    color: phys.biome === 'ice-world' ? '#e2f2fc' : phys.terrainAccentHex,
    map: getSharedSoftDotTex(),
    size: 0.48,
    transparent: true,
    opacity: 0.35,
    alphaTest: 0.01,
    depthWrite: false,
  });
  const wakePts = new THREE.Points(wakeGeo, wakeMat);
  body.add(wakePts);

  const position = new THREE.Vector3();
  const forward = new THREE.Vector3(0, 0, 1);

  const radiusX = phys.biome === 'ocean-hycean' ? 6.2 : 11.5;
  const radiusZ = phys.biome === 'ocean-hycean' ? 5.6 : 9.4;
  const centerX = phys.biome === 'ocean-hycean' ? -1.5 : -3.5;
  const centerZ = phys.biome === 'ocean-hycean' ? 1.5 : 2.2;

  return {
    group,
    position,
    forward,
    update(elapsed: number, dt: number) {
      const t = elapsed * 0.14;
      const x = centerX + Math.cos(t) * radiusX;
      const z = centerZ + Math.sin(t) * radiusZ * (phys.biome === 'ocean-hycean' ? 1 : Math.cos(t * 0.5) * 0.35 + 0.78);
      const tNext = t + 0.02;
      const nx = centerX + Math.cos(tNext) * radiusX;
      const nz = centerZ + Math.sin(tNext) * radiusZ * (phys.biome === 'ocean-hycean' ? 1 : Math.cos(tNext * 0.5) * 0.35 + 0.78);

      const rawY = sampleTerrainHeight(x, z, phys);
      const y = phys.liquidHex ? Math.max(0.08, rawY) : rawY;
      group.position.set(x, y, z);
      position.set(x, y, z);

      const dx = nx - x;
      const dz = nz - z;
      const yaw = Math.atan2(dx, dz);
      forward.set(dx, 0, dz).normalize();

      sampleTerrainNormal(x, z, phys, _roverNorm);
      _roverQuatAlign.setFromUnitVectors(_roverUp, _roverNorm);
      _roverYawQuat.setFromAxisAngle(_roverUp, yaw);
      group.quaternion.copy(_roverQuatAlign).multiply(_roverYawQuat);

      // Spin all 6 wheels proportional to travel speed
      const speed = Math.hypot(dx, dz) / 0.02;
      for (const w of wheels) {
        w.rotation.x += dt * speed * 0.55;
      }

      // Gently pan stereo mast camera looking around the terrain
      camPivot.rotation.y = Math.sin(elapsed * 0.75) * 0.65;

      // Update local dust wake puff trail
      const pAttr = wakeGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < wakeCount; i++) {
        wakeAge[i] += dt * 0.85;
        if (wakeAge[i] >= 1) {
          wakeAge[i] = 0;
          const side = i % 2 === 0 ? -0.7 : 0.7;
          pAttr.setXYZ(i, side + (Math.random() - 0.5) * 0.16, 0.18, -0.82);
        } else {
          const zOld = pAttr.getZ(i);
          const yOld = pAttr.getY(i);
          pAttr.setXYZ(i, pAttr.getX(i), yOld + dt * 0.42, zOld - dt * 1.45);
        }
      }
      pAttr.needsUpdate = true;
    },
  };
}

/**
 * Animated shimmering magnetospheric aurora curtains high in the sky dome,
 * fading in automatically as the host star dips toward twilight/night.
 */
export function buildAuroraCurtains(phys: ExoplanetDerivedPhysics): {
  group: THREE.Group;
  update: (elapsed: number, starElevationDeg: number) => void;
} {
  const group = new THREE.Group();
  const colA =
    phys.biome === 'lava-world'
      ? new THREE.Color('#ff6a2b')
      : phys.biome === 'desert-rocky'
        ? new THREE.Color('#f59e0b')
        : new THREE.Color('#2dd4bf');
  const colB =
    phys.biome === 'ice-world'
      ? new THREE.Color('#60a5fa')
      : phys.biome === 'lava-world'
        ? new THREE.Color('#e879f9')
        : new THREE.Color('#818cf8');

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.35 },
      uColA: { value: colA },
      uColB: { value: colB },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(uv.x * 12.0 + uTime * 0.45) * 14.0;
        p.z += cos(uv.x * 9.0 - uTime * 0.35) * 12.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColA;
      uniform vec3 uColB;
      varying vec2 vUv;
      void main() {
        float ray = sin(vUv.x * 58.0 + uTime * 1.1) * 0.5 + 0.5;
        float ray2 = sin(vUv.x * 29.0 - uTime * 0.65) * 0.5 + 0.5;
        float vertical = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
        float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        vec3 col = mix(uColA, uColB, pow(vUv.y, 0.85));
        float alpha = vertical * edge * (0.32 + 0.68 * ray * ray2) * uOpacity;
        gl_FragColor = vec4(col * 1.4, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const curvePts = [
    new THREE.Vector3(-190, 95, -240),
    new THREE.Vector3(-75, 118, -210),
    new THREE.Vector3(60, 108, -230),
    new THREE.Vector3(210, 124, -195),
  ];
  const planeGeo = new THREE.PlaneGeometry(390, 68, 64, 4);
  const pos = planeGeo.attributes.position as THREE.BufferAttribute;
  const curve = new THREE.CatmullRomCurve3(curvePts);
  const pt = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + 195) / 390;
    const yOff = pos.getY(i);
    curve.getPoint(THREE.MathUtils.clamp(u, 0, 1), pt);
    pos.setXYZ(i, pt.x, pt.y + yOff, pt.z);
  }
  const curtain = new THREE.Mesh(planeGeo, mat);
  group.add(curtain);

  return {
    group,
    update(elapsed: number, starElevationDeg: number) {
      mat.uniforms.uTime.value = elapsed;
      // Stronger at twilight/night, delicate shimmer in low day
      const vis = THREE.MathUtils.clamp((28 - starElevationDeg) / 30, 0.08, 0.65);
      mat.uniforms.uOpacity.value = vis;
    },
  };
}

/**
 * Biome-specific animated geological features:
 * - ice-world: erupting cryovolcanic steam/ice plumes
 * - lava-world: rising glowing volcanic ember vents
 * - desert-rocky: distant rotating dust devil vortex
 * - temperate-rocky / ocean-hycean: gently swaying alien coastal spire-fronds
 */
export function buildBiomeAnimatedFx(phys: ExoplanetDerivedPhysics): {
  group: THREE.Group;
  update: (elapsed: number, dt: number) => void;
} {
  const group = new THREE.Group();

  if (phys.biome === 'ice-world' || phys.biome === 'lava-world') {
    const isLava = phys.biome === 'lava-world';
    const vents: Array<{ x: number; z: number; y: number }> = [
      { x: -24, z: -28, y: 0 },
      { x: 29, z: -34, y: 0 },
      { x: -16, z: -52, y: 0 },
    ].map((v) => ({ ...v, y: Math.max(-0.3, sampleTerrainHeight(v.x, v.z, phys)) }));

    const perVent = 46;
    const total = vents.length * perVent;
    const positions = new Float32Array(total * 3);
    const ages = new Float32Array(total);
    const vels = new Float32Array(total * 2);

    for (let vi = 0; vi < vents.length; vi++) {
      for (let j = 0; j < perVent; j++) {
        const idx = vi * perVent + j;
        ages[idx] = j / perVent;
        vels[idx * 2] = (hash2(idx, 1, phys.seed) - 0.5) * 1.4;
        vels[idx * 2 + 1] = (hash2(idx, 2, phys.seed) - 0.5) * 1.4;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: isLava ? '#ff7b24' : '#dff2ff',
      map: getSharedSoftDotTex(),
      size: isLava ? 0.72 : 1.25,
      transparent: true,
      opacity: isLava ? 0.85 : 0.42,
      alphaTest: 0.01,
      blending: isLava ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    group.add(new THREE.Points(geo, mat));

    return {
      group,
      update(_elapsed: number, dt: number) {
        const pAttr = geo.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < vents.length; vi++) {
          const vent = vents[vi];
          for (let j = 0; j < perVent; j++) {
            const idx = vi * perVent + j;
            ages[idx] = (ages[idx] + dt * (isLava ? 0.42 : 0.28)) % 1;
            const a = ages[idx];
            const spread = a * a * (isLava ? 4.8 : 7.5);
            const h = Math.sin(a * Math.PI * 0.62) * (isLava ? 15 : 22);
            pAttr.setXYZ(
              idx,
              vent.x + vels[idx * 2] * spread + a * 2.8,
              vent.y + h,
              vent.z + vels[idx * 2 + 1] * spread
            );
          }
        }
        pAttr.needsUpdate = true;
      },
    };
  }

  if (phys.biome === 'desert-rocky') {
    // Rotating martian-style dust devil vortex sweeping in the mid-distance
    const count = 140;
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phase[i] = i / count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e6b88a',
      map: getSharedSoftDotTex(),
      size: 1.45,
      transparent: true,
      opacity: 0.34,
      alphaTest: 0.01,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    group.add(pts);

    return {
      group,
      update(elapsed: number) {
        const cx = -32 + Math.sin(elapsed * 0.08) * 24;
        const cz = -44 + Math.cos(elapsed * 0.06) * 14;
        const baseY = sampleTerrainHeight(cx, cz, phys);
        const pAttr = geo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < count; i++) {
          const hNorm = (phase[i] + elapsed * 0.14) % 1;
          const ang = elapsed * 3.8 + hNorm * 14.0 + i * 0.7;
          const r = 1.4 + Math.pow(hNorm, 1.35) * 6.8;
          pAttr.setXYZ(i, cx + Math.cos(ang) * r, baseY + hNorm * 28, cz + Math.sin(ang) * r);
        }
        pAttr.needsUpdate = true;
      },
    };
  }

  // temperate-rocky & ocean-hycean: wind-swaying alien reed / bioluminescent frond clusters
  const frondCount = 95;
  const fGeo = new THREE.ConeGeometry(0.16, 1.9, 5, 4);
  fGeo.translate(0, 0.95, 0);
  const fMat = new THREE.MeshStandardMaterial({
    color: phys.biome === 'ocean-hycean' ? '#2dd4bf' : '#7ea87e',
    roughness: 0.65,
    metalness: 0.08,
    emissive: phys.biome === 'ocean-hycean' ? new THREE.Color('#0d9488') : new THREE.Color('#1a2e22'),
    emissiveIntensity: phys.biome === 'ocean-hycean' ? 0.45 : 0.15,
  });

  const windUniform = { value: 0 };
  fMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float swayH = clamp(position.y / 1.9, 0.0, 1.0);
         float phase = instanceMatrix[3][0] * 0.25 + instanceMatrix[3][2] * 0.25;
         transformed.x += sin(uWindTime * 1.9 + phase) * 0.28 * swayH * swayH;
         transformed.z += cos(uWindTime * 1.4 + phase * 1.3) * 0.16 * swayH * swayH;`
      );
  };

  const fronds = new THREE.InstancedMesh(fGeo, fMat, frondCount);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let i = 0; i < frondCount * 5 && placed < frondCount; i++) {
    const ang = hash2(i, 61, phys.seed) * Math.PI * 2;
    const rad = 11 + hash2(i, 62, phys.seed) * 46;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = sampleTerrainHeight(x, z, phys);
    if (y < 0.05 || y > 4.2) continue;
    const s = 0.55 + hash2(i, 63, phys.seed) * 1.25;
    dummy.position.set(x, y - 0.08, z);
    dummy.rotation.set(
      (hash2(i, 64, phys.seed) - 0.5) * 0.2,
      hash2(i, 65, phys.seed) * Math.PI * 2,
      (hash2(i, 66, phys.seed) - 0.5) * 0.2
    );
    dummy.scale.set(s, s * (0.8 + hash2(i, 67, phys.seed) * 0.6), s);
    dummy.updateMatrix();
    fronds.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  fronds.count = placed;
  fronds.instanceMatrix.needsUpdate = true;
  fronds.computeBoundingSphere();
  group.add(fronds);

  return {
    group,
    update(elapsed: number) {
      windUniform.value = elapsed;
    },
  };
}

/**
 * Loads real free NASA 3D GLB photogrammetry rock models (`/models/bennu.glb`, `/models/phobos.glb`,
 * `/models/asteroidPack.glb`) and swaps the instanced mesh geometry smoothly when ready.
 */
export async function upgradeRocksWithNasaGlb(
  targetMesh: THREE.InstancedMesh,
  phys: ExoplanetDerivedPhysics,
  isDisposed: () => boolean
): Promise<void> {
  if (phys.biome === 'ice-world') return; // Keep sharp faceted crystalline ice spires
  const candidates = ['/models/bennu.glb', '/models/asteroidPack.glb', '/models/phobos.glb'];
  const pick = candidates[phys.seed % candidates.length];
  const asset = await loadNormalizedGltfParts(pick);
  if (!asset || asset.parts.length === 0 || isDisposed()) return;

  const part = asset.parts[0];
  const cloned = part.geometry.clone();
  cloned.translate(0, 0.32, 0);
  if (!cloned.attributes.normal) cloned.computeVertexNormals();
  cloned.computeBoundingSphere();

  const oldGeo = targetMesh.geometry;
  targetMesh.geometry = cloned;
  targetMesh.computeBoundingSphere();
  oldGeo.dispose();
}

/**
 * Loads a real free NASA 3D spacecraft GLB (`/models/cassini.glb`, `/models/voyager1.glb`,
 * `/models/juno.glb`) to fly overhead as an animated reconnaissance orbiter.
 */
export async function loadOrbitalRelaySpacecraft(
  seed: number,
  isDisposed: () => boolean
): Promise<THREE.Group | null> {
  const models = ['/models/cassini.glb', '/models/voyager1.glb', '/models/juno.glb'];
  const url = models[seed % models.length];
  const scene = await loadNormalizedGltfScene(url);
  if (!scene || isDisposed()) return null;
  return scene;
}

/**
 * Loads a real free NASA companion moon GLB (`/models/deimos.glb` or `/models/phobos.glb`).
 */
export async function loadCompanionMoon(
  seed: number,
  isDisposed: () => boolean
): Promise<THREE.Group | null> {
  const url = seed % 2 === 0 ? '/models/deimos.glb' : '/models/phobos.glb';
  const moon = await loadNormalizedGltfScene(url);
  if (!moon || isDisposed()) return null;
  return moon;
}
