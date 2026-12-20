import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { RIGHT_DRAWER_MOTION } from '../utils/panelMotion';
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  Crown,
  Globe,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Navigation,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CreateRoomOptions,
  explorationRoomClient,
  extractRoomCode,
  PublicRoomSummary,
  RoomPeer,
  RoomSnapshot,
  RoomWaypoint,
} from '../realtime/roomClient';
import {
  CALLSIGN_MAX_LENGTH,
  clampMaxPlayers,
  ROOM_MAX_PLAYERS,
  ROOM_MIN_PLAYERS,
  ROOM_NAME_MAX_LENGTH,
} from '../realtime/firestoreSyncUtils';
import { SHIP_HULL_CATALOG } from '../three/playerSpaceship';

const HULL_LABEL_MAP = new Map(SHIP_HULL_CATALOG.map((h) => [h.id, h.label]));

interface TogetherDrawerProps {
  open: boolean;
  room: RoomSnapshot;
  followLeader: boolean;
  currentLocationLabel: string;
  onClose: () => void;
  onCreateRoom: (options: CreateRoomOptions) => void;
  onJoinRoom: (code: string, callsign: string, passcode?: string) => void;
  onLeaveRoom: () => void;
  onRename: (callsign: string) => void;
  onToggleLeadTour: (active: boolean) => void;
  onToggleFollowLeader: (follow: boolean) => void;
  onJumpToPeer: (peer: RoomPeer) => void;
  onPinWaypoint: (title: string, note: string) => void;
  onJumpToWaypoint: (wp: RoomWaypoint) => void;
  onRemoveWaypoint: (id: string) => void;
  onSendChat: (text: string) => void;
}

