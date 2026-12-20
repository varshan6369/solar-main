import test from 'node:test';
import assert from 'node:assert/strict';
import { pix2cornersNest, pix2vecNest, pix2vecNestContinuous } from './healpix';
import {
  computeLambdaCdmDistances,
  LANDMARK_GALAXY_CATALOG,
  PLANCK_H0_KM_S_MPC,
  SPEED_OF_LIGHT_KM_S,
} from './galaxyCatalog';
import { HORIZONS_FRAME_CENTERS } from './horizonsVectors';
import { makeHorizonsCacheKey } from './horizonsCache';
import { TREK_LAYER_ALLOWLIST } from '../../server/catalogData';

function vecDist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

test('pix2vecNestContinuous matches pix2vecNest at center and yields unit sphere corners', () => {
  const order = 1;
  const total = 12 * (1 << order) * (1 << order);
  for (let ipix = 0; ipix < total; ipix++) {
    const centerRef = pix2vecNest(order, ipix);
    const centerCont = pix2vecNestContinuous(order, ipix, 0.5, 0.5);
    assert.ok(vecDist(centerRef, centerCont) < 1e-12, `Mismatch at ipix=${ipix}`);

    const corners = pix2cornersNest(order, ipix);
    for (const c of corners) {
      const len = Math.hypot(c.x, c.y, c.z);
      assert.ok(Math.abs(len - 1) < 1e-12, `Non-unit corner length ${len} at ipix=${ipix}`);
    }
  }
});

test('adjacent nested HEALPix diamond pixels share identical boundary vertices', () => {
  // Base face 0 at order=1 (nside=2): pixel 0 (ix=0,iy=0) right edge (u=1) meets pixel 1 (ix=1,iy=0) left edge (u=0)
  const p0Right = pix2vecNestContinuous(1, 0, 1, 0.5);
  const p1Left = pix2vecNestContinuous(1, 1, 0, 0.5);
  assert.ok(vecDist(p0Right, p1Left) < 1e-12, 'Shared edge between ipix=0 and ipix=1 diverged');

  // Face 0 (ix=0,iy=0) top edge (v=1) meets pixel 2 (ix=0,iy=1) bottom edge (v=0)
  const p0Top = pix2vecNestContinuous(1, 0, 0.5, 1);
  const p2Bottom = pix2vecNestContinuous(1, 2, 0.5, 0);
  assert.ok(vecDist(p0Top, p2Bottom) < 1e-12, 'Shared edge between ipix=0 and ipix=2 diverged');
});

test('computeLambdaCdmDistances converges to Hubble law at low z and matches Abell 1689 at z=0.183', () => {
  const lowZ = computeLambdaCdmDistances(0.001);
  const hubbleMpc = (SPEED_OF_LIGHT_KM_S * 0.001) / PLANCK_H0_KM_S_MPC;
  assert.ok(Math.abs(lowZ.comovingMpc - hubbleMpc) / hubbleMpc < 0.001);

  const abell = computeLambdaCdmDistances(0.183);
  // Planck 2018 flat ΛCDM (H0=67.4, Ωm=0.315): D_C ≈ 776 Mpc, D_L ≈ 918 Mpc, D_A ≈ 656 Mpc
  assert.ok(abell.comovingMpc > 750 && abell.comovingMpc < 795, `Unexpected D_C=${abell.comovingMpc}`);
  assert.ok(Math.abs(abell.luminosityMpc - abell.comovingMpc * 1.183) < 1e-9);
  assert.ok(Math.abs(abell.angularDiameterMpc - abell.comovingMpc / 1.183) < 1e-9);

  const entry = LANDMARK_GALAXY_CATALOG.galaxies.find((g) => g.id === 'abell1689');
  assert.ok(entry && entry.redshiftZ === 0.183 && entry.comovingMpc !== undefined);
  assert.ok(Math.abs(entry.distanceMpc - entry.comovingMpc) < 1e-9);
});

test('Horizons frame centers and cache keys isolate heliocentric vs SSB state vectors', () => {
  assert.equal(HORIZONS_FRAME_CENTERS.heliocentric, '500@10');
  assert.equal(HORIZONS_FRAME_CENTERS.ssb, '500@0');
  assert.notEqual(
    makeHorizonsCacheKey('jupiter', 'heliocentric'),
    makeHorizonsCacheKey('jupiter', 'ssb')
  );
});

test('TREK_LAYER_ALLOWLIST maps runtime quadtree IDs including mars-viking true-color and mars-mola relief', () => {
  assert.equal(TREK_LAYER_ALLOWLIST['moon-lro']?.body, 'Moon');
  assert.equal(TREK_LAYER_ALLOWLIST['mars-viking']?.layer, 'Mars_Viking_MDIM21_ClrMosaic_global_232m');
  assert.equal(TREK_LAYER_ALLOWLIST['mars-mola']?.layer, 'Mars_MGS_MOLA_ClrShade_merge_global_463m');
  assert.equal(TREK_LAYER_ALLOWLIST['ceres-dawn']?.body, 'Ceres');
  assert.equal(TREK_LAYER_ALLOWLIST['vesta-dawn']?.body, 'Vesta');
});
