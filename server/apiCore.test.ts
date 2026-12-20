import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  clearApiCachesForTest,
  filterFallbackExoplanets,
  getApiCacheStatsForTest,
  handleApiRequest,
  isSafeHttpsUrl,
  MAX_INSTANCE_CACHE_BYTES,
  MAX_UPSTREAM_RESPONSE_BYTES,
  parseHorizonsVectors,
  parseJsonPreservingBigInts,
  validateTrekTileCoords,
} from './apiCore.ts';
import { TREK_LAYER_ALLOWLIST } from './catalogData.ts';

function invokeHandler(
  reqUrl: string,
  options: {
    runtime?: 'express' | 'serverless';
    wsAvailable?: boolean;
    fetchImpl?: typeof fetch;
    ip?: string;
  } = {}
): Promise<{ status: number; headers: Record<string, string>; body: string; json: () => unknown }> {
  return new Promise((resolve) => {
    const req = {
      url: reqUrl,
      headers: {
        host: 'localhost:3000',
        'x-forwarded-for': options.ip ?? '10.0.0.1',
      },
      socket: { remoteAddress: options.ip ?? '10.0.0.1' },
    } as unknown as http.IncomingMessage;

    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      setHeader(k: string, v: string | number | readonly string[]) {
        headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
      },
      end(chunk?: unknown) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers,
          body,
          json: () => JSON.parse(body),
        });
      },
    } as unknown as http.ServerResponse;

    void handleApiRequest(req, res, {
      runtime: options.runtime ?? 'express',
      wsAvailable: options.wsAvailable ?? true,
      fetchImpl: options.fetchImpl,
    });
  });
}

