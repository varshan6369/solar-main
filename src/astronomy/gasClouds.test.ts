import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDecDMS, formatRaHMS, vec3ToRaDecDist } from './coords';
import { GAS_CLOUDS_BY_ID, REAL_GAS_CLOUDS } from './gasClouds';

test('Real interstellar gas clouds catalog enforces exact J2000 ICRS coordinates and sorting', () => {
  assert.equal(REAL_GAS_CLOUDS.length, 9);

  for (let i = 1; i < REAL_GAS_CLOUDS.length; i++) {
    assert.ok(
      REAL_GAS_CLOUDS[i].distanceLy >= REAL_GAS_CLOUDS[i - 1].distanceLy,
      'Gas clouds must be sorted ascending by distanceLy'
    );
  }

  for (const cloud of REAL_GAS_CLOUDS) {
    assert.ok(cloud.sourceName.length > 0, `${cloud.id} missing sourceName`);
    assert.ok(cloud.sourceUrl.startsWith('https://'), `${cloud.id} missing valid sourceUrl`);
    assert.ok(cloud.radiusLy > 0, `${cloud.id} needs positive radiusLy`);
    assert.ok(cloud.temperatureK > 0, `${cloud.id} needs positive temperatureK`);

    const round = vec3ToRaDecDist(cloud.positionLy.x, cloud.positionLy.y, cloud.positionLy.z);
    assert.ok(Math.abs(round.raHours - cloud.raHours) < 1e-9, `${cloud.id} RA mismatch`);
    assert.ok(Math.abs(round.decDeg - cloud.decDeg) < 1e-9, `${cloud.id} Dec mismatch`);
    assert.ok(Math.abs(round.distanceLy - cloud.distanceLy) < 1e-9, `${cloud.id} dist mismatch`);
    assert.equal(cloud.raDisplay, formatRaHMS(cloud.raHours, 2));
    assert.equal(cloud.decDisplay, formatDecDMS(cloud.decDeg, 1));
  }
});

test('Orion M42, Taurus TMC-1, and Local Interstellar Cloud anchor accurate published distances', () => {
  const lic = GAS_CLOUDS_BY_ID['local-interstellar-cloud'];
  const taurus = GAS_CLOUDS_BY_ID['taurus-tmc1'];
  const orion = GAS_CLOUDS_BY_ID['orion-m42'];

  assert.ok(lic && lic.distanceLy < 12 && lic.temperatureK >= 7000);
  assert.ok(taurus && Math.abs(taurus.distanceLy - 460) < 25 && taurus.temperatureK <= 15);
  assert.ok(orion && Math.abs(orion.distanceLy - 1344) < 30 && orion.cloudType === 'hii-emission');
});
