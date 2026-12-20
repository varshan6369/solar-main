/**
 * Zero-allocation solid-body spherical collision solver for camera & spacecraft.
 * Supports continuous swept segment-sphere testing (preventing high-speed tunneling)
 * plus bounded multi-pass overlap relaxation (preventing order-dependent snap jitter),
 * sliding velocity tangentially with zero energy injection.
 */

export interface CollisionSphere {
  x: number;
  y: number;
  z: number;
  /** Minimum clear center-to-camera distance (body radius + safety margin). */
  radius: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

const MAX_RELAX_PASSES = 3;

/**
 * Resolves camera/ship position and velocity against an array of solid collision spheres.
 * When `prevPosition` is provided, tests the swept motion segment `prevPosition -> position`
 * first so fast Fly Mode steps cannot tunnel through thin moons or planets.
 * Pushes position outward along the contact normal and cancels only the inward radial
 * velocity component (`v · n < 0`), preserving smooth tangential glide.
 *
 * @returns number of collision contacts resolved during this step.
 */
export function resolveBodyCollisions(
  position: Vec3Like,
  velocity: Vec3Like | null,
  spheres: ReadonlyArray<CollisionSphere>,
  count: number,
  extraClearance = 0,
  prevPosition?: Readonly<Vec3Like> | null
): number {
  let hits = 0;
  const safeCount = Math.min(count, spheres.length);
  if (safeCount <= 0) return 0;

  let sweptIdx = -1;

  // 1. Continuous swept segment-sphere check when previous position is supplied
  if (prevPosition) {
    const segX = position.x - prevPosition.x;
    const segY = position.y - prevPosition.y;
    const segZ = position.z - prevPosition.z;
    const a = segX * segX + segY * segY + segZ * segZ;

    if (a > 1e-12) {
      let earliestT = 2.0;

      for (let i = 0; i < safeCount; i++) {
        const s = spheres[i];
        const minDist = s.radius + extraClearance;
        if (minDist <= 0) continue;

        const mx = prevPosition.x - s.x;
        const my = prevPosition.y - s.y;
        const mz = prevPosition.z - s.z;
        const c = mx * mx + my * my + mz * mz - minDist * minDist;

        // Already overlapping at segment start — defer to overlap relaxation pass
        if (c <= 0) continue;

        const b = mx * segX + my * segY + mz * segZ;
        if (b >= 0) continue; // Moving away from or parallel to sphere

        const disc = b * b - a * c;
        if (disc < 0) continue;

        const t = (-b - Math.sqrt(disc)) / a;
        if (t >= 0 && t <= 1 && t < earliestT) {
          earliestT = t;
          sweptIdx = i;
        }
      }

      if (sweptIdx >= 0) {
        const s = spheres[sweptIdx];
        const minDist = s.radius + extraClearance;

        const hitX = prevPosition.x + segX * earliestT;
        const hitY = prevPosition.y + segY * earliestT;
        const hitZ = prevPosition.z + segZ * earliestT;

        const dx = hitX - s.x;
        const dy = hitY - s.y;
        const dz = hitZ - s.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        let nx = 0;
        let ny = 1;
        let nz = 0;
        if (distSq > 1e-10) {
          const invDist = 1 / Math.sqrt(distSq);
          nx = dx * invDist;
          ny = dy * invDist;
          nz = dz * invDist;
        }

        // Slide remaining segment displacement tangentially along the contact plane
        const remFrac = 1 - earliestT;
        let remX = segX * remFrac;
        let remY = segY * remFrac;
        let remZ = segZ * remFrac;
        const remN = remX * nx + remY * ny + remZ * nz;
        if (remN < 0) {
          remX -= nx * remN;
          remY -= ny * remN;
          remZ -= nz * remN;
        }

        position.x = s.x + nx * minDist + remX;
        position.y = s.y + ny * minDist + remY;
        position.z = s.z + nz * minDist + remZ;

        // Re-project to at least minDist if tangential chord drifted outward/inward
        const pdx = position.x - s.x;
        const pdy = position.y - s.y;
        const pdz = position.z - s.z;
        const pDistSq = pdx * pdx + pdy * pdy + pdz * pdz;
        if (pDistSq < minDist * minDist && pDistSq > 1e-10) {
          const scale = minDist / Math.sqrt(pDistSq);
          position.x = s.x + pdx * scale;
          position.y = s.y + pdy * scale;
          position.z = s.z + pdz * scale;
        }

        if (velocity) {
          const vn = velocity.x * nx + velocity.y * ny + velocity.z * nz;
          if (vn < 0) {
            velocity.x -= nx * vn;
            velocity.y -= ny * vn;
            velocity.z -= nz * vn;
          }
        }

        hits++;
      }
    }
  }

  // 2. Bounded multi-pass overlap relaxation (handles static overlaps & multi-sphere corners)
  for (let pass = 0; pass < MAX_RELAX_PASSES; pass++) {
    let passHits = 0;

    for (let i = 0; i < safeCount; i++) {
      const s = spheres[i];
      const minDist = s.radius + extraClearance;
      if (minDist <= 0) continue;

      const dx = position.x - s.x;
      const dy = position.y - s.y;
      const dz = position.z - s.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const minDistSq = minDist * minDist;

      // After pass 0 (or swept hit), allow 1-ULP floating-point surface tolerance so settled contacts don't double-count
      const tolSq =
        pass > 0 || i === sweptIdx ? Math.max(1e-12, minDistSq * 1e-10) : 0;
      if (distSq >= minDistSq - tolSq) continue;

      let nx: number;
      let ny: number;
      let nz: number;
      if (distSq > 1e-10) {
        const invDist = 1 / Math.sqrt(distSq);
        nx = dx * invDist;
        ny = dy * invDist;
        nz = dz * invDist;
      } else {
        // Degenerate exact center overlap: push upward safely
        nx = 0;
        ny = 1;
        nz = 0;
      }

      position.x = s.x + nx * minDist;
      position.y = s.y + ny * minDist;
      position.z = s.z + nz * minDist;

      if (velocity) {
        const vn = velocity.x * nx + velocity.y * ny + velocity.z * nz;
        if (vn < 0) {
          // Cancel inward radial speed completely (zero energy injection / rest contact)
          velocity.x -= nx * vn;
          velocity.y -= ny * vn;
          velocity.z -= nz * vn;
        }
      }

      passHits++;
      if (pass === 0) {
        hits++;
      }
    }

    if (passHits === 0) break;
  }

  return hits;
}

/**
 * Reusable pre-allocated pool of collision spheres (zero GC inside animation loop).
 */
export function createCollisionSpherePool(capacity: number): {
  items: CollisionSphere[];
  count: number;
  reset: () => void;
  push: (x: number, y: number, z: number, radius: number) => void;
} {
  const items: CollisionSphere[] = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
  }));
  const pool = {
    items,
    count: 0,
    reset() {
      pool.count = 0;
    },
    push(x: number, y: number, z: number, radius: number) {
      if (pool.count >= items.length || !(radius > 0)) return;
      const s = items[pool.count++];
      s.x = x;
      s.y = y;
      s.z = z;
      s.radius = radius;
    },
  };
  return pool;
}
