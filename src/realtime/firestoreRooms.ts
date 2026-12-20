import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { SHIP_HULL_IDS } from '../three/playerSpaceship';
import {
  DEFAULT_LASER_STATE,
  DEFAULT_PLANETARIUM_STATE,
  generateRoomCode,
  makeEventId,
  type PlanetariumLaserState,
  type PlanetariumSyncState,
  type PublicRoomSummary,
  type RoomChatMessage,
  type RoomErrorKind,
  type RoomPeer,
  type RoomPosePayload,
  type RoomSnapshot,
  type RoomWaypoint,
} from './roomClient';
import {
  CALLSIGN_MAX_LENGTH,
  clampMaxPlayers,
  createFirestoreUsageCounter,
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_INDEX_FRESH_WINDOW_MS,
  FIRESTORE_INDEX_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  FIRESTORE_POSE_THROTTLE_MS,
  FIRESTORE_REQUEST_TIMEOUT_MS,
  FIRESTORE_TTL_MS,
  FIRESTORE_TTL_REFRESH_MS,
  getEffectivePoseThrottleMs,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isDocExpired,
  isPeerStale,
  isQuotaExceededError,
  mapFirestoreErrorMessage,
  normalizeDisplayName,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  raceWithTimeout,
  retryCreateWithCodeCollisions,
  ROOM_NAME_MAX_LENGTH,
  sanitizePasscode,
  toEpochMs,
  verifyPasscodeLock,
  type FirestoreUsageSnapshot,
} from './firestoreSyncUtils';

export {
  CALLSIGN_MAX_LENGTH,
  clampMaxPlayers,
  createFirestoreUsageCounter,
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_INDEX_FRESH_WINDOW_MS,
  FIRESTORE_INDEX_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  FIRESTORE_POSE_THROTTLE_MS,
  FIRESTORE_REQUEST_TIMEOUT_MS,
  FIRESTORE_TTL_MS,
  FIRESTORE_TTL_REFRESH_MS,
  getEffectivePoseThrottleMs,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isDocExpired,
  isPeerStale,
  isQuotaExceededError,
  mapFirestoreErrorMessage,
  normalizeDisplayName,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  raceWithTimeout,
  retryCreateWithCodeCollisions,
  ROOM_NAME_MAX_LENGTH,
  sanitizePasscode,
  toEpochMs,
  verifyPasscodeLock,
};

const PEER_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#34d399',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#facc15',
  '#60a5fa',
] as const;

// Canonical hull allowlist shared directly with ShipHullId in playerSpaceship.ts
const VALID_HULLS = new Set<string>(SHIP_HULL_IDS);

// Dev-only usage counter (never rendered in production UI)
const sessionUsageCounter = createFirestoreUsageCounter();

export function getFirestoreSessionUsage(): FirestoreUsageSnapshot {
  return sessionUsageCounter.getSnapshot();
}

export function resetFirestoreSessionUsage(): void {
  sessionUsageCounter.reset();
}

function makeExpiresAtTimestamp(nowMs = Date.now()): Timestamp {
  return Timestamp.fromMillis(nowMs + FIRESTORE_TTL_MS);
}

export function pickPeerColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeDisplayNameOrFallback(raw: unknown, maxLen: number, fallback: string): string {
  return normalizeDisplayName(raw, maxLen) || fallback;
}

