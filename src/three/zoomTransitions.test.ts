import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  computeShowNbInSolarHysteresis,
  SHOW_NB_IN_SOLAR_ENTER_DIST,
  SHOW_NB_IN_SOLAR_EXIT_DIST,
  SOLAR_BRIDGE_BOWSHOCK_R,
  SOLAR_BRIDGE_FADE_END,
  SOLAR_BRIDGE_FADE_START,
  SOLAR_BRIDGE_HELIOPAUSE_R,
  SOLAR_BRIDGE_TERMINATION_R,
  SOLAR_TO_NB_SCALE,
  SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD,
} from './solarSkyBridge';
import { computeLogDistanceVelocityScale } from './cameraZoomEasing';
import {
  computeDynamicCameraFrustum,
  MAX_SAFE_DEPTH_RATIO,
  WARP_SAFE_DEPTH_RATIO,
} from './cameraFrustum';
import { syncCanvasCameraFrustum } from './SolarSystemCanvas';
import {
  auToSceneRadius,
  TRUE_AU_SCENE_UNITS,
  sampleOrbitPath,
  sampleCometOrbitPath,
  dateToJulianDate,
} from '../astronomy/ephemeris';
import { COMET_ORDER, PLANET_ORDER } from '../astronomy/planetsData';

test('solar bridge boundaries are strictly ordered and clear the Kuiper Belt outer edge', () => {
  const kuiperOuterTrueUnits = 44.0 * TRUE_AU_SCENE_UNITS;
  assert.ok(
    SOLAR_BRIDGE_TERMINATION_R < SOLAR_BRIDGE_HELIOPAUSE_R,
    'termination shock must sit inside heliopause'
  );
  assert.ok(
    SOLAR_BRIDGE_HELIOPAUSE_R < SOLAR_BRIDGE_BOWSHOCK_R,
    'heliopause must sit inside bow shock'
  );
  assert.ok(
    SOLAR_BRIDGE_FADE_START < SOLAR_BRIDGE_FADE_END,
    'bridge fade start must precede fade end'
  );
  assert.ok(
    kuiperOuterTrueUnits < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    `Kuiper outer edge (${kuiperOuterTrueUnits}) must sit inside handoff (${SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD})`
  );
  assert.ok(
    SOLAR_BRIDGE_FADE_END < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    'bridge fade must finish before handoff'
  );
});

test('bidirectional Solar <-> Neighborhood handoff has clean positive hysteresis', () => {
  const returnUnits = NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * SOLAR_TO_NB_SCALE;
  assert.ok(
    returnUnits < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    `return (${returnUnits}) must be strictly below exit (${SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD})`
  );
  const deadband = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD - returnUnits;
  assert.ok(deadband >= 40, `hysteresis deadband (${deadband}) should be >= 40 units`);
});

test('computeShowNbInSolarHysteresis enters at 285, latches through 252..285, exits below 252', () => {
  assert.equal(SHOW_NB_IN_SOLAR_ENTER_DIST, 285);
  assert.equal(SHOW_NB_IN_SOLAR_EXIT_DIST, 252);
  assert.equal(computeShowNbInSolarHysteresis(284.9, false, 'solar', false), false);
  assert.equal(computeShowNbInSolarHysteresis(285, false, 'solar', false), true);
  assert.equal(computeShowNbInSolarHysteresis(269.2, true, 'solar', false), true);
  assert.equal(computeShowNbInSolarHysteresis(252, true, 'solar', false), true);
  assert.equal(computeShowNbInSolarHysteresis(251.9, true, 'solar', false), false);
  assert.equal(computeShowNbInSolarHysteresis(400, true, 'solar', true), false);
  assert.equal(computeShowNbInSolarHysteresis(400, true, 'neighborhood', false), false);
});

test('zoom velocity scaling is continuous across all cosmic tier seams and strictly positive', () => {
  const nbEntryLy = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD / SOLAR_TO_NB_SCALE;

  const vSolarExit = computeLogDistanceVelocityScale(SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD, 'solar');
  const vNbEntry = computeLogDistanceVelocityScale(nbEntryLy, 'neighborhood');
  assert.ok(
    Math.abs(vSolarExit - vNbEntry) < 1e-4,
    `solar exit (${vSolarExit}) != neighborhood entry (${vNbEntry})`
  );

  const vNbExit = computeLogDistanceVelocityScale(2200, 'neighborhood');
  const vMwEntry = computeLogDistanceVelocityScale(44, 'milkyway');
  assert.ok(
    Math.abs(vNbExit - vMwEntry) < 1e-4,
    `neighborhood exit (${vNbExit}) != milkyway entry (${vMwEntry})`
  );

  const vMwExit = computeLogDistanceVelocityScale(540, 'milkyway');
  const vLgEntry = computeLogDistanceVelocityScale(18, 'localgroup');
  assert.ok(
    Math.abs(vMwExit - vLgEntry) < 1e-2,
    `milkyway exit (${vMwExit}) != localgroup entry (${vLgEntry})`
  );

  // Sample across wide distance sweep
  for (const mode of ['solar', 'neighborhood', 'milkyway', 'localgroup', 'virgo', 'cosmicweb'] as const) {
    for (const d of [0.05, 0.5, 1.5, 10, 100, 500, 920, 2200]) {
      const v = computeLogDistanceVelocityScale(d, mode);
      assert.ok(Number.isFinite(v) && v > 0, `invalid velocity scale ${v} for ${mode} @ ${d}`);
    }
  }
});

