import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDecDMS, formatRaHMS, vec3ToRaDecDist } from './coords';
import {
  STELLAR_CATALOG,
  STELLAR_CATALOG_BY_ID,
  TOTAL_CATALOG_BODIES,
  TOTAL_CATALOG_ENTRIES,
  TRAPPIST_1_PLANETS,
} from './stellarCatalog';

test('Stellar catalog enforces Phase 1 scope lock: 13 entries / 15 bodies sorted by distance', () => {
  assert.equal(TOTAL_CATALOG_ENTRIES, 13);
  assert.equal(TOTAL_CATALOG_BODIES, 15);
  assert.equal(STELLAR_CATALOG[0].id, 'sol');
  assert.equal(STELLAR_CATALOG[0].distanceLy, 0);

  for (let i = 1; i < STELLAR_CATALOG.length; i++) {
    assert.ok(
      STELLAR_CATALOG[i].distanceLy >= STELLAR_CATALOG[i - 1].distanceLy,
      'Catalog must be sorted ascending by distanceLy'
    );
  }
});

test('Every catalog entry has a unique signatureKey, source citation, and round-trip accurate ICRS coordinates', () => {
  const sigKeys = new Set<string>();
  for (const entry of STELLAR_CATALOG) {
    assert.ok(!sigKeys.has(entry.signatureKey), `Duplicate signatureKey: ${entry.signatureKey}`);
    sigKeys.add(entry.signatureKey);

    assert.ok(entry.sourceName.length > 0, `${entry.id} missing sourceName`);
    assert.ok(entry.sourceDetails.length > 0, `${entry.id} missing sourceDetails`);

    if (entry.id !== 'sol') {
      const round = vec3ToRaDecDist(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);
      assert.ok(Math.abs(round.raHours - entry.raHours) < 1e-9, `${entry.id} RA mismatch`);
      assert.ok(Math.abs(round.decDeg - entry.decDeg) < 1e-9, `${entry.id} Dec mismatch`);
      assert.ok(
        Math.abs(round.distanceLy - entry.distanceLy) < 1e-9,
        `${entry.id} distance mismatch`
      );
      assert.equal(entry.raDisplay, formatRaHMS(entry.raHours, 2));
      assert.equal(entry.decDisplay, formatDecDMS(entry.decDeg, 1));
    }
  }
});

test('Contested distances are explicitly flagged with uncertainties', () => {
  const contestedIds = ['betelgeuse', 'rx-j1856', 'vela-pulsar', 'geminga'];
  for (const id of contestedIds) {
    const entry = STELLAR_CATALOG_BY_ID[id];
    assert.ok(entry, `Missing ${id}`);
    assert.equal(entry.isContestedDistance, true, `${id} must be flagged contested`);
    assert.ok(entry.distanceUncertaintyPlusLy > 0, `${id} needs +uncertainty`);
    assert.ok(entry.distanceUncertaintyMinusLy > 0, `${id} needs -uncertainty`);
  }
});

test('TRAPPIST-1 includes all 7 transiting planets with 3 in Habitable Zone', () => {
  assert.equal(TRAPPIST_1_PLANETS.length, 7);
  const hzCount = TRAPPIST_1_PLANETS.filter((p) => p.inHabitableZone).length;
  assert.equal(hzCount, 3);
  assert.ok(Math.abs(TRAPPIST_1_PLANETS[0].periodDays - 1.51) < 0.01);
  assert.ok(Math.abs(TRAPPIST_1_PLANETS[6].periodDays - 18.77) < 0.01);
});

test('Proper motions are stored for Barnard, Proxima, Sirius, and Vega', () => {
  for (const id of ['barnards-star', 'proxima-centauri', 'sirius', 'vega']) {
    const pm = STELLAR_CATALOG_BY_ID[id].properMotion;
    assert.ok(pm, `${id} missing properMotion`);
    assert.ok(pm.totalArcsecYr > 0);
    assert.ok(pm.transverseVelKmS > 0);
  }
});
