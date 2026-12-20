import {
  CMB_RECOMBINATION_Z,
  comovingGly,
  lookbackGyr,
  OBSERVABLE_CMB_RADIUS_GLY,
  OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY,
} from './cosmology';
import { icrsSphericalToCartesian, icrsToGalactic } from './floatingOrigin';
import { UNIVERSE_NODES_BY_ID } from './universeNodeGraph';

export type ExtragalacticTier = 'localgroup' | 'virgo' | 'supercluster' | 'cosmicweb' | 'universe';

export interface ExtragalacticEntry {
  id: string;
  /** Linked canonical node ID in UNIVERSE_NODES_BY_ID for exact 64-bit pairwise queries. */
  nodeId?: string;
  name: string;
  shortLabel: string;
  tier: ExtragalacticTier;
  classification: string;
  distanceLabel: string;
  lightTimeLabel: string;
  diameterLabel: string;
  massOrRedshift: string;
  accentHex: string;
  /** Scene coordinates within the object's local floating-origin tier (Three.js Y-up = +NGP). */
  pos: { x: number; y: number; z: number };
  /** Visual radius in local tier scene units. */
  visualRadius: number;
  /** Optional spiral disk inclination [rx, ry, rz] in radians for Local Group galaxies. */
  tilt?: [number, number, number];
  kind: 'spiral' | 'dwarf' | 'cluster' | 'attractor' | 'filament' | 'void' | 'horizon';
  summary: string;
  highlights: string[];
}

/**
 * Authoritative floating-origin scales per extragalactic tier:
 *  - localgroup:   1 unit = 0.05 Mly (50 kly)
 *  - virgo:        1 unit = 0.50 Mly (Local Volume & Virgo Supercluster, ~110 Mly span)
 *  - supercluster: 1 unit = 2.0 Mly  (Laniakea Supercluster, ~520 Mly span)
 *  - cosmicweb:    1 unit = 12.0 Mly (Large-scale dark-matter filament web, ~2.5 Gly span)
 *  - universe:     1 unit = 0.12 Gly = 120 Mly (46.5 Gly comoving horizon = 387.5 units)
 */
export const EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT: Readonly<Record<ExtragalacticTier, number>> = {
  localgroup: 0.05,
  virgo: 0.50,
  supercluster: 2.0,
  cosmicweb: 12.0,
  universe: 120.0,
};

export const UNIVERSE_GLY_PER_SCENE_UNIT =
  EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.universe / 1000;

/**
 * Curated scientifically grounded catalog spanning Local Group (Mly),
 * Virgo / Laniakea Supercluster (10–700 Mly), and the Observable Universe (Gly).
 */
