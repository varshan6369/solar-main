import type { HTMLMotionProps } from 'motion/react';

/**
 * Custom cubic-bezier spring physics curves shared across all drawers,
 * telemetry inspectors, and floating panels.
 *
 * - Enter: brisk launch with a subtle physical overshoot settle (~2.7% peak) so
 *   glassmorphic panels glide into place with tactile mass instead of stopping flat.
 * - Exit: decisive accelerating curve so dismissing feels immediate and effortless.
 * - Opacity: damped curve without overshoot to prevent translucent blur flicker.
 */
export const PANEL_EASE_SPRING_IN = [0.22, 1.24, 0.36, 1.02] as const;
export const PANEL_EASE_SPRING_OUT = [0.32, 0, 0.67, 0] as const;
export const PANEL_EASE_OPACITY_IN = [0.22, 1, 0.36, 1] as const;

export const PANEL_ENTER_DURATION_S = 0.4;
export const PANEL_EXIT_DURATION_S = 0.24;

export const RIGHT_DRAWER_MOTION: Pick<
  HTMLMotionProps<'aside'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, x: 28, scale: 0.975 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      x: { duration: PANEL_ENTER_DURATION_S, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: PANEL_ENTER_DURATION_S, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.24, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    x: 24,
    scale: 0.98,
    transition: {
      x: { duration: PANEL_EXIT_DURATION_S, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: PANEL_EXIT_DURATION_S, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const LEFT_DRAWER_MOTION: Pick<
  HTMLMotionProps<'aside'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, x: -28, scale: 0.975 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      x: { duration: PANEL_ENTER_DURATION_S, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: PANEL_ENTER_DURATION_S, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.24, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    x: -24,
    scale: 0.98,
    transition: {
      x: { duration: PANEL_EXIT_DURATION_S, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: PANEL_EXIT_DURATION_S, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const INSPECTOR_RIGHT_MOTION: Pick<
  HTMLMotionProps<'aside'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, x: 22, scale: 0.97 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      x: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.22, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    x: 18,
    scale: 0.975,
    transition: {
      x: { duration: 0.22, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.22, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const INSPECTOR_LEFT_MOTION: Pick<
  HTMLMotionProps<'aside'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, x: -22, scale: 0.97 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      x: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.22, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    x: -18,
    scale: 0.975,
    transition: {
      x: { duration: 0.22, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.22, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const COLLAPSED_CHIP_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, x: -14, scale: 0.92 },
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: {
      x: { duration: 0.3, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.3, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.18, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    x: -10,
    scale: 0.94,
    transition: {
      x: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.12, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const MODAL_BACKDROP_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.22, ease: PANEL_EASE_OPACITY_IN },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
  },
};

export const MODAL_PANEL_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, y: 14, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      y: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.36, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.2, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    y: 10,
    scale: 0.97,
    transition: {
      y: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.14, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const POPOVER_TRAY_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, y: 12, scale: 0.965 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      y: { duration: 0.34, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.34, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.18, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    y: 8,
    scale: 0.975,
    transition: {
      y: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.18, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.13, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const DOCK_BAR_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, y: 14, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      y: { duration: 0.34, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.34, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.2, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    y: 10,
    scale: 0.965,
    transition: {
      y: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.16, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.12, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

export const DOCK_COLLAPSED_CHIP_MOTION: Pick<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'exit'
> = {
  initial: { opacity: 0, y: 10, scale: 0.92 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      y: { duration: 0.3, ease: PANEL_EASE_SPRING_IN },
      scale: { duration: 0.3, ease: PANEL_EASE_SPRING_IN },
      opacity: { duration: 0.18, ease: PANEL_EASE_OPACITY_IN },
    },
  },
  exit: {
    opacity: 0,
    y: 8,
    scale: 0.94,
    transition: {
      y: { duration: 0.15, ease: PANEL_EASE_SPRING_OUT },
      scale: { duration: 0.15, ease: PANEL_EASE_SPRING_OUT },
      opacity: { duration: 0.11, ease: PANEL_EASE_SPRING_OUT },
    },
  },
};

/** Evaluates y(x) for a CSS cubic-bezier(x1, y1, x2, y2) curve via Newton/bisection. */
export function evaluateCubicBezierY(
  curve: readonly [number, number, number, number],
  x: number
): number {
  const [x1, y1, x2, y2] = curve;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const sampleCoord = (t: number, c1: number, c2: number) =>
    ((1 - 3 * c2 + 3 * c1) * t * t * t) + (3 * c2 - 6 * c1) * t * t + 3 * c1 * t;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 24; i++) {
    t = 0.5 * (lo + hi);
    const sx = sampleCoord(t, x1, x2);
    if (Math.abs(sx - x) < 1e-7) break;
    if (sx < x) lo = t;
    else hi = t;
  }
  return sampleCoord(t, y1, y2);
}
