/**
 * Real extragalactic galaxy catalogs for the Cosmic Web (2MRS & Cosmicflows-4).
 * Replaces procedural Voronoi filaments with real sky coordinates (RA, Dec),
 * redshift/distance moduli, Galactic XYZ coordinates in Mpc, and verified landmark clusters.
 */

import { icrsToGalactic } from './floatingOrigin';
import {
  angularDiameterGly,
  C_KM_S,
  comovingGly,
  lookbackGyr as cosmologyLookbackGyr,
  luminosityGly,
  MPC_TO_GLY,
  PLANCK2018_H0_KM_S_MPC,
  PLANCK2018_OMEGA_LAMBDA,
  PLANCK2018_OMEGA_M,
  PLANCK2018_OMEGA_R,
} from './cosmology';

export type GalaxyCatalogSource = '2mrs-live' | 'cf4-live' | 'curated-landmark-snapshot';

export interface GalaxyRecord {
  id: string;
  name: string;
  raDeg: number;
  decDeg: number;
  distanceMpc: number;
  czKmS: number;
  /** Galactic Cartesian coordinates in Megaparsecs (X = toward GC, Y = disk rotation, Z = NGP). */
  gxMpc: number;
  gyMpc: number;
  gzMpc: number;
  /** Apparent / morphological brightness proxy (0..1). */
  weight: number;
  kind: 'galaxy' | 'cluster' | 'supercluster';
  redshiftZ?: number;
  /** Comoving radial distance D_C(z) in Mpc (3D placement ONLY). */
  comovingMpc?: number;
  /** Lookback / light-travel time t_L(z) in Gyr (inspector light-travel row ONLY). */
  lookbackGyr?: number;
  /** Luminosity distance D_L(z) = (1+z) D_C(z) in Mpc (flux distance — NOT a 3D placement). */
  luminosityMpc?: number;
  /** Angular diameter distance D_A(z) = D_C(z) / (1+z) in Mpc. */
  angularDiameterMpc?: number;
}

export interface GalaxyCatalogDataset {
  source: GalaxyCatalogSource;
  fetchedAtIso: string;
  hubbleConstant: number;
  galaxies: GalaxyRecord[];
}

export const PLANCK_H0_KM_S_MPC = PLANCK2018_H0_KM_S_MPC;
export const PLANCK_OMEGA_M = PLANCK2018_OMEGA_M;
export const PLANCK_OMEGA_LAMBDA = PLANCK2018_OMEGA_LAMBDA;
export const PLANCK_OMEGA_R = PLANCK2018_OMEGA_R;
export const SPEED_OF_LIGHT_KM_S = C_KM_S;

/**
 * Computes flat ΛCDM cosmological distances and distinct lookback time via the
 * authoritative log-spaced Simpson integrator in `cosmology.ts`, including
 * radiation density `Ω_r = 9.2e-5` in `E(z') = sqrt(Ω_r (1+z')^4 + Ω_m (1+z')^3 + Ω_Λ)`:
 *  - `comovingMpc`: D_C(z) in Mpc (3D placement ONLY)
 *  - `lookbackGyr`: t_L(z) in Gyr (light-travel time ONLY — never conflate with D_C)
 *  - `luminosityMpc`: D_L(z) = (1+z) D_C(z) in Mpc (flux distance — NOT a 3D placement)
 *  - `angularDiameterMpc`: D_A(z) = D_C(z) / (1+z) in Mpc
 */