export const EXTRAGALACTIC_CATALOG: ExtragalacticEntry[] = [
  // ================= TIER 5: LOCAL GROUP (1 unit = 0.05 Mly) =================
  {
    id: 'lg-milky-way',
    name: 'Milky Way Galaxy',
    shortLabel: 'Milky Way · You Are Here',
    tier: 'localgroup',
    classification: 'Barred Spiral (SBbc)',
    distanceLabel: '0 Mly (Home Galaxy)',
    lightTimeLabel: '0 yr',
    diameterLabel: '105,700 ly',
    massOrRedshift: '~1.15 × 10¹² M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 3.4,
    tilt: [0.18, 0.0, 0.08],
    kind: 'spiral',
    summary:
      'Our home barred spiral galaxy, hosting 100–400 billion stars and anchored by Sagittarius A* at its core. Second largest member of the Local Group.',
    highlights: [
      'Zoom inward below 0.55 Mly to smoothly re-enter the Milky Way spiral arms',
      'Surrounded by over 50 known dwarf satellite galaxies',
      'Approaching Andromeda (M31) at ~110 km/s',
    ],
  },
  {
    id: 'lg-lmc',
    name: 'Large Magellanic Cloud',
    shortLabel: 'LMC',
    tier: 'localgroup',
    classification: 'Magellanic Spiral Dwarf (SBm)',
    distanceLabel: '0.163 Mly (163,000 ly)',
    lightTimeLabel: '163,000 yr',
    diameterLabel: '32,200 ly',
    massOrRedshift: '~1.4 × 10¹¹ M☉',
    accentHex: '#93c5fd',
    pos: { x: -4.8, y: -2.1, z: 3.2 },
    visualRadius: 1.45,
    kind: 'dwarf',
    summary:
      'The largest and brightest satellite galaxy orbiting the Milky Way, home to the giant Tarantula Nebula starburst region and Supernova 1987A.',
    highlights: [
      'Fourth most massive galaxy in the Local Group',
      'Connected to the SMC by a tidal hydrogen bridge',
    ],
  },
  {
    id: 'lg-smc',
    name: 'Small Magellanic Cloud',
    shortLabel: 'SMC',
    tier: 'localgroup',
    classification: 'Dwarf Irregular (dIrr)',
    distanceLabel: '0.200 Mly (200,000 ly)',
    lightTimeLabel: '200,000 yr',
    diameterLabel: '18,900 ly',
    massOrRedshift: '~7 × 10⁹ M☉',
    accentHex: '#a5b4fc',
    pos: { x: -6.2, y: -3.2, z: 5.0 },
    visualRadius: 1.0,
    kind: 'dwarf',
    summary:
      'A metal-poor dwarf irregular galaxy containing hundreds of millions of stars, tidally stretched by gravitational encounters with the LMC and Milky Way.',
    highlights: ['Visible to the naked eye from the Southern Hemisphere'],
  },
  {
    id: 'lg-ngc6822',
    name: "Barnard's Galaxy (NGC 6822)",
    shortLabel: 'NGC 6822',
    tier: 'localgroup',
    classification: 'Barred Dwarf Irregular (IBm)',
    distanceLabel: '1.63 Mly',
    lightTimeLabel: '1.63 Myr',
    diameterLabel: '7,000 ly',
    massOrRedshift: '~1 × 10⁹ M☉',
    accentHex: '#c4b5fd',
    pos: { x: 24, y: -11, z: -20 },
    visualRadius: 1.15,
    kind: 'dwarf',
    summary:
      'An isolated dwarf irregular galaxy in Sagittarius filled with glowing H-II star-forming nebulae, historically used by Edwin Hubble to prove galaxies lie outside the Milky Way.',
    highlights: ['Key historical milestone in extragalactic distance measurement'],
  },
  {
    id: 'lg-andromeda',
    name: 'Andromeda Galaxy (M31)',
    shortLabel: 'Andromeda (M31)',
    tier: 'localgroup',
    classification: 'Grand Spiral (SA(s)b)',
    distanceLabel: '2.54 Mly',
    lightTimeLabel: '2.54 Myr',
    diameterLabel: '152,000 ly',
    massOrRedshift: '~1.5 × 10¹² M☉',
    accentHex: '#fcd34d',
    pos: { x: 38, y: 14, z: 31 },
    visualRadius: 5.2,
    tilt: [0.95, 0.42, -0.35],
    kind: 'spiral',
    summary:
      'The largest spiral galaxy in the Local Group, holding roughly one trillion stars. It is the most distant object routinely visible to the unaided human eye.',
    highlights: [
      'Contains roughly 2–3× as many stars as the Milky Way',
      'Projected to merge with the Milky Way in ~4.5 billion years',
    ],
  },
  {
    id: 'lg-triangulum',
    name: 'Triangulum Galaxy (M33)',
    shortLabel: 'Triangulum (M33)',
    tier: 'localgroup',
    classification: 'Unbarred Spiral (SA(s)cd)',
    distanceLabel: '2.73 Mly',
    lightTimeLabel: '2.73 Myr',
    diameterLabel: '61,100 ly',
    massOrRedshift: '~5 × 10¹⁰ M☉',
    accentHex: '#67e8f9',
    pos: { x: 46, y: 8, z: 18 },
    visualRadius: 2.4,
    tilt: [-0.55, 0.25, 0.48],
    kind: 'spiral',
    summary:
      'The third-largest member of the Local Group—a pristine, loosely wound face-on spiral galaxy hosting NGC 604, one of the largest known star-forming nebulae.',
    highlights: ['Gravitationally linked to the Andromeda subgroup'],
  },
  {
    id: 'lg-m110',
    name: 'Messier 110 (M110)',
    shortLabel: 'M110',
    tier: 'localgroup',
    classification: 'Dwarf Elliptical (dE5)',
    distanceLabel: '2.69 Mly',
    lightTimeLabel: '2.69 Myr',
    diameterLabel: '17,000 ly',
    massOrRedshift: '~1 × 10¹⁰ M☉',
    accentHex: '#fde68a',
    pos: { x: 34, y: 19, z: 36 },
    visualRadius: 1.05,
    kind: 'dwarf',
    summary:
      'A bright dwarf elliptical satellite orbiting Andromeda, unusually rich in dust lanes and young blue stars near its center.',
    highlights: ['Surrounded by a halo of 8 globular clusters'],
  },
  {
    id: 'lg-ic1613',
    name: 'IC 1613',
    shortLabel: 'IC 1613',
    tier: 'localgroup',
    classification: 'Dwarf Irregular (IBm)',
    distanceLabel: '2.38 Mly',
    lightTimeLabel: '2.38 Myr',
    diameterLabel: '10,000 ly',
    massOrRedshift: '~1 × 10⁸ M☉',
    accentHex: '#bae6fd',
    pos: { x: -30, y: 18, z: 32 },
    visualRadius: 1.0,
    kind: 'dwarf',
    summary:
      'An exceptionally dust-free dwarf galaxy that serves as a pristine cosmic yardstick for calibrating Cepheid variable stars.',
    highlights: ['Ultra-low internal dust extinction'],
  },

  // ========== TIER 6: VIRGO & LANIAKEA SUPERCLUSTER (1 unit = 2.0 Mly) ==========
  {
    id: 'sc-local-group',
    name: 'Local Group',
    shortLabel: 'Local Group · Home',
    tier: 'supercluster',
    classification: 'Galaxy Group (~80+ galaxies)',
    distanceLabel: '0 Mly (Origin)',
    lightTimeLabel: '0 yr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~2.5 × 10¹² M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 2.8,
    kind: 'cluster',
    summary:
      'Our home gravitational group of over 80 galaxies dominated by the Milky Way and Andromeda, sitting on the quiet outskirts of the Virgo Supercluster.',
    highlights: ['Zoom inward below 27 Mly to explore individual Local Group galaxies'],
  },
  {
    id: 'sc-virgo',
    name: 'Virgo Cluster (M87)',
    shortLabel: 'Virgo Cluster',
    tier: 'supercluster',
    classification: 'Rich Galaxy Cluster (~1,500 galaxies)',
    distanceLabel: '53.8 Mly',
    lightTimeLabel: '53.8 Myr',
    diameterLabel: '15 Mly',
    massOrRedshift: '~1.2 × 10¹⁵ M☉',
    accentHex: '#fbbf24',
    pos: { x: 24, y: 7, z: -12 },
    visualRadius: 6.2,
    kind: 'cluster',
    summary:
      'The massive heart of the Virgo Supercluster, dominated by supergiant elliptical galaxy Messier 87 and its 6.5-billion-solar-mass black hole imaged by the EHT.',
    highlights: [
      'Primary nearby gravitational pull shaping the Local Group velocity',
      'Contains more than 1,300 confirmed member galaxies',
    ],
  },
  {
    id: 'sc-centaurus-a',
    name: 'NGC 5128 Group (Centaurus A)',
    shortLabel: 'Centaurus A Group',
    tier: 'supercluster',
    classification: 'Galaxy Group (~40 galaxies)',
    distanceLabel: '12.4 Mly',
    lightTimeLabel: '12.4 Myr',
    diameterLabel: '9 Mly',
    massOrRedshift: '~1.2 × 10¹³ M☉',
    accentHex: '#93c5fd',
    pos: { x: -7.5, y: 2.2, z: -13.5 },
    visualRadius: 3.1,
    kind: 'cluster',
    summary:
      'Nearest active radio-galaxy group to the Milky Way, anchored by the peculiar dusty elliptical Centaurus A (NGC 5128) and the grand-design spiral M83 subgroup.',
    highlights: [
      'Mapped via Cosmicflows-4 TRGB distances (~3.8 Mpc)',
      'Centaurus A hosts relativistic radio jets spanning 1 Mly',
    ],
  },
  {
    id: 'sc-m81',
    name: 'M81 Group (Bode’s Group)',
    shortLabel: 'M81 Group',
    tier: 'supercluster',
    classification: 'Galaxy Group (~34 galaxies)',
    distanceLabel: '11.8 Mly',
    lightTimeLabel: '11.8 Myr',
    diameterLabel: '6.5 Mly',
    massOrRedshift: '~1.0 × 10¹² M☉',
    accentHex: '#bae6fd',
    pos: { x: 8.5, y: 4.5, z: 7.2 },
    visualRadius: 2.5,
    kind: 'cluster',
    summary:
      'A tightly interacting nearby spiral group in Ursa Major dominated by grand-design spiral M81, starburst galaxy M82, and NGC 3077 linked by neutral-hydrogen tidal bridges.',
    highlights: ['One of the closest galaxy groups beyond our Local Group'],
  },
  {
    id: 'sc-canes-venatici',
    name: 'Canes Venatici Groups (M94 / M106)',
    shortLabel: 'Canes Venatici',
    tier: 'supercluster',
    classification: 'Twin Spiral Clouds (~50+ galaxies)',
    distanceLabel: '19.5 Mly',
    lightTimeLabel: '19.5 Myr',
    diameterLabel: '12 Mly',
    massOrRedshift: '~6 × 10¹² M☉',
    accentHex: '#a5b4fc',
    pos: { x: 11.5, y: 8.4, z: -21.0 },
    visualRadius: 3.4,
    kind: 'cluster',
    summary:
      'Two layered loose galaxy clouds bridging our Local Sheet toward the Virgo Cluster, rich in low-surface-brightness dwarfs and bright spirals M94 and M106.',
    highlights: ['Forms a key northern filament feeding into Virgo (M87)'],
  },
  {
    id: 'sc-m101',
    name: 'M101 Group (Pinwheel Group)',
    shortLabel: 'M101 Group',
    tier: 'supercluster',
    classification: 'Loose Spiral Group (~15 galaxies)',
    distanceLabel: '22.5 Mly',
    lightTimeLabel: '22.5 Myr',
    diameterLabel: '8 Mly',
    massOrRedshift: '~1.8 × 10¹² M☉',
    accentHex: '#7dd3fc',
    pos: { x: 16.5, y: 10.2, z: 12.8 },
    visualRadius: 2.9,
    kind: 'cluster',
    summary:
      'Anchored by the giant face-on spiral galaxy Messier 101 (Pinwheel), lying on the northern side of the Local Supergalactic Plane between M81 and Ursa Major.',
    highlights: ['M101 spans ~170,000 ly with over 3,000 H-II star-forming regions'],
  },
  {
    id: 'sc-ursa-major',
    name: 'Ursa Major Groups',
    shortLabel: 'Ursa Major',
    tier: 'supercluster',
    classification: 'Spiral-Rich Cloud (~79 galaxies)',
    distanceLabel: '60 Mly',
    lightTimeLabel: '60 Myr',
    diameterLabel: '16 Mly',
    massOrRedshift: '~5 × 10¹³ M☉',
    accentHex: '#c4b5fd',
    pos: { x: 34.0, y: 12.6, z: 11.5 },
    visualRadius: 4.1,
    kind: 'cluster',
    summary:
      'A young, unvirialized spiral-dominated supercluster cloud containing M109, M108, and NGC 3992, sharing nearly the same distance as Virgo along the northern filament.',
    highlights: ['Unusually high fraction of gas-rich H I spiral galaxies'],
  },
  {
    id: 'sc-leo-i',
    name: 'Leo I Group (M96 / Leo Triplet)',
    shortLabel: 'Leo I Group',
    tier: 'supercluster',
    classification: 'Galaxy Group (~24 galaxies)',
    distanceLabel: '35 Mly',
    lightTimeLabel: '35 Myr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~1.5 × 10¹³ M☉',
    accentHex: '#fcd34d',
    pos: { x: 22.0, y: -3.2, z: 9.8 },
    visualRadius: 3.1,
    kind: 'cluster',
    summary:
      'Prominent galaxy group along the Leo Spur hosting M96, M95, M105, and the nearby interacting Leo Triplet (M65, M66, NGC 3628), surrounded by a 650,000-ly H I gas ring.',
    highlights: ['Contains the giant intergalactic Leo Ring of primordial hydrogen'],
  },
  {
    id: 'sc-leo-ii',
    name: 'Leo II Groups (NGC 3607)',
    shortLabel: 'Leo II Group',
    tier: 'supercluster',
    classification: 'Galaxy Cloud (~45+ galaxies)',
    distanceLabel: '70 Mly',
    lightTimeLabel: '70 Myr',
    diameterLabel: '18 Mly',
    massOrRedshift: '~4 × 10¹³ M☉',
    accentHex: '#fed7aa',
    pos: { x: 38.5, y: -7.5, z: 18.0 },
    visualRadius: 3.6,
    kind: 'cluster',
    summary:
      'An elongated chain of lenticular and elliptical-rich subgroups anchored by NGC 3607, arcing outward from the southern flank of the Virgo Cluster.',
    highlights: ['Key outer extension of the Virgo Supercluster plane'],
  },
  {
    id: 'sc-fornax',
    name: 'Fornax Cluster',
    shortLabel: 'Fornax Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~60+ bright galaxies)',
    distanceLabel: '62 Mly',
    lightTimeLabel: '62 Myr',
    diameterLabel: '6 Mly',
    massOrRedshift: '~7 × 10¹³ M☉',
    accentHex: '#93c5fd',
    pos: { x: -24, y: -15, z: 12 },
    visualRadius: 4.0,
    kind: 'cluster',
    summary:
      'The second richest galaxy cluster within 100 million light-years, anchored by the giant elliptical galaxy NGC 1399 in the southern sky.',
    highlights: ['Home to famous barred spiral NGC 1365'],
  },
  {
    id: 'sc-hydra',
    name: 'Hydra Cluster (Abell 1060)',
    shortLabel: 'Hydra Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~157 bright galaxies)',
    distanceLabel: '158 Mly',
    lightTimeLabel: '158 Myr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~3 × 10¹⁴ M☉',
    accentHex: '#f59e0b',
    pos: { x: 56, y: -22, z: 48 },
    visualRadius: 5.5,
    kind: 'cluster',
    summary:
      'A prominent lobe of the Hydra–Centaurus complex feeding directly into the Laniakea gravitational watershed.',
    highlights: ['Spans ~10 million light-years with a high dark-matter fraction'],
  },
  {
    id: 'sc-centaurus',
    name: 'Centaurus Cluster (Abell 3526)',
    shortLabel: 'Centaurus Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~300 galaxies)',
    distanceLabel: '170 Mly',
    lightTimeLabel: '170 Myr',
    diameterLabel: '12 Mly',
    massOrRedshift: '~4 × 10¹⁴ M☉',
    accentHex: '#fb923c',
    pos: { x: 74, y: -10, z: 42 },
    visualRadius: 6.0,
    kind: 'cluster',
    summary:
      'A densely packed galaxy cluster sitting directly along the stream flowing from the Milky Way toward the Great Attractor.',
    highlights: ['Anchored by brightest cluster galaxy NGC 4696'],
  },
  {
    id: 'sc-great-attractor',
    name: 'Great Attractor (Norma Basin)',
    shortLabel: 'Great Attractor',
    tier: 'supercluster',
    classification: 'Gravitational Valley · Laniakea Core',
    distanceLabel: '220 Mly',
    lightTimeLabel: '220 Myr',
    diameterLabel: '40 Mly basin',
    massOrRedshift: '~10¹⁶ M☉ region',
    accentHex: '#f97316',
    pos: { x: 98, y: -6, z: 54 },
    visualRadius: 8.5,
    kind: 'attractor',
    summary:
      'The deep gravitational basin at the heart of the Laniakea Supercluster ("immeasurable heaven"), pulling ~100,000 galaxies—including the Milky Way—along sweeping filamentary streams.',
    highlights: [
      'Defines the 520 Mly Laniakea gravitational watershed',
      'Partially obscured from Earth by the Milky Way dust plane (Zone of Avoidance)',
    ],
  },
  {
    id: 'sc-perseus-pisces',
    name: 'Perseus–Pisces Supercluster',
    shortLabel: 'Perseus–Pisces',
    tier: 'supercluster',
    classification: 'Neighboring Supercluster Chain',
    distanceLabel: '250 Mly',
    lightTimeLabel: '250 Myr',
    diameterLabel: '300 Mly filament',
    massOrRedshift: 'z ≈ 0.018',
    accentHex: '#818cf8',
    pos: { x: -108, y: 28, z: -56 },
    visualRadius: 7.4,
    kind: 'filament',
    summary:
      'A colossal adjacent supercluster chain stretching 300 million light-years across the opposite side of the sky from Laniakea.',
    highlights: ['One of the largest contiguous galaxy chains in the nearby universe'],
  },
  {
    id: 'sc-coma',
    name: 'Coma Cluster (Abell 1656)',
    shortLabel: 'Coma Cluster',
    tier: 'supercluster',
    classification: 'Ultra-Rich Cluster (>1,000 galaxies)',
    distanceLabel: '321 Mly',
    lightTimeLabel: '321 Myr',
    diameterLabel: '20 Mly',
    massOrRedshift: '~1.4 × 10¹⁵ M☉',
    accentHex: '#fcd34d',
    pos: { x: 42, y: 120, z: -92 },
    visualRadius: 7.2,
    kind: 'cluster',
    summary:
      'Where Fritz Zwicky first inferred the existence of dark matter in 1933 after measuring galaxy orbital speeds far exceeding visible mass.',
    highlights: ['Dominated by two supergiant ellipticals: NGC 4874 and NGC 4889'],
  },
  {
    id: 'sc-shapley',
    name: 'Shapley Supercluster',
    shortLabel: 'Shapley Supercluster',
    tier: 'supercluster',
    classification: 'Mega-Supercluster (~8,000 galaxies)',
    distanceLabel: '650 Mly',
    lightTimeLabel: '650 Myr',
    diameterLabel: '400 Mly',
    massOrRedshift: '~10¹⁶ M☉',
    accentHex: '#f472b6',
    pos: { x: 245, y: 22, z: 140 },
    visualRadius: 11.0,
    kind: 'cluster',
    summary:
      'The most massive concentration of galaxies in our 1-billion-light-year local volume, exerting an additional bulk pull beyond the Great Attractor.',
    highlights: ['Contains over 8,000 galaxies and 25 rich Abell clusters'],
  },

  // ========== TIER 7: OBSERVABLE UNIVERSE (1 unit = 0.12 Gly) ==========
  {
    id: 'uni-laniakea',
    name: 'Laniakea Supercluster',
    shortLabel: 'Laniakea · Home',
    tier: 'universe',
    classification: 'Home Supercluster (~100,000 galaxies)',
    distanceLabel: '0 Gly (Observer Center)',
    lightTimeLabel: '0 yr',
    diameterLabel: '0.52 Gly (520 Mly)',
    massOrRedshift: '~10¹⁷ M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 5.5,
    kind: 'cluster',
    summary:
      'A single glowing knot at the center of our observable horizon—housing 100,000 galaxies, yet comprising less than 0.0001% of the volume of the Observable Universe.',
    highlights: ['Zoom inward below 2.1 Gly to trace Laniakea’s gravitational streams'],
  },
  {
    id: 'uni-bootes-void',
    name: 'Boötes Void (The Great Nothing)',
    shortLabel: 'Boötes Void',
    tier: 'universe',
    classification: 'Cosmic Supervoid',
    distanceLabel: '0.70 Gly (700 Mly)',
    lightTimeLabel: '700 Myr',
    diameterLabel: '0.33 Gly (330 Mly)',
    massOrRedshift: '~60 galaxies total',
    accentHex: '#64748b',
    pos: { x: -46, y: 28, z: -34 },
    visualRadius: 14.0,
    kind: 'void',
    summary:
      'One of the largest known spherical under-densities in the cosmic web: roughly 330 million light-years wide yet containing only about 60 observed galaxies.',
    highlights: ['If the Milky Way sat at its center, no other galaxy would be spotted until the 1960s'],
  },
  {
    id: 'uni-sloan-wall',
    name: 'Sloan Great Wall',
    shortLabel: 'Sloan Great Wall',
    tier: 'universe',
    classification: 'Giant Galaxy Filament',
    distanceLabel: '1.18 Gly',
    lightTimeLabel: '1.18 Gyr',
    diameterLabel: '1.37 Gly length',
    massOrRedshift: 'z ≈ 0.073',
    accentHex: '#fbbf24',
    pos: { x: 76, y: 18, z: -48 },
    visualRadius: 16.0,
    kind: 'filament',
    summary:
      'A sweeping cosmic filament composed of dozens of galaxy superclusters discovered by the Sloan Digital Sky Survey.',
    highlights: ['Nearly 3× longer than the CfA2 Great Wall'],
  },
  {
    id: 'uni-huge-lqg',
    name: 'Huge-LQG (U1.27)',
    shortLabel: 'Huge-LQG',
    tier: 'universe',
    classification: 'Large Quasar Group (73 quasars)',
    distanceLabel: '13.19 Gly (comoving)',
    lightTimeLabel: '8.92 Gyr (lookback)',
    diameterLabel: '4.0 Gly span',
    massOrRedshift: 'z ≈ 1.27',
    accentHex: '#c084fc',
    pos: { x: -135, y: 65, z: 112 },
    visualRadius: 18.0,
    kind: 'filament',
    summary:
      'An immense association of 73 active supermassive quasars spanning roughly 4 billion light-years across the early universe.',
    highlights: ['Estimated combined mass ~6.1 × 10¹⁸ M☉'],
  },
  {
    id: 'uni-hercules-wall',
    name: 'Hercules–Corona Borealis Great Wall',
    shortLabel: 'Hercules–CrB Wall',
    tier: 'universe',
    classification: 'Largest Known Cosmic Structure',
    distanceLabel: '16.57 Gly (comoving)',
    lightTimeLabel: '10.22 Gyr (lookback)',
    diameterLabel: '~10 Gly span',
    massOrRedshift: 'z ≈ 1.6 – 2.1',
    accentHex: '#f472b6',
    pos: { x: 168, y: -52, z: 145 },
    visualRadius: 22.0,
    kind: 'filament',
    summary:
      'Mapped via an extraordinary clustering of gamma-ray bursts, this vast cosmic superstructure stretches roughly 10 billion light-years across—over 10% of the observable universe.',
    highlights: ['Light observed today left when the universe was ~3.8 billion years old'],
  },
  {
    id: 'uni-cmb-horizon',
    name: 'Cosmic Microwave Background Horizon',
    shortLabel: 'CMB · 45.2 Gly r',
    tier: 'universe',
    classification: 'Surface of Last Scattering',
    distanceLabel: '45.22 Gly comoving radius',
    lightTimeLabel: '13.79 Gyr lookback',
    diameterLabel: '90.44 Gly CMB (93.0 Gly horizon)',
    massOrRedshift: 'z = 1089.8 · 2.725 K',
    accentHex: '#a78bfa',
    pos: { x: 0, y: 0, z: -376.8 },
    visualRadius: 26.0,
    kind: 'horizon',
    summary:
      'The relic afterglow released 380,000 years after the Big Bang fills our entire observable cosmic web volume. Flat ΛCDM places this last-scattering limit at 45.22 Gly comoving radius (90.44 Gly diameter, 13.79 Gyr lookback), just inside the 46.5 Gly (93.0 Gly diameter) particle horizon.',
    highlights: [
      'Tiny temperature ripples (~10⁻⁵ K) seeded every galaxy and filament inside the web',
      'Marks the observational horizon of electromagnetic astronomy',
    ],
  },
  // ================= TIER 5B: VIRGO SUPERCLUSTER (1 unit = 0.50 Mly) =================
  {
    id: 'vg-local-group',
    name: 'Local Group',
    shortLabel: 'Local Group · You Are Here',
    tier: 'virgo',
    classification: 'Galaxy Group (Milky Way + M31)',
    distanceLabel: '0 Mly (Origin)',
    lightTimeLabel: '0 yr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~2.5 × 10¹² M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 4.4,
    kind: 'cluster',
    summary:
      'Our home galaxy group on the outskirts of the Virgo Supercluster, slowly falling toward the massive Virgo Cluster core along the Local Sheet.',
    highlights: [
      'Zoom inward below 6.5 Mly to smoothly enter the Local Group',
      'Contains the Milky Way, Andromeda (M31), Triangulum (M33), and ~80 dwarf galaxies',
    ],
  },
  {
    id: 'vg-virgo-core',
    name: 'Virgo Cluster (M87 Core)',
    shortLabel: 'Virgo Cluster (M87)',
    tier: 'virgo',
    classification: 'Rich Galaxy Cluster (~1,500–2,000 galaxies)',
    distanceLabel: '53.8 Mly',
    lightTimeLabel: '53.8 Myr',
    diameterLabel: '15 Mly core',
    massOrRedshift: '~1.2 × 10¹⁵ M☉ · z = 0.0038',
    accentHex: '#fde047',
    pos: { x: 38, y: 6, z: -26 },
    visualRadius: 11.5,
    kind: 'attractor',
    summary:
      'The blazing gravitational heart of the Virgo Supercluster, anchored by the supergiant elliptical galaxy Messier 87 and its 6.5-billion-solar-mass black hole.',
    highlights: [
      'Central node of the Local Supercluster filament web',
      'Draws the Local Group inward with a virgocentric infall velocity of ~180–250 km/s',
    ],
  },
  {
    id: 'vg-centaurus-a',
    name: 'Centaurus A / M83 Group',
    shortLabel: 'Centaurus A (NGC 5128)',
    tier: 'virgo',
    classification: 'Loose Galaxy Group (2 subgroups)',
    distanceLabel: '12.4 Mly',
    lightTimeLabel: '12.4 Myr',
    diameterLabel: '9 Mly',
    massOrRedshift: '~1.5 × 10¹² M☉',
    accentHex: '#f59e0b',
    pos: { x: -28, y: -6, z: -18 },
    visualRadius: 5.2,
    kind: 'spiral',
    summary:
      'Closest active radio galaxy group to the Milky Way, dominated by the dust-laned merger remnant Centaurus A (NGC 5128) and the grand-design spiral M83.',
    highlights: ['Cosmicflows-4 nearby filament anchor bridging toward Virgo'],
  },
  {
    id: 'vg-m81',
    name: 'M81 / M82 Group',
    shortLabel: 'M81 Group',
    tier: 'virgo',
    classification: 'Nearby Galaxy Group (~34 galaxies)',
    distanceLabel: '11.7 Mly',
    lightTimeLabel: '11.7 Myr',
    diameterLabel: '6.5 Mly',
    massOrRedshift: '~1.1 × 10¹² M☉',
    accentHex: '#93c5fd',
    pos: { x: 14, y: 12, z: 22 },
    visualRadius: 4.5,
    kind: 'spiral',
    summary:
      'One of the nearest galaxy groups outside our own, featuring the interacting spiral M81 (Bode’s Galaxy) and the starburst cigar galaxy M82.',
    highlights: ['Bound by luminous neutral hydrogen tidal streams'],
  },
  {
    id: 'vg-canes-venatici',
    name: 'Canes Venatici I & II Clouds',
    shortLabel: 'Canes Venatici Groups',
    tier: 'virgo',
    classification: 'Filamentary Galaxy Cloud',
    distanceLabel: '21–28 Mly',
    lightTimeLabel: '24 Myr',
    diameterLabel: '16 Mly',
    massOrRedshift: '~3.2 × 10¹² M☉',
    accentHex: '#a5b4fc',
    pos: { x: 8, y: 18, z: -58 },
    visualRadius: 6.4,
    kind: 'cluster',
    summary:
      'Rich chain of spiral and dwarf galaxies including M94, M63 (Sunflower), and M106 tracing the northern Cosmicflows-4 bridge into Virgo.',
    highlights: ['Prominent northern inflow filament toward M87'],
  },
  {
    id: 'vg-m101',
    name: 'M101 (Pinwheel) Group',
    shortLabel: 'M101 Group',
    tier: 'virgo',
    classification: 'Loose Spiral Group',
    distanceLabel: '21.1 Mly',
    lightTimeLabel: '21.1 Myr',
    diameterLabel: '8 Mly',
    massOrRedshift: '~1.8 × 10¹² M☉',
    accentHex: '#60a5fa',
    pos: { x: 64, y: 20, z: -64 },
    visualRadius: 5.5,
    kind: 'spiral',
    summary:
      'Anchored by the 170,000-light-year-wide Pinwheel Galaxy (M101) and its companion spirals along the outer Ursa Major spur.',
    highlights: ['Marks the transitional arc between M81 and Ursa Major'],
  },
  {
    id: 'vg-ursa-major',
    name: 'Ursa Major Cluster',
    shortLabel: 'Ursa Major Groups',
    tier: 'virgo',
    classification: 'Spiral-Rich Loose Cluster (~80 galaxies)',
    distanceLabel: '60 Mly',
    lightTimeLabel: '60 Myr',
    diameterLabel: '22 Mly',
    massOrRedshift: '~5 × 10¹³ M☉',
    accentHex: '#c4b5fd',
    pos: { x: 92, y: 14, z: -18 },
    visualRadius: 7.4,
    kind: 'cluster',
    summary:
      'A low-density, gas-rich supercluster subgroup dominated by luminous spiral galaxies without a single giant elliptical at its center.',
    highlights: ['Co-moving northern partner to the Virgo Cluster'],
  },
  {
    id: 'vg-leo-i',
    name: 'Leo I Group (M96 / Leo Triplet)',
    shortLabel: 'Leo I Group',
    tier: 'virgo',
    classification: 'Galaxy Group (~20 galaxies)',
    distanceLabel: '35 Mly',
    lightTimeLabel: '35 Myr',
    diameterLabel: '12 Mly',
    massOrRedshift: '~4 × 10¹² M☉',
    accentHex: '#fcd34d',
    pos: { x: 76, y: -12, z: 32 },
    visualRadius: 5.8,
    kind: 'cluster',
    summary:
      'Home to M95, M96, M105, and the famous Leo Triplet (M65, M66, NGC 3628), surrounded by a vast primordial intergalactic hydrogen ring.',
    highlights: ['Connected directly to the southern wing of Virgo'],
  },
  {
    id: 'vg-leo-ii',
    name: 'Leo II Groups',
    shortLabel: 'Leo II Groups',
    tier: 'virgo',
    classification: 'Southern Supercluster Chain',
    distanceLabel: '70 Mly',
    lightTimeLabel: '70 Myr',
    diameterLabel: '30 Mly',
    massOrRedshift: '~1.2 × 10¹³ M☉',
    accentHex: '#f472b6',
    pos: { x: 54, y: -22, z: 76 },
    visualRadius: 6.2,
    kind: 'filament',
    summary:
      'A sprawling chain of smaller galaxy groups tracing the long southern filamentary tail of the Virgo Supercluster.',
    highlights: ['Marks the 110-million-light-year outer rim of Virgo'],
  },
  {
    id: 'vg-fornax',
    name: 'Fornax Cluster',
    shortLabel: 'Fornax Cluster',
    tier: 'virgo',
    classification: 'Rich Galaxy Cluster (~340 galaxies)',
    distanceLabel: '62 Mly',
    lightTimeLabel: '62 Myr',
    diameterLabel: '14 Mly',
    massOrRedshift: '~7 × 10¹³ M☉',
    accentHex: '#fb923c',
    pos: { x: -72, y: -18, z: 48 },
    visualRadius: 7.2,
    kind: 'cluster',
    summary:
      'The second richest galaxy cluster within 100 million light-years after Virgo, anchored by NGC 1399 and the barred spiral NGC 1365.',
    highlights: ['Anchors the Southern Supercluster filament strand'],
  },

  // ================= TIER 6B: COSMIC WEB (1 unit = 12.0 Mly) =================
  {
    id: 'cw-laniakea-node',
    name: 'Laniakea Supercluster Node',
    shortLabel: 'Laniakea · You Are Here',
    tier: 'cosmicweb',
    classification: 'Gravitational Basin Intersection',
    distanceLabel: '0 Gly (Origin)',
    lightTimeLabel: '0 yr',
    diameterLabel: '520 Mly',
    massOrRedshift: '~1 × 10¹⁷ M☉',
    accentHex: '#ffe68a',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 12.5,
    kind: 'attractor',
    summary:
      'Our blazing intersection within the large-scale dark matter cosmic web, where 100,000 galaxies flow inward along violet-magenta filaments toward the Great Attractor.',
    highlights: [
      'Zoom inward below 170 Mly to drop directly into the Laniakea Supercluster',
      'Surrounded by deep cosmic voids devoid of luminous matter',
    ],
  },
  {
    id: 'cw-shapley-ridge',
    name: 'Shapley Concentration Ridge',
    shortLabel: 'Shapley Ridge',
    tier: 'cosmicweb',
    classification: 'Supercluster Web Intersection',
    distanceLabel: '650 Mly',
    lightTimeLabel: '650 Myr',
    diameterLabel: '400 Mly',
    massOrRedshift: '~1 × 10¹⁸ M☉ · z = 0.046',
    accentHex: '#fef08a',
    pos: { x: 74, y: 22, z: -48 },
    visualRadius: 14.0,
    kind: 'attractor',
    summary:
      'The densest gravitational knot in the local billion light-years, drawing Laniakea and neighboring dark-matter filaments along a glowing amber-gold spine.',
    highlights: ['Dominates the bulk velocity flow of the local cosmic web'],
  },
  {
    id: 'cw-pisces-cetus',
    name: 'Pisces–Cetus Supercluster Complex',
    shortLabel: 'Pisces–Cetus Filament',
    tier: 'cosmicweb',
    classification: 'Galaxy Filament Complex',
    distanceLabel: '800 Mly',
    lightTimeLabel: '800 Myr',
    diameterLabel: '1.0 Gly × 150 Mly',
    massOrRedshift: '~1 × 10¹⁸ M☉',
    accentHex: '#f274c4',
    pos: { x: -96, y: -18, z: -56 },
    visualRadius: 11.5,
    kind: 'filament',
    summary:
      'A colossal billion-light-year ribbon of intertwined dark-matter filaments linking Laniakea, Perseus–Pegasus, and Sculptor across the local web.',
    highlights: ['One of the largest contiguous filamentary walls discovered near us'],
  },
  {
    id: 'cw-sloan-wall',
    name: 'Sloan Great Wall',
    shortLabel: 'Sloan Great Wall',
    tier: 'cosmicweb',
    classification: 'Cosmic Filament Sheet',
    distanceLabel: '1.0 Gly',
    lightTimeLabel: '1.0 Gyr',
    diameterLabel: '1.38 Gly long',
    massOrRedshift: 'z ≈ 0.073',
    accentHex: '#e879f9',
    pos: { x: 32, y: -38, z: 112 },
    visualRadius: 12.0,
    kind: 'filament',
    summary:
      'A luminous multi-strand wall of rich Abell galaxy clusters woven along high-density dark matter ridges mapped by the Sloan Digital Sky Survey.',
    highlights: ['Nearly three times longer than the CfA2 Great Wall'],
  },
  {
    id: 'cw-vela-supercluster',
    name: 'Vela Supercluster',
    shortLabel: 'Vela Supercluster',
    tier: 'cosmicweb',
    classification: 'Massive Filament Node',
    distanceLabel: '865 Mly (comoving)',
    lightTimeLabel: '842 Myr (lookback)',
    diameterLabel: '380 Mly',
    massOrRedshift: '~1 × 10¹⁷ – 10¹⁸ M☉ · z = 0.06',
    accentHex: '#fbbf24',
    pos: { x: -64, y: 42, z: 82 },
    visualRadius: 11.0,
    kind: 'cluster',
    summary:
      'Hidden behind the dusty Zone of Avoidance of the Milky Way until 2016, Vela is a giant merging filament nexus pulling on our local cosmic neighborhood.',
    highlights: ['Helps explain the residual dipole motion of the Local Group'],
  },
  {
    id: 'cw-sculptor-void',
    name: 'Sculptor Supervoid',
    shortLabel: 'Sculptor Void',
    tier: 'cosmicweb',
    classification: 'Underdense Cosmic Void',
    distanceLabel: '480 Mly (comoving)',
    lightTimeLabel: '472 Myr (lookback)',
    diameterLabel: '300 Mly',
    massOrRedshift: 'δ ≈ −0.85 underdensity',
    accentHex: '#7c3aed',
    pos: { x: -48, y: -46, z: 18 },
    visualRadius: 16.0,
    kind: 'void',
    summary:
      'A vast pitch-black cavern between magenta-violet dark-matter walls where cosmic expansion empties matter outward onto surrounding supercluster ridges.',
    highlights: ['Illustrates how >75% of cosmic volume consists of sparse voids'],
  },
  {
    id: 'cw-bootes-void',
    name: 'Boötes Void',
    shortLabel: 'Boötes Void',
    tier: 'cosmicweb',
    classification: 'Giant Spherical Supervoid',
    distanceLabel: '700 Mly',
    lightTimeLabel: '700 Myr',
    diameterLabel: '330 Mly',
    massOrRedshift: 'z ≈ 0.052 · ~60 galaxies',
    accentHex: '#8b5cf6',
    pos: { x: 88, y: -24, z: 34 },
    visualRadius: 18.0,
    kind: 'void',
    summary:
      'Known as the Great Nothing—a 330-million-light-year cavity so sparse that fewer than 60 galaxies have been identified across its entire volume.',
    highlights: ['Carved by repulsive dark-matter evacuation toward adjacent filaments'],
  },
];

