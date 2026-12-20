import test from 'node:test';
import assert from 'node:assert/strict';
import { loadIfFlagEnabled, resolveRenderingFlags } from './featureFlags';

function makeMockStorage(initial: Record<string, string>) {
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(initial, key) ? initial[key] : null;
    },
  };
}

test('PR4: feature flag precedence URL > localStorage > VITE_FLAG_* env > default', () => {
  // Env overrides default
  const envOnly = resolveRenderingFlags({
    search: '',
    storage: makeMockStorage({}),
    env: { VITE_FLAG_ATMOS: '0', VITE_FLAG_IBL: '0', VITE_FLAG_DEM: '1' },
  });
  assert.deepEqual(envOnly, {
    enableDualAtmosphere: false,
    enableSvsSpaceIbl: false,
    enableDemReliefLod: true,
  });

  // localStorage overrides env
  const storageWins = resolveRenderingFlags({
    search: '',
    storage: makeMockStorage({ helios_flag_atmos: '1', helios_flag_dem: '0' }),
    env: { VITE_FLAG_ATMOS: '0', VITE_FLAG_IBL: '0', VITE_FLAG_DEM: '1' },
  });
  assert.deepEqual(storageWins, {
    enableDualAtmosphere: true,
    enableSvsSpaceIbl: false,
    enableDemReliefLod: false,
  });

  // URL query param overrides both localStorage and env
  const urlWins = resolveRenderingFlags({
    search: '?flag_atmos=0&flag_ibl=1&flag_dem=0',
    storage: makeMockStorage({ helios_flag_atmos: '1', helios_flag_ibl: '0', helios_flag_dem: '1' }),
    env: { VITE_FLAG_ATMOS: '1', VITE_FLAG_IBL: '0', VITE_FLAG_DEM: '1' },
  });
  assert.deepEqual(urlWins, {
    enableDualAtmosphere: false,
    enableSvsSpaceIbl: true,
    enableDemReliefLod: false,
  });
});

test('PR4: zero-fetch guarantee — disabled flags never invoke loader callbacks', async () => {
  let fetches = 0;
  const resultOff = await loadIfFlagEnabled(false, async () => {
    fetches += 1;
    return 'EXR_DATA';
  });
  assert.equal(resultOff, null);
  assert.equal(fetches, 0, 'Loader must NOT be called when flag is disabled');

  const resultOn = await loadIfFlagEnabled(true, async () => {
    fetches += 1;
    return 'EXR_DATA';
  });
  assert.equal(resultOn, 'EXR_DATA');
  assert.equal(fetches, 1);
});
