import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeLabelSafeArea,
  isPointInsideSafeArea,
  resolveLabelCollisions,
} from './labelCollision.ts';

test('computeLabelSafeArea reserves space for open left/right drawers and relaxes in Zen mode', () => {
  const zen = computeLabelSafeArea({
    vw: 1440,
    vh: 900,
    zenMode: true,
    hasLeftPanel: true,
    hasRightPanel: true,
  });
  assert.equal(zen.left, 24);
  assert.equal(zen.right, 24);

  const openDrawers = computeLabelSafeArea({
    vw: 1440,
    vh: 900,
    zenMode: false,
    hasLeftPanel: true,
    hasRightPanel: true,
  });
  assert.ok(openDrawers.left > 200);
  assert.ok(openDrawers.right > 250);

  const narrow = computeLabelSafeArea({
    vw: 640,
    vh: 900,
    zenMode: false,
    hasLeftPanel: true,
    hasRightPanel: true,
  });
  assert.equal(narrow.left, 28);
  assert.equal(narrow.right, 28);
});

test('isPointInsideSafeArea excludes coordinates behind drawer margins', () => {
  const insets = { left: 200, right: 300, top: 60, bottom: 98 };
  assert.equal(isPointInsideSafeArea(500, 400, 1440, 900, insets), true);
  assert.equal(isPointInsideSafeArea(150, 400, 1440, 900, insets), false);
  assert.equal(isPointInsideSafeArea(1200, 400, 1440, 900, insets), false);
  assert.equal(isPointInsideSafeArea(500, 30, 1440, 900, insets), false);
  assert.equal(isPointInsideSafeArea(500, 850, 1440, 900, insets), false);
});

test('resolveLabelCollisions lets pinned and higher-priority labels win and respects maxNonPinned', () => {
  const insets = { left: 20, right: 20, top: 20, bottom: 20 };
  const placed = resolveLabelCollisions(
    [
      { id: 'mercury', px: 400, py: 400, hw: 40, hh: 12, priority: 3, pinned: false },
      { id: 'earth', px: 405, py: 402, hw: 40, hh: 12, priority: 1, pinned: false },
      { id: 'selected-mars', px: 402, py: 401, hw: 40, hh: 12, priority: 0, pinned: true },
      { id: 'clipped', px: 5, py: 400, hw: 40, hh: 12, priority: 1, pinned: false },
      { id: 'jupiter', px: 700, py: 400, hw: 40, hh: 12, priority: 2, pinned: false },
      { id: 'saturn', px: 900, py: 400, hw: 40, hh: 12, priority: 4, pinned: false },
      { id: 'wide-drawer-clip', px: 1380, py: 400, hw: 112, hh: 12, priority: 1, pinned: false },
    ],
    1440,
    900,
    insets,
    2
  );

  const byId = new Map(placed.map((p) => [p.id, p]));
  assert.equal(byId.get('selected-mars')?.visible, true);
  assert.equal(byId.get('selected-mars')?.opacity, 1);
  // Overlaps pinned mars
  assert.equal(byId.get('earth')?.visible, false);
  assert.equal(byId.get('mercury')?.visible, false);
  // Outside safe area (point and wide right-edge clip)
  assert.equal(byId.get('clipped')?.visible, false);
  assert.equal(byId.get('wide-drawer-clip')?.visible, false);
  // Non-overlapping within cap
  assert.equal(byId.get('jupiter')?.visible, true);
  assert.equal(byId.get('saturn')?.visible, true);
});
