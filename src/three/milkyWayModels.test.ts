import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { GALACTIC_CONSTANTS, lyToGalacticScene } from '../astronomy/galactic';
import { createMilkyWayAssembly } from './milkyWayModels';
import {
  createWarpedGalacticDiskGeometry,
  MILKY_WAY_DISK_RADIUS_UNITS,
  MILKY_WAY_PITCH_ANGLE_RAD,
  sampleGalacticWarpY,
  sampleSpiralTangentAngleRad,
} from './milkyWayShaders';

test('sampleGalacticWarpY stays flat in the inner disk and warps smoothly in outer galaxy', () => {
  assert.equal(sampleGalacticWarpY(0, 0), 0);
  assert.equal(sampleGalacticWarpY(20, 30), 0);
  assert.equal(sampleGalacticWarpY(-30, 30), 0);

  const wPos = sampleGalacticWarpY(95 * Math.cos(2.3), 95 * Math.sin(2.3));
  const wOpp = sampleGalacticWarpY(95 * Math.cos(2.3 + Math.PI), 95 * Math.sin(2.3 + Math.PI));
  assert.ok(Math.abs(wPos) > 1.5, `Expected clear outer warp amplitude, got ${wPos}`);
  assert.ok(wPos * wOpp < 0, `Expected opposite-hemisphere integral-sign warp, got ${wPos} and ${wOpp}`);
});

test('sampleSpiralTangentAngleRad increases smoothly with azimuth', () => {
  const a0 = sampleSpiralTangentAngleRad(40, 0, MILKY_WAY_PITCH_ANGLE_RAD);
  const a90 = sampleSpiralTangentAngleRad(0, 40, MILKY_WAY_PITCH_ANGLE_RAD);
  assert.ok(Math.abs(a90 - a0 - Math.PI * 0.5) < 1e-6);
});

test('createWarpedGalacticDiskGeometry builds valid warped indexed mesh', () => {
  const geo = createWarpedGalacticDiskGeometry(MILKY_WAY_DISK_RADIUS_UNITS, 24, 64, 0, 1.0);
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  assert.ok(pos && norm && uv && geo.index, 'disk geometry must include position, normal, uv, and index');
  assert.ok(geo.index.count > 0);
  let maxAbsY = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(y) && Number.isFinite(pos.getZ(i)));
    maxAbsY = Math.max(maxAbsY, Math.abs(y));
  }
  assert.ok(maxAbsY > 2.0, `Expected outer disk vertices to carry warp displacement, maxAbsY=${maxAbsY}`);
  geo.dispose();
});

test('createMilkyWayAssembly instantiates full multi-layer 3D morphology in headless Node and stays phase-synced', () => {
  const mw = createMilkyWayAssembly();
  const expectedNames = [
    'milky-way-galaxy',
    'milky-way-pattern-group',
    'milky-way-photometric-disk',
    'milky-way-photometric-disk-upper',
    'milky-way-photometric-disk-lower',
    'milky-way-bulge-volume',
    'milky-way-core-bulge',
    'milky-way-cmz-ring',
    'milky-way-spiral-arms',
    'milky-way-spiral-foreground',
    'milky-way-hii-knots',
    'milky-way-dark-dust-lanes',
    'sgr-a-raymarched-core',
    'milky-way-lmc',
    'milky-way-lmc-tarantula',
    'milky-way-smc',
    'milky-way-magellanic-stream',
    'milky-way-globular-halo',
  ];

  for (const name of expectedNames) {
    const obj = name === 'milky-way-galaxy' ? mw.root : mw.root.getObjectByName(name);
    assert.ok(obj, `Missing Milky Way component: ${name}`);
  }

  const patternGroup = mw.root.getObjectByName('milky-way-pattern-group')!;
  const anchorPerseus0 = mw.armLabelAnchors[1].position.clone();
  const expectedSolarR = lyToGalacticScene(GALACTIC_CONSTANTS.galactocentricRadiusLy);
  const solR = Math.hypot(mw.solarSystemMarker.position.x, mw.solarSystemMarker.position.z);
  assert.ok(Math.abs(solR - expectedSolarR) < 1e-4);

  // Advance galactic visual clock and confirm coherent clockwise pattern rotation & anchor sync
  mw.updateGalacticMotion(1.25, 100);
  assert.ok(patternGroup.rotation.y < 0, 'Pattern group must rotate clockwise (negative Y rotation) from +Y');

  const anchorPerseusRotated = mw.armLabelAnchors[1].position;
  const localRotated = anchorPerseus0.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), patternGroup.rotation.y);
  assert.ok(
    anchorPerseusRotated.distanceTo(localRotated) < 1e-5,
    'Arm label anchor must remain phase-locked to rotating galacticPatternGroup'
  );

  // Verify trail positions have zero NaNs
  for (let i = 0; i < mw.trailPositions.length; i++) {
    assert.ok(Number.isFinite(mw.trailPositions[i]), `trailPositions[${i}] must be finite`);
  }

  // Dispose cleanly
  mw.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
});