function sanitizeVec3(
  raw: [number, number, number] | null | undefined
): [number, number, number] | null {
  if (!raw || raw.length !== 3) return null;
  const a = Number(raw[0]);
  const b = Number(raw[1]);
  const c = Number(raw[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
  return [
    Math.round(a * 100) / 100,
    Math.round(b * 100) / 100,
    Math.round(c * 100) / 100,
  ];
}

export function posesEquivalent(a: RoomPosePayload | null, b: RoomPosePayload): boolean {
  return !hasSignificantPoseChange(a, b);
}

function sanitizeHull(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return VALID_HULLS.has(s) ? s : 'interceptor';
}

function toFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

class RoomFlowError extends Error {
  kind: RoomErrorKind;
  existingRoomCode?: string | null;
  memberCount?: number;
  maxPlayers?: number;

  constructor(
    kind: RoomErrorKind,
    message: string,
    extra?: { existingRoomCode?: string | null; memberCount?: number; maxPlayers?: number }
  ) {
    super(message);
    this.name = 'RoomFlowError';
    this.kind = kind;
    this.existingRoomCode = extra?.existingRoomCode ?? null;
    this.memberCount = extra?.memberCount;
    this.maxPlayers = extra?.maxPlayers;
  }
}

export function mapFirestorePeerDoc(
  id: string,
  data: Record<string, unknown>,
  nowMs = Date.now()
): (RoomPeer & { lastSeenAt: number }) | null {
  const lastSeenAt = toEpochMs(data.lastSeenAt) ?? toEpochMs(data.joinedAt) ?? 0;
  if (isPeerStale(lastSeenAt, nowMs)) {
    return null;
  }
  const cx = toFiniteNumber(data.camX);
  const cy = toFiniteNumber(data.camY);
  const cz = toFiniteNumber(data.camZ);
  const tx = toFiniteNumber(data.targetX);
  const ty = toFiniteNumber(data.targetY);
  const tz = toFiniteNumber(data.targetZ);
  const exoName =
    typeof data.exoplanetName === 'string' && data.exoplanetName.trim() ? data.exoplanetName : null;
  const exoMode =
    exoName && (data.exoplanetMode === 'orbit' || data.exoplanetMode === 'surface')
      ? data.exoplanetMode
      : null;

  return {
    id,
    callsign: sanitizeDisplayNameOrFallback(data.callsign, CALLSIGN_MAX_LENGTH, 'Explorer'),
    color: sanitizeText(data.color, 16) || pickPeerColor(id),
    tier: sanitizeText(data.tier, 32) || 'solar',
    targetLabel: sanitizeText(data.targetLabel, 64) || 'Solar System',
    exoplanetName: exoName,
    exoplanetMode: exoMode,
    cameraPos: cx !== null && cy !== null && cz !== null ? [cx, cy, cz] : null,
    cameraTarget: tx !== null && ty !== null && tz !== null ? [tx, ty, tz] : null,
    shipActive: Boolean(data.shipActive),
    shipHull: sanitizeHull(data.shipHull),
    shipBoosting: Boolean(data.shipBoosting),
    joinedAt: toEpochMs(data.joinedAt) ?? nowMs,
    lastSeenAt,
  };
}

function classifyErrorKind(err: unknown): RoomErrorKind {
  if (err instanceof RoomFlowError) return err.kind;
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const combined = `${code} ${msg}`;
  if (combined.includes('resource-exhausted') || combined.includes('quota')) return 'quota';
  if (combined.includes('permission-denied') || combined.includes('permission')) return 'permission';
  if (combined.includes('timeout') || combined.includes('deadline-exceeded')) return 'timeout';
  if (combined.includes('unavailable') || combined.includes('offline') || combined.includes('network')) {
    return 'unavailable';
  }
  return null;
}

/**
 * Lists currently active public rooms using the exact client freshness window
 * (3 min window paired with 60 s host index heartbeat; rule checks isPublic == true).
 */
export async function listPublicRooms(): Promise<PublicRoomSummary[]> {
  const cutoff = Timestamp.fromMillis(Date.now() - FIRESTORE_INDEX_FRESH_WINDOW_MS);
  const q = query(
    collection(db, 'publicRooms'),
    where('isPublic', '==', true),
    where('updatedAt', '>=', cutoff),
    orderBy('updatedAt', 'desc'),
    limit(20)
  );
  const snap = await getDocsFromServer(q);
  sessionUsageCounter.addReads(Math.max(1, snap.size));
  const now = Date.now();
  const out: PublicRoomSummary[] = [];
  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (isDocExpired(data.expiresAt, now)) continue;
    out.push({
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : d.id,
      roomName: sanitizeDisplayNameOrFallback(data.roomName, ROOM_NAME_MAX_LENGTH, 'Observatory Room'),
      hostUid: typeof data.hostUid === 'string' ? data.hostUid : '',
      hostCallsign: sanitizeDisplayNameOrFallback(data.hostCallsign, CALLSIGN_MAX_LENGTH, 'Explorer'),
      isPublic: true,
      passcodeProtected: Boolean(data.passcodeProtected),
      memberCount: toFiniteNumber(data.memberCount) ?? 1,
      maxPlayers: clampMaxPlayers(toFiniteNumber(data.maxPlayers) ?? 8),
      updatedAt: toEpochMs(data.updatedAt) ?? now,
    });
  }
  return out;
}

/**
 * Best-effort cleanup invoked when a cancelled/timed-out create transaction
 * commits on the server after the client already gave up.
 * Deletes lock/publicRooms/room BEFORE peers/{uid} so isRoomMember stays true.
 */
export async function cleanupCreatedRoomBestEffort(roomCode: string, uid: string): Promise<void> {
  if (!roomCode || !uid) return;
  await Promise.allSettled([
    deleteDoc(doc(db, 'publicRooms', roomCode)).then(() => sessionUsageCounter.addWrites(1)),
    deleteDoc(doc(db, 'rooms', roomCode, 'lock', 'config')).then(() => sessionUsageCounter.addWrites(1)),
  ]);
  await Promise.allSettled([
    deleteDoc(doc(db, 'rooms', roomCode)).then(() => sessionUsageCounter.addWrites(1)),
  ]);
  await Promise.allSettled([
    deleteDoc(doc(db, 'rooms', roomCode, 'peers', uid)).then(() => sessionUsageCounter.addWrites(1)),
    deleteDoc(doc(db, 'userRooms', uid)).then(() => sessionUsageCounter.addWrites(1)),
  ]);
}

/**
 * Closes a user's previously hosted room (for active_room_exists recovery) and clears their pointer.
 */
export async function closeExistingActiveRoom(roomCode: string, uid: string): Promise<void> {
  if (!roomCode || !uid) return;
  await cleanupRoomContentsBestEffort(roomCode, uid);
  try {
    await deleteDoc(doc(db, 'userRooms', uid));
    sessionUsageCounter.addWrites(1);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userRooms/${uid}`);
  }
}

async function cleanupRoomContentsBestEffort(roomCode: string, uid: string): Promise<void> {
  try {
    const [wps, msgs] = await Promise.all([
      getDocsFromServer(query(collection(db, 'rooms', roomCode, 'waypoints'), limit(50))),
      getDocsFromServer(query(collection(db, 'rooms', roomCode, 'messages'), limit(50))),
    ]);
    sessionUsageCounter.addReads(Math.max(1, wps.size) + Math.max(1, msgs.size));
    const subDeletes = [
      ...wps.docs.map((d) => deleteDoc(d.ref)),
      ...msgs.docs.map((d) => deleteDoc(d.ref)),
    ];
    await Promise.allSettled(subDeletes);
    sessionUsageCounter.addWrites(subDeletes.length);
  } catch {
    // Subcollection purge is best-effort; TTL expires leftover chat/waypoints.
  }

  await Promise.allSettled([
    deleteDoc(doc(db, 'rooms', roomCode, 'lock', 'config')),
    deleteDoc(doc(db, 'publicRooms', roomCode)),
  ]);
  sessionUsageCounter.addWrites(2);

  // Delete room doc BEFORE host peer doc so isRoomMember remains true for room/lock deletion
  await Promise.allSettled([deleteDoc(doc(db, 'rooms', roomCode))]);
  sessionUsageCounter.addWrites(1);

  await Promise.allSettled([deleteDoc(doc(db, 'rooms', roomCode, 'peers', uid))]);
  sessionUsageCounter.addWrites(1);
}

export interface FirestoreRoomCallbacks {
  onPatch: (patch: Partial<RoomSnapshot>) => void;
  getCallsign: () => string;
}

export interface FirestoreRoomSessionOptions {
  mode: 'create' | 'join';
  roomName?: string;
  isPublic?: boolean;
  maxPlayers?: number;
  passcode?: string;
  allowExplicitCode?: boolean;
}

export class FirestoreRoomSession {
  private roomCode: string;
  private uid: string;
  private callsign: string;
  private color: string;
  private mode: 'create' | 'join';
  private roomName: string;
  private isPublic: boolean;
  private maxPlayers: number;
  private passcode: string;
  private allowExplicitCode: boolean;
  private joinHash: string | null = null;
  private isPasscodeProtected = false;
  private callbacks: FirestoreRoomCallbacks;

  private unsubs: Unsubscribe[] = [];
  private heartbeatTimer: number | null = null;
  private indexHeartbeatTimer: number | null = null;
  private poseFlushTimer: number | null = null;
  private staleCheckTimer: number | null = null;
  private closed = false;
  private connected = false;
  private hasJoinedMemberDoc = false;
  private quotaHalted = false;
  private joinedAt = Date.now();
  private heartbeatCount = 0;
  private lastTtlRefreshAt = Date.now();

  private hostUid = '';
  private rawLeaderId: string | null = null;
  private rawPeers: (RoomPeer & { lastSeenAt: number })[] = [];
  private lastPoseSentAt = 0;
  private lastCommittedPose: RoomPosePayload | null = null;
  private pendingPose: RoomPosePayload | null = null;
  private lastLaserSentAt = 0;
  private pageHideHandler: (() => void) | null = null;
  private visibilityChangeHandler: (() => void) | null = null;
  private hasSurfacedError = false;
  private errorReporter = createThrottledErrorReporter((message) => {
    this.hasSurfacedError = true;
    this.callbacks.onPatch({ error: message });
  });

  constructor(
    roomCode: string,
    uid: string,
    callsign: string,
    callbacks: FirestoreRoomCallbacks,
    optionsOrPasscode?: FirestoreRoomSessionOptions | string
  ) {
    this.roomCode = roomCode;
    this.uid = uid;
    this.color = pickPeerColor(uid);
    this.callsign = sanitizeDisplayNameOrFallback(callsign, CALLSIGN_MAX_LENGTH, 'Explorer');
    this.callbacks = callbacks;

    if (typeof optionsOrPasscode === 'string' || optionsOrPasscode === undefined) {
      this.mode = 'join';
      this.roomName = `${this.callsign}'s Observatory`;
      this.isPublic = false;
      this.maxPlayers = 8;
      this.passcode = sanitizePasscode(optionsOrPasscode);
      this.allowExplicitCode = true;
    } else {
      this.mode = optionsOrPasscode.mode;
      this.roomName = sanitizeDisplayNameOrFallback(
        optionsOrPasscode.roomName,
        ROOM_NAME_MAX_LENGTH,
        `${this.callsign}'s Observatory`
      );
      this.isPublic = Boolean(optionsOrPasscode.isPublic);
      this.maxPlayers = clampMaxPlayers(optionsOrPasscode.maxPlayers ?? 8);
      this.passcode = sanitizePasscode(optionsOrPasscode.passcode);
      this.allowExplicitCode = Boolean(optionsOrPasscode.allowExplicitCode);
    }
  }

  private logFirestoreFailure(error: unknown, operationType: OperationType, path: string): void {
    try {
      handleFirestoreError(error, operationType, path);
    } catch {
      // Structured JSON already emitted by handleFirestoreError
    }
  }

  private reportSyncError(
    error: unknown,
    operationType: OperationType,
    path: string,
    contextLabel: string
  ): void {
    this.logFirestoreFailure(error, operationType, path);
    if (isQuotaExceededError(error)) {
      this.quotaHalted = true;
      this.callbacks.onPatch({
        quotaHalted: true,
        errorKind: 'quota',
        error: mapFirestoreErrorMessage(error, contextLabel),
      });
      return;
    }
    if (!this.closed) {
      this.errorReporter.report(error, contextLabel);
    }
  }

  private clearSurfaceError(): void {
    if (this.hasSurfacedError && !this.closed) {
      this.hasSurfacedError = false;
      this.callbacks.onPatch({ error: null, errorKind: null });
    }
  }

  async start(initialPose?: RoomPosePayload | null): Promise<void> {
    if (this.closed) return;
    const isCreate = this.mode === 'create';

    this.callbacks.onPatch({
      status: isCreate ? 'creating' : 'joining',
      pendingIntent: this.mode,
      transport: 'firestore',
      diagnostic: 'serverless_firestore',
      error: null,
      errorKind: null,
      activeExistingRoomCode: null,
      passcodeRequired: false,
      roomCode: this.roomCode,
      selfId: this.uid,
    });

    const startPose: RoomPosePayload = initialPose ?? {
      tier: 'solar',
      targetLabel: 'Solar System',
      exoplanetName: null,
      exoplanetMode: null,
      cameraPos: null,
      cameraTarget: null,
      shipActive: false,
      shipHull: 'interceptor',
      shipBoosting: false,
    };

    try {
      if (isCreate) {
        await this.startCreateFlow(startPose);
      } else {
        await this.startJoinFlow(startPose);
      }
    } catch (err) {
      const roomPath = `rooms/${this.roomCode}`;
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      this.logFirestoreFailure(err, OperationType.WRITE, `${roomPath} / ${peerPath}`);
      if (this.closed) return;

      if (err instanceof RoomFlowError) {
        if (err.kind === 'not_found') {
          this.callbacks.onPatch({
            status: 'not_found',
            pendingIntent: null,
            errorKind: 'not_found',
            roomCode: this.roomCode,
            error: err.message,
          });
          return;
        }
        if (err.kind === 'active_room_exists') {
          this.callbacks.onPatch({
            status: 'error',
            pendingIntent: null,
            errorKind: 'active_room_exists',
            activeExistingRoomCode: err.existingRoomCode ?? null,
            error: err.message,
          });
          return;
        }
        if (err.kind === 'wrong_passcode') {
          this.callbacks.onPatch({
            status: 'error',
            pendingIntent: null,
            passcodeProtected: true,
            passcodeRequired: true,
            errorKind: 'wrong_passcode',
            roomCode: this.roomCode,
            error: err.message,
          });
          return;
        }
        this.callbacks.onPatch({
          status: 'error',
          pendingIntent: null,
          errorKind: err.kind,
          error: err.message,
        });
        return;
      }

      const kind = classifyErrorKind(err);
      if (this.isPasscodeProtected && kind === 'permission') {
        this.callbacks.onPatch({
          status: 'error',
          pendingIntent: null,
          passcodeProtected: true,
          passcodeRequired: true,
          errorKind: 'wrong_passcode',
          roomCode: this.roomCode,
          error: 'Incorrect room passcode. Casual lock rejected access—check the passcode and try again.',
        });
        return;
      }
      if (kind === 'quota') {
        this.quotaHalted = true;
      }
      this.callbacks.onPatch({
        status: 'error',
        pendingIntent: null,
        errorKind: kind,
        quotaHalted: this.quotaHalted,
        error: mapFirestoreErrorMessage(
          err,
          isCreate ? 'Unable to create shared room' : 'Unable to join shared room'
        ),
      });
    }
  }

  private async startCreateFlow(startPose: RoomPosePayload): Promise<void> {
    const createPromise = retryCreateWithCodeCollisions({
      maxAttempts: this.allowExplicitCode ? 1 : 3,
      generateCode: () => (this.allowExplicitCode ? this.roomCode : generateRoomCode()),
      isCollisionError: (err) => err instanceof RoomFlowError && err.kind === 'code_unavailable',
      attempt: async (candidateCode) => {
        if (this.closed) {
          throw new RoomFlowError('timeout', 'Room creation cancelled.');
        }

        const now = Date.now();
        const expiresAt = makeExpiresAtTimestamp(now);
        const salt = this.passcode ? createPasscodeSalt() : '';
        const hash = this.passcode ? await hashRoomPasscode(salt, this.passcode) : null;

        await runTransaction(db, async (tx) => {
          const roomRef = doc(db, 'rooms', candidateCode);
          const userRoomRef = doc(db, 'userRooms', this.uid);
          const [roomSnap, userRoomSnap] = await Promise.all([tx.get(roomRef), tx.get(userRoomRef)]);
          sessionUsageCounter.addReads(2);

          if (roomSnap.exists()) {
            const existingData = roomSnap.data() as Record<string, unknown>;
            if (!isDocExpired(existingData.expiresAt, now)) {
              throw new RoomFlowError(
                'code_unavailable',
                `Code ${candidateCode} is already active. Try a fresh random code.`
              );
            }
          }

          if (userRoomSnap.exists()) {
            const uData = userRoomSnap.data() as Record<string, unknown>;
            const prevCode = typeof uData.roomCode === 'string' ? uData.roomCode : '';
            if (prevCode && prevCode !== candidateCode && !isDocExpired(uData.expiresAt, now)) {
              const prevRoomSnap = await tx.get(doc(db, 'rooms', prevCode));
              sessionUsageCounter.addReads(1);
              if (
                prevRoomSnap.exists() &&
                !isDocExpired((prevRoomSnap.data() as Record<string, unknown>).expiresAt, now)
              ) {
                throw new RoomFlowError(
                  'active_room_exists',
                  `You already host active room ${prevCode}. Return to it or close it before creating a new room.`,
                  { existingRoomCode: prevCode }
                );
              }
            }
          }

          const roomPayload: Record<string, unknown> = {
            roomCode: candidateCode,
            hostUid: this.uid,
            roomName: this.roomName,
            isPublic: this.isPublic,
            maxPlayers: this.maxPlayers,
            memberCount: 1,
            leaderPeerId: 'none',
            presenterLocked: false,
            laserActive: false,
            passcodeProtected: Boolean(hash),
            updatedAt: now,
            expiresAt,
          };
          if (hash) {
            roomPayload.passcodeSalt = salt;
          }

          const peerDoc = this.buildPeerDoc(startPose, now, null, expiresAt);
          tx.set(roomRef, roomPayload);
          tx.set(doc(db, 'rooms', candidateCode, 'peers', this.uid), peerDoc);
          tx.set(userRoomRef, {
            roomCode: candidateCode,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            expiresAt,
          });
          if (hash) {
            tx.set(doc(db, 'rooms', candidateCode, 'lock', 'config'), {
              passcodeHash: hash,
              updatedAt: now,
              expiresAt,
            });
          }
          if (this.isPublic) {
            tx.set(doc(db, 'publicRooms', candidateCode), {
              roomCode: candidateCode,
              roomName: this.roomName,
              hostUid: this.uid,
              hostCallsign: this.callsign,
              isPublic: true,
              passcodeProtected: Boolean(hash),
              memberCount: 1,
              maxPlayers: this.maxPlayers,
              updatedAt: serverTimestamp(),
              expiresAt,
            });
          }
          sessionUsageCounter.addWrites(3 + (hash ? 1 : 0) + (this.isPublic ? 1 : 0));
        });

        return { candidateCode, now, isProtected: Boolean(hash) };
      },
    });

    const raced = await raceWithTimeout(createPromise, FIRESTORE_REQUEST_TIMEOUT_MS, (lateResult) => {
      // Late server commit after timeout/cancel → clean up immediately!
      void cleanupCreatedRoomBestEffort(lateResult.value.candidateCode, this.uid);
    });

    if (raced.timedOut) {
      throw new RoomFlowError(
        'timeout',
        'Room creation timed out after 12 seconds. Check your connection and retry.'
      );
    }

    const result = raced.value!;
    if (this.closed) {
      await cleanupCreatedRoomBestEffort(result.value.candidateCode, this.uid);
      return;
    }

    this.roomCode = result.value.candidateCode;
    this.hostUid = this.uid;
    this.isPasscodeProtected = result.value.isProtected;
    this.joinedAt = result.value.now;
    this.lastTtlRefreshAt = result.value.now;
    this.lastCommittedPose = startPose;
    this.hasJoinedMemberDoc = true;

    this.finishConnectedState();
  }

  private async startJoinFlow(startPose: RoomPosePayload): Promise<void> {
    const roomRef = doc(db, 'rooms', this.roomCode);

    // Preflight with getDocFromServer so stale local cache never lies about room existence.
    const probeRaced = await raceWithTimeout(getDocFromServer(roomRef), FIRESTORE_REQUEST_TIMEOUT_MS);
    if (probeRaced.timedOut) {
      throw new RoomFlowError(
        'timeout',
        'Checking room timed out after 12 seconds. Check your connection and retry.'
      );
    }
    if (this.closed) return;

    const existingRoom = probeRaced.value!;
    sessionUsageCounter.addReads(1);
    const now = Date.now();

    if (!existingRoom.exists()) {
      throw new RoomFlowError(
        'not_found',
        `Room ${this.roomCode} was not found. Double-check the code or create it instead.`
      );
    }

    const roomData = existingRoom.data() as Record<string, unknown>;
    if (isDocExpired(roomData.expiresAt, now)) {
      throw new RoomFlowError(
        'not_found',
        `Room ${this.roomCode} has expired. Create a fresh room with this code or generate a new one.`
      );
    }

    this.hostUid = typeof roomData.hostUid === 'string' ? roomData.hostUid : '';
    this.roomName = sanitizeDisplayNameOrFallback(
      roomData.roomName,
      ROOM_NAME_MAX_LENGTH,
      `Room ${this.roomCode}`
    );
    this.isPublic = Boolean(roomData.isPublic);
    this.maxPlayers = clampMaxPlayers(toFiniteNumber(roomData.maxPlayers) ?? 16);
    this.isPasscodeProtected = Boolean(roomData.passcodeProtected);

    const salt = typeof roomData.passcodeSalt === 'string' ? roomData.passcodeSalt : '';
    if (this.isPasscodeProtected) {
      if (!this.passcode) {
        this.callbacks.onPatch({
          status: 'disconnected',
          pendingIntent: null,
          passcodeProtected: true,
          passcodeRequired: true,
          roomName: this.roomName,
          roomCode: this.roomCode,
          maxPlayers: this.maxPlayers,
          memberCount: toFiniteNumber(roomData.memberCount) ?? 0,
          error: 'This room requires a casual passcode to join.',
        });
        return;
      }
      if (!salt) {
        throw new RoomFlowError(
          'wrong_passcode',
          'Room passcode metadata is incomplete. Ask the host for a fresh room link.'
        );
      }
      this.joinHash = await hashRoomPasscode(salt, this.passcode);
    } else {
      this.joinHash = null;
    }

    const joinTxPromise = runTransaction(db, async (tx) => {
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      const [liveRoomSnap, livePeerSnap] = await Promise.all([tx.get(roomRef), tx.get(peerRef)]);
      sessionUsageCounter.addReads(2);

      if (!liveRoomSnap.exists()) {
        throw new RoomFlowError(
          'not_found',
          `Room ${this.roomCode} was not found. Double-check the code or create it instead.`
        );
      }

      const d = liveRoomSnap.data() as Record<string, unknown>;
      const txNow = Date.now();
      if (isDocExpired(d.expiresAt, txNow)) {
        throw new RoomFlowError(
          'not_found',
          `Room ${this.roomCode} has expired. Create a fresh room instead.`
        );
      }

      const maxPlayers = clampMaxPlayers(toFiniteNumber(d.maxPlayers) ?? 16);
      const currentCount = Math.max(0, Math.round(toFiniteNumber(d.memberCount) ?? 0));
      const expiresAt = makeExpiresAtTimestamp(txNow);

      // Existing member re-entering updates presence without incrementing memberCount
      if (livePeerSnap.exists()) {
        tx.update(peerRef, {
          callsign: sanitizeDisplayNameOrFallback(
            this.callbacks.getCallsign() || this.callsign,
            CALLSIGN_MAX_LENGTH,
            'Explorer'
          ),
          tier: sanitizeText(startPose.tier, 32) || 'solar',
          targetLabel: sanitizeText(startPose.targetLabel, 64) || 'Solar System',
          shipActive: Boolean(startPose.shipActive),
          shipHull: sanitizeHull(startPose.shipHull),
          shipBoosting: Boolean(startPose.shipBoosting),
          lastSeenAt: Timestamp.fromMillis(txNow),
          expiresAt,
        });
        sessionUsageCounter.addWrites(1);
        return { now: txNow, memberCount: currentCount, maxPlayers };
      }

      if (currentCount >= maxPlayers) {
        throw new RoomFlowError(
          'room_full',
          `Room ${this.roomCode} is full (${currentCount} / ${maxPlayers} explorers). Try again shortly or browse open rooms.`,
          { memberCount: currentCount, maxPlayers }
        );
      }

      // Join transaction touches strictly 2 documents: peers/{uid} and rooms/{code}
      const nextCount = currentCount + 1;
      const peerDoc = this.buildPeerDoc(startPose, txNow, this.joinHash, expiresAt);
      tx.set(peerRef, peerDoc);
      tx.update(roomRef, {
        memberCount: nextCount,
        updatedAt: txNow,
      });
      sessionUsageCounter.addWrites(2);
      return { now: txNow, memberCount: nextCount, maxPlayers };
    });

    const txRaced = await raceWithTimeout(joinTxPromise, FIRESTORE_REQUEST_TIMEOUT_MS, () => {
      // If a join committed after timeout/cancel, cleanly remove our peer & decrement count.
      void this.leaveTransactionBestEffort();
    });

    if (txRaced.timedOut) {
      throw new RoomFlowError(
        'timeout',
        'Joining room timed out after 12 seconds. Check your connection and retry.'
      );
    }

    const joined = txRaced.value!;
    if (this.closed) {
      await this.leaveTransactionBestEffort();
      return;
    }

    this.joinedAt = joined.now;
    this.lastTtlRefreshAt = joined.now;
    this.lastCommittedPose = startPose;
    this.hasJoinedMemberDoc = true;
    this.maxPlayers = joined.maxPlayers;

    this.finishConnectedState(joined.memberCount);
  }

  private finishConnectedState(initialMemberCount = 1): void {
    this.attachSubscriptions();
    this.startHeartbeat();
    this.startIndexHeartbeat();
    this.attachUnloadCleanup();

    this.connected = true;
    this.callbacks.onPatch({
      status: 'connected',
      pendingIntent: null,
      transport: 'firestore',
      diagnostic: 'serverless_firestore',
      error: null,
      errorKind: null,
      activeExistingRoomCode: null,
      passcodeProtected: this.isPasscodeProtected,
      passcodeRequired: false,
      roomCode: this.roomCode,
      roomName: this.roomName,
      isPublic: this.isPublic,
      maxPlayers: this.maxPlayers,
      memberCount: initialMemberCount,
      hostUid: this.hostUid,
      selfId: this.uid,
    });
  }

  private attachSubscriptions(): void {
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);

    // 1. Room metadata, planetarium sync & 3D sky laser pointer
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        sessionUsageCounter.addReads(1);
        if (this.closed || !snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        this.hostUid = typeof d.hostUid === 'string' ? d.hostUid : '';
        this.roomName = sanitizeDisplayNameOrFallback(
          d.roomName,
          ROOM_NAME_MAX_LENGTH,
          `Room ${this.roomCode}`
        );
        this.isPublic = Boolean(d.isPublic);
        this.maxPlayers = clampMaxPlayers(toFiniteNumber(d.maxPlayers) ?? 16);
        const memberCount = Math.max(0, Math.round(toFiniteNumber(d.memberCount) ?? this.rawPeers.length));
        const rawLeader = typeof d.leaderPeerId === 'string' ? d.leaderPeerId : 'none';
        this.rawLeaderId = rawLeader === 'none' || !rawLeader ? null : rawLeader;

        const planetarium: PlanetariumSyncState = {
          presenterLocked: Boolean(d.presenterLocked),
          simJd: toFiniteNumber(d.simJd),
          speedDaysPerSec: toFiniteNumber(d.speedDaysPerSec),
          isPlaying: typeof d.isPlaying === 'boolean' ? d.isPlaying : null,
          viewMode: typeof d.viewMode === 'string' ? d.viewMode : null,
          selectedId: typeof d.selectedId === 'string' && d.selectedId ? d.selectedId : null,
          updatedAt: toFiniteNumber(d.updatedAt) ?? Date.now(),
          updatedBy: this.rawLeaderId,
        };

        const laserActive = Boolean(d.laserActive);
        const lox = toFiniteNumber(d.laserOriginX);
        const loy = toFiniteNumber(d.laserOriginY);
        const loz = toFiniteNumber(d.laserOriginZ);
        const ltx = toFiniteNumber(d.laserTargetX);
        const lty = toFiniteNumber(d.laserTargetY);
        const ltz = toFiniteNumber(d.laserTargetZ);
        const laser: PlanetariumLaserState = laserActive
          ? {
              active: true,
              origin: lox !== null && loy !== null && loz !== null ? [lox, loy, loz] : null,
              target: ltx !== null && lty !== null && ltz !== null ? [ltx, lty, ltz] : null,
              label: sanitizeText(d.laserLabel, 64),
              color: sanitizeText(d.laserColor, 16) || '#38bdf8',
              authorId: null,
              authorName: '',
              updatedAt: toFiniteNumber(d.updatedAt) ?? Date.now(),
            }
          : { ...DEFAULT_LASER_STATE };

        this.callbacks.onPatch({
          hostUid: this.hostUid,
          roomName: this.roomName,
          isPublic: this.isPublic,
          maxPlayers: this.maxPlayers,
          memberCount,
          leaderId: this.rawLeaderId,
          passcodeProtected: Boolean(d.passcodeProtected),
          planetarium,
          laser,
        });
      },
      (err) => {
        this.reportSyncError(err, OperationType.GET, roomPath, 'Room sync interrupted');
      }
    );

    // 2. Active room peers (bounded + sorted by joinedAt)
    const peersPath = `rooms/${this.roomCode}/peers`;
    const peersQ = query(
      collection(db, 'rooms', this.roomCode, 'peers'),
      orderBy('joinedAt', 'asc'),
      limit(24)
    );
    const unsubPeers = onSnapshot(
      peersQ,
      (snap) => {
        sessionUsageCounter.addReads(Math.max(1, snap.docChanges().length));
        if (this.closed) return;
        const now = Date.now();
        const active: (RoomPeer & { lastSeenAt: number })[] = [];
        let sawStalePeer = false;
        for (const docSnap of snap.docs) {
          const data = docSnap.data() as Record<string, unknown>;
          const lastSeen = toEpochMs(data.lastSeenAt) ?? toEpochMs(data.joinedAt) ?? 0;
          if (isPeerStale(lastSeen, now)) {
            sawStalePeer = true;
            continue;
          }
          const mapped = mapFirestorePeerDoc(docSnap.id, data, now);
          if (mapped) active.push(mapped);
        }
        this.rawPeers = active;
        this.callbacks.onPatch({
          peers: active.map(({ lastSeenAt: _lastSeen, ...peer }) => peer),
        });
        this.scheduleStaleChecks(sawStalePeer);
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, peersPath, 'Unable to read room explorers');
      }
    );

    // 3. Shared waypoints (bounded)
    const wpsPath = `rooms/${this.roomCode}/waypoints`;
    const wpsQ = query(
      collection(db, 'rooms', this.roomCode, 'waypoints'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const unsubWps = onSnapshot(
      wpsQ,
      (snap) => {
        sessionUsageCounter.addReads(Math.max(1, snap.docChanges().length));
        if (this.closed) return;
        const waypoints: RoomWaypoint[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const authorUid = typeof d.authorUid === 'string' ? d.authorUid : '';
          const exoName =
            typeof d.exoplanetName === 'string' && d.exoplanetName ? d.exoplanetName : null;
          const exoMode =
            exoName && (d.exoplanetMode === 'orbit' || d.exoplanetMode === 'surface')
              ? d.exoplanetMode
              : null;
          return {
            id: docSnap.id,
            author: sanitizeDisplayNameOrFallback(d.authorName, CALLSIGN_MAX_LENGTH, 'Explorer'),
            color: pickPeerColor(authorUid),
            title: sanitizeText(d.title, 64) || 'Waypoint',
            note: sanitizeText(d.note, 140),
            tier: sanitizeText(d.tier, 32) || 'solar',
            targetId: typeof d.targetId === 'string' && d.targetId ? d.targetId : null,
            exoplanetName: exoName,
            exoplanetMode: exoMode,
            createdAt: toFiniteNumber(d.createdAt) ?? Date.now(),
          };
        });
        this.callbacks.onPatch({ waypoints });
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, wpsPath, 'Unable to sync waypoints');
      }
    );

    // 4. Bounded room chat messages
    const msgsPath = `rooms/${this.roomCode}/messages`;
    const msgsQ = query(
      collection(db, 'rooms', this.roomCode, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(80)
    );
    const unsubMsgs = onSnapshot(
      msgsQ,
      (snap) => {
        sessionUsageCounter.addReads(Math.max(1, snap.docChanges().length));
        if (this.closed) return;
        const messages: RoomChatMessage[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              author: sanitizeDisplayNameOrFallback(d.authorName, CALLSIGN_MAX_LENGTH, 'Explorer'),
              color: sanitizeText(d.color, 16) || '#38bdf8',
              text: sanitizeText(d.text, 280),
              createdAt: toFiniteNumber(d.createdAt) ?? Date.now(),
            };
          })
          .reverse();
        this.callbacks.onPatch({ messages });
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, msgsPath, 'Unable to sync room chat');
      }
    );

    this.unsubs.push(unsubRoom, unsubPeers, unsubWps, unsubMsgs);
  }

  private scheduleStaleChecks(sawStalePeer: boolean): void {
    if (this.staleCheckTimer !== null) return;
    const hostMissing = Boolean(this.hostUid && !this.rawPeers.some((p) => p.id === this.hostUid));
    const leaderMissing = Boolean(
      this.rawLeaderId && !this.rawPeers.some((p) => p.id === this.rawLeaderId)
    );
    if (!sawStalePeer && !hostMissing && !leaderMissing) return;

    this.staleCheckTimer = window.setTimeout(() => {
      this.staleCheckTimer = null;
      if (this.closed || !this.connected || this.quotaHalted) return;

      // Branch E2: Stale-host takeover only when host peer is missing/stale > 2m
      const currentHostAlive = this.rawPeers.some((p) => p.id === this.hostUid);
      if (!currentHostAlive && this.rawPeers[0]?.id === this.uid) {
        const roomRef = doc(db, 'rooms', this.roomCode);
        const roomPath = `rooms/${this.roomCode}`;
        void updateDoc(roomRef, {
          hostUid: this.uid,
          leaderPeerId: 'none',
          presenterLocked: false,
          updatedAt: Date.now(),
        })
          .then(() => {
            sessionUsageCounter.addWrites(1);
            this.hostUid = this.uid;
            if (this.isPublic) {
              void this.writePublicIndexHeartbeat(true);
            }
          })
          .catch((err) => {
            this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to transfer room host');
          });
        return;
      }

      // Reset orphaned tour leader without touching hostUid
      const currentLeaderAlive =
        !this.rawLeaderId || this.rawPeers.some((p) => p.id === this.rawLeaderId);
      if (!currentLeaderAlive && this.rawPeers[0]?.id === this.uid) {
        const roomRef = doc(db, 'rooms', this.roomCode);
        const roomPath = `rooms/${this.roomCode}`;
        void updateDoc(roomRef, {
          leaderPeerId: 'none',
          presenterLocked: false,
          updatedAt: Date.now(),
        })
          .then(() => {
            sessionUsageCounter.addWrites(1);
          })
          .catch((err) => {
            this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to reset tour leader');
          });
      }

      // Branch D + C: Host reconciles stale peers only when stale peers were actually observed
      if (sawStalePeer && this.hostUid === this.uid) {
        void this.reconcileStalePeersAsHost();
      }
    }, 3500);
  }

  private async reconcileStalePeersAsHost(): Promise<void> {
    if (this.closed || !this.connected || this.hostUid !== this.uid) return;
    const peersPath = `rooms/${this.roomCode}/peers`;
    try {
      const snap = await getDocsFromServer(collection(db, 'rooms', this.roomCode, 'peers'));
      sessionUsageCounter.addReads(Math.max(1, snap.size));
      const now = Date.now();
      const staleRefs: ReturnType<typeof doc>[] = [];
      let aliveCount = 0;

      for (const docSnap of snap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const lastSeen = toEpochMs(data.lastSeenAt) ?? toEpochMs(data.joinedAt) ?? 0;
        if (docSnap.id !== this.uid && isPeerStale(lastSeen, now)) {
          staleRefs.push(docSnap.ref);
        } else {
          aliveCount += 1;
        }
      }

      if (staleRefs.length > 0) {
        await Promise.allSettled(staleRefs.map((ref) => deleteDoc(ref)));
        sessionUsageCounter.addWrites(staleRefs.length);
      }

      const clampedCount = Math.max(0, Math.min(this.maxPlayers, aliveCount));
      await updateDoc(doc(db, 'rooms', this.roomCode), {
        memberCount: clampedCount,
        updatedAt: now,
      });
      sessionUsageCounter.addWrites(1);
      this.clearSurfaceError();
    } catch (err) {
      this.reportSyncError(err, OperationType.UPDATE, peersPath, 'Unable to reconcile explorers');
    }
  }

  private startHeartbeat(): void {
    if (typeof window === 'undefined') return;
    this.heartbeatTimer = window.setInterval(() => {
      if (this.closed || !this.connected || this.quotaHalted) return;
      const now = Date.now();
      // Skip heartbeat if a pose write just happened
      if (now - this.lastPoseSentAt < FIRESTORE_HEARTBEAT_MS - 1500) return;

      this.lastPoseSentAt = now;
      this.heartbeatCount += 1;
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      const patch: Record<string, unknown> = {
        lastSeenAt: Timestamp.fromMillis(now),
      };

      // Refresh expiresAt every 20th heartbeat (~10 min) with zero extra writes
      if (this.heartbeatCount % 20 === 0 || now - this.lastTtlRefreshAt >= FIRESTORE_TTL_REFRESH_MS) {
        patch.expiresAt = makeExpiresAtTimestamp(now);
      }

      void updateDoc(peerRef, patch)
        .then(() => {
          sessionUsageCounter.addWrites(1);
          this.clearSurfaceError();
        })
        .catch((err) => {
          this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Heartbeat sync failed');
        });
    }, FIRESTORE_HEARTBEAT_MS);
  }

  private startIndexHeartbeat(): void {
    if (typeof window === 'undefined') return;
    this.indexHeartbeatTimer = window.setInterval(() => {
      if (this.closed || !this.connected || this.quotaHalted) return;
      if (this.hostUid !== this.uid) return;
      const now = Date.now();
      const refreshTtl = now - this.lastTtlRefreshAt >= FIRESTORE_TTL_REFRESH_MS;
      if (this.isPublic) {
        void this.writePublicIndexHeartbeat(refreshTtl);
      }
      if (refreshTtl) {
        this.lastTtlRefreshAt = now;
        const expiresAt = makeExpiresAtTimestamp(now);
        const roomRef = doc(db, 'rooms', this.roomCode);
        void updateDoc(roomRef, { expiresAt, updatedAt: now })
          .then(() => sessionUsageCounter.addWrites(1))
          .catch((err) => {
            this.reportSyncError(err, OperationType.UPDATE, `rooms/${this.roomCode}`, 'TTL refresh failed');
          });
        void updateDoc(doc(db, 'userRooms', this.uid), {
          expiresAt,
          updatedAt: serverTimestamp(),
        })
          .then(() => sessionUsageCounter.addWrites(1))
          .catch((err) => {
            this.reportSyncError(err, OperationType.UPDATE, `userRooms/${this.uid}`, 'Room pointer refresh failed');
          });
      }
    }, FIRESTORE_INDEX_HEARTBEAT_MS);
  }

  private async writePublicIndexHeartbeat(refreshTtl: boolean): Promise<void> {
    if (this.closed || !this.isPublic || this.hostUid !== this.uid) return;
    const now = Date.now();
    const indexPath = `publicRooms/${this.roomCode}`;
    const payload: Record<string, unknown> = {
      roomCode: this.roomCode,
      roomName: this.roomName,
      hostUid: this.uid,
      hostCallsign: sanitizeDisplayNameOrFallback(
        this.callbacks.getCallsign() || this.callsign,
        CALLSIGN_MAX_LENGTH,
        'Explorer'
      ),
      isPublic: true,
      passcodeProtected: this.isPasscodeProtected,
      memberCount: Math.max(1, Math.min(this.maxPlayers, this.rawPeers.length || 1)),
      maxPlayers: this.maxPlayers,
      updatedAt: serverTimestamp(),
      expiresAt: makeExpiresAtTimestamp(now),
    };
    try {
      if (refreshTtl) {
        await setDoc(doc(db, 'publicRooms', this.roomCode), payload);
      } else {
        await updateDoc(doc(db, 'publicRooms', this.roomCode), payload);
      }
      sessionUsageCounter.addWrites(1);
    } catch (err) {
      this.reportSyncError(err, OperationType.UPDATE, indexPath, 'Directory heartbeat failed');
    }
  }

  private buildPeerDoc(
    pose: RoomPosePayload,
    now: number,
    joinHash: string | null,
    expiresAt: Timestamp
  ): Record<string, unknown> {
    const peerDoc: Record<string, unknown> = {
      uid: this.uid,
      callsign: sanitizeDisplayNameOrFallback(
        this.callbacks.getCallsign() || this.callsign,
        CALLSIGN_MAX_LENGTH,
        'Explorer'
      ),
      color: this.color,
      tier: sanitizeText(pose.tier, 32) || 'solar',
      targetLabel: sanitizeText(pose.targetLabel, 64) || 'Solar System',
      shipActive: Boolean(pose.shipActive),
      shipHull: sanitizeHull(pose.shipHull),
      shipBoosting: Boolean(pose.shipBoosting),
      joinedAt: this.joinedAt || now,
      lastSeenAt: Timestamp.fromMillis(now),
      expiresAt,
    };
    const exo = sanitizeText(pose.exoplanetName, 64);
    if (exo) {
      peerDoc.exoplanetName = exo;
      peerDoc.exoplanetMode = pose.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    }
    const camPos = sanitizeVec3(pose.cameraPos);
    if (camPos) {
      peerDoc.camX = camPos[0];
      peerDoc.camY = camPos[1];
      peerDoc.camZ = camPos[2];
    }
    const camTarget = sanitizeVec3(pose.cameraTarget);
    if (camTarget) {
      peerDoc.targetX = camTarget[0];
      peerDoc.targetY = camTarget[1];
      peerDoc.targetZ = camTarget[2];
    }
    if (joinHash) {
      peerDoc.joinHash = joinHash;
    }
    return peerDoc;
  }

  private async ensurePresenceOnReturn(): Promise<void> {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc || this.quotaHalted) return;
    if (auth.currentUser?.uid !== this.uid) return;
    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
    const now = Date.now();
    try {
      await ensurePeerDocOnVisibilityReturn({
        visibilityState: typeof document !== 'undefined' ? document.visibilityState : 'visible',
        peerExists: async () => {
          try {
            const snap = await getDocFromServer(peerRef);
            sessionUsageCounter.addReads(1);
            return snap.exists();
          } catch {
            return false;
          }
        },
        recreatePeerDoc: async () => {
          const fallbackPose: RoomPosePayload = this.lastCommittedPose ?? {
            tier: 'solar',
            targetLabel: 'Solar System',
            exoplanetName: null,
            exoplanetMode: null,
            cameraPos: null,
            cameraTarget: null,
            shipActive: false,
            shipHull: 'interceptor',
            shipBoosting: false,
          };
          this.joinedAt = now;
          this.lastPoseSentAt = now;
          const roomRef = doc(db, 'rooms', this.roomCode);
          await runTransaction(db, async (tx) => {
            const rSnap = await tx.get(roomRef);
            sessionUsageCounter.addReads(1);
            if (!rSnap.exists()) return;
            const d = rSnap.data() as Record<string, unknown>;
            const nextCount = Math.min(
              clampMaxPlayers(toFiniteNumber(d.maxPlayers) ?? 16),
              Math.max(0, Math.round(toFiniteNumber(d.memberCount) ?? 0)) + 1
            );
            tx.set(peerRef, this.buildPeerDoc(fallbackPose, now, this.joinHash, makeExpiresAtTimestamp(now)));
            tx.update(roomRef, { memberCount: nextCount, updatedAt: now });
            sessionUsageCounter.addWrites(2);
          });
        },
        touchHeartbeat: async () => {
          this.lastPoseSentAt = now;
          await updateDoc(peerRef, { lastSeenAt: Timestamp.fromMillis(now) });
          sessionUsageCounter.addWrites(1);
        },
      });
      this.clearSurfaceError();
    } catch (err) {
      this.reportSyncError(err, OperationType.WRITE, peerPath, 'Presence restore failed');
    }
  }

  private attachUnloadCleanup(): void {
    if (typeof window === 'undefined') return;
    this.pageHideHandler = () => {
      if (!this.hasJoinedMemberDoc) return;
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      void deleteDoc(peerRef)
        .then(() => sessionUsageCounter.addWrites(1))
        .catch((err) => {
          this.logFirestoreFailure(err, OperationType.DELETE, peerPath);
        });
    };
    window.addEventListener('pagehide', this.pageHideHandler);
    if (typeof document !== 'undefined') {
      this.visibilityChangeHandler = () => {
        if (document.visibilityState === 'visible') {
          void this.ensurePresenceOnReturn();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityChangeHandler);
    }
  }

  sendPose(pose: RoomPosePayload, force = false): void {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc || this.quotaHalted) return;
    if (!force && posesEquivalent(this.lastCommittedPose, pose)) return;

    const minIntervalMs = getEffectivePoseThrottleMs(this.rawPeers.length);
    const now = Date.now();
    if (!force && now - this.lastPoseSentAt < minIntervalMs) {
      this.pendingPose = pose;
      if (this.poseFlushTimer === null && typeof window !== 'undefined') {
        const waitMs = Math.max(50, minIntervalMs - (now - this.lastPoseSentAt));
        this.poseFlushTimer = window.setTimeout(() => {
          this.poseFlushTimer = null;
          if (this.pendingPose && !this.closed && !this.quotaHalted) {
            const next = this.pendingPose;
            this.pendingPose = null;
            this.commitPose(next);
          }
        }, waitMs);
      }
      return;
    }

    this.pendingPose = null;
    this.commitPose(pose);
  }

  private commitPose(pose: RoomPosePayload): void {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc || this.quotaHalted) return;
    const now = Date.now();
    this.lastPoseSentAt = now;
    this.lastCommittedPose = pose;

    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);

    const patch: Record<string, unknown> = {
      tier: sanitizeText(pose.tier, 32) || 'solar',
      targetLabel: sanitizeText(pose.targetLabel, 64) || 'Solar System',
      shipActive: Boolean(pose.shipActive),
      shipHull: sanitizeHull(pose.shipHull),
      shipBoosting: Boolean(pose.shipBoosting),
      lastSeenAt: Timestamp.fromMillis(now),
    };

    const exo = sanitizeText(pose.exoplanetName, 64);
    if (exo) {
      patch.exoplanetName = exo;
      patch.exoplanetMode = pose.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    } else {
      patch.exoplanetName = deleteField();
      patch.exoplanetMode = deleteField();
    }

    const camPos = sanitizeVec3(pose.cameraPos);
    if (camPos) {
      patch.camX = camPos[0];
      patch.camY = camPos[1];
      patch.camZ = camPos[2];
    }
    const camTarget = sanitizeVec3(pose.cameraTarget);
    if (camTarget) {
      patch.targetX = camTarget[0];
      patch.targetY = camTarget[1];
      patch.targetZ = camTarget[2];
    }

    void updateDoc(peerRef, patch)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Position sync failed');
      });
  }

  rename(callsign: string): void {
    const clean = normalizeDisplayName(callsign, CALLSIGN_MAX_LENGTH);
    if (!clean || this.closed || !this.hasJoinedMemberDoc || this.quotaHalted) return;
    this.callsign = clean;
    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
    void updateDoc(peerRef, { callsign: clean, lastSeenAt: Timestamp.fromMillis(Date.now()) })
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Unable to update callsign');
      });
  }

  // Branch E1: Tour claim ONLY touches leaderPeerId and presenterLocked (NEVER hostUid)
  claimTour(active: boolean): void {
    if (this.closed || !this.connected || this.quotaHalted) return;
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    const nextLeader = active ? this.uid : 'none';
    const patch: Record<string, unknown> = {
      leaderPeerId: nextLeader,
      updatedAt: Date.now(),
    };
    if (!active) {
      patch.presenterLocked = false;
    }
    void updateDoc(roomRef, patch)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to update tour leader');
      });
  }

  addWaypoint(input: {
    title: string;
    note: string;
    tier: string;
    targetId: string | null;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
  }): void {
    if (this.closed || !this.connected || this.quotaHalted) return;
    const title = sanitizeText(input.title, 64);
    if (!title) return;
    const id = makeEventId();
    const now = Date.now();
    const wpPath = `rooms/${this.roomCode}/waypoints/${id}`;
    const wpRef = doc(db, 'rooms', this.roomCode, 'waypoints', id);
    const payload: Record<string, unknown> = {
      authorUid: this.uid,
      authorName: sanitizeDisplayNameOrFallback(
        this.callbacks.getCallsign() || this.callsign,
        CALLSIGN_MAX_LENGTH,
        'Explorer'
      ),
      title,
      tier: sanitizeText(input.tier, 32) || 'solar',
      createdAt: now,
      expiresAt: makeExpiresAtTimestamp(now),
    };
    const note = sanitizeText(input.note, 140);
    if (note) payload.note = note;
    const targetId = sanitizeText(input.targetId, 64);
    if (targetId) payload.targetId = targetId;
    const exo = sanitizeText(input.exoplanetName, 64);
    if (exo) {
      payload.exoplanetName = exo;
      payload.exoplanetMode = input.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    }

    void setDoc(wpRef, payload)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.CREATE, wpPath, 'Unable to pin waypoint');
      });
  }

  removeWaypoint(id: string): void {
    const cleanId = sanitizeText(id, 64);
    if (!cleanId || this.closed || !this.connected || this.quotaHalted) return;
    const wpPath = `rooms/${this.roomCode}/waypoints/${cleanId}`;
    const wpRef = doc(db, 'rooms', this.roomCode, 'waypoints', cleanId);
    void deleteDoc(wpRef)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.DELETE, wpPath, 'Unable to remove waypoint');
      });
  }

  sendChat(text: string): void {
    if (this.closed || !this.connected || this.quotaHalted) return;
    const clean = sanitizeText(text, 280);
    if (!clean) return;
    const id = makeEventId();
    const now = Date.now();
    const msgPath = `rooms/${this.roomCode}/messages/${id}`;
    const msgRef = doc(db, 'rooms', this.roomCode, 'messages', id);
    void setDoc(msgRef, {
      authorUid: this.uid,
      authorName: sanitizeDisplayNameOrFallback(
        this.callbacks.getCallsign() || this.callsign,
        CALLSIGN_MAX_LENGTH,
        'Explorer'
      ),
      color: this.color,
      text: clean,
      createdAt: now,
      expiresAt: makeExpiresAtTimestamp(now),
    })
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.CREATE, msgPath, 'Unable to send chat message');
      });
  }

  sendPlanetariumState(
    patch: Partial<Omit<PlanetariumSyncState, 'updatedAt' | 'updatedBy'>>
  ): void {
    if (this.closed || !this.connected || this.quotaHalted) return;
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    const updatePayload: Record<string, unknown> = {
      leaderPeerId: this.uid,
      updatedAt: Date.now(),
    };
    if (typeof patch.presenterLocked === 'boolean') {
      updatePayload.presenterLocked = patch.presenterLocked;
    }
    if (typeof patch.simJd === 'number' && Number.isFinite(patch.simJd)) {
      updatePayload.simJd = patch.simJd;
    }
    if (typeof patch.speedDaysPerSec === 'number' && Number.isFinite(patch.speedDaysPerSec)) {
      updatePayload.speedDaysPerSec = Math.max(-10000, Math.min(10000, patch.speedDaysPerSec));
    }
    if (typeof patch.isPlaying === 'boolean') {
      updatePayload.isPlaying = patch.isPlaying;
    }
    if (typeof patch.viewMode === 'string') {
      const vm = sanitizeText(patch.viewMode, 32);
      if (vm) updatePayload.viewMode = vm;
    }
    if (patch.selectedId === null) {
      updatePayload.selectedId = deleteField();
    } else if (typeof patch.selectedId === 'string') {
      const sid = sanitizeText(patch.selectedId, 64);
      updatePayload.selectedId = sid ? sid : deleteField();
    }

    void updateDoc(roomRef, updatePayload)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to sync planetarium clock');
      });
  }

  sendLaserPointer(input: {
    active: boolean;
    origin?: [number, number, number] | null;
    target?: [number, number, number] | null;
    label?: string;
  }): void {
    if (this.closed || !this.connected || this.quotaHalted) return;
    const now = Date.now();
    if (input.active && now - this.lastLaserSentAt < 250) return;
    this.lastLaserSentAt = now;

    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    if (!input.active) {
      void updateDoc(roomRef, {
        laserActive: false,
        laserLabel: '',
        updatedAt: now,
      })
        .then(() => sessionUsageCounter.addWrites(1))
        .catch((err) => {
          this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to clear laser pointer');
        });
      return;
    }

    const patch: Record<string, unknown> = {
      laserActive: true,
      laserLabel: sanitizeText(input.label ?? '', 64),
      laserColor: this.color,
      updatedAt: now,
    };
    const orig = sanitizeVec3(input.origin);
    if (orig) {
      patch.laserOriginX = orig[0];
      patch.laserOriginY = orig[1];
      patch.laserOriginZ = orig[2];
    }
    const tgt = sanitizeVec3(input.target);
    if (tgt) {
      patch.laserTargetX = tgt[0];
      patch.laserTargetY = tgt[1];
      patch.laserTargetZ = tgt[2];
    }

    void updateDoc(roomRef, patch)
      .then(() => {
        sessionUsageCounter.addWrites(1);
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to sync laser pointer');
      });
  }

  private async leaveTransactionBestEffort(): Promise<void> {
    const code = this.roomCode;
    const uid = this.uid;
    const roomRef = doc(db, 'rooms', code);
    const peerRef = doc(db, 'rooms', code, 'peers', uid);
    try {
      await runTransaction(db, async (tx) => {
        const [roomSnap, peerSnap] = await Promise.all([tx.get(roomRef), tx.get(peerRef)]);
        sessionUsageCounter.addReads(2);
        if (!peerSnap.exists()) return;
        tx.delete(peerRef);
        sessionUsageCounter.addWrites(1);
        if (roomSnap.exists()) {
          const d = roomSnap.data() as Record<string, unknown>;
          const prev = Math.max(0, Math.round(toFiniteNumber(d.memberCount) ?? 1));
          tx.update(roomRef, {
            memberCount: Math.max(0, prev - 1),
            updatedAt: Date.now(),
          });
          sessionUsageCounter.addWrites(1);
        }
      });
    } catch (err) {
      this.logFirestoreFailure(err, OperationType.DELETE, `rooms/${code}/peers/${uid}`);
    }
  }

  close(): void {
    void this.closeAsync();
  }

  async closeAsync(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;

    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.indexHeartbeatTimer !== null) {
      clearInterval(this.indexHeartbeatTimer);
      this.indexHeartbeatTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
    }
    if (this.staleCheckTimer !== null) {
      clearTimeout(this.staleCheckTimer);
      this.staleCheckTimer = null;
    }
    if (this.pageHideHandler && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
    if (this.visibilityChangeHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe error
      }
    }
    this.unsubs = [];

    if (!this.hasJoinedMemberDoc || auth.currentUser?.uid !== this.uid) return;
    this.hasJoinedMemberDoc = false;

    const code = this.roomCode;
    const uid = this.uid;
    const isHost = this.hostUid === uid;

    if (!isHost) {
      await this.leaveTransactionBestEffort();
      return;
    }

    // Host leaving: query peers outside transaction to find oldest active peer
    let nextHostPeer: { id: string; callsign: string } | null = null;
    try {
      const peersSnap = await getDocsFromServer(
        query(collection(db, 'rooms', code, 'peers'), orderBy('joinedAt', 'asc'), limit(16))
      );
      sessionUsageCounter.addReads(Math.max(1, peersSnap.size));
      const now = Date.now();
      for (const docSnap of peersSnap.docs) {
        if (docSnap.id === uid) continue;
        const data = docSnap.data() as Record<string, unknown>;
        const lastSeen = toEpochMs(data.lastSeenAt) ?? toEpochMs(data.joinedAt) ?? 0;
        if (!isPeerStale(lastSeen, now)) {
          nextHostPeer = {
            id: docSnap.id,
            callsign: sanitizeDisplayNameOrFallback(data.callsign, CALLSIGN_MAX_LENGTH, 'Explorer'),
          };
          break;
        }
      }
    } catch (err) {
      this.logFirestoreFailure(err, OperationType.LIST, `rooms/${code}/peers`);
    }

    if (nextHostPeer) {
      const candidate = nextHostPeer;
      try {
        await runTransaction(db, async (tx) => {
          const roomRef = doc(db, 'rooms', code);
          const nextPeerRef = doc(db, 'rooms', code, 'peers', candidate.id);
          const selfPeerRef = doc(db, 'rooms', code, 'peers', uid);
          const publicRef = doc(db, 'publicRooms', code);
          const [roomSnap, nextPeerSnap, publicSnap] = await Promise.all([
            tx.get(roomRef),
            tx.get(nextPeerRef),
            this.isPublic ? tx.get(publicRef) : Promise.resolve(null),
          ]);
          sessionUsageCounter.addReads(this.isPublic ? 3 : 2);
          if (!roomSnap.exists()) return;

          const d = roomSnap.data() as Record<string, unknown>;
          const prevCount = Math.max(1, Math.round(toFiniteNumber(d.memberCount) ?? 1));
          const now = Date.now();
          if (nextPeerSnap.exists()) {
            tx.update(roomRef, {
              hostUid: candidate.id,
              leaderPeerId: d.leaderPeerId === uid ? 'none' : d.leaderPeerId ?? 'none',
              presenterLocked: d.leaderPeerId === uid ? false : Boolean(d.presenterLocked),
              memberCount: Math.max(0, prevCount - 1),
              updatedAt: now,
            });
            if (publicSnap && publicSnap.exists()) {
              tx.update(publicRef, {
                hostUid: candidate.id,
                hostCallsign: candidate.callsign,
                memberCount: Math.max(0, prevCount - 1),
                updatedAt: serverTimestamp(),
                expiresAt: makeExpiresAtTimestamp(now),
              });
              sessionUsageCounter.addWrites(1);
            }
          }
          tx.delete(selfPeerRef);
          sessionUsageCounter.addWrites(2);
        });
        await deleteDoc(doc(db, 'userRooms', uid));
        sessionUsageCounter.addWrites(1);
      } catch (err) {
        this.logFirestoreFailure(err, OperationType.UPDATE, `rooms/${code}`);
      }
      return;
    }

    // Last explorer leaving: close the room and remove lock/index/pointer
    await cleanupRoomContentsBestEffort(code, uid);
    try {
      await deleteDoc(doc(db, 'userRooms', uid));
      sessionUsageCounter.addWrites(1);
    } catch (err) {
      this.logFirestoreFailure(err, OperationType.DELETE, `userRooms/${uid}`);
    }
  }
}
