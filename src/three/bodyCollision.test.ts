import assert from 'node:assert/strict';
import test from 'node:test';
import { createCollisionSpherePool, resolveBodyCollisions } from './bodyCollision';

test('resolveBodyCollisions pushes ship outside planet radius and preserves tangential glide velocity', () => {
  const pool = createCollisionSpherePool(4);
  pool.push(10, 0, 0, 2.5);

  const pos = { x: 11.2, y: 0, z: 0 };
  const vel = { x: -12, y: 5, z: -3 };

  const hits = resolveBodyCollisions(pos, vel, pool.items, pool.count, 0.5);
  assert.equal(hits, 1);
  assert.ok(Math.abs(pos.x - 13.0) < 1e-6, `expected pushed outside to x=13, got ${pos.x}`);
  assert.ok(vel.x >= 0, `expected inward -X velocity removed, got ${vel.x}`);
  assert.equal(vel.y, 5, 'expected tangential Y velocity preserved');
  assert.equal(vel.z, -3, 'expected tangential Z velocity preserved');
});

test('resolveBodyCollisions ignores clear approaches and handles degenerate center overlap safely', () => {
  const pool = createCollisionSpherePool(2);
  pool.push(0, 0, 0, 4.0);

  const clearPos = { x: 10, y: 0, z: 0 };
  assert.equal(resolveBodyCollisions(clearPos, null, pool.items, pool.count), 0);
  assert.equal(clearPos.x, 10);

  const centerPos = { x: 0, y: 0, z: 0 };
  assert.equal(resolveBodyCollisions(centerPos, null, pool.items, pool.count), 1);
  assert.ok(Math.abs(Math.hypot(centerPos.x, centerPos.y, centerPos.z) - 4.0) < 1e-6);
});

test('normal response injects no energy and preserves tangential velocity', () => {
  // sphere centre (1, 0, 0), radius 2. Ship at origin. Outward normal is -x.
  // Inward velocity is +x.
  const pos = { x: 0, y: 0, z: 0 };
  const vel = { x: 100, y: 7, z: -3 };
  resolveBodyCollisions(pos, vel, [{ x: 1, y: 0, z: 0, radius: 2 }], 1);
  assert.ok(Math.abs(vel.x) <= 1e-9, `expected 0 normal velocity, got ${vel.x}`);
  assert.equal(vel.y, 7, 'expected tangential Y velocity preserved');
  assert.equal(vel.z, -3, 'expected tangential Z velocity preserved');
});

test('swept segment-sphere prevents high-speed tunneling on head-on and oblique trajectories', () => {
  const pool = createCollisionSpherePool(2);
  pool.push(0, 0, 0, 2.0); // inflated with extraClearance=0.5 -> minDist = 2.5

  // 1. Direct head-on high-speed strike stops cleanly on incoming -X face
  const prevHeadOn = { x: -10, y: 0, z: 0 };
  const nextHeadOn = { x: 10, y: 0, z: 0 };
  const velHeadOn = { x: 200, y: 12, z: -8 };
  const hitsHead = resolveBodyCollisions(nextHeadOn, velHeadOn, pool.items, pool.count, 0.5, prevHeadOn);
  assert.equal(hitsHead, 1);
  assert.ok(Math.abs(nextHeadOn.x - -2.5) < 1e-6, `head-on stop expected x=-2.5, got ${nextHeadOn.x}`);
  assert.ok(Math.abs(velHeadOn.x) <= 1e-9, `head-on +X velocity must be cancelled, got ${velHeadOn.x}`);
  assert.equal(velHeadOn.y, 12);
  assert.equal(velHeadOn.z, -8);

  // 2. High-speed grazing chord deflects tangentially without tunneling through interior or gaining energy
  const prevGrazing = { x: -10, y: 1.5, z: 0 };
  const nextGrazing = { x: 10, y: 1.5, z: 0 };
  const velGrazing = { x: 200, y: 15, z: -10 };
  const v2Before = velGrazing.x ** 2 + velGrazing.y ** 2 + velGrazing.z ** 2;
  const hitsGraze = resolveBodyCollisions(nextGrazing, velGrazing, pool.items, pool.count, 0.5, prevGrazing);
  assert.equal(hitsGraze, 1);
  assert.ok(Math.hypot(nextGrazing.x, nextGrazing.y, nextGrazing.z) >= 2.5 - 1e-6);
  assert.ok(nextGrazing.y > 1.5, 'oblique top-hemisphere graze should deflect cleanly upward (+Y)');
  const v2After = velGrazing.x ** 2 + velGrazing.y ** 2 + velGrazing.z ** 2;
  assert.ok(v2After <= v2Before + 1e-9, 'swept contact must never inject kinetic energy');
});

test('multi-pass relaxation resolves corner wedges cleanly without runaway jitter or energy injection', () => {
  const pool = createCollisionSpherePool(4);
  pool.push(0, 1.5, 0, 2.0);
  pool.push(0, -1.5, 0, 2.0);

  const pos = { x: 1.0, y: 0.1, z: 0 };
  const vel = { x: -20, y: 8, z: 5 };
  const speedBefore = Math.hypot(vel.x, vel.y, vel.z);

  const hits = resolveBodyCollisions(pos, vel, pool.items, pool.count, 0.2);
  assert.ok(hits >= 1);
  assert.ok(Math.hypot(pos.x, pos.y - 1.5, pos.z) >= 2.2 - 1e-5);
  assert.ok(Math.hypot(pos.x, pos.y + 1.5, pos.z) >= 2.2 - 1e-5);
  const speedAfter = Math.hypot(vel.x, vel.y, vel.z);
  assert.ok(speedAfter <= speedBefore + 1e-9, `corner bounce injected speed: ${speedAfter} > ${speedBefore}`);
});
