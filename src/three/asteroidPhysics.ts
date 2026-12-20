/**
 * Lightweight typed-array asteroid belt collision physics & impact spark pool.
 * Pure kinematic/impulse solver (`stepAsteroidCollisionPhysics`) has zero DOM/Three.js
 * dependencies so it can be unit-tested directly under Node.
 */

export interface AsteroidPhysicsState {
  count: number;
  /** Original orbital rest position in belt-local space (x,y,z interleaved). */
  basePos: Float32Array;
  /** Current position in belt-local space (x,y,z interleaved). */
  pos: Float32Array;
  /** Linear velocity in belt-local space (x,y,z interleaved). */
  vel: Float32Array;
  /** Euler angles (rx,ry,rz interleaved) for tumble rotation. */
  rot: Float32Array;
  /** Angular velocity (wx,wy,wz interleaved). */
  angVel: Float32Array;
  /** Non-uniform instance scale (sx,sy,sz interleaved). */
  scale: Float32Array;
  /** Collision sphere radius per asteroid (in belt-local units). */
  radius: Float32Array;
  /** Relative mass per asteroid (proportional to r^3). */
  mass: Float32Array;
  /** Per-asteroid active flag: 1 when displaced/moving/tumbling, 0 when resting. */
  active: Uint8Array;
  /** Per-asteroid hit flash timer (seconds remaining, 0..1). */
  hitFlash: Float32Array;
  /** Bucket/mesh index mapping for instanced upgrades. */
  bucketIdx: Int16Array;
  /** Instance index within its assigned bucket/mesh. */
  localIdx: Int16Array;
  /** Minimum orbital belt radius (broad-phase culling). */
  minRadius: number;
  /** Maximum orbital belt radius (broad-phase culling). */
  maxRadius: number;
  /** Maximum vertical extent from ecliptic (broad-phase culling). */
  maxAbsY: number;
}

export interface AsteroidImpactEvent {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  speed: number;
}

export interface StepAsteroidPhysicsParams {
  state: AsteroidPhysicsState;
  dt: number;
  /** Whether the player vehicle collider is active in solar coordinates. */
  shipActive: boolean;
  /** Ship position in belt-local space (already rotated by -belt.rotation.y). */
  shipLocalX: number;
  shipLocalY: number;
  shipLocalZ: number;
  /** Ship velocity in belt-local space. */
  shipLocalVx: number;
  shipLocalVy: number;
  shipLocalVz: number;
  /** Ship bounding sphere radius in belt-local units. */
  shipRadius?: number;
  /** Effective relative mass of the player craft. */
  shipMass?: number;
  /** Coefficient of restitution (0 = inelastic, 1 = elastic). */
  restitution?: number;
  /** Coulomb tangential friction coefficient for rigid-body spin exchange (default 0.42). */
  friction?: number;
  /** Optional linear space-drag damping rate (1/s, default 0.32). */
  linearDragRate?: number;
  /** Optional angular tumble damping rate (1/s, default 0.22). */
  angularDragRate?: number;
  /** Optional inner belt radial boundary (elastic containment wall when > 0). */
  beltInnerR?: number;
  /** Optional outer belt radial boundary (elastic containment wall when > 0). */
  beltOuterR?: number;
  /** Optional vertical half-height boundary (elastic containment wall when > 0). */
  beltHalfHeight?: number;
  /** Optional output scratch buffer for recoil impulse added to shipLocalV. */
  outShipRecoil?: { dvx: number; dvy: number; dvz: number };
  /** Optional callback invoked for each impact (for sparks / audio feedback). */
  onImpact?: (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    speed: number
  ) => void;
  /** Optional output array receiving dirty asteroid indices (reused across frames). */
  outDirtyIndices?: number[];
  /** Optional output Set/flags of dirty buckets (length >= max buckets). */
  outDirtyBuckets?: Uint8Array;
}

