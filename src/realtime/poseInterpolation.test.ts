import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForwardQuaternion,
  createPeerPoseBuffer,
  POSE_BUFFER_DELAY_MS,
  POSE_MAX_EXTRAPOLATION_MS,
  pushPoseSnapshot,
  sampleInterpolatedPose,
} from './poseInterpolation.ts';

describe('PoseInterpolation snapshot buffer (Slice 5)', () => {
  it('returns single snapshot position and orientation immediately without lag errors', () => {
    const buf = createPeerPoseBuffer();
    const q = computeForwardQuaternion([0, 0, 0], [0, 0, -10]);
    const viewChanged = pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [12, 4, -8],
      quaternion: q,
    });
    assert.equal(viewChanged, false);

    const sampled = sampleInterpolatedPose(buf, 1250);
    assert.ok(sampled);
    assert.deepEqual(sampled.position, [12, 4, -8]);
    assert.equal(sampled.snapped, true);
  });

  it('interpolates position with lerp and heading with quaternion slerp ~1s behind snapshots', () => {
    const buf = createPeerPoseBuffer();
    const qNorth = computeForwardQuaternion([0, 0, 0], [0, 0, -10]);
    const qEast = computeForwardQuaternion([10, 0, 0], [20, 0, 0]);

    pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [0, 0, 0],
      quaternion: qNorth,
    });
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [10, 20, -30],
      quaternion: qEast,
    });

    // Render time = now - 1000ms. At now = 2500, renderTime = 1500 (exact midpoint alpha = 0.5)
    assert.equal(POSE_BUFFER_DELAY_MS, 1000);
    const mid = sampleInterpolatedPose(buf, 2500);
    assert.ok(mid);
    assert.equal(mid.snapped, false);
    assert.ok(Math.abs(mid.position[0] - 5) < 1e-6);
    assert.ok(Math.abs(mid.position[1] - 10) < 1e-6);
    assert.ok(Math.abs(mid.position[2] - -15) < 1e-6);
    // Mid-rotation quaternion must remain unit length and partway between qNorth and qEast
    const qLen = Math.hypot(...mid.quaternion);
    assert.ok(Math.abs(qLen - 1) < 1e-6);
    assert.ok(Math.abs(mid.quaternion[1] - qNorth[1]) > 0.05);
    assert.ok(Math.abs(mid.quaternion[1] - qEast[1]) > 0.05);
  });

  it('snaps cleanly and drops prior history when cosmic tier or exoplanet view changes', () => {
    const buf = createPeerPoseBuffer();
    pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [50, 0, 0],
      quaternion: [0, 0, 0, 1],
    });

    const snapped = pushPoseSnapshot(buf, {
      timestampMs: 2500,
      tier: 'milkyway',
      exoplanetName: null,
      exoplanetMode: null,
      position: [900, 100, -400],
      quaternion: [0, 0, 0, 1],
    });
    assert.equal(snapped, true);
    assert.equal(buf.snapshots.length, 1);

    const sampled = sampleInterpolatedPose(buf, 2600);
    assert.ok(sampled);
    assert.equal(sampled.snapped, true);
    assert.deepEqual(sampled.position, [900, 100, -400]);
  });

  it('caps dead-reckoning extrapolation at 1.5s when packet gaps exceed 1.5s', () => {
    assert.equal(POSE_MAX_EXTRAPOLATION_MS, 1500);
    const buf = createPeerPoseBuffer();
    pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [10, 0, 0],
      quaternion: [0, 0, 0, 1],
    });

    // Speed = 10 units/sec. Max extrap = 1.5s => max X = 10 + 10 * 1.5 = 25
    // Even at nowMs = 8000 (renderTime = 7000, 5s past latest snapshot), X stops at 25!
    const atCap = sampleInterpolatedPose(buf, 4500); // renderTime = 3500 -> exactly 1.5s past 2000
    const farPastCap = sampleInterpolatedPose(buf, 12_000); // renderTime = 11000 -> 9s past 2000
    assert.ok(atCap && farPastCap);
    assert.ok(Math.abs(atCap.position[0] - 25) < 1e-6);
    assert.ok(Math.abs(farPastCap.position[0] - 25) < 1e-6);
  });

  it('N5: drops stale or duplicate out-of-order snapshots without overwriting newer state', () => {
    const buf = createPeerPoseBuffer();
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [20, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
    // Out-of-order older snapshot in same view
    pushPoseSnapshot(buf, {
      timestampMs: 1500,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [-99, 0, 0],
      quaternion: [0, 1, 0, 0],
    });
    // Stale duplicate timestamp
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [-50, 0, 0],
      quaternion: [0, 1, 0, 0],
    });
    assert.equal(buf.snapshots.length, 1);
    assert.deepEqual(buf.snapshots[0].position, [20, 0, 0]);

    // Stale snapshot from another tier is also dropped
    const changed = pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'milkyway',
      exoplanetName: null,
      exoplanetMode: null,
      position: [500, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
    assert.equal(changed, false);
    assert.equal(buf.snapshots[0].tier, 'solar');
  });

  it('N4: extrapolates orientation along angular velocity with bounded turn angle', () => {
    const buf = createPeerPoseBuffer();
    // Yaw 0 deg at t=1000 -> Yaw 20 deg at t=2000 (half-angle = 10 deg)
    const half10 = (10 * Math.PI) / 180;
    pushPoseSnapshot(buf, {
      timestampMs: 1000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
    pushPoseSnapshot(buf, {
      timestampMs: 2000,
      tier: 'solar',
      exoplanetName: null,
      exoplanetMode: null,
      position: [10, 0, 0],
      quaternion: [0, Math.sin(half10), 0, Math.cos(half10)],
    });

    // At nowMs = 3500 -> renderTime = 2500 (ratio = 0.5 past latest) -> yaw ~ 30 deg (half-angle 15 deg)
    const extrap = sampleInterpolatedPose(buf, 3500);
    assert.ok(extrap);
    const qLen = Math.hypot(...extrap.quaternion);
    assert.ok(Math.abs(qLen - 1) < 1e-6);
    const half15 = (15 * Math.PI) / 180;
    assert.ok(Math.abs(extrap.quaternion[1] - Math.sin(half15)) < 1e-4);
    assert.ok(Math.abs(extrap.quaternion[3] - Math.cos(half15)) < 1e-4);

    // At very large gap (capped at 1.5s, extra half-angle capped at 45 deg = 90 deg turn)
    const capped = sampleInterpolatedPose(buf, 12_000);
    assert.ok(capped);
    assert.ok(Math.abs(Math.hypot(...capped.quaternion) - 1) < 1e-6);
    const half25 = (25 * Math.PI) / 180;
    assert.ok(Math.abs(capped.quaternion[1] - Math.sin(half25)) < 1e-4);
  });
});
