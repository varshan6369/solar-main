/**
 * Focused ephemeris & scale synchronization module extracted from simulationTick.
 * Handles:
 * - JPL Horizons live Float64 Hermite vector hydration per reference frame (heliocentric vs SSB)
 * - Orbit path resampling when switching between 1:1 Spacing and Compact layout
 * - Asteroid / Kuiper belt proportional scaling
 * - Updating planet scene positions, ecliptic longitudes, and N-body mass inputs
 */

import * as THREE from 'three';
import { CELESTIAL_BODIES, PLANET_ORDER, type CelestialBodyId } from '../astronomy/planetsData';
import {
  auToSceneRadius,
  computeOrbitKeyPoints,
  computePlanetState,
  eclipticAuToScenePosition,
  eclipticAuToTrueScalePosition,
  sampleCometOrbitPath,
  sampleOrbitPath,
  TRUE_AU_SCENE_UNITS,
  type HeliocentricState,
} from '../astronomy/ephemeris';
import {
  ensureHorizonsPlanetVectorsHydrated,
  sampleLivePlanetHorizons,
} from '../astronomy/horizonsCache';
import type { EphemerisFrame } from '../astronomy/horizonsVectors';
import type { ScaleMode } from '../components/AutoMarkersOverlay';
import { attachOrbitArcLengthAttribute } from './orbitPulseShader';

export interface EphemerisSyncState {
  lastScaleMode: ScaleMode;
  lastFrame: EphemerisFrame | null;
}

export function createEphemerisSyncState(): EphemerisSyncState {
  return {
    lastScaleMode: 'comparison',
    lastFrame: null,
  };
}

