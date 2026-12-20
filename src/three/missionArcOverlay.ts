/**
 * Pre-allocated 3D Mission Transfer Arc Overlay (Three.js)
 *
 * Allocates fixed-capacity GPU BufferGeometries once at initialization and updates
 * vertex positions in place (`needsUpdate = true` + `setDrawRange`) so dragging
 * Mission Planner sliders never reallocates GPU memory.
 */

import * as THREE from 'three';
import { MissionPlanResult, sampleMissionArcAtProgress } from '../astronomy/orbitalMission';

const MAX_ARC_POINTS = 192;

export interface MissionArcOverlayHandles {
  group: THREE.Group;
  update: (plan: MissionPlanResult | null, progress01: number, visible: boolean) => void;
  dispose: () => void;
}

export function createMissionArcOverlay(): MissionArcOverlayHandles {
  const group = new THREE.Group();
  group.name = 'mission-arc-overlay';
  group.visible = false;

  // Active trajectory line with vertex color gradient (departure cyan -> arrival emerald/amber)
  const mainPos = new Float32Array(MAX_ARC_POINTS * 3);
  const mainCol = new Float32Array(MAX_ARC_POINTS * 3);
  const mainGeo = new THREE.BufferGeometry();
  const mainPosAttr = new THREE.BufferAttribute(mainPos, 3);
  const mainColAttr = new THREE.BufferAttribute(mainCol, 3);
  mainPosAttr.setUsage(THREE.DynamicDrawUsage);
  mainColAttr.setUsage(THREE.DynamicDrawUsage);
  mainGeo.setAttribute('position', mainPosAttr);
  mainGeo.setAttribute('color', mainColAttr);
  mainGeo.setDrawRange(0, 0);

  const mainMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const mainLine = new THREE.Line(mainGeo, mainMat);
  mainLine.frustumCulled = false;
  group.add(mainLine);

  // Dashed reference nominal Lambert arc (shown when manual burn trim is active)
  const refPos = new Float32Array(MAX_ARC_POINTS * 3);
  const refGeo = new THREE.BufferGeometry();
  const refPosAttr = new THREE.BufferAttribute(refPos, 3);
  refPosAttr.setUsage(THREE.DynamicDrawUsage);
  refGeo.setAttribute('position', refPosAttr);
  refGeo.setDrawRange(0, 0);

  const refMat = new THREE.LineDashedMaterial({
    color: 0x94a3b8,
    dashSize: 0.9,
    gapSize: 0.55,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const refLine = new THREE.Line(refGeo, refMat);
  refLine.frustumCulled = false;
  refLine.visible = false;
  group.add(refLine);

  // Reusable small node spheres (departure, arrival target, closest approach, coasting probe)
  const nodeGeo = new THREE.SphereGeometry(0.28, 14, 14);
  const depMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const arrMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
  const caMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const probeGeo = new THREE.ConeGeometry(0.26, 0.72, 10);
  probeGeo.rotateX(Math.PI / 2); // point cone along +Z for lookAt
  const probeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  const depMarker = new THREE.Mesh(nodeGeo, depMat);
  const arrMarker = new THREE.Mesh(nodeGeo, arrMat);
  const caMarker = new THREE.Mesh(nodeGeo, caMat);
  caMarker.scale.setScalar(0.75);
  const probeMesh = new THREE.Mesh(probeGeo, probeMat);
  group.add(depMarker, arrMarker, caMarker, probeMesh);

  const tmpLook = new THREE.Vector3();
  const cStart = new THREE.Color(0x38bdf8); // sky-400
  const cEndElliptic = new THREE.Color(0x34d399); // emerald-400
  const cEndHyper = new THREE.Color(0xf59e0b); // amber-500
  const cMix = new THREE.Color();
  let lastPlanRef: MissionPlanResult | null = null;

  const update = (plan: MissionPlanResult | null, progress01: number, visible: boolean) => {
    if (!visible || !plan || plan.arcScenePoints.length < 2) {
      group.visible = false;
      return;
    }
    group.visible = true;

    // Only rewrite vertex buffers when the plan object reference changes
    if (plan !== lastPlanRef) {
      lastPlanRef = plan;
      const pts = plan.arcScenePoints;
      const count = Math.min(MAX_ARC_POINTS, pts.length);
      const endColor = plan.transferRegime === 'hyperbolic' ? cEndHyper : cEndElliptic;
      let maxRadius = 18;
      for (let i = 0; i < count; i++) {
        const p = pts[i];
        const i3 = i * 3;
        mainPos[i3] = p[0];
        mainPos[i3 + 1] = p[1];
        mainPos[i3 + 2] = p[2];
        const r = Math.hypot(p[0], p[1], p[2]);
        if (r > maxRadius) maxRadius = r;
        const t = count > 1 ? i / (count - 1) : 0;
        cMix.copy(cStart).lerp(endColor, t);
        mainCol[i3] = cMix.r;
        mainCol[i3 + 1] = cMix.g;
        mainCol[i3 + 2] = cMix.b;
      }
      mainPosAttr.needsUpdate = true;
      mainColAttr.needsUpdate = true;
      mainGeo.setDrawRange(0, count);

      const markerScale = Math.max(1.0, Math.min(8.5, maxRadius * 0.025));
      depMarker.scale.setScalar(markerScale);
      arrMarker.scale.setScalar(markerScale);
      caMarker.scale.setScalar(markerScale * 0.78);
      probeMesh.scale.setScalar(markerScale * 1.15);
      refMat.dashSize = Math.max(0.9, markerScale * 0.9);
      refMat.gapSize = Math.max(0.55, markerScale * 0.55);

      const rPts = plan.referenceArcScenePoints;
      if (rPts.length >= 2) {
        const rCount = Math.min(MAX_ARC_POINTS, rPts.length);
        for (let i = 0; i < rCount; i++) {
          const p = rPts[i];
          const i3 = i * 3;
          refPos[i3] = p[0];
          refPos[i3 + 1] = p[1];
          refPos[i3 + 2] = p[2];
        }
        refPosAttr.needsUpdate = true;
        refGeo.setDrawRange(0, rCount);
        refLine.computeLineDistances();
        refLine.visible = true;
      } else {
        refLine.visible = false;
      }

      depMarker.position.set(
        plan.departureScenePos[0],
        plan.departureScenePos[1],
        plan.departureScenePos[2]
      );
      arrMarker.position.set(
        plan.arrivalTargetScenePos[0],
        plan.arrivalTargetScenePos[1],
        plan.arrivalTargetScenePos[2]
      );
      caMarker.position.set(
        plan.closestApproachScenePos[0],
        plan.closestApproachScenePos[1],
        plan.closestApproachScenePos[2]
      );
    }

    // Update coasting probe along active arc
    const sample = sampleMissionArcAtProgress(plan.arcScenePoints, progress01);
    probeMesh.position.set(sample.pos[0], sample.pos[1], sample.pos[2]);
    tmpLook.set(
      sample.pos[0] + sample.forward[0],
      sample.pos[1] + sample.forward[1],
      sample.pos[2] + sample.forward[2]
    );
    probeMesh.lookAt(tmpLook);
  };

  const dispose = () => {
    mainGeo.dispose();
    mainMat.dispose();
    refGeo.dispose();
    refMat.dispose();
    nodeGeo.dispose();
    depMat.dispose();
    arrMat.dispose();
    caMat.dispose();
    probeGeo.dispose();
    probeMat.dispose();
  };

  return { group, update, dispose };
}
