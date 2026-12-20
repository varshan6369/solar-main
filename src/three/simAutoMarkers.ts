/**
 * Zero-re-render optical reticle projector extracted from simulationTick.
 * Mutates pre-mounted AutoMarkersOverlay DOM refs directly inside requestAnimationFrame
 * using compositor-only `translate3d` transforms and textContent updates.
 */

import * as THREE from 'three';
import { CELESTIAL_BODIES, PLANET_ORDER, type CelestialBodyId } from '../astronomy/planetsData';
import { TRUE_AU_SCENE_UNITS, METERS_PER_SOLAR_SCENE_UNIT, type HeliocentricState } from '../astronomy/ephemeris';
import { AU_METERS } from '../astronomy/floatingOrigin';
import { CELESTIAL_RIGID_BODIES } from '../physics/celestialRigidBodies';
import type {
  AutoMarkerFrameUpdate,
  AutoMarkersDomController,
  MarkerMode,
  ScaleMode,
} from '../components/AutoMarkersOverlay';

export function projectAutoMarkersToDom(params: {
  controller: AutoMarkersDomController | null | undefined;
  visible: boolean;
  markerMode: MarkerMode;
  scaleMode: ScaleMode;
  camera: THREE.PerspectiveCamera;
  viewportWidthPx: number;
  viewportHeightPx: number;
  solarGroupPos: THREE.Vector3;
  sunRoot: THREE.Object3D;
  planets: Record<string, { root?: THREE.Object3D } | undefined>;
  latestStates: Partial<Record<CelestialBodyId, HeliocentricState>>;
  selectedId: CelestialBodyId | null;
  scratchVec: THREE.Vector3;
}): void {
  const {
    controller,
    visible,
    markerMode,
    scaleMode,
    camera,
    viewportWidthPx,
    viewportHeightPx,
    solarGroupPos,
    sunRoot,
    planets,
    latestStates,
    selectedId,
    scratchVec,
  } = params;
  if (!controller) return;

  if (!visible || markerMode === 'off') {
    controller.hideAll();
    return;
  }

  const metersPerSceneUnit = METERS_PER_SOLAR_SCENE_UNIT;
  const liveFovDeg = camera.fov || 48;

  // Invert auToSceneRadius(r) = 5.2 + 13.6 * r^0.62 in Compact mode so outer planets
  // always report accurate heliocentric AU separation rather than compressed scene units.
  const camRelX = camera.position.x - solarGroupPos.x;
  const camRelY = camera.position.y - solarGroupPos.y;
  const camRelZ = camera.position.z - solarGroupPos.z;
  const camR = Math.hypot(camRelX, camRelY, camRelZ);
  const camAU =
    camR > 5.2
      ? Math.pow((camR - 5.2) / 13.6, 1 / 0.62)
      : (camR / 5.2) * 0.00465;
  const invCamR = camR > 1e-6 ? 1 / camR : 0;
  const camXAU = camRelX * invCamR * camAU;
  const camYAU = -camRelZ * invCamR * camAU;
  const camZAU = camRelY * invCamR * camAU;

  const updates: AutoMarkerFrameUpdate[] = [];

  // Sun
  sunRoot.getWorldPosition(scratchVec);
  const sunDistScene = camera.position.distanceTo(scratchVec);
  scratchVec.project(camera);
  if (scratchVec.z >= -1 && scratchVec.z <= 1) {
    updates.push({
      id: 'sun',
      visible: true,
      screenX: (scratchVec.x * 0.5 + 0.5) * viewportWidthPx,
      screenY: (-scratchVec.y * 0.5 + 0.5) * viewportHeightPx,
      radiusM: CELESTIAL_RIGID_BODIES.sun.radiusM,
      distanceM:
        scaleMode === 'true-1to1'
          ? sunDistScene * metersPerSceneUnit
          : camAU * AU_METERS,
      fovDeg: liveFovDeg,
      isSelected: selectedId === 'sun',
    });
  } else {
    updates.push({
      id: 'sun',
      visible: false,
      screenX: 0,
      screenY: 0,
      radiusM: CELESTIAL_RIGID_BODIES.sun.radiusM,
      distanceM: 0,
      fovDeg: liveFovDeg,
      isSelected: false,
    });
  }

  for (const pid of PLANET_ORDER) {
    const pAsm = planets[pid];
    const pSpec = CELESTIAL_BODIES[pid];
    const pRigid = CELESTIAL_RIGID_BODIES[pid];
    if (!pAsm?.root || !pSpec || !pRigid) continue;

    pAsm.root.getWorldPosition(scratchVec);
    const dScene = camera.position.distanceTo(scratchVec);
    scratchVec.project(camera);
    const sx = (scratchVec.x * 0.5 + 0.5) * viewportWidthPx;
    const sy = (-scratchVec.y * 0.5 + 0.5) * viewportHeightPx;
    const inFront = scratchVec.z >= -1 && scratchVec.z <= 1;
    const onScreen = sx >= -40 && sx <= viewportWidthPx + 40 && sy >= -40 && sy <= viewportHeightPx + 40;

    if (!inFront || !onScreen) {
      updates.push({
        id: pid,
        visible: false,
        screenX: 0,
        screenY: 0,
        radiusM: pRigid.radiusM,
        distanceM: 0,
        fovDeg: liveFovDeg,
        isSelected: false,
      });
      continue;
    }

    const stLive = latestStates[pid];
    const distanceM =
      scaleMode === 'true-1to1' || !stLive
        ? dScene * metersPerSceneUnit
        : Math.hypot(camXAU - stLive.xAU, camYAU - stLive.yAU, camZAU - stLive.zAU) * AU_METERS;

    updates.push({
      id: pid,
      visible: true,
      screenX: sx,
      screenY: sy,
      radiusM: pRigid.radiusM,
      distanceM,
      fovDeg: liveFovDeg,
      isSelected: selectedId === pid,
    });
  }

  controller.applyFrame(updates, viewportHeightPx, markerMode);
}