function galLyToTierScene(
  galLy: { x: number; y: number; z: number },
  tier: ExtragalacticTier
): { x: number; y: number; z: number } {
  const mlyPerUnit = EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT[tier];
  const inv = 1 / (mlyPerUnit * 1e6);
  // Right-handed Galactic (X=GC, Y=rot, Z=NGP) -> Three.js Y-up (X=GC, Y=NGP, Z=-rot), matching realGalaxyLayer.ts
  return {
    x: galLy.x * inv,
    y: galLy.z * inv,
    z: -galLy.y * inv,
  };
}

function icrsMlyToTierScene(
  raDeg: number,
  decDeg: number,
  distMly: number,
  tier: ExtragalacticTier
): { x: number; y: number; z: number } {
  const icrs = icrsSphericalToCartesian(raDeg, decDeg, distMly * 1e6);
  const gal = icrsToGalactic(icrs);
  return galLyToTierScene(gal, tier);
}

/** Explicit mapping from legacy extragalactic card IDs to canonical UNIVERSE_NODES_BY_ID entries. */
const EXTRAGALACTIC_NODE_LINKS: Readonly<Record<string, string>> = {
  'lg-milky-way': 'mw',
  'lg-lmc': 'lmc',
  'lg-smc': 'smc',
  'lg-ngc6822': 'ngc6822',
  'lg-andromeda': 'm31',
  'lg-triangulum': 'm33',
  'lg-m110': 'm110',
  'lg-ic1613': 'ic1613',
  'vg-local-group': 'local-group',
  'vg-virgo-core': 'virgo',
  'vg-centaurus-a': 'cen-a',
  'vg-m81': 'm81',
  'vg-canes-venatici': 'm94',
  'vg-m101': 'm101',
  'vg-ursa-major': 'm109',
  'vg-leo-i': 'm66',
  'vg-fornax': 'fornax',
  'sc-local-group': 'local-group',
  'sc-virgo': 'virgo',
  'sc-centaurus-a': 'cen-a',
  'sc-m81': 'm81',
  'sc-canes-venatici': 'm94',
  'sc-m101': 'm101',
  'sc-ursa-major': 'm109',
  'sc-leo-i': 'm66',
  'sc-fornax': 'fornax',
  'sc-hydra': 'hydra',
  'sc-centaurus': 'centaurus',
  'sc-great-attractor': 'norma',
  'sc-perseus-pisces': 'perseus',
  'sc-coma': 'coma',
  'sc-shapley': 'shapley',
  'cw-laniakea-node': 'laniakea',
  'cw-shapley-ridge': 'shapley',
  'cw-pisces-cetus': 'pisces-cetus-complex',
  'cw-sloan-wall': 'sloan-great-wall',
  'cw-bootes-void': 'bootes-void',
  'uni-laniakea': 'laniakea',
  'uni-bootes-void': 'bootes-void',
  'uni-sloan-wall': 'sloan-great-wall',
  'uni-huge-lqg': 'huge-lqg',
  'uni-hercules-wall': 'hercules-crb-wall',
  'uni-cmb-horizon': 'cmb-horizon',
};