describe('Unified API Core', () => {
  beforeEach(() => {
    clearApiCachesForTest();
  });

  it('reports runtime & WebSocket availability on /api/health', async () => {
    const serverlessRes = await invokeHandler('/api/health', {
      runtime: 'serverless',
      wsAvailable: false,
    });
    assert.equal(serverlessRes.status, 200);
    assert.equal(serverlessRes.headers['cache-control'], 'no-store, max-age=0');
    const body = serverlessRes.json() as { ok: boolean; runtime: string; wsAvailable: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.runtime, 'serverless');
    assert.equal(body.wsAvailable, false);
  });

  it('enforces strict HTTPS + host allowlists in isSafeHttpsUrl', () => {
    assert.equal(
      isSafeHttpsUrl('https://images-assets.nasa.gov/image/PIA12345/PIA12345~thumb.jpg', ['images-assets.nasa.gov']),
      'https://images-assets.nasa.gov/image/PIA12345/PIA12345~thumb.jpg'
    );
    assert.equal(isSafeHttpsUrl('http://images-assets.nasa.gov/a.jpg', ['images-assets.nasa.gov']), null);
    assert.equal(isSafeHttpsUrl('https://evil.example.com/a.jpg', ['images-assets.nasa.gov']), null);
    assert.equal(isSafeHttpsUrl('javascript:alert(1)', ['images-assets.nasa.gov']), null);
  });

  it('preserves 64-bit Gaia source_id integers without precision loss', () => {
    const raw = '{"metadata":[{"name":"source_id"}],"data":[[4472832130942575872]]}';
    const parsed = parseJsonPreservingBigInts(raw) as { data: [[string]] };
    assert.equal(parsed.data[0][0], '4472832130942575872');
  });

  it('parses JPL Horizons CSV vector output accurately', () => {
    const sample = [
      '$$SOE',
      '2460500.5, A.D. 2024-Jul-09 00:00:00.0000, 1.0, 0.0, 0.0, 0.0, 0.017202, 0.0,',
      '$$EOE',
    ].join('\n');
    const parsed = parseHorizonsVectors(sample);
    assert.ok(parsed);
    assert.equal(parsed.distanceAU, 1.0);
    assert.ok(Math.abs(parsed.speedKmS - 29.78) < 0.2);
  });

  it('returns no-store Cache-Control when ?refresh=1 bypasses cache', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          date: '2026-12-09',
          title: `APOD #${calls}`,
          explanation: 'Test',
          media_type: 'image',
          url: 'https://apod.nasa.gov/apod/image/2612/test.jpg',
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const first = await invokeHandler('/api/nasa/apod', { fetchImpl: mockFetch });
    assert.equal(first.status, 200);
    assert.match(first.headers['cache-control'], /s-maxage=3600/);

    const bypassed = await invokeHandler('/api/nasa/apod?refresh=1', { fetchImpl: mockFetch });
    assert.equal(bypassed.status, 200);
    assert.equal(bypassed.headers['cache-control'], 'no-store, max-age=0');
  });

  it('uses clean offline copy without sandbox wording or hardcoded 2025-05-01 date on NEO fallback', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = (async (url: string | URL) => {
      requestedUrls.push(String(url));
      return new Response('rate limited', { status: 429 });
    }) as unknown as typeof fetch;

    const res = await invokeHandler('/api/nasa/neos', { fetchImpl: mockFetch });
    assert.equal(res.status, 200);
    assert.equal(requestedUrls.length, 1);
    assert.equal(requestedUrls.some((u) => u.includes('2025-05-01')), false);

    const json = res.json() as { source: string; message: string; neos: unknown[] };
    assert.equal(json.source, 'offline');
    assert.equal(json.message.includes('sandbox'), false);
    assert.ok(json.neos.length > 0);
  });

  it('validates Trek WMTS bounds and separates tile burst rate limits from general API limits', async () => {
    const moon = TREK_LAYER_ALLOWLIST['moon-albedo'];
    assert.equal(validateTrekTileCoords(moon, 0, 0, 0), true);
    assert.equal(validateTrekTileCoords(moon, 0, 0, 1), true);
    assert.equal(validateTrekTileCoords(moon, 0, 1, 0), false);
    assert.equal(validateTrekTileCoords(moon, 99, 0, 0), false);

    const mockFetch = (async () =>
      new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200 })) as unknown as typeof fetch;

    // Simulate a 130-tile burst (>120 general limit, well within 600 Trek tile limit)
    for (let i = 0; i < 130; i++) {
      const tileRes = await invokeHandler('/api/trek/tile/moon-albedo/0/0/0', {
        fetchImpl: mockFetch,
        ip: '198.51.100.42',
      });
      assert.equal(tileRes.status, 200);
    }

    // General API bucket for the same IP remains untouched!
    const exoRes = await invokeHandler('/api/exoplanets?filter=habitable', {
      fetchImpl: (async () => new Response('offline', { status: 503 })) as unknown as typeof fetch,
      ip: '198.51.100.42',
    });
    assert.equal(exoRes.status, 200);
    const exoBody = exoRes.json() as { source: string; planets: Array<{ name: string }> };
    assert.equal(exoBody.source, 'fallback');
    assert.ok(exoBody.planets.length > 0);
    assert.ok(filterFallbackExoplanets('habitable', '', 5).length > 0);
  });

  it('preserves /api prefix when mounted via Express app.use("/api", ...)', async () => {
    const expressMod = await import('express');
    const app = expressMod.default();
    app.use('/api', (req, res) => {
      void handleApiRequest(req, res, {
        runtime: 'express',
        wsAvailable: true,
        wsStats: () => ({ activeRooms: 0, activePeers: 0 }),
      });
    });
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = srv.address();
      assert.ok(addr && typeof addr === 'object');
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as { ok: boolean; runtime: string; wsAvailable: boolean };
      assert.equal(data.ok, true);
      assert.equal(data.runtime, 'express');
      assert.equal(data.wsAvailable, true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('safely handles malformed Host headers and bad URLs without crashing', async () => {
    const res = await new Promise<{ status: number; body: string }>((resolve) => {
      const req = {
        url: 'http://[invalid-url',
        headers: { host: 'bad host with spaces' },
        socket: { remoteAddress: '10.0.0.2' },
      } as unknown as http.IncomingMessage;
      const chunks: Buffer[] = [];
      const mockResObj = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader() {},
        end(chunk?: unknown) {
          if (chunk !== undefined) chunks.push(Buffer.from(String(chunk)));
          mockResObj.writableEnded = true;
          resolve({ status: mockResObj.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        },
      };
      void handleApiRequest(req, mockResObj as unknown as http.ServerResponse, {
        runtime: 'serverless',
        wsAvailable: false,
      });
    });
    assert.ok(res.status === 400 || res.status === 404);
    assert.doesNotThrow(() => JSON.parse(res.body));
  });

  it('catches unexpected synchronous throws inside handler and returns safe JSON 500', async () => {
    const res = await new Promise<{ status: number; body: string }>((resolve) => {
      const req = {
        url: '/api/health',
        headers: { host: 'localhost:3000' },
        socket: { remoteAddress: '10.0.0.3' },
      } as unknown as http.IncomingMessage;
      const chunks: Buffer[] = [];
      const mockResObj = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader() {},
        end(chunk?: unknown) {
          if (chunk !== undefined) chunks.push(Buffer.from(String(chunk)));
          mockResObj.writableEnded = true;
          resolve({ status: mockResObj.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        },
      };
      void handleApiRequest(req, mockResObj as unknown as http.ServerResponse, {
        runtime: 'serverless',
        wsAvailable: false,
        wsStats: () => {
          throw new Error('boom-secret-detail');
        },
      });
    });
    assert.equal(res.status, 500);
    assert.ok(!res.body.includes('boom-secret-detail'));
    const parsed = JSON.parse(res.body) as { error: string; errorId: string };
    assert.equal(parsed.error, 'Internal server error.');
    assert.ok(typeof parsed.errorId === 'string' && parsed.errorId.startsWith('api-'));
  });

  it('bounds instance cache total bytes strictly to <= 32 MB across Trek, HiPS, and JSON responses', async () => {
    const chunk5Mb = Buffer.alloc(5 * 1024 * 1024, 0xaa);
    let callIdx = 0;
    const mockFetch = (async () =>
      new Response(chunk5Mb, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      })) as unknown as typeof fetch;

    // 8 * 5 MB = 40 MB (> 32 MB cap) mixed across Trek and HiPS caches
    for (let c = 0; c < 4; c++) {
      const r1 = await invokeHandler(`/api/trek/tile/moon-albedo/2/0/${c}`, {
        fetchImpl: mockFetch,
        ip: `10.1.0.${++callIdx}`,
      });
      assert.equal(r1.status, 200);
      const r2 = await invokeHandler(`/api/hips/dss2-color/1/${c}`, {
        fetchImpl: mockFetch,
        ip: `10.1.0.${++callIdx}`,
      });
      assert.equal(r2.status, 200);
    }

    const stats = getApiCacheStatsForTest();
    assert.equal(stats.maxBytes, MAX_INSTANCE_CACHE_BYTES);
    assert.ok(
      stats.totalBytes <= MAX_INSTANCE_CACHE_BYTES,
      `Expected totalBytes (${stats.totalBytes}) <= ${MAX_INSTANCE_CACHE_BYTES}`
    );
    assert.ok(stats.entryCount >= 5 && stats.entryCount <= 6);
  });

  it('aborts oversized upstream streams (> 8 MB) without buffering full payload or caching', async () => {
    let cancelCalled = false;
    const oneMb = new Uint8Array(1024 * 1024);
    let pushedChunks = 0;
    const streamFetch = (async () => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pushedChunks += 1;
          if (pushedChunks <= 12) {
            controller.enqueue(oneMb);
          } else {
            controller.close();
          }
        },
        cancel() {
          cancelCalled = true;
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;

    const tileRes = await invokeHandler('/api/trek/tile/moon-albedo/0/0/1', {
      fetchImpl: streamFetch,
      ip: '10.2.0.1',
    });
    assert.equal(tileRes.status, 502);
    assert.equal(cancelCalled, true);
    assert.ok(pushedChunks <= 10, `Stopped early after ${pushedChunks} MB chunks`);
    assert.equal(getApiCacheStatsForTest().totalBytes, 0);

    // Content-Length header pre-check rejects immediately without reading chunks
    let bodyRead = false;
    const declaredTooLarge = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start() {
            bodyRead = true;
          },
        }),
        {
          status: 200,
          headers: { 'content-length': String(MAX_UPSTREAM_RESPONSE_BYTES + 1024) },
        }
      )) as unknown as typeof fetch;

    const hipsRes = await invokeHandler('/api/hips/dss2-color/0/1', {
      fetchImpl: declaredTooLarge,
      ip: '10.2.0.2',
    });
    assert.equal(hipsRes.status, 502);
    assert.equal(bodyRead, true);
  });

  it('leaves zero pending timers after success, throw, and timeout abort on Gaia, Trek, JPL Vectors, HiPS, and VizieR', async () => {
    const routes = [
      {
        name: 'Gaia',
        url: '/api/gaia/cone?ra=83.63&dec=22.01&radius=2&limit=5',
        okBody: JSON.stringify({ metadata: [{ name: 'source_id' }], data: [['123']] }),
        expectedFallbackStatus: 200,
      },
      {
        name: 'Trek',
        url: '/api/trek/tile/moon-albedo/0/0/0',
        okBody: new Uint8Array([0xff, 0xd8, 0xff]),
        expectedFallbackStatus: 504,
      },
      {
        name: 'JPL Vectors',
        url: '/api/jpl/vectors?body=earth&start=2025-01-01&stop=2025-01-05&step=1d',
        okBody: '$$SOE\n2460676.5, A.D. 2025-Jan-01, 1.0, 0.0, 0.0, 0.0, 0.0172, 0.0,\n$$EOE',
        expectedFallbackStatus: 200,
      },
      {
        name: 'HiPS',
        url: '/api/hips/dss2-color/0/2',
        okBody: new Uint8Array([0xff, 0xd8, 0xff]),
        expectedFallbackStatus: 504,
      },
      {
        name: 'VizieR',
        url: '/api/catalog/2mrs?limit=60',
        okBody: [
          'ID\tRAJ2000\tDEJ2000\tcz',
          '---\t---\t---\t---',
          ...Array.from({ length: 26 }, (_, i) => `G${i}\t${10 + i}\t${5}\t${1200 + i * 50}`),
        ].join('\n'),
        expectedFallbackStatus: 200,
      },
    ] as const;

    const activeTimers = new Set<ReturnType<typeof setTimeout>>();
    const realSetTimeout = globalThis.setTimeout;
    const realClearTimeout = globalThis.clearTimeout;
    mock.timers.enable({ apis: ['setTimeout'] });
    const origSet = globalThis.setTimeout;
    const origClear = globalThis.clearTimeout;

    const trackedSetTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const handle = origSet((...cbArgs: unknown[]) => {
        activeTimers.delete(handle);
        fn(...cbArgs);
      }, ms, ...args);
      activeTimers.add(handle);
      return handle;
    }) as typeof setTimeout;

    const trackedClearTimeout = ((handle?: ReturnType<typeof setTimeout>) => {
      if (handle !== undefined) activeTimers.delete(handle);
      origClear(handle);
    }) as typeof clearTimeout;

    globalThis.setTimeout = trackedSetTimeout;
    globalThis.clearTimeout = trackedClearTimeout;

    try {
      for (const route of routes) {
        clearApiCachesForTest();

        // 1. Success path
        const okRes = await invokeHandler(route.url, {
          fetchImpl: (async () => new Response(route.okBody, { status: 200 })) as unknown as typeof fetch,
          ip: '10.3.0.1',
        });
        assert.equal(okRes.status, 200, `${route.name} success status`);
        assert.equal(activeTimers.size, 0, `${route.name} leaked timer on success`);

        // 2. Network throw path
        clearApiCachesForTest();
        const errRes = await invokeHandler(route.url, {
          fetchImpl: (async () => {
            throw new Error('upstream connection reset');
          }) as unknown as typeof fetch,
          ip: '10.3.0.2',
        });
        assert.equal(errRes.status, route.expectedFallbackStatus, `${route.name} error fallback`);
        assert.equal(activeTimers.size, 0, `${route.name} leaked timer on throw`);

        // 3. Timeout abort path with fake timer advance
        clearApiCachesForTest();
        const abortPromise = invokeHandler(route.url, {
          fetchImpl: ((_input: string | URL, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(new DOMException('The operation was aborted.', 'AbortError'));
              });
            })) as unknown as typeof fetch,
          ip: '10.3.0.3',
        });
        // Flush microtasks up to fetchImpl registration, then advance past max route timeout (9000 ms)
        await Promise.resolve();
        mock.timers.tick(9500);
        const timeoutRes = await abortPromise;
        assert.equal(timeoutRes.status, route.expectedFallbackStatus, `${route.name} timeout fallback`);
        assert.equal(activeTimers.size, 0, `${route.name} leaked timer on abort`);
      }
    } finally {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
      mock.timers.reset();
    }
  });

  it('serves JPL SBDB small-body lookups, notable catalog fallback, and minor-body Horizons vectors', async () => {
    const sbdbMock = (async (url: string | URL) => {
      const s = String(url);
      if (s.includes('sbdb.api')) {
        return new Response(
          JSON.stringify({
            object: {
              des: '99942',
              fullname: '99942 Apophis (2004 MN4)',
              shortname: '99942 Apophis',
              spkid: '2099942',
              kind: 'an',
              neo: true,
              pha: true,
              orbit_class: { name: 'Aten', code: 'ATE' },
            },
            orbit: {
              epoch: '2460600.5',
              moid: '0.000253',
              elements: [
                { name: 'e', value: '0.1912' },
                { name: 'a', value: '0.9224' },
                { name: 'i', value: '3.341' },
                { name: 'per', value: '323.6' },
              ],
            },
            phys_par: [
              { name: 'H', value: '19.09' },
              { name: 'diameter', value: '0.37' },
            ],
            ca_data: [{ cd: '2029-Apr-13', body: 'Earth', dist: '0.000254', v_rel: '7.42' }],
          }),
          { status: 200 }
        );
      }
      return new Response('$$SOE\n2460676.5, A.D. 2025-Jan-01, 0.9, 0.1, -0.05, -0.01, 0.015, 0.001,\n$$EOE', {
        status: 200,
      });
    }) as unknown as typeof fetch;

    const liveRes = await invokeHandler('/api/jpl/sbdb?sstr=Apophis', { fetchImpl: sbdbMock });
    assert.equal(liveRes.status, 200);
    const liveJson = liveRes.json() as { source: string; body: { des: string; pha: boolean; horizonsKey: string } };
    assert.equal(liveJson.source, 'live');
    assert.equal(liveJson.body.des, '99942');
    assert.equal(liveJson.body.pha, true);
    assert.equal(liveJson.body.horizonsKey, 'apophis');

    const badRes = await invokeHandler('/api/jpl/sbdb?sstr=!!!', { fetchImpl: sbdbMock });
    assert.equal(badRes.status, 400);

    const vecRes = await invokeHandler('/api/jpl/vectors?body=apophis&start=2025-01-01&stop=2025-01-03&step=1d', {
      fetchImpl: sbdbMock,
    });
    assert.equal(vecRes.status, 200);
    const vecJson = vecRes.json() as { source: string; naifId: string; samples: unknown[] };
    assert.equal(vecJson.source, 'horizons-live');
    assert.equal(vecJson.naifId, '99942;');
    assert.equal(vecJson.samples.length, 1);

    clearApiCachesForTest();
    const offlinePreset = await invokeHandler('/api/jpl/sbdb?preset=notable', {
      fetchImpl: (async () => new Response('down', { status: 503 })) as unknown as typeof fetch,
    });
    assert.equal(offlinePreset.status, 200);
    const presetJson = offlinePreset.json() as { source: string; bodies: unknown[] };
    assert.equal(presetJson.source, 'offline');
    assert.ok(presetJson.bodies.length >= 8);
  });
});
