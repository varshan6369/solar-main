import * as THREE from 'three';

export type SpacetimeMatrixMode = 'tensor' | 'funnel' | 'waves';

export interface SpacetimeMassWell {
  x: number;
  y: number;
  z: number;
  massWeight: number;
  softening: number;
}

export interface SpacetimeMatrixAssembly {
  root: THREE.Group;
  latticeLines: THREE.LineSegments;
  latticeMaterial: THREE.LineBasicMaterial;
  nodeInstanced: THREE.InstancedMesh;
  probeMarker: THREE.Group;
  update: (
    massWells: SpacetimeMassWell[],
    warpStrength: number,
    scaleRadius: number,
    ambientTime: number,
    themeIntensity: number,
    centerOffset: THREE.Vector3,
    mode?: SpacetimeMatrixMode,
    probeWorldPos?: THREE.Vector3 | null
  ) => void;
}

const NX = 15;
const NY = 5;
const NZ = 15;
const TOTAL_NODES = NX * NY * NZ;

// Pre-allocated scratch helpers (zero GC in animation loop)
const _nodeMatrix = new THREE.Matrix4();
const _nodePos = new THREE.Vector3();
const _nodeQuat = new THREE.Quaternion();
const _nodeScale = new THREE.Vector3(1, 1, 1);
const _nodeColor = new THREE.Color();
const _probeHighlightCol = new THREE.Color(0xffffff);

function nodeIndex(ix: number, iy: number, iz: number): number {
  return (iy * NZ + iz) * NX + ix;
}

/**
 * Builds an interactive volumetric 3D Spacetime Metric Matrix Viewer composed of a
 * 3D tensor lattice (15x5x15 nodes) and InstancedMesh nodal intersections supporting:
 *  - 'tensor': 3D spatial metric contraction toward gravitational wells + potential dip
 *  - 'funnel': deep Einstein-Rosen curvature throat sinking sharply along -Y near horizons
 *  - 'waves': quadrupole binary gravitational-wave strain h_+ ripples radiating outward
 * plus real-time pointer cursor curvature probe highlighting.
 */
