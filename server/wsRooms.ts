import type http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const PEER_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#34d399',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#facc15',
  '#60a5fa',
];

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
  shipActive: boolean;
  shipHull: string;
  shipBoosting: boolean;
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

export interface PlanetariumState {
  presenterLocked: boolean;
  simJd: number | null;
  speedDaysPerSec: number | null;
  isPlaying: boolean | null;
  viewMode: string | null;
  selectedId: string | null;
  updatedAt: number;
  updatedBy: string | null;
}

export interface PlanetariumLaser {
  active: boolean;
  origin: [number, number, number] | null;
  target: [number, number, number] | null;
  label: string;
  color: string;
  authorId: string | null;
  authorName: string;
  updatedAt: number;
}

interface TokenBucket {
  tokens: number;
  lastRefill: number;
  violations: number;
}

interface PeerConnectionEntry {
  peer: RoomPeer;
  ws: WebSocket;
  alive: boolean;
  msgBucket: TokenBucket;
  actionBucket: TokenBucket;
}

interface RoomState {
  code: string;
  leaderId: string | null;
  peers: Map<string, PeerConnectionEntry>;
  waypoints: RoomWaypoint[];
  messages: RoomChatMessage[];
  planetarium: PlanetariumState;
  laser: PlanetariumLaser;
  colorCursor: number;
}

const DEFAULT_ALLOWED_ORIGIN_PATTERNS = [
  'http://localhost:*',
  'https://localhost:*',
  'http://127.0.0.1:*',
  'https://127.0.0.1:*',
  'https://lucifer-solar.vercel.app',
  'https://lucifer-solar.studio.app',
  'https://*.studio.app',
  'https://*.vercel.app',
  'https://*.run.app',
];

export function parseAllowedWsOrigins(envValue = process.env.ALLOWED_WS_ORIGINS): string[] {
  if (!envValue || !envValue.trim()) {
    return [...DEFAULT_ALLOWED_ORIGIN_PATTERNS];
  }
  const parsed = envValue
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s === '*' || /^https?:\/\/[^@\s]+$/i.test(s));
  if (parsed.length === 0) {
    console.warn(
      '[wsRooms] Ignoring invalid ALLOWED_WS_ORIGINS value (must be comma-separated http(s):// origins); using defaults.'
    );
    return [...DEFAULT_ALLOWED_ORIGIN_PATTERNS];
  }
  return parsed;
}

function matchOriginPattern(origin: string, pattern: string): boolean {
  if (pattern === '*') return true;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  // Handle wildcard port like http://localhost:*
  if (pattern.endsWith(':*')) {
    const base = pattern.slice(0, -2);
    return `${parsedOrigin.protocol}//${parsedOrigin.hostname}` === base;
  }

  // Handle wildcard subdomain like https://*.vercel.app
  const starIdx = pattern.indexOf('*.');
  if (starIdx !== -1) {
    const schemeEnd = pattern.indexOf('://');
    if (schemeEnd === -1) return false;
    const expectedProto = pattern.slice(0, schemeEnd + 1);
    const suffix = pattern.slice(starIdx + 1); // ".vercel.app"
    return (
      parsedOrigin.protocol === expectedProto &&
      parsedOrigin.hostname.toLowerCase().endsWith(suffix.toLowerCase()) &&
      parsedOrigin.hostname.length > suffix.length
    );
  }

  return origin.replace(/\/+$/, '').toLowerCase() === pattern.replace(/\/+$/, '').toLowerCase();
}

export function isWsOriginAllowed(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedPatterns: readonly string[]
): boolean {
  // Allow same-server non-browser clients (e.g. health probes / CLI tests without Origin)
  if (!originHeader) return true;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }
  return allowedPatterns.some((pat) => matchOriginPattern(originHeader, pat));
}

function consumeToken(
  bucket: TokenBucket,
  capacity: number,
  refillPerSec: number,
  now = Date.now()
): boolean {
  const elapsedSec = Math.max(0, (now - bucket.lastRefill) / 1000);
  bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSec * refillPerSec);
  bucket.lastRefill = now;
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return true;
  }
  bucket.violations += 1;
  return false;
}

export function sanitizeRoomCode(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 10) return null;
  return cleaned;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