export function syncSolarEphemerisFrame(params: {
  syncState: EphemerisSyncState;
  simJd: number;
  scaleMode: ScaleMode;
  ephemerisFrame: EphemerisFrame;
  planets: Record<
    string,
    { root?: THREE.Object3D; orbitLine?: THREE.Line; orbitGuides?: THREE.Group } | undefined
  >;
  asteroidBelt: THREE.Object3D;
  kuiperBelt: THREE.Object3D;
  asteroidBeltPhysics?: { setScaleMode: (mode: ScaleMode) => void };
  kuiperBeltPhysics?: { setScaleMode: (mode: ScaleMode) => void };
  eclipticGrid?: THREE.Group;
  cometOrbitLine?: THREE.Line;
  latestStates: Partial<Record<CelestialBodyId, HeliocentricState>>;
  massInputs: Array<{ x: number; z: number; massWeight: number }>;
  planetMassWeights: Record<string, number>;
}): { sunOffsetAU: { x: number; y: number; z: number } | null } {
  const {
    syncState,
    simJd,
    scaleMode,
    ephemerisFrame,
    planets,
    asteroidBelt,
    kuiperBelt,
    asteroidBeltPhysics,
    kuiperBeltPhysics,
    eclipticGrid,
    cometOrbitLine,
    latestStates,
    massInputs,
    planetMassWeights,
  } = params;

  if (syncState.lastFrame !== ephemerisFrame) {
    syncState.lastFrame = ephemerisFrame;
    ensureHorizonsPlanetVectorsHydrated(ephemerisFrame);
  }

  if (scaleMode !== syncState.lastScaleMode) {
    syncState.lastScaleMode = scaleMode;
    for (const id of PLANET_ORDER) {
      const p = planets[id];
      if (!p?.orbitLine) continue;
      const nextPts = sampleOrbitPath(id, simJd, 240, scaleMode);
      if (nextPts.length > 0) {
        p.orbitLine.geometry.setAttribute('position', new THREE.BufferAttribute(nextPts, 3));
        p.orbitLine.geometry.attributes.position.needsUpdate = true;
        attachOrbitArcLengthAttribute(p.orbitLine.geometry, true);
        p.orbitLine.geometry.computeBoundingSphere();
      }
      const el = CELESTIAL_BODIES[id]?.elements;
      if (p.orbitGuides && el) {
        const keyPts = computeOrbitKeyPoints(el, simJd, scaleMode);
        for (const child of p.orbitGuides.children) {
          const pt =
            child.name === 'perihelion'
              ? keyPts.perihelion
              : child.name === 'aphelion'
                ? keyPts.aphelion
                : child.name === 'ascendingNode'
                  ? keyPts.ascendingNode
                  : child.name === 'descendingNode'
                    ? keyPts.descendingNode
                    : null;
          if (pt) {
            child.position.set(pt.sceneX, pt.sceneY, pt.sceneZ);
          }
        }
      }
    }
    if (asteroidBeltPhysics) {
      asteroidBeltPhysics.setScaleMode(scaleMode);
    } else {
      asteroidBelt.scale.setScalar(scaleMode === 'true-1to1' ? 1.56 : 1.0);
    }
    if (kuiperBeltPhysics) {
      kuiperBeltPhysics.setScaleMode(scaleMode);
    } else {
      kuiperBelt.scale.setScalar(scaleMode === 'true-1to1' ? 5.0 : 1.0);
    }
    if (eclipticGrid) {
      for (const child of eclipticGrid.children) {
        const au = child.userData?.au;
        if (typeof au === 'number' && au > 0) {
          const baseR = auToSceneRadius(au);
          const targetR = scaleMode === 'true-1to1' ? au * TRUE_AU_SCENE_UNITS : baseR;
          if (baseR > 1e-4) {
            child.scale.setScalar(targetR / baseR);
          }
        } else if (typeof child.userData?.maxAu === 'number') {
          const maxAu = child.userData.maxAu as number;
          const baseR = auToSceneRadius(maxAu);
          const targetR = scaleMode === 'true-1to1' ? maxAu * TRUE_AU_SCENE_UNITS : baseR;
          if (baseR > 1e-4) {
            child.scale.setScalar(targetR / baseR);
          }
        }
      }
    }
    if (cometOrbitLine) {
      const nextCometPts = sampleCometOrbitPath('comet', simJd, 256, scaleMode);
      if (nextCometPts.length > 0) {
        cometOrbitLine.geometry.setAttribute('position', new THREE.BufferAttribute(nextCometPts, 3));
        cometOrbitLine.geometry.attributes.position.needsUpdate = true;
        attachOrbitArcLengthAttribute(cometOrbitLine.geometry, true);
        cometOrbitLine.geometry.computeBoundingSphere();
      }
    }
  }

  // Optional live Solar System Barycenter offset of the Sun itself (`CENTER='500@0'`)
  const liveSun =
    ephemerisFrame === 'ssb' ? sampleLivePlanetHorizons('sun', simJd, 'ssb') : null;
  const sunOffsetAU = liveSun
    ? { x: liveSun.xAU, y: liveSun.yAU, z: liveSun.zAU }
    : null;

  massInputs.length = 0;
  for (const id of PLANET_ORDER) {
    const p = planets[id];
    const st = computePlanetState(id, simJd);
    if (!p?.root || !st || !CELESTIAL_BODIES[id]) continue;

    const live = sampleLivePlanetHorizons(id, simJd, ephemerisFrame);
    if (live) {
      const distAU = Math.hypot(live.xAU, live.yAU, live.zAU);
      st.xAU = live.xAU;
      st.yAU = live.yAU;
      st.zAU = live.zAU;
      st.distanceAU = distAU;
      st.distanceMillionKm = distAU * 149.5978707;
      st.orbitalVelocityKmS = live.speedKmS;
      st.eclipticLongitudeDeg = ((Math.atan2(live.yAU, live.xAU) * 180) / Math.PI + 360) % 360;
    } else if (ephemerisFrame === 'ssb' && sunOffsetAU) {
      // Maintain coherent frame if a planet temporarily falls back analytically while Sun SSB is live
      st.xAU += sunOffsetAU.x;
      st.yAU += sunOffsetAU.y;
      st.zAU += sunOffsetAU.z;
    }

    if (scaleMode === 'true-1to1') {
      const mapped = eclipticAuToTrueScalePosition(st.xAU, st.yAU, st.zAU);
      st.sceneX = mapped.sceneX;
      st.sceneY = mapped.sceneY;
      st.sceneZ = mapped.sceneZ;
    } else if (live || (ephemerisFrame === 'ssb' && sunOffsetAU)) {
      const mapped = eclipticAuToScenePosition(st.xAU, st.yAU, st.zAU);
      st.sceneX = mapped.sceneX;
      st.sceneY = mapped.sceneY;
      st.sceneZ = mapped.sceneZ;
    }

    if (
      !Number.isFinite(st.sceneX) ||
      !Number.isFinite(st.sceneY) ||
      !Number.isFinite(st.sceneZ)
    ) {
      continue;
    }
    latestStates[id] = st;
    p.root.position.set(st.sceneX, st.sceneY, st.sceneZ);
    massInputs.push({
      x: st.sceneX,
      z: st.sceneZ,
      massWeight: planetMassWeights[id] ?? 1,
    });
  }

  return { sunOffsetAU };
}
