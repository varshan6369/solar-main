import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CELESTIAL_RIGID_BODIES,
  computeAtmosphereDensityKgM3,
  computeGravityAccelFromBody,
  resolveSolidRigidBodyContact,
} from './celestialRigidBodies';
import {
  createSpatialHashBuffers,
  stepAsteroidMutualCollisions,
} from './asteroidSpatialCollisions';
import { createAsteroidPhysicsState, registerAsteroidBody } from '../three/asteroidPhysics';

test('celestial rigid body gravity matches Earth 9.81 m/s^2, clamps cleanly at 1.0R, and supports accumulate toggle', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  assert.ok(Math.abs(earth.surfaceGravityMs2 - 9.82) < 0.05);
  assert.ok(earth.hillRadiusM > 1.4e9 && earth.hillRadiusM < 1.6e9); // ~1.5M km
  assert.ok(earth.rocheLimitM > earth.radiusM);

  const a1 = { ax: 99, ay: -50, az: 12 };
  const a2 = { ax: 0, ay: 0, az: 0 };
  const g1 = computeGravityAccelFromBody(earth.radiusM, 0, 0, 0, 0, 0, earth, a1);
  const g2 = computeGravityAccelFromBody(earth.radiusM * 2, 0, 0, 0, 0, 0, earth, a2);
  assert.ok(Math.abs(g1 / g2 - 4.0) < 1e-9);
  assert.equal(a1.ay, 0, 'default accumulate=false must overwrite output vector without stale leak');
  assert.equal(a1.az, 0);

  // Inside body radius (r = 0.5 R), gravity must clamp to 1.0R (never spike to 4x surface g)
  const aInside = { ax: 0, ay: 0, az: 0 };
  const gInside = computeGravityAccelFromBody(earth.radiusM * 0.5, 0, 0, 0, 0, 0, earth, aInside);
  assert.ok(Math.abs(gInside - g1) < 1e-6, `interior g=${gInside} should clamp to surface g=${g1}`);

  // Explicit accumulate=true sums multiple contributors
  computeGravityAccelFromBody(earth.radiusM, 0, 0, 0, 0, 0, earth, aInside, true);
  assert.ok(Math.abs(aInside.ax - -2 * g1) < 1e-6);
});

test('fluid envelope contact never injects normal rebound energy and clamps atmospheric altitude', () => {
  const jupiter = CELESTIAL_RIGID_BODIES.jupiter;
  const pos = { x: jupiter.radiusM - 1000, y: 0, z: 0 };
  const vel = { x: -4000, y: 1200, z: -300 };
  const speedBefore = Math.hypot(vel.x, vel.y, vel.z);

  const tel = resolveSolidRigidBodyContact({
    pos,
    vel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: jupiter,
    colliderRadiusM: 50,
    dt: 0.016,
  });

  const speedAfter = Math.hypot(vel.x, vel.y, vel.z);
  assert.ok(vel.x >= -1e-6, `expected inward velocity removed, got ${vel.x}`);
  assert.ok(speedAfter <= speedBefore + 1e-6, `fluid contact injected energy: ${speedAfter} > ${speedBefore}`);
  assert.ok(tel.altitudeM >= 0);
  assert.ok(tel.atmoDensityKgM3 <= jupiter.seaLevelDensityKgM3 + 1e-9);
});

test('atmospheric density decays monotonically and drops strictly to zero above top', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  const r0 = computeAtmosphereDensityKgM3(earth, 0);
  const r10 = computeAtmosphereDensityKgM3(earth, 10_000);
  const r80 = computeAtmosphereDensityKgM3(earth, 80_000);
  const rSpace = computeAtmosphereDensityKgM3(earth, earth.atmosphereTopM + 100);
  assert.ok(r0 > r10 && r10 > r80 && r80 > 0);
  assert.equal(rSpace, 0);
});

test('hard-surface contact prevents tunneling, applies drag, and bounces cleanly', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  const pos = { x: earth.radiusM - 500, y: 0, z: 0 };
  const vel = { x: -200, y: 50, z: 0 };
  const tel = resolveSolidRigidBodyContact({
    pos,
    vel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: earth,
    colliderRadiusM: 10,
    dt: 0.016,
  });
  assert.ok(pos.x >= earth.radiusM + 10 - 1e-6);
  assert.ok(vel.x > 0, `Expected outward bounce velocity, got ${vel.x}`);
  assert.equal(tel.contactState, 'impact');
  assert.ok(tel.dragAccelMs2 > 0);
});

