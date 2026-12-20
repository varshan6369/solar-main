/**
 * Unified LIFO Escape Stack & passive pointerlockchange observer.
 *
 * Browser reality: releasing pointer lock on Escape is browser-native and cannot
 * be prevented or intercepted. Helios observes pointerlockchange reactively only
 * and applies a 250ms grace window so a single Escape press that exits pointer lock
 * never also exits the spaceship or closes a panel.
 *
 * Priority order (lowest number pops LAST; higher priority pops FIRST):
 *   10 = selection / overview
 *   20 = surface-mode exit
 *   30 = spaceship exit
 *   40 = dock / header popovers
 *   50 = active drawer
 *   60 = modals (Credits, QuickSearch)
 */

export const ESCAPE_PRIORITY = {
  SELECTION_OVERVIEW: 10,
  SURFACE_EXIT: 20,
  SPACESHIP_EXIT: 30,
  POPOVER: 40,
  DRAWER: 50,
  MODAL: 60,
} as const;

export type EscapePriority = (typeof ESCAPE_PRIORITY)[keyof typeof ESCAPE_PRIORITY];

export const POINTER_LOCK_GRACE_MS = 250;

export interface EscapeEntry {
  id: string;
  priority: number;
  seq: number;
  handler: () => boolean | void;
}

export interface EscapeStackController {
  register(id: string, priority: number, handler: () => boolean | void): () => void;
  dispatchEscape(nowMs?: number, isPointerLocked?: boolean): boolean;
  notifyPointerLockChange(locked: boolean, nowMs?: number): void;
  getUnlockGraceUntil(): number;
  size(): number;
  clear(): void;
}

export function createEscapeStackController(): EscapeStackController {
  let seqCounter = 0;
  let unlockGraceUntil = 0;
  let wasPointerLocked = false;
  const entries = new Map<string, EscapeEntry>();

  return {
    register(id, priority, handler) {
      seqCounter += 1;
      entries.set(id, { id, priority, seq: seqCounter, handler });
      return () => {
        entries.delete(id);
      };
    },

    notifyPointerLockChange(locked, nowMs = performance.now()) {
      if (wasPointerLocked && !locked) {
        unlockGraceUntil = nowMs + POINTER_LOCK_GRACE_MS;
      }
      wasPointerLocked = locked;
    },

    getUnlockGraceUntil() {
      return unlockGraceUntil;
    },

    dispatchEscape(nowMs = performance.now(), isPointerLocked = false) {
      // Never handle Escape while pointer lock is active — let the browser release it natively.
      if (isPointerLocked) {
        return false;
      }
      // Suppress Escape inside the 250ms post-unlock grace window.
      if (nowMs < unlockGraceUntil) {
        return false;
      }
      const ordered = Array.from(entries.values()).sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return b.seq - a.seq;
      });
      for (const entry of ordered) {
        const consumed = entry.handler();
        if (consumed !== false) {
          return true;
        }
      }
      return false;
    },

    size() {
      return entries.size;
    },

    clear() {
      entries.clear();
      unlockGraceUntil = 0;
      wasPointerLocked = false;
    },
  };
}

const singletonStack = createEscapeStackController();
let globalListenersAttached = false;

export function ensureGlobalEscapeListeners(): void {
  if (globalListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  globalListenersAttached = true;

  const onPointerLockChange = () => {
    singletonStack.notifyPointerLockChange(Boolean(document.pointerLockElement), performance.now());
  };

  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const locked = Boolean(document.pointerLockElement);
    const handled = singletonStack.dispatchEscape(performance.now(), locked);
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  document.addEventListener('pointerlockchange', onPointerLockChange, { passive: true });
  window.addEventListener('keydown', onKeyDownCapture, true);
}

export function registerEscapeHandler(
  id: string,
  priority: number,
  handler: () => boolean | void
): () => void {
  ensureGlobalEscapeListeners();
  return singletonStack.register(id, priority, handler);
}

export function getEscapeStackDebug(): { size: number; unlockGraceUntil: number } {
  return {
    size: singletonStack.size(),
    unlockGraceUntil: singletonStack.getUnlockGraceUntil(),
  };
}
