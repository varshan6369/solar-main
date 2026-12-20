/**
 * Unified 64-bit Float64 Relational Universe Node Graph (outside the frozen Solar System).
 *
 * Single Source of Truth:
 * - Every celestial object stores canonical observational inputs (RA_J2000, Dec_J2000, distance OR redshift z).
 * - Float64 Galactic Cartesian positions `posGalLy` are anchored strictly to Sol = (0, 0, 0),
 *   with +X toward Galactic Center (l=0, b=0), +Y along Galactic rotation (l=90, b=0),
 *   and +Z toward North Galactic Pole (b=+90).
 * - Redshift objects use `comovingGly(z)` for 3D placement and `lookbackGyr(z)` strictly
 *   for light-travel time — NEVER conflated!
 * - Every node carries explicit `dataOrigin`, `licenseId`, `provenanceBadge`, `parentId`,
 *   and weighted `neighborIds` edges so pairwise displacement, bearing, distance, and
 *   graph ancestry can be queried between ANY two objects in the universe.
 */

import {
  angularDiameterGly,
  CMB_RECOMBINATION_Z,
  comovingGly,
  lookbackGyr,
  luminosityGly,
  OBSERVABLE_CMB_RADIUS_GLY,
  OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY,
} from './cosmology';
import {
  galacticCartesianToLonLat,
  galacticToIcrs,
  icrsSphericalToCartesian,
  icrsToGalactic,
  Vec3d,
} from './floatingOrigin';
import { LANDMARK_GALAXY_CATALOG } from './galaxyCatalog';
import { STELLAR_CATALOG } from './stellarCatalog';

export type NodeDataOrigin = 'measured' | 'illustrative' | 'modeled-lcdm';

export type NodeCategory =
  | 'star'
  | 'compact'
  | 'nebula'
  | 'satellite'
  | 'galaxy'
  | 'group'
  | 'cluster'
  | 'supercluster'
  | 'void'
  | 'wall'
  | 'horizon';

export interface CosmicNode {
  id: string;
  name: string;
  category: NodeCategory;
  raDeg: number;
  decDeg: number;
  /** Exact Galactic Cartesian position in light-years anchored at Sol = (0, 0, 0). */
  posGalLy: Vec3d;
  /** Galactic longitude/latitude (deg) derived from posGalLy. */
  lDeg: number;
  bDeg: number;
  /** Comoving / Euclidean placement distance from Sol in light-years. */
  comovingDistanceLy: number;
  /** Light-travel / lookback time from Sol in years (computed via lookbackGyr(z) when z > 0). */
  lightTravelYears: number;
  /** Optional cosmological redshift z. */
  redshiftZ?: number;
  luminosityDistanceGly?: number;
  angularDiameterDistanceGly?: number;
  /** Explicit hierarchy parent in the relational universe graph. */
  parentId: string | null;
  /** Connected neighbor node IDs (tidal bridges, cluster membership, filament links). */
  neighborIds: string[];
  dataOrigin: NodeDataOrigin;
  licenseId: string;
  provenanceBadge: string;
}

export interface PairwiseNodeRelation {
  fromId: string;
  toId: string;
  /** Exact Float64 Galactic displacement vector B - A in light-years. */
  deltaGalLy: Vec3d;
  /** Exact Float64 comoving/Euclidean distance in light-years. */
  distanceLy: number;
  /** Formatted distance (AU / ly / Mly / Gly). */
  distanceFormatted: string;
  /** Light-travel time (for Sol -> high-z uses lookbackGyr(z); otherwise distance / c). */
  lightTravelYears: number;
  lightTravelFormatted: string;
  usedCosmologicalLookback: boolean;
  /** Bearing from node A toward node B in Galactic & ICRS equatorial coordinates. */
  bearingGal: { lDeg: number; bDeg: number };
  bearingIcrs: { raDeg: number; decDeg: number };
  /** Shortest graph ancestry path connecting A and B via parentId. */
  graphPath: string[];
  lowestCommonAncestorId: string | null;
}

const MPC_TO_LY = 3_261_563.777;
const GLY_TO_LY = 1e9;
const AU_IN_LY = 1 / 63_241.077;