export function createAsteroidPhysicsState(count: number): AsteroidPhysicsState {
  return {
    count,
    basePos: new Float32Array(count * 3),
    pos: new Float32Array(count * 3),
    vel: new Float32Array(count * 3),
    rot: new Float32Array(count * 3),
    angVel: new Float32Array(count * 3),
    scale: new Float32Array(count * 3),
    radius: new Float32Array(count),
    mass: new Float32Array(count),
    active: new Uint8Array(count),
    hitFlash: new Float32Array(count),
    bucketIdx: new Int16Array(count),
    localIdx: new Int16Array(count),
    minRadius: Infinity,
    maxRadius: 0,
    maxAbsY: 0,
  };
}

/**
 * Registers an asteroid's initial transform and computes its physical radius/mass bounds.
 */
export function registerAsteroidBody(
  state: AsteroidPhysicsState,
  index: number,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  baseGeometryRadius = 0.088
): void {
  const i3 = index * 3;
  state.basePos[i3] = px;
  state.basePos[i3 + 1] = py;
  state.basePos[i3 + 2] = pz;
  state.pos[i3] = px;
  state.pos[i3 + 1] = py;
  state.pos[i3 + 2] = pz;
  state.vel[i3] = 0;
  state.vel[i3 + 1] = 0;
  state.vel[i3 + 2] = 0;
  state.rot[i3] = rx;
  state.rot[i3 + 1] = ry;
  state.rot[i3 + 2] = rz;
  state.angVel[i3] = 0;
  state.angVel[i3 + 1] = 0;
  state.angVel[i3 + 2] = 0;
  state.scale[i3] = sx;
  state.scale[i3 + 1] = sy;
  state.scale[i3 + 2] = sz;

  const avgScale = (sx + sy + sz) / 3;
  const r = Math.max(0.05, baseGeometryRadius * avgScale);
  state.radius[index] = r;
  state.mass[index] = Math.max(0.25, Math.pow(r / 0.1, 3));
  state.active[index] = 0;
  state.hitFlash[index] = 0;
  state.bucketIdx[index] = 0;
  state.localIdx[index] = index;

  const radial = Math.hypot(px, pz);
  if (radial < state.minRadius) state.minRadius = radial;
  if (radial > state.maxRadius) state.maxRadius = radial;
  const absY = Math.abs(py);
  if (absY > state.maxAbsY) state.maxAbsY = absY;
}

/**
 * Advances asteroid-vehicle collision impulses, angular tumble, and gentle space drag.
 * Zero heap allocations per frame.
 *
 * @returns number of impacts detected during this step.
 */
