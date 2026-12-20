import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COLLAPSED_CHIP_MOTION,
  DOCK_BAR_MOTION,
  DOCK_COLLAPSED_CHIP_MOTION,
  evaluateCubicBezierY,
  INSPECTOR_LEFT_MOTION,
  INSPECTOR_RIGHT_MOTION,
  LEFT_DRAWER_MOTION,
  MODAL_BACKDROP_MOTION,
  MODAL_PANEL_MOTION,
  PANEL_EASE_OPACITY_IN,
  PANEL_EASE_SPRING_IN,
  PANEL_EASE_SPRING_OUT,
  PANEL_ENTER_DURATION_S,
  PANEL_EXIT_DURATION_S,
  POPOVER_TRAY_MOTION,
  RIGHT_DRAWER_MOTION,
} from './panelMotion';

test('custom cubic-bezier curves are valid and enter curve has spring overshoot', () => {
  for (const curve of [PANEL_EASE_SPRING_IN, PANEL_EASE_SPRING_OUT, PANEL_EASE_OPACITY_IN]) {
    assert.equal(curve.length, 4);
    assert.ok(curve[0] >= 0 && curve[0] <= 1, `x1 out of range: ${curve[0]}`);
    assert.ok(curve[2] >= 0 && curve[2] <= 1, `x2 out of range: ${curve[2]}`);
    for (const v of curve) {
      assert.ok(Number.isFinite(v), `non-finite bezier value: ${v}`);
    }
  }
  assert.ok(PANEL_EASE_SPRING_IN[1] > 1, 'enter curve should include subtle spring overshoot');
  assert.ok(PANEL_EASE_OPACITY_IN[1] <= 1, 'opacity curve must not overshoot past 1');
  assert.ok(PANEL_ENTER_DURATION_S > PANEL_EXIT_DURATION_S, 'exit should feel snappier than enter');

  let maxSpringY = 0;
  let prevOpacityY = -1;
  for (let i = 0; i <= 40; i++) {
    const x = i / 40;
    const sy = evaluateCubicBezierY(PANEL_EASE_SPRING_IN, x);
    const oy = evaluateCubicBezierY(PANEL_EASE_OPACITY_IN, x);
    if (sy > maxSpringY) maxSpringY = sy;
    assert.ok(oy >= prevOpacityY - 1e-6 && oy <= 1 + 1e-6, `opacity curve must stay monotonic within [0,1]`);
    prevOpacityY = oy;
  }
  assert.ok(maxSpringY > 1.01 && maxSpringY < 1.06, `expected subtle overshoot ~1.015..1.05, got ${maxSpringY}`);
});

test('panel motion presets slide from matching edges with symmetric exit states', () => {
  const presets = [
    { name: 'right-drawer', p: RIGHT_DRAWER_MOTION, dir: 1 },
    { name: 'left-drawer', p: LEFT_DRAWER_MOTION, dir: -1 },
    { name: 'right-inspector', p: INSPECTOR_RIGHT_MOTION, dir: 1 },
    { name: 'left-inspector', p: INSPECTOR_LEFT_MOTION, dir: -1 },
    { name: 'collapsed-chip', p: COLLAPSED_CHIP_MOTION, dir: -1 },
  ] as const;

  for (const { name, p, dir } of presets) {
    const initial = p.initial as { x: number; opacity: number; scale: number };
    const animate = p.animate as { x: number; opacity: number; scale: number };
    const exit = p.exit as { x: number; opacity: number; scale: number };

    assert.ok(initial.x * dir > 0, `${name} initial.x should offset toward its anchored edge`);
    assert.ok(exit.x * dir > 0, `${name} exit.x should retract toward its anchored edge`);
    assert.equal(animate.x, 0, `${name} animate.x should settle at 0`);
    assert.equal(animate.scale, 1, `${name} animate.scale should settle at 1`);
    assert.equal(animate.opacity, 1, `${name} animate.opacity should settle at 1`);
    assert.equal(initial.opacity, 0, `${name} initial.opacity should start hidden`);
    assert.equal(exit.opacity, 0, `${name} exit.opacity should fade out`);
  }
});

test('modal, popover tray, and dock motion presets settle cleanly with symmetric vertical offsets', () => {
  for (const [name, p] of [
    ['modal-panel', MODAL_PANEL_MOTION],
    ['popover-tray', POPOVER_TRAY_MOTION],
    ['dock-bar', DOCK_BAR_MOTION],
    ['dock-chip', DOCK_COLLAPSED_CHIP_MOTION],
  ] as const) {
    const initial = p.initial as { y: number; opacity: number; scale: number };
    const animate = p.animate as { y: number; opacity: number; scale: number };
    const exit = p.exit as { y: number; opacity: number; scale: number };
    assert.ok(initial.y > 0, `${name} initial.y should rise from below`);
    assert.ok(exit.y > 0, `${name} exit.y should settle downward`);
    assert.equal(animate.y, 0);
    assert.equal(animate.scale, 1);
    assert.equal(animate.opacity, 1);
    assert.equal(initial.opacity, 0);
    assert.equal(exit.opacity, 0);
  }

  assert.equal((MODAL_BACKDROP_MOTION.initial as { opacity: number }).opacity, 0);
  assert.equal((MODAL_BACKDROP_MOTION.animate as { opacity: number }).opacity, 1);
  assert.equal((MODAL_BACKDROP_MOTION.exit as { opacity: number }).opacity, 0);
});