export function computeLambdaCdmDistances(
  z: number,
  h0 = PLANCK_H0_KM_S_MPC,
  omegaM = PLANCK_OMEGA_M,
  omegaLambda = PLANCK_OMEGA_LAMBDA,
  omegaR = PLANCK_OMEGA_R
): {
  comovingMpc: number;
  lookbackGyr: number;
  luminosityMpc: number;
  angularDiameterMpc: number;
  czKmS: number;
} {
  const safeZ = Math.max(0, z);
  if (safeZ === 0) {
    return { comovingMpc: 0, lookbackGyr: 0, luminosityMpc: 0, angularDiameterMpc: 0, czKmS: 0 };
  }
  const comovingMpc = comovingGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  const lookback = cosmologyLookbackGyr(safeZ, h0, omegaM, omegaLambda, omegaR);
  const luminosityMpc = luminosityGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  const angularDiameterMpc =
    angularDiameterGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  return {
    comovingMpc,
    lookbackGyr: lookback,
    luminosityMpc,
    angularDiameterMpc,
    czKmS: SPEED_OF_LIGHT_KM_S * safeZ,
  };
}

/** Converts ICRS `(raDeg, decDeg)` and distance in Mpc into Galactic Cartesian `(x, y, z)` Mpc. */
export function galaxySphericalToGalacticMpc(
  raDeg: number,
  decDeg: number,
  distanceMpc: number
): { gxMpc: number; gyMpc: number; gzMpc: number } {
  const ra = (raDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const cosD = Math.cos(dec);
  const icrs = {
    x: cosD * Math.cos(ra),
    y: cosD * Math.sin(ra),
    z: Math.sin(dec),
  };
  const gal = icrsToGalactic(icrs);
  return {
    gxMpc: gal.x * distanceMpc,
    gyMpc: gal.y * distanceMpc,
    gzMpc: gal.z * distanceMpc,
  };
}

/** Converts distance modulus `mu` (mag) into luminosity distance in Mpc. */
export function distanceModulusToMpc(mu: number): number {
  return Math.pow(10, (mu - 25) / 5);
}

/**
 * Parses CDS VizieR TAP TSV responses for either:
 * - 2MRS (`J/ApJS/199/26/table1`): columns `RAJ2000, DEJ2000, cz, ...`
 * - Cosmicflows-4 (`J/ApJ/944/94/table2`): columns `RAJ2000, DEJ2000, DM, Vcmb, ...`
 */
export function parseVizieRTsvCatalog(
  tsv: string,
  catalog: '2mrs' | 'cf4',
  hubbleConstant = PLANCK_H0_KM_S_MPC
): GalaxyRecord[] {
  const lines = tsv.split(/\r?\n/);
  if (lines.length < 2) return [];

  // Skip leading comment lines
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l.startsWith('#')) continue;
    headerIdx = i;
    break;
  }
  if (headerIdx === -1) return [];

  const cols = lines[headerIdx].split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
  const idxRa = cols.findIndex((c) => /^(raj2000|ra|radeg|_raj2000)$/i.test(c));
  const idxDec = cols.findIndex((c) => /^(dej2000|dec|dedeg|_dej2000)$/i.test(c));
  const idxCz = cols.findIndex((c) => /^(cz|vcmb|vel|vhel)$/i.test(c));
  const idxDm = cols.findIndex((c) => /^(dm|mod|mu)$/i.test(c));
  const idxName = cols.findIndex((c) => /^(id|name|pgc|tmass|2masx)$/i.test(c));

  if (idxRa === -1 || idxDec === -1) return [];

  const out: GalaxyRecord[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    const row = raw.split('\t');
    const raDeg = Number(row[idxRa]);
    const decDeg = Number(row[idxDec]);
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg)) continue;

    const cz = idxCz >= 0 ? Number(row[idxCz]) : NaN;
    const dm = idxDm >= 0 ? Number(row[idxDm]) : NaN;

    let distMpc: number;
    if (catalog === 'cf4' && Number.isFinite(dm) && dm > 10 && dm < 46) {
      distMpc = distanceModulusToMpc(dm);
    } else if (Number.isFinite(cz) && cz > 50) {
      distMpc = cz / hubbleConstant;
    } else {
      continue;
    }
    if (!Number.isFinite(distMpc) || distMpc <= 0.01 || distMpc > 650) continue;

    const g = galaxySphericalToGalacticMpc(raDeg, decDeg, distMpc);
    const label = idxName >= 0 && row[idxName]?.trim() ? row[idxName].trim() : `${catalog.toUpperCase()}-${i}`;
    out.push({
      id: `${catalog}:${label}`,
      name: label,
      raDeg,
      decDeg,
      distanceMpc: distMpc,
      czKmS: Number.isFinite(cz) ? cz : distMpc * hubbleConstant,
      ...g,
      weight: distMpc < 30 ? 0.95 : distMpc < 120 ? 0.65 : 0.42,
      kind: 'galaxy',
    });
  }

  return out;
}