test('dynamic camera frustum stays finite, positive, and spans outer Solar preview', () => {
  for (const dist of [285, 520, 760, 850, SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD, 1020]) {
    const f = computeDynamicCameraFrustum({
      viewMode: 'solar',
      isWarping: false,
      showNbInSolar: true,
      camDistOrigin: dist,
      solarCamDistSun: dist,
      focusDist: dist,
      nearestSolidDist: Math.max(40, dist - 20),
      hasCloseSelection: false,
    });
    assert.ok(Number.isFinite(f.near) && f.near > 0, `invalid near ${f.near} at ${dist}`);
    assert.ok(Number.isFinite(f.far) && f.far > f.near, `invalid far ${f.far} at ${dist}`);
    if (dist >= 520) {
      assert.ok(f.far >= 40_000, `outer Solar preview far (${f.far}) should reach >= 40,000`);
    }
  }

  // Close-up planet check
  const close = computeDynamicCameraFrustum({
    viewMode: 'solar',
    isWarping: false,
    showNbInSolar: false,
    camDistOrigin: 18,
    solarCamDistSun: 18,
    focusDist: 2.5,
    nearestSolidDist: 1.5,
    hasCloseSelection: true,
  });
  assert.ok(close.near > 0 && close.near < 1 && close.far > 3600);
});

test('all 8 cosmic tiers obey 24-bit depth ratio ceiling and Fly Mode bounds camera near', () => {
  const tiers = [
    'solar',
    'neighborhood',
    'milkyway',
    'localgroup',
    'virgo',
    'supercluster',
    'cosmicweb',
    'universe',
  ] as const;

  for (const viewMode of tiers) {
    for (const spaceshipActive of [false, true]) {
      const f = computeDynamicCameraFrustum({
        viewMode,
        isWarping: false,
        showNbInSolar: viewMode === 'solar',
        camDistOrigin: 1200,
        solarCamDistSun: viewMode === 'solar' ? 850 : 1200,
        focusDist: 800,
        nearestSolidDist: 600,
        hasCloseSelection: false,
        spaceshipActive,
      });
      const ratio = f.far / f.near;
      assert.ok(
        ratio <= MAX_SAFE_DEPTH_RATIO + 1,
        `${viewMode} (ship=${spaceshipActive}) far/near ratio ${ratio.toFixed(0)} exceeded ${MAX_SAFE_DEPTH_RATIO}`
      );
      if (spaceshipActive) {
        assert.ok(f.near <= 1.8 + 1e-6, `${viewMode} Fly Mode near (${f.near}) must stay <= 1.8`);
      }
    }
  }
});

