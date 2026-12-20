import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CameraHistoryEntry,
  createCameraHistory,
  pushCameraHistory,
  stepCameraHistoryBack,
  stepCameraHistoryForward,
} from './cameraHistory';

function makeEntry(viewMode: CameraHistoryEntry['viewMode'], targetId: string | null): CameraHistoryEntry {
  return {
    viewMode,
    targetId,
    exoplanetName: null,
    exoplanetMode: null,
    label: targetId ? `${viewMode}:${targetId}` : viewMode,
  };
}

test('pushCameraHistory deduplicates consecutive identical entries', () => {
  let state = createCameraHistory(makeEntry('solar', 'earth'));
  state = pushCameraHistory(state, makeEntry('solar', 'earth'));
  assert.equal(state.entries.length, 1);
  assert.equal(state.index, 0);
});

test('back and forward navigate accurately and new push truncates forward branch', () => {
  let state = createCameraHistory(makeEntry('solar', null));
  state = pushCameraHistory(state, makeEntry('solar', 'mars'));
  state = pushCameraHistory(state, makeEntry('milkyway', 'sagittarius-a'));
  assert.equal(state.index, 2);

  const back1 = stepCameraHistoryBack(state);
  assert.equal(back1.entry?.targetId, 'mars');
  assert.equal(back1.state.index, 1);

  const back2 = stepCameraHistoryBack(back1.state);
  assert.equal(back2.entry?.targetId, null);
  assert.equal(stepCameraHistoryBack(back2.state).entry, null);

  const fwd1 = stepCameraHistoryForward(back2.state);
  assert.equal(fwd1.entry?.targetId, 'mars');

  const branched = pushCameraHistory(fwd1.state, makeEntry('ton618', 'ton618'));
  assert.equal(branched.entries.length, 3);
  assert.equal(branched.index, 2);
  assert.equal(stepCameraHistoryForward(branched).entry, null);
});

test('pushCameraHistory enforces maximum history size', () => {
  let state = createCameraHistory(makeEntry('solar', 'b0'));
  for (let i = 1; i <= 10; i++) {
    state = pushCameraHistory(state, makeEntry('solar', `b${i}`), 5);
  }
  assert.equal(state.entries.length, 5);
  assert.equal(state.index, 4);
  assert.equal(state.entries[0].targetId, 'b6');
  assert.equal(state.entries[4].targetId, 'b10');
});
