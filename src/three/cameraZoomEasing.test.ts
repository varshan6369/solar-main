import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  slerpUnitVectors,
  smootherstep,
  stepLogarithmicCameraTransition,
} from './cameraZoomEasing';

test('slerpUnitVectors preserves unit length along great-circle arcs including 180° antipodes', () => {
  const out = new THREE.Vector3();
  const a = new THREE.Vector3(1, 0, 0);
  const b = new THREE.Vector3(0, 1, 0);

  slerpUnitVectors(a, b, 0.5, out);
  assert.ok(Math.abs(out.length() - 1) < 1e-6);
  assert.ok(Math.abs(out.x - Math.SQRT1_2) < 1e-5);
  assert.ok(Math.abs(out.y - Math.SQRT1_2) < 1e-5);

  // Antipodal 180° sweep must never collapse to zero vector
  const opp = new THREE.Vector3(-1, 0, 0);
  slerpUnitVectors(a, opp, 0.5, out);
  assert.ok(Math.abs(out.length() - 1) < 1e-6);
  assert.ok(Math.abs(out.x) < 1e-5);
});

test('stepLogarithmicCameraTransition preserves orbital arc radius without dipping inward on wide angular swings', () => {
  const cameraPos = new THREE.Vector3(20, 2, 0);
  const target = new THREE.Vector3(0, 0, 0);
  const desiredTarget = new THREE.Vector3(0, 0, 0);
  const desiredCamPos = new THREE.Vector3(-20, 2, 0);
  const scratch = {
    dir: new THREE.Vector3(),
    targetDir: new THREE.Vector3(),
    nextTarget: new THREE.Vector3(),
  };

  let minRadius = Infinity;
  let arrived = false;
  for (let i = 0; i < 240 && !arrived; i++) {
    const easeScale = 0.24 + smootherstep(0, 0.42, i * 0.016) * 0.76;
    arrived = stepLogarithmicCameraTransition({
      cameraPosition: cameraPos,
      controlsTarget: target,
      desiredCamPos,
      desiredTarget,
      cameraDistanceUnits: cameraPos.length(),
      dt: 0.016,
      easeScale,
      scratch,
    });
    const r = cameraPos.length();
    if (r < minRadius) minRadius = r;
  }

  assert.equal(arrived, true, 'expected camera transition to settle cleanly within 240 frames');
  assert.ok(
    minRadius > 19.5,
    `expected great-circle arc to avoid inward chord dipping, minRadius=${minRadius}`
  );
  assert.ok(cameraPos.distanceTo(desiredCamPos) < 1e-3);
});