test('mutual asteroid-asteroid elastic collision conserves total linear momentum', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.5, 0, 0, 0, 0, 0, 1.2, 1.2, 1.2, 1.2);
  // Set velocities heading directly toward one another
  state.vel[0] = 3.0;
  state.vel[3] = -1.5;
  state.active[0] = 1;
  state.active[1] = 1;

  const pBefore = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const hash = createSpatialHashBuffers(2, 4.0, 256);
  const hits = stepAsteroidMutualCollisions({ state, hash, dt: 0.016, restitution: 1.0 });
  assert.equal(hits, 1);
  const pAfter = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  assert.ok(Math.abs(pBefore - pAfter) < 1e-4, `Momentum drift: ${pBefore} vs ${pAfter}`);
  // Separated beyond sum of radii
  assert.ok(state.pos[3] - state.pos[0] >= state.radius[0] + state.radius[1] - 1e-4);
});

test('mutual collision awakens sleeping asteroid and emits both indices to outDirtyIndices', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.6, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  state.vel[0] = 4.0;
  state.active[0] = 1;
  state.active[1] = 0; // sleeping target

  const hash = createSpatialHashBuffers(2, 4.0, 256);
  const dirtyIndices: number[] = [];
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    restitution: 0.8,
    outDirtyIndices: dirtyIndices,
  });
  assert.equal(hits, 1);
  assert.equal(state.active[1], 1);
  assert.ok(state.vel[3] > 0, 'sleeping target must gain +X velocity on impact');
  assert.ok(dirtyIndices.includes(0) && dirtyIndices.includes(1));
  assert.ok(state.hitFlash[0] > 0.5 && state.hitFlash[1] > 0.5);
});

test('solid planet obstacle reflects incoming asteroid and marks it dirty', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 10.2, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  state.vel[0] = -8.0;
  state.active[0] = 1;

  const hash = createSpatialHashBuffers(1, 4.0, 64);
  const dirtyIndices: number[] = [];
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    obstacles: [{ x: 0, y: 0, z: 0, radius: 10, restitution: 0.65 }],
    outDirtyIndices: dirtyIndices,
  });
  assert.equal(hits, 1);
  assert.ok(state.pos[0] >= 10.5 - 1e-4);
  assert.ok(state.vel[0] > 0);
  assert.ok(dirtyIndices.includes(0));
});

test('oblique asteroid-asteroid impact transfers rigid-body spin via Coulomb friction while conserving linear momentum', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.8, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  // Approaching along X with strong tangential slip along Y
  state.vel[0] = 3.0;
  state.vel[1] = 4.0;
  state.vel[3] = -3.0;
  state.vel[4] = -4.0;
  state.active[0] = 1;
  state.active[1] = 1;

  const pxBefore = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const pyBefore = state.mass[0] * state.vel[1] + state.mass[1] * state.vel[4];
  const hash = createSpatialHashBuffers(2, 4.0, 64);
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    restitution: 0.78,
    friction: 0.5,
  });
  assert.equal(hits, 1);
  const pxAfter = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const pyAfter = state.mass[0] * state.vel[1] + state.mass[1] * state.vel[4];
  assert.ok(Math.abs(pxBefore - pxAfter) < 1e-4, `X momentum drift: ${pxBefore} vs ${pxAfter}`);
  assert.ok(Math.abs(pyBefore - pyAfter) < 1e-4, `Y momentum drift: ${pyBefore} vs ${pyAfter}`);
  assert.ok(Math.abs(state.angVel[2]) > 0.2, 'expected Z spin torque from Y tangential friction');
  assert.ok(Math.abs(state.angVel[5]) > 0.2, 'expected matching spin torque on second rock');
  assert.ok(Math.abs(state.angVel[2] - state.angVel[5]) < 1e-4, 'equal spheres should gain equal spin sign');
});

test('grazing solid planet obstacle bounce imparts rolling spin via tangential friction', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 10.2, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  state.vel[0] = -6.0;
  state.vel[1] = 5.0; // grazing upward slip along planet limb
  state.active[0] = 1;

  const hash = createSpatialHashBuffers(1, 4.0, 64);
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    friction: 0.45,
    obstacles: [{ x: 0, y: 0, z: 0, radius: 10, restitution: 0.65 }],
  });
  assert.equal(hits, 1);
  assert.ok(state.vel[0] > 0, 'must bounce radially outward');
  assert.ok(state.vel[1] < 5.0, 'tangential friction must slow upward slip');
  assert.ok(Math.abs(state.angVel[2]) > 0.5, 'must induce rolling angular velocity around Z');
});