function formatDistanceLy(ly: number): string {
  if (ly < 0.05) return `${(ly / AU_IN_LY).toLocaleString('en-US', { maximumFractionDigits: 1 })} AU`;
  if (ly < 1_000) return `${ly.toLocaleString('en-US', { maximumFractionDigits: ly < 20 ? 3 : 1 })} ly`;
  if (ly < 1e6) return `${(ly / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 })} kly`;
  if (ly < 1e9) return `${(ly / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })} Mly`;
  return `${(ly / 1e9).toLocaleString('en-US', { maximumFractionDigits: 3 })} Gly`;
}

function formatLightTimeYears(yr: number): string {
  if (yr < 0.05) return `${(yr * 365.25).toFixed(1)} light-days`;
  if (yr < 1_000) return `${yr.toLocaleString('en-US', { maximumFractionDigits: yr < 20 ? 3 : 1 })} yr`;
  if (yr < 1e6) return `${(yr / 1e3).toLocaleString('en-US', { maximumFractionDigits: 1 })} kyr`;
  if (yr < 1e9) return `${(yr / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })} Myr`;
  return `${(yr / 1e9).toLocaleString('en-US', { maximumFractionDigits: 3 })} Gyr`;
}

function makeNode(input: {
  id: string;
  name: string;
  category: NodeCategory;
  raDeg: number;
  decDeg: number;
  distanceLy?: number;
  redshiftZ?: number;
  parentId: string | null;
  neighborIds?: string[];
  dataOrigin: NodeDataOrigin;
  licenseId: string;
  provenanceBadge: string;
}): CosmicNode {
  const hasZ = input.redshiftZ !== undefined && input.redshiftZ > 0.005;
  const comovingLy = hasZ
    ? comovingGly(input.redshiftZ!) * GLY_TO_LY
    : Math.max(0, input.distanceLy ?? 0);
  const lightTravelYears = hasZ
    ? lookbackGyr(input.redshiftZ!) * 1e9
    : comovingLy;

  const icrs = icrsSphericalToCartesian(input.raDeg, input.decDeg, comovingLy);
  const rawGal = icrsToGalactic(icrs);
  const gal: Vec3d = {
    x: rawGal.x === 0 ? 0 : rawGal.x,
    y: rawGal.y === 0 ? 0 : rawGal.y,
    z: rawGal.z === 0 ? 0 : rawGal.z,
  };
  const { lDeg, bDeg } = galacticCartesianToLonLat(gal);

  return {
    id: input.id,
    name: input.name,
    category: input.category,
    raDeg: input.raDeg,
    decDeg: input.decDeg,
    posGalLy: gal,
    lDeg,
    bDeg,
    comovingDistanceLy: comovingLy,
    lightTravelYears,
    ...(hasZ
      ? {
          redshiftZ: input.redshiftZ,
          luminosityDistanceGly: luminosityGly(input.redshiftZ!),
          angularDiameterDistanceGly: angularDiameterGly(input.redshiftZ!),
        }
      : input.redshiftZ !== undefined
        ? { redshiftZ: input.redshiftZ }
        : {}),
    parentId: input.parentId,
    neighborIds: input.neighborIds ? [...input.neighborIds] : [],
    dataOrigin: input.dataOrigin,
    licenseId: input.licenseId,
    provenanceBadge: input.provenanceBadge,
  };
}

