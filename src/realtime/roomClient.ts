import type { FirestoreRoomSession } from './firestoreRooms';
import {
  CALLSIGN_MAX_LENGTH,
  clampMaxPlayers,
  normalizeDisplayName,
  ROOM_NAME_MAX_LENGTH,
} from './firestoreSyncUtils';

export interface RoomPeer {
  id: string;
  callsign: string;
  color: string;
  tier: string;
  targetLabel: string;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  cameraPos: [number, number, number] | null;
  cameraTarget: [number, number, number] | null;
  shipActive?: boolean;
  shipHull?: string;
  shipBoosting?: boolean;
  joinedAt: number;
}

export interface RoomWaypoint {
  id: string;
  author: string;
  color: string;
  title: string;
  note: string;
  tier: string;
  targetId: string | null;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  createdAt: number;
}

export interface RoomChatMessage {
  id: string;
  author: string;
  color: string;
  text: string;
  createdAt: number;
}

export interface RoomAuthUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
}

export interface PublicRoomSummary {
  roomCode: string;
  roomName: string;
  hostUid: string;
  hostCallsign: string;
  isPublic: boolean;
  passcodeProtected: boolean;
  memberCount: number;
  maxPlayers: number;
  updatedAt: number;
}

export interface CreateRoomOptions {
  roomCode?: string;
  roomName?: string;
  isPublic?: boolean;
  maxPlayers?: number;
  callsign: string;
  passcode?: string;
}

export type RoomConnectionStatus =
  | 'disconnected'
  | 'creating'
  | 'joining'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'not_found'
  | 'error';

export type RoomErrorKind =
  | 'not_found'
  | 'room_full'
  | 'code_unavailable'
  | 'active_room_exists'
  | 'wrong_passcode'
  | 'quota'
  | 'timeout'
  | 'auth'
  | 'permission'
  | 'unavailable'
  | 'invalid_input'
  | null;

export type RoomDiagnosticState =
  | 'ok'
  | 'checking'
  | 'serverless_firestore'
  | 'auth_required'
  | 'serverless_no_ws'
  | 'unreachable'
  | null;

export type RoomTransportKind = 'websocket' | 'firestore' | null;

export interface RoomPosePayload {
  tier: string;
  targetLabel: string;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  cameraPos: [number, number, number] | null;
  cameraTarget: [number, number, number] | null;
  shipActive?: boolean;
  shipHull?: string;
  shipBoosting?: boolean;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function makeEventId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().slice(0, 16);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface PlanetariumSyncState {
  presenterLocked: boolean;
  simJd: number | null;
  speedDaysPerSec: number | null;
  isPlaying: boolean | null;
  viewMode: string | null;
  selectedId: string | null;
  updatedAt: number;
  updatedBy: string | null;
}

export interface PlanetariumLaserState {
  active: boolean;
  origin: [number, number, number] | null;
  target: [number, number, number] | null;
  label: string;
  color: string;
  authorId: string | null;
  authorName: string;
  updatedAt: number;
}

export const DEFAULT_PLANETARIUM_STATE: PlanetariumSyncState = {
  presenterLocked: false,
  simJd: null,
  speedDaysPerSec: null,
  isPlaying: null,
  viewMode: null,
  selectedId: null,
  updatedAt: 0,
  updatedBy: null,
};

export const DEFAULT_LASER_STATE: PlanetariumLaserState = {
  active: false,
  origin: null,
  target: null,
  label: '',
  color: '#38bdf8',
  authorId: null,
  authorName: '',
  updatedAt: 0,
};

/**
 * Velocity-aware extrapolation of a synced Julian Date so guest planets advance
 * smoothly between host sync packets without visible stutter-stepping.
 */
export function extrapolateSyncedJd(
  state: PlanetariumSyncState,
  nowMs = Date.now()
): number | null {
  if (state.simJd === null || !Number.isFinite(state.simJd)) return null;
  if (!state.isPlaying || state.speedDaysPerSec === null || !Number.isFinite(state.speedDaysPerSec)) {
    return state.simJd;
  }
  const elapsedSec = Math.max(0, Math.min(30, (nowMs - state.updatedAt) / 1000));
  return state.simJd + state.speedDaysPerSec * elapsedSec;
}

function isValidOriginInput(raw: string): boolean {
  if (!raw || /\s|@/.test(raw)) return false;
  const candidate = /^(ws|wss|http|https):\/\//i.test(raw) ? raw : `wss://${raw}`;
  try {
    const parsed = new URL(candidate);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function getConfiguredWsOrigin(): string | undefined {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const val = import.meta.env.VITE_WS_ORIGIN?.trim();
    return val && isValidOriginInput(val) ? val : undefined;
  }
  return undefined;
}

/**
 * Resolves the WebSocket origin from optional VITE_WS_ORIGIN (normalizing http->ws, https->wss)
 * or falls back to the current window.location.host.
 */
export function resolveRoomWsOrigin(configuredOrigin?: string): string {
  const raw = (configuredOrigin ?? '').trim().replace(/\/+$/, '');
  if (raw && isValidOriginInput(raw)) {
    if (raw.startsWith('ws://') || raw.startsWith('wss://')) return raw;
    if (raw.startsWith('https://')) return `wss://${raw.slice('https://'.length)}`;
    if (raw.startsWith('http://')) return `ws://${raw.slice('http://'.length)}`;
    return `wss://${raw}`;
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }
  return 'ws://localhost:3000';
}

export function isServerlessHost(hostname?: string): boolean {
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location?.hostname || '' : '')
  ).toLowerCase();
  if (!host) return false;
  return (
    host.endsWith('.vercel.app') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.pages.dev')
  );
}

