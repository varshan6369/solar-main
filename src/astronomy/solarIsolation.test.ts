import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Two-Tier Solar System Isolation Lock:
 *
 * Tier 1 — FROZEN_RENDER (byte-exact SHA-256, zero drift allowed).
 * Tier 2 — SHARED_ASTRONOMY (additive-only, existing export surface locked;
 *          new exports permitted, changed/removed exports fail).
 */
const FROZEN_RENDER_SHA256: Readonly<Record<string, string>> = {
  'src/three/celestialModels.ts':
    '265b09e2888006545e9599e4e4cb525c7f3ac661c70d6ecaa33db815295c3532',
  'src/three/spacecraftModels.ts':
    '1588efb8b068af4b5177d7ead39d8e8868aada98f5fc3d94a6ea969c0820b6cb',
  'src/three/proceduralTextures.ts':
    'a4677cd987103867192c271ba6f0e46ddbe21c563c4e79b6ab9947b167fa1e98',
  'src/three/cometModels.ts':
    '2ae17cf2a36fe456395e1e31f0d92235f67d3ea70d45f60e48c9f04f17f37a8b',
  'src/three/milkyWayModels.ts':
    'a148ed1a780bfc40713dcf59dcb104f4a64b772946a6b079dd3a4c6f990434bd',
  'src/three/stellarModels.ts':
    'fcabc8dc39b8f382c3f1e5db9c116c3a13ae239d13be9bd778e8a16172afd9ee',
  'src/three/quasarModels.ts':
    '818f2567fa26c8644f4c9139cd12efca3ff0dcfa361cb8994bd47756c12771cd',
  'src/three/bodyCollision.ts':
    '1d74caf7692d615efd876045ad919f54110858bab6a3c64498cae3a5e0dc9d6e',
  'src/physics/celestialRigidBodies.ts':
    'c568941846667c1363a534a97a9ccb45af6deb84b8fed93aa034edec060ed64b',
  'src/three/playerSpaceship.ts':
    '146aaad20d0bd066d0a3b3061c326722a4a850cfef09b6ce81eca420af1170d0',
  'src/three/simulationTick.ts':
    '9de1db75855777090821d79c61e4d90bc227659c317981e8f3197285a089ff91',
  'src/three/sceneSetup.ts':
    '0365be1462d03273dec9ede03a15e40c0967600e827b39ba546863a6b3bd63a9',
};

