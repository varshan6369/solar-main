import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import {
  attachRoomWebSocketServer,
  isWsOriginAllowed,
  parseAllowedWsOrigins,
  sanitizeRoomCode,
} from './wsRooms.ts';

function startTestHub(options: { allowedOrigins?: string[]; msgBurst?: number; msgRatePerSec?: number } = {}) {
  return new Promise<{
    port: number;
    close: () => Promise<void>;
  }>((resolve) => {
    const server = http.createServer();
    const hub = attachRoomWebSocketServer(server, {
      heartbeatIntervalMs: 60_000,
      ...options,
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        port,
        close: async () => {
          await hub.close();
          await new Promise<void>((r) => server.close(() => r()));
        },
      });
    });
  });
}

function connectClient(
  url: string,
  origin?: string
): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  waitForType: (type: string, timeoutMs?: number) => Promise<Record<string, unknown>>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : undefined);
    const messages: Array<Record<string, unknown>> = [];
    const waiters: Array<{ type: string; cb: (m: Record<string, unknown>) => void }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as Record<string, unknown>;
      messages.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].type === msg.type) {
          const w = waiters.splice(i, 1)[0];
          w.cb(msg);
        }
      }
    });

    const waitForType = (type: string, timeoutMs = 2000) => {
      const existing = messages.find((m) => m.type === type);
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((res, rej) => {
        const timer = setTimeout(() => rej(new Error(`Timed out waiting for ${type}`)), timeoutMs);
        waiters.push({
          type,
          cb: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
      });
    };

    ws.once('open', () => resolve({ ws, messages, waitForType }));
    ws.once('error', (err) => reject(err));
  });
}

describe('Hardened WebSocket Room Hub', () => {
  it('sanitizes room codes and enforces Origin allowlists', () => {
    assert.equal(sanitizeRoomCode(' ab-12 '), 'AB12');
    assert.equal(sanitizeRoomCode('abc'), null);
    assert.equal(
      isWsOriginAllowed('https://lucifer-solar.studio.app', 'ws.example.com', ['https://lucifer-solar.studio.app']),
      true
    );
    assert.equal(
      isWsOriginAllowed('https://preview-123.studio.app', 'ws.example.com', ['https://*.studio.app']),
      true
    );
    assert.equal(
      isWsOriginAllowed('https://evil.example.org', 'ws.example.com', ['https://lucifer-solar.studio.app']),
      false
    );
    const fallbackOrigins = parseAllowedWsOrigins('malformed-non-url@value');
    assert.ok(fallbackOrigins.includes('https://lucifer-solar.studio.app'));
  });

  it('rejects disallowed Origins with close code 1008', async () => {
    const hub = await startTestHub({ allowedOrigins: ['https://lucifer-solar.studio.app'] });
    try {
      const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${hub.port}/ws/rooms?room=SOLAR1`, {
          headers: { Origin: 'https://untrusted.example.com' },
        });
        ws.on('close', (code, reason) => resolve({ code, reason: String(reason) }));
      });
      assert.equal(closed.code, 1008);
      assert.match(closed.reason, /Origin/i);
    } finally {
      await hub.close();
    }
  });

  it('joins room, dedupes chat messages, and auto-migrates host leader on disconnect', async () => {
    const hub = await startTestHub();
    try {
      const c1 = await connectClient(`ws://127.0.0.1:${hub.port}/ws/rooms?room=ORION9&name=Cassini`);
      const init1 = await c1.waitForType('room:init');
      assert.equal(init1.roomCode, 'ORION9');

      const c2 = await connectClient(`ws://127.0.0.1:${hub.port}/ws/rooms?room=ORION9&name=Voyager`);
      const init2 = await c2.waitForType('room:init');
      assert.equal((init2.peers as unknown[]).length, 2);

      // Leader claim by peer 1
      c1.ws.send(JSON.stringify({ type: 'tour:claim', active: true }));
      const leaderEv = await c2.waitForType('tour:leader');
      assert.equal(leaderEv.leaderId, init1.selfId);

      // Chat idempotency guard
      c1.ws.send(JSON.stringify({ type: 'chat:send', id: 'msg-1', text: 'Saturn rings ahead' }));
      c1.ws.send(JSON.stringify({ type: 'chat:send', id: 'msg-1', text: 'Saturn rings ahead' }));
      await c2.waitForType('chat:message');
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(c2.messages.filter((m) => m.type === 'chat:message').length, 1);

      // Disconnect peer 1 -> peer 2 auto-promoted to leader
      c1.ws.close();
      const leftEv = await c2.waitForType('peer:left');
      assert.equal(leftEv.leaderId, init2.selfId);

      c2.ws.close();
    } finally {
      await hub.close();
    }
  });

  it('disconnects abusive per-socket message floods with 1008', async () => {
    const hub = await startTestHub({ msgBurst: 5, msgRatePerSec: 1 });
    try {
      const c = await connectClient(`ws://127.0.0.1:${hub.port}/ws/rooms?room=FLOOD1`);
      await c.waitForType('room:init');

      const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
        c.ws.on('close', (code, reason) => resolve({ code, reason: String(reason) }));
        for (let i = 0; i < 20; i++) {
          c.ws.send(JSON.stringify({ type: 'peer:pose', tier: 'solar', targetLabel: `T${i}` }));
        }
      });
      assert.equal(closed.code, 1008);
      assert.match(closed.reason, /rate limit/i);
    } finally {
      await hub.close();
    }
  });
});
