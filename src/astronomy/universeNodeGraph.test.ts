import test from 'node:test';
import assert from 'node:assert/strict';
import {
  queryPairwiseRelation,
  UNIVERSE_NODES,
  UNIVERSE_NODES_BY_ID,
} from './universeNodeGraph';
import {
  OBSERVABLE_CMB_RADIUS_GLY,
  OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY,
} from './cosmology';

test('universe node graph anchors Sol at (0,0,0) and places all catalog nodes with unique IDs', () => {
  const sol = UNIVERSE_NODES_BY_ID['sol'];
  assert.ok(sol);
  assert.equal(sol.posGalLy.x, 0);
  assert.equal(sol.posGalLy.y, 0);
  assert.equal(sol.posGalLy.z, 0);

  const ids = new Set(UNIVERSE_NODES.map((n) => n.id));
  assert.equal(ids.size, UNIVERSE_NODES.length);
  assert.ok(UNIVERSE_NODES.length >= 70);
});

test('pairwise relation computes symmetric distances and distinct lookback vs comoving for high-z nodes', () => {
  const ab = queryPairwiseRelation('alpha-cen-a', 'sirius');
  const ba = queryPairwiseRelation('sirius', 'alpha-cen-a');
  assert.ok(ab && ba);
  assert.ok(Math.abs(ab.distanceLy - ba.distanceLy) < 1e-9);
  assert.ok(ab.distanceLy > 8 && ab.distanceLy < 13);

  const cmb = queryPairwiseRelation('sol', 'cmb-horizon');
  assert.ok(cmb);
  assert.equal(cmb.usedCosmologicalLookback, true);
  assert.ok(Math.abs(cmb.distanceLy / 1e9 - OBSERVABLE_CMB_RADIUS_GLY) < 0.05);
  assert.ok(Math.abs(cmb.lightTravelYears / 1e9 - 13.79) < 0.08);
  assert.ok(cmb.lightTravelYears < cmb.distanceLy * 0.35);

  const obs = UNIVERSE_NODES_BY_ID['observable-universe'];
  assert.equal(obs.comovingDistanceLy / 1e9, OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY);
});

test('Milky Way carries explicit GLIMPSE/Spitzer illustrative badge and HYG stars carry CC BY-SA 4.0', () => {
  const mw = UNIVERSE_NODES_BY_ID['mw'];
  assert.equal(mw.dataOrigin, 'illustrative');
  assert.match(mw.provenanceBadge, /illustrative/i);

  const sirius = UNIVERSE_NODES_BY_ID['sirius'];
  assert.equal(sirius.dataOrigin, 'measured');
  assert.equal(sirius.licenseId, 'hyg-cc-by-sa-4');
  assert.match(sirius.provenanceBadge, /CC BY-SA 4\.0/);
});
