import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  FALLBACK_EXOPLANETS,
  FALLBACK_NEOS,
  HORIZONS_MISSION_ALLOWLIST,
  HORIZONS_REFERENCE_VECTORS,
  NormalizedExoplanet,
  TREK_LAYER_ALLOWLIST,
  TrekLayerSpec,
} from './catalogData.js';
import {
  HORIZONS_PLANET_NAIF_IDS,
  parseHorizonsVectorWindow,
} from '../src/astronomy/horizonsVectors.js';
import {
  buildUpstreamHipsUrl,
  HIPS_SURVEYS,
  hipsTileCount,
  type SkySurveyId,
} from '../src/astronomy/healpix.js';
import {
  LANDMARK_GALAXY_CATALOG,
  parseVizieRTsvCatalog,
  PLANCK_H0_KM_S_MPC,
} from '../src/astronomy/galaxyCatalog.js';
import {
  FALLBACK_SBDB_NOTABLE,
  parseSbdbObjectResponse,
  sanitizeSbdbQuery,
  SBDB_NOTABLE_QUERIES,
  type SbdbBodyRecord,
} from '../src/astronomy/sbdbCatalog.js';

const USER_AGENT = 'Helios-3D-Astronomy-Explorer/1.0 (https://lucifer-solar.vercel.app)';
const AU_KM = 149_597_870.7;
const SECONDS_PER_DAY = 86_400;
const NASA_MEDIA_HOSTS = ['images-assets.nasa.gov'] as const;
const APOD_ALLOWED_HOSTS = ['apod.nasa.gov', 'nasa.gov', 'img.youtube.com', 'i.vimeocdn.com'] as const;
const EXO_FILTERS = new Set(['all', 'habitable', 'lava', 'ocean', 'ice', 'gas', 'nearest', 'rocky', 'nearby', 'hot']);

export const MAX_INSTANCE_CACHE_BYTES = 32 * 1024 * 1024;
export const MAX_UPSTREAM_RESPONSE_BYTES = 8 * 1024 * 1024;

type CachePoolEntry =
  | { kind: 'json'; value: unknown; expiresAt: number; bytes: number }
  | { kind: 'binary'; buf: Buffer; mime: string; expiresAt: number; bytes: number };

const unifiedCache = new Map<string, CachePoolEntry>();
let totalCacheBytes = 0;

const REFRESH_COOLDOWN_MS = 15_000;
const lastRefreshByKey = new Map<string, number>();

const RATE_LIMIT_WINDOW_MS = 60_000;
const GENERAL_RATE_LIMIT_MAX = 120;
const TREK_RATE_LIMIT_MAX = 600;
const ipHits = new Map<string, { count: number; resetAt: number }>();

export interface ApiRuntimeContext {
  runtime: 'express' | 'serverless';
  wsAvailable: boolean;
  wsStats?: () => { activeRooms: number; activePeers: number };
  fetchImpl?: typeof fetch;
}

export function clearApiCachesForTest(): void {
  unifiedCache.clear();
  totalCacheBytes = 0;
  lastRefreshByKey.clear();
  ipHits.clear();
}

export function getApiCacheStatsForTest(): { totalBytes: number; entryCount: number; maxBytes: number } {
  return {
    totalBytes: totalCacheBytes,
    entryCount: unifiedCache.size,
    maxBytes: MAX_INSTANCE_CACHE_BYTES,
  };
}

export function getNasaApiKey(): string {
  const envKey = (process.env.NASA_API_KEY || '').trim();
  return envKey.length > 0 ? envKey : 'DEMO_KEY';
}

export function isSafeHttpsUrl(raw: unknown, allowedHosts: readonly string[]): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some((h) => host === h || host.endsWith(`.${h}`)) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Quotes >=16-digit bare JSON integers so 64-bit Gaia source_id values are never truncated by IEEE-754 numbers. */
export function parseJsonPreservingBigInts(raw: string): unknown {
  const safe = raw.replace(/([\[,:\s])(-?\d{16,})(?=[,\s\]}])/g, '$1"$2"');
  return JSON.parse(safe);
}

export function parseHorizonsVectors(resultText: string): {
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  distanceAU: number;
  distanceKm: number;
  speedKmS: number;
  epochUtc: string;
  trailSamplesAu: [number, number, number][];
} | null {
  const startIdx = resultText.indexOf('$$SOE');
  const endIdx = resultText.indexOf('$$EOE');
  if (startIdx < 0 || endIdx <= startIdx) return null;
  const block = resultText.slice(startIdx + 5, endIdx).trim();
  const lines = block
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;

  const trailSamplesAu: [number, number, number][] = [];
  let primary: {
    epochUtc: string;
    xAU: number;
    yAU: number;
    zAU: number;
    vxAuDay: number;
    vyAuDay: number;
    vzAuDay: number;
  } | null = null;

  for (const line of lines) {
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < 8) continue;
    const [xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay] = cols.slice(2, 8).map(Number);
    if (![xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay].every(Number.isFinite)) continue;
    trailSamplesAu.push([xAU, yAU, zAU]);
    if (!primary) {
      primary = { epochUtc: cols[1] || '', xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay };
    }
  }
  if (!primary) return null;
  const distanceAU = Math.hypot(primary.xAU, primary.yAU, primary.zAU);
  const speedAuDay = Math.hypot(primary.vxAuDay, primary.vyAuDay, primary.vzAuDay);
  return {
    ...primary,
    distanceAU,
    distanceKm: distanceAU * AU_KM,
    speedKmS: (speedAuDay * AU_KM) / SECONDS_PER_DAY,
    trailSamplesAu: trailSamplesAu.slice(0, 28),
  };
}

export interface RawExoplanetRow {
  pl_name?: string | null;
  hostname?: string | null;
  sy_dist?: number | null;
  pl_rade?: number | null;
  pl_bmasse?: number | null;
  pl_orbper?: number | null;
  pl_orbsmax?: number | null;
  pl_eqt?: number | null;
  pl_insol?: number | null;
  st_teff?: number | null;
  st_rad?: number | null;
  st_spectype?: string | null;
  disc_year?: number | null;
  discoverymethod?: string | null;
  disc_facility?: string | null;
}