type LobbyTab = 'create' | 'join' | 'directory';
type DrawerTab = 'explorers' | 'waypoints' | 'chat';
type PendingHostAction = 'leave' | 'signout' | 'switch' | 'credential_switch' | null;

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const TogetherDrawer: React.FC<TogetherDrawerProps> = ({
  open,
  room,
  followLeader,
  currentLocationLabel,
  onClose,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onRename,
  onToggleLeadTour,
  onToggleFollowLeader,
  onJumpToPeer,
  onPinWaypoint,
  onJumpToWaypoint,
  onRemoveWaypoint,
  onSendChat,
}) => {
  const [callsignInput, setCallsignInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem('helios_callsign') || '';
    } catch {
      return '';
    }
  });
  const [lobbyTab, setLobbyTab] = useState<LobbyTab>('create');
  const [roomNameInput, setRoomNameInput] = useState('');
  const [isPublicRoom, setIsPublicRoom] = useState(true);
  const [maxPlayersInput, setMaxPlayersInput] = useState(8);
  const [createPasscode, setCreatePasscode] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');
  const [tab, setTab] = useState<DrawerTab>('explorers');
  const [copied, setCopied] = useState(false);
  const [wpTitle, setWpTitle] = useState('');
  const [wpNote, setWpNote] = useState('');
  const [chatText, setChatText] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [highlightAuthCard, setHighlightAuthCard] = useState(false);
  const [pendingHostAction, setPendingHostAction] = useState<PendingHostAction>(null);

  // Public rooms directory state
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [dirFetched, setDirFetched] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const authHighlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (tab === 'chat' && open) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [room.messages.length, tab, open]);

  useEffect(() => {
    if (open && room.status === 'disconnected' && room.diagnostic === null) {
      void explorationRoomClient.probeAvailability();
    }
  }, [open, room.status, room.diagnostic]);

  useEffect(() => {
    if (room.status === 'not_found') {
      setLobbyTab('join');
    }
  }, [room.status]);

  useEffect(() => {
    return () => {
      if (authHighlightTimerRef.current !== null) {
        window.clearTimeout(authHighlightTimerRef.current);
      }
    };
  }, []);

  const refreshDirectory = useCallback(async () => {
    if (!room.authUser && room.diagnostic !== 'ok') {
      setDirError('Sign in above to browse open rooms.');
      return;
    }
    setDirLoading(true);
    setDirError(null);
    try {
      const list = await explorationRoomClient.listPublicRooms();
      setPublicRooms(list);
      setDirFetched(true);
    } catch (err) {
      setDirError(
        err instanceof Error ? err.message : 'Unable to load open rooms. Check your connection and retry.'
      );
    } finally {
      setDirLoading(false);
    }
  }, [room.authUser, room.diagnostic]);

  useEffect(() => {
    if (open && lobbyTab === 'directory' && !dirFetched && !dirLoading && room.authUser) {
      void refreshDirectory();
    }
  }, [open, lobbyTab, dirFetched, dirLoading, room.authUser, refreshDirectory]);

  if (!open) return null;

  const isInRoom = room.status === 'connected' || room.status === 'reconnecting';
  const isBusyPending =
    room.status === 'creating' || room.status === 'joining' || room.status === 'connecting';
  const isHost = Boolean(isInRoom && room.selfId && room.hostUid === room.selfId);
  const isLeader = Boolean(room.selfId && room.leaderId === room.selfId);
  const leaderPeer = room.leaderId ? room.peers.find((p) => p.id === room.leaderId) ?? null : null;
  const remainingOtherPeers = room.peers.filter((p) => p.id !== room.selfId);
  const nextHostPeer = remainingOtherPeers[0] ?? null;
  const needsAuthForFirestore = room.diagnostic !== 'ok' && !room.authUser;

  const triggerAuthHighlight = () => {
    setHighlightAuthCard(true);
    if (authHighlightTimerRef.current !== null) {
      window.clearTimeout(authHighlightTimerRef.current);
    }
    authHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightAuthCard(false);
    }, 2400);
  };

  const persistCallsign = (val: string) => {
    setCallsignInput(val);
    try {
      window.localStorage.setItem('helios_callsign', val);
    } catch {
      // Ignore storage failures
    }
  };

  const buildCreateDraft = (explicitCode?: string): CreateRoomOptions => ({
    roomCode: explicitCode,
    roomName: roomNameInput.trim() || `${callsignInput.trim() || room.authUser?.displayName || 'Explorer'}'s Observatory`,
    isPublic: isPublicRoom,
    maxPlayers: clampMaxPlayers(maxPlayersInput),
    callsign: callsignInput.trim() || room.authUser?.displayName || 'Explorer',
    passcode: createPasscode.trim() || undefined,
  });

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (needsAuthForFirestore) {
      triggerAuthHighlight();
      return;
    }
    onCreateRoom(buildCreateDraft());
  };

  const handleCreateMissingCode = (code: string) => {
    if (needsAuthForFirestore) {
      triggerAuthHighlight();
      return;
    }
    onCreateRoom(buildCreateDraft(code));
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extractRoomCode(codeInput);
    if (cleaned.length < 4) return;
    if (needsAuthForFirestore) {
      triggerAuthHighlight();
      return;
    }
    onJoinRoom(cleaned, callsignInput, joinPasscode.trim() || undefined);
  };

  const handleUnlockJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCode = room.roomCode || extractRoomCode(codeInput);
    if (!targetCode || !joinPasscode.trim()) return;
    if (needsAuthForFirestore) {
      triggerAuthHighlight();
      return;
    }
    onJoinRoom(targetCode, callsignInput, joinPasscode.trim());
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      await explorationRoomClient.signInWithGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGuestSignIn = async () => {
    setAuthBusy(true);
    try {
      await explorationRoomClient.signInAsGuest();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUpgradeGuest = async () => {
    setAuthBusy(true);
    try {
      await explorationRoomClient.upgradeGuestToGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const executeHostOrAccountAction = async (action: PendingHostAction) => {
    setPendingHostAction(null);
    if (!action) return;
    if (action === 'leave') {
      onLeaveRoom();
      return;
    }
    setAuthBusy(true);
    try {
      if (action === 'signout') {
        await explorationRoomClient.signOutAccount();
      } else if (action === 'switch') {
        await explorationRoomClient.switchGoogleAccount();
      } else if (action === 'credential_switch') {
        await explorationRoomClient.completePendingCredentialSwitch();
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const requestAccountOrLeaveAction = (action: Exclude<PendingHostAction, null>) => {
    if (isHost && isInRoom) {
      setPendingHostAction(action);
      return;
    }
    void executeHostOrAccountAction(action);
  };

  const handleCopyInvite = async () => {
    if (!room.roomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', room.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = wpTitle.trim() || currentLocationLabel;
    onPinWaypoint(title, wpNote.trim());
    setWpTitle('');
    setWpNote('');
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText);
    setChatText('');
  };

  const statusLine =
    room.status === 'connected'
      ? `● Connected · ${room.memberCount || room.peers.length} / ${room.maxPlayers} explorers`
      : room.status === 'reconnecting'
        ? '▲ Reconnecting…'
        : room.status === 'creating'
          ? 'Creating room…'
          : room.status === 'joining'
            ? 'Checking room…'
            : room.status === 'not_found'
              ? `✖ Room ${room.roomCode || ''} not found`
              : 'Explore all 8 scales together in real time';

  return (
    <motion.aside
      {...RIGHT_DRAWER_MOTION}
      aria-label="Shared Exploration Session"
      className="fixed top-[66px] right-3 sm:right-5 bottom-4 w-[min(400px,calc(100vw-24px))] z-30 flex flex-col rounded-xl border border-white/10 bg-[#090E1A] text-slate-100 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Shared Session
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums truncate">
            {statusLine}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Shared Session"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Persistent Account Card — NEVER hidden after skip, popup close, sign out, or error */}
      <div
        className={`mx-4 mt-3 px-3 py-2.5 rounded-lg border transition-colors shrink-0 ${
          highlightAuthCard
            ? 'border-sky-400 bg-sky-400/10'
            : 'border-white/10 bg-white/[0.03]'
        }`}
      >
        {room.authUser ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {room.authUser.isAnonymous
                      ? 'Guest Explorer'
                      : room.authUser.displayName || room.authUser.email || 'Signed-in Explorer'}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {room.authUser.isAnonymous
                      ? 'Temporary session · Upgrade to save ownership & bookmarks'
                      : room.authUser.email || 'Google account'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {room.authUser.isAnonymous ? (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleUpgradeGuest()}
                    className="px-2 py-1 rounded border border-sky-400/40 bg-sky-400/15 hover:bg-sky-400/25 text-[10px] font-medium text-sky-200 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    Upgrade
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => requestAccountOrLeaveAction('switch')}
                    className="px-2 py-1 rounded border border-white/10 hover:bg-white/10 text-[10px] font-medium text-slate-300 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    Switch
                  </button>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => requestAccountOrLeaveAction('signout')}
                  className="px-2 py-1 rounded border border-white/10 hover:bg-rose-500/20 hover:border-rose-400/40 text-[10px] font-medium text-slate-300 hover:text-rose-200 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  Sign out
                </button>
              </div>
            </div>

            {room.hasPendingGoogleLink && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <p className="text-[10px] text-amber-200 leading-relaxed">
                  That Google account already has a profile. Switch now without opening another popup (leaves any active room cleanly) or keep Guest.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => requestAccountOrLeaveAction('credential_switch')}
                    className="flex-1 px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[10px] cursor-pointer disabled:opacity-50"
                  >
                    Switch to Existing Google Account
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => explorationRoomClient.dismissPendingCredentialSwitch()}
                    className="px-2.5 py-1 rounded border border-white/15 hover:bg-white/10 text-[10px] text-slate-200 cursor-pointer"
                  >
                    Keep Guest
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-medium text-slate-200">
                {highlightAuthCard ? 'Sign in required to create or join' : 'Account · Not signed in'}
              </div>
              {room.diagnostic === 'ok' && (
                <span className="text-[10px] text-emerald-300">WS hub ready</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleSignIn()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-[11px] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{authBusy ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
              <button
                type="button"
                disabled={authBusy || room.guestAuthDisabled}
                onClick={() => void handleGuestSignIn()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[11px] font-medium text-slate-100 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                <span>Guest</span>
              </button>
            </div>
            {room.guestAuthDisabled && (
              <p className="text-[10px] text-amber-200 leading-relaxed">
                Anonymous Guest auth is disabled in Firebase Console. Sign in with Google above.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Host Departure / Account Switch Confirmation */}
      {pendingHostAction && (
        <div
          role="dialog"
          aria-label="Confirm leaving hosted room"
          className="mx-4 mt-3 px-3 py-2.5 rounded-lg border border-amber-400/40 bg-amber-500/10 text-[11px] text-amber-100 space-y-2 shrink-0"
        >
          <p className="leading-relaxed">
            {nextHostPeer
              ? `You are the host of ${room.roomCode}. Proceeding will hand off host control to ${nextHostPeer.callsign}.`
              : `You are the last explorer in ${room.roomCode}. Proceeding will close and remove this room.`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void executeHostOrAccountAction(pendingHostAction)}
              className="px-3 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] cursor-pointer"
            >
              {nextHostPeer ? 'Hand Off & Continue' : 'Close Room & Continue'}
            </button>
            <button
              type="button"
              onClick={() => setPendingHostAction(null)}
              className="px-3 py-1 rounded border border-white/15 hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer"
            >
              Stay
            </button>
          </div>
        </div>
      )}

      {/* Live In-Flight Progress Bar with Cancel */}
      {isBusyPending && (
        <div className="mx-4 mt-3 px-3 py-2.5 rounded-lg border border-sky-400/35 bg-sky-400/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs text-sky-100">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {room.status === 'creating'
                ? 'Creating room…'
                : `Checking room ${room.roomCode || ''}…`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => explorationRoomClient.cancelPending()}
            className="px-2.5 py-1 rounded border border-white/20 bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Actionable Errors (excluding not_found which renders dedicated recovery card) */}
      {room.error && room.status !== 'not_found' && !room.hasPendingGoogleLink && (
        <div
          role="alert"
          className="mx-4 mt-3 px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-400/35 text-xs text-rose-100 space-y-2 shrink-0"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{room.error}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {room.errorKind === 'active_room_exists' && room.activeExistingRoomCode ? (
              <>
                <button
                  type="button"
                  onClick={() => onJoinRoom(room.activeExistingRoomCode!, callsignInput)}
                  className="px-2.5 py-1 rounded bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-[11px] cursor-pointer"
                >
                  Return to {room.activeExistingRoomCode}
                </button>
                <button
                  type="button"
                  onClick={() => void explorationRoomClient.closeExistingRoomAndCreate(buildCreateDraft())}
                  className="px-2.5 py-1 rounded border border-rose-300/40 bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-medium text-rose-50 cursor-pointer"
                >
                  Close Old &amp; Create New
                </button>
              </>
            ) : room.errorKind === 'room_full' ? (
              <>
                <button
                  type="button"
                  onClick={() => explorationRoomClient.retry()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-300/40 bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-medium text-rose-50 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLobbyTab('directory');
                    void refreshDirectory();
                  }}
                  className="px-2.5 py-1 rounded border border-white/15 bg-white/10 hover:bg-white/15 text-[11px] text-white cursor-pointer"
                >
                  Browse Open Rooms
                </button>
              </>
            ) : room.errorKind === 'code_unavailable' ? (
              <button
                type="button"
                onClick={() => onCreateRoom(buildCreateDraft())}
                className="px-2.5 py-1 rounded bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-[11px] cursor-pointer"
              >
                Create with Fresh Code
              </button>
            ) : (
              room.errorKind !== 'auth' && (
                <button
                  type="button"
                  onClick={() => explorationRoomClient.retry()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-300/40 bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-medium text-rose-50 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )
            )}
          </div>
        </div>
      )}

      {!isInRoom ? (
        <div className="flex-1 flex flex-col min-h-0 mt-3">
          {/* Lobby Segmented Tabs */}
          <div className="px-4 pb-2 border-b border-white/10 flex items-center gap-1 shrink-0">
            {(
              [
                { id: 'create', label: 'Create' },
                { id: 'join', label: 'Join' },
                { id: 'directory', label: 'Open Rooms' },
              ] as const
            ).map((item) => {
              const active = lobbyTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLobbyTab(item.id)}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sky-400/18 text-sky-100 border border-sky-400/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto helios-scroll p-4 space-y-4">
            {/* Shared Callsign Input across Create / Join */}
            {lobbyTab !== 'directory' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Your Callsign
                </label>
                <input
                  type="text"
                  maxLength={CALLSIGN_MAX_LENGTH}
                  value={callsignInput}
                  onChange={(e) => persistCallsign(e.target.value)}
                  placeholder="e.g. Cassini, Zoë, Nova"
                  className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
              </div>
            )}

            {lobbyTab === 'create' && (
              <form onSubmit={handleCreateSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Room Name <span className="text-slate-500">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={ROOM_NAME_MAX_LENGTH}
                    value={roomNameInput}
                    onChange={(e) => setRoomNameInput(e.target.value)}
                    placeholder={`${callsignInput.trim() || 'Explorer'}'s Observatory`}
                    className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                  />
                </div>

                {/* Visibility */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-slate-300">Visibility</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsPublicRoom(true)}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                        isPublicRoom
                          ? 'bg-sky-400/18 border-sky-400/45 text-sky-100'
                          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Public</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPublicRoom(false)}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                        !isPublicRoom
                          ? 'bg-sky-400/18 border-sky-400/45 text-sky-100'
                          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Unlisted (not secret)</span>
                    </button>
                  </div>
                  {!isPublicRoom && (
                    <p className="text-[10px] text-amber-200/85 leading-relaxed">
                      Unlisted (not secret): codes are 6 characters and can be guessed. A passcode gives casual access control.
                    </p>
                  )}
                </div>

                {/* Max Explorers */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="helios-max-players" className="font-medium text-slate-300">
                      Max Explorers
                    </label>
                    <span className="font-mono tabular-nums text-sky-300">
                      {maxPlayersInput} explorers
                    </span>
                  </div>
                  <input
                    id="helios-max-players"
                    type="range"
                    min={ROOM_MIN_PLAYERS}
                    max={ROOM_MAX_PLAYERS}
                    step={1}
                    value={maxPlayersInput}
                    onChange={(e) => setMaxPlayersInput(clampMaxPlayers(Number(e.target.value)))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>

                {/* Optional Passcode */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Casual Passcode <span className="text-slate-500">(Optional)</span>
                  </label>
                  <input
                    type="password"
                    maxLength={32}
                    value={createPasscode}
                    onChange={(e) => setCreatePasscode(e.target.value)}
                    placeholder="Leave blank for open entry"
                    className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                    Casual access control only—keeps casual visitors out, not strong cryptographic security.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isBusyPending || authBusy}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Users className="w-4 h-4" aria-hidden="true" />
                  <span>Create Shared Room</span>
                </button>
              </form>
            )}

            {lobbyTab === 'join' && (
              <div className="space-y-4">
                <form onSubmit={handleJoinSubmit} className="space-y-2.5">
                  <label className="block text-[11px] font-medium text-slate-300">
                    Room Code or Invite Link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={256}
                      value={codeInput}
                      onChange={(e) => setCodeInput(extractRoomCode(e.target.value))}
                      placeholder="XK92MP or ?room=..."
                      className="flex-1 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 font-mono text-xs tracking-wider text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                    />
                    <button
                      type="submit"
                      disabled={extractRoomCode(codeInput).length < 4 || isBusyPending || authBusy}
                      className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      Join
                    </button>
                  </div>
                </form>

                {/* Dedicated Room Not Found Card */}
                {room.status === 'not_found' && room.roomCode && (
                  <div className="px-3.5 py-3 rounded-lg border border-amber-400/40 bg-amber-500/10 space-y-2.5">
                    <div className="text-xs font-semibold text-amber-200">
                      Room <span className="font-mono">{room.roomCode}</span> not found
                    </div>
                    <p className="text-[11px] text-amber-100/85 leading-relaxed">
                      Nothing was created. Double-check the code or launch a brand-new room using{' '}
                      <span className="font-mono">{room.roomCode}</span>.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusyPending || authBusy}
                        onClick={() => handleCreateMissingCode(room.roomCode!)}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        Create {room.roomCode} Instead
                      </button>
                      <button
                        type="button"
                        onClick={() => explorationRoomClient.cancelPending()}
                        className="px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer"
                      >
                        Edit Code
                      </button>
                    </div>
                  </div>
                )}

                {room.passcodeRequired && (
                  <form
                    onSubmit={handleUnlockJoin}
                    className="px-3.5 py-3 rounded-lg bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-100 space-y-2"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Passcode Required for {room.roomCode || 'Room'}</span>
                    </div>
                    <p className="text-amber-100/80 leading-relaxed">
                      This room uses a casual privacy passcode. Enter it below to unlock access.
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        maxLength={32}
                        value={joinPasscode}
                        onChange={(e) => setJoinPasscode(e.target.value)}
                        placeholder="Enter room passcode"
                        autoFocus
                        className="flex-1 px-3 py-1.5 rounded-lg bg-black/30 border border-amber-300/30 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-300/70"
                      />
                      <button
                        type="submit"
                        disabled={!joinPasscode.trim() || isBusyPending || authBusy}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        Unlock
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {lobbyTab === 'directory' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-400">
                    Active public rooms · counts approximate (~)
                  </p>
                  <button
                    type="button"
                    disabled={dirLoading}
                    onClick={() => void refreshDirectory()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${dirLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Refresh</span>
                  </button>
                </div>

                {dirError && (
                  <p className="text-[11px] text-rose-200 border border-rose-400/30 bg-rose-500/10 rounded-lg px-3 py-2">
                    {dirError}
                  </p>
                )}

                {dirLoading && !dirFetched ? (
                  <div className="py-8 text-center text-xs text-slate-400">Loading open rooms…</div>
                ) : publicRooms.length === 0 ? (
                  <div className="py-8 text-center space-y-2 border border-white/10 rounded-lg bg-white/[0.02] px-4">
                    <p className="text-xs text-slate-300">No active public rooms right now.</p>
                    <button
                      type="button"
                      onClick={() => setLobbyTab('create')}
                      className="px-3 py-1.5 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/40 text-[11px] font-medium text-sky-100 cursor-pointer"
                    >
                      Create One
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10 border border-white/10 rounded-lg bg-white/[0.02]">
                    {publicRooms.map((item) => (
                      <div
                        key={item.roomCode}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-white truncate">
                            <span className="truncate">{item.roomName}</span>
                            {item.passcodeProtected && (
                              <Lock
                                className="w-3 h-3 text-amber-300 shrink-0"
                                aria-label="Passcode protected"
                              />
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                            <span className="font-mono text-slate-300">{item.roomCode}</span>
                            {' · '}
                            <span>{item.hostCallsign}</span>
                            {' · '}
                            <span className="font-mono tabular-nums">
                              ~{item.memberCount} / {item.maxPlayers}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isBusyPending || authBusy}
                          onClick={() => {
                            if (needsAuthForFirestore) {
                              triggerAuthHighlight();
                              return;
                            }
                            setCodeInput(item.roomCode);
                            setLobbyTab('join');
                            onJoinRoom(item.roomCode, callsignInput);
                          }}
                          className="px-3 py-1 rounded bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/40 text-[11px] font-medium text-sky-100 cursor-pointer shrink-0 disabled:opacity-45"
                        >
                          Join
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Active Room Header & Tour Controls */}
          <div className="px-4 py-3 mt-3 space-y-2.5 border-y border-white/10 bg-white/[0.02] shrink-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                  <span className="truncate">{room.roomName || `Room ${room.roomCode}`}</span>
                  {room.passcodeProtected && (
                    <Lock
                      className="w-3 h-3 text-amber-300 shrink-0"
                      aria-label="Casual passcode lock enabled"
                    />
                  )}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                  <span className="font-mono text-slate-200 tracking-wider">{room.roomCode}</span>
                  <span>·</span>
                  <span>{room.isPublic ? 'Public' : 'Unlisted'}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    {room.memberCount || room.peers.length} / {room.maxPlayers}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-300" />
                      <span className="text-emerald-200">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => requestAccountOrLeaveAction('leave')}
                  title="Leave shared room"
                  aria-label="Leave shared room"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 border border-white/10 text-[11px] text-slate-300 hover:text-rose-200 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Tour Leader Control */}
            {isLeader ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-400/12 border border-amber-400/35 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-medium">
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Leading synced tour</span>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleLeadTour(false)}
                  className="px-2 py-0.5 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium cursor-pointer"
                >
                  Stop
                </button>
              </div>
            ) : leaderPeer ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-sky-400/12 border border-sky-400/35 text-[11px]">
                <span className="text-sky-100 truncate">
                  Tour led by <strong className="font-semibold">{leaderPeer.callsign}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleFollowLeader(!followLeader)}
                  className={`px-2.5 py-0.5 rounded font-medium whitespace-nowrap cursor-pointer ${
                    followLeader
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/18'
                  }`}
                >
                  {followLeader ? 'Following' : 'Follow'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onToggleLeadTour(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer transition-colors"
              >
                <Navigation className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                <span>Lead Synced Tour</span>
              </button>
            )}
          </div>

          {/* In-Room Tabs */}
          <div className="px-4 py-2 border-b border-white/10 flex items-center gap-1 shrink-0">
            {(
              [
                { id: 'explorers', label: `Explorers (${room.peers.length})`, icon: Users },
                { id: 'waypoints', label: `Pins (${room.waypoints.length})`, icon: MapPin },
                { id: 'chat', label: `Chat (${room.messages.length})`, icon: MessageSquare },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-400/20 text-sky-100 border border-sky-400/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          {tab === 'explorers' && (
            <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
              {room.peers.map((peer) => {
                const isSelf = peer.id === room.selfId;
                const peerIsLeader = peer.id === room.leaderId;
                const peerIsHost = peer.id === room.hostUid;
                const loc = peer.exoplanetName
                  ? `${peer.exoplanetName} · ${peer.exoplanetMode === 'surface' ? 'Surface' : 'Orbit'}`
                  : peer.targetLabel || peer.tier;
                return (
                  <div key={peer.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: peer.color }}
                        />
                        <span className="truncate">{peer.callsign}</span>
                        {isSelf && <span className="text-[10px] text-slate-400">(You)</span>}
                        {peerIsHost && (
                          <span className="text-[10px] text-sky-300 font-medium">Host</span>
                        )}
                        {peerIsLeader && (
                          <Crown className="w-3 h-3 text-amber-300 shrink-0" aria-label="Tour leader" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 pl-4">
                        {loc}
                        {peer.shipHull && (
                          <span className="text-sky-300/85">
                            {' · '}
                            {HULL_LABEL_MAP.get(peer.shipHull as never) ?? peer.shipHull}
                            {peer.shipBoosting ? ' ⚡' : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => onJumpToPeer(peer)}
                        title={`Warp to ${peer.callsign}'s spacecraft`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-400/12 hover:bg-sky-400/22 border border-sky-400/30 text-[11px] text-sky-100 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <Compass className="w-3 h-3 text-sky-300" aria-hidden="true" />
                        <span>Warp</span>
                      </button>
                    )}
                  </div>
                );
              })}

              <div className="p-4">
                <label className="block text-[11px] text-slate-400 mb-1.5">Update Callsign</label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (callsignInput.trim()) onRename(callsignInput.trim());
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={CALLSIGN_MAX_LENGTH}
                    value={callsignInput}
                    onChange={(e) => persistCallsign(e.target.value)}
                    placeholder="New callsign"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400/70"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-white cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </div>
            </div>
          )}

          {tab === 'waypoints' && (
            <div className="flex-1 flex flex-col min-h-0">
              <form onSubmit={handlePinSubmit} className="p-4 border-b border-white/10 space-y-2">
                <input
                  type="text"
                  maxLength={64}
                  value={wpTitle}
                  onChange={(e) => setWpTitle(e.target.value)}
                  placeholder={`Pin "${currentLocationLabel}"`}
                  className="w-full px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={140}
                    value={wpNote}
                    onChange={(e) => setWpNote(e.target.value)}
                    placeholder="Optional note for the group..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/45 text-[11px] font-medium text-sky-100 whitespace-nowrap cursor-pointer"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>Pin</span>
                  </button>
                </div>
              </form>

              <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
                {room.waypoints.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No waypoints pinned yet. Drop a pin so everyone can jump right to your view.
                  </div>
                ) : (
                  room.waypoints.map((wp) => (
                    <div key={wp.id} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onJumpToWaypoint(wp)}
                          className="text-left min-w-0 flex-1 group cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-white group-hover:text-sky-200 transition-colors truncate">
                            {wp.title}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {wp.author} · {wp.exoplanetName ? `${wp.exoplanetName} (${wp.exoplanetMode})` : wp.tier} ·{' '}
                            <span className="font-mono tabular-nums">{formatShortTime(wp.createdAt)}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWaypoint(wp.id)}
                          aria-label={`Remove ${wp.title}`}
                          className="p-1 rounded text-slate-500 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {wp.note && <p className="text-[11px] text-slate-300 leading-relaxed">{wp.note}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'chat' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto helios-scroll p-4 space-y-3">
                {room.messages.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Share notes or discoveries with everyone in room {room.roomCode}.
                  </div>
                ) : (
                  room.messages.map((m) => (
                    <div key={m.id} className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: m.color }}
                        />
                        <span className="font-medium text-slate-200">{m.author}</span>
                        <span className="text-slate-500 font-mono tabular-nums text-[10px]">
                          {formatShortTime(m.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 pl-3.5 leading-relaxed break-words">
                        {m.text}
                      </p>
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={handleChatSubmit} className="p-3 border-t border-white/10 flex items-center gap-2">
                <input
                  type="text"
                  maxLength={280}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Message room..."
                  className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim()}
                  aria-label="Send message"
                  className="p-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </>
      )}
    </motion.aside>
  );
};
