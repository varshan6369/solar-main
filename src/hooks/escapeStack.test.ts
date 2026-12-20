import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEscapeStackController,
  ESCAPE_PRIORITY,
  POINTER_LOCK_GRACE_MS,
} from './escapeStack';

test('PR3: LIFO Escape stack pops Modal > Drawer > Popover > Spaceship > Surface > Selection', () => {
  const stack = createEscapeStackController();
  const calls: string[] = [];

  stack.register('overview', ESCAPE_PRIORITY.SELECTION_OVERVIEW, () => {
    calls.push('overview');
  });
  stack.register('surface', ESCAPE_PRIORITY.SURFACE_EXIT, () => {
    calls.push('surface');
  });
  stack.register('spaceship', ESCAPE_PRIORITY.SPACESHIP_EXIT, () => {
    calls.push('spaceship');
  });
  stack.register('popover', ESCAPE_PRIORITY.POPOVER, () => {
    calls.push('popover');
  });
  stack.register('drawer', ESCAPE_PRIORITY.DRAWER, () => {
    calls.push('drawer');
  });
  stack.register('modal', ESCAPE_PRIORITY.MODAL, () => {
    calls.push('modal');
  });

  // Top-most handler consumes Escape
  assert.equal(stack.dispatchEscape(1000, false), true);
  assert.deepEqual(calls, ['modal']);

  // Returning false allows fallthrough to lower priority
  const fallthroughCalls: string[] = [];
  const s2 = createEscapeStackController();
  s2.register('overview', ESCAPE_PRIORITY.SELECTION_OVERVIEW, () => {
    fallthroughCalls.push('overview');
  });
  s2.register('drawer', ESCAPE_PRIORITY.DRAWER, () => false);
  s2.register('popover-a', ESCAPE_PRIORITY.POPOVER, () => {
    fallthroughCalls.push('popover-a');
  });
  s2.register('popover-b', ESCAPE_PRIORITY.POPOVER, () => {
    fallthroughCalls.push('popover-b');
  });
  assert.equal(s2.dispatchEscape(1000, false), true);
  assert.deepEqual(fallthroughCalls, ['popover-b']);
});

test('PR3: pointerlockchange is passive and enforces 250ms post-unlock Escape grace window', () => {
  assert.equal(POINTER_LOCK_GRACE_MS, 250);
  const stack = createEscapeStackController();
  let exitedShip = 0;
  stack.register('spaceship', ESCAPE_PRIORITY.SPACESHIP_EXIT, () => {
    exitedShip += 1;
  });

  // Enter pointer lock
  stack.notifyPointerLockChange(true, 1000);
  // While locked, Escape is never intercepted
  assert.equal(stack.dispatchEscape(1200, true), false);
  assert.equal(exitedShip, 0);

  // Browser natively unlocks pointer lock at t = 1500
  stack.notifyPointerLockChange(false, 1500);
  assert.equal(stack.getUnlockGraceUntil(), 1750);

  // Inside 250ms grace window -> suppressed
  assert.equal(stack.dispatchEscape(1501, false), false);
  assert.equal(stack.dispatchEscape(1749, false), false);
  assert.equal(exitedShip, 0);

  // At/after 250ms -> handled normally
  assert.equal(stack.dispatchEscape(1750, false), true);
  assert.equal(exitedShip, 1);
});