export function normalizeExoRow(r: RawExoplanetRow): NormalizedExoplanet | null {
  if (!r.pl_name || !r.hostname) return null;
  const distPc = Number(r.sy_dist);
  const radiusEarth = Number(r.pl_rade);
  const eqTempK = Number(r.pl_eqt);
  if (!Number.isFinite(distPc) || !Number.isFinite(radiusEarth) || !Number.isFinite(eqTempK)) {
    return null;
  }
  const massRaw = Number(r.pl_bmasse);
  const estMass =
    Number.isFinite(massRaw) && massRaw > 0
      ? massRaw
      : Math.pow(radiusEarth, radiusEarth < 1.6 ? 3.2 : 2.1);
  const starTempRaw = Number(r.st_teff);
  const starRadRaw = Number(r.st_rad);
  const orbPerRaw = Number(r.pl_orbper);
  const smaxRaw = Number(r.pl_orbsmax);
  const insolRaw = Number(r.pl_insol);
  return {
    name: String(r.pl_name).trim(),
    hostStar: String(r.hostname).trim(),
    distanceLy: Math.round(distPc * 3.26156 * 100) / 100,
    radiusEarth: Math.round(radiusEarth * 100) / 100,
    massEarth: Math.round(estMass * 100) / 100,
    orbitalPeriodDays: Number.isFinite(orbPerRaw) && orbPerRaw > 0 ? Math.round(orbPerRaw * 1000) / 1000 : 30,
    semiMajorAxisAu: Number.isFinite(smaxRaw) && smaxRaw > 0 ? Math.round(smaxRaw * 10000) / 10000 : 0.15,
    eqTempK: Math.round(eqTempK),
    insolationFlux:
      Number.isFinite(insolRaw) && insolRaw > 0
        ? Math.round(insolRaw * 100) / 100
        : Math.max(0.01, Math.round(Math.pow(eqTempK / 255, 4) * 100) / 100),
    starTempK: Number.isFinite(starTempRaw) && starTempRaw > 1000 ? Math.round(starTempRaw) : 4800,
    starRadiusSolar: Number.isFinite(starRadRaw) && starRadRaw > 0.05 ? Math.round(starRadRaw * 1000) / 1000 : 0.75,
    spectralType: typeof r.st_spectype === 'string' && r.st_spectype.trim() ? r.st_spectype.trim() : 'Main Seq',
    discoveryYear: Number.isFinite(Number(r.disc_year)) ? Number(r.disc_year) : 2020,
    discoveryMethod: typeof r.discoverymethod === 'string' && r.discoverymethod.trim() ? r.discoverymethod.trim() : 'Transit',
    discoveryFacility:
      typeof r.disc_facility === 'string' && r.disc_facility.trim()
        ? r.disc_facility.trim()
        : 'NASA Exoplanet Archive',
  };
}

export function filterFallbackExoplanets(filter: string, q: string, limit: number): NormalizedExoplanet[] {
  const ql = q.toLowerCase();
  return FALLBACK_EXOPLANETS.filter((p) => {
    if (ql && !p.name.toLowerCase().includes(ql) && !p.hostStar.toLowerCase().includes(ql)) return false;
    if (filter === 'habitable') return p.eqTempK >= 180 && p.eqTempK <= 320 && p.radiusEarth <= 2.2;
    if (filter === 'rocky') return p.radiusEarth <= 1.8;
    if (filter === 'nearby') return p.distanceLy <= 100;
    if (filter === 'hot') return p.eqTempK >= 1000;
    if (filter === 'lava') return p.eqTempK >= 1100 && p.radiusEarth <= 3.0;
    if (filter === 'ocean') return p.eqTempK >= 220 && p.eqTempK <= 380 && p.radiusEarth >= 1.5 && p.radiusEarth <= 3.5;
    if (filter === 'ice') return p.eqTempK < 195 && p.radiusEarth <= 3.5;
    if (filter === 'gas') return p.radiusEarth > 3.5;
    return true;
  })
    .sort((a, b) => (filter === 'nearest' || filter === 'nearby' ? a.distanceLy - b.distanceLy : 0))
    .slice(0, limit);
}

export function validateTrekTileCoords(
  spec: TrekLayerSpec,
  z: number,
  row: number,
  col: number
): boolean {
  if (!Number.isInteger(z) || !Number.isInteger(row) || !Number.isInteger(col)) return false;
  if (z < 0 || z > spec.maxZoom) return false;
  const rows = 1 << z;
  const cols = rows * 2;
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

function deleteCacheEntry(cacheKey: string): void {
  const existing = unifiedCache.get(cacheKey);
  if (!existing) return;
  unifiedCache.delete(cacheKey);
  totalCacheBytes = Math.max(0, totalCacheBytes - existing.bytes);
}

function putCacheEntry(cacheKey: string, entry: CachePoolEntry): void {
  deleteCacheEntry(cacheKey);
  if (entry.bytes <= 0 || entry.bytes > MAX_UPSTREAM_RESPONSE_BYTES) {
    return;
  }
  while (totalCacheBytes + entry.bytes > MAX_INSTANCE_CACHE_BYTES && unifiedCache.size > 0) {
    const oldestKey = unifiedCache.keys().next().value;
    if (!oldestKey) break;
    deleteCacheEntry(oldestKey);
  }
  if (totalCacheBytes + entry.bytes <= MAX_INSTANCE_CACHE_BYTES) {
    unifiedCache.set(cacheKey, entry);
    totalCacheBytes += entry.bytes;
  }
}

function getCached<T>(key: string, allowBypass: boolean): T | null {
  const cacheKey = `json:${key}`;
  const entry = unifiedCache.get(cacheKey);
  if (!entry || entry.kind !== 'json') return null;
  if (Date.now() > entry.expiresAt) {
    deleteCacheEntry(cacheKey);
    return null;
  }
  if (allowBypass) {
    const last = lastRefreshByKey.get(key) ?? 0;
    if (Date.now() - last >= REFRESH_COOLDOWN_MS) {
      lastRefreshByKey.set(key, Date.now());
      return null;
    }
  }
  // Promote MRU
  unifiedCache.delete(cacheKey);
  unifiedCache.set(cacheKey, entry);
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  const cacheKey = `json:${key}`;
  let bytes = 0;
  try {
    bytes = Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return;
  }
  putCacheEntry(cacheKey, {
    kind: 'json',
    value,
    expiresAt: Date.now() + ttlMs,
    bytes,
  });
}

function getCachedBinary(pool: 'trek' | 'hips', key: string): { buf: Buffer; mime: string } | null {
  const cacheKey = `${pool}:${key}`;
  const entry = unifiedCache.get(cacheKey);
  if (!entry || entry.kind !== 'binary') return null;
  if (Date.now() > entry.expiresAt) {
    deleteCacheEntry(cacheKey);
    return null;
  }
  unifiedCache.delete(cacheKey);
  unifiedCache.set(cacheKey, entry);
  return { buf: entry.buf, mime: entry.mime };
}

function setCachedBinary(pool: 'trek' | 'hips', key: string, buf: Buffer, mime: string, ttlMs = 86_400_000): void {
  putCacheEntry(`${pool}:${key}`, {
    kind: 'binary',
    buf,
    mime,
    expiresAt: Date.now() + ttlMs,
    bytes: buf.byteLength,
  });
}

function checkRateLimit(
  req: IncomingMessage,
  bucketType: 'general' | 'trek'
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const fwd = req.headers['x-forwarded-for'];
  const ip =
    (typeof fwd === 'string' ? fwd.split(',')[0]?.trim() : Array.isArray(fwd) ? fwd[0]?.trim() : '') ||
    req.socket?.remoteAddress ||
    'unknown';
  const key = `${bucketType}:${ip}`;
  const maxHits = bucketType === 'trek' ? TREK_RATE_LIMIT_MAX : GENERAL_RATE_LIMIT_MAX;
  const now = Date.now();
  const entry = ipHits.get(key);

  if (!entry || now >= entry.resetAt) {
    if (ipHits.size > 4000) ipHits.clear();
    ipHits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0, remaining: maxHits - 1 };
  }

  entry.count += 1;
  if (entry.count > maxHits) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      remaining: 0,
    };
  }
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxHits - entry.count) };
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cacheControl: string
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(body));
}

function buildCacheHeader(bypass: boolean, sMaxAgeSec: number, staleSec = sMaxAgeSec * 2): string {
  if (bypass) return 'no-store, max-age=0';
  return `public, s-maxage=${sMaxAgeSec}, stale-while-revalidate=${staleSec}`;
}

class UpstreamPayloadTooLargeError extends Error {
  constructor(bytes: number) {
    super(`Upstream response exceeded ${MAX_UPSTREAM_RESPONSE_BYTES} byte limit (${bytes})`);
    this.name = 'UpstreamPayloadTooLargeError';
  }
}