/**
 * Extracts a clean 4-10 char room code from either a direct code (e.g. "xk92mp")
 * or a pasted invite URL (e.g. "https://app.vercel.app/?room=XK92MP").
 */
export function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /[?&]room=/i.test(trimmed) || /^room=/i.test(trimmed)) {
    const match = trimmed.match(/(?:^|[?&])room=([a-zA-Z0-9]+)/i);
    if (match?.[1]) {
      return match[1].toUpperCase().slice(0, 10);
    }
    return '';
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export interface RoomSnapshot {
  status: RoomConnectionStatus;
  pendingIntent: 'create' | 'join' | null;
  transport: RoomTransportKind;
  diagnostic: RoomDiagnosticState;
  error: string | null;
  errorKind: RoomErrorKind;
  authReady: boolean;
  authUser: RoomAuthUser | null;
  hasPendingGoogleLink: boolean;
  guestAuthDisabled: boolean;
  quotaHalted: boolean;
  passcodeProtected: boolean;
  passcodeRequired: boolean;
  roomCode: string | null;
  roomName: string | null;
  isPublic: boolean;
  maxPlayers: number;
  memberCount: number;
  hostUid: string | null;
  activeExistingRoomCode: string | null;
  selfId: string | null;
  leaderId: string | null;
  peers: RoomPeer[];
  waypoints: RoomWaypoint[];
  messages: RoomChatMessage[];
  planetarium: PlanetariumSyncState;
  laser: PlanetariumLaserState;
}

type Listener = (snap: RoomSnapshot) => void;

type MinimalUser = {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
  isAnonymous?: boolean;
};

export interface RoomAuthFirebaseModule {
  auth: {
    currentUser: MinimalUser | null;
    authStateReady?: () => Promise<void>;
  };
  googleProvider: unknown;
  GoogleAuthProvider?: {
    credentialFromError?: (err: unknown) => unknown;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onAuthStateChanged: (auth: any, cb: (user: any) => void) => () => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInAnonymously: (auth: any) => Promise<{ user: MinimalUser | null }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInWithPopup: (auth: any, provider: any) => Promise<{ user: MinimalUser | null }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  linkWithPopup?: (user: any, provider: any) => Promise<{ user: MinimalUser | null }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInWithCredential?: (auth: any, credential: any) => Promise<{ user: MinimalUser | null }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signOut?: (auth: any) => Promise<void>;
}

export interface ExplorationRoomClientOptions {
  firebaseLoader?: () => Promise<RoomAuthFirebaseModule>;
}

function toAuthUser(user: MinimalUser | null): RoomAuthUser | null {
  if (!user?.uid) return null;
  return {
    uid: user.uid,
    displayName: user.displayName ?? null,
    email: user.email ?? null,
    photoURL: user.photoURL ?? null,
    isAnonymous: Boolean(user.isAnonymous),
  };
}

interface PendingIntentState {
  mode: 'create' | 'join';
  code: string;
  allowExplicitCode: boolean;
  roomName: string;
  isPublic: boolean;
  maxPlayers: number;
  callsign: string;
  passcode: string;
}

export class ExplorationRoomClient {
  private ws: WebSocket | null = null;
  private firestoreSession: FirestoreRoomSession | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private shouldReconnect = false;
  private desiredCode: string | null = null;
  private desiredCallsign = '';
  private desiredPasscode = '';
  private lastIntent: PendingIntentState | null = null;
  private pendingGoogleCredential: unknown = null;
  private lastPoseSentAt = 0;
  private lastLaserSentAt = 0;
  private pendingPose: RoomPosePayload | null = null;
  private poseFlushTimer: number | null = null;
  private authUnsub: (() => void) | null = null;
  private joinSeq = 0;
  private customFirebaseLoader?: () => Promise<RoomAuthFirebaseModule>;

  constructor(options?: ExplorationRoomClientOptions) {
    this.customFirebaseLoader = options?.firebaseLoader;
  }

  private state: RoomSnapshot = {
    status: 'disconnected',
    pendingIntent: null,
    transport: null,
    diagnostic: null,
    error: null,
    errorKind: null,
    authReady: false,
    authUser: null,
    hasPendingGoogleLink: false,
    guestAuthDisabled: false,
    quotaHalted: false,
    passcodeProtected: false,
    passcodeRequired: false,
    roomCode: null,
    roomName: null,
    isPublic: false,
    maxPlayers: 8,
    memberCount: 0,
    hostUid: null,
    activeExistingRoomCode: null,
    selfId: null,
    leaderId: null,
    peers: [],
    waypoints: [],
    messages: [],
    planetarium: { ...DEFAULT_PLANETARIUM_STATE },
    laser: { ...DEFAULT_LASER_STATE },
  };

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): RoomSnapshot {
    return this.state;
  }

  private emit(patch: Partial<RoomSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) {
      l(this.state);
    }
  }

  private async getFirebaseModule(): Promise<RoomAuthFirebaseModule> {
    if (this.customFirebaseLoader) {
      return this.customFirebaseLoader();
    }
    return import('../firebase') as unknown as Promise<RoomAuthFirebaseModule>;
  }

  private async waitForAuthUser(fb: RoomAuthFirebaseModule): Promise<MinimalUser | null> {
    if (fb.auth.currentUser) return fb.auth.currentUser;
    if (typeof fb.auth.authStateReady === 'function') {
      try {
        await Promise.race([
          fb.auth.authStateReady(),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]);
        return fb.auth.currentUser;
      } catch {
        return fb.auth.currentUser;
      }
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(fb.auth.currentUser);
        }
      }, 1500);
      const unsub = fb.onAuthStateChanged(fb.auth, (user) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(user);
        }
      });
    });
  }

  private async ensureAuthListener(fb?: RoomAuthFirebaseModule): Promise<void> {
    if (this.authUnsub) return;
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return;
    const mod = fb ?? (await this.getFirebaseModule());
    this.authUnsub = mod.onAuthStateChanged(mod.auth, (user) => {
      const authUser = toAuthUser(user);
      if (authUser) {
        this.emit({
          authReady: true,
          authUser,
          diagnostic:
            this.state.diagnostic === 'auth_required' || this.state.diagnostic === null
              ? 'serverless_firestore'
              : this.state.diagnostic,
          guestAuthDisabled: false,
        });
      } else {
        if (this.firestoreSession) {
          this.firestoreSession.close();
          this.firestoreSession = null;
          this.emit({
            status: 'disconnected',
            pendingIntent: null,
            transport: null,
            diagnostic: 'auth_required',
            authReady: true,
            authUser: null,
            roomCode: null,
            roomName: null,
            hostUid: null,
            selfId: null,
            leaderId: null,
            memberCount: 0,
            peers: [],
            waypoints: [],
            messages: [],
            planetarium: { ...DEFAULT_PLANETARIUM_STATE },
            laser: { ...DEFAULT_LASER_STATE },
          });
        } else {
          this.emit({
            authReady: true,
            authUser: null,
            diagnostic:
              this.state.diagnostic === 'serverless_firestore'
                ? 'auth_required'
                : this.state.diagnostic,
          });
        }
      }
    });
  }

  async signInAsGuest(): Promise<boolean> {
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return false;
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      this.pendingGoogleCredential = null;
      this.emit({ error: null, errorKind: null, guestAuthDisabled: false, hasPendingGoogleLink: false });
      const cred = await fb.signInAnonymously(fb.auth);
      if (cred.user) {
        this.emit({
          authReady: true,
          authUser: toAuthUser(cred.user),
          diagnostic: 'serverless_firestore',
          error: null,
          errorKind: null,
          guestAuthDisabled: false,
        });
        return true;
      }
      return false;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        this.emit({
          guestAuthDisabled: true,
          errorKind: 'auth',
          error:
            'Guest sign-in (Anonymous) is not enabled in Firebase Console (Authentication → Sign-in method → Anonymous). You can sign in with Google above instead.',
        });
        return false;
      }
      this.emit({
        errorKind: 'auth',
        error: err instanceof Error ? err.message : 'Unable to start guest session.',
      });
      return false;
    }
  }

  async signInWithGoogle(): Promise<boolean> {
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return false;
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      this.pendingGoogleCredential = null;
      this.emit({ error: null, errorKind: null, hasPendingGoogleLink: false });
      const cred = await fb.signInWithPopup(fb.auth, fb.googleProvider);
      if (cred.user) {
        this.emit({
          authReady: true,
          authUser: toAuthUser(cred.user),
          diagnostic: 'serverless_firestore',
          error: null,
          errorKind: null,
          guestAuthDisabled: false,
        });
        return true;
      }
      return false;
    } catch (err) {
      return this.handleGoogleAuthError(err);
    }
  }

  /**
   * Upgrades an anonymous guest account to Google via linkWithPopup so the UID
   * (and room host ownership / bookmarks / tours) is preserved.
   * On auth/credential-already-in-use, captures the credential without opening a second popup.
   */
  async upgradeGuestToGoogle(): Promise<boolean> {
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return false;
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      const current = fb.auth.currentUser;
      if (!current) {
        return this.signInWithGoogle();
      }
      if (!fb.linkWithPopup) {
        return this.signInWithGoogle();
      }
      this.pendingGoogleCredential = null;
      this.emit({ error: null, errorKind: null, hasPendingGoogleLink: false });
      const cred = await fb.linkWithPopup(current, fb.googleProvider);
      if (cred.user) {
        this.emit({
          authReady: true,
          authUser: toAuthUser(cred.user),
          diagnostic: 'serverless_firestore',
          error: null,
          errorKind: null,
          hasPendingGoogleLink: false,
        });
        return true;
      }
      return false;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/credential-already-in-use') {
        const fb = await this.getFirebaseModule();
        const extracted = fb.GoogleAuthProvider?.credentialFromError?.(err) ?? null;
        this.pendingGoogleCredential = extracted;
        this.emit({
          hasPendingGoogleLink: Boolean(extracted),
          errorKind: 'auth',
          error:
            'That Google account is already linked to another Helios profile. Switch to it without a second popup (leaving any active room cleanly), or keep your Guest session.',
        });
        return false;
      }
      return this.handleGoogleAuthError(err);
    }
  }

  /**
   * Completes switching after auth/credential-already-in-use using the saved
   * credential (signInWithCredential — NO second popup, mobile-safe).
   */
  async completePendingCredentialSwitch(): Promise<boolean> {
    const credential = this.pendingGoogleCredential;
    if (!credential) return false;
    try {
      const fb = await this.getFirebaseModule();
      if (!fb.signInWithCredential) return false;
      await this.leaveAndAwait();
      const cred = await fb.signInWithCredential(fb.auth, credential);
      this.pendingGoogleCredential = null;
      if (cred.user) {
        this.emit({
          authReady: true,
          authUser: toAuthUser(cred.user),
          hasPendingGoogleLink: false,
          diagnostic: 'serverless_firestore',
          error: null,
          errorKind: null,
        });
        return true;
      }
      return false;
    } catch (err) {
      this.pendingGoogleCredential = null;
      this.emit({
        hasPendingGoogleLink: false,
        errorKind: 'auth',
        error: err instanceof Error ? err.message : 'Unable to switch to that Google account.',
      });
      return false;
    }
  }

  dismissPendingCredentialSwitch(): void {
    this.pendingGoogleCredential = null;
    this.emit({ hasPendingGoogleLink: false, error: null, errorKind: null });
  }

  async signOutAccount(): Promise<void> {
    this.pendingGoogleCredential = null;
    await this.leaveAndAwait();
    try {
      const fb = await this.getFirebaseModule();
      if (fb.signOut) {
        await fb.signOut(fb.auth);
      }
      this.emit({
        authReady: true,
        authUser: null,
        hasPendingGoogleLink: false,
        diagnostic: 'auth_required',
        error: null,
        errorKind: null,
      });
    } catch (err) {
      this.emit({
        errorKind: 'auth',
        error: err instanceof Error ? err.message : 'Unable to sign out.',
      });
    }
  }

  async switchGoogleAccount(): Promise<boolean> {
    this.pendingGoogleCredential = null;
    await this.leaveAndAwait();
    return this.signInWithGoogle();
  }

  private handleGoogleAuthError(err: unknown): boolean {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      // Clear any stale pending room intent; keep Account card and user draft intact.
      this.emit({ pendingIntent: null, error: null, errorKind: null });
      return false;
    }
    if (code === 'auth/unauthorized-domain') {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      this.emit({
        errorKind: 'auth',
        error: `Google sign-in is not yet authorized for "${host}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`,
      });
      return false;
    }
    if (code === 'auth/popup-blocked') {
      this.emit({
        errorKind: 'auth',
        error: 'Sign-in popup was blocked by your browser. Allow popups for this site or try Continue as Guest.',
      });
      return false;
    }
    if (code === 'auth/operation-not-allowed') {
      this.emit({
        errorKind: 'auth',
        error: 'Google sign-in is not enabled in Firebase Console (Authentication → Sign-in method → Google).',
      });
      return false;
    }
    this.emit({
      errorKind: 'auth',
      error: err instanceof Error ? err.message : 'Unable to sign in with Google.',
    });
    return false;
  }

  // Compatibility wrappers
  async signInAsGuestForServerlessRooms(): Promise<boolean> {
    return this.signInAsGuest();
  }

  async signInForServerlessRooms(): Promise<boolean> {
    return this.signInWithGoogle();
  }

  private async probeServerlessAuthState(): Promise<RoomDiagnosticState> {
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      const user = await this.waitForAuthUser(fb);
      const diag: RoomDiagnosticState = user ? 'serverless_firestore' : 'auth_required';
      this.emit({
        authReady: true,
        authUser: toAuthUser(user),
        diagnostic: diag,
      });
      return diag;
    } catch {
      this.emit({ authReady: true, diagnostic: 'serverless_no_ws' });
      return 'serverless_no_ws';
    }
  }

  async probeAvailability(): Promise<RoomDiagnosticState> {
    if (getConfiguredWsOrigin()) {
      this.emit({ diagnostic: 'ok' });
      return 'ok';
    }
    if (typeof window === 'undefined') return null;
    this.emit({ diagnostic: 'checking' });
    if (isServerlessHost()) {
      return this.probeServerlessAuthState();
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) {
        return this.probeServerlessAuthState();
      }
      const data = (await res.json()) as { wsAvailable?: boolean };
      if (data.wsAvailable === false) {
        return this.probeServerlessAuthState();
      }
      this.emit({ diagnostic: 'ok' });
      return 'ok';
    } catch {
      return this.probeServerlessAuthState();
    }
  }

  async listPublicRooms(): Promise<PublicRoomSummary[]> {
    const { listPublicRooms } = await import('./firestoreRooms');
    return listPublicRooms();
  }

  createRoom(options: CreateRoomOptions): void {
    const allowExplicitCode = Boolean(options.roomCode && options.roomCode.trim().length > 0);
    const cleanedCode = allowExplicitCode ? extractRoomCode(options.roomCode!) : generateRoomCode();
    if (allowExplicitCode && (cleanedCode.length < 4 || cleanedCode.length > 10)) {
      this.emit({
        status: 'error',
        errorKind: 'invalid_input',
        pendingIntent: null,
        error: 'Room code must be 4–10 letters or numbers.',
      });
      return;
    }
    const callsign = normalizeDisplayName(options.callsign, CALLSIGN_MAX_LENGTH) || 'Explorer';
    const roomName =
      normalizeDisplayName(options.roomName, ROOM_NAME_MAX_LENGTH) || `${callsign}'s Observatory`;
    const maxPlayers = clampMaxPlayers(options.maxPlayers ?? 8);
    const isPublic = Boolean(options.isPublic);
    const passcode = options.passcode?.trim().slice(0, 32) ?? '';

    this.leave(true);
    this.joinSeq += 1;
    this.desiredCode = cleanedCode;
    this.desiredCallsign = callsign;
    this.desiredPasscode = passcode;
    this.lastIntent = {
      mode: 'create',
      code: cleanedCode,
      allowExplicitCode,
      roomName,
      isPublic,
      maxPlayers,
      callsign,
      passcode,
    };
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    void this.openSocketPreflight(this.joinSeq, this.lastIntent);
  }

  async closeExistingRoomAndCreate(options: CreateRoomOptions): Promise<void> {
    const existingCode = this.state.activeExistingRoomCode;
    const uid = this.state.authUser?.uid;
    if (existingCode && uid) {
      try {
        const { closeExistingActiveRoom } = await import('./firestoreRooms');
        await closeExistingActiveRoom(existingCode, uid);
      } catch (err) {
        this.emit({
          status: 'error',
          errorKind: 'permission',
          error: err instanceof Error ? err.message : 'Unable to close existing room.',
        });
        return;
      }
    }
    this.emit({ activeExistingRoomCode: null, error: null, errorKind: null });
    this.createRoom(options);
  }

  joinRoom(rawCode: string, callsign: string, passcode?: string): void {
    const cleaned = extractRoomCode(rawCode);
    if (cleaned.length < 4 || cleaned.length > 10) {
      this.emit({
        status: 'error',
        errorKind: 'invalid_input',
        pendingIntent: null,
        error: 'Enter a 4–10 character room code (or paste a full invite link containing ?room=CODE).',
      });
      return;
    }
    const cleanCallsign = normalizeDisplayName(callsign, CALLSIGN_MAX_LENGTH) || 'Explorer';
    const cleanPasscode = passcode?.trim().slice(0, 32) ?? '';

    this.leave(true);
    this.joinSeq += 1;
    this.desiredCode = cleaned;
    this.desiredCallsign = cleanCallsign;
    this.desiredPasscode = cleanPasscode;
    this.lastIntent = {
      mode: 'join',
      code: cleaned,
      allowExplicitCode: true,
      roomName: '',
      isPublic: false,
      maxPlayers: 8,
      callsign: cleanCallsign,
      passcode: cleanPasscode,
    };
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    void this.openSocketPreflight(this.joinSeq, this.lastIntent);
  }

  // Compatible alias for existing callers
  join(rawCode: string, callsign: string, passcode?: string): void {
    this.joinRoom(rawCode, callsign, passcode);
  }

  cancelPending(): void {
    this.joinSeq += 1;
    this.shouldReconnect = false;
    this.desiredCode = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.firestoreSession) {
      this.firestoreSession.close();
      this.firestoreSession = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Cancelled');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.emit({
      status: 'disconnected',
      pendingIntent: null,
      transport: null,
      error: null,
      errorKind: null,
    });
  }

  retry(): void {
    const intent = this.lastIntent;
    if (!intent) {
      this.emit({ error: null, errorKind: null });
      return;
    }
    if (intent.mode === 'create') {
      this.createRoom({
        roomCode: intent.allowExplicitCode ? intent.code : undefined,
        roomName: intent.roomName,
        isPublic: intent.isPublic,
        maxPlayers: intent.maxPlayers,
        callsign: intent.callsign,
        passcode: intent.passcode,
      });
    } else {
      this.joinRoom(intent.code, intent.callsign, intent.passcode);
    }
  }

  private async openSocketPreflight(seq: number, intent: PendingIntentState): Promise<void> {
    if (!this.desiredCode || seq !== this.joinSeq) return;
    const configured = getConfiguredWsOrigin();
    if (!configured && typeof window !== 'undefined') {
      if (isServerlessHost()) {
        this.shouldReconnect = false;
        await this.startFirestoreSession(seq, intent);
        return;
      }
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (seq !== this.joinSeq || !this.desiredCode) return;
        if (!res.ok) {
          this.shouldReconnect = false;
          await this.startFirestoreSession(seq, intent);
          return;
        }
        const info = (await res.json()) as { wsAvailable?: boolean };
        if (info.wsAvailable === false) {
          this.shouldReconnect = false;
          await this.startFirestoreSession(seq, intent);
          return;
        }
      } catch {
        if (seq !== this.joinSeq || !this.desiredCode) return;
        this.shouldReconnect = false;
        await this.startFirestoreSession(seq, intent);
        return;
      }
    }
    if (seq !== this.joinSeq || !this.desiredCode) return;
    this.openSocket(false, intent);
  }

  private async startFirestoreSession(seq: number, intent: PendingIntentState): Promise<void> {
    const code = intent.code;
    if (!code || seq !== this.joinSeq) return;
    this.emit({
      status: intent.mode === 'create' ? 'creating' : 'joining',
      pendingIntent: intent.mode,
      transport: 'firestore',
      error: null,
      errorKind: null,
      roomCode: code,
    });
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      const user = await this.waitForAuthUser(fb);
      if (seq !== this.joinSeq || this.desiredCode !== code) return;

      if (!user) {
        this.emit({
          status: 'disconnected',
          pendingIntent: null,
          transport: 'firestore',
          diagnostic: 'auth_required',
          authReady: true,
          authUser: null,
          roomCode: null,
          errorKind: 'auth',
          error: 'Sign in with Google or continue as Guest above to create or join a shared room.',
        });
        return;
      }

      const effectiveCallsign =
        normalizeDisplayName(
          intent.callsign || user.displayName || 'Explorer',
          CALLSIGN_MAX_LENGTH
        ) || 'Explorer';
      this.desiredCallsign = effectiveCallsign;

      const { FirestoreRoomSession } = await import('./firestoreRooms');
      if (seq !== this.joinSeq || this.desiredCode !== code) return;

      const session = new FirestoreRoomSession(
        code,
        user.uid,
        effectiveCallsign,
        {
          onPatch: (patch) => {
            if (this.firestoreSession === session) {
              this.emit(patch);
            }
          },
          getCallsign: () => this.desiredCallsign || 'Explorer',
        },
        {
          mode: intent.mode,
          roomName: intent.roomName,
          isPublic: intent.isPublic,
          maxPlayers: intent.maxPlayers,
          passcode: intent.passcode,
          allowExplicitCode: intent.allowExplicitCode,
        }
      );
      this.firestoreSession = session;
      const initialPose = this.pendingPose;
      this.pendingPose = null;
      await session.start(initialPose);
    } catch (err) {
      if (seq !== this.joinSeq) return;
      this.emit({
        status: 'error',
        pendingIntent: null,
        diagnostic: 'serverless_no_ws',
        errorKind: 'unavailable',
        roomCode: null,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to initialize serverless multiplayer room.',
      });
    }
  }

  private openSocket(isRetry: boolean, intent: PendingIntentState): void {
    if (!this.desiredCode) return;
    const configured = getConfiguredWsOrigin();
    const wsOrigin = resolveRoomWsOrigin(configured);
    const params = new URLSearchParams({ room: this.desiredCode });
    if (this.desiredCallsign) params.set('name', this.desiredCallsign);
    const url = `${wsOrigin}/ws/rooms?${params.toString()}`;

    this.emit({
      status: isRetry ? 'reconnecting' : intent.mode === 'create' ? 'creating' : 'joining',
      pendingIntent: intent.mode,
      transport: 'websocket',
      error: null,
      errorKind: null,
      roomCode: this.desiredCode,
    });

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      let everOpened = false;

      ws.onopen = () => {
        everOpened = true;
        this.reconnectAttempt = 0;
        this.emit({ diagnostic: 'ok', transport: 'websocket', pendingIntent: null });
        if (this.pendingPose) {
          this.sendRaw({ type: 'peer:pose', ...this.pendingPose });
          this.pendingPose = null;
        }
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleServerMessage(msg);
      };

      ws.onerror = () => {
        if ((this.state.status === 'creating' || this.state.status === 'joining') && configured) {
          this.emit({
            diagnostic: 'unreachable',
            errorKind: 'unavailable',
            error: 'Unable to reach room server. Verify the WebSocket host is awake and reachable.',
          });
        }
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null;
        if (!everOpened && !configured && this.shouldReconnect && this.desiredCode) {
          this.shouldReconnect = false;
          void this.startFirestoreSession(this.joinSeq, intent);
          return;
        }
        if (!this.shouldReconnect) {
          this.emit({
            status: 'disconnected',
            pendingIntent: null,
            transport: null,
            roomCode: null,
            selfId: null,
            leaderId: null,
            peers: [],
            waypoints: [],
            messages: [],
            planetarium: { ...DEFAULT_PLANETARIUM_STATE },
            laser: { ...DEFAULT_LASER_STATE },
          });
          return;
        }
        if (ev.code === 1008 || ev.code === 1013) {
          this.shouldReconnect = false;
          this.emit({
            status: 'error',
            pendingIntent: null,
            error: ev.reason || 'Room connection declined.',
          });
          return;
        }
        if (this.reconnectAttempt >= 4) {
          this.shouldReconnect = false;
          this.emit({
            status: 'error',
            pendingIntent: null,
            diagnostic: 'unreachable',
            errorKind: 'unavailable',
            roomCode: null,
            error:
              'Room server unreachable after multiple attempts. Free hosts may take 30–60s to wake up—click Retry.',
          });
          return;
        }
        const delay = Math.min(8000, 900 * Math.pow(1.7, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.emit({ status: 'reconnecting' });
        this.reconnectTimer = window.setTimeout(() => this.openSocket(true, intent), delay);
      };
    } catch {
      if (!configured && this.desiredCode) {
        this.shouldReconnect = false;
        void this.startFirestoreSession(this.joinSeq, intent);
        return;
      }
      this.emit({
        status: 'error',
        pendingIntent: null,
        diagnostic: 'unreachable',
        errorKind: 'unavailable',
        error: 'WebSocket connection failed.',
      });
    }
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'room:init') {
      this.emit({
        status: 'connected',
        pendingIntent: null,
        transport: 'websocket',
        diagnostic: 'ok',
        error: null,
        errorKind: null,
        roomCode: String(msg.roomCode || this.desiredCode || ''),
        selfId: String(msg.selfId || ''),
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
        peers: Array.isArray(msg.peers) ? (msg.peers as RoomPeer[]) : [],
        waypoints: Array.isArray(msg.waypoints) ? (msg.waypoints as RoomWaypoint[]) : [],
        messages: Array.isArray(msg.messages) ? (msg.messages as RoomChatMessage[]) : [],
        planetarium: msg.planetarium
          ? (msg.planetarium as PlanetariumSyncState)
          : { ...DEFAULT_PLANETARIUM_STATE },
        laser: msg.laser ? (msg.laser as PlanetariumLaserState) : { ...DEFAULT_LASER_STATE },
      });
    } else if (type === 'peer:joined') {
      const peer = msg.peer as RoomPeer | undefined;
      if (!peer?.id) return;
      if (this.state.peers.some((p) => p.id === peer.id)) return;
      this.emit({ peers: [...this.state.peers, peer] });
    } else if (type === 'peer:updated') {
      const peerId = String(msg.peerId || '');
      const patch = msg.patch as Partial<RoomPeer> | undefined;
      if (!peerId || !patch) return;
      this.emit({
        peers: this.state.peers.map((p) => (p.id === peerId ? { ...p, ...patch } : p)),
      });
    } else if (type === 'peer:left') {
      const peerId = String(msg.peerId || '');
      this.emit({
        peers: this.state.peers.filter((p) => p.id !== peerId),
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
      });
    } else if (type === 'tour:leader') {
      this.emit({
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
      });
    } else if (type === 'waypoint:added') {
      const wp = msg.waypoint as RoomWaypoint | undefined;
      if (!wp?.id) return;
      if (this.state.waypoints.some((w) => w.id === wp.id)) return;
      this.emit({ waypoints: [wp, ...this.state.waypoints].slice(0, 40) });
    } else if (type === 'waypoint:removed') {
      const id = String(msg.id || '');
      this.emit({ waypoints: this.state.waypoints.filter((w) => w.id !== id) });
    } else if (type === 'chat:message') {
      const cm = msg.message as RoomChatMessage | undefined;
      if (!cm?.id) return;
      if (this.state.messages.some((m) => m.id === cm.id)) return;
      this.emit({ messages: [...this.state.messages, cm].slice(-80) });
    } else if (type === 'planetarium:state') {
      const ps = msg.planetarium as PlanetariumSyncState | undefined;
      if (!ps) return;
      this.emit({ planetarium: ps });
    } else if (type === 'planetarium:pointer') {
      const laser = msg.laser as PlanetariumLaserState | undefined;
      if (!laser) return;
      this.emit({ laser });
    }
  }

  private sendRaw(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendPose(pose: RoomPosePayload, force = false): void {
    if (!this.desiredCode) return;
    if (this.firestoreSession) {
      this.firestoreSession.sendPose(pose, force);
      return;
    }
    const now = performance.now();
    const minInterval = 80;
    if (!force && now - this.lastPoseSentAt < minInterval) {
      this.pendingPose = pose;
      if (this.poseFlushTimer === null) {
        this.poseFlushTimer = window.setTimeout(() => {
          this.poseFlushTimer = null;
          if (this.pendingPose) {
            const p = this.pendingPose;
            this.pendingPose = null;
            this.lastPoseSentAt = performance.now();
            this.sendRaw({ type: 'peer:pose', ...p });
          }
        }, minInterval - (now - this.lastPoseSentAt));
      }
      return;
    }
    this.pendingPose = null;
    this.lastPoseSentAt = now;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'peer:pose', ...pose });
    } else {
      this.pendingPose = pose;
    }
  }

  rename(callsign: string): void {
    const clean = normalizeDisplayName(callsign, CALLSIGN_MAX_LENGTH);
    if (!clean) return;
    this.desiredCallsign = clean;
    if (this.firestoreSession) {
      this.firestoreSession.rename(clean);
      return;
    }
    this.sendRaw({ type: 'peer:rename', callsign: clean });
  }

  claimTour(active: boolean): void {
    if (this.firestoreSession) {
      this.firestoreSession.claimTour(active);
      return;
    }
    this.sendRaw({ type: 'tour:claim', active });
  }

  addWaypoint(input: {
    title: string;
    note: string;
    tier: string;
    targetId: string | null;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
  }): void {
    if (this.firestoreSession) {
      this.firestoreSession.addWaypoint(input);
      return;
    }
    const id = makeEventId();
    this.sendRaw({ type: 'waypoint:add', id, ...input });
  }

  removeWaypoint(id: string): void {
    if (this.firestoreSession) {
      this.firestoreSession.removeWaypoint(id);
      return;
    }
    this.sendRaw({ type: 'waypoint:remove', id });
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 280);
    if (!clean) return;
    if (this.firestoreSession) {
      this.firestoreSession.sendChat(clean);
      return;
    }
    const id = makeEventId();
    this.sendRaw({ type: 'chat:send', id, text: clean });
  }

  sendPlanetariumState(
    patch: Partial<Omit<PlanetariumSyncState, 'updatedAt' | 'updatedBy'>>
  ): void {
    if (this.firestoreSession) {
      this.firestoreSession.sendPlanetariumState(patch);
      return;
    }
    this.sendRaw({ type: 'planetarium:sync', ...patch });
  }

  sendLaserPointer(input: {
    active: boolean;
    origin?: [number, number, number] | null;
    target?: [number, number, number] | null;
    label?: string;
  }): void {
    if (this.firestoreSession) {
      this.firestoreSession.sendLaserPointer(input);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (input.active && now - this.lastLaserSentAt < 60) return;
    this.lastLaserSentAt = now;
    this.sendRaw({
      type: 'planetarium:pointer',
      active: input.active,
      origin: input.active ? (input.origin ?? null) : null,
      target: input.active ? (input.target ?? null) : null,
      label: input.active ? (input.label ?? '') : '',
    });
  }

  async leaveAndAwait(): Promise<void> {
    this.joinSeq += 1;
    this.shouldReconnect = false;
    this.desiredCode = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
    }
    const fsSession = this.firestoreSession;
    this.firestoreSession = null;
    if (fsSession) {
      await fsSession.closeAsync();
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Left room');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.desiredPasscode = '';
    this.emit({
      status: 'disconnected',
      pendingIntent: null,
      transport: null,
      error: null,
      errorKind: null,
      passcodeProtected: false,
      passcodeRequired: false,
      roomCode: null,
      roomName: null,
      hostUid: null,
      memberCount: 0,
      selfId: null,
      leaderId: null,
      peers: [],
      waypoints: [],
      messages: [],
      planetarium: { ...DEFAULT_PLANETARIUM_STATE },
      laser: { ...DEFAULT_LASER_STATE },
    });
  }

  leave(silent = false): void {
    this.joinSeq += 1;
    this.shouldReconnect = false;
    this.desiredCode = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
    }
    if (this.firestoreSession) {
      this.firestoreSession.close();
      this.firestoreSession = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Left room');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    if (!silent) {
      this.desiredPasscode = '';
      this.emit({
        status: 'disconnected',
        pendingIntent: null,
        transport: null,
        error: null,
        errorKind: null,
        passcodeProtected: false,
        passcodeRequired: false,
        roomCode: null,
        roomName: null,
        hostUid: null,
        memberCount: 0,
        selfId: null,
        leaderId: null,
        peers: [],
        waypoints: [],
        messages: [],
        planetarium: { ...DEFAULT_PLANETARIUM_STATE },
        laser: { ...DEFAULT_LASER_STATE },
      });
    }
  }
}

export const explorationRoomClient = new ExplorationRoomClient();
