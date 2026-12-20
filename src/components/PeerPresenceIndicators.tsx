import React from 'react';
import { Navigation2 } from 'lucide-react';
import type { RoomPeer } from '../realtime/roomClient';

interface PeerPresenceIndicatorsProps {
  peers: RoomPeer[];
  selfId: string | null;
  currentTier: string;
  onJumpToPeer: (peer: RoomPeer) => void;
  onOpenRoomDrawer: () => void;
}

const MAX_VISIBLE = 4;

export const PeerPresenceIndicators: React.FC<PeerPresenceIndicatorsProps> = ({
  peers,
  selfId,
  currentTier,
  onJumpToPeer,
  onOpenRoomDrawer,
}) => {
  const remotePeers = peers.filter((p) => p.id !== selfId);
  if (remotePeers.length === 0) return null;

  const visible = remotePeers.slice(0, MAX_VISIBLE);
  const overflow = remotePeers.length - visible.length;

  return (
    <aside
      aria-label="Explorers in your room"
      data-testid="peer-presence-indicators"
      className="pointer-events-none fixed top-[72px] left-3 sm:left-5 z-20 flex flex-col gap-1.5 max-w-[240px]"
    >
      {visible.map((peer) => {
        const sameTier = peer.tier === currentTier && !peer.exoplanetName;
        return (
          <button
            key={peer.id}
            type="button"
            data-testid={`warp-to-peer-${peer.id}`}
            onClick={() => onJumpToPeer(peer)}
            title={`Warp to ${peer.callsign} at ${peer.targetLabel || peer.tier}`}
            className="pointer-events-auto group flex items-center justify-between gap-2.5 px-3 py-1.5 rounded-xl glass-panel text-left hover:border-sky-400/50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-white truncate flex items-center gap-1.5">
                <span className="truncate">{peer.callsign}</span>
                {sameTier && (
                  <span className="text-[10px] font-normal text-sky-300 shrink-0">
                    nearby
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {peer.targetLabel || peer.tier}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-sky-300 group-hover:text-sky-200 shrink-0">
              <Navigation2 className="w-3 h-3" aria-hidden="true" />
              <span>Warp</span>
            </span>
          </button>
        );
      })}
      {overflow > 0 && (
        <button
          type="button"
          onClick={onOpenRoomDrawer}
          className="pointer-events-auto self-start px-2.5 py-1 rounded-lg glass-panel text-[10px] font-mono text-slate-300 hover:text-white cursor-pointer"
        >
          +{overflow} more in room
        </button>
      )}
    </aside>
  );
};
