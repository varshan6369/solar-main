/**
 * Pure, allocation-light screen-space label collision solver and safe-area margin guard.
 * Used by labelProjector.ts across Solar System, Milky Way, Nearby Stars, and
 * Extragalactic tiers so labels never pile up over crowded inner planets or clip
 * behind open right/left drawers.
 */

export interface SafeAreaInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LabelCandidate {
  id: string;
  px: number;
  py: number;
  hw: number;
  hh: number;
  priority: number; // Lower value = higher priority (shown first)
  pinned: boolean; // Selected / hovered labels always stay legible
}

export interface ResolvedLabelPlacement {
  id: string;
  visible: boolean;
  px: number;
  py: number;
  opacity: number;
}

export function computeLabelSafeArea(params: {
  vw: number;
  vh: number;
  zenMode: boolean;
  hasLeftPanel: boolean;
  hasRightPanel: boolean;
  bottomDockHeightPx?: number;
}): SafeAreaInsets {
  const { vw, vh, zenMode, hasLeftPanel, hasRightPanel, bottomDockHeightPx } = params;
  const isNarrow = vw < 900;
  return {
    left: zenMode ? 24 : hasLeftPanel && !isNarrow ? Math.min(310, Math.round(vw * 0.24)) : 28,
    right: zenMode ? 24 : hasRightPanel && !isNarrow ? Math.min(360, Math.round(vw * 0.28)) : 28,
    top: zenMode ? 28 : 60,
    bottom: zenMode ? 60 : Math.min(Math.round(vh * 0.22), bottomDockHeightPx ?? 98),
  };
}

export function isPointInsideSafeArea(
  px: number,
  py: number,
  vw: number,
  vh: number,
  insets: SafeAreaInsets
): boolean {
  return (
    px >= insets.left &&
    px <= vw - insets.right &&
    py >= insets.top &&
    py <= vh - insets.bottom
  );
}

/**
 * Resolves screen-space bounding-box collisions by priority.
 * Pinned (selected/hovered) labels always win; lower-priority overlapping labels
 * are suppressed cleanly rather than piling up.
 */
export function resolveLabelCollisions(
  candidates: readonly LabelCandidate[],
  vw: number,
  vh: number,
  insets: SafeAreaInsets,
  maxNonPinned = 24
): ResolvedLabelPlacement[] {
  const indexed = candidates.map((c, idx) => ({ c, idx }));
  indexed.sort((a, b) => a.c.priority - b.c.priority);

  const placed: Array<{ x: number; y: number; hw: number; hh: number }> = [];
  const results = new Array<ResolvedLabelPlacement>(candidates.length);
  let nonPinnedShown = 0;

  for (let i = 0; i < indexed.length; i++) {
    const { c, idx } = indexed[i];
    const marginW = c.hw * 0.85;
    const inBounds =
      isPointInsideSafeArea(c.px, c.py, vw, vh, insets) &&
      c.px - marginW >= insets.left &&
      c.px + marginW <= vw - insets.right;
    if (!inBounds) {
      results[idx] = { id: c.id, visible: false, px: c.px, py: c.py, opacity: 0 };
      continue;
    }

    const cy = c.py - c.hh * 0.85;
    let overlaps = false;
    for (let j = 0; j < placed.length; j++) {
      const b = placed[j];
      if (Math.abs(c.px - b.x) < c.hw + b.hw && Math.abs(cy - b.y) < c.hh + b.hh) {
        overlaps = true;
        break;
      }
    }

    if (!c.pinned && (overlaps || nonPinnedShown >= maxNonPinned)) {
      results[idx] = { id: c.id, visible: false, px: c.px, py: c.py, opacity: 0 };
      continue;
    }

    if (!c.pinned) nonPinnedShown++;
    placed.push({ x: c.px, y: cy, hw: c.hw, hh: c.hh });
    results[idx] = {
      id: c.id,
      visible: true,
      px: c.px,
      py: c.py,
      opacity: c.pinned ? 1.0 : 0.88,
    };
  }

  return results;
}
