import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExoplanetRecord } from '../astronomy/exoplanets';
import {
  CreateRoomOptions,
  explorationRoomClient,
  extractRoomCode,
  RoomPeer,
  RoomSnapshot,
  RoomWaypoint,
} from '../realtime/roomClient';
import type { SpaceshipControlState } from '../three/playerSpaceship';
import type { ViewMode } from '../three/SolarSystemCanvas';

export interface UseRoomSyncParams {
  viewMode: ViewMode;
  validViewModes: ReadonlySet<string>;
  selectedId: string | null;
  selectedStellarId: string | null;
  selectedExtragalacticId: string | null;
  activeExoplanet: ExoplanetRecord | null;
  exoplanetMode: 'orbit' | 'surface';
  currentLocationLabel: string;
  spaceship: Pick<SpaceshipControlState, 'active' | 'hull' | 'boosting'>;
  setViewMode: (mode: ViewMode) => void;
  setActiveExoplanet: (p: ExoplanetRecord | null) => void;
  setExoplanetMode: (m: 'orbit' | 'surface') => void;
  onChangeViewMode: (mode: ViewMode) => void;
  openExoplanetByName: (name: string, mode: 'orbit' | 'surface') => Promise<void>;
}

export function useRoomSync({
  viewMode,
  validViewModes,
  selectedId,
  selectedStellarId,
  selectedExtragalacticId,
  activeExoplanet,
  exoplanetMode,
  currentLocationLabel,
  spaceship,
  setViewMode,
  setActiveExoplanet,
  setExoplanetMode,
  onChangeViewMode,
  openExoplanetByName,
}: UseRoomSyncParams) {
  const [roomSnap, setRoomSnap] = useState<RoomSnapshot>(() =>
    explorationRoomClient.getSnapshot()
  );
  const [followLeader, setFollowLeader] = useState<boolean>(true);
  const isRemoteSyncRef = useRef<boolean>(false);
  const [peerWarpRequest, setPeerWarpRequest] = useState<{
    pos: [number, number, number];
    target: [number, number, number];
    nonce: number;
  } | null>(null);

  useEffect(() => {
    const unsub = explorationRoomClient.subscribe(setRoomSnap);
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRoom = params.get('room');
      if (urlRoom && urlRoom.trim().length >= 4) {
        const savedName = window.localStorage.getItem('helios_callsign') || '';
        explorationRoomClient.join(urlRoom, savedName);
      }
    } catch {
      // Ignore URL parsing issues
    }
    return () => {
      unsub();
      explorationRoomClient.leave(true);
    };
  }, []);

  useEffect(() => {
    if (roomSnap.status !== 'connected' || !roomSnap.roomCode) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('room') !== roomSnap.roomCode) {
        url.searchParams.set('room', roomSnap.roomCode);
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // Ignore history failures
    }
  }, [roomSnap.status, roomSnap.roomCode]);

  useEffect(() => {
    if (roomSnap.status !== 'connected' || isRemoteSyncRef.current) return;
    explorationRoomClient.sendPose(
      {
        tier: viewMode,
        targetLabel: currentLocationLabel,
        exoplanetName: activeExoplanet?.name ?? null,
        exoplanetMode: activeExoplanet ? exoplanetMode : null,
        cameraPos: null,
        cameraTarget: null,
        shipActive: spaceship.active,
        shipHull: spaceship.hull,
        shipBoosting: spaceship.boosting,
      },
      true
    );
  }, [
    roomSnap.status,
    viewMode,
    currentLocationLabel,
    activeExoplanet,
    exoplanetMode,
    spaceship.active,
    spaceship.hull,
    spaceship.boosting,
  ]);

  const activeLeaderPeer = useMemo(() => {
    if (!roomSnap.leaderId || roomSnap.leaderId === roomSnap.selfId) return null;
    return roomSnap.peers.find((p) => p.id === roomSnap.leaderId) ?? null;
  }, [roomSnap.leaderId, roomSnap.selfId, roomSnap.peers]);

  const shouldFollowLeader = Boolean(followLeader && activeLeaderPeer);

  useEffect(() => {
    if (!shouldFollowLeader || !activeLeaderPeer) return;
    isRemoteSyncRef.current = true;
    if (activeLeaderPeer.exoplanetName) {
      const targetMode = activeLeaderPeer.exoplanetMode === 'surface' ? 'surface' : 'orbit';
      if (
        !activeExoplanet ||
        activeExoplanet.name.toLowerCase() !== activeLeaderPeer.exoplanetName.toLowerCase()
      ) {
        void openExoplanetByName(activeLeaderPeer.exoplanetName, targetMode);
      } else if (exoplanetMode !== targetMode) {
        setExoplanetMode(targetMode);
      }
    } else {
      if (activeExoplanet) setActiveExoplanet(null);
      if (validViewModes.has(activeLeaderPeer.tier) && activeLeaderPeer.tier !== viewMode) {
        setViewMode(activeLeaderPeer.tier as ViewMode);
      }
    }
    const t = window.setTimeout(() => {
      isRemoteSyncRef.current = false;
    }, 180);
    return () => window.clearTimeout(t);
  }, [
    shouldFollowLeader,
    activeLeaderPeer?.tier,
    activeLeaderPeer?.exoplanetName,
    activeLeaderPeer?.exoplanetMode,
    activeExoplanet,
    exoplanetMode,
    viewMode,
    validViewModes,
    openExoplanetByName,
    setActiveExoplanet,
    setExoplanetMode,
    setViewMode,
  ]);

  const remoteLeaderCameraPose = useMemo(() => {
    if (!shouldFollowLeader || !activeLeaderPeer?.cameraPos || !activeLeaderPeer?.cameraTarget) {
      return null;
    }
    if (activeExoplanet) {
      if (
        activeLeaderPeer.exoplanetName?.toLowerCase() !== activeExoplanet.name.toLowerCase() ||
        activeLeaderPeer.exoplanetMode !== exoplanetMode
      ) {
        return null;
      }
    } else if (activeLeaderPeer.exoplanetName || activeLeaderPeer.tier !== viewMode) {
      return null;
    }
    return {
      pos: activeLeaderPeer.cameraPos,
      target: activeLeaderPeer.cameraTarget,
    };
  }, [shouldFollowLeader, activeLeaderPeer, activeExoplanet, exoplanetMode, viewMode]);

  const handleBroadcastCameraPose = useCallback(
    (pos: [number, number, number], target: [number, number, number]) => {
      if (roomSnap.status !== 'connected' || shouldFollowLeader || isRemoteSyncRef.current) return;
      explorationRoomClient.sendPose({
        tier: viewMode,
        targetLabel: currentLocationLabel,
        exoplanetName: activeExoplanet?.name ?? null,
        exoplanetMode: activeExoplanet ? exoplanetMode : null,
        cameraPos: pos,
        cameraTarget: target,
        shipActive: spaceship.active,
        shipHull: spaceship.hull,
        shipBoosting: spaceship.boosting,
      });
    },
    [
      roomSnap.status,
      shouldFollowLeader,
      viewMode,
      currentLocationLabel,
      activeExoplanet,
      exoplanetMode,
      spaceship.active,
      spaceship.hull,
      spaceship.boosting,
    ]
  );

  const handleCreateRoom = useCallback((options: CreateRoomOptions) => {
    explorationRoomClient.createRoom(options);
  }, []);

  const handleJoinRoom = useCallback((code: string, callsign: string, passcode?: string) => {
    const clean = extractRoomCode(code);
    explorationRoomClient.joinRoom(clean, callsign, passcode);
    try {
      const url = new URL(window.location.href);
      if (clean.length >= 4) {
        url.searchParams.set('room', clean);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history failures
    }
  }, []);

  const handleLeaveRoom = useCallback(() => {
    explorationRoomClient.leave();
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history failures
    }
  }, []);

  const handleJumpToPeer = useCallback(
    (peer: RoomPeer) => {
      setFollowLeader(false);
      if (peer.exoplanetName) {
        void openExoplanetByName(
          peer.exoplanetName,
          peer.exoplanetMode === 'surface' ? 'surface' : 'orbit'
        );
        return;
      }
      setActiveExoplanet(null);
      if (validViewModes.has(peer.tier) && peer.tier !== viewMode) {
        onChangeViewMode(peer.tier as ViewMode);
      }
      if (peer.cameraPos) {
        const target = peer.cameraTarget ?? [
          peer.cameraPos[0],
          peer.cameraPos[1],
          peer.cameraPos[2] - 10,
        ];
        const delayMs = peer.tier !== viewMode ? 240 : 0;
        window.setTimeout(() => {
          setPeerWarpRequest({
            pos: peer.cameraPos as [number, number, number],
            target: target as [number, number, number],
            nonce: Date.now(),
          });
        }, delayMs);
      }
    },
    [onChangeViewMode, openExoplanetByName, setActiveExoplanet, validViewModes, viewMode]
  );

  const handlePinWaypoint = useCallback(
    (title: string, note: string) => {
      explorationRoomClient.addWaypoint({
        title,
        note,
        tier: viewMode,
        targetId: selectedId ?? selectedStellarId ?? selectedExtragalacticId ?? null,
        exoplanetName: activeExoplanet?.name ?? null,
        exoplanetMode: activeExoplanet ? exoplanetMode : null,
      });
    },
    [viewMode, selectedId, selectedStellarId, selectedExtragalacticId, activeExoplanet, exoplanetMode]
  );

  const handleJumpToWaypoint = useCallback(
    (wp: RoomWaypoint) => {
      setFollowLeader(false);
      if (wp.exoplanetName) {
        void openExoplanetByName(
          wp.exoplanetName,
          wp.exoplanetMode === 'surface' ? 'surface' : 'orbit'
        );
        return;
      }
      setActiveExoplanet(null);
      if (validViewModes.has(wp.tier)) {
        onChangeViewMode(wp.tier as ViewMode);
      }
    },
    [onChangeViewMode, openExoplanetByName, setActiveExoplanet, validViewModes]
  );

  const handleBreakFollow = useCallback(() => setFollowLeader(false), []);

  return {
    roomSnap,
    followLeader,
    shouldFollowLeader,
    setFollowLeader,
    peerWarpRequest,
    remoteLeaderCameraPose,
    handleBroadcastCameraPose,
    handleCreateRoom,
    handleJoinRoom,
    handleLeaveRoom,
    handleJumpToPeer,
    handlePinWaypoint,
    handleJumpToWaypoint,
    handleBreakFollow,
  };
}