/**
 * Packs a galaxy catalog into a compact Float32Array `[gx, gy, gz, weight, ...]`
 * suitable for direct GPU `BufferAttribute` upload with minimal memory overhead.
 */
export function packGalaxiesToFloat32(galaxies: ReadonlyArray<GalaxyRecord>): Float32Array {
  const buf = new Float32Array(galaxies.length * 4);
  for (let i = 0; i < galaxies.length; i++) {
    const g = galaxies[i];
    const i4 = i * 4;
    buf[i4] = g.gxMpc;
    buf[i4 + 1] = g.gyMpc;
    buf[i4 + 2] = g.gzMpc;
    buf[i4 + 3] = g.weight;
  }
  return buf;
}

/**
 * Verified landmark real-world galaxies, clusters, and superclusters (NASA/NED/CF4 distances)
 * used as an immediate zero-latency anchor layer and honest offline fallback when VizieR TAP is unreachable.
 */
const RAW_LANDMARKS: Array<{
  id: string;
  name: string;
  raDeg: number;
  decDeg: number;
  distanceMpc: number;
  redshiftZ?: number;
  weight: number;
  kind: 'galaxy' | 'cluster' | 'supercluster';
}> = [
  // Local Group & immediate dwarfs (0 – 1.5 Mpc)
  { id: 'mw', name: 'Milky Way', raDeg: 0, decDeg: 0, distanceMpc: 0.001, weight: 1.0, kind: 'galaxy' },
  { id: 'lmc', name: 'Large Magellanic Cloud', raDeg: 80.89, decDeg: -69.76, distanceMpc: 0.05, weight: 0.85, kind: 'galaxy' },
  { id: 'smc', name: 'Small Magellanic Cloud', raDeg: 13.16, decDeg: -72.8, distanceMpc: 0.06, weight: 0.78, kind: 'galaxy' },
  { id: 'ngc6822', name: 'Barnard Galaxy (NGC 6822)', raDeg: 296.23, decDeg: -14.8, distanceMpc: 0.5, weight: 0.62, kind: 'galaxy' },
  { id: 'ic1613', name: 'IC 1613', raDeg: 16.2, decDeg: 2.13, distanceMpc: 0.73, weight: 0.58, kind: 'galaxy' },
  { id: 'm31', name: 'Andromeda (M31)', raDeg: 10.6847, decDeg: 41.2687, distanceMpc: 0.77, weight: 1.0, kind: 'galaxy' },
  { id: 'm32', name: 'M32', raDeg: 10.674, decDeg: 40.865, distanceMpc: 0.76, weight: 0.68, kind: 'galaxy' },
  { id: 'm110', name: 'M110', raDeg: 10.092, decDeg: 41.685, distanceMpc: 0.82, weight: 0.68, kind: 'galaxy' },
  { id: 'm33', name: 'Triangulum (M33)', raDeg: 23.4621, decDeg: 30.6602, distanceMpc: 0.85, weight: 0.86, kind: 'galaxy' },
  { id: 'ngc3109', name: 'NGC 3109', raDeg: 150.78, decDeg: -26.16, distanceMpc: 1.33, weight: 0.56, kind: 'galaxy' },
  // Local Sheet / M81 / Sculptor / Centaurus A groups (2 – 12 Mpc)
  { id: 'ic342', name: 'IC 342', raDeg: 56.7, decDeg: 68.1, distanceMpc: 3.3, weight: 0.74, kind: 'galaxy' },
  { id: 'ngc253', name: 'Sculptor Galaxy (NGC 253)', raDeg: 11.888, decDeg: -25.288, distanceMpc: 3.5, weight: 0.82, kind: 'galaxy' },
  { id: 'm81', name: 'Bode Galaxy (M81)', raDeg: 148.888, decDeg: 69.065, distanceMpc: 3.6, weight: 0.84, kind: 'galaxy' },
  { id: 'm82', name: 'Cigar Galaxy (M82)', raDeg: 148.968, decDeg: 69.68, distanceMpc: 3.6, weight: 0.8, kind: 'galaxy' },
  { id: 'cen-a', name: 'Centaurus A (NGC 5128)', raDeg: 201.365, decDeg: -43.019, distanceMpc: 3.8, weight: 0.85, kind: 'galaxy' },
  { id: 'm83', name: 'Southern Pinwheel (M83)', raDeg: 204.254, decDeg: -29.866, distanceMpc: 4.6, weight: 0.82, kind: 'galaxy' },
  { id: 'm94', name: "Croc's Eye Galaxy (M94)", raDeg: 192.721, decDeg: 41.12, distanceMpc: 4.7, weight: 0.76, kind: 'galaxy' },
  { id: 'ngc2403', name: 'NGC 2403', raDeg: 114.214, decDeg: 65.603, distanceMpc: 3.2, weight: 0.7, kind: 'galaxy' },
  { id: 'm101', name: 'Pinwheel Galaxy (M101)', raDeg: 210.802, decDeg: 54.349, distanceMpc: 6.4, weight: 0.84, kind: 'galaxy' },
  { id: 'm64', name: 'Black Eye Galaxy (M64)', raDeg: 194.182, decDeg: 21.683, distanceMpc: 5.3, weight: 0.74, kind: 'galaxy' },
  { id: 'm51', name: 'Whirlpool Galaxy (M51)', raDeg: 202.47, decDeg: 47.195, distanceMpc: 8.6, weight: 0.88, kind: 'galaxy' },
  { id: 'm104', name: 'Sombrero Galaxy (M104)', raDeg: 189.998, decDeg: -11.623, distanceMpc: 9.5, weight: 0.86, kind: 'galaxy' },
  { id: 'm106', name: 'M106', raDeg: 184.74, decDeg: 47.304, distanceMpc: 7.6, weight: 0.78, kind: 'galaxy' },
  { id: 'm66', name: 'Leo Triplet (M66)', raDeg: 170.063, decDeg: 12.992, distanceMpc: 10.2, weight: 0.76, kind: 'galaxy' },
  { id: 'ngc4565', name: 'Needle Galaxy (NGC 4565)', raDeg: 189.087, decDeg: 25.988, distanceMpc: 11.9, weight: 0.78, kind: 'galaxy' },
  // Virgo, Fornax, Ursa Major & Eridanus local supercluster volume (12 – 35 Mpc)
  { id: 'm109', name: 'M109 (Ursa Major)', raDeg: 179.4, decDeg: 53.375, distanceMpc: 18.6, weight: 0.75, kind: 'galaxy' },
  { id: 'm86', name: 'M86 (Virgo)', raDeg: 186.549, decDeg: 12.946, distanceMpc: 16.2, weight: 0.82, kind: 'galaxy' },
  { id: 'm49', name: 'M49 (Virgo B)', raDeg: 187.445, decDeg: 8.0, distanceMpc: 16.7, weight: 0.86, kind: 'galaxy' },
  { id: 'm60', name: 'M60 (Virgo)', raDeg: 190.917, decDeg: 11.553, distanceMpc: 16.8, weight: 0.82, kind: 'galaxy' },
  { id: 'virgo', name: 'Virgo Cluster (M87)', raDeg: 187.7059, decDeg: 12.3911, distanceMpc: 16.5, weight: 1.0, kind: 'cluster' },
  { id: 'm99', name: 'M99 (Virgo)', raDeg: 184.707, decDeg: 14.416, distanceMpc: 15.8, weight: 0.74, kind: 'galaxy' },
  { id: 'fornax', name: 'Fornax Cluster (NGC 1399)', raDeg: 54.62, decDeg: -35.45, distanceMpc: 19.0, weight: 0.9, kind: 'cluster' },
  { id: 'ngc1365', name: 'Great Barred Spiral (NGC 1365)', raDeg: 53.402, decDeg: -36.14, distanceMpc: 18.1, weight: 0.78, kind: 'galaxy' },
  { id: 'ngc1407', name: 'Eridanus Group (NGC 1407)', raDeg: 55.049, decDeg: -18.58, distanceMpc: 23.0, weight: 0.76, kind: 'cluster' },
  { id: 'ngc5846', name: 'NGC 5846 Group', raDeg: 226.622, decDeg: 1.606, distanceMpc: 26.0, weight: 0.75, kind: 'cluster' },
  { id: 'dorado', name: 'Dorado Group', raDeg: 64.93, decDeg: -55.8, distanceMpc: 19.5, weight: 0.72, kind: 'cluster' },
  { id: 'antlia', name: 'Antlia Cluster (Abell S0636)', raDeg: 157.52, decDeg: -35.33, distanceMpc: 40.7, redshiftZ: 0.0094, weight: 0.84, kind: 'cluster' },
  // Hydra-Centaurus, Great Attractor, Perseus-Pisces & Pavo-Indus (40 – 90 Mpc)
  { id: 'centaurus', name: 'Centaurus Cluster (Abell 3526)', raDeg: 192.2, decDeg: -41.31, distanceMpc: 48.0, redshiftZ: 0.0114, weight: 0.92, kind: 'cluster' },
  { id: 'hydra', name: 'Hydra Cluster (Abell 1060)', raDeg: 159.17, decDeg: -27.53, distanceMpc: 54.0, redshiftZ: 0.0126, weight: 0.9, kind: 'cluster' },
  { id: 'pavo', name: 'Pavo-Indus Supercluster', raDeg: 304.6, decDeg: -70.8, distanceMpc: 62.0, redshiftZ: 0.014, weight: 0.85, kind: 'supercluster' },
  { id: 'norma', name: 'Norma Cluster (Great Attractor)', raDeg: 243.8, decDeg: -60.9, distanceMpc: 68.0, redshiftZ: 0.0157, weight: 0.98, kind: 'supercluster' },
  { id: 'pegasus', name: 'Pegasus I Cluster', raDeg: 350.1, decDeg: 8.2, distanceMpc: 55.0, redshiftZ: 0.0129, weight: 0.78, kind: 'cluster' },
  { id: 'pisces', name: 'Pisces Cluster', raDeg: 18.8, decDeg: 32.4, distanceMpc: 70.0, redshiftZ: 0.0167, weight: 0.86, kind: 'cluster' },
  { id: 'abell262', name: 'Abell 262 (Perseus-Pisces)', raDeg: 28.2, decDeg: 36.15, distanceMpc: 68.0, redshiftZ: 0.0163, weight: 0.85, kind: 'cluster' },
  { id: 'perseus', name: 'Perseus Cluster (Abell 426)', raDeg: 49.95, decDeg: 41.51, distanceMpc: 73.0, redshiftZ: 0.0179, weight: 0.95, kind: 'cluster' },
  { id: 'abell3571', name: 'Abell 3571', raDeg: 206.87, decDeg: -32.87, distanceMpc: 170.0, redshiftZ: 0.0391, weight: 0.86, kind: 'cluster' },
  { id: 'abell194', name: 'Abell 194', raDeg: 21.45, decDeg: -1.43, distanceMpc: 76.0, redshiftZ: 0.018, weight: 0.78, kind: 'cluster' },
  { id: 'abell539', name: 'Abell 539', raDeg: 79.16, decDeg: 6.44, distanceMpc: 125.0, redshiftZ: 0.0285, weight: 0.82, kind: 'cluster' },
  // Coma Wall, Leo, Ophiuchus, Hercules & Shapley Superclusters (90 – 250+ Mpc)
  { id: 'leo', name: 'Leo Cluster (Abell 1367)', raDeg: 176.12, decDeg: 19.84, distanceMpc: 94.0, redshiftZ: 0.022, weight: 0.92, kind: 'cluster' },
  { id: 'coma', name: 'Coma Cluster (Abell 1656)', raDeg: 194.953, decDeg: 27.9807, distanceMpc: 99.0, redshiftZ: 0.0231, weight: 1.0, kind: 'cluster' },
  { id: 'ophiuchus', name: 'Ophiuchus Supercluster', raDeg: 258.12, decDeg: -23.37, distanceMpc: 114.0, redshiftZ: 0.028, weight: 0.94, kind: 'supercluster' },
  { id: 'abell2199', name: 'Abell 2199', raDeg: 247.16, decDeg: 39.55, distanceMpc: 132.0, redshiftZ: 0.0301, weight: 0.88, kind: 'cluster' },
  { id: 'hercules', name: 'Hercules Supercluster (Abell 2151)', raDeg: 241.3, decDeg: 17.7, distanceMpc: 154.0, redshiftZ: 0.0366, weight: 0.92, kind: 'supercluster' },
  { id: 'abell1689', name: 'Abell 1689', raDeg: 197.87, decDeg: -1.34, distanceMpc: 790.0, redshiftZ: 0.183, weight: 0.9, kind: 'cluster' },
  { id: 'shapley', name: 'Shapley Supercluster (A3558)', raDeg: 202.0, decDeg: -31.5, distanceMpc: 200.0, redshiftZ: 0.048, weight: 1.0, kind: 'supercluster' },
  { id: 'columba', name: 'Columba Supercluster', raDeg: 85.0, decDeg: -26.0, distanceMpc: 225.0, redshiftZ: 0.053, weight: 0.84, kind: 'supercluster' },
  { id: 'pisces-cetus', name: 'Pisces-Cetus Supercluster', raDeg: 10.5, decDeg: -10.0, distanceMpc: 260.0, redshiftZ: 0.062, weight: 0.94, kind: 'supercluster' },
  { id: 'horologium', name: 'Horologium-Reticulum Supercluster', raDeg: 50.0, decDeg: -50.0, distanceMpc: 280.0, redshiftZ: 0.067, weight: 0.96, kind: 'supercluster' },
];