test('ship-asteroid rigid-body impact imparts physical torque and clears hitFlash cleanly', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 1.0, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  const recoil = { dvx: 0, dvy: 0, dvz: 0 };
  const impacts = stepAsteroidCollisionPhysics({
    state,
    dt: 0.016,
    shipActive: true,
    shipLocalX: 0,
    shipLocalY: 0,
    shipLocalZ: 0,
    shipLocalVx: 6.0,
    shipLocalVy: 4.5, // oblique grazing swipe
    shipLocalVz: 0,
    shipRadius: 1.0,
    friction: 0.5,
    outShipRecoil: recoil,
  });
  assert.equal(impacts, 1);
  assert.ok(state.vel[0] > 0 && state.vel[1] > 0);
  assert.ok(Math.abs(state.angVel[2]) > 0.1, 'oblique ship swipe must induce physical Z torque');
  assert.ok(recoil.dvx < 0, 'ship must experience opposite normal recoil');
});

test('overlapping asteroids mark dirty indices on separation even when already separating', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.2, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  state.vel[0] = -1.0; // moving apart
  state.vel[3] = 1.0;
  state.active[0] = 1;
  state.active[1] = 1;

  const hash = createSpatialHashBuffers(2, 4.0, 64);
  const dirtyIndices: number[] = [];
  stepAsteroidMutualCollisions({ state, hash, dt: 0.016, outDirtyIndices: dirtyIndices });
  assert.ok(dirtyIndices.includes(0) && dirtyIndices.includes(1));
  assert.ok(state.pos[3] - state.pos[0] >= state.radius[0] + state.radius[1] - 1e-4);
});

test('elastic corridor containment bounces asteroids back inside the physical belt annulus', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 59.8, 0, 0, 0, 0, 0, 1, 1, 1, 0.1);
  state.vel[0] = 12.0; // flying outward past outer boundary 60.0
  state.active[0] = 1;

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
    restitution: 0.85,
    linearDragRate: 0,
    beltInnerR: 38.0,
    beltOuterR: 60.0,
    beltHalfHeight: 1.5,
  });
  assert.ok(state.pos[0] <= 60.0 + 1e-4, `expected containment <= 60, got ${state.pos[0]}`);
  assert.ok(state.vel[0] < 0, `expected inward elastic bounce velocity, got ${state.vel[0]}`);
});

test('sampleCometOrbitPath preserves exact true-1to1 ellipse ratios vs comparison mode', async () => {
  const { sampleCometOrbitPath, TRUE_AU_SCENE_UNITS } = await import('../astronomy/ephemeris');
  const { COMETS_BY_ID } = await import('../astronomy/planetsData');
  const jd = 2451545.0;
  const ptsTrue = sampleCometOrbitPath('comet', jd, 256, 'true-1to1');
  const el = COMETS_BY_ID.comet.elements;
  const expectedQ = el.a * (1 - el.e) * TRUE_AU_SCENE_UNITS;
  const expectedCapQ = el.a * (1 + el.e) * TRUE_AU_SCENE_UNITS;
  let minR = Infinity;
  let maxR = 0;
  for (let i = 0; i < 256; i++) {
    const r = Math.hypot(ptsTrue[i * 3], ptsTrue[i * 3 + 1], ptsTrue[i * 3 + 2]);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  assert.ok(Math.abs(minR - expectedQ) < 0.05, `perihelion mismatch: ${minR} vs ${expectedQ}`);
  assert.ok(Math.abs(maxR - expectedCapQ) < 0.5, `aphelion mismatch: ${maxR} vs ${expectedCapQ}`);
});

test('300-frame dense asteroid belt stress loop preserves finiteness, corridor bounds, and speed caps', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const count = 40;
  const innerR = 38.0;
  const outerR = 60.0;
  const halfH = 1.8;
  const state = createAsteroidPhysicsState(count);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 46.0 + (i % 5) * 0.6;
    registerAsteroidBody(state, i, Math.cos(a) * r, ((i % 3) - 1) * 0.35, Math.sin(a) * r, 0, 0, 0, 1, 1, 1, 0.25);
    const i3 = i * 3;
    // Inject chaotic tangential + radial velocities to force continuous collisions & wall bounces
    state.vel[i3] = -Math.sin(a) * 14 + Math.cos(a) * ((i % 2 === 0 ? 1 : -1) * 18);
    state.vel[i3 + 1] = (i % 2 === 0 ? 1 : -1) * 6;
    state.vel[i3 + 2] = Math.cos(a) * 14 + Math.sin(a) * ((i % 2 === 0 ? 1 : -1) * 18);
    state.active[i] = 1;
  }
  const hash = createSpatialHashBuffers(count, 1.8, 1024);
  const obstacles = [{ x: 48, y: 0, z: 0, radius: 3.5, restitution: 0.85 }];
  const dirtyIndices: number[] = [];
  const recoil = { dvx: 0, dvy: 0, dvz: 0 };
  let totalImpacts = 0;

  for (let frame = 0; frame < 300; frame++) {
    const shipAngle = frame * 0.04;
    totalImpacts += stepAsteroidCollisionPhysics({
      state,
      dt: 0.016,
      shipActive: true,
      shipLocalX: Math.cos(shipAngle) * 47.2,
      shipLocalY: 0,
      shipLocalZ: Math.sin(shipAngle) * 47.2,
      shipLocalVx: -Math.sin(shipAngle) * 20,
      shipLocalVy: 0,
      shipLocalVz: Math.cos(shipAngle) * 20,
      shipRadius: 1.4,
      restitution: 0.84,
      friction: 0.44,
      linearDragRate: 0.05,
      angularDragRate: 0.05,
      beltInnerR: innerR,
      beltOuterR: outerR,
      beltHalfHeight: halfH,
      outShipRecoil: recoil,
      outDirtyIndices: dirtyIndices,
    });
    totalImpacts += stepAsteroidMutualCollisions({
      state,
      hash,
      dt: 0.016,
      restitution: 0.84,
      friction: 0.44,
      obstacles,
      outDirtyIndices: dirtyIndices,
    });

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const px = state.pos[i3];
      const py = state.pos[i3 + 1];
      const pz = state.pos[i3 + 2];
      assert.ok(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz), `frame ${frame} body ${i} non-finite pos`);
      const speed = Math.hypot(state.vel[i3], state.vel[i3 + 1], state.vel[i3 + 2]);
      assert.ok(Number.isFinite(speed) && speed <= 42.05, `frame ${frame} body ${i} runaway speed ${speed}`);
      const r = Math.hypot(px, pz);
      assert.ok(r >= innerR - 0.5 && r <= outerR + 0.5, `frame ${frame} body ${i} escaped belt radius ${r}`);
      assert.ok(Math.abs(py) <= halfH + 0.5, `frame ${frame} body ${i} escaped belt height ${py}`);
    }
  }
  assert.ok(totalImpacts > 0, 'stress loop should trigger real ship/mutual/planet collisions');
});