const ORIGIN_HOME_IDS = new Set([
  'lg-milky-way',
  'vg-local-group',
  'sc-local-group',
  'cw-laniakea-node',
  'uni-laniakea',
]);

/** Published sky coordinates for catalog entries not yet directly keyed in UNIVERSE_NODES_BY_ID. */
const EXTRA_ICRS_ANCHORS: Readonly<Record<string, { raDeg: number; decDeg: number; distMly: number }>> = {
  'vg-leo-ii': { raDeg: 169.2, decDeg: 18.1, distMly: 70.0 },
  'sc-leo-ii': { raDeg: 169.2, decDeg: 18.1, distMly: 70.0 },
  'cw-vela-supercluster': { raDeg: 158.0, decDeg: -47.0, distMly: 865.0 },
  'cw-sculptor-void': { raDeg: 15.0, decDeg: -33.0, distMly: 480.0 },
};

/** CMB last-scattering shell radius in universe scene units (z = 1089.8, r ≈ 45.219 Gly, diam ≈ 90.44 Gly). */
export const UNIVERSE_CMB_RADIUS_UNITS = OBSERVABLE_CMB_RADIUS_GLY / UNIVERSE_GLY_PER_SCENE_UNIT;

/** Particle horizon envelope radius in universe scene units (r = 46.5 Gly, diam = 93.0 Gly). */
export const UNIVERSE_PARTICLE_HORIZON_RADIUS_UNITS =
  OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY / UNIVERSE_GLY_PER_SCENE_UNIT;

