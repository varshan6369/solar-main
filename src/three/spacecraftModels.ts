import * as THREE from 'three';
import { CelestialBodyId, SPACECRAFT_BY_ID, SpacecraftId } from '../astronomy/planetsData';
import { loadNormalizedGltfScene } from './repoAssets';

export interface SpacecraftAssembly {
  id: SpacecraftId;
  root: THREE.Group;
  modelGroup: THREE.Group;
  orbitRing?: THREE.LineLoop;
  selectionRing: THREE.LineLoop;
  hitProxy: THREE.Mesh;
}

export const SPACECRAFT_ORBIT_ELEMENTS: Partial<Record<SpacecraftId, { a: number; e: number }>> = {
  parker: { a: 10.2, e: 0.44 },
  juno: { a: 4.1, e: 0.34 },
  cassini: { a: 6.4, e: 0.22 },
};

function createCircleRingGeometry(radius: number, segments = 64): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createEllipticalRingGeometry(a: number, e: number, segments = 96): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const p = a * (1 - e * e);
  for (let i = 0; i < segments; i++) {
    const nu = (i / segments) * Math.PI * 2;
    const r = p / (1 + e * Math.cos(nu));
    pts.push(new THREE.Vector3(Math.cos(nu) * r, 0, Math.sin(nu) * r));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createParabolicDishGeometry(radius: number, depth: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = t * radius;
    const y = t * t * depth;
    pts.push(new THREE.Vector2(r, y));
  }
  return new THREE.LatheGeometry(pts, 24);
}

function createHitProxy(id: CelestialBodyId, radius: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 12, 12),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  mesh.userData.bodyId = id;
  return mesh;
}

/**
 * Builds ISS (7 parts): truss spine, habitable core modules, cupola node,
 * 4 paired copper-gold solar wing arrays, orbital ring, and selection reticle.
 */
function buildIssGroup(): THREE.Group {
  const group = new THREE.Group();

  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.32,
    metalness: 0.78,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.52,
    metalness: 0.65,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0xb45309,
    roughness: 0.25,
    metalness: 0.72,
    emissive: 0x451a03,
    emissiveIntensity: 0.25,
  });

  // 1. Integrated main truss spine
  const truss = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.024), trussMat);
  group.add(truss);

  // 2. Pressurized habitable core cylinder
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.26, 12), aluminumMat);
  core.rotation.x = Math.PI / 2;
  group.add(core);

  // 3. Cross lab modules
  const crossLab = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), aluminumMat);
  crossLab.rotation.z = Math.PI / 2;
  crossLab.position.z = 0.04;
  group.add(crossLab);

  // 4. Solar wing pairs (left & right inboard/outboard)
  const wingGeo = new THREE.BoxGeometry(0.055, 0.004, 0.22);
  const xOffsets = [-0.19, -0.13, 0.13, 0.19];
  xOffsets.forEach((x) => {
    const wing = new THREE.Mesh(wingGeo, solarMat);
    wing.position.set(x, 0, 0);
    group.add(wing);
  });

  return group;
}

/**
 * Builds JWST (6 parts): 5-layer diamond Kapton sunshield, 18-facet gold hexagonal
 * primary mirror, tripod secondary mirror boom, and aft spacecraft bus.
 */
