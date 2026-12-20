/**
 * O(n) zero-GC spatial-hash broad-phase solver for mutual asteroid-asteroid collisions,
 * rotational tumble impulse transfer, and planet/moon hard-surface impact resolution.
 */

import type { AsteroidPhysicsState, AsteroidImpactEvent } from '../three/asteroidPhysics';

export interface SpatialHashBuffers {
  tableSize: number;
  cellSize: number;
  cellHeads: Int32Array;
  nextIdx: Int32Array;
}

export interface SolidBodyObstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  restitution: number;
}

export function createSpatialHashBuffers(
  maxBodies: number,
  cellSize = 2.0,
  tableSize = 4096
): SpatialHashBuffers {
  return {
    tableSize,
    cellSize: Math.max(1e-3, cellSize),
    cellHeads: new Int32Array(tableSize),
    nextIdx: new Int32Array(maxBodies),
  };
}

function hashCell(cx: number, cy: number, cz: number, mask: number): number {
  const h = (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791);
  return h & mask;
}

/**
 * Steps mutual asteroid-asteroid collisions, tumble excitation, and optional
 * solid-body planet/moon collisions using a zero-allocation spatial hash grid.
 *
 * Returns the number of pairwise asteroid-asteroid collisions resolved this step.
 */
export function stepAsteroidMutualCollisions(params: {
  state: AsteroidPhysicsState;
  hash: SpatialHashBuffers;
  dt: number;
  restitution?: number;
  friction?: number;
  onlyActivePairs?: boolean;
  obstacles?: ReadonlyArray<SolidBodyObstacle>;
  onImpact?: (ev: AsteroidImpactEvent) => void;
  outDirtyBuckets?: Uint8Array;
  outDirtyIndices?: number[];
}): number {
  const {
    state,
    hash,
    dt,
    restitution = 0.65,
    friction = 0.42,
    onlyActivePairs = false,
    obstacles = [],
    onImpact,
    outDirtyBuckets,
    outDirtyIndices,
  } = params;

  const n = state.count;
  if (n === 0 || dt <= 0) return 0;

  const maxW = 11;
  const maxWSq = maxW * maxW;
  const maxAstSpeed = 42;
  const maxAstSpeedSq = maxAstSpeed * maxAstSpeed;
  let collisions = 0;

  if (n > 1) {
    const { cellHeads, nextIdx, tableSize, cellSize } = hash;
    const mask = tableSize - 1;
    const invCell = 1 / cellSize;

    // 1. Reset heads in O(tableSize) without allocating
    cellHeads.fill(-1);

    // 2. Insert asteroids into spatial hash
    for (let i = 0; i < n; i++) {
      if (onlyActivePairs && state.active[i] === 0) {
        nextIdx[i] = -1;
        continue;
      }
      const i3 = i * 3;
      const px = state.pos[i3];
      const py = state.pos[i3 + 1];
      const pz = state.pos[i3 + 2];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
        nextIdx[i] = -1;
        continue;
      }
      const cx = Math.floor(px * invCell);
      const cy = Math.floor(py * invCell);
      const cz = Math.floor(pz * invCell);
      const bucket = hashCell(cx, cy, cz, mask);
      nextIdx[i] = cellHeads[bucket];
      cellHeads[bucket] = i;
    }

    // 3. Query 27 neighboring cells for each candidate asteroid
    for (let i = 0; i < n; i++) {
      if (onlyActivePairs && state.active[i] === 0) continue;
      const i3 = i * 3;
      let xi = state.pos[i3];
      let yi = state.pos[i3 + 1];
      let zi = state.pos[i3 + 2];
      if (!Number.isFinite(xi) || !Number.isFinite(yi) || !Number.isFinite(zi)) continue;
      const ri = Math.max(0.02, state.radius[i]);
      const mi = Math.max(1e-6, state.mass[i]);
      const invMi = 1 / mi;
      // Solid sphere moment of inertia I = (2/5) m r^2 -> invI = 2.5 / (m r^2)
      const invIi = 2.5 / (mi * ri * ri);

      const cx = Math.floor(xi * invCell);
      const cy = Math.floor(yi * invCell);
      const cz = Math.floor(zi * invCell);

      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            let j = cellHeads[hashCell(cx + dx, cy + dy, cz + dz, mask)];
            while (j !== -1) {
              if (j > i) {
                const j3 = j * 3;
                const rx = state.pos[j3] - xi;
                const ry = state.pos[j3 + 1] - yi;
                const rz = state.pos[j3 + 2] - zi;
                const rj = Math.max(0.02, state.radius[j]);
                const minDist = ri + rj;
                const distSq = rx * rx + ry * ry + rz * rz;

                if (distSq < minDist * minDist) {
                  const dist = Math.sqrt(Math.max(distSq, 1e-10));
                  const nx = dist > 1e-6 ? rx / dist : 1;
                  const ny = dist > 1e-6 ? ry / dist : 0;
                  const nz = dist > 1e-6 ? rz / dist : 0;

                  const mj = Math.max(1e-6, state.mass[j]);
                  const invMj = 1 / mj;
                  const invIj = 2.5 / (mj * rj * rj);
                  const invMassSum = invMi + invMj;

                  // Positional separation proportional to inverse mass
                  const overlap = minDist - dist;
                  const sepScale = overlap / invMassSum;
                  xi -= nx * sepScale * invMi;
                  yi -= ny * sepScale * invMi;
                  zi -= nz * sepScale * invMi;
                  state.pos[i3] = xi;
                  state.pos[i3 + 1] = yi;
                  state.pos[i3 + 2] = zi;
                  state.pos[j3] += nx * sepScale * invMj;
                  state.pos[j3 + 1] += ny * sepScale * invMj;
                  state.pos[j3 + 2] += nz * sepScale * invMj;
                  if (overlap > 1e-4) {
                    if (outDirtyBuckets) {
                      const bi = state.bucketIdx[i];
                      const bj = state.bucketIdx[j];
                      if (bi >= 0 && bi < outDirtyBuckets.length) outDirtyBuckets[bi] = 1;
                      if (bj >= 0 && bj < outDirtyBuckets.length) outDirtyBuckets[bj] = 1;
                    }
                    if (outDirtyIndices) {
                      outDirtyIndices.push(i, j);
                    }
                  }

                  // Lever arms from each body center to the contact point
                  const rix = nx * ri;
                  const riy = ny * ri;
                  const riz = nz * ri;
                  const rjx = -nx * rj;
                  const rjy = -ny * rj;
                  const rjz = -nz * rj;

                  // Contact-point velocities v + ω × r
                  const wix = state.angVel[i3];
                  const wiy = state.angVel[i3 + 1];
                  const wiz = state.angVel[i3 + 2];
                  const wjx = state.angVel[j3];
                  const wjy = state.angVel[j3 + 1];
                  const wjz = state.angVel[j3 + 2];

                  const vix = state.vel[i3] + (wiy * riz - wiz * riy);
                  const viy = state.vel[i3 + 1] + (wiz * rix - wix * riz);
                  const viz = state.vel[i3 + 2] + (wix * riy - wiy * rix);

                  const vjx = state.vel[j3] + (wjy * rjz - wjz * rjy);
                  const vjy = state.vel[j3 + 1] + (wjz * rjx - wjx * rjz);
                  const vjz = state.vel[j3 + 2] + (wjx * rjy - wjy * rjx);

                  const rvx = vjx - vix;
                  const rvy = vjy - viy;
                  const rvz = vjz - viz;
                  const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

                  if (velAlongNormal < 0) {
                    // Normal restitution impulse (conserves total linear momentum exactly)
                    const jn = (-(1 + restitution) * velAlongNormal) / invMassSum;
                    const impX = jn * nx;
                    const impY = jn * ny;
                    const impZ = jn * nz;

                    state.vel[i3] -= impX * invMi;
                    state.vel[i3 + 1] -= impY * invMi;
                    state.vel[i3 + 2] -= impZ * invMi;
                    state.vel[j3] += impX * invMj;
                    state.vel[j3 + 1] += impY * invMj;
                    state.vel[j3 + 2] += impZ * invMj;

                    // Coulomb tangential friction impulse + exact lever-arm torque (conserves L & J)
                    const txRaw = rvx - velAlongNormal * nx;
                    const tyRaw = rvy - velAlongNormal * ny;
                    const tzRaw = rvz - velAlongNormal * nz;
                    const tLen = Math.hypot(txRaw, tyRaw, tzRaw);
                    if (tLen > 1e-6 && friction > 0) {
                      const tx = txRaw / tLen;
                      const ty = tyRaw / tLen;
                      const tz = tzRaw / tLen;

                      // For spheres, r_k × t has magnitude r_k perpendicular to contact normal
                      const effInvMassT = invMassSum + ri * ri * invIi + rj * rj * invIj;
                      const jtRaw = -tLen / effInvMassT;
                      const maxJt = friction * jn;
                      const jt = jtRaw < -maxJt ? -maxJt : jtRaw > maxJt ? maxJt : jtRaw;

                      const fImpX = jt * tx;
                      const fImpY = jt * ty;
                      const fImpZ = jt * tz;

                      state.vel[i3] -= fImpX * invMi;
                      state.vel[i3 + 1] -= fImpY * invMi;
                      state.vel[i3 + 2] -= fImpZ * invMi;
                      state.vel[j3] += fImpX * invMj;
                      state.vel[j3 + 1] += fImpY * invMj;
                      state.vel[j3 + 2] += fImpZ * invMj;

                      // Angular impulse: Δω_i = I_i⁻¹ (r_i × (-fImp)), Δω_j = I_j⁻¹ (r_j × (+fImp))
                      state.angVel[i3] -= (riy * fImpZ - riz * fImpY) * invIi;
                      state.angVel[i3 + 1] -= (riz * fImpX - rix * fImpZ) * invIi;
                      state.angVel[i3 + 2] -= (rix * fImpY - riy * fImpX) * invIi;
                      state.angVel[j3] += (rjy * fImpZ - rjz * fImpY) * invIj;
                      state.angVel[j3 + 1] += (rjz * fImpX - rjx * fImpZ) * invIj;
                      state.angVel[j3 + 2] += (rjx * fImpY - rjy * fImpX) * invIj;

                      const wiSq =
                        state.angVel[i3] * state.angVel[i3] +
                        state.angVel[i3 + 1] * state.angVel[i3 + 1] +
                        state.angVel[i3 + 2] * state.angVel[i3 + 2];
                      if (wiSq > maxWSq) {
                        const s = maxW / Math.sqrt(wiSq);
                        state.angVel[i3] *= s;
                        state.angVel[i3 + 1] *= s;
                        state.angVel[i3 + 2] *= s;
                      }
                      const wjSq =
                        state.angVel[j3] * state.angVel[j3] +
                        state.angVel[j3 + 1] * state.angVel[j3 + 1] +
                        state.angVel[j3 + 2] * state.angVel[j3 + 2];
                      if (wjSq > maxWSq) {
                        const s = maxW / Math.sqrt(wjSq);
                        state.angVel[j3] *= s;
                        state.angVel[j3 + 1] *= s;
                        state.angVel[j3 + 2] *= s;
                      }
                    }

                    const viSq =
                      state.vel[i3] * state.vel[i3] +
                      state.vel[i3 + 1] * state.vel[i3 + 1] +
                      state.vel[i3 + 2] * state.vel[i3 + 2];
                    if (viSq > maxAstSpeedSq) {
                      const s = maxAstSpeed / Math.sqrt(viSq);
                      state.vel[i3] *= s;
                      state.vel[i3 + 1] *= s;
                      state.vel[i3 + 2] *= s;
                    }
                    const vjSq =
                      state.vel[j3] * state.vel[j3] +
                      state.vel[j3 + 1] * state.vel[j3 + 1] +
                      state.vel[j3 + 2] * state.vel[j3 + 2];
                    if (vjSq > maxAstSpeedSq) {
                      const s = maxAstSpeed / Math.sqrt(vjSq);
                      state.vel[j3] *= s;
                      state.vel[j3 + 1] *= s;
                      state.vel[j3 + 2] *= s;
                    }

                    const impactSpeed = -velAlongNormal;
                    if (impactSpeed > 0.005) {
                      state.active[i] = 1;
                      state.active[j] = 1;
                      if (impactSpeed > 0.05) {
                        state.hitFlash[i] = Math.min(1, state.hitFlash[i] + 0.85);
                        state.hitFlash[j] = Math.min(1, state.hitFlash[j] + 0.85);
                      }
                      if (outDirtyBuckets) {
                        const bi = state.bucketIdx[i];
                        const bj = state.bucketIdx[j];
                        if (bi >= 0 && bi < outDirtyBuckets.length) outDirtyBuckets[bi] = 1;
                        if (bj >= 0 && bj < outDirtyBuckets.length) outDirtyBuckets[bj] = 1;
                      }
                      if (outDirtyIndices) {
                        outDirtyIndices.push(i, j);
                      }
                      if (onImpact && impactSpeed > 0.05) {
                        onImpact({
                          x: xi + rix,
                          y: yi + riy,
                          z: zi + riz,
                          nx,
                          ny,
                          nz,
                          speed: impactSpeed,
                        });
                      }
                    }
                    collisions++;
                  }
                }
              }
              j = nextIdx[j];
            }
          }
        }
      }
    }
  }

  // 4. Resolve asteroid vs solid planetary/lunar obstacle impacts with rigid-body bounce & friction
  for (let o = 0; o < obstacles.length; o++) {
    const obs = obstacles[o];
    for (let i = 0; i < n; i++) {
      if (onlyActivePairs && state.active[i] === 0) continue;
      const i3 = i * 3;
      const ri = Math.max(0.02, state.radius[i]);
      const dx = state.pos[i3] - obs.x;
      const dy = state.pos[i3 + 1] - obs.y;
      const dz = state.pos[i3 + 2] - obs.z;
      const minDist = obs.radius + ri;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(Math.max(distSq, 1e-10));
      const nx = dist > 1e-6 ? dx / dist : 0;
      const ny = dist > 1e-6 ? dy / dist : 1;
      const nz = dist > 1e-6 ? dz / dist : 0;
      state.pos[i3] = obs.x + nx * minDist;
      state.pos[i3 + 1] = obs.y + ny * minDist;
      state.pos[i3 + 2] = obs.z + nz * minDist;
      state.active[i] = 1;
      if (outDirtyBuckets) {
        const bi = state.bucketIdx[i];
        if (bi >= 0 && bi < outDirtyBuckets.length) outDirtyBuckets[bi] = 1;
      }
      if (outDirtyIndices) {
        outDirtyIndices.push(i);
      }

      // Contact point lever arm from asteroid center to planet surface
      const rix = -nx * ri;
      const riy = -ny * ri;
      const riz = -nz * ri;
      const wix = state.angVel[i3];
      const wiy = state.angVel[i3 + 1];
      const wiz = state.angVel[i3 + 2];
      const vcx = state.vel[i3] + (wiy * riz - wiz * riy);
      const vcy = state.vel[i3 + 1] + (wiz * rix - wix * riz);
      const vcz = state.vel[i3 + 2] + (wix * riy - wiy * rix);

      const vn = vcx * nx + vcy * ny + vcz * nz;
      if (vn < 0) {
        const mi = Math.max(1e-6, state.mass[i]);
        const invMi = 1 / mi;
        const invIi = 2.5 / (mi * ri * ri);

        const jn = -(1 + obs.restitution) * vn * mi;
        state.vel[i3] += nx * jn * invMi;
        state.vel[i3 + 1] += ny * jn * invMi;
        state.vel[i3 + 2] += nz * jn * invMi;

        // Coulomb tangential friction imparts realistic grazing spin when bouncing off a planet limb
        const txRaw = vcx - vn * nx;
        const tyRaw = vcy - vn * ny;
        const tzRaw = vcz - vn * nz;
        const tLen = Math.hypot(txRaw, tyRaw, tzRaw);
        if (tLen > 1e-6 && friction > 0) {
          const tx = txRaw / tLen;
          const ty = tyRaw / tLen;
          const tz = tzRaw / tLen;
          const effInvMassT = invMi + ri * ri * invIi;
          const jtRaw = -tLen / effInvMassT;
          const maxJt = friction * jn;
          const jt = jtRaw < -maxJt ? -maxJt : jtRaw > maxJt ? maxJt : jtRaw;
          const fImpX = jt * tx;
          const fImpY = jt * ty;
          const fImpZ = jt * tz;
          state.vel[i3] += fImpX * invMi;
          state.vel[i3 + 1] += fImpY * invMi;
          state.vel[i3 + 2] += fImpZ * invMi;
          state.angVel[i3] += (riy * fImpZ - riz * fImpY) * invIi;
          state.angVel[i3 + 1] += (riz * fImpX - rix * fImpZ) * invIi;
          state.angVel[i3 + 2] += (rix * fImpY - riy * fImpX) * invIi;
        }

        const vObsSq =
          state.vel[i3] * state.vel[i3] +
          state.vel[i3 + 1] * state.vel[i3 + 1] +
          state.vel[i3 + 2] * state.vel[i3 + 2];
        if (vObsSq > maxAstSpeedSq) {
          const s = maxAstSpeed / Math.sqrt(vObsSq);
          state.vel[i3] *= s;
          state.vel[i3 + 1] *= s;
          state.vel[i3 + 2] *= s;
        }

        const wObsSq =
          state.angVel[i3] * state.angVel[i3] +
          state.angVel[i3 + 1] * state.angVel[i3 + 1] +
          state.angVel[i3 + 2] * state.angVel[i3 + 2];
        if (wObsSq > maxWSq) {
          const s = maxW / Math.sqrt(wObsSq);
          state.angVel[i3] *= s;
          state.angVel[i3 + 1] *= s;
          state.angVel[i3 + 2] *= s;
        }

        state.hitFlash[i] = 1;
        if (onImpact) {
          onImpact({
            x: obs.x + nx * obs.radius,
            y: obs.y + ny * obs.radius,
            z: obs.z + nz * obs.radius,
            nx,
            ny,
            nz,
            speed: -vn,
          });
        }
        collisions++;
      }
    }
  }

  return collisions;
}