export function createSpacetimeMatrixAssembly(): SpacetimeMatrixAssembly {
  const root = new THREE.Group();
  root.name = 'spacetime-matrix-3d';

  const restCoords = new Float32Array(TOTAL_NODES * 3);
  const deformedCoords = new Float32Array(TOTAL_NODES * 3);
  const nodeColorRGB = new Float32Array(TOTAL_NODES * 3);
  const relWellX = new Float32Array(16);
  const relWellY = new Float32Array(16);
  const relWellZ = new Float32Array(16);
  const relWellMass = new Float32Array(16);
  const relWellSoftSq = new Float32Array(16);

  for (let iy = 0; iy < NY; iy++) {
    const ny = NY > 1 ? (iy / (NY - 1)) * 2 - 1 : 0;
    for (let iz = 0; iz < NZ; iz++) {
      const nz = (iz / (NZ - 1)) * 2 - 1;
      for (let ix = 0; ix < NX; ix++) {
        const nx = (ix / (NX - 1)) * 2 - 1;
        const idx = nodeIndex(ix, iy, iz);
        restCoords[idx * 3] = nx;
        restCoords[idx * 3 + 1] = ny * 0.42;
        restCoords[idx * 3 + 2] = nz;
      }
    }
  }

  const edgePairs: number[] = [];
  for (let iy = 0; iy < NY; iy++) {
    for (let iz = 0; iz < NZ; iz++) {
      for (let ix = 0; ix < NX; ix++) {
        const a = nodeIndex(ix, iy, iz);
        if (ix + 1 < NX) edgePairs.push(a, nodeIndex(ix + 1, iy, iz));
        if (iz + 1 < NZ) edgePairs.push(a, nodeIndex(ix, iy, iz + 1));
        if (iy + 1 < NY) edgePairs.push(a, nodeIndex(ix, iy + 1, iz));
      }
    }
  }

  const edgeCount = edgePairs.length / 2;
  const edgeIndices = new Uint16Array(edgePairs);
  const linePositions = new Float32Array(edgeCount * 2 * 3);
  const lineColors = new Float32Array(edgeCount * 2 * 3);

  const lineGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(linePositions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(lineColors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  lineGeo.setAttribute('position', posAttr);
  lineGeo.setAttribute('color', colAttr);
  lineGeo.computeBoundingSphere();

  const latticeMaterial = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const latticeLines = new THREE.LineSegments(lineGeo, latticeMaterial);
  latticeLines.frustumCulled = false;
  root.add(latticeLines);

  const nodeGeo = new THREE.OctahedronGeometry(0.26, 0);
  const nodeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nodeInstanced = new THREE.InstancedMesh(nodeGeo, nodeMat, TOTAL_NODES);
  nodeInstanced.frustumCulled = false;
  nodeInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(nodeInstanced);

  // Interactive cursor curvature probe marker
  const probeMarker = new THREE.Group();
  const probeRingPts: THREE.Vector3[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    probeRingPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
  }
  const probeRing = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(probeRingPts),
    new THREE.LineBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  const probeDiamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
  probeMarker.add(probeRing, probeDiamond);
  probeMarker.visible = false;
  root.add(probeMarker);

  const colFlat = new THREE.Color(0x22d3ee);
  const colMid = new THREE.Color(0x818cf8);
  const colDeep = new THREE.Color(0xf59e0b);
  const colExtreme = new THREE.Color(0xfb7185);

  function computeColorFromCurvature(
    c: number,
    probeBoost: number,
    themeIntensity: number,
    out: THREE.Color
  ) {
    const clamped = Math.max(0, Math.min(1, c));
    if (clamped < 0.35) {
      out.copy(colFlat).lerp(colMid, clamped / 0.35);
    } else if (clamped < 0.72) {
      out.copy(colMid).lerp(colDeep, (clamped - 0.35) / 0.37);
    } else {
      out.copy(colDeep).lerp(colExtreme, (clamped - 0.72) / 0.28);
    }
    if (probeBoost > 0.01) {
      out.lerp(_probeHighlightCol, Math.min(0.85, probeBoost));
    }
    const lumBoost = (0.55 + clamped * 0.78 + probeBoost * 0.5) * Math.min(1.28, themeIntensity);
    out.multiplyScalar(lumBoost);
  }

  function update(
    massWells: SpacetimeMassWell[],
    warpStrength: number,
    scaleRadius: number,
    ambientTime: number,
    themeIntensity: number,
    centerOffset: THREE.Vector3,
    mode: SpacetimeMatrixMode = 'tensor',
    probeWorldPos: THREE.Vector3 | null = null
  ) {
    root.position.copy(centerOffset);
    const nodeBaseScale = Math.max(0.4, scaleRadius / 95);
    const isFunnel = mode === 'funnel';
    const isWaves = mode === 'waves';

    const probeLocalX = probeWorldPos ? probeWorldPos.x - centerOffset.x : 0;
    const probeLocalY = probeWorldPos ? probeWorldPos.y - centerOffset.y : 0;
    const probeLocalZ = probeWorldPos ? probeWorldPos.z - centerOffset.z : 0;
    const probeInfluenceR = scaleRadius * 0.22;

    if (probeWorldPos) {
      probeMarker.visible = true;
      probeMarker.position.set(probeLocalX, probeLocalY + 0.15, probeLocalZ);
      const pScale = Math.max(1.2, scaleRadius * 0.045);
      probeMarker.scale.setScalar(pScale);
      probeDiamond.rotation.y = ambientTime * 2.4;
    } else {
      probeMarker.visible = false;
    }

    const wellCount = Math.min(16, massWells.length);
    const pullGain = isFunnel ? 0.064 : isWaves ? 0.032 : 0.044;
    const dipGain = isFunnel ? 0.024 : 0.0085;
    for (let w = 0; w < wellCount; w++) {
      const well = massWells[w];
      relWellX[w] = well.x - centerOffset.x;
      relWellY[w] = well.y - centerOffset.y;
      relWellZ[w] = well.z - centerOffset.z;
      relWellMass[w] = well.massWeight;
      relWellSoftSq[w] = well.softening * well.softening;
    }

    for (let i = 0; i < TOTAL_NODES; i++) {
      const rx = restCoords[i * 3] * scaleRadius;
      const ry = restCoords[i * 3 + 1] * (isFunnel ? scaleRadius * 0.45 : scaleRadius);
      const rz = restCoords[i * 3 + 2] * scaleRadius;

      let dxAcc = 0;
      let dyAcc = 0;
      let dzAcc = 0;
      let curvAcc = 0;

      for (let w = 0; w < wellCount; w++) {
        const vx = relWellX[w] - rx;
        const vy = relWellY[w] - ry;
        const vz = relWellZ[w] - rz;
        const distSq = vx * vx + vy * vy + vz * vz;
        const softSq = relWellSoftSq[w];
        const effDist = Math.sqrt(distSq + softSq);
        const wMass = relWellMass[w];

        // Radial 3D spacetime contraction toward mass well
        const pullFactor = Math.min(
          0.68,
          (wMass * warpStrength * scaleRadius * pullGain) / (distSq + softSq * 1.1)
        );
        dxAcc += vx * pullFactor;
        dyAcc += vy * pullFactor;
        dzAcc += vz * pullFactor;

        // Relativistic Flamm's paraboloid / Einstein-Rosen funnel dip
        const potentialDip =
          (wMass * warpStrength * scaleRadius * dipGain) / Math.max(1.2, effDist);
        dyAcc -= potentialDip;

        curvAcc +=
          (wMass * warpStrength * 0.22) /
          Math.max(0.45, effDist / (scaleRadius * 0.14));
      }

      const radial = Math.hypot(rx, rz);
      const az = Math.atan2(rz, rx);
      let gravWave = 0;
      if (isWaves) {
        // Quadrupole h_+ cos(2*phi - k*r + w*t) gravitational wave strain ripple
        const amp = 0.048 * scaleRadius * Math.max(0.45, warpStrength);
        const atten = 1.0 / (0.45 + radial / Math.max(12, scaleRadius * 0.45));
        gravWave =
          Math.cos(2.0 * az - radial * (10.5 / Math.max(20, scaleRadius)) + ambientTime * 4.2) *
          amp *
          atten;
        curvAcc += Math.abs(gravWave) / Math.max(1.5, scaleRadius * 0.055);
      } else {
        const rippleAmp = 0.011 * scaleRadius * Math.max(0.4, warpStrength);
        gravWave =
          Math.sin(radial * (4.8 / Math.max(20, scaleRadius)) - ambientTime * 1.9) * rippleAmp;
      }

      const fx = rx + dxAcc;
      const fy = ry + dyAcc + gravWave;
      const fz = rz + dzAcc;

      deformedCoords[i * 3] = fx;
      deformedCoords[i * 3 + 1] = fy;
      deformedCoords[i * 3 + 2] = fz;

      const cNorm = Math.min(1, Math.pow(curvAcc, 0.72));

      let pBoost = 0;
      if (probeWorldPos) {
        const pDist = Math.hypot(fx - probeLocalX, fz - probeLocalZ);
        if (pDist < probeInfluenceR) {
          pBoost = 1.0 - pDist / probeInfluenceR;
        }
      }

      _nodePos.set(fx, fy, fz);
      const s = nodeBaseScale * (0.72 + cNorm * 1.18 + pBoost * 0.95);
      _nodeScale.set(s, s, s);
      _nodeMatrix.compose(_nodePos, _nodeQuat, _nodeScale);
      nodeInstanced.setMatrixAt(i, _nodeMatrix);

      computeColorFromCurvature(cNorm, pBoost, themeIntensity, _nodeColor);
      nodeColorRGB[i * 3] = _nodeColor.r;
      nodeColorRGB[i * 3 + 1] = _nodeColor.g;
      nodeColorRGB[i * 3 + 2] = _nodeColor.b;
      nodeInstanced.setColorAt(i, _nodeColor);
    }

    nodeInstanced.instanceMatrix.needsUpdate = true;
    if (nodeInstanced.instanceColor) {
      nodeInstanced.instanceColor.needsUpdate = true;
    }

    for (let e = 0; e < edgeCount; e++) {
      const a = edgeIndices[e * 2] * 3;
      const b = edgeIndices[e * 2 + 1] * 3;

      const outIdx = e * 6;
      linePositions[outIdx] = deformedCoords[a];
      linePositions[outIdx + 1] = deformedCoords[a + 1];
      linePositions[outIdx + 2] = deformedCoords[a + 2];
      linePositions[outIdx + 3] = deformedCoords[b];
      linePositions[outIdx + 4] = deformedCoords[b + 1];
      linePositions[outIdx + 5] = deformedCoords[b + 2];

      lineColors[outIdx] = nodeColorRGB[a];
      lineColors[outIdx + 1] = nodeColorRGB[a + 1];
      lineColors[outIdx + 2] = nodeColorRGB[a + 2];

      lineColors[outIdx + 3] = nodeColorRGB[b];
      lineColors[outIdx + 4] = nodeColorRGB[b + 1];
      lineColors[outIdx + 5] = nodeColorRGB[b + 2];
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    latticeMaterial.opacity = Math.min(0.86, 0.46 + warpStrength * 0.14);
  }

  return {
    root,
    latticeLines,
    latticeMaterial,
    nodeInstanced,
    probeMarker,
    update,
  };
}