function buildJwstGroup(): THREE.Group {
  const group = new THREE.Group();

  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.28,
    metalness: 0.88,
    side: THREE.DoubleSide,
  });
  const goldMirrorMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.15,
    metalness: 0.95,
    emissive: 0x713f12,
    emissiveIntensity: 0.2,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.78,
    metalness: 0.2,
  });

  // 1. Diamond sunshield (stacked layers)
  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(0, 0.18);
  shieldShape.lineTo(0.11, -0.02);
  shieldShape.lineTo(0, -0.15);
  shieldShape.lineTo(-0.11, -0.02);
  shieldShape.closePath();

  const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.006,
    bevelEnabled: false,
  });
  shieldGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 3; i++) {
    const layer = new THREE.Mesh(shieldGeo, shieldMat);
    layer.position.y = i * 0.011;
    layer.scale.setScalar(1 - i * 0.05);
    group.add(layer);
  }

  // 2. Hexagonal primary mirror
  const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.012, 6), goldMirrorMat);
  mirror.rotation.x = Math.PI / 2;
  mirror.position.set(0, 0.085, 0.015);
  group.add(mirror);

  // 3. Secondary mirror + tripod struts
  const secMirror = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.01, 12), goldMirrorMat);
  secMirror.rotation.x = Math.PI / 2;
  secMirror.position.set(0, 0.085, 0.11);
  group.add(secMirror);

  const strutGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.11, 6);
  const strutTop = new THREE.Mesh(strutGeo, carbonMat);
  strutTop.position.set(0, 0.115, 0.062);
  strutTop.rotation.x = Math.PI / 2 + 0.28;
  group.add(strutTop);

  // 4. Spacecraft bus beneath sunshield
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.06), carbonMat);
  bus.position.set(0, -0.025, 0);
  group.add(bus);

  return group;
}

/**
 * Builds Juno (5 parts): hexagonal titanium vault bus, high-gain dish,
 * 3 iconic 120-deg deep-space solar wings, and magnetometer boom.
 */
function buildJunoGroup(): THREE.Group {
  const group = new THREE.Group();

  const vaultMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.3,
    metalness: 0.85,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.32,
    metalness: 0.55,
    emissive: 0x1e3a8a,
    emissiveIntensity: 0.25,
  });

  // 1. Hexagonal body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 6), vaultMat);
  group.add(body);

  // 2. High-gain parabolic dish
  const dish = new THREE.Mesh(createParabolicDishGeometry(0.048, 0.016), dishMat);
  dish.position.y = 0.025;
  group.add(dish);

  // 3. Three 120-degree solar wings
  const wingGeo = new THREE.BoxGeometry(0.048, 0.005, 0.24);
  for (let i = 0; i < 3; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i * Math.PI * 2) / 3;
    const wing = new THREE.Mesh(wingGeo, wingMat);
    wing.position.z = 0.16;
    pivot.add(wing);
    group.add(pivot);
  }

  return group;
}

/**
 * Builds Voyager 1 (5 parts): 3.7m parabolic white high-gain dish, decagonal bus,
 * RTG power boom, magnetometer truss, and Golden Record accent disc.
 */
function buildVoyagerGroup(): THREE.Group {
  const group = new THREE.Group();

  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.4,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  const busMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.6,
    metalness: 0.5,
  });
  const goldRecordMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.18,
    metalness: 0.94,
    emissive: 0x854d0e,
    emissiveIntensity: 0.22,
  });

  // 1. Parabolic High-Gain Antenna
  const dish = new THREE.Mesh(createParabolicDishGeometry(0.18, 0.06), dishMat);
  dish.rotation.x = Math.PI / 2;
  group.add(dish);

  // 2. Decagonal Bus
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), busMat);
  bus.rotation.x = Math.PI / 2;
  bus.position.z = -0.05;
  group.add(bus);

  // 3. Golden Record mounted on bus flank
  const record = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.006, 16), goldRecordMat);
  record.rotation.z = Math.PI / 2;
  record.position.set(0.082, 0, -0.05);
  group.add(record);

  // 4. RTG Power Boom
  const rtgBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 6), busMat);
  rtgBoom.rotation.z = Math.PI / 2;
  rtgBoom.position.set(-0.18, -0.02, -0.05);
  group.add(rtgBoom);

  // 5. Magnetometer Boom
  const magBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.42, 6), busMat);
  magBoom.rotation.z = -Math.PI / 3;
  magBoom.position.set(0.16, 0.14, -0.05);
  group.add(magBoom);

  return group;
}