/** Additional exact J2000 nearby stars highlighted in the reference video (1–15 ly). */
const EXTRA_VIDEO_NEAR_STARS: ReadonlyArray<{
  id: string;
  name: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  neighbors?: string[];
}> = [
  { id: 'alpha-cen-a', name: 'Alpha Centauri A', raDeg: 219.9021, decDeg: -60.834, distanceLy: 4.344, neighbors: ['proxima-centauri', 'alpha-cen-b'] },
  { id: 'alpha-cen-b', name: 'Alpha Centauri B', raDeg: 219.8961, decDeg: -60.8375, distanceLy: 4.344, neighbors: ['alpha-cen-a', 'proxima-centauri'] },
  { id: 'wolf-359', name: 'Wolf 359', raDeg: 164.1203, decDeg: 7.0147, distanceLy: 7.856 },
  { id: 'lalande-21185', name: 'Lalande 21185', raDeg: 165.8341, decDeg: 35.9699, distanceLy: 8.304 },
  { id: 'ross-154', name: 'Ross 154', raDeg: 282.4557, decDeg: -23.8362, distanceLy: 9.706 },
  { id: 'ross-248', name: 'Ross 248', raDeg: 355.4791, decDeg: 44.1779, distanceLy: 10.306 },
  { id: 'epsilon-eridani', name: 'Epsilon Eridani', raDeg: 53.2327, decDeg: -9.4583, distanceLy: 10.475 },
  { id: 'ross-128', name: 'Ross 128', raDeg: 176.935, decDeg: 0.8046, distanceLy: 11.007 },
  { id: 'procyon', name: 'Procyon', raDeg: 114.8255, decDeg: 5.225, distanceLy: 11.46, neighbors: ['sirius'] },
  { id: '61-cygni', name: '61 Cygni', raDeg: 316.7248, decDeg: 38.7494, distanceLy: 11.404 },
  { id: 'groombridge-34', name: 'Groombridge 34', raDeg: 4.5954, decDeg: 44.0229, distanceLy: 11.619 },
  { id: 'epsilon-indi', name: 'Epsilon Indi', raDeg: 330.8402, decDeg: -56.786, distanceLy: 11.867 },
  { id: 'tau-ceti', name: 'Tau Ceti', raDeg: 26.017, decDeg: -15.9375, distanceLy: 11.912 },
];

/** McConnachie (2012) Milky Way halo satellite dwarf galaxies. */
const MILKY_WAY_DWARFS: ReadonlyArray<{
  id: string;
  name: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
}> = [
  { id: 'sgr-dwarf', name: 'Sagittarius Dwarf Galaxy', raDeg: 283.83, decDeg: -30.55, distanceLy: 78_000 },
  { id: 'ursa-major-ii', name: 'Ursa Major II Dwarf', raDeg: 132.875, decDeg: 63.13, distanceLy: 104_000 },
  { id: 'draco-dwarf', name: 'Draco Dwarf', raDeg: 260.052, decDeg: 57.915, distanceLy: 260_000 },
  { id: 'ursa-minor-dwarf', name: 'Ursa Minor Dwarf', raDeg: 227.285, decDeg: 67.223, distanceLy: 225_000 },
  { id: 'sculptor-dwarf', name: 'Sculptor Dwarf', raDeg: 15.039, decDeg: -33.709, distanceLy: 280_000 },
  { id: 'carina-dwarf', name: 'Carina Dwarf', raDeg: 100.403, decDeg: -50.966, distanceLy: 342_000 },
  { id: 'fornax-dwarf', name: 'Fornax Dwarf', raDeg: 39.997, decDeg: -34.449, distanceLy: 460_000 },
  { id: 'leo-ii-dwarf', name: 'Leo II Dwarf', raDeg: 168.37, decDeg: 22.152, distanceLy: 690_000 },
  { id: 'leo-i-dwarf', name: 'Leo I Dwarf', raDeg: 152.117, decDeg: 12.306, distanceLy: 820_000 },
];

