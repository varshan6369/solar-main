import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TREK_QUADTREE_CONFIG,
  selectVisibleTrekTiles,
  trekTileCenterNormal,
  TrekTileVramCache,
} from './trekTileQuadtree';

test('selectVisibleTrekTiles applies hysteresis between split and merge thresholds', () => {
  // At medium apparent diameter, an unsplit tile stays z=0, while a previously split tile stays subdivided
  const unsplit = selectVisibleTrekTiles({
    layerId: 'mars-mola',
    cameraDirFromBody: [0, 0, 1],
    bodyPixelDiameter: 250,
    previouslySplitIds: new Set(),
    config: DEFAULT_TREK_QUADTREE_CONFIG,
  });
  const maxZUnsplit = Math.max(...unsplit.tiles.map((t) => t.z));
  assert.equal(maxZUnsplit, 0);

  const wasSplit = selectVisibleTrekTiles({
    layerId: 'mars-mola',
    cameraDirFromBody: [0, 0, 1],
    bodyPixelDiameter: 250,
    previouslySplitIds: new Set(['mars-mola:0:0:0']),
    config: DEFAULT_TREK_QUADTREE_CONFIG,
  });
  const maxZSplit = Math.max(...wasSplit.tiles.map((t) => t.z));
  assert.ok(maxZSplit >= 1);
});

test('trekTileCenterNormal follows right-handed eastward longitude matching Three.js SphereGeometry', () => {
  // c=0 (West, lon = -90 deg) faces +Z; c=1 (East, lon = +90 deg) faces -Z
  const west = trekTileCenterNormal(0, 0, 0);
  const east = trekTileCenterNormal(0, 0, 1);
  assert.ok(Math.abs(west[0]) < 1e-12 && Math.abs(west[1]) < 1e-12 && west[2] > 0.999999);
  assert.ok(Math.abs(east[0]) < 1e-12 && Math.abs(east[1]) < 1e-12 && east[2] < -0.999999);
});

test('TrekTileVramCache enforces strict byte cap and skips protected visible tiles', () => {
  const cache = new TrekTileVramCache(1000);
  assert.deepEqual(cache.insert('a', 400), []);
  assert.deepEqual(cache.insert('b', 400), []);
  cache.touch('a'); // 'b' is now oldest
  const evicted = cache.insert('c', 400, new Set(['a']));
  assert.deepEqual(evicted, ['b']);
  assert.ok(cache.sizeBytes <= 1000);
});