async function readResponseBufferBounded(
  res: Response,
  controller: AbortController,
  maxBytes = MAX_UPSTREAM_RESPONSE_BYTES
): Promise<Buffer> {
  const rawContentLen = res.headers?.get?.('content-length');
  if (rawContentLen) {
    const declared = Number(rawContentLen);
    if (Number.isFinite(declared) && declared > maxBytes) {
      controller.abort();
      try {
        await res.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      throw new UpstreamPayloadTooLargeError(declared);
    }
  }

  const body = res.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          controller.abort();
          try {
            await reader.cancel();
          } catch {
            // Ignore stream cancellation error
          }
          throw new UpstreamPayloadTooLargeError(total);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total);
  }

  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new UpstreamPayloadTooLargeError(ab.byteLength);
  }
  return Buffer.from(ab);
}

async function fetchUpstreamWithTimeoutAndLimit(
  url: string,
  fetchImpl: typeof fetch,
  init: RequestInit = {},
  timeoutMs = 8000,
  maxBytes = MAX_UPSTREAM_RESPONSE_BYTES
): Promise<{ ok: boolean; status: number; buf: Buffer; tooLarge: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      try {
        await res.body?.cancel();
      } catch {
        // Ignore body drain error on non-OK status
      }
      return { ok: false, status: res.status, buf: Buffer.alloc(0), tooLarge: false };
    }
    const buf = await readResponseBufferBounded(res, controller, maxBytes);
    return { ok: true, status: res.status, buf, tooLarge: false };
  } catch (err) {
    if (err instanceof UpstreamPayloadTooLargeError) {
      return { ok: false, status: 502, buf: Buffer.alloc(0), tooLarge: true };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const upstream = await fetchUpstreamWithTimeoutAndLimit(
    url,
    fetchImpl,
    { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } },
    timeoutMs
  );
  let data: unknown = null;
  if (upstream.ok && upstream.buf.byteLength > 0) {
    try {
      data = JSON.parse(upstream.buf.toString('utf8'));
    } catch {
      data = null;
    }
  }
  return { ok: upstream.ok, status: upstream.status, data };
}

