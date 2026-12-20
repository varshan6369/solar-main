export type Vec3 = [number, number, number];
export type Quat4 = [number, number, number, number];

export const POSE_BUFFER_DELAY_MS = 1000;
export const POSE_MAX_EXTRAPOLATION_MS = 1500;
export const MAX_POSE_BUFFER_LEN = 12;

export interface PoseSnapshot {
  timestampMs: number;
  tier: string;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  position: Vec3;
  quaternion: Quat4;
}

export interface PeerPoseBuffer {
  snapshots: PoseSnapshot[];
}

export interface InterpolatedPose {
  position: Vec3;
  quaternion: Quat4;
  snapped: boolean;
}

export function createPeerPoseBuffer(): PeerPoseBuffer {
  return { snapshots: [] };
}

export function vec3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function normalizeQuat(q: Quat4): Quat4 {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-8) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function quatSlerp(aRaw: Quat4, bRaw: Quat4, tRaw: number): Quat4 {
  const t = Math.max(0, Math.min(1, tRaw));
  const a = normalizeQuat(aRaw);
  let b = normalizeQuat(bRaw);

  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot < 0) {
    dot = -dot;
    b = [-b[0], -b[1], -b[2], -b[3]];
  }

  if (dot > 0.9995) {
    return normalizeQuat([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
      a[3] + (b[3] - a[3]) * t,
    ]);
  }

  const theta0 = Math.acos(Math.min(1, dot));
  const sinTheta0 = Math.sin(theta0);
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);

  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;

  return normalizeQuat([
    s0 * a[0] + s1 * b[0],
    s0 * a[1] + s1 * b[1],
    s0 * a[2] + s1 * b[2],
    s0 * a[3] + s1 * b[3],
  ]);
}

/**
 * Computes unit quaternion [x, y, z, w] for a -Z forward spacecraft pointing
 * from `pos` toward `target` (matching Three.js Object3D coordinate frame).
 */
export function computeForwardQuaternion(pos: Vec3, target: Vec3 | null): Quat4 {
  if (!target) return [0, 0, 0, 1];
  const fx = target[0] - pos[0];
  const fy = target[1] - pos[1];
  const fz = target[2] - pos[2];
  const fLen = Math.hypot(fx, fy, fz);
  if (!Number.isFinite(fLen) || fLen < 1e-4) return [0, 0, 0, 1];

  // +Z points opposite forward (-forward)
  const zx = -fx / fLen;
  const zy = -fy / fLen;
  const zz = -fz / fLen;

  // Choose stable world-up unless forward is collinear with +Y
  const upY = Math.abs(zy) > 0.99 ? 0 : 1;
  const upZ = Math.abs(zy) > 0.99 ? 1 : 0;

  // X = normalize(up x Z)
  let xx = upY * zz - upZ * zy;
  let xy = upZ * zx - 0 * zz;
  let xz = 0 * zy - upY * zx;
  const xLen = Math.hypot(xx, xy, xz);
  if (xLen < 1e-6) return [0, 0, 0, 1];
  xx /= xLen;
  xy /= xLen;
  xz /= xLen;

  // Y = Z x X
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  // Convert orthonormal rotation matrix [X Y Z] into quaternion
  const m00 = xx, m01 = yx, m02 = zx;
  const m10 = xy, m11 = yy, m12 = zy;
  const m20 = xz, m21 = yz, m22 = zz;
  const trace = m00 + m11 + m22;

  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    return normalizeQuat([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]);
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    return normalizeQuat([0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]);
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    return normalizeQuat([(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]);
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    return normalizeQuat([(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]);
  }
}

/**
 * Extrapolates orientation beyond `b` along the shortest-arc angular velocity from `a` to `b`.
 * Clamps extrapolated turn angle to <= pi/2 so packet jitter never whips spacecraft around.
 */
function extrapolateQuat(aRaw: Quat4, bRaw: Quat4, ratio: number): Quat4 {
  const a = normalizeQuat(aRaw);
  let b = normalizeQuat(bRaw);
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot < 0) {
    dot = -dot;
    b = [-b[0], -b[1], -b[2], -b[3]];
  }
  const safeRatio = Math.max(0, ratio);
  if (safeRatio <= 0 || dot > 0.99995) {
    return b;
  }
  const halfAngle = Math.acos(Math.min(1, dot));
  const sinHalf = Math.sin(halfAngle);
  if (sinHalf < 1e-6) return b;

  // Delta rotation q_d = b * conj(a); extrapolate by safeRatio while capping turn <= pi/2
  const maxExtraHalf = Math.PI * 0.25;
  const extraHalf = Math.min(maxExtraHalf, halfAngle * safeRatio);
  const totalHalf = halfAngle + extraHalf;
  const sA = Math.sin(halfAngle - totalHalf) / sinHalf;
  const sB = Math.sin(totalHalf) / sinHalf;
  return normalizeQuat([
    sA * a[0] + sB * b[0],
    sA * a[1] + sB * b[1],
    sA * a[2] + sB * b[2],
    sA * a[3] + sB * b[3],
  ]);
}