test('high-warp cosmic transitions tighten depth ratio cleanly with continuous entry/exit planes', () => {
  assert.ok(WARP_SAFE_DEPTH_RATIO < MAX_SAFE_DEPTH_RATIO);
  const warpStages = [
    'solar',
    'neighborhood',
    'milkyway',
    'ton618',
    'stephenson-218',
    'localgroup',
    'virgo',
    'supercluster',
    'cosmicweb',
    'universe',
  ] as const;

  for (const viewMode of warpStages) {
    for (const spaceshipActive of [false, true]) {
      const rest = computeDynamicCameraFrustum({
        viewMode,
        isWarping: false,
        showNbInSolar: false,
        camDistOrigin: 720,
        solarCamDistSun: 720,
        focusDist: 420,
        nearestSolidDist: 380,
        hasCloseSelection: false,
        spaceshipActive,
      });
      const entry = computeDynamicCameraFrustum({
        viewMode,
        isWarping: true,
        warpProgress: 0,
        showNbInSolar: false,
        camDistOrigin: 720,
        solarCamDistSun: 720,
        focusDist: 420,
        nearestSolidDist: 380,
        hasCloseSelection: false,
        spaceshipActive,
      });
      const exit = computeDynamicCameraFrustum({
        viewMode,
        isWarping: true,
        warpProgress: 1,
        showNbInSolar: false,
        camDistOrigin: 720,
        solarCamDistSun: 720,
        focusDist: 420,
        nearestSolidDist: 380,
        hasCloseSelection: false,
        spaceshipActive,
      });
      assert.ok(Math.abs(entry.near - rest.near) < 1e-9, `${viewMode} u=0 near discontinuity`);
      assert.ok(Math.abs(entry.far - rest.far) < 1e-9, `${viewMode} u=0 far discontinuity`);
      assert.ok(Math.abs(exit.near - rest.near) < 1e-9, `${viewMode} u=1 near discontinuity`);
      assert.ok(Math.abs(exit.far - rest.far) < 1e-9, `${viewMode} u=1 far discontinuity`);

      for (const warpProgress of [0.25, 0.5, 0.75, undefined] as const) {
        const mid = computeDynamicCameraFrustum({
          viewMode,
          isWarping: true,
          warpProgress,
          showNbInSolar: false,
          camDistOrigin: viewMode === 'ton618' ? 1420 : 720,
          solarCamDistSun: 720,
          focusDist: 420,
          nearestSolidDist: 380,
          hasCloseSelection: false,
          spaceshipActive,
        });
        assert.ok(Number.isFinite(mid.near) && mid.near > 0);
        assert.ok(Number.isFinite(mid.far) && mid.far > mid.near);
        if (warpProgress === 0.5 || warpProgress === undefined) {
          const ratio = mid.far / mid.near;
          assert.ok(
            ratio <= WARP_SAFE_DEPTH_RATIO + 1,
            `${viewMode} peak-warp ratio (${ratio.toFixed(0)}) exceeded ${WARP_SAFE_DEPTH_RATIO}`
          );
        }
        if (spaceshipActive) {
          assert.ok(mid.near <= 1.8 + 1e-6, `${viewMode} Fly Mode warp near (${mid.near}) exceeded 1.8`);
        }
      }
    }
  }
});

test('orbital radii preserve strict monotonic ordering in both scale modes', () => {
  const milestonesAU = [
    0.387, // Mercury
    0.723, // Venus
    1.0, // Earth
    1.524, // Mars
    2.15, // Main Belt inner
    3.3, // Main Belt outer
    5.204, // Jupiter
    9.582, // Saturn
    19.201, // Uranus
    30.047, // Neptune
    32.5, // Kuiper inner
    44.0, // Kuiper outer
  ];

  // comparison mode
  let prevComp = 0;
  for (const au of milestonesAU) {
    const r = auToSceneRadius(au);
    assert.ok(Number.isFinite(r) && r > prevComp, `comparison radius not increasing at ${au} AU (${r} <= ${prevComp})`);
    prevComp = r;
  }
  assert.ok(prevComp < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);

  // true-1to1 mode
  let prevTrue = 0;
  for (const au of milestonesAU) {
    const r = au * TRUE_AU_SCENE_UNITS;
    assert.ok(Number.isFinite(r) && r > prevTrue, `true-1to1 radius not increasing at ${au} AU (${r} <= ${prevTrue})`);
    prevTrue = r;
  }
  assert.ok(prevTrue < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);
});

test('orbit path samplers produce finite buffers with exact vertex counts in both scale modes', () => {
  const jd = dateToJulianDate(new Date('2026-06-21T12:00:00Z'));
  const planetSegs = 240;
  const cometSegs = 256;

  for (const scaleMode of ['comparison', 'true-1to1'] as const) {
    for (const pid of PLANET_ORDER) {
      const buf = sampleOrbitPath(pid, jd, planetSegs, scaleMode);
      assert.equal(buf.length, planetSegs * 3, `${pid} (${scaleMode}) vertex count mismatch`);
      for (let i = 0; i < buf.length; i++) {
        assert.ok(Number.isFinite(buf[i]), `non-finite coord in ${pid} (${scaleMode}) at ${i}`);
      }
    }
    for (const cid of COMET_ORDER) {
      const buf = sampleCometOrbitPath(cid, jd, cometSegs, scaleMode);
      assert.equal(buf.length, cometSegs * 3, `${cid} (${scaleMode}) vertex count mismatch`);
      for (let i = 0; i < buf.length; i++) {
        assert.ok(Number.isFinite(buf[i]), `non-finite coord in ${cid} (${scaleMode}) at ${i}`);
      }
    }
  }
});

