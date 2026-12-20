import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAsteroidPhysicsState,
  registerAsteroidBody,
  stepAsteroidCollisionPhysics,
} from './asteroidPhysics';

test('idle asteroid belt stays inactive with zero dirty updates', () => {
  const state = createAsteroidPhysicsState(4);
  for (let i = 0; i < 4; i++) {
    registerAsteroidBody(state, i, 20 + i * 2, 0, 0, 0, 0, 0, 1, 1, 1, 0.12);
  }
  const dirty: number[] = [];
  const dirtyBuckets = new Uint8Array(4);
  const impacts = stepAsteroidCollisionPhysics({
    state,
    dt: 0.016,
    shipActive: true,
    shipLocalX: 0,
    shipLocalY: 0,
    shipLocalZ: 0,
    shipLocalVx: 10,
    shipLocalVy: 0,
    shipLocalVz: 0,
    outDirtyIndices: dirty,
    outDirtyBuckets: dirtyBuckets,
  });

  assert.equal(impacts, 0);
  assert.equal(dirty.length, 0);
  assert.equal(dirtyBuckets[0], 0);
});

test('vehicle-asteroid impact separates bodies, transfers momentum, tumbles rock, and recoils ship', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 22.0, 0, 0, 0, 0, 0, 1, 1, 1, 0.25);

  const recoil = { dvx: 0, dvy: 0, dvz: 0 };
  const dirty: number[] = [];
  const dirtyBuckets = new Uint8Array(2);
  let impactCallbackCalled = false;

  const impacts = stepAsteroidCollisionPhysics({
    state,
    dt: 0.016,
    shipActive: true,
    shipLocalX: 21.4, // overlapping with shipRadius = 1.1
    shipLocalY: 0.1,
    shipLocalZ: 0,
    shipLocalVx: 18,
    shipLocalVy: 0,
    shipLocalVz: 3.5,
    shipRadius: 1.1,
    shipMass: 3.0,
    restitution: 0.72,
    outShipRecoil: recoil,
    onImpact: (_x, _y, _z, nx, _ny, _nz, speed) => {
      impactCallbackCalled = true;
      assert.ok(nx > 0.9, `expected outward +X normal, got ${nx}`);
      assert.ok(speed > 10, `expected high impact speed, got ${speed}`);
    },
    outDirtyIndices: dirty,
    outDirtyBuckets: dirtyBuckets,
  });

  assert.equal(impacts, 1);
  assert.equal(impactCallbackCalled, true);
  assert.equal(dirty.length, 1);
  assert.equal(dirty[0], 0);
  assert.equal(dirtyBuckets[0], 1);
  assert.equal(state.active[0], 1);

  // Asteroid is deflected forward in +X and starts tumbling
  assert.ok(state.vel[0] > 4.0, `expected strong +X asteroid velocity, got ${state.vel[0]}`);
  const angMag = Math.hypot(state.angVel[0], state.angVel[1], state.angVel[2]);
  assert.ok(angMag > 1.0, `expected non-trivial tumble spin, got ${angMag}`);

  // Ship receives tactile backward recoil (-X)
  assert.ok(recoil.dvx < -0.5, `expected ship recoil dvx < -0.5, got ${recoil.dvx}`);

  // Subsequent frames without ship contact damp asteroid smoothly to rest
  const initialSpeed = Math.hypot(state.vel[0], state.vel[1], state.vel[2]);
  for (let step = 0; step < 30; step++) {
    stepAsteroidCollisionPhysics({
      state,
      dt: 0.03,
      shipActive: false,
      shipLocalX: 0,
      shipLocalY: 0,
      shipLocalZ: 0,
      shipLocalVx: 0,
      shipLocalVy: 0,
      shipLocalVz: 0,
    });
  }
  const dampedSpeed = Math.hypot(state.vel[0], state.vel[1], state.vel[2]);
  assert.ok(dampedSpeed < initialSpeed, 'expected drag damping to reduce asteroid speed');
  assert.ok(state.pos[0] > 22.5, 'expected knocked asteroid to travel visibly along impact direction');
});