// Re-anchor every extragalactic entry to exact Galactic 3D coordinates and dual-integral ΛCDM readouts.
for (const entry of EXTRAGALACTIC_CATALOG) {
  const linkedId = EXTRAGALACTIC_NODE_LINKS[entry.id];
  if (linkedId) entry.nodeId = linkedId;

  if (ORIGIN_HOME_IDS.has(entry.id)) {
    entry.pos = { x: 0, y: 0, z: 0 };
    continue;
  }

  if (entry.id === 'uni-cmb-horizon') {
    const dc = comovingGly(CMB_RECOMBINATION_Z);
    const tl = lookbackGyr(CMB_RECOMBINATION_Z);
    const horizonDiam = OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY * 2;
    entry.pos = { x: 0, y: 0, z: -UNIVERSE_CMB_RADIUS_UNITS };
    entry.shortLabel = `CMB · ${dc.toFixed(1)} Gly r`;
    entry.distanceLabel = `${dc.toFixed(2)} Gly comoving radius`;
    entry.lightTimeLabel = `${tl.toFixed(3)} Gyr lookback`;
    entry.diameterLabel = `${(dc * 2).toFixed(2)} Gly CMB (${horizonDiam.toFixed(1)} Gly horizon)`;
    entry.massOrRedshift = `z = ${CMB_RECOMBINATION_Z} · 2.725 K`;
    entry.summary = `The relic afterglow released 380,000 years after the Big Bang fills our entire observable cosmic web volume. Flat ΛCDM places this last-scattering limit at ${dc.toFixed(2)} Gly comoving radius (${(dc * 2).toFixed(2)} Gly diameter, ${tl.toFixed(2)} Gyr lookback), inside the ${OBSERVABLE_PARTICLE_HORIZON_RADIUS_GLY.toFixed(1)} Gly (${horizonDiam.toFixed(1)} Gly diameter) particle horizon.`;
    continue;
  }

  if (linkedId && UNIVERSE_NODES_BY_ID[linkedId]) {
    const node = UNIVERSE_NODES_BY_ID[linkedId];
    entry.pos = galLyToTierScene(node.posGalLy, entry.tier);
    if (node.redshiftZ !== undefined && node.redshiftZ > 0.005) {
      const dcGly = comovingGly(node.redshiftZ);
      const tlGyr = lookbackGyr(node.redshiftZ);
      entry.distanceLabel =
        dcGly < 1
          ? `${(dcGly * 1000).toFixed(1)} Mly (comoving)`
          : `${dcGly.toFixed(2)} Gly (comoving)`;
      entry.lightTimeLabel =
        tlGyr < 1
          ? `${(tlGyr * 1000).toFixed(1)} Myr (lookback)`
          : `${tlGyr.toFixed(2)} Gyr (lookback)`;
    }
    continue;
  }

  const extra = EXTRA_ICRS_ANCHORS[entry.id];
  if (extra) {
    entry.pos = icrsMlyToTierScene(extra.raDeg, extra.decDeg, extra.distMly, entry.tier);
  }
}

