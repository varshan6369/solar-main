import type { RoomPosePayload } from './roomClient';

// M4 Spark-safe quota & presence constants
export const FIRESTORE_ERROR_THROTTLE_MS = 10_000;
export const FIRESTORE_HEARTBEAT_MS = 30_000;
export const FIRESTORE_PEER_STALE_MS = 120_000;
export const FIRESTORE_INDEX_HEARTBEAT_MS = 60_000;
export const FIRESTORE_INDEX_FRESH_WINDOW_MS = 180_000;
export const FIRESTORE_TTL_MS = 24 * 60 * 60 * 1000;
export const FIRESTORE_TTL_REFRESH_MS = 10 * 60 * 1000;
export const FIRESTORE_REQUEST_TIMEOUT_MS = 12_000;
export const FIRESTORE_POSE_THROTTLE_MS = 1_000;
export const FIRESTORE_POSE_THROTTLE_CROWDED_MS = 2_000;
export const FIRESTORE_CROWDED_PEER_THRESHOLD = 5;
export const POSE_POSITION_THRESHOLD_UNITS = 0.05;
export const POSE_ORIENTATION_THRESHOLD_RAD = 0.015;

// M1 Unicode-safe printable display name pattern (synced with firestore.rules & firebase-blueprint.json)
export const DISPLAY_NAME_PATTERN_SOURCE = "^[\\p{L}\\p{M}\\p{N} .,'!?:()\\-–—_/+]+$";
export const DISPLAY_NAME_REGEX = new RegExp(DISPLAY_NAME_PATTERN_SOURCE, 'u');
export const ROOM_NAME_MAX_LENGTH = 48;
export const CALLSIGN_MAX_LENGTH = 24;
export const ROOM_MIN_PLAYERS = 2;
export const ROOM_MAX_PLAYERS = 16;

export function getEffectivePoseThrottleMs(peerCount: number): number {
  return peerCount >= FIRESTORE_CROWDED_PEER_THRESHOLD
    ? FIRESTORE_POSE_THROTTLE_CROWDED_MS
    : FIRESTORE_POSE_THROTTLE_MS;
}

/**
 * Normalizes user-entered room names or callsigns to NFC and strips control,
 * zero-width, and bidi formatting characters while preserving Unicode letters
 * and combining marks (e.g. Zoë, Hindi, Thai, Arabic).
 */