export const LANDMARK_GALAXY_CATALOG: GalaxyCatalogDataset = {
  source: 'curated-landmark-snapshot',
  fetchedAtIso: '2026-01-01T00:00:00.000Z',
  hubbleConstant: PLANCK_H0_KM_S_MPC,
  galaxies: RAW_LANDMARKS.map((g) => {
    const lcdm = g.redshiftZ !== undefined ? computeLambdaCdmDistances(g.redshiftZ) : null;
    // Use exact flat ΛCDM comoving distance for 3D placement when spectroscopic redshift is known
    const placementMpc = lcdm ? lcdm.comovingMpc : g.distanceMpc;
    return {
      id: g.id,
      name: g.name,
      raDeg: g.raDeg,
      decDeg: g.decDeg,
      distanceMpc: placementMpc,
      czKmS: lcdm ? lcdm.czKmS : g.distanceMpc * PLANCK_H0_KM_S_MPC,
      ...(lcdm
        ? {
            redshiftZ: g.redshiftZ,
            comovingMpc: lcdm.comovingMpc,
            lookbackGyr: lcdm.lookbackGyr,
            luminosityMpc: lcdm.luminosityMpc,
            angularDiameterMpc: lcdm.angularDiameterMpc,
          }
        : {}),
      ...galaxySphericalToGalacticMpc(g.raDeg, g.decDeg, placementMpc),
      weight: g.weight,
      kind: g.kind,
    };
  }),
};