export const EXTRAGALACTIC_BY_ID: Record<string, ExtragalacticEntry> = Object.fromEntries(
  EXTRAGALACTIC_CATALOG.map((e) => [e.id, e])
);

export type CosmicLadderMode =
  | 'solar'
  | 'neighborhood'
  | 'milkyway'
  | 'localgroup'
  | 'virgo'
  | 'supercluster'
  | 'cosmicweb'
  | 'universe';

export interface CosmicCheckpoint {
  id: string;
  label: string;
  u: number;
  viewMode: CosmicLadderMode;
  distUnits: number;
  focusEarth?: boolean;
}

/** 9 inside-out milestones matching the 8-tier continuous logarithmic slider (u in [0, 1]). */
export const COSMIC_CHECKPOINTS: CosmicCheckpoint[] = [
  { id: 'earth', label: 'Earth', u: 0.0, viewMode: 'solar', distUnits: 3.6, focusEarth: true },
  { id: 'solar', label: 'Solar', u: 0.09, viewMode: 'solar', distUnits: 92 },
  { id: 'neighborhood', label: 'Stars', u: 0.22, viewMode: 'neighborhood', distUnits: 24 },
  { id: 'milkyway', label: 'Milky Way', u: 0.36, viewMode: 'milkyway', distUnits: 145 },
  { id: 'localgroup', label: 'Local Group', u: 0.50, viewMode: 'localgroup', distUnits: 95 },
  { id: 'virgo', label: 'Virgo', u: 0.62, viewMode: 'virgo', distUnits: 140 },
  { id: 'supercluster', label: 'Laniakea', u: 0.74, viewMode: 'supercluster', distUnits: 155 },
  { id: 'cosmicweb', label: 'Cosmic Web', u: 0.87, viewMode: 'cosmicweb', distUnits: 185 },
  { id: 'universe', label: 'Universe', u: 1.0, viewMode: 'universe', distUnits: 520 },
];