const SHARED_ASTRONOMY_REQUIRED_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'src/astronomy/floatingOrigin.ts': [
    'AU_METERS', 'AU_KM', 'PARSEC_METERS', 'LY_METERS', 'MPC_METERS', 'GLY_METERS',
    'SOLAR_RADIUS_M', 'EARTH_RADIUS_M', 'MOON_MEAN_DISTANCE_M', 'SPEED_OF_LIGHT_MS',
    'J2000_OBLIQUITY_RAD', 'UniverseOriginFrame', 'AutoMarkerPhase', 'Vec3d',
    'FloatingOriginFrame', 'AutoMarkerState', 'ICRS_TO_GALACTIC_MATRIX',
    'icrsSphericalToCartesian', 'icrsToGalactic', 'galacticToIcrs',
    'icrsToEclipticJ2000', 'eclipticJ2000ToIcrs', 'galacticCartesianToLonLat',
    'worldToCameraRelative', 'eclipticAuToMetersVec3', 'computeAngularDiameterRad',
    'computeAutoMarkerState', 'computeScaleAdaptiveSpeedMs', 'computeLightTimeSeconds',
    'formatPrecisionDistance', 'formatLightTime', 'distanceVec3d', 'angularSeparationDeg',
  ],
  'src/astronomy/ephemeris.ts': [
    'EclipsePrediction', 'HeliocentricState', 'dateToJulianDate', 'julianDateToDate',
    'normalizeDeg', 'normalizeSignedDeg', 'solveEccentricAnomaly', 'auToSceneRadius',
    'TRUE_AU_SCENE_UNITS', 'METERS_PER_SOLAR_SCENE_UNIT', 'eclipticAuToTrueScalePosition',
    'eclipticAuToScenePosition', 'computeStateFromElements', 'computePlanetState',
    'computeMoonGeocentricEclipticAU', 'searchNextSolarEclipse', 'searchNextLunarEclipse',
    'computeCometState', 'computeCometTailActivity', 'computeCometTailMillionKm',
    'sampleOrbitFromElements', 'sampleOrbitPath', 'sampleCometOrbitPath',
    'OrbitKeyPoints', 'computeOrbitKeyPoints', 'computeOrbitArcFraction',
    'SolarBarycenterTelemetry', 'BodyAstrophysicsTelemetry', 'computeSolarIrradianceWm2',
    'computeRadiationPressureUPa', 'computeGrPrecessionArcsecCentury',
    'computeSolarBarycenterOffset', 'computeBodyAstrophysics',
  ],
  'src/astronomy/coords.ts': [
    'PC_TO_LY', 'DEG_TO_RAD', 'RAD_TO_DEG', 'ARCSEC_TO_RAD', 'KM_S_PER_ARCSEC_YR_PC',
    'OBLIQUITY_J2000_DEG', 'OBLIQUITY_J2000_RAD', 'Vec3Coords', 'RaDecDist',
    'lyToPc', 'pcToLy', 'lookbackYearsFromDistanceLy', 'formatLookbackTime',
    'raHmsToHours', 'decDmsToDeg', 'formatRaHMS', 'formatDecDMS', 'radecToVec3',
    'vec3ToRaDecDist', 'computeTransverseVelocityKmS',
    'computeProperMotionVectorLyPerYear', 'parseRaInput', 'parseDecInput',
    'icrsToEclipticVec3', 'eclipticToIcrsVec3',
  ],
  'src/astronomy/planetsData.ts': [
    'PlanetId', 'MoonId', 'SpacecraftId', 'RegionId', 'CometId', 'ExoticBodyId',
    'CelestialBodyId', 'OrbitalElementsJ2000', 'MoonSpec', 'SpacecraftSpec',
    'RegionSpec', 'CometSpec', 'CelestialBodyData', 'MOONS_BY_ID', 'SPACECRAFT_BY_ID',
    'REGIONS_BY_ID', 'CELESTIAL_BODIES', 'BODY_ORDER', 'PLANET_ORDER', 'COMETS_BY_ID',
    'COMET_ORDER', 'SPACECRAFT_ORDER', 'isPlanetOrSun', 'isMoonId', 'isSpacecraftId',
    'isRegionId', 'isCometId', 'GalacticOrbitParams', 'LocalCompanionOrbitParams',
    'ExoticBodySpec', 'EXOTIC_BODIES_BY_ID', 'EXOTIC_ORDER', 'isExoticBodyId',
  ],
};

test('Tier 1 FROZEN_RENDER modules remain byte-for-byte unchanged (SHA-256)', () => {
  const repoRoot = process.cwd();
  for (const [relPath, expectedHash] of Object.entries(FROZEN_RENDER_SHA256)) {
    const absPath = path.resolve(repoRoot, relPath);
    const bytes = fs.readFileSync(absPath);
    const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(
      actualHash,
      expectedHash,
      `FROZEN_RENDER violation: ${relPath} modified (expected ${expectedHash}, got ${actualHash})`
    );
  }
});

test('Tier 2 SHARED_ASTRONOMY modules preserve every locked export (additive-only)', () => {
  const repoRoot = process.cwd();
  for (const [relPath, requiredExports] of Object.entries(SHARED_ASTRONOMY_REQUIRED_EXPORTS)) {
    const absPath = path.resolve(repoRoot, relPath);
    const src = fs.readFileSync(absPath, 'utf8');
    const present = new Set(
      [...src.matchAll(/^export\s+(?:const|let|function|class|type|interface|enum)\s+([A-Za-z0-9_]+)/gm)].map(
        (m) => m[1]
      )
    );
    for (const sym of requiredExports) {
      assert.ok(present.has(sym), `SHARED_ASTRONOMY export removed/renamed: ${relPath}#${sym}`);
    }
  }
});
