import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpstreamHipsUrl,
  hipsDirBucket,
  hipsTileCount,
  mortonUnpack,
  pix2cornersNest,
  pix2vecNest,
  pix2vecNestContinuous,
  selectVisibleHipsTiles,
} from './healpix';

test('HiPS directory bucketing and tile counts follow IVOA specification', () => {
  assert.equal(hipsDirBucket(0), 0);
  assert.equal(hipsDirBucket(9999), 0);
  assert.equal(hipsDirBucket(10000), 10000);
  assert.equal(hipsDirBucket(25432), 20000);
  assert.equal(hipsTileCount(0), 12);
  assert.equal(hipsTileCount(2), 192);
  assert.equal(hipsTileCount(13), 12 * 8192 * 8192);
  assert.equal(
    buildUpstreamHipsUrl('dss2-color', 4, 12345),
    'https://alasky.cds.unistra.fr/DSS/DSSColor/Norder4/Dir10000/Npix12345.jpg'
  );
  assert.equal(
    buildUpstreamHipsUrl('2mass-color', 3, 42),
    'https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color/Norder3/Dir0/Npix42.jpg'
  );
});

test('N6: mortonUnpack and pix2vecNest stay exact above order 12 without 32-bit truncation', () => {
  // Order 13: nside = 8192, last pixel on north polar face 0 is at (8191, 8191) -> z near +1
  const order13 = 13;
  const nside13 = 2 ** order13;
  const npface13 = nside13 * nside13;
  const northCorner13 = npface13 - 1;
  assert.deepEqual(mortonUnpack(northCorner13), [8191, 8191]);
  const v13 = pix2vecNest(order13, northCorner13);
  assert.ok(v13.z > 0.9999999, `Expected order-13 north pole tile z ~ 1, got ${v13.z}`);
  assert.ok(Math.abs(Math.hypot(v13.x, v13.y, v13.z) - 1) < 1e-12);

  // Order 15: nside = 32768 (30-bit Morton index)
  const order15 = 15;
  const nside15 = 2 ** order15;
  const npface15 = nside15 * nside15;
  assert.deepEqual(mortonUnpack(npface15 - 1), [32767, 32767]);
  const v15 = pix2vecNest(order15, npface15 - 1);
  assert.ok(v15.z > 0.99999999, `Expected order-15 north pole tile z ~ 1, got ${v15.z}`);
  assert.ok(Math.abs(Math.hypot(v15.x, v15.y, v15.z) - 1) < 1e-12);
});

test('N7: polar cap continuous evaluation stays cancellation-free and seamless across base faces', () => {
  const total = hipsTileCount(1);
  for (let i = 0; i < total; i++) {
    const v = pix2vecNest(1, i);
    const vc = pix2vecNestContinuous(1, i, 0.5, 0.5);
    assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 1) < 1e-12);
    assert.ok(Math.hypot(v.x - vc.x, v.y - vc.y, v.z - vc.z) < 1e-12);
  }

  // Shared edge between north faces 0 (u=1, v=t) and 1 (u=t, v=1) matches identically
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const a = pix2vecNestContinuous(0, 0, 1, t);
    const b = pix2vecNestContinuous(0, 1, t, 1);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-12);
  }

  // Tiny offset from the north pole preserves exact unit length (no 1-z^2 cancellation)
  const nearPole = pix2vecNestContinuous(12, 4 ** 12 - 1, 0.9999, 0.9999);
  assert.ok(Math.abs(Math.hypot(nearPole.x, nearPole.y, nearPole.z) - 1) < 1e-14);
  assert.ok(nearPole.z > 0.999999);

  // North and South pole corners stay exact
  const f0Corners = pix2cornersNest(0, 0);
  assert.deepEqual(f0Corners[2], { x: 0, y: 0, z: 1 });
  const f8Corners = pix2cornersNest(0, 8);
  assert.deepEqual(f8Corners[0], { x: 0, y: 0, z: -1 });
});

test('N3: hierarchical selectVisibleHipsTiles matches brute-force scan exactly', () => {
  const dirs = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
    { x: -0.6, y: 0.5, z: 0.62 },
    { x: 0.2, y: -0.9, z: -0.35 },
  ];
  const order = 3;
  const minCos = 0.72;
  const maxTiles = 64;
  const total = hipsTileCount(order);

  for (const dir of dirs) {
    const inv = 1 / Math.hypot(dir.x, dir.y, dir.z);
    const lx = dir.x * inv;
    const ly = dir.y * inv;
    const lz = dir.z * inv;
    const brute: Array<{ npix: number; score: number }> = [];
    for (let npix = 0; npix < total; npix++) {
      const c = pix2vecNest(order, npix);
      const score = c.x * lx + c.y * ly + c.z * lz;
      if (score >= minCos) brute.push({ npix, score });
    }
    brute.sort((a, b) => b.score - a.score);
    const expected = brute.slice(0, maxTiles).map((b) => b.npix);
    const actual = selectVisibleHipsTiles(order, dir, minCos, maxTiles).map((t) => t.npix);
    assert.deepEqual(actual, expected);
  }
});