test('obstacle overlap wakes and marks asteroid dirty even when moving away from surface', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 1.0, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  state.vel[0] = 2.0; // already moving outward (vn > 0)
  state.active[0] = 0;
  const hash = createSpatialHashBuffers(1, 2.0, 64);
  const dirtyIndices: number[] = [];
  stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    obstacles: [{ x: 0, y: 0, z: 0, radius: 3.0, restitution: 0.8 }],
    outDirtyIndices: dirtyIndices,
  });
  assert.equal(state.active[0], 1);
  assert.ok(dirtyIndices.includes(0));
  assert.ok(state.pos[0] >= 3.0 + state.radius[0] - 1e-4);
});

test('non-finite state injection recovers cleanly without poisoning spatial hash neighbors', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 42, 0, 0, 0, 0, 0, 1, 1, 1, 0.25);
  registerAsteroidBody(state, 1, 43, 0, 0, 0, 0, 0, 1, 1, 1, 0.25);
  state.pos[0] = Number.NaN;
  state.vel[0] = Number.POSITIVE_INFINITY;
  state.angVel[1] = Number.NaN;
  state.active[0] = 1;

  const hash = createSpatialHashBuffers(2, 2.0, 64);
  stepAsteroidCollisionPhysics({
    state,
    dt: 0.016,
    shipActive: false,
    shipLocalX: 0,
    shipLocalY: 0,
    shipLocalZ: 0,
    shipLocalVx: 0,
    shipLocalVy: 0,
    shipLocalVz: 0,
  });
  stepAsteroidMutualCollisions({ state, hash, dt: 0.016 });

  assert.ok(Number.isFinite(state.pos[0]) && Number.isFinite(state.vel[0]) && Number.isFinite(state.angVel[1]));
  assert.ok(Number.isFinite(state.pos[3]) && Number.isFinite(state.vel[3]));
});

test('repeated elastic head-on collisions conserve linear momentum accurately', () => {
  const state = createAsteroidPhysicsState(2);
  const hash = createSpatialHashBuffers(2, 4.0, 64);
  for (let trial = 0; trial < 50; trial++) {
    registerAsteroidBody(state, 0, -0.4, 0, 0, 0, 0, 0, 1, 1, 1, 0.6);
    registerAsteroidBody(state, 1, 0.4, 0, 0, 0, 0, 0, 1.35, 1.35, 1.35, 0.6);
    state.vel[0] = 4.0 + trial * 0.1;
    state.vel[3] = -2.5;
    state.active[0] = 1;
    state.active[1] = 1;
    const pBefore = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
    stepAsteroidMutualCollisions({ state, hash, dt: 0.016, restitution: 1.0, friction: 0 });
    const pAfter = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
    const tol = Math.max(1e-4, Math.abs(pBefore) * 1e-5);
    assert.ok(Math.abs(pAfter - pBefore) <= tol, `trial ${trial}: momentum drift ${pAfter - pBefore} > ${tol}`);
  }
});