export function normalizeDisplayName(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const nfc = raw.normalize('NFC');
  // Strip C0/C1 controls, zero-width & bidi format chars
  const stripped = nfc.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  const collapsed = stripped.replace(/\s+/g, ' ').trim();
  const kept = Array.from(collapsed)
    .filter((ch) => /[\p{L}\p{M}\p{N} .,'!?:()\-–—_/+]/u.test(ch))
    .join('')
    .trim();
  // Slice by Unicode code points, then ensure UTF-16 length <= maxLen
  let out = '';
  for (const ch of kept) {
    if (out.length + ch.length > maxLen) break;
    out += ch;
  }
  return out.trim();
}

export function isValidDisplayName(val: string, maxLen: number): boolean {
  return val.length >= 1 && val.length <= maxLen && DISPLAY_NAME_REGEX.test(val);
}

export function clampMaxPlayers(raw: number): number {
  if (!Number.isFinite(raw)) return 8;
  return Math.max(ROOM_MIN_PLAYERS, Math.min(ROOM_MAX_PLAYERS, Math.round(raw)));
}

export function isPeerStale(lastSeenAtMs: number, nowMs = Date.now()): boolean {
  return nowMs - lastSeenAtMs > FIRESTORE_PEER_STALE_MS;
}

export function toEpochMs(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    if ('toMillis' in val && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
      const ms = (val as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if ('seconds' in val && typeof (val as { seconds?: unknown }).seconds === 'number') {
      const sec = (val as { seconds: number }).seconds;
      const nano =
        'nanoseconds' in val && typeof (val as { nanoseconds?: unknown }).nanoseconds === 'number'
          ? (val as { nanoseconds: number }).nanoseconds
          : 0;
      return sec * 1000 + nano / 1e6;
    }
  }
  return null;
}

export function isDocExpired(expiresAt: unknown, nowMs = Date.now()): boolean {
  if (expiresAt === undefined || expiresAt === null) return false;
  const ms = toEpochMs(expiresAt);
  if (ms === null) return false;
  return ms <= nowMs;
}

// Dev-only usage counter for M4/M7 quota verification (never rendered in production UI)
export interface FirestoreUsageSnapshot {
  reads: number;
  writes: number;
  startedAt: number;
}

export function createFirestoreUsageCounter(nowFn: () => number = () => Date.now()) {
  let reads = 0;
  let writes = 0;
  let startedAt = nowFn();
  return {
    addReads(count = 1): void {
      reads += Math.max(0, count);
    },
    addWrites(count = 1): void {
      writes += Math.max(0, count);
    },
    getSnapshot(): FirestoreUsageSnapshot {
      return { reads, writes, startedAt };
    },
    reset(): void {
      reads = 0;
      writes = 0;
      startedAt = nowFn();
    },
  };
}

function normalizedForward(
  pos: [number, number, number] | null | undefined,
  target: [number, number, number] | null | undefined
): [number, number, number] | null {
  if (!pos || !target) return null;
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const len = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(len) || len < 1e-5) return null;
  return [dx / len, dy / len, dz / len];
}

export function hasSignificantPoseChange(
  prev: RoomPosePayload | null,
  next: RoomPosePayload,
  posThreshold = POSE_POSITION_THRESHOLD_UNITS,
  angleThresholdRad = POSE_ORIENTATION_THRESHOLD_RAD
): boolean {
  if (!prev) return true;
  if (
    prev.tier !== next.tier ||
    prev.targetLabel !== next.targetLabel ||
    prev.exoplanetName !== next.exoplanetName ||
    prev.exoplanetMode !== next.exoplanetMode ||
    Boolean(prev.shipActive) !== Boolean(next.shipActive) ||
    (prev.shipHull ?? 'interceptor') !== (next.shipHull ?? 'interceptor') ||
    Boolean(prev.shipBoosting) !== Boolean(next.shipBoosting)
  ) {
    return true;
  }

  const pA = prev.cameraPos;
  const pB = next.cameraPos;
  if (Boolean(pA) !== Boolean(pB)) return true;
  if (pA && pB) {
    const posDist = Math.hypot(pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]);
    if (posDist >= posThreshold) return true;
  }

  const tA = prev.cameraTarget;
  const tB = next.cameraTarget;
  if (Boolean(tA) !== Boolean(tB)) return true;
  if (tA && tB) {
    const fA = normalizedForward(pA, tA);
    const fB = normalizedForward(pB, tB);
    if (fA && fB) {
      const dot = Math.max(-1, Math.min(1, fA[0] * fB[0] + fA[1] * fB[1] + fA[2] * fB[2]));
      if (Math.acos(dot) >= angleThresholdRad) return true;
    } else {
      const targetDist = Math.hypot(tB[0] - tA[0], tB[1] - tA[1], tB[2] - tA[2]);
      if (targetDist >= posThreshold) return true;
    }
  }

  return false;
}

export function createPoseQuotaScheduler(ops: {
  poseThrottleMs: number;
  heartbeatMs: number;
  nowFn?: () => number;
  onWritePose: (pose: RoomPosePayload, now: number) => void;
  onWriteHeartbeat: (now: number) => void;
}) {
  const nowFn = ops.nowFn ?? (() => Date.now());
  let lastCommittedPose: RoomPosePayload | null = null;
  let lastWriteAt = -Infinity;
  let halted = false;

  return {
    setInitialPose(pose: RoomPosePayload, now = nowFn()): void {
      lastCommittedPose = pose;
      lastWriteAt = now;
    },
    halt(): void {
      halted = true;
    },
    resume(): void {
      halted = false;
    },
    isHalted(): boolean {
      return halted;
    },
    trySendPose(pose: RoomPosePayload, force = false): 'written' | 'skipped_idle' | 'throttled' | 'halted' {
      if (halted) return 'halted';
      if (!force && !hasSignificantPoseChange(lastCommittedPose, pose)) {
        return 'skipped_idle';
      }
      const now = nowFn();
      if (!force && now - lastWriteAt < ops.poseThrottleMs) {
        return 'throttled';
      }
      lastCommittedPose = pose;
      lastWriteAt = now;
      ops.onWritePose(pose, now);
      return 'written';
    },
    tickHeartbeat(): boolean {
      if (halted) return false;
      const now = nowFn();
      if (now - lastWriteAt < ops.heartbeatMs - 1500) {
        return false;
      }
      lastWriteAt = now;
      ops.onWriteHeartbeat(now);
      return true;
    },
  };
}

export async function ensurePeerDocOnVisibilityReturn(ops: {
  visibilityState: string;
  peerExists: () => Promise<boolean>;
  recreatePeerDoc: () => Promise<void>;
  touchHeartbeat: () => Promise<void>;
}): Promise<'recreated' | 'refreshed' | 'ignored'> {
  if (ops.visibilityState !== 'visible') {
    return 'ignored';
  }
  const exists = await ops.peerExists();
  if (!exists) {
    await ops.recreatePeerDoc();
    return 'recreated';
  }
  await ops.touchHeartbeat();
  return 'refreshed';
}

export function isQuotaExceededError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = `${code} ${msg}`.toLowerCase();
  return lower.includes('resource-exhausted') || lower.includes('quota exceeded');
}