function sanitizeVec3(raw: unknown): [number, number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const a = Number(raw[0]);
  const b = Number(raw[1]);
  const c = Number(raw[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
  return [
    Math.round(a * 1000) / 1000,
    Math.round(b * 1000) / 1000,
    Math.round(c * 1000) / 1000,
  ];
}

export interface RoomHubOptions {
  allowedOrigins?: string[];
  heartbeatIntervalMs?: number;
  msgBurst?: number;
  msgRatePerSec?: number;
}

export interface RoomHubController {
  wss: WebSocketServer;
  getStats: () => { activeRooms: number; activePeers: number };
  close: () => Promise<void>;
}

export function attachRoomWebSocketServer(
  server: http.Server,
  options: RoomHubOptions = {}
): RoomHubController {
  const allowedOrigins = options.allowedOrigins ?? parseAllowedWsOrigins();
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30_000;
  const msgBurst = options.msgBurst ?? 45;
  const msgRatePerSec = options.msgRatePerSec ?? 25;

  const wss = new WebSocketServer({
    server,
    path: '/ws/rooms',
    maxPayload: 4096,
  });

  const rooms = new Map<string, RoomState>();
  const MAX_ROOMS = 200;
  const MAX_PEERS_PER_ROOM = 24;
  const MAX_WAYPOINTS = 40;
  const MAX_MESSAGES = 80;

  function broadcastRoom(room: RoomState, event: unknown, excludePeerId?: string): void {
    const serialized = JSON.stringify(event);
    for (const [id, entry] of room.peers.entries()) {
      if (excludePeerId && id === excludePeerId) continue;
      if (entry.ws.readyState === WebSocket.OPEN) {
        entry.ws.send(serialized);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    if (!isWsOriginAllowed(req.headers.origin, req.headers.host, allowedOrigins)) {
      ws.close(1008, 'Origin not allowed');
      return;
    }

    const parsedUrl = new URL(req.url || '/ws/rooms', `http://${req.headers.host || 'localhost'}`);
    const code = sanitizeRoomCode(parsedUrl.searchParams.get('room'));
    if (!code) {
      ws.close(1008, 'Invalid room code');
      return;
    }

    let room = rooms.get(code);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) {
        ws.close(1013, 'Server room capacity reached');
        return;
      }
      room = {
        code,
        leaderId: null,
        peers: new Map(),
        waypoints: [],
        messages: [],
        planetarium: {
          presenterLocked: false,
          simJd: null,
          speedDaysPerSec: null,
          isPlaying: null,
          viewMode: null,
          selectedId: null,
          updatedAt: Date.now(),
          updatedBy: null,
        },
        laser: {
          active: false,
          origin: null,
          target: null,
          label: '',
          color: '#38bdf8',
          authorId: null,
          authorName: '',
          updatedAt: Date.now(),
        },
        colorCursor: 0,
      };
      rooms.set(code, room);
    }

    if (room.peers.size >= MAX_PEERS_PER_ROOM) {
      ws.close(1013, 'Room is full');
      return;
    }

    const peerId = crypto.randomBytes(6).toString('hex');
    const requestedName = sanitizeText(parsedUrl.searchParams.get('name'), 24);
    const callsign = requestedName || `Explorer ${room.peers.size + 1}`;
    const color = PEER_COLORS[room.colorCursor % PEER_COLORS.length];
    room.colorCursor += 1;

    const peer: RoomPeer = {
      id: peerId,
      callsign,
      color,
      tier: 'solar',
      targetLabel: 'Solar System',
      exoplanetName: null,
      exoplanetMode: null,
      cameraPos: null,
      cameraTarget: null,
      shipActive: false,
      shipHull: 'interceptor',
      shipBoosting: false,
      joinedAt: Date.now(),
    };

    const now = Date.now();
    const entry: PeerConnectionEntry = {
      peer,
      ws,
      alive: true,
      msgBucket: { tokens: msgBurst, lastRefill: now, violations: 0 },
      actionBucket: { tokens: 8, lastRefill: now, violations: 0 },
    };
    room.peers.set(peerId, entry);

    ws.on('pong', () => {
      entry.alive = true;
    });

    ws.send(
      JSON.stringify({
        type: 'room:init',
        roomCode: room.code,
        selfId: peerId,
        leaderId: room.leaderId,
        peers: Array.from(room.peers.values()).map((e) => e.peer),
        waypoints: room.waypoints,
        messages: room.messages,
        planetarium: room.planetarium,
        laser: room.laser,
      })
    );

    broadcastRoom(room, { type: 'peer:joined', peer }, peerId);

    ws.on('message', (rawBuf) => {
      if (!room) return;
      if (!consumeToken(entry.msgBucket, msgBurst, msgRatePerSec)) {
        if (entry.msgBucket.violations >= 6) {
          ws.close(1008, 'Message rate limit exceeded');
        }
        return;
      }

      const text = typeof rawBuf === 'string' ? rawBuf : rawBuf.toString('utf8');
      if (text.length > 4096) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'peer:pose') {
        const tier = sanitizeText(msg.tier, 24) || peer.tier;
        const targetLabel = sanitizeText(msg.targetLabel, 48) || peer.targetLabel;
        const exoplanetName = msg.exoplanetName === null ? null : sanitizeText(msg.exoplanetName, 64) || null;
        const exoplanetMode =
          msg.exoplanetMode === 'orbit' || msg.exoplanetMode === 'surface' ? msg.exoplanetMode : null;
        const cameraPos = sanitizeVec3(msg.cameraPos);
        const cameraTarget = sanitizeVec3(msg.cameraTarget);
        const shipActive = typeof msg.shipActive === 'boolean' ? msg.shipActive : peer.shipActive;
        const shipHull = sanitizeText(msg.shipHull, 24) || peer.shipHull;
        const shipBoosting =
          typeof msg.shipBoosting === 'boolean' ? msg.shipBoosting : peer.shipBoosting;

        peer.tier = tier;
        peer.targetLabel = targetLabel;
        peer.exoplanetName = exoplanetName;
        peer.exoplanetMode = exoplanetMode;
        peer.shipActive = shipActive;
        peer.shipHull = shipHull;
        peer.shipBoosting = shipBoosting;
        if (cameraPos) peer.cameraPos = cameraPos;
        if (cameraTarget) peer.cameraTarget = cameraTarget;

        broadcastRoom(
          room,
          {
            type: 'peer:updated',
            peerId,
            patch: {
              tier: peer.tier,
              targetLabel: peer.targetLabel,
              exoplanetName: peer.exoplanetName,
              exoplanetMode: peer.exoplanetMode,
              cameraPos: peer.cameraPos,
              cameraTarget: peer.cameraTarget,
              shipActive: peer.shipActive,
              shipHull: peer.shipHull,
              shipBoosting: peer.shipBoosting,
            },
          },
          peerId
        );
      } else if (type === 'peer:rename') {
        if (!consumeToken(entry.actionBucket, 8, 1.5)) return;
        const nextName = sanitizeText(msg.callsign, 24);
        if (!nextName) return;
        peer.callsign = nextName;
        broadcastRoom(room, {
          type: 'peer:updated',
          peerId,
          patch: { callsign: nextName },
        });
      } else if (type === 'tour:claim') {
        const active = Boolean(msg.active);
        if (active) {
          room.leaderId = peerId;
        } else if (room.leaderId === peerId) {
          room.leaderId = null;
        }
        broadcastRoom(room, { type: 'tour:leader', leaderId: room.leaderId });
      } else if (type === 'waypoint:add') {
        if (!consumeToken(entry.actionBucket, 8, 1.5)) return;
        const id = sanitizeText(msg.id, 48) || crypto.randomBytes(6).toString('hex');
        if (room.waypoints.some((w) => w.id === id)) return;
        const title = sanitizeText(msg.title, 64);
        if (!title) return;
        const note = sanitizeText(msg.note, 180);
        const tier = sanitizeText(msg.tier, 24) || peer.tier;
        const targetId = msg.targetId === null ? null : sanitizeText(msg.targetId, 48) || null;
        const exoplanetName = msg.exoplanetName === null ? null : sanitizeText(msg.exoplanetName, 64) || null;
        const exoplanetMode =
          msg.exoplanetMode === 'orbit' || msg.exoplanetMode === 'surface' ? msg.exoplanetMode : null;
        const wp: RoomWaypoint = {
          id,
          author: peer.callsign,
          color: peer.color,
          title,
          note,
          tier,
          targetId,
          exoplanetName,
          exoplanetMode,
          createdAt: Date.now(),
        };
        room.waypoints.unshift(wp);
        if (room.waypoints.length > MAX_WAYPOINTS) {
          room.waypoints.length = MAX_WAYPOINTS;
        }
        broadcastRoom(room, { type: 'waypoint:added', waypoint: wp });
      } else if (type === 'waypoint:remove') {
        const id = sanitizeText(msg.id, 48);
        const idx = room.waypoints.findIndex((w) => w.id === id);
        if (idx < 0) return;
        room.waypoints.splice(idx, 1);
        broadcastRoom(room, { type: 'waypoint:removed', id });
      } else if (type === 'chat:send') {
        if (!consumeToken(entry.actionBucket, 8, 1.5)) return;
        const id = sanitizeText(msg.id, 48) || crypto.randomBytes(6).toString('hex');
        if (room.messages.some((m) => m.id === id)) return;
        const body = sanitizeText(msg.text, 280);
        if (!body) return;
        const chatMsg: RoomChatMessage = {
          id,
          author: peer.callsign,
          color: peer.color,
          text: body,
          createdAt: Date.now(),
        };
        room.messages.push(chatMsg);
        if (room.messages.length > MAX_MESSAGES) {
          room.messages.shift();
        }
        broadcastRoom(room, { type: 'chat:message', message: chatMsg });
      } else if (type === 'planetarium:sync') {
        if (room.leaderId && room.leaderId !== peerId) return;
        if (!room.leaderId) {
          room.leaderId = peerId;
          broadcastRoom(room, { type: 'tour:leader', leaderId: room.leaderId });
        }
        const nextJd =
          typeof msg.simJd === 'number' && Number.isFinite(msg.simJd) ? msg.simJd : room.planetarium.simJd;
        const nextSpeed =
          typeof msg.speedDaysPerSec === 'number' && Number.isFinite(msg.speedDaysPerSec)
            ? Math.max(-10000, Math.min(10000, msg.speedDaysPerSec))
            : room.planetarium.speedDaysPerSec;
        const nextPlaying =
          typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.planetarium.isPlaying;
        const nextLocked =
          typeof msg.presenterLocked === 'boolean'
            ? msg.presenterLocked
            : room.planetarium.presenterLocked;
        const nextView =
          typeof msg.viewMode === 'string'
            ? sanitizeText(msg.viewMode, 24) || room.planetarium.viewMode
            : room.planetarium.viewMode;
        const nextSelected =
          msg.selectedId === null
            ? null
            : typeof msg.selectedId === 'string'
              ? sanitizeText(msg.selectedId, 48) || null
              : room.planetarium.selectedId;

        room.planetarium = {
          presenterLocked: nextLocked,
          simJd: nextJd,
          speedDaysPerSec: nextSpeed,
          isPlaying: nextPlaying,
          viewMode: nextView,
          selectedId: nextSelected,
          updatedAt: Date.now(),
          updatedBy: peerId,
        };
        broadcastRoom(room, { type: 'planetarium:state', planetarium: room.planetarium });
      } else if (type === 'planetarium:pointer') {
        const active = Boolean(msg.active);
        room.laser = {
          active,
          origin: active ? sanitizeVec3(msg.origin) : null,
          target: active ? sanitizeVec3(msg.target) : null,
          label: active ? sanitizeText(msg.label, 48) : '',
          color: peer.color,
          authorId: active ? peerId : null,
          authorName: active ? peer.callsign : '',
          updatedAt: Date.now(),
        };
        broadcastRoom(room, { type: 'planetarium:pointer', laser: room.laser });
      }
    });

    ws.on('close', () => {
      if (!room) return;
      room.peers.delete(peerId);
      if (room.laser.authorId === peerId) {
        room.laser = {
          active: false,
          origin: null,
          target: null,
          label: '',
          color: '#38bdf8',
          authorId: null,
          authorName: '',
          updatedAt: Date.now(),
        };
        broadcastRoom(room, { type: 'planetarium:pointer', laser: room.laser });
      }
      if (room.leaderId === peerId) {
        let nextLeader: string | null = null;
        let earliest = Number.POSITIVE_INFINITY;
        for (const [id, e] of room.peers.entries()) {
          if (e.peer.joinedAt < earliest) {
            earliest = e.peer.joinedAt;
            nextLeader = id;
          }
        }
        room.leaderId = nextLeader;
        if (!nextLeader) {
          room.planetarium.presenterLocked = false;
        }
      }
      if (room.peers.size === 0) {
        rooms.delete(code);
      } else {
        broadcastRoom(room, {
          type: 'peer:left',
          peerId,
          leaderId: room.leaderId,
        });
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const [code, room] of rooms.entries()) {
      for (const [id, entry] of room.peers.entries()) {
        if (!entry.alive) {
          entry.ws.terminate();
          room.peers.delete(id);
          continue;
        }
        entry.alive = false;
        if (entry.ws.readyState === WebSocket.OPEN) {
          entry.ws.ping();
        }
      }
      if (room.peers.size === 0) {
        rooms.delete(code);
      }
    }
  }, heartbeatIntervalMs);

  wss.on('close', () => clearInterval(heartbeat));

  return {
    wss,
    getStats: () => {
      let activePeers = 0;
      for (const r of rooms.values()) {
        activePeers += r.peers.size;
      }
      return { activeRooms: rooms.size, activePeers };
    },
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        for (const client of wss.clients) {
          try {
            client.terminate();
          } catch {
            // ignore
          }
        }
        wss.close(() => resolve());
      }),
  };
}