function buildCanonicalNodes(): CosmicNode[] {
  const nodes: CosmicNode[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (n: CosmicNode) => {
    if (seenIds.has(n.id)) return;
    seenIds.add(n.id);
    nodes.push(n);
  };

  // 1) Sol origin anchor + local stellar catalog (HYG / Gaia DR3 / SIMBAD)
  for (const s of STELLAR_CATALOG) {
    const isSol = s.id === 'sol';
    pushUnique(
      makeNode({
        id: s.id,
        name: s.name,
        category: s.category === 'neutron' ? 'compact' : 'star',
        raDeg: s.raHours * 15,
        decDeg: s.decDeg,
        distanceLy: s.distanceLy,
        parentId: isSol ? 'orion-arm' : 'orion-arm',
        neighborIds: isSol ? ['proxima-centauri', 'alpha-cen-a', 'sirius'] : ['sol'],
        dataOrigin: 'measured',
        licenseId: isSol ? 'iau-pd' : 'hyg-cc-by-sa-4',
        provenanceBadge: isSol
          ? 'IAU origin anchor (0, 0, 0)'
          : 'Measured · Gaia DR3 / HYG (CC BY-SA 4.0)',
      })
    );
  }

  for (const st of EXTRA_VIDEO_NEAR_STARS) {
    pushUnique(
      makeNode({
        id: st.id,
        name: st.name,
        category: 'star',
        raDeg: st.raDeg,
        decDeg: st.decDeg,
        distanceLy: st.distanceLy,
        parentId: 'orion-arm',
        neighborIds: ['sol', ...(st.neighbors ?? [])],
        dataOrigin: 'measured',
        licenseId: 'hyg-cc-by-sa-4',
        provenanceBadge: 'Measured · HYG v4 (CC BY-SA 4.0) / Hipparcos',
      })
    );
  }

  // 2) Milky Way core & illustrative spiral arms (Spitzer/GLIMPSE ssc2008-10a)
  pushUnique(
    makeNode({
      id: 'orion-arm',
      name: 'Orion–Cygnus Arm',
      category: 'nebula',
      raDeg: 266.4168,
      decDeg: -29.0078,
      distanceLy: 0,
      parentId: 'mw',
      neighborIds: ['sagittarius-arm', 'perseus-arm'],
      dataOrigin: 'illustrative',
      licenseId: 'nasa-spitzer-pd',
      provenanceBadge: 'Barred-spiral model after GLIMPSE/Spitzer — arm geometry illustrative',
    })
  );
  pushUnique(
    makeNode({
      id: 'mw',
      name: 'Milky Way (Sgr A* Core)',
      category: 'galaxy',
      raDeg: 266.4168,
      decDeg: -29.0078,
      distanceLy: 26_670,
      parentId: 'local-group',
      neighborIds: ['lmc', 'smc', 'sgr-dwarf', 'm31'],
      dataOrigin: 'illustrative',
      licenseId: 'nasa-spitzer-pd',
      provenanceBadge: 'Barred-spiral model after GLIMPSE/Spitzer — arm geometry illustrative',
    })
  );

  // 3) Milky Way halo satellite dwarfs (McConnachie 2012)
  for (const d of MILKY_WAY_DWARFS) {
    pushUnique(
      makeNode({
        id: d.id,
        name: d.name,
        category: 'satellite',
        raDeg: d.raDeg,
        decDeg: d.decDeg,
        distanceLy: d.distanceLy,
        parentId: 'mw',
        neighborIds: ['mw'],
        dataOrigin: 'measured',
        licenseId: 'mcconnachie-open',
        provenanceBadge: 'Measured · McConnachie (2012) Local Group Dwarf Catalog',
      })
    );
  }

  // 4) Real galaxies, groups, clusters & superclusters from Cosmicflows-4 / 2MRS
  for (const g of LANDMARK_GALAXY_CATALOG.galaxies) {
    if (g.id === 'mw') continue;
    const isMeasuredSurvey = g.distanceMpc <= 430; // ~1.4 Gly CF4/2MRS anchor reach
    const parentId =
      g.distanceMpc <= 1.5
        ? 'local-group'
        : g.distanceMpc <= 30
          ? 'virgo'
          : g.distanceMpc <= 160
            ? 'laniakea'
            : 'observable-universe';

    pushUnique(
      makeNode({
        id: g.id,
        name: g.name,
        category:
          g.kind === 'supercluster'
            ? 'supercluster'
            : g.kind === 'cluster'
              ? 'cluster'
              : g.distanceMpc < 0.25
                ? 'satellite'
                : 'galaxy',
        raDeg: g.raDeg,
        decDeg: g.decDeg,
        distanceLy: g.distanceMpc * MPC_TO_LY,
        redshiftZ: g.redshiftZ,
        parentId,
        neighborIds:
          g.id === 'lmc'
            ? ['mw', 'smc']
            : g.id === 'smc'
              ? ['mw', 'lmc']
              : g.id === 'm31'
                ? ['mw', 'm33', 'm32', 'm110']
                : g.id === 'virgo'
                  ? ['local-group', 'centaurus', 'norma']
                  : [],
        dataOrigin: isMeasuredSurvey ? 'measured' : 'modeled-lcdm',
        licenseId: 'cf4-2mrs-open',
        provenanceBadge: isMeasuredSurvey
          ? 'Measured · Cosmicflows-4 / 2MRS / NED'
          : 'Measured landmark sky coord · Flat ΛCDM comoving distance',
      })
    );
  }

  // 5) Container structural nodes for exact graph ancestry
  pushUnique(
    makeNode({
      id: 'local-group',
      name: 'Local Group',
      category: 'group',
      raDeg: 10.68,
      decDeg: 41.27,
      distanceLy: 1.2e6,
      parentId: 'virgo',
      neighborIds: ['mw', 'm31', 'm33', 'cen-a', 'm81'],
      dataOrigin: 'measured',
      licenseId: 'cf4-2mrs-open',
      provenanceBadge: 'Measured · Local Group (~80+ galaxies, ~10 Mly span)',
    })
  );
  pushUnique(
    makeNode({
      id: 'laniakea',
      name: 'Laniakea Supercluster',
      category: 'supercluster',
      raDeg: 243.8,
      decDeg: -60.9,
      distanceLy: 220e6,
      parentId: 'pisces-cetus-complex',
      neighborIds: ['virgo', 'centaurus', 'hydra', 'norma', 'pavo'],
      dataOrigin: 'measured',
      licenseId: 'cf4-2mrs-open',
      provenanceBadge: 'Measured · Tully et al. (2014) / Cosmicflows-4 watershed',
    })
  );
  pushUnique(
    makeNode({
      id: 'pisces-cetus-complex',
      name: 'Pisces–Cetus Supercluster Complex',
      category: 'wall',
      raDeg: 10.5,
      decDeg: -10.0,
      redshiftZ: 0.062,
      parentId: 'observable-universe',
      neighborIds: ['laniakea', 'shapley', 'sloan-great-wall'],
      dataOrigin: 'measured',
      licenseId: 'cf4-2mrs-open',
      provenanceBadge: 'Measured landmark wall · Flat ΛCDM comoving placement',
    })
  );

  // 6) Large-scale published walls, voids, quasar groups & observable horizon
  pushUnique(
    makeNode({
      id: 'bootes-void',
      name: 'Boötes Void',
      category: 'void',
      raDeg: 222.5,
      decDeg: 46.0,
      redshiftZ: 0.052,
      parentId: 'observable-universe',
      dataOrigin: 'measured',
      licenseId: 'planck-lcdm',
      provenanceBadge: 'Published supervoid center · Flat ΛCDM comoving distance',
    })
  );
  pushUnique(
    makeNode({
      id: 'sloan-great-wall',
      name: 'Sloan Great Wall',
      category: 'wall',
      raDeg: 195.0,
      decDeg: -2.0,
      redshiftZ: 0.073,
      parentId: 'observable-universe',
      dataOrigin: 'measured',
      licenseId: 'planck-lcdm',
      provenanceBadge: 'Published SDSS wall center · Flat ΛCDM comoving distance',
    })
  );
  pushUnique(
    makeNode({
      id: 'huge-lqg',
      name: 'Huge-LQG (U1.27)',
      category: 'wall',
      raDeg: 162.5,
      decDeg: 10.0,
      redshiftZ: 1.27,
      parentId: 'observable-universe',
      dataOrigin: 'modeled-lcdm',
      licenseId: 'planck-lcdm',
      provenanceBadge: 'Published z=1.27 LQG · Flat ΛCDM D_C vs separate t_L',
    })
  );
  pushUnique(
    makeNode({
      id: 'hercules-crb-wall',
      name: 'Hercules–Corona Borealis Great Wall',
      category: 'wall',
      raDeg: 250.0,
      decDeg: 35.0,
      redshiftZ: 1.85,
      parentId: 'observable-universe',
      dataOrigin: 'modeled-lcdm',
      licenseId: 'planck-lcdm',
      provenanceBadge: 'Published GRB wall (z≈1.6–2.1) · Flat ΛCDM D_C vs separate t_L',
    })
  );
  pushUnique(
    makeNode({
      id: 'cmb-horizon',
      name: 'CMB Surface of Last Scattering',
      category: 'horizon',
      raDeg: 0,
      decDeg: 0,
      redshiftZ: CMB_RECOMBINATION_Z,
      parentId: 'observable-universe',
      dataOrigin: 'modeled-lcdm',
      licenseId: 'planck-lcdm',
      provenanceBadge: `Planck 2018 flat ΛCDM · r=${OBSERVABLE_CMB_RADIUS_GLY.toFixed(2)} Gly (diam ${(OBSERVABLE_CMB_RADIUS_GLY * 2).toFixed(2)} Gly)`,
    })
  );
  pushUnique(
    makeNode({
      id: 'observable-universe',
      name: 'Observable Universe (Particle Horizon)',
      category: 'horizon',
      raDeg: 0,
      decDeg: 0,
      distanceLy: OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY * GLY_TO_LY,
      parentId: null,
      dataOrigin: 'modeled-lcdm',
      licenseId: 'planck-lcdm',
      provenanceBadge: `Particle horizon r=${OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY} Gly (diam 93.0 Gly) · Modeled ΛCDM web beyond ~1.4 Gly`,
    })
  );

  return nodes;
}

export const UNIVERSE_NODES: readonly CosmicNode[] = buildCanonicalNodes();

export const UNIVERSE_NODES_BY_ID: Readonly<Record<string, CosmicNode>> = Object.fromEntries(
  UNIVERSE_NODES.map((n) => [n.id, n])
);

function ancestryChain(id: string): string[] {
  const chain: string[] = [];
  const visited = new Set<string>();
  let cur: string | null = id;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    chain.push(cur);
    cur = UNIVERSE_NODES_BY_ID[cur]?.parentId ?? null;
  }
  return chain;
}