interface LadderSegment {
  mode: CosmicLadderMode;
  uMin: number;
  uMax: number;
  dMin: number;
  dMax: number;
  tierTitle: string;
}

export const COSMIC_LADDER_SEGMENTS: LadderSegment[] = [
  { mode: 'solar', uMin: 0.0, uMax: 0.16, dMin: 3.4, dMax: 760, tierTitle: 'Solar System' },
  { mode: 'neighborhood', uMin: 0.16, uMax: 0.29, dMin: 1.55, dMax: 2200, tierTitle: 'Interstellar Neighbourhood' },
  { mode: 'milkyway', uMin: 0.29, uMax: 0.44, dMin: 34, dMax: 540, tierTitle: 'Milky Way Galaxy' },
  { mode: 'localgroup', uMin: 0.44, uMax: 0.56, dMin: 12.5, dMax: 325, tierTitle: 'Local Group' },
  { mode: 'virgo', uMin: 0.56, uMax: 0.68, dMin: 13.0, dMax: 340, tierTitle: 'Virgo Supercluster' },
  { mode: 'supercluster', uMin: 0.68, uMax: 0.80, dMin: 14.5, dMax: 385, tierTitle: 'Laniakea Supercluster' },
  { mode: 'cosmicweb', uMin: 0.80, uMax: 0.91, dMin: 15.0, dMax: 410, tierTitle: 'Cosmic Web' },
  { mode: 'universe', uMin: 0.91, uMax: 1.0, dMin: 19, dMax: 560, tierTitle: 'Observable Universe' },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function cameraToCosmicLogU(mode: string, distUnits: number): number {
  const seg = COSMIC_LADDER_SEGMENTS.find((s) => s.mode === mode);
  if (!seg) return 0.54;
  const safeD = Math.max(seg.dMin, Math.min(seg.dMax, Number.isFinite(distUnits) ? distUnits : seg.dMin));
  const t = Math.log(safeD / seg.dMin) / Math.log(seg.dMax / seg.dMin);
  return clamp01(seg.uMin + clamp01(t) * (seg.uMax - seg.uMin));
}

export function cosmicLogUToTarget(uRaw: number): {
  mode: CosmicLadderMode;
  distUnits: number;
  tierTitle: string;
} {
  const u = clamp01(uRaw);
  for (let i = 0; i < COSMIC_LADDER_SEGMENTS.length; i++) {
    const seg = COSMIC_LADDER_SEGMENTS[i];
    if (u <= seg.uMax || i === COSMIC_LADDER_SEGMENTS.length - 1) {
      const localT = clamp01((u - seg.uMin) / (seg.uMax - seg.uMin));
      const distUnits = seg.dMin * Math.pow(seg.dMax / seg.dMin, localT);
      return { mode: seg.mode, distUnits, tierTitle: seg.tierTitle };
    }
  }
  return { mode: 'solar', distUnits: 92, tierTitle: 'Solar System' };
}

export function formatCosmicReadout(
  mode: string,
  distUnits: number,
  selectedId?: string | null
): { distanceText: string; lightTimeText: string; tierText: string } {
  const d = Math.max(0.01, Number.isFinite(distUnits) ? distUnits : 1);
  if (mode === 'solar') {
    if (selectedId === 'earth' && d < 12) {
      const km = Math.round(d * 18_500);
      return {
        distanceText: `${km.toLocaleString()} km`,
        lightTimeText: `${(km / 299_792).toFixed(2)} light-sec`,
        tierText: 'Earth & Inner Orbit',
      };
    }
    if (d < 218) {
      const au = Math.max(0.05, Math.pow(d / 20.5, 1.55));
      const lightMin = au * 8.317;
      return {
        distanceText: au < 10 ? `${au.toFixed(2)} AU` : `${au.toFixed(1)} AU`,
        lightTimeText:
          lightMin < 120
            ? `${lightMin.toFixed(1)} light-min`
            : `${(lightMin / 60).toFixed(1)} light-hr`,
        tierText: d < 140 ? 'Solar System' : 'Outer Kuiper Belt',
      };
    }
    const ly = d / 500;
    return {
      distanceText: ly < 0.8 ? `${Math.round(ly * 63_241).toLocaleString()} AU` : `${ly.toFixed(2)} ly`,
      lightTimeText: `${(ly * 365.25).toFixed(0)} light-days`,
      tierText: d < 355 ? 'Heliosphere' : 'Interstellar Bridge',
    };
  }
  if (mode === 'neighborhood') {
    return {
      distanceText: d < 10 ? `${d.toFixed(2)} ly` : `${Math.round(d).toLocaleString()} ly`,
      lightTimeText: d < 10 ? `${d.toFixed(2)} yr` : `${Math.round(d).toLocaleString()} yr`,
      tierText: d < 40 ? 'Local Solar Neighborhood' : 'Orion Spur Region',
    };
  }
  if (mode === 'milkyway') {
    const kly = d * 0.56; // 165u ~ 92 kly, 620u ~ 347 kly
    return {
      distanceText: `${Math.round(kly).toLocaleString()} kly`,
      lightTimeText: `${Math.round(kly).toLocaleString()} kyr`,
      tierText: 'Milky Way Galaxy',
    };
  }
  if (mode === 'localgroup') {
    const mly = d * 0.05;
    return {
      distanceText: mly < 1 ? `${Math.round(mly * 1000)} kly` : `${mly.toFixed(2)} Mly`,
      lightTimeText: mly < 1 ? `${Math.round(mly * 1000)} kyr` : `${mly.toFixed(2)} Myr`,
      tierText: 'Local Group',
    };
  }
  if (mode === 'virgo') {
    const mly = d * 0.5;
    return {
      distanceText: `${Math.round(mly).toLocaleString()} Mly`,
      lightTimeText: `${Math.round(mly).toLocaleString()} Myr`,
      tierText: 'Virgo Supercluster',
    };
  }
  if (mode === 'supercluster') {
    const mly = d * 2.0;
    return {
      distanceText: mly < 1000 ? `${Math.round(mly).toLocaleString()} Mly` : `${(mly / 1000).toFixed(2)} Gly`,
      lightTimeText: mly < 1000 ? `${Math.round(mly).toLocaleString()} Myr` : `${(mly / 1000).toFixed(2)} Gyr`,
      tierText: 'Laniakea Supercluster',
    };
  }
  if (mode === 'cosmicweb') {
    const mly = d * 12.0;
    const gly = mly / 1000;
    return {
      distanceText: gly < 1 ? `${Math.round(mly).toLocaleString()} Mly` : `${gly.toFixed(2)} Gly`,
      lightTimeText: gly < 1 ? `${Math.round(mly).toLocaleString()} Myr` : `${gly.toFixed(2)} Gyr`,
      tierText: 'Cosmic Web',
    };
  }
  if (mode === 'universe') {
    const gly = d * UNIVERSE_GLY_PER_SCENE_UNIT;
    // Invert comovingGly(z) -> lookbackGyr(z) via 24-step binary search (never conflate D_C with t_L!)
    let tlText = `${lookbackGyr(CMB_RECOMBINATION_Z).toFixed(2)} Gyr lookback`;
    if (gly < OBSERVABLE_CMB_RADIUS_GLY) {
      let lo = 0;
      let hi = CMB_RECOMBINATION_Z;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) * 0.5;
        if (comovingGly(mid) < gly) lo = mid;
        else hi = mid;
      }
      tlText = `${lookbackGyr((lo + hi) * 0.5).toFixed(2)} Gyr lookback`;
    }
    return {
      distanceText: `${gly.toFixed(2)} Gly (comoving)`,
      lightTimeText: tlText,
      tierText: `Observable Universe · ${(OBSERVABLE_CMB_RADIUS_GLY * 2).toFixed(1)} Gly CMB`,
    };
  }
  return {
    distanceText: `${d.toFixed(1)} units`,
    lightTimeText: 'Deep Space',
    tierText: 'Exotic Stage',
  };
}