export function pushPoseSnapshot(buffer: PeerPoseBuffer, next: PoseSnapshot): boolean {
  const snaps = buffer.snapshots;
  const prev = snaps[snaps.length - 1];
  if (prev) {
    const viewChanged =
      prev.tier !== next.tier ||
      prev.exoplanetName !== next.exoplanetName ||
      prev.exoplanetMode !== next.exoplanetMode;
    if (viewChanged) {
      if (next.timestampMs < prev.timestampMs) {
        return false;
      }
      buffer.snapshots = [next];
      return true;
    }
    // Never overwrite a newer snapshot with a stale or duplicate out-of-order pose
    if (next.timestampMs <= prev.timestampMs) {
      return false;
    }
  }
  snaps.push(next);
  if (snaps.length > MAX_POSE_BUFFER_LEN) {
    snaps.splice(0, snaps.length - MAX_POSE_BUFFER_LEN);
  }
  return false;
}

export function sampleInterpolatedPose(
  buffer: PeerPoseBuffer,
  nowMs: number,
  bufferDelayMs = POSE_BUFFER_DELAY_MS,
  maxExtrapolationMs = POSE_MAX_EXTRAPOLATION_MS
): InterpolatedPose | null {
  const snaps = buffer.snapshots;
  if (snaps.length === 0) return null;
  if (snaps.length === 1) {
    return {
      position: [...snaps[0].position],
      quaternion: [...snaps[0].quaternion],
      snapped: true,
    };
  }

  const renderTime = nowMs - bufferDelayMs;

  if (renderTime <= snaps[0].timestampMs) {
    return {
      position: [...snaps[0].position],
      quaternion: [...snaps[0].quaternion],
      snapped: false,
    };
  }

  for (let i = 0; i < snaps.length - 1; i++) {
    const a = snaps[i];
    const b = snaps[i + 1];
    if (renderTime <= b.timestampMs) {
      const span = b.timestampMs - a.timestampMs;
      const alpha = span > 0 ? Math.max(0, Math.min(1, (renderTime - a.timestampMs) / span)) : 1;
      return {
        position: vec3Lerp(a.position, b.position, alpha),
        quaternion: quatSlerp(a.quaternion, b.quaternion, alpha),
        snapped: false,
      };
    }
  }

  // renderTime is ahead of the newest snapshot: extrapolate linear velocity and angular velocity
  const prev = snaps[snaps.length - 2];
  const latest = snaps[snaps.length - 1];
  const gapMs = renderTime - latest.timestampMs;
  const clampedGapMs = Math.max(0, Math.min(maxExtrapolationMs, gapMs));
  const segMs = latest.timestampMs - prev.timestampMs;
  if (segMs <= 0 || segMs > 5000) {
    return {
      position: [...latest.position],
      quaternion: [...latest.quaternion],
      snapped: false,
    };
  }

  const ratio = clampedGapMs / segMs;
  return {
    position: [
      latest.position[0] + (latest.position[0] - prev.position[0]) * ratio,
      latest.position[1] + (latest.position[1] - prev.position[1]) * ratio,
      latest.position[2] + (latest.position[2] - prev.position[2]) * ratio,
    ],
    quaternion: extrapolateQuat(prev.quaternion, latest.quaternion, ratio),
    snapped: false,
  };
}
