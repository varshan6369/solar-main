#!/usr/bin/env node

/**
 * Preview Deployment API Smoke Verification
 * Usage: node scripts/smoke-preview.mjs <base-url>
 * Exercises every API route and verifies either HTTP 200 or an honest fallback payload
 * (never uncaught HTML/500 errors from missing serverless files).
 */

const rawBaseUrl = process.argv[2] || process.env.PREVIEW_URL || '';
if (!rawBaseUrl) {
  console.error('Usage: node scripts/smoke-preview.mjs <base-url>');
  process.exit(1);
}

const baseUrl = rawBaseUrl.replace(/\/+$/, '');

const ROUTES = [
  {
    name: 'Health',
    path: '/api/health',
    kind: 'json',
    validate: (data) => data && data.ok === true,
  },
  {
    name: 'NASA APOD',
    path: '/api/nasa/apod',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Boolean(data.apod),
  },
  {
    name: 'NASA NEOs',
    path: '/api/nasa/neos',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Array.isArray(data.neos),
  },
  {
    name: 'DSCOVR EPIC',
    path: '/api/nasa/epic',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Boolean(data.epic),
  },
  {
    name: 'JPL Horizons',
    path: '/api/jpl/horizons?mission=voyager1',
    kind: 'json',
    validate: (data) => data && data.missions && Boolean(data.missions.voyager1),
  },
  {
    name: 'NASA Media',
    path: '/api/nasa/media?q=mars&limit=2',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Array.isArray(data.items),
  },
  {
    name: 'Exoplanets',
    path: '/api/exoplanets?filter=habitable&limit=4',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Array.isArray(data.planets),
  },
  {
    name: 'Gaia Cone',
    path: '/api/gaia/cone?ra=83.63&dec=22.01&radius=2&limit=5',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Array.isArray(data.stars),
  },
  {
    name: 'JPL Vectors',
    path: '/api/jpl/vectors?body=earth&start=2025-01-01&stop=2025-01-05&step=1d',
    kind: 'json',
    validate: (data) => data && data.bodyId === 'earth' && Array.isArray(data.samples),
  },
  {
    name: 'VizieR 2MRS Catalog',
    path: '/api/catalog/2mrs?limit=60',
    kind: 'json',
    validate: (data) => data && typeof data.source === 'string' && Array.isArray(data.galaxies),
  },
  {
    name: 'NASA Trek Tile',
    path: '/api/trek/tile/moon-albedo/0/0/0',
    kind: 'binary',
    allowUpstreamStatus: [502, 504],
  },
  {
    name: 'HiPS Sky Tile',
    path: '/api/hips/dss2-color/0/0',
    kind: 'binary',
    allowUpstreamStatus: [502, 504],
  },
];

let failed = false;

for (const route of ROUTES) {
  const url = `${baseUrl}${route.path}`;
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      headers: { Accept: route.kind === 'json' ? 'application/json' : 'image/*' },
      signal: AbortSignal.timeout(15_000),
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const contentType = res.headers.get('content-type') || '';

    if (route.kind === 'json') {
      if (res.status !== 200) {
        console.error(`[FAIL] ${route.name} (${route.path}) -> HTTP ${res.status} (${elapsedMs} ms)`);
        failed = true;
        continue;
      }
      if (!contentType.includes('application/json')) {
        console.error(`[FAIL] ${route.name} (${route.path}) -> non-JSON Content-Type: ${contentType}`);
        failed = true;
        continue;
      }
      const data = await res.json();
      if (!route.validate(data)) {
        console.error(`[FAIL] ${route.name} (${route.path}) -> unexpected JSON schema`);
        failed = true;
        continue;
      }
      console.log(`[PASS] ${route.name} -> 200 JSON (${data.source ?? 'ok'}) in ${elapsedMs} ms`);
    } else {
      const allowed = new Set([200, ...(route.allowUpstreamStatus ?? [])]);
      if (!allowed.has(res.status)) {
        console.error(`[FAIL] ${route.name} (${route.path}) -> HTTP ${res.status} (${elapsedMs} ms)`);
        failed = true;
        continue;
      }
      if (res.status === 200) {
        if (!contentType.startsWith('image/')) {
          console.error(`[FAIL] ${route.name} (${route.path}) -> non-image Content-Type: ${contentType}`);
          failed = true;
          continue;
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength === 0) {
          console.error(`[FAIL] ${route.name} (${route.path}) -> empty tile payload`);
          failed = true;
          continue;
        }
        console.log(`[PASS] ${route.name} -> 200 ${contentType} (${buf.byteLength} B) in ${elapsedMs} ms`);
      } else {
        console.log(`[PASS] ${route.name} -> honest upstream fallback HTTP ${res.status} in ${elapsedMs} ms`);
      }
    }
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - t0);
    console.error(`[FAIL] ${route.name} (${route.path}) -> ${err instanceof Error ? err.message : String(err)} (${elapsedMs} ms)`);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}
console.log(`All ${ROUTES.length} API smoke checks passed on ${baseUrl}`);
