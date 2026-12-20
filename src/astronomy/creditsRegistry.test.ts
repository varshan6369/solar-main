import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UNIFIED_CREDITS_REGISTRY } from './creditsRegistry';

test('PR3: creditsRegistry includes mandatory attributions, MIT notices, DOIs, and disclosures', () => {
  const allText = UNIFIED_CREDITS_REGISTRY.map(
    (c) => `${c.title} ${c.source} ${c.author} ${c.details} ${c.disclosure ?? ''} ${c.copyrightNotice ?? ''} ${c.url} ${c.doi ?? ''}`
  ).join('\n');

  const requiredSubstrings = [
    'NASA/GSFC SVS · ESA/Gaia/DPAC',
    'Bonne & Krawczyk',
    'Sal Orlando',
    'Crawford & Hustak',
    'MacRobert',
    'Sinnott',
    'Fienberg',
    'Copyright (c) 2019 Dimas "Dimev", "Skythedragon" Leenman',
    'wwwtyro/glsl-atmosphere',
    'intensity-relief',
    'volumetric',
    'Fictional artist surface texture (Solar System Scope)',
    '10.3847/1538-4357/acdc98',
    '~6,200 (+720 / −590) ly',
    '10.48550/arXiv.2609.31362',
    '49 Europa flybys',
    'Single-epoch virial estimate (factor-of-several uncertainty)',
    'Visualization fill light — not physical illumination',
  ];

  for (const req of requiredSubstrings) {
    assert.ok(allText.includes(req), `Missing required credit/disclosure substring: ${req}`);
  }
  assert.ok(!allText.includes('10.1051/0004-6361/202555975'), 'Wrong Stephenson 2-18 DOI must remain removed');

  for (const entry of UNIFIED_CREDITS_REGISTRY) {
    assert.ok(entry.url.startsWith('https://'), `Credit ${entry.id} must have a valid https URL`);
  }

  const ids = UNIFIED_CREDITS_REGISTRY.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'UNIFIED_CREDITS_REGISTRY must not contain duplicate IDs');
  for (const expectedId of ['astronomy-engine', 'nasa-open-apis-horizons', 'cosmicflows-4', 'illustris-tng-millennium']) {
    assert.ok(ids.includes(expectedId), `Missing unified registry credit id: ${expectedId}`);
  }
});

test('single unified registry: provenanceCatalog no longer exports EXTRA_SOURCE_CREDITS', () => {
  const provenanceSrc = fs.readFileSync('src/astronomy/provenanceCatalog.ts', 'utf8');
  assert.ok(!provenanceSrc.includes('EXTRA_SOURCE_CREDITS'), 'EXTRA_SOURCE_CREDITS should stay unified in creditsRegistry.ts');
});

test('PR3: ASSETS.md stays synchronized with key creditsRegistry URLs and disclosures', () => {
  const assetsMd = fs.readFileSync('ASSETS.md', 'utf8');
  assert.ok(assetsMd.includes('Dimev/atmosphere-shader'));
  assert.ok(assetsMd.includes('svs.gsfc.nasa.gov/4851'));
  assert.ok(assetsMd.includes('10.3847/1538-4357/acdc98'));
  assert.ok(assetsMd.includes('10.48550/arXiv.2609.31362'));
  assert.ok(!assetsMd.includes('10.1051/0004-6361/202555975'));
  assert.ok(assetsMd.includes('Fictional artist surface texture (Solar System Scope)'));
});
