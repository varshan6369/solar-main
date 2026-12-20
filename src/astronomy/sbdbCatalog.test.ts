import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FALLBACK_SBDB_NOTABLE,
  parseSbdbObjectResponse,
  resolveSbdbHorizonsKey,
  sanitizeSbdbQuery,
} from './sbdbCatalog.ts';
import { HORIZONS_PLANET_NAIF_IDS } from './horizonsVectors.ts';

test('sanitizeSbdbQuery allows valid small-body queries and rejects malformed/empty strings', () => {
  assert.equal(sanitizeSbdbQuery('99942 Apophis'), '99942 Apophis');
  assert.equal(sanitizeSbdbQuery('1P/Halley'), '1P/Halley');
  assert.equal(sanitizeSbdbQuery('   '), null);
  assert.equal(sanitizeSbdbQuery('$$$###'), null);
  assert.equal(sanitizeSbdbQuery('a'.repeat(55)), null);
});

test('parseSbdbObjectResponse extracts orbital elements, physical params, and Earth close approach', () => {
  const sample = {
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
        { name: 'q', value: '0.7461' },
        { name: 'i', value: '3.341' },
        { name: 'om', value: '204.45' },
        { name: 'w', value: '126.4' },
        { name: 'per', value: '323.6' },
      ],
    },
    phys_par: [
      { name: 'H', value: '19.09' },
      { name: 'diameter', value: '0.37' },
      { name: 'albedo', value: '0.30' },
      { name: 'rot_per', value: '30.56' },
      { name: 'spec_T', value: 'Sq' },
    ],
    ca_data: [
      { cd: '2029-Apr-13', body: 'Earth', dist: '0.000254', v_rel: '7.42' },
    ],
  };

  const parsed = parseSbdbObjectResponse(sample);
  assert.ok(parsed);
  assert.equal(parsed.des, '99942');
  assert.equal(parsed.neo, true);
  assert.equal(parsed.pha, true);
  assert.equal(parsed.orbitClass, 'Aten');
  assert.equal(parsed.horizonsKey, 'apophis');
  assert.equal(parsed.elements.aAu, 0.9224);
  assert.equal(parsed.physical.diameterKm, 0.37);
  assert.equal(parsed.physical.spectralType, 'Sq');
  assert.equal(parsed.nextCloseApproach?.dateUtc, '2029-Apr-13');
  assert.equal(parsed.source, 'sbdb-live');
});

test('every FALLBACK_SBDB_NOTABLE entry maps to an allowlisted HORIZONS_PLANET_NAIF_IDS entry', () => {
  assert.ok(FALLBACK_SBDB_NOTABLE.length >= 8);
  for (const item of FALLBACK_SBDB_NOTABLE) {
    assert.ok(item.horizonsKey, `Missing horizonsKey on ${item.fullName}`);
    assert.ok(
      item.horizonsKey in HORIZONS_PLANET_NAIF_IDS,
      `horizonsKey '${item.horizonsKey}' missing from HORIZONS_PLANET_NAIF_IDS`
    );
  }
  assert.equal(resolveSbdbHorizonsKey('67P/Churyumov-Gerasimenko'), '67p');
});