function safeParseRequestUrl(req: IncomingMessage): URL | null {
  try {
    const rawReqUrl = (req as { originalUrl?: string }).originalUrl || req.url || '/';
    const rawHost = Array.isArray(req.headers?.host) ? req.headers.host[0] : req.headers?.host;
    const sanitizedHost =
      typeof rawHost === 'string' && /^[a-zA-Z0-9.\-:\[\]]+$/.test(rawHost.trim())
        ? rawHost.trim()
        : 'localhost';
    return new URL(rawReqUrl, `https://${sanitizedHost}`);
  } catch {
    return null;
  }
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  ctx: ApiRuntimeContext = { runtime: 'express', wsAvailable: false }
): Promise<void> {
  try {
    await handleApiRequestInner(req, res, ctx);
  } catch (err) {
    const errId = `api-${Date.now().toString(36)}`;
    console.error(`[${errId}] handleApiRequest failed:`, err instanceof Error ? err.message : 'unknown');
    if (!res.headersSent && !res.writableEnded) {
      sendJson(
        res,
        500,
        { error: 'Internal server error.', errorId: errId },
        'no-store, max-age=0'
      );
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

async function handleApiRequestInner(
  req: IncomingMessage,
  res: ServerResponse,
  ctx: ApiRuntimeContext
): Promise<void> {
  const fetchImpl = ctx.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    sendJson(res, 500, { error: 'Upstream fetch unavailable in runtime.' }, 'no-store, max-age=0');
    return;
  }
  const url = safeParseRequestUrl(req);
  if (!url) {
    sendJson(res, 400, { error: 'Malformed request URL or Host header.' }, 'no-store, max-age=0');
    return;
  }
  const rewrittenPath = url.searchParams.get('__path');
  const rawPathname =
    rewrittenPath !== null && (url.pathname === '/api' || url.pathname === '/api/' || url.pathname === '/api/index')
      ? `/api/${rewrittenPath.replace(/^\/+/, '')}`
      : url.pathname;
  const pathname = rawPathname.replace(/\/+$/, '');
  const bypass = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';

  if (pathname === '/api/health') {
    const stats = ctx.wsStats ? ctx.wsStats() : null;
    sendJson(
      res,
      200,
      {
        ok: true,
        runtime: ctx.runtime,
        wsAvailable: ctx.wsAvailable,
        wsPath: ctx.wsAvailable ? '/ws/rooms' : null,
        nasaApiKeyConfigured: Boolean((process.env.NASA_API_KEY || '').trim()),
        ...(stats ? { wsStats: stats } : {}),
      },
      'no-store, max-age=0'
    );
    return;
  }

  const isTileRoute =
    pathname.startsWith('/api/trek/tile/') || pathname.startsWith('/api/hips/');
  const rl = checkRateLimit(req, isTileRoute ? 'trek' : 'general');
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded. Please retry shortly.' }, 'no-store, max-age=0');
    return;
  }

  // ── 1. NASA Near-Earth Objects (NeoWs) ────────────────────────────────────
  if (pathname === '/api/nasa/neos') {
    const today = new Date().toISOString().slice(0, 10);
    const key = `neos:${today}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 1800, 3600));
      return;
    }

    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const { ok, status, data } = await fetchJsonWithTimeout(
        `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${apiKey}`,
        fetchImpl
      );
      if (!ok || !data || typeof data !== 'object') {
        sendJson(
          res,
          200,
          {
            source: 'offline',
            date: today,
            fetchedAt: new Date().toISOString(),
            message:
              status === 429
                ? 'NASA API rate limit reached — showing verified NASA CNEOS reference catalog.'
                : 'NASA NeoWs live feed unavailable — showing verified NASA CNEOS reference catalog.',
            neos: FALLBACK_NEOS,
          },
          'no-store, max-age=0'
        );
        return;
      }

      const rawMap = (data as { near_earth_objects?: Record<string, unknown[]> }).near_earth_objects || {};
      const dayList = Array.isArray(rawMap[today]) ? rawMap[today] : Object.values(rawMap)[0] || [];
      const neos = dayList.slice(0, 20).map((item) => {
        const obj = item as Record<string, unknown>;
        const est = (obj.estimated_diameter as { meters?: { estimated_diameter_min?: number; estimated_diameter_max?: number } })?.meters;
        const approaches = Array.isArray(obj.close_approach_data) ? (obj.close_approach_data as Record<string, unknown>[]) : [];
        const first = approaches[0] || {};
        const miss = (first.miss_distance as { lunar?: string; kilometers?: string }) || {};
        const vel = (first.relative_velocity as { kilometers_per_second?: string }) || {};
        return {
          id: String(obj.id || ''),
          name: String(obj.name || 'Unnamed NEO').replace(/[()]/g, '').trim(),
          hazardous: Boolean(obj.is_potentially_hazardous_asteroid),
          diameterMinM: Math.round(Number(est?.estimated_diameter_min || 0)),
          diameterMaxM: Math.round(Number(est?.estimated_diameter_max || 0)),
          missLunar: Number(Number(miss.lunar || 0).toFixed(2)),
          missKm: Math.round(Number(miss.kilometers || 0)),
          velocityKmS: Number(Number(vel.kilometers_per_second || 0).toFixed(2)),
          approachTime: String(first.close_approach_date_full || today),
        };
      });
      neos.sort((a, b) => a.missLunar - b.missLunar);

      const payload = {
        source: 'live',
        date: today,
        fetchedAt: new Date().toISOString(),
        neos,
      };
      setCached(key, payload, 45 * 60 * 1000);
      sendJson(res, 200, payload, buildCacheHeader(bypass, 1800, 3600));
      return;
    } catch {
      sendJson(
        res,
        200,
        {
          source: 'offline',
          date: today,
          fetchedAt: new Date().toISOString(),
          message: 'NASA NeoWs live feed unavailable — showing verified NASA CNEOS reference catalog.',
          neos: FALLBACK_NEOS,
        },
        'no-store, max-age=0'
      );
      return;
    }
  }

  // ── 2. NASA Astronomy Picture of the Day (APOD) ───────────────────────────
  if (pathname === '/api/nasa/apod') {
    const key = 'apod:latest';
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 3600, 7200));
      return;
    }

    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const { ok, status, data } = await fetchJsonWithTimeout(
        `https://api.nasa.gov/planetary/apod?api_key=${apiKey}&thumbs=true`,
        fetchImpl
      );
      if (ok && data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        const imageUrl =
          d.media_type === 'image'
            ? isSafeHttpsUrl(d.url, APOD_ALLOWED_HOSTS)
            : isSafeHttpsUrl(d.thumbnail_url, APOD_ALLOWED_HOSTS);
        const payload = {
          source: 'live',
          fetchedAt: new Date().toISOString(),
          apod: {
            date: String(d.date || ''),
            title: String(d.title || 'Astronomy Picture of the Day'),
            explanation: String(d.explanation || ''),
            mediaType: String(d.media_type || 'image'),
            imageUrl,
            copyright: typeof d.copyright === 'string' ? d.copyright.trim() : 'Public Domain / NASA',
          },
        };
        setCached(key, payload, 60 * 60 * 1000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }

      // Secondary live archive lookup via NASA Image Library if APOD rate-limited
      try {
        const libResp = await fetchJsonWithTimeout(
          'https://images-api.nasa.gov/search?q=Carina+Nebula+Hubble+mystic+mountain&media_type=image&page_size=2',
          fetchImpl,
          7000
        );
        const libItems = (libResp.data as { collection?: { items?: unknown[] } } | null)?.collection?.items;
        const first = Array.isArray(libItems)
          ? (libItems[0] as {
              data?: Array<{ title?: string; description?: string; date_created?: string; center?: string; secondary_creator?: string }>;
              links?: Array<{ href?: string; rel?: string }>;
            })
          : null;
        const meta = first?.data?.[0];
        const rawHref = first?.links?.find((l) => l.rel === 'preview' && l.href)?.href ?? null;
        const liveImg = rawHref
          ? isSafeHttpsUrl(rawHref.replace(/^http:\/\//i, 'https://'), NASA_MEDIA_HOSTS)
          : null;
        if (meta?.title && liveImg) {
          const payload = {
            source: 'live',
            fetchedAt: new Date().toISOString(),
            message:
              status === 429
                ? 'NASA APOD rate-limited — displaying live NASA Image Library observation.'
                : undefined,
            apod: {
              date: String(meta.date_created || '').slice(0, 10) || 'NASA Archive',
              title: String(meta.title).trim(),
              explanation: String(meta.description || '').replace(/<[^>]*>/g, '').trim().slice(0, 520),
              mediaType: 'image',
              imageUrl: liveImg,
              copyright: String(meta.secondary_creator || `Public Domain / NASA ${meta.center || 'STScI'}`),
            },
          };
          setCached(key, payload, 60 * 60 * 1000);
          sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
          return;
        }
      } catch {
        // Fall through to offline reference
      }

      sendJson(
        res,
        200,
        {
          source: 'offline',
          fetchedAt: new Date().toISOString(),
          message:
            status === 429
              ? 'NASA API rate limit reached — displaying verified NASA SDO photosphere reference.'
              : 'NASA APOD live feed unavailable — displaying verified NASA SDO photosphere reference.',
          apod: {
            date: 'Reference Archive',
            title: 'Solar Photosphere Granulation & Active Regions (NASA SDO)',
            explanation:
              'High-resolution equirectangular observation of the Sun’s convective photosphere captured by NASA’s Solar Dynamics Observatory. Millions of boiling plasma granules continuously transport thermal energy from the solar interior into the chromosphere and corona.',
            mediaType: 'image',
            imageUrl: '/textures/sun.jpg',
            copyright: 'Public Domain / NASA SDO',
          },
        },
        'no-store, max-age=0'
      );
      return;
    } catch {
      sendJson(
        res,
        200,
        {
          source: 'offline',
          fetchedAt: new Date().toISOString(),
          message: 'NASA APOD live feed unavailable — displaying verified NASA SDO photosphere reference.',
          apod: {
            date: 'Reference Archive',
            title: 'Solar Photosphere Granulation & Active Regions (NASA SDO)',
            explanation:
              'High-resolution equirectangular observation of the Sun’s convective photosphere captured by NASA’s Solar Dynamics Observatory.',
            mediaType: 'image',
            imageUrl: '/textures/sun.jpg',
            copyright: 'Public Domain / NASA SDO',
          },
        },
        'no-store, max-age=0'
      );
      return;
    }
  }

  // ── 3. DSCOVR EPIC Full-Disc Earth Imagery ────────────────────────────────
  if (pathname === '/api/nasa/epic') {
    const key = 'epic:natural';
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 3600, 7200));
      return;
    }

    try {
      const { ok, data } = await fetchJsonWithTimeout('https://epic.gsfc.nasa.gov/api/natural', fetchImpl);
      if (ok && Array.isArray(data) && data.length > 0) {
        const latest = data[data.length - 1] as Record<string, unknown>;
        const rawDate = String(latest.date || '');
        const imageName = String(latest.image || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const dateMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const imageUrl =
          dateMatch && imageName
            ? `https://epic.gsfc.nasa.gov/archive/natural/${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}/jpg/${imageName}.jpg`
            : null;
        const coords = (latest.centroid_coordinates as { lat?: number; lon?: number }) || {};
        const payload = {
          source: 'live',
          fetchedAt: new Date().toISOString(),
          epic: {
            date: rawDate,
            caption: String(latest.caption || 'DSCOVR EPIC Earth observation from Sun–Earth L1'),
            imageUrl,
            lat: Number(Number(coords.lat || 0).toFixed(2)),
            lon: Number(Number(coords.lon || 0).toFixed(2)),
          },
        };
        setCached(key, payload, 60 * 60 * 1000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }
    } catch {
      // fall through
    }

    sendJson(
      res,
      200,
      {
        source: 'offline',
        fetchedAt: new Date().toISOString(),
        message: 'DSCOVR EPIC live feed unavailable — showing NASA Visible Earth reference composite.',
        epic: {
          date: 'Reference Observation',
          caption: 'NASA Visible Earth / DSCOVR L1 reference sunlit Earth composite (1.5 million km sunward).',
          imageUrl: '/textures/earth_daymap.jpg',
          lat: 12.4,
          lon: -42.8,
        },
      },
      'no-store, max-age=0'
    );
    return;
  }

  // ── 4. JPL Horizons State Vectors ─────────────────────────────────────────
  if (pathname === '/api/jpl/horizons') {
    const missionParam = (url.searchParams.get('mission') || 'voyager1').toLowerCase();
    const includeArc = url.searchParams.get('arc') === '1';
    const targets =
      missionParam === 'all'
        ? Object.keys(HORIZONS_MISSION_ALLOWLIST)
        : missionParam in HORIZONS_MISSION_ALLOWLIST
          ? [missionParam]
          : null;

    if (!targets) {
      sendJson(res, 400, { error: 'Unknown mission identifier.' }, 'no-store, max-age=0');
      return;
    }

    const now = new Date();
    const results: Record<string, unknown> = {};
    let liveCount = 0;

    await Promise.all(
      targets.map(async (id) => {
        const cacheKey = `horizons:${id}:${includeArc ? 'arc' : 'pt'}`;
        const hit = getCached(cacheKey, bypass);
        if (hit) {
          results[id] = hit;
          if ((hit as { source?: string }).source === 'live') liveCount++;
          return;
        }

        const spec = HORIZONS_MISSION_ALLOWLIST[id];
        const baseDate = spec.endIso ? new Date(`${spec.endIso}:00Z`) : now;
        const startDate = includeArc
          ? new Date(baseDate.getTime() - spec.arcDays * 86_400_000 * 0.5)
          : baseDate;
        const stopDate = includeArc
          ? new Date(
              Math.min(
                spec.endIso ? baseDate.getTime() : Infinity,
                baseDate.getTime() + spec.arcDays * 86_400_000 * 0.5
              )
            )
          : new Date(baseDate.getTime() + 60 * 60 * 1000);
        const startIso = startDate.toISOString().slice(0, 16);
        const stopIso = stopDate.toISOString().slice(0, 16);

        const qs = new URLSearchParams({
          format: 'json',
          COMMAND: `'${spec.command}'`,
          EPHEM_TYPE: 'VECTORS',
          CENTER: `'${spec.center}'`,
          START_TIME: `'${startIso}'`,
          STOP_TIME: `'${stopIso}'`,
          STEP_SIZE: `'${includeArc ? spec.arcStep : '1 h'}'`,
          OUT_UNITS: `'AU-D'`,
          VEC_TABLE: `'2'`,
          CSV_FORMAT: `'YES'`,
        });

        const buildFallback = () => {
          const rv = HORIZONS_REFERENCE_VECTORS[id];
          return rv
            ? {
                id,
                name: spec.name,
                source: rv.source ?? 'offline',
                reference: rv.ref,
                xAU: rv.xAU,
                yAU: rv.yAU,
                zAU: rv.zAU,
                vxAuDay: rv.vxAuDay,
                vyAuDay: rv.vyAuDay,
                vzAuDay: rv.vzAuDay,
                distanceAU: rv.distanceAU,
                distanceKm: rv.distanceAU * AU_KM,
                speedKmS: rv.speedKmS,
                epochUtc: rv.epochUtc ?? 'JPL Reference Snapshot',
                validityNote: rv.note ?? spec.note ?? null,
                trailSamplesAu: [],
              }
            : { id, name: spec.name, source: 'offline' };
        };

        try {
          const { ok, data } = await fetchJsonWithTimeout(
            `https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`,
            fetchImpl,
            7000
          );
          const resultText =
            ok && data && typeof data === 'object'
              ? String((data as { result?: string }).result || '')
              : '';
          const parsed = parseHorizonsVectors(resultText);
          if (parsed) {
            const entry = {
              id,
              name: spec.name,
              source: spec.endIso ? 'historical' : 'live',
              reference: spec.center === '500@10' ? 'Heliocentric' : 'Geocentric',
              validityNote: spec.note ?? null,
              ...parsed,
            };
            setCached(cacheKey, entry, (spec.endIso ? 24 * 60 : 30) * 60 * 1000);
            results[id] = entry;
            if (!spec.endIso) liveCount++;
            return;
          }
        } catch {
          // ignore and use reference snapshot
        }

        results[id] = buildFallback();
      })
    );

    sendJson(
      res,
      200,
      {
        source: liveCount > 0 ? 'live' : 'offline',
        fetchedAt: now.toISOString(),
        missions: results,
      },
      liveCount > 0 ? buildCacheHeader(bypass, 1800, 3600) : 'no-store, max-age=0'
    );
    return;
  }

  // ── 5. NASA Image & Video Library ─────────────────────────────────────────
  if (pathname === '/api/nasa/media') {
    const rawQ = url.searchParams.get('q') || '';
    const q = rawQ.replace(/[^\w\s\-+.'"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!q) {
      sendJson(res, 400, { error: 'Missing search query', items: [] }, 'no-store, max-age=0');
      return;
    }
    const rawType = (url.searchParams.get('type') || 'image').toLowerCase();
    const mediaType = rawType === 'video' ? 'video' : rawType === 'all' ? 'image,video' : 'image';
    const limit = Math.max(1, Math.min(12, Number(url.searchParams.get('limit')) || 4));
    const key = `nasa-media:${mediaType}:${limit}:${q.toLowerCase()}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }

    try {
      const qs = new URLSearchParams({ q, media_type: mediaType, page_size: String(limit) });
      const { ok, data } = await fetchJsonWithTimeout(
        `https://images-api.nasa.gov/search?${qs.toString()}`,
        fetchImpl,
        8500
      );
      if (!ok || !data || typeof data !== 'object') {
        sendJson(res, 200, { source: 'offline', query: q, items: [] }, 'no-store, max-age=0');
        return;
      }
      const rawItems = (data as { collection?: { items?: unknown[] } }).collection?.items;
      const list = Array.isArray(rawItems) ? rawItems : [];
      const items = list
        .map((entry) => {
          const obj = entry as {
            data?: Array<{
              nasa_id?: string;
              title?: string;
              description?: string;
              date_created?: string;
              center?: string;
              media_type?: string;
              photographer?: string;
              secondary_creator?: string;
            }>;
            links?: Array<{ href?: string; rel?: string; render?: string }>;
          };
          const meta = obj.data?.[0];
          if (!meta?.nasa_id || !meta?.title) return null;
          const previewLink =
            obj.links?.find((l) => l.rel === 'preview' && l.href)?.href ??
            obj.links?.find((l) => l.render === 'image' && l.href)?.href ??
            null;
          const safeThumb = previewLink
            ? isSafeHttpsUrl(previewLink.replace(/^http:\/\//i, 'https://'), NASA_MEDIA_HOSTS)
            : null;
          if (!safeThumb) return null;
          const rawDesc = String(meta.description || '').replace(/<[^>]*>/g, '').trim();
          return {
            nasaId: String(meta.nasa_id),
            title: String(meta.title).trim(),
            description: rawDesc.length > 420 ? `${rawDesc.slice(0, 417)}...` : rawDesc,
            dateCreated: String(meta.date_created || '').slice(0, 10),
            center: String(meta.center || 'NASA'),
            credit: String(meta.secondary_creator || meta.photographer || `NASA / ${meta.center || 'Public Archive'}`),
            mediaType: meta.media_type === 'video' ? 'video' : 'image',
            thumbUrl: safeThumb,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, limit);

      const payload = { source: 'live', query: q, fetchedAt: new Date().toISOString(), items };
      setCached(key, payload, 6 * 60 * 60 * 1000);
      sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
      return;
    } catch {
      sendJson(res, 200, { source: 'offline', query: q, items: [] }, 'no-store, max-age=0');
      return;
    }
  }

  if (pathname === '/api/nasa/video-src') {
    const rawId = (url.searchParams.get('nasaId') || '').trim();
    if (!rawId || rawId.length > 140 || /[\\/?#&]/.test(rawId) || rawId.includes('..')) {
      sendJson(res, 400, { error: 'Invalid nasaId', videoUrl: null }, 'no-store, max-age=0');
      return;
    }
    const key = `nasa-video:${rawId}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 43200, 86400));
      return;
    }
    try {
      const { ok, data } = await fetchJsonWithTimeout(
        `https://images-api.nasa.gov/asset/${encodeURIComponent(rawId)}`,
        fetchImpl,
        8500
      );
      if (!ok || !data || typeof data !== 'object') {
        sendJson(res, 200, { videoUrl: null }, 'no-store, max-age=0');
        return;
      }
      const rawItems = (data as { collection?: { items?: Array<{ href?: string }> } }).collection?.items ?? [];
      const hrefs = rawItems
        .map((it) => (typeof it?.href === 'string' ? it.href.replace(/^http:\/\//i, 'https://') : ''))
        .filter((h) => h.toLowerCase().endsWith('.mp4'))
        .map((h) => isSafeHttpsUrl(h, NASA_MEDIA_HOSTS))
        .filter((h): h is string => h !== null);

      const pick =
        hrefs.find((h) => /~medium\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~small\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~mobile\.mp4$/i.test(h)) ??
        hrefs[0] ??
        null;

      const payload = { videoUrl: pick };
      if (pick) setCached(key, payload, 12 * 60 * 60 * 1000);
      sendJson(res, 200, payload, pick ? buildCacheHeader(bypass, 43200, 86400) : 'no-store, max-age=0');
      return;
    } catch {
      sendJson(res, 200, { videoUrl: null }, 'no-store, max-age=0');
      return;
    }
  }

  // ── 6. NASA Exoplanet Archive TAP Proxy ───────────────────────────────────
  if (pathname === '/api/exoplanets') {
    const rawFilter = (url.searchParams.get('filter') || 'all').trim().toLowerCase();
    const filter = EXO_FILTERS.has(rawFilter) ? rawFilter : 'all';
    const rawQ = (url.searchParams.get('q') || '').trim();
    const safeQ = rawQ.replace(/[^a-zA-Z0-9\s.+\-']/g, '').slice(0, 60);
    const limitNum = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(limitNum) ? Math.max(1, Math.min(48, Math.round(limitNum))) : 24;

    const cacheKey = `exoplanets:${filter}:${safeQ.toLowerCase()}:${limit}`;
    const hit = getCached<{ source: string; planets: NormalizedExoplanet[] }>(cacheKey, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }

    const whereParts: string[] = [
      'pl_rade is not null',
      'pl_eqt is not null',
      'sy_dist is not null',
      'sy_dist > 0',
      'pl_rade > 0.2',
    ];
    if (filter === 'habitable') whereParts.push('pl_eqt between 180 and 320', 'pl_rade <= 2.2');
    else if (filter === 'rocky') whereParts.push('pl_rade <= 1.8');
    else if (filter === 'nearby') whereParts.push('sy_dist <= 31');
    else if (filter === 'hot') whereParts.push('pl_eqt >= 1000');
    else if (filter === 'lava') whereParts.push('pl_eqt >= 1100', 'pl_rade <= 3.0');
    else if (filter === 'ocean') whereParts.push('pl_eqt between 220 and 380', 'pl_rade between 1.5 and 3.5');
    else if (filter === 'ice') whereParts.push('pl_eqt < 195', 'pl_rade <= 3.5');
    else if (filter === 'gas') whereParts.push('pl_rade > 3.5');

    if (safeQ.length > 0) {
      const escaped = safeQ.replace(/'/g, "''").toUpperCase();
      whereParts.push(`(upper(pl_name) like '%${escaped}%' or upper(hostname) like '%${escaped}%')`);
    }

    const orderBy =
      filter === 'nearest' || filter === 'nearby'
        ? 'sy_dist asc'
        : filter === 'lava' || filter === 'hot'
          ? 'pl_eqt desc'
          : filter === 'habitable'
            ? 'sy_dist asc'
            : 'disc_year desc, sy_dist asc';

    const adql = `select top ${limit} pl_name,hostname,sy_dist,pl_rade,pl_bmasse,pl_orbper,pl_orbsmax,pl_eqt,pl_insol,st_teff,st_rad,st_spectype,disc_year,discoverymethod,disc_facility from pscomppars where ${whereParts.join(' and ')} order by ${orderBy}`;
    const tapUrl = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(adql)}&format=json`;

    try {
      const { ok, data } = await fetchJsonWithTimeout(tapUrl, fetchImpl, 9000);
      if (ok && Array.isArray(data)) {
        const normalized = data
          .map((row) => normalizeExoRow(row as RawExoplanetRow))
          .filter((item): item is NormalizedExoplanet => item !== null);

        let finalList = normalized;
        if (filter === 'all' && safeQ.length === 0) {
          const seen = new Set<string>();
          const merged: NormalizedExoplanet[] = [];
          for (const p of [...FALLBACK_EXOPLANETS.slice(0, 8), ...normalized]) {
            const k = p.name.toLowerCase();
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(p);
            }
          }
          finalList = merged.slice(0, limit);
        }

        const payload = { source: 'live', planets: finalList };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
        return;
      }
    } catch {
      // Fall through cleanly to unified verified archive subset
    }

    const fallback = filterFallbackExoplanets(filter, safeQ, limit);
    sendJson(res, 200, { source: 'fallback', planets: fallback }, 'no-store, max-age=0');
    return;
  }

  // ── 7. ESA Gaia DR3 TAP Cone-Search Proxy ─────────────────────────────────
  if (pathname === '/api/gaia/cone') {
    const raRaw = Number(url.searchParams.get('ra'));
    const decRaw = Number(url.searchParams.get('dec'));
    const radRaw = Number(url.searchParams.get('radius') ?? 4);
    const magRaw = Number(url.searchParams.get('maxMag') ?? 11.5);
    const limRaw = Number(url.searchParams.get('limit') ?? 450);

    if (!Number.isFinite(raRaw) || !Number.isFinite(decRaw)) {
      sendJson(res, 400, { error: 'Invalid numeric ra/dec parameters.' }, 'no-store, max-age=0');
      return;
    }

    const ra = ((raRaw % 360) + 360) % 360;
    const dec = Math.max(-90, Math.min(90, decRaw));
    const radius = Number.isFinite(radRaw) ? Math.max(0.25, Math.min(12, radRaw)) : 4;
    const maxMag = Number.isFinite(magRaw) ? Math.max(4, Math.min(15.5, magRaw)) : 11.5;
    const limit = Number.isFinite(limRaw) ? Math.max(1, Math.min(1500, Math.round(limRaw))) : 450;

    const cacheKey = `gaia:${ra.toFixed(1)}:${dec.toFixed(1)}:${radius.toFixed(1)}:${maxMag.toFixed(1)}:${limit}`;
    const cached = getCached<{ source: string; stars: unknown[] }>(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, buildCacheHeader(bypass, 3600, 7200));
      return;
    }

    const adql = [
      `SELECT TOP ${limit}`,
      `source_id, ra, dec, parallax, parallax_over_error, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp`,
      `FROM gaiadr3.gaia_source`,
      `WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${ra.toFixed(4)}, ${dec.toFixed(4)}, ${radius.toFixed(3)}))`,
      `AND phot_g_mean_mag <= ${maxMag.toFixed(2)}`,
      `AND parallax IS NOT NULL AND parallax > 0.05 AND parallax_over_error > 10`,
      `ORDER BY phot_g_mean_mag ASC`,
    ].join(' ');

    try {
      const body = new URLSearchParams({
        REQUEST: 'doQuery',
        LANG: 'ADQL',
        FORMAT: 'json',
        PHASE: 'RUN',
        QUERY: adql,
      });
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        'https://gea.esac.esa.int/tap-server/tap/sync',
        fetchImpl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT,
          },
          body: body.toString(),
        },
        9000
      );

      if (upstream.ok) {
        const rawText = upstream.buf.toString('utf8');
        const json = parseJsonPreservingBigInts(rawText) as {
          metadata?: Array<{ name: string }>;
          data?: Array<Array<string | number | null>>;
        };
        const cols = (json.metadata ?? []).map((m) => m.name);
        const rows = (json.data ?? []).map((arr) => {
          const obj: Record<string, string | number | null> = {};
          for (let i = 0; i < cols.length; i++) obj[cols[i]] = arr[i] ?? null;
          return obj;
        });
        const payload = { source: 'live', epoch: 'J2016.0', catalog: 'gaiadr3', syncCap: 2000, count: rows.length, stars: rows };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }
    } catch {
      // Fall through cleanly
    }

    sendJson(
      res,
      200,
      { source: 'offline', epoch: 'J2016.0', catalog: 'gaiadr3', count: 0, stars: [] },
      'no-store, max-age=0'
    );
    return;
  }

  // ── 8. NASA Solar System Treks WMTS Terrain Tile Proxy ────────────────────
  const trekMatch = pathname.match(/^\/api\/trek\/tile\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)$/);
  if (trekMatch) {
    const [, layerId, zStr, rStr, cStr] = trekMatch;
    const spec = TREK_LAYER_ALLOWLIST[layerId];
    if (!spec) {
      sendJson(res, 400, { error: 'Unknown NASA Trek layer.' }, 'no-store, max-age=0');
      return;
    }
    const z = Number(zStr);
    const row = Number(rStr);
    const col = Number(cStr);
    if (!validateTrekTileCoords(spec, z, row, col)) {
      sendJson(res, 400, { error: 'Invalid WMTS tile coordinates.' }, 'no-store, max-age=0');
      return;
    }

    const tileKey = `${spec.body}:${layerId}:EQ:default028mm:${z}:${row}:${col}`;
    const hit = bypass ? null : getCachedBinary('trek', tileKey);
    if (hit) {
      res.statusCode = 200;
      res.setHeader('Content-Type', hit.mime);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
      res.end(hit.buf);
      return;
    }

    const tileUrl = `https://trek.nasa.gov/tiles/${spec.body}/EQ/${spec.layer}/1.0.0/default/default028mm/${z}/${row}/${col}.${spec.ext}`;
    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        tileUrl,
        fetchImpl,
        { headers: { 'User-Agent': USER_AGENT } },
        8000
      );
      if (upstream.status === 404) {
        res.statusCode = 404;
        res.setHeader('X-Trek-Status', 'no-coverage');
        res.setHeader('Cache-Control', 'public, s-maxage=3600, max-age=3600');
        res.end();
        return;
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.end();
        return;
      }
      if (upstream.buf.byteLength > 0) {
        setCachedBinary('trek', tileKey, upstream.buf, spec.mime);
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', spec.mime);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
      res.end(upstream.buf);
      return;
    } catch {
      res.statusCode = 504;
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.end();
      return;
    }
  }

  // ── 9. JPL Horizons Windowed Planetary State Vectors ─────────────────────
  if (pathname === '/api/jpl/vectors') {
    const body = (url.searchParams.get('body') || 'earth').toLowerCase();
    const naifId = HORIZONS_PLANET_NAIF_IDS[body];
    if (!naifId) {
      sendJson(res, 400, { error: 'Unknown body identifier.' }, 'no-store, max-age=0');
      return;
    }
    const startRaw = url.searchParams.get('start') || new Date().toISOString().slice(0, 10);
    const stopRaw =
      url.searchParams.get('stop') ||
      new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const stepRaw = url.searchParams.get('step') || '1d';
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const stepRe = /^\d{1,3}[dhm]$/i;
    if (!dateRe.test(startRaw) || !dateRe.test(stopRaw) || !stepRe.test(stepRaw)) {
      sendJson(res, 400, { error: 'Invalid date range or step size.' }, 'no-store, max-age=0');
      return;
    }

    const centerParam = (url.searchParams.get('center') || 'helio').toLowerCase();
    let centerFrame: 'heliocentric' | 'ssb';
    let centerNaifId: string;
    if (centerParam === 'helio' || centerParam === 'heliocentric') {
      centerFrame = 'heliocentric';
      centerNaifId = '500@10';
    } else if (centerParam === 'ssb' || centerParam === 'barycentric') {
      centerFrame = 'ssb';
      centerNaifId = '500@0';
    } else {
      sendJson(res, 400, { error: 'Invalid center frame. Use helio or ssb.' }, 'no-store, max-age=0');
      return;
    }

    const cacheKey = `horizons-vec:${centerFrame}:${body}:${startRaw}:${stopRaw}:${stepRaw}`;
    const cached = getCached(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, 'public, s-maxage=3600, max-age=1800');
      return;
    }

    const qs = new URLSearchParams({
      format: 'text',
      COMMAND: `'${naifId}'`,
      MAKE_EPHEM: 'YES',
      EPHEM_TYPE: 'VECTORS',
      CENTER: `'${centerNaifId}'`,
      REF_PLANE: `'ECLIPTIC'`,
      OUT_UNITS: `'AU-D'`,
      VEC_TABLE: `'2'`,
      CSV_FORMAT: `'YES'`,
      START_TIME: `'${startRaw}'`,
      STOP_TIME: `'${stopRaw}'`,
      STEP_SIZE: `'${stepRaw}'`,
    });

    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        `https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`,
        fetchImpl,
        { headers: { 'User-Agent': USER_AGENT } },
        8000
      );
      if (upstream.ok) {
        const text = upstream.buf.toString('utf8');
        const samples = parseHorizonsVectorWindow(text);
        if (samples.length > 0) {
          const payload = {
            bodyId: body,
            naifId,
            centerFrame,
            centerNaifId,
            source: 'horizons-live' as const,
            fetchedAtIso: new Date().toISOString(),
            samples,
          };
          setCached(cacheKey, payload, 6 * 3600_000);
          sendJson(res, 200, payload, 'public, s-maxage=3600, max-age=1800');
          return;
        }
      }
    } catch {
      // Fall through to honest analytical fallback response
    }

    sendJson(
      res,
      200,
      {
        bodyId: body,
        naifId,
        centerFrame,
        centerNaifId,
        source: 'analytical-fallback' as const,
        fetchedAtIso: new Date().toISOString(),
        samples: [],
      },
      'no-store, max-age=0'
    );
    return;
  }

  // ── 10. HiPS / HEALPix All-Sky Survey Plate Proxy (DSS2 / 2MASS) ──────────
  const hipsMatch = pathname.match(/^\/api\/hips\/([a-z0-9-]+)\/(\d)\/(\d{1,7})$/);
  if (hipsMatch) {
    const survey = hipsMatch[1] as Exclude<SkySurveyId, 'minimal-stars'>;
    const order = Number(hipsMatch[2]);
    const npix = Number(hipsMatch[3]);
    const spec = HIPS_SURVEYS[survey];
    if (!spec || !Number.isInteger(order) || order < 0 || order > spec.maxOrder) {
      sendJson(res, 400, { error: 'Invalid HiPS survey or order.' }, 'no-store, max-age=0');
      return;
    }
    const maxTiles = hipsTileCount(order);
    if (!Number.isInteger(npix) || npix < 0 || npix >= maxTiles) {
      sendJson(res, 400, { error: 'HEALPix index out of range.' }, 'no-store, max-age=0');
      return;
    }

    const tileKey = `${survey}:${order}:${npix}`;
    const hit = bypass ? null : getCachedBinary('hips', tileKey);
    if (hit) {
      res.statusCode = 200;
      res.setHeader('Content-Type', hit.mime);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
      res.end(hit.buf);
      return;
    }

    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        buildUpstreamHipsUrl(survey, order, npix),
        fetchImpl,
        { headers: { 'User-Agent': USER_AGENT } },
        7000
      );
      if (upstream.status === 404) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.end();
        return;
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.end();
        return;
      }
      const mime = spec.ext === 'png' ? 'image/png' : 'image/jpeg';
      if (upstream.buf.byteLength > 0) {
        setCachedBinary('hips', tileKey, upstream.buf, mime);
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
      res.end(upstream.buf);
      return;
    } catch {
      res.statusCode = 504;
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.end();
      return;
    }
  }

  // ── 11. CDS VizieR TAP Galaxy Catalogs (2MRS / Cosmicflows-4) ─────────────
  const catMatch = pathname.match(/^\/api\/catalog\/(2mrs|cf4)$/);
  if (catMatch) {
    const catId = catMatch[1] as '2mrs' | 'cf4';
    const limitParam = Number(url.searchParams.get('limit') || '1200');
    const limit = Math.max(50, Math.min(3000, Number.isFinite(limitParam) ? Math.floor(limitParam) : 1200));
    const cacheKey = `galaxy-cat:${catId}:${limit}`;
    const cached = getCached(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, 'public, s-maxage=86400, max-age=43200');
      return;
    }

    const adql =
      catId === '2mrs'
        ? `SELECT TOP ${limit} ID, RAJ2000, DEJ2000, cz FROM "J/ApJS/199/26/table1" WHERE cz > 100 AND cz < 35000`
        : `SELECT TOP ${limit} PGC, RAJ2000, DEJ2000, DM, Vcmb FROM "J/ApJ/944/94/table2" WHERE DM > 15 AND DM < 40`;

    try {
      const tapUrl = `https://tapvizier.cds.unistra.fr/TAPVizieR/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=tsv&QUERY=${encodeURIComponent(adql)}`;
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        tapUrl,
        fetchImpl,
        { headers: { 'User-Agent': USER_AGENT } },
        9000
      );
      if (upstream.ok) {
        const tsv = upstream.buf.toString('utf8');
        const galaxies = parseVizieRTsvCatalog(tsv, catId, PLANCK_H0_KM_S_MPC);
        if (galaxies.length >= 25) {
          const payload = {
            source: catId === '2mrs' ? ('2mrs-live' as const) : ('cf4-live' as const),
            fetchedAtIso: new Date().toISOString(),
            hubbleConstant: PLANCK_H0_KM_S_MPC,
            galaxies,
          };
          setCached(cacheKey, payload, 24 * 3600_000);
          sendJson(res, 200, payload, 'public, s-maxage=86400, max-age=43200');
          return;
        }
      }
    } catch {
      // Fall through to honest curated landmark snapshot
    }

    sendJson(res, 200, LANDMARK_GALAXY_CATALOG, 'no-store, max-age=0');
    return;
  }

  // ── 12. JPL Small-Body Database (SBDB) Lookup & Notable Catalog ──────────
  if (pathname === '/api/jpl/sbdb') {
    const preset = (url.searchParams.get('preset') || '').trim().toLowerCase();
    const rawSstr = url.searchParams.get('sstr');

    if (preset === 'notable' || (!rawSstr && !preset)) {
      const cacheKey = 'sbdb:notable';
      const hit = getCached(cacheKey, bypass);
      if (hit) {
        sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
        return;
      }

      let liveCount = 0;
      const settled = await Promise.all(
        SBDB_NOTABLE_QUERIES.map(async (q, idx) => {
          const fallback = FALLBACK_SBDB_NOTABLE[idx] ?? null;
          try {
            const { ok, data } = await fetchJsonWithTimeout(
              `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(q)}&phys-par=1&ca-data=1`,
              fetchImpl,
              6500
            );
            const parsed = ok ? parseSbdbObjectResponse(data) : null;
            if (parsed) {
              liveCount++;
              return parsed;
            }
          } catch {
            // fallback per entry
          }
          return fallback;
        })
      );
      const bodies = settled.filter((x): x is SbdbBodyRecord => x !== null);
      const payload = {
        source: liveCount > 0 ? ('live' as const) : ('offline' as const),
        fetchedAtIso: new Date().toISOString(),
        bodies,
      };
      if (liveCount > 0) {
        setCached(cacheKey, payload, 6 * 3600_000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
      } else {
        sendJson(res, 200, payload, 'no-store, max-age=0');
      }
      return;
    }

    const cleanQ = sanitizeSbdbQuery(rawSstr ?? '');
    if (!cleanQ) {
      sendJson(res, 400, { error: 'Invalid SBDB query string.' }, 'no-store, max-age=0');
      return;
    }

    const itemKey = `sbdb:item:${cleanQ.toLowerCase()}`;
    const itemHit = getCached(itemKey, bypass);
    if (itemHit) {
      sendJson(res, 200, itemHit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }

    try {
      const { ok, data } = await fetchJsonWithTimeout(
        `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(cleanQ)}&phys-par=1&ca-data=1`,
        fetchImpl,
        7500
      );
      const parsed = ok ? parseSbdbObjectResponse(data) : null;
      if (parsed) {
        const payload = {
          source: 'live' as const,
          query: cleanQ,
          fetchedAtIso: new Date().toISOString(),
          body: parsed,
        };
        setCached(itemKey, payload, 6 * 3600_000);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
        return;
      }
      if (ok && data && typeof data === 'object' && 'message' in data) {
        sendJson(
          res,
          200,
          {
            source: 'live' as const,
            query: cleanQ,
            fetchedAtIso: new Date().toISOString(),
            body: null,
            message: String((data as { message?: string }).message || 'Object not found in JPL SBDB.'),
          },
          'no-store, max-age=0'
        );
        return;
      }
    } catch {
      // fall through to curated offline match
    }

    const ql = cleanQ.toLowerCase();
    const localMatch =
      FALLBACK_SBDB_NOTABLE.find(
        (b) =>
          b.des.toLowerCase() === ql ||
          b.fullName.toLowerCase().includes(ql) ||
          b.shortName.toLowerCase().includes(ql)
      ) ?? null;
    sendJson(
      res,
      200,
      {
        source: 'offline' as const,
        query: cleanQ,
        fetchedAtIso: new Date().toISOString(),
        body: localMatch,
        message: localMatch
          ? 'JPL SBDB live query unavailable — displaying verified JPL reference parameters.'
          : 'JPL SBDB live query unavailable for this designation right now.',
      },
      'no-store, max-age=0'
    );
    return;
  }

  sendJson(res, 404, { error: 'API route not found.' }, 'no-store, max-age=0');
}