export function mapFirestoreErrorMessage(err: unknown, contextLabel: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = `${code} ${msg}`.toLowerCase();

  if (lower.includes('resource-exhausted') || lower.includes('quota exceeded')) {
    return `${contextLabel}: Firestore daily quota reached. Live movement pauses until reset at midnight Pacific.`;
  }
  if (lower.includes('permission-denied') || lower.includes('permission')) {
    return `${contextLabel}: Permission denied. Check Firestore rules or your sign-in session.`;
  }
  if (lower.includes('timeout') || lower.includes('deadline-exceeded') || lower.includes('aborted')) {
    return `${contextLabel}: Request timed out. Check your connection and retry.`;
  }
  if (lower.includes('unavailable') || lower.includes('client is offline') || lower.includes('network')) {
    return `${contextLabel}: Firestore service temporarily unavailable. Check your connection and retry.`;
  }
  return `${contextLabel}: ${msg}`;
}

export function createThrottledErrorReporter(
  onAlert: (message: string) => void,
  throttleMs = FIRESTORE_ERROR_THROTTLE_MS,
  nowFn: () => number = () => Date.now()
): { report: (err: unknown, contextLabel: string) => boolean; reset: () => void } {
  let lastAlertAt = -Infinity;
  return {
    report(err: unknown, contextLabel: string): boolean {
      const now = nowFn();
      if (now - lastAlertAt < throttleMs) {
        return false;
      }
      lastAlertAt = now;
      onAlert(mapFirestoreErrorMessage(err, contextLabel));
      return true;
    },
    reset(): void {
      lastAlertAt = -Infinity;
    },
  };
}

export const PASSCODE_MAX_LENGTH = 32;

export function sanitizePasscode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PASSCODE_MAX_LENGTH);
}

export function createPasscodeSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashRoomPasscode(salt: string, passcode: string): Promise<string> {
  const cleanSalt = sanitizePasscode(salt) || salt.trim();
  const cleanPass = sanitizePasscode(passcode);
  const input = `${cleanSalt}:${cleanPass}`;
  const data = new TextEncoder().encode(input);
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto subtle SHA-256 is unavailable in this environment.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPasscodeLock(
  salt: string,
  expectedHash: string,
  candidatePasscode: string | null | undefined
): Promise<'allow' | 'missing_passcode' | 'wrong_passcode'> {
  const clean = sanitizePasscode(candidatePasscode);
  if (!clean) return 'missing_passcode';
  const candidateHash = await hashRoomPasscode(salt, clean);
  return candidateHash === expectedHash ? 'allow' : 'wrong_passcode';
}

export interface RaceWithTimeoutResult<T> {
  timedOut: boolean;
  value?: T;
}

/**
 * Runs an async operation with an explicit timeout and notifies `onLateResolve`
 * if the underlying promise finishes after the timeout fired (so callers can
 * clean up server-committed room creations).
 */
export async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onLateResolve?: (value: T) => void
): Promise<RaceWithTimeoutResult<T>> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<RaceWithTimeoutResult<T>>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve({ timedOut: true });
    }, timeoutMs);
  });

  const wrapped = promise.then((value) => {
    if (timedOut) {
      onLateResolve?.(value);
    }
    return { timedOut: false, value } as RaceWithTimeoutResult<T>;
  });

  try {
    return await Promise.race([wrapped, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function retryCreateWithCodeCollisions<T>(params: {
  maxAttempts?: number;
  generateCode: () => string;
  attempt: (code: string, attemptIndex: number) => Promise<T>;
  isCollisionError: (err: unknown) => boolean;
}): Promise<{ code: string; value: T; attempts: number }> {
  const maxAttempts = Math.max(1, params.maxAttempts ?? 3);
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i++) {
    const code = params.generateCode();
    try {
      const value = await params.attempt(code, i);
      return { code, value, attempts: i + 1 };
    } catch (err) {
      lastErr = err;
      if (!params.isCollisionError(err) || i === maxAttempts - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}