function disposeGroupChildren(group: THREE.Group): void {
  const children = [...group.children];
  for (const child of children) {
    group.remove(child);
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose();
        }
      }
    });
  }
}

export function buildAllSpacecraftAssemblies(): Record<SpacecraftId, SpacecraftAssembly> {
  const result = {} as Record<SpacecraftId, SpacecraftAssembly>;

  const specs: Array<{
    id: SpacecraftId;
    model: THREE.Group;
    scale: number;
    glbUrl: string;
    glbNormalizedRadius: number;
    orbitRadius?: number;
    hitRadius: number;
  }> = [
    { id: 'iss', model: buildIssGroup(), scale: 0.42, glbUrl: '/models/iss.glb', glbNormalizedRadius: 0.24, orbitRadius: 1.24, hitRadius: 0.36 },
    { id: 'hubble', model: buildIssGroup(), scale: 0.38, glbUrl: '/models/hubble.glb', glbNormalizedRadius: 0.22, orbitRadius: 1.44, hitRadius: 0.38 },
    { id: 'jwst', model: buildJwstGroup(), scale: 0.55, glbUrl: '/models/jwst.glb', glbNormalizedRadius: 0.24, hitRadius: 0.42 },
    { id: 'parker', model: buildJunoGroup(), scale: 0.72, glbUrl: '/models/parker.glb', glbNormalizedRadius: 0.26, orbitRadius: 10.2, hitRadius: 0.75 },
    { id: 'juno', model: buildJunoGroup(), scale: 0.62, glbUrl: '/models/juno.glb', glbNormalizedRadius: 0.26, orbitRadius: 4.1, hitRadius: 0.58 },
    { id: 'cassini', model: buildVoyagerGroup(), scale: 0.62, glbUrl: '/models/cassini.glb', glbNormalizedRadius: 0.26, orbitRadius: 6.4, hitRadius: 0.68 },
    { id: 'voyager1', model: buildVoyagerGroup(), scale: 1.35, glbUrl: '/models/voyager1.glb', glbNormalizedRadius: 0.32, hitRadius: 1.45 },
  ];

  specs.forEach(({ id, model, scale, glbUrl, glbNormalizedRadius, orbitRadius, hitRadius }) => {
    const spec = SPACECRAFT_BY_ID[id];
    const root = new THREE.Group();
    root.name = `spacecraft:${id}`;

    model.scale.setScalar(scale);
    root.add(model);

    // Immediately upgrade to the verified NASA 3D GLB model from /public/models/*.glb
    // (cached & Draco-decoded once via repoAssets.ts; procedural mesh serves only during async decode).
    void loadNormalizedGltfScene(glbUrl)
      .then((glbGroup) => {
        if (!glbGroup) return;
        disposeGroupChildren(model);
        glbGroup.scale.setScalar(glbNormalizedRadius);
        model.add(glbGroup);
      })
      .catch(() => {
        // Keep procedural spacecraft assembly visible if GLB decode fails
      });

    let orbitRing: THREE.LineLoop | undefined;
    if (orbitRadius) {
      const ell = SPACECRAFT_ORBIT_ELEMENTS[id];
      orbitRing = new THREE.LineLoop(
        ell ? createEllipticalRingGeometry(ell.a, ell.e, 96) : createCircleRingGeometry(orbitRadius, 64),
        new THREE.LineBasicMaterial({
          color: spec.accentColor,
          transparent: true,
          opacity: 0.17,
          depthWrite: false,
        })
      );
    }

    const selectionRing = new THREE.LineLoop(
      createCircleRingGeometry(hitRadius * 0.9, 48),
      new THREE.LineBasicMaterial({
        color: spec.accentColor,
        transparent: true,
        opacity: 0.0,
      })
    );
    root.add(selectionRing);

    const hitProxy = createHitProxy(id, hitRadius);
    root.add(hitProxy);

    result[id] = {
      id,
      root,
      modelGroup: model,
      orbitRing,
      selectionRing,
      hitProxy,
    };
  });

  return result;
}

