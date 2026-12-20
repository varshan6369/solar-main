import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepSpaceStage, STAGE_LABELS, THEME_CYCLE, VALID_VIEW_MODES } from './appStageMeta';
import type { ViewMode } from '../three/solarTypes';

test('STAGE_LABELS defines short and full labels for every valid ViewMode', () => {
  for (const mode of VALID_VIEW_MODES) {
    const label = STAGE_LABELS[mode as ViewMode];
    assert.ok(label, `Missing STAGE_LABELS entry for ${mode}`);
    assert.ok(label.short.length > 0);
    assert.ok(label.full.length > 0);
  }
  assert.match(STAGE_LABELS.universe.full, /90\.4 GLY CMB/i);
});

test('isDeepSpaceStage narrows only compact/exotic stages', () => {
  assert.equal(isDeepSpaceStage('pulsar'), true);
  assert.equal(isDeepSpaceStage('neutron-star'), true);
  assert.equal(isDeepSpaceStage('stephenson-218'), true);
  assert.equal(isDeepSpaceStage('ton618'), true);
  assert.equal(isDeepSpaceStage('solar'), false);
  assert.equal(isDeepSpaceStage('cosmicweb'), false);
  assert.equal(isDeepSpaceStage('universe'), false);
  assert.deepEqual(THEME_CYCLE, ['vibrant', 'natural', 'spectral']);
});
