/**
 * Focused NASA Trek WMTS surface tile streaming controller extracted from simulationTick.
 * Streams Moon LRO albedo and switchable Mars Viking true-color / MOLA elevation tiles
 * directly into rotating body-local spherical patch overlays with clean disposal on swap.
 */

import * as THREE from 'three';
import { CELESTIAL_BODIES } from '../astronomy/planetsData';
import type { MarsLayerMode } from '../components/AutoMarkersOverlay';
import {
  createTrekTilePatchOverlay,
  type TrekPatchOverlayHandle,
  type TrekTileRuntimeHandle,
} from './trekTileRuntime';

export interface SurfaceTilesController {
  update: (params: {
    active: boolean;
    nowMs: number;
    camera: THREE.PerspectiveCamera;
    viewportHeightPx: number;
    marsLayer: MarsLayerMode;
    moonAsm?: { mesh?: THREE.Object3D; sceneRadius: number } | null;
    marsAsm?: { root?: THREE.Object3D; surfaceMesh?: THREE.Object3D } | null;
  }) => void;
  dispose: () => void;
}

export function createSurfaceTilesController(
  trekTileRuntime: TrekTileRuntimeHandle
): SurfaceTilesController {
  let moonOverlay: TrekPatchOverlayHandle | null = null;
  let marsOverlay: TrekPatchOverlayHandle | null = null;
  let activeMarsLayer: MarsLayerMode | null = null;
  const worldPosScratch = new THREE.Vector3();
  const localDirScratch = new THREE.Vector3();

  const update: SurfaceTilesController['update'] = ({
    active,
    nowMs,
    camera,
    viewportHeightPx,
    marsLayer,
    moonAsm,
    marsAsm,
  }) => {
    if (!active) return;

    if (activeMarsLayer !== null && activeMarsLayer !== marsLayer) {
      marsOverlay?.clear();
    }
    activeMarsLayer = marsLayer;

    const fovRad = THREE.MathUtils.degToRad(camera.fov || 48);
    const pxPerRad = viewportHeightPx / (2 * Math.tan(fovRad * 0.5));

    if (moonAsm?.mesh) {
      moonAsm.mesh.getWorldPosition(worldPosScratch);
      const dMoon = Math.max(0.01, camera.position.distanceTo(worldPosScratch));
      const pxMoon = 2 * Math.asin(Math.min(1, moonAsm.sceneRadius / dMoon)) * pxPerRad;
      if (pxMoon >= 120) {
        if (!moonOverlay) {
          moonOverlay = createTrekTilePatchOverlay(moonAsm.sceneRadius, 'moon-trek-patches');
          moonAsm.mesh.add(moonOverlay.group);
        }
        localDirScratch.copy(camera.position);
        moonAsm.mesh.worldToLocal(localDirScratch);
        if (localDirScratch.lengthSq() > 1e-8) localDirScratch.normalize();
        trekTileRuntime.update({
          layerId: 'moon-lro',
          cameraDirFromBody: [localDirScratch.x, localDirScratch.y, localDirScratch.z],
          bodyPixelDiameter: pxMoon,
          nowMs,
          onTileReady: (id, z, r, c, tex) => moonOverlay?.attachTile(id, z, r, c, tex),
          onTileEvict: (id) => moonOverlay?.removeTile(id),
        });
      }
    }

    if (marsAsm?.root && marsAsm.surfaceMesh) {
      marsAsm.root.getWorldPosition(worldPosScratch);
      const dMars = Math.max(0.01, camera.position.distanceTo(worldPosScratch));
      const pxMars = 2 * Math.asin(Math.min(1, CELESTIAL_BODIES.mars.sceneRadius / dMars)) * pxPerRad;
      if (pxMars >= 120) {
        if (!marsOverlay) {
          marsOverlay = createTrekTilePatchOverlay(
            CELESTIAL_BODIES.mars.sceneRadius,
            'mars-trek-patches'
          );
          marsAsm.surfaceMesh.add(marsOverlay.group);
        }
        localDirScratch.copy(camera.position);
        marsAsm.surfaceMesh.worldToLocal(localDirScratch);
        if (localDirScratch.lengthSq() > 1e-8) localDirScratch.normalize();
        trekTileRuntime.update({
          layerId: marsLayer,
          cameraDirFromBody: [localDirScratch.x, localDirScratch.y, localDirScratch.z],
          bodyPixelDiameter: pxMars,
          nowMs,
          onTileReady: (id, z, r, c, tex) => marsOverlay?.attachTile(id, z, r, c, tex),
          onTileEvict: (id) => marsOverlay?.removeTile(id),
        });
      }
    }
  };

  const dispose = () => {
    moonOverlay?.dispose();
    marsOverlay?.dispose();
    moonOverlay = null;
    marsOverlay = null;
  };

  return { update, dispose };
}
