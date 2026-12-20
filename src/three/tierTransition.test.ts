import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginTierTransition,
  canDualCrossfadeExtragalactic,
  classifyTierTransitionKind,
  createTierTransitionState,
  getSharedOpticalTransition,
  quinticSmooth,
  resetSharedOpticalTransition,
  resolveTierTransitionDirection,
  sampleTierTransition,
  setSharedOpticalTransition,
} from './tierTransition';

test('quinticSmooth is bounded and C2-flat at endpoints', () => {
  assert.equal(quinticSmooth(0, 1, -0.5), 0);
  assert.equal(quinticSmooth(0, 1, 0), 0);
  assert.equal(quinticSmooth(0, 1, 0.5), 0.5);
  assert.equal(quinticSmooth(0, 1, 1), 1);
  assert.equal(quinticSmooth(0, 1, 1.5), 1);
  assert.ok(quinticSmooth(0, 1, 0.05) < 0.002, 'flat start derivative');
  assert.ok(quinticSmooth(0, 1, 0.95) > 0.998, 'flat end derivative');
});

test('resolveTierTransitionDirection orders all 8 ladder tiers cleanly', () => {
  assert.equal(resolveTierTransitionDirection('solar', 'neighborhood'), 'out');
  assert.equal(resolveTierTransitionDirection('localgroup', 'cosmicweb'), 'out');
  assert.equal(resolveTierTransitionDirection('universe', 'milkyway'), 'in');
  assert.equal(resolveTierTransitionDirection('milkyway', 'milkyway'), 'same');
  assert.equal(resolveTierTransitionDirection('solar', 'ton618'), 'lateral');
});

test('classifyTierTransitionKind distinguishes solar-bridge, adjacent ladder, and direct jumps', () => {
  assert.equal(classifyTierTransitionKind('solar', 'neighborhood'), 'solar-bridge');
  assert.equal(classifyTierTransitionKind('neighborhood', 'solar'), 'solar-bridge');
  assert.equal(classifyTierTransitionKind('localgroup', 'virgo'), 'ladder-handoff');
  assert.equal(classifyTierTransitionKind('virgo', 'localgroup'), 'ladder-handoff');
  assert.equal(classifyTierTransitionKind('solar', 'cosmicweb'), 'direct-jump');
  assert.equal(classifyTierTransitionKind('localgroup', 'virgo', true), 'direct-jump');
});

test('canDualCrossfadeExtragalactic enables overlap strictly for distinct extragalactic tiers', () => {
  assert.equal(canDualCrossfadeExtragalactic('localgroup', 'virgo'), true);
  assert.equal(canDualCrossfadeExtragalactic('supercluster', 'cosmicweb'), true);
  assert.equal(canDualCrossfadeExtragalactic('cosmicweb', 'universe'), true);
  assert.equal(canDualCrossfadeExtragalactic('cosmicweb', 'cosmicweb'), false);
  assert.equal(canDualCrossfadeExtragalactic('milkyway', 'localgroup'), false);
  assert.equal(canDualCrossfadeExtragalactic('solar', 'neighborhood'), false);
});

test('sampleTierTransition dual extragalactic crossfade never flashes black at midpoint', () => {
  const st = createTierTransitionState();
  beginTierTransition(st, 'localgroup', 'virgo', 'ladder-handoff', 1000, false);

  const s0 = sampleTierTransition(st, 1000);
  assert.equal(s0.active, true);
  assert.equal(s0.outAlpha, 1);
  assert.equal(s0.inAlpha, 0);
  assert.equal(s0.veilAlpha, 0);

  // Sample across midpoint — combined alpha must remain high so sky never dips to black
  for (let frac = 0; frac <= 1; frac += 0.05) {
    const s = sampleTierTransition(st, 1000 + frac * st.durationMs);
    assert.ok(
      s.outAlpha + s.inAlpha >= 0.85,
      `Expected no black dip at frac=${frac.toFixed(2)}, got sum=${(s.outAlpha + s.inAlpha).toFixed(3)}`
    );
  }

  // Zoom-out scales outgoing down and incoming down from >1 to 1
  const sMid = sampleTierTransition(st, 1000 + st.durationMs * 0.5);
  assert.ok(sMid.zoomScaleFrom < 1.0 && sMid.zoomScaleFrom > 0.4);
  assert.ok(sMid.zoomScaleTo > 1.0 && sMid.zoomScaleTo < 1.6);

  const sEnd = sampleTierTransition(st, 1000 + st.durationMs);
  assert.equal(sEnd.active, false);
  assert.equal(st.active, false);
  assert.equal(sEnd.outAlpha, 0);
  assert.equal(sEnd.inAlpha, 1);
});

test('solar-bridge never dims the continuous sky and reducedMotion skips zoom distortion', () => {
  const st = createTierTransitionState();
  beginTierTransition(st, 'solar', 'neighborhood', 'solar-bridge', 0, false);
  const mid = sampleTierTransition(st, st.durationMs * 0.5);
  assert.equal(mid.veilAlpha, 0);
  assert.equal(mid.exposurePulse, 0);

  beginTierTransition(st, 'cosmicweb', 'universe', 'ladder-handoff', 500, true);
  const rMid = sampleTierTransition(st, 500 + st.durationMs * 0.5);
  assert.equal(rMid.zoomScaleFrom, 1);
  assert.equal(rMid.zoomScaleTo, 1);
  assert.equal(rMid.radialStrength, 0);
  assert.equal(rMid.exposurePulse, 0);
  assert.ok(st.durationMs <= 220, 'reduced motion transitions settle quickly');
});

test('shared optical transition state updates and resets cleanly', () => {
  resetSharedOpticalTransition();
  assert.equal(getSharedOpticalTransition().radialStrength, 0);

  setSharedOpticalTransition({
    active: true,
    radialStrength: 0.42,
    exposurePulse: -0.08,
    veilAlpha: 0.5,
    direction: 'out',
  });
  assert.equal(getSharedOpticalTransition().radialStrength, 0.42);
  assert.equal(getSharedOpticalTransition().exposurePulse, -0.08);
  assert.equal(getSharedOpticalTransition().directionSign, 1);

  resetSharedOpticalTransition();
  assert.equal(getSharedOpticalTransition().radialStrength, 0);
  assert.equal(getSharedOpticalTransition().directionSign, 0);
});
