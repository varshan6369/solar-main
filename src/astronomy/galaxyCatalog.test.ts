import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angularDiameterGly,
  CMB_RECOMBINATION_Z,
  comovingGly,
  lookbackGyr,
  luminosityGly,
  MPC_TO_GLY,
} from './cosmology';
import {
  computeLambdaCdmDistances,
  distanceModulusToMpc,
  LANDMARK_GALAXY_CATALOG,
  packGalaxiesToFloat32,
  parseVizieRTsvCatalog,
  PLANCK_OMEGA_R,
} from './galaxyCatalog';

test('parseVizieRTsvCatalog parses both 2MRS redshift and CF4 distance modulus tables', () => {
  const tsv2mrs = [
    '# 2MRS sample',
    'ID\tRAJ2000\tDEJ2000\tcz',
    'NGC4874\t194.89\t27.95\t7224',
    'M87\t187.70\t12.39\t1307',
  ].join('\n');
  const rows2mrs = parseVizieRTsvCatalog(tsv2mrs, '2mrs');
  assert.equal(rows2mrs.length, 2);
  assert.ok(rows2mrs[0].distanceMpc > 95 && rows2mrs[0].distanceMpc < 115);

  const tsvCf4 = [
    'PGC\tRAJ2000\tDEJ2000\tDM\tVcmb',
    '2557\t10.68\t41.27\t24.43\t-300',
  ].join('\n');
  const rowsCf4 = parseVizieRTsvCatalog(tsvCf4, 'cf4');
  assert.equal(rowsCf4.length, 1);
  assert.ok(Math.abs(rowsCf4[0].distanceMpc - 0.77) < 0.05);
  assert.ok(Math.abs(distanceModulusToMpc(24.43) - 0.77) < 0.05);
});

test('landmark galaxy catalog preserves known physical distances and packs cleanly to Float32', () => {
  const m31 = LANDMARK_GALAXY_CATALOG.galaxies.find((g) => g.id === 'm31')!;
  const virgo = LANDMARK_GALAXY_CATALOG.galaxies.find((g) => g.id === 'virgo')!;
  const coma = LANDMARK_GALAXY_CATALOG.galaxies.find((g) => g.id === 'coma')!;
  assert.ok(Math.abs(m31.distanceMpc - 0.77) < 0.02);
  assert.ok(Math.abs(virgo.distanceMpc - 16.5) < 0.1);
  // Coma Cluster (z = 0.0231) under Planck 2018 flat ΛCDM (H0=67.4, Ωm=0.315, Ωr=9.2e-5): D_C ≈ 102.2 Mpc
  assert.ok(
    coma.redshiftZ === 0.0231 &&
      coma.comovingMpc !== undefined &&
      coma.lookbackGyr !== undefined &&
      coma.luminosityMpc !== undefined
  );
  assert.ok(Math.abs(coma.distanceMpc - 102.2) < 0.8);
  assert.ok(coma.luminosityMpc > coma.comovingMpc);
  assert.ok(coma.lookbackGyr < coma.comovingMpc * MPC_TO_GLY);

  const packed = packGalaxiesToFloat32(LANDMARK_GALAXY_CATALOG.galaxies);
  assert.equal(packed.length, LANDMARK_GALAXY_CATALOG.galaxies.length * 4);
  assert.ok(Number.isFinite(packed[0]));
});

test('computeLambdaCdmDistances uses unified Ω_r = 9.2e-5 dual integrals matching cosmology.ts', () => {
  assert.equal(PLANCK_OMEGA_R, 9.2e-5);
  for (const z of [0.1, 1.0, 5.0, CMB_RECOMBINATION_Z]) {
    const gc = computeLambdaCdmDistances(z);
    assert.ok(Math.abs(gc.comovingMpc * MPC_TO_GLY - comovingGly(z)) < 1e-12);
    assert.ok(Math.abs(gc.lookbackGyr - lookbackGyr(z)) < 1e-12);
    assert.ok(Math.abs(gc.luminosityMpc * MPC_TO_GLY - luminosityGly(z)) < 1e-12);
    assert.ok(Math.abs(gc.angularDiameterMpc * MPC_TO_GLY - angularDiameterGly(z)) < 1e-12);
    // Physically distinct integrals: lookback time in Gyr is always strictly less than comoving light-travel distance in Gly
    assert.ok(gc.lookbackGyr < gc.comovingMpc * MPC_TO_GLY);
    // Flux distance D_L = (1 + z) D_C is strictly larger than placement D_C
    assert.ok(gc.luminosityMpc > gc.comovingMpc);
  }
});