test('simulationTick never traps Solar zoom below SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD', () => {
  const srcPath = path.resolve(process.cwd(), 'src/three/simulationTick.ts');
  const src = fs.readFileSync(srcPath, 'utf8');

  // Guard against any future literal cap below the handoff threshold
  assert.ok(
    !/controls\.maxDistance\s*=\s*810\b/.test(src),
    'simulationTick.ts must not hardcode controls.maxDistance = 810'
  );
  assert.ok(
    !/curViewMode\s*===\s*'solar'\s*\?\s*810\b/.test(src),
    'simulationTick.ts must not hardcode solar maxZoomDist = 810'
  );
  assert.ok(
    src.includes('SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.18'),
    'solar zoom ceiling should derive from SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD'
  );
  assert.ok(
    src.includes('warpProgress: liveWarpActive ? warpState.progress : undefined'),
    'simulationTick.ts must forward warpProgress to computeDynamicCameraFrustum'
  );
  assert.ok(
    src.includes('cosmicScaleWarpFactor'),
    'simulationTick.ts must forward cosmicScaleWarpFactor during high-warp cosmic scale transitions'
  );
  assert.ok(
    (src.match(/syncCameraFrustumForFrame\(\);/g) ?? []).length >= 2,
    'simulationTick.ts must run syncCameraFrustumForFrame both pre-belt and post-motion'
  );
});

test('cosmicScaleWarpFactor and SolarSystemCanvas.syncCanvasCameraFrustum clamp stale depth ratios on warp entry', () => {
  // Early-warp (u=0.08) tightens ratio well below MAX_SAFE_DEPTH_RATIO even near departure
  const earlyWarp = computeDynamicCameraFrustum({
    viewMode: 'milkyway',
    isWarping: true,
    warpProgress: 0.08,
    showNbInSolar: false,
    camDistOrigin: 120,
    solarCamDistSun: 120,
    focusDist: 28,
    nearestSolidDist: 28,
    hasCloseSelection: false,
  });
  assert.ok(
    earlyWarp.far / earlyWarp.near < MAX_SAFE_DEPTH_RATIO * 0.65,
    `early-warp ratio (${(earlyWarp.far / earlyWarp.near).toFixed(0)}) should tighten promptly`
  );

  // Outer-heliosphere preview during high-warp Cosmic Tour / scale seek tightens 46,000 far bloat
  const solarPreviewRest = computeDynamicCameraFrustum({
    viewMode: 'solar',
    isWarping: false,
    cosmicScaleWarpFactor: 0,
    showNbInSolar: true,
    camDistOrigin: 640,
    solarCamDistSun: 640,
    focusDist: 640,
    nearestSolidDist: 600,
    hasCloseSelection: false,
  });
  const solarPreviewHighWarp = computeDynamicCameraFrustum({
    viewMode: 'solar',
    isWarping: false,
    cosmicScaleWarpFactor: 0.9,
    showNbInSolar: true,
    camDistOrigin: 640,
    solarCamDistSun: 640,
    focusDist: 640,
    nearestSolidDist: 600,
    hasCloseSelection: false,
  });
  assert.ok(
    solarPreviewHighWarp.far / solarPreviewHighWarp.near <
      (solarPreviewRest.far / solarPreviewRest.near) * 0.55,
    'cosmicScaleWarpFactor should significantly compress far/near ratio in outer solar preview'
  );

  // Simulate stale Solar close-up frustum (near=0.02, far=46,000 -> 2,300,000:1!) entering deep-space warp via SolarSystemCanvas
  let projUpdates = 0;
  const mockCamera = {
    near: 0.02,
    far: 46_000,
    position: { x: 180, y: 95, z: 210 },
    updateProjectionMatrix: () => {
      projUpdates += 1;
    },
  };
  const updated = syncCanvasCameraFrustum({
    camera: mockCamera,
    target: { x: 0, y: 0, z: 0 },
    solarOrigin: { x: 0, y: 0, z: 0 },
    viewMode: 'ton618',
    isWarping: true,
    cosmicScaleWarpFactor: 0.85,
    deadband: 0,
  });
  assert.equal(updated, true);
  assert.equal(projUpdates, 1);
  assert.ok(
    mockCamera.far / mockCamera.near <= WARP_SAFE_DEPTH_RATIO * 2.5,
    `syncCanvasCameraFrustum left unsafe warp ratio ${(mockCamera.far / mockCamera.near).toFixed(0)}`
  );

  // Calling again with same state inside deadband avoids redundant updateProjectionMatrix calls
  const updatedAgain = syncCanvasCameraFrustum({
    camera: mockCamera,
    target: { x: 0, y: 0, z: 0 },
    solarOrigin: { x: 0, y: 0, z: 0 },
    viewMode: 'ton618',
    isWarping: true,
    cosmicScaleWarpFactor: 0.85,
    deadband: 0.01,
  });
  assert.equal(updatedAgain, false);
  assert.equal(projUpdates, 1);

  const canvasSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/three/SolarSystemCanvas.tsx'),
    'utf8'
  );
  assert.ok(
    (canvasSrc.match(/syncCanvasCameraFrustum\(/g) ?? []).length >= 5,
    'SolarSystemCanvas.tsx must synchronize camera frustum across warp, seek, tour, and peer follow transitions'
  );
});