export function stepAsteroidCollisionPhysics(params: StepAsteroidPhysicsParams): number {
  const {
    state,
    dt,
    shipActive,
    shipLocalX,
    shipLocalY,
    shipLocalZ,
    shipLocalVx,
    shipLocalVy,
    shipLocalVz,
    shipRadius = 1.05,
    shipMass = 3.2,
    restitution = 0.72,
    friction = 0.42,
    linearDragRate = 0.32,
    angularDragRate = 0.22,
    beltInnerR = 0,
    beltOuterR = 0,
    beltHalfHeight = 0,
    outShipRecoil,
    onImpact,
    outDirtyIndices,
    outDirtyBuckets,
  } = params;

  const safeDt = Math.max(0.001, Math.min(dt, 0.05));
  if (outShipRecoil) {
    outShipRecoil.dvx = 0;
    outShipRecoil.dvy = 0;
    outShipRecoil.dvz = 0;
  }
  if (outDirtyIndices) outDirtyIndices.length = 0;
  if (outDirtyBuckets) outDirtyBuckets.fill(0);

  const shipRadial = Math.hypot(shipLocalX, shipLocalZ);
  const checkShip =
    shipActive &&
    Math.abs(shipLocalY) <= state.maxAbsY + shipRadius + 3.5 &&
    shipRadial >= state.minRadius - shipRadius - 3.5 &&
    shipRadial <= state.maxRadius + shipRadius + 3.5;

  const linearDrag = Math.exp(-linearDragRate * safeDt);
  const angularDrag = Math.exp(-angularDragRate * safeDt);
  const springK = 0.0; // Free ballistic drift with gentle space drag
  const shipInvMass = 1 / Math.max(0.05, shipMass);

  let impactCount = 0;
  const n = state.count;

  for (let i = 0; i < n; i++) {
    const i3 = i * 3;
    if (
      !Number.isFinite(state.pos[i3]) ||
      !Number.isFinite(state.pos[i3 + 1]) ||
      !Number.isFinite(state.pos[i3 + 2])
    ) {
      state.pos[i3] = state.basePos[i3];
      state.pos[i3 + 1] = state.basePos[i3 + 1];
      state.pos[i3 + 2] = state.basePos[i3 + 2];
      state.vel[i3] = 0;
      state.vel[i3 + 1] = 0;
      state.vel[i3 + 2] = 0;
      state.angVel[i3] = 0;
      state.angVel[i3 + 1] = 0;
      state.angVel[i3 + 2] = 0;
      state.active[i] = 0;
      state.hitFlash[i] = 0;
    } else if (
      !Number.isFinite(state.vel[i3]) ||
      !Number.isFinite(state.vel[i3 + 1]) ||
      !Number.isFinite(state.vel[i3 + 2]) ||
      !Number.isFinite(state.angVel[i3]) ||
      !Number.isFinite(state.angVel[i3 + 1]) ||
      !Number.isFinite(state.angVel[i3 + 2])
    ) {
      state.vel[i3] = 0;
      state.vel[i3 + 1] = 0;
      state.vel[i3 + 2] = 0;
      state.angVel[i3] = 0;
      state.angVel[i3 + 1] = 0;
      state.angVel[i3 + 2] = 0;
    }
    let isActive = state.active[i] === 1;
    let dirty = false;

    if (checkShip) {
      const dx = state.pos[i3] - shipLocalX;
      const dy = state.pos[i3 + 1] - shipLocalY;
      const dz = state.pos[i3 + 2] - shipLocalZ;
      const ri = Math.max(0.02, state.radius[i]);
      const minDist = ri + shipRadius;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 0;
        let nx: number;
        let ny: number;
        let nz: number;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
        } else {
          // Degenerate exact overlap: push outward along ship velocity or +X
          const vLen = Math.hypot(shipLocalVx, shipLocalVy, shipLocalVz);
          if (vLen > 1e-4) {
            nx = shipLocalVx / vLen;
            ny = shipLocalVy / vLen;
            nz = shipLocalVz / vLen;
          } else {
            nx = 1;
            ny = 0;
            nz = 0;
          }
        }

        const overlap = minDist - dist;
        const astMass = Math.max(0.05, state.mass[i]);
        const astInvMass = 1 / astMass;
        const astInvI = 2.5 / (astMass * ri * ri);
        const invMassSum = shipInvMass + astInvMass;
        const astSepRatio = astInvMass / invMassSum;

        // Positional separation prevents tunneling
        state.pos[i3] += nx * overlap * (0.65 + 0.35 * astSepRatio);
        state.pos[i3 + 1] += ny * overlap * (0.65 + 0.35 * astSepRatio);
        state.pos[i3 + 2] += nz * overlap * (0.65 + 0.35 * astSepRatio);

        // Lever arm from asteroid center to ship contact point (points opposite outward normal)
        const rx = -nx * ri;
        const ry = -ny * ri;
        const rz = -nz * ri;
        const wx = state.angVel[i3];
        const wy = state.angVel[i3 + 1];
        const wz = state.angVel[i3 + 2];

        // Relative velocity at contact point: (v_ast + ω × r) - v_ship
        const rvx = state.vel[i3] + (wy * rz - wz * ry) - shipLocalVx;
        const rvy = state.vel[i3 + 1] + (wz * rx - wx * rz) - shipLocalVy;
        const rvz = state.vel[i3 + 2] + (wx * ry - wy * rx) - shipLocalVz;
        const relAlongNormal = rvx * nx + rvy * ny + rvz * nz;

        // Even a slow brush applies a crisp outward deflection so collisions always feel physical
        const minKickSpeed = 2.6;
        let impulseMag: number;
        if (relAlongNormal < 0) {
          impulseMag = (-(1 + restitution) * relAlongNormal) / invMassSum;
        } else {
          impulseMag = minKickSpeed * astMass * 0.45;
        }
        const effectiveImpactSpeed = Math.max(Math.abs(relAlongNormal), minKickSpeed);
        if (impulseMag < (minKickSpeed * 0.35) / invMassSum) {
          impulseMag = (minKickSpeed * 0.35) / invMassSum;
        }

        // Apply asteroid linear normal impulse (capped to prevent NaN/teleportation at extreme warp speeds)
        const maxAstSpeed = 42;
        state.vel[i3] += nx * impulseMag * astInvMass;
        state.vel[i3 + 1] += ny * impulseMag * astInvMass;
        state.vel[i3 + 2] += nz * impulseMag * astInvMass;

        // Coulomb tangential friction impulse + physical lever-arm torque Δω = I⁻¹ (r × J_t)
        let fImpX = 0;
        let fImpY = 0;
        let fImpZ = 0;
        const txRaw = rvx - relAlongNormal * nx;
        const tyRaw = rvy - relAlongNormal * ny;
        const tzRaw = rvz - relAlongNormal * nz;
        const tLen = Math.hypot(txRaw, tyRaw, tzRaw);
        if (tLen > 1e-6 && friction > 0) {
          const tx = txRaw / tLen;
          const ty = tyRaw / tLen;
          const tz = tzRaw / tLen;
          const effInvMassT = invMassSum + ri * ri * astInvI;
          const jtRaw = -tLen / effInvMassT;
          const maxJt = friction * impulseMag;
          const jt = jtRaw < -maxJt ? -maxJt : jtRaw > maxJt ? maxJt : jtRaw;
          fImpX = jt * tx;
          fImpY = jt * ty;
          fImpZ = jt * tz;

          state.vel[i3] += fImpX * astInvMass;
          state.vel[i3 + 1] += fImpY * astInvMass;
          state.vel[i3 + 2] += fImpZ * astInvMass;

          state.angVel[i3] += (ry * fImpZ - rz * fImpY) * astInvI;
          state.angVel[i3 + 1] += (rz * fImpX - rx * fImpZ) * astInvI;
          state.angVel[i3 + 2] += (rx * fImpY - ry * fImpX) * astInvI;
        }

        const astSpeed = Math.hypot(state.vel[i3], state.vel[i3 + 1], state.vel[i3 + 2]);
        if (astSpeed > maxAstSpeed) {
          const clampRatio = maxAstSpeed / astSpeed;
          state.vel[i3] *= clampRatio;
          state.vel[i3 + 1] *= clampRatio;
          state.vel[i3 + 2] *= clampRatio;
        }

        // Apply tactile recoil (normal + friction reaction) back onto the player ship
        if (outShipRecoil) {
          const recoilScale = shipInvMass * 0.55;
          outShipRecoil.dvx -= (nx * impulseMag + fImpX) * recoilScale;
          outShipRecoil.dvy -= (ny * impulseMag + fImpY) * recoilScale;
          outShipRecoil.dvz -= (nz * impulseMag + fImpZ) * recoilScale;
        }

        // Clamp angular velocity
        const wSq =
          state.angVel[i3] * state.angVel[i3] +
          state.angVel[i3 + 1] * state.angVel[i3 + 1] +
          state.angVel[i3 + 2] * state.angVel[i3 + 2];
        const maxW = 11;
        if (wSq > maxW * maxW) {
          const ws = maxW / Math.sqrt(wSq);
          state.angVel[i3] *= ws;
          state.angVel[i3 + 1] *= ws;
          state.angVel[i3 + 2] *= ws;
        }

        state.hitFlash[i] = 1.0;
        state.active[i] = 1;
        isActive = true;
        dirty = true;
        impactCount++;

        if (onImpact) {
          onImpact(
            state.pos[i3] + rx,
            state.pos[i3 + 1] + ry,
            state.pos[i3 + 2] + rz,
            nx,
            ny,
            nz,
            effectiveImpactSpeed
          );
        }
      }
    }

    if (isActive) {
      if (springK > 0) {
        state.vel[i3] += (state.basePos[i3] - state.pos[i3]) * springK * safeDt;
        state.vel[i3 + 1] += (state.basePos[i3 + 1] - state.pos[i3 + 1]) * springK * safeDt;
        state.vel[i3 + 2] += (state.basePos[i3 + 2] - state.pos[i3 + 2]) * springK * safeDt;
      }

      state.pos[i3] += state.vel[i3] * safeDt;
      state.pos[i3 + 1] += state.vel[i3 + 1] * safeDt;
      state.pos[i3 + 2] += state.vel[i3 + 2] * safeDt;

      // Soft elastic orbital corridor containment keeps scattered rocks inside the physical belt annulus
      if (beltOuterR > beltInnerR && beltOuterR > 0) {
        const rx = state.pos[i3];
        const rz = state.pos[i3 + 2];
        const r = Math.hypot(rx, rz);
        if (r > beltOuterR && r > 1e-4) {
          const nx = rx / r;
          const nz = rz / r;
          state.pos[i3] = nx * beltOuterR;
          state.pos[i3 + 2] = nz * beltOuterR;
          const vn = state.vel[i3] * nx + state.vel[i3 + 2] * nz;
          if (vn > 0) {
            const bounce = -(1 + Math.min(0.92, restitution)) * vn;
            state.vel[i3] += nx * bounce;
            state.vel[i3 + 2] += nz * bounce;
          }
        } else if (beltInnerR > 0 && r < beltInnerR && r > 1e-4) {
          const nx = rx / r;
          const nz = rz / r;
          state.pos[i3] = nx * beltInnerR;
          state.pos[i3 + 2] = nz * beltInnerR;
          const vn = state.vel[i3] * nx + state.vel[i3 + 2] * nz;
          if (vn < 0) {
            const bounce = -(1 + Math.min(0.92, restitution)) * vn;
            state.vel[i3] += nx * bounce;
            state.vel[i3 + 2] += nz * bounce;
          }
        }
      }
      if (beltHalfHeight > 0) {
        if (state.pos[i3 + 1] > beltHalfHeight && state.vel[i3 + 1] > 0) {
          state.pos[i3 + 1] = beltHalfHeight;
          state.vel[i3 + 1] *= -Math.min(0.92, restitution);
        } else if (state.pos[i3 + 1] < -beltHalfHeight && state.vel[i3 + 1] < 0) {
          state.pos[i3 + 1] = -beltHalfHeight;
          state.vel[i3 + 1] *= -Math.min(0.92, restitution);
        }
      }

      state.rot[i3] += state.angVel[i3] * safeDt;
      state.rot[i3 + 1] += state.angVel[i3 + 1] * safeDt;
      state.rot[i3 + 2] += state.angVel[i3 + 2] * safeDt;

      state.vel[i3] *= linearDrag;
      state.vel[i3 + 1] *= linearDrag;
      state.vel[i3 + 2] *= linearDrag;
      state.angVel[i3] *= angularDrag;
      state.angVel[i3 + 1] *= angularDrag;
      state.angVel[i3 + 2] *= angularDrag;

      if (state.hitFlash[i] > 0) {
        state.hitFlash[i] = Math.max(0, state.hitFlash[i] - safeDt * 2.2);
      }

      const vSq =
        state.vel[i3] * state.vel[i3] +
        state.vel[i3 + 1] * state.vel[i3 + 1] +
        state.vel[i3 + 2] * state.vel[i3 + 2];
      const wSq =
        state.angVel[i3] * state.angVel[i3] +
        state.angVel[i3 + 1] * state.angVel[i3 + 1] +
        state.angVel[i3 + 2] * state.angVel[i3 + 2];

      dirty = true;
      if (vSq < 1e-4 && wSq < 1e-4 && state.hitFlash[i] <= 0.001) {
        state.vel[i3] = 0;
        state.vel[i3 + 1] = 0;
        state.vel[i3 + 2] = 0;
        state.angVel[i3] = 0;
        state.angVel[i3 + 1] = 0;
        state.angVel[i3 + 2] = 0;
        state.hitFlash[i] = 0;
        state.active[i] = 0;
      }
    }

    if (dirty) {
      if (outDirtyIndices) outDirtyIndices.push(i);
      if (outDirtyBuckets) {
        const b = state.bucketIdx[i];
        if (b >= 0 && b < outDirtyBuckets.length) {
          outDirtyBuckets[b] = 1;
        }
      }
    }
  }

  return impactCount;
}
