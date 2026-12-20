/**
 * Throttled HUD & observatory telemetry snapshot emitter extracted from simulationTick.
 */

import * as THREE from 'three';
import { PLANET_ORDER, type CelestialBodyId } from '../astronomy/planetsData';
import {
  computeBodyAstrophysics,
  computeSolarBarycenterOffset,
  julianDateToDate,
  type BodyAstrophysicsTelemetry,
  type HeliocentricState,
} from '../astronomy/ephemeris';
import type { GalacticState } from '../astronomy/galactic';
import type { SimulationSnapshot, ViewMode } from './solarTypes';
import type { SolarEngineTelemetry } from './solarWasmBridge';
import { getCanonicalCameraDistanceUnits } from './cameraZoomEasing';

export function emitHudSnapshot(params: {
  simJd: number;
  latestStates: Partial<Record<CelestialBodyId, HeliocentricState>>;
  latestPhysics: Partial<Record<CelestialBodyId, BodyAstrophysicsTelemetry>>;
  curGalState: GalacticState;
  latestExoticStates: SimulationSnapshot['exoticStates'];
  latestMatrixProbe: SimulationSnapshot['matrixProbe'];
  camera: THREE.PerspectiveCamera;
  viewMode: ViewMode;
  solarGroupPos: THREE.Vector3;
  scratchForward: THREE.Vector3;
  scratchDelta: THREE.Vector3;
  engineTelemetry?: SolarEngineTelemetry;
  emitTick: (snapshot: SimulationSnapshot) => void;
}) {
  const {
    simJd,
    latestStates,
    latestPhysics,
    curGalState,
    latestExoticStates,
    latestMatrixProbe,
    camera,
    viewMode,
    solarGroupPos,
    scratchForward,
    scratchDelta,
    engineTelemetry,
    emitTick,
  } = params;

  for (const pId of PLANET_ORDER) {
    if (latestStates[pId]) {
      latestPhysics[pId] = computeBodyAstrophysics(pId, latestStates[pId]!, latestStates);
    }
  }
  if (latestStates.comet) {
    latestPhysics.comet = computeBodyAstrophysics('comet', latestStates.comet, latestStates);
  }
  const latestBarycenter = computeSolarBarycenterOffset(latestStates);
  camera.getWorldDirection(scratchForward);
  const azDeg = (Math.atan2(scratchForward.x, -scratchForward.z) * 180) / Math.PI;
  const elDeg = (Math.asin(Math.max(-1, Math.min(1, scratchForward.y))) * 180) / Math.PI;

  emitTick({
    julianDate: simJd,
    utcDate: julianDateToDate(simJd),
    planetStates: { ...latestStates },
    planetaryPhysics: { ...latestPhysics },
    barycenterOffset: latestBarycenter,
    galacticState: curGalState,
    exoticStates: { ...latestExoticStates },
    matrixProbe: latestMatrixProbe,
    cameraAzimuthDeg: azDeg,
    cameraElevationDeg: elDeg,
    cameraDistanceUnits: getCanonicalCameraDistanceUnits(
      viewMode,
      camera.position,
      solarGroupPos,
      scratchDelta
    ),
    engineTelemetry: engineTelemetry ? { ...engineTelemetry } : undefined,
  });

  return latestBarycenter;
}
