import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareableViewUrl,
  parseViewState,
  serializeViewState,
} from './viewDeepLink';

const VALID_MODES = new Set([
  'solar',
  'neighborhood',
  'milkyway',
  'localgroup',
  'virgo',
  'supercluster',
  'cosmicweb',
  'universe',
  'pulsar',
  'neutron-star',
  'stephenson-218',
  'ton618',
]);

test('serializeViewState preserves unrelated query parameters such as room and tour', () => {
  const query = serializeViewState(
    {
      viewMode: 'solar',
      targetId: 'saturn',
      epochJd: 2461265.241,
      cameraMode: 'free',
    },
    '?room=ABCD&tour=my-tour'
  );
  const params = new URLSearchParams(query);
  assert.equal(params.get('room'), 'ABCD');
  assert.equal(params.get('tour'), 'my-tour');
  assert.equal(params.get('view'), 'solar');
  assert.equal(params.get('target'), 'saturn');
  assert.equal(params.get('mode'), 'free');
  assert.equal(params.get('jd'), '2461265.2410');
});

test('parseViewState round-trips serialized exoplanet and solar deep links', () => {
  const url = buildShareableViewUrl(
    {
      viewMode: 'solar',
      targetId: 'earth',
      epochJd: 2461265.241,
      cameraMode: 'orbit',
      exoplanetName: 'TRAPPIST-1 e',
      exoplanetMode: 'surface',
    },
    'https://helios.example.com/?room=STAR99'
  );
  const parsed = parseViewState(new URL(url).search, VALID_MODES);
  assert.equal(parsed.viewMode, 'solar');
  assert.equal(parsed.targetId, 'earth');
  assert.equal(parsed.epochJd, 2461265.241);
  assert.equal(parsed.exoplanetName, 'TRAPPIST-1 e');
  assert.equal(parsed.exoplanetMode, 'surface');
  assert.equal(parsed.cameraMode, undefined);
});

test('parseViewState rejects invalid view modes, out-of-range JDs, and unsafe target IDs', () => {
  const parsed = parseViewState(
    '?view=not-a-tier&target=bad%20<script>&jd=999999999&mode=godmode',
    VALID_MODES
  );
  assert.equal(parsed.viewMode, undefined);
  assert.equal(parsed.targetId, undefined);
  assert.equal(parsed.epochJd, undefined);
  assert.equal(parsed.cameraMode, undefined);
});

test('serializeViewState clears stale target and exoplanet params when unset', () => {
  const query = serializeViewState(
    { viewMode: 'milkyway', targetId: null, exoplanetName: null },
    '?view=solar&target=mars&exo=Kepler-186f&exomode=surface&mode=free'
  );
  const params = new URLSearchParams(query);
  assert.equal(params.get('view'), 'milkyway');
  assert.equal(params.get('target'), null);
  assert.equal(params.get('exo'), null);
  assert.equal(params.get('exomode'), null);
  assert.equal(params.get('mode'), null);
});
