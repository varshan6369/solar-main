import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CELESTIAL_BODIES,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
} from './planetsData';
import { EXTRAGALACTIC_CATALOG, ExtragalacticTier } from './extragalacticCatalog';
import { computeSolarGalacticPosition } from './galactic';

test('Scientific credibility: Crab Pulsar & Stephenson 2-18 isolated status and parameters', () => {
  const crab = EXOTIC_BODIES_BY_ID.pulsar;
  assert.ok(crab, 'pulsar spec exists');
  assert.equal(crab.hasConfirmedCompanion, false, 'Crab Pulsar is isolated (no companion)');
  assert.ok(
    crab.distanceFromEarthLy >= 5900 && crab.distanceFromEarthLy <= 6500,
    `Crab distance should reflect 2023 VLBI (~6,200 ly), got ${crab.distanceFromEarthLy}`
  );
  assert.ok(
    crab.massSolar >= 1.5 && crab.massSolar <= 2.5,
    `Crab mass should be in 1.5–2.5 M☉ range, got ${crab.massSolar}`
  );

  const st2 = EXOTIC_BODIES_BY_ID['stephenson-218'];
  assert.ok(st2, 'stephenson-218 spec exists');
  assert.equal(st2.hasConfirmedCompanion, false, 'Stephenson 2-18 has no confirmed companion');
  assert.equal(st2.isContestedDistance, true, 'Stephenson 2-18 RSGC2 membership is contested');

  const scoX1 = EXOTIC_BODIES_BY_ID['neutron-star'];
  assert.ok(scoX1, 'Scorpius X-1 spec exists');
  assert.equal(scoX1.hasConfirmedCompanion, true, 'Scorpius X-1 has real V818 Sco companion');
});

test('Scientific credibility: Saturn 2025 moon count & fictional comet labeling', () => {
  assert.ok(
    CELESTIAL_BODIES.saturn.moonsCount >= 274,
    `Saturn moon count should reflect 2025 IAU/MPC update (>=274), got ${CELESTIAL_BODIES.saturn.moonsCount}`
  );
  const borealis = COMETS_BY_ID.comet;
  assert.ok(borealis, 'comet spec exists');
  assert.match(borealis.name.toLowerCase(), /fictional/, 'Comet Borealis must be labeled fictional');
});

test('Exotic catalog IDs are unique and consistent with EXOTIC_ORDER', () => {
  const seen = new Set<string>();
  for (const id of EXOTIC_ORDER) {
    assert.ok(!seen.has(id), `Duplicate exotic ID: ${id}`);
    seen.add(id);
    assert.ok(EXOTIC_BODIES_BY_ID[id], `Missing exotic spec for ${id}`);
  }
});

test('Extragalactic catalog covers tiers 4–8 with unique IDs', () => {
  const validTiers = new Set<ExtragalacticTier>([
    'localgroup',
    'virgo',
    'supercluster',
    'cosmicweb',
    'universe',
  ]);
  const seen = new Set<string>();
  const tierCounts = new Map<ExtragalacticTier, number>();
  for (const obj of EXTRAGALACTIC_CATALOG) {
    assert.ok(!seen.has(obj.id), `Duplicate extragalactic ID: ${obj.id}`);
    seen.add(obj.id);
    assert.ok(validTiers.has(obj.tier), `Unexpected tier ${obj.tier} for ${obj.id}`);
    tierCounts.set(obj.tier, (tierCounts.get(obj.tier) ?? 0) + 1);
  }
  for (const tier of validTiers) {
    assert.ok((tierCounts.get(tier) ?? 0) > 0, `Expected at least 1 landmark in tier ${tier}`);
  }
});

test('Orion Spur galactic anchor stays near ~26.7 kly galactocentric radius', () => {
  const pos = computeSolarGalacticPosition(2451545.0);
  const rLy = pos.radiusLy;
  assert.ok(
    rLy > 25_000 && rLy < 28_500,
    `Expected Sol galactocentric radius ~26,670 ly, got ${rLy}`
  );
});