/**
 * Queries exact Float64 pairwise relation between ANY two nodes in the universe graph.
 * Computes displacement vector B - A, Euclidean comoving distance, lookback/light-travel time,
 * Galactic + ICRS bearings from A toward B, and shared ancestry path.
 */
export function queryPairwiseRelation(fromId: string, toId: string): PairwiseNodeRelation | null {
  const a = UNIVERSE_NODES_BY_ID[fromId];
  const b = UNIVERSE_NODES_BY_ID[toId];
  if (!a || !b) return null;

  const deltaGalLy: Vec3d = {
    x: b.posGalLy.x - a.posGalLy.x,
    y: b.posGalLy.y - a.posGalLy.y,
    z: b.posGalLy.z - a.posGalLy.z,
  };
  const distLy = Math.hypot(deltaGalLy.x, deltaGalLy.y, deltaGalLy.z);

  const usedCosmologicalLookback =
    (fromId === 'sol' && b.redshiftZ !== undefined && b.redshiftZ > 0.005) ||
    (toId === 'sol' && a.redshiftZ !== undefined && a.redshiftZ > 0.005);

  const lightTravelYears = usedCosmologicalLookback
    ? fromId === 'sol'
      ? b.lightTravelYears
      : a.lightTravelYears
    : distLy;

  const bearingGalRaw = galacticCartesianToLonLat(deltaGalLy);
  const icrsVec = galacticToIcrs(deltaGalLy);
  const eqDist = Math.hypot(icrsVec.x, icrsVec.y, icrsVec.z);
  const decDeg = eqDist > 1e-18 ? (Math.asin(Math.max(-1, Math.min(1, icrsVec.z / eqDist))) * 180) / Math.PI : 0;
  let raDeg = eqDist > 1e-18 ? (Math.atan2(icrsVec.y, icrsVec.x) * 180) / Math.PI : 0;
  if (raDeg < 0) raDeg += 360;

  const chainA = ancestryChain(fromId);
  const chainB = ancestryChain(toId);
  const setB = new Set(chainB);
  let lca: string | null = null;
  let graphPath: string[] = [];
  for (let i = 0; i < chainA.length; i++) {
    if (setB.has(chainA[i])) {
      lca = chainA[i];
      const idxB = chainB.indexOf(lca);
      graphPath = [...chainA.slice(0, i + 1), ...chainB.slice(0, idxB).reverse()];
      break;
    }
  }

  return {
    fromId,
    toId,
    deltaGalLy,
    distanceLy: distLy,
    distanceFormatted: formatDistanceLy(distLy),
    lightTravelYears,
    lightTravelFormatted: formatLightTimeYears(lightTravelYears),
    usedCosmologicalLookback,
    bearingGal: { lDeg: bearingGalRaw.lDeg, bDeg: bearingGalRaw.bDeg },
    bearingIcrs: { raDeg, decDeg },
    graphPath,
    lowestCommonAncestorId: lca,
  };
}
