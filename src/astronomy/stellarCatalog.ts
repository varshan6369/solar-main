import {
  computeTransverseVelocityKmS,
  decDmsToDeg,
  formatDecDMS,
  formatRaHMS,
  lyToPc,
  radecToVec3,
  raHmsToHours,
  Vec3Coords,
} from './coords';

export const NAKED_EYE_MAG_LIMIT = 5.5;

export type StellarCategory = 'star' | 'dwarf' | 'neutron';

export type StellarSignatureKey =
  | 'sol-granulation'
  | 'proxima-flare-hz'
  | 'barnard-proper-motion'
  | 'sirius-binary-diffraction'
  | 'vega-oblate-gravity-darkening'
  | 'trappist-1-transiting-system'
  | 'betelgeuse-convective-dimming'
  | 'van-maanen-metal-accretion'
  | 'luhman-16-weather-bands'
  | 'wise-0855-cold-ember'
  | 'rx-j1856-thermal-only'
  | 'vela-fast-pulsar-glitch'
  | 'geminga-gamma-pulsar';

export interface ProperMotionSpec {
  muRaStarMasYr: number;
  muDecMasYr: number;
  totalArcsecYr: number;
  transverseVelKmS: number;
}

export interface CompanionBodySpec {
  id: string;
  name: string;
  spectralClass: string;
  tempK: number;
  massSolar: number;
  radiusSolar: number;
  colorHex: string;
  orbitalPeriodYears: number;
  semiMajorAxisAu: number;
  eccentricity: number;
  trueAngularSepArcsec: string;
  exaggeratedSceneSep: number;
}

export interface TrappistPlanetSpec {
  letter: 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
  periodDays: number;
  semiMajorAxisAu: number;
  radiusEarth: number;
  inHabitableZone: boolean;
  colorHex: string;
}

export interface ExoplanetRingMember {
  id: string;
  name: string;
  classification: string;
  periodDays: number;
  semiMajorAxisAu: number;
  massEarth: string;
  inHabitableZone: boolean;
  colorHex: string;
}

export interface StellarCatalogEntry {
  id: string;
  name: string;
  secondaryName?: string;
  category: StellarCategory;
  bodyCount: 1 | 2;
  spectralClass: string;
  raHours: number;
  decDeg: number;
  raDisplay: string;
  decDisplay: string;
  distanceLy: number;
  distancePc: number;
  distanceUncertaintyPlusLy: number;
  distanceUncertaintyMinusLy: number;
  isContestedDistance: boolean;
  distanceNote?: string;
  lookbackYears: number;
  apparentMagFromSol: number;
  tempK: number;
  massSolar: number;
  radiusSolar: number;
  radiusKm?: number;
  properMotion?: ProperMotionSpec;
  positionLy: Vec3Coords;
  accentColor: string;
  trueColorHex: string;
  enhancedColorHex: string;
  signatureKey: StellarSignatureKey;
  signatureTitle: string;
  signatureDescription: string;
  navigationRole: string;
  falseColorLabel?: string;
  sourceName: string;
  sourceDetails: string;
  sourceUrl: string;
  companion?: CompanionBodySpec;
  trappistPlanets?: TrappistPlanetSpec[];
  proximaPlanets?: ExoplanetRingMember[];
  pulsarPeriodMs?: number;
  spinPeriodSec?: number;
}

export const PROXIMA_PLANETS: ExoplanetRingMember[] = [
  {
    id: 'proxima-d',
    name: 'Proxima d',
    classification: 'Sub-Earth Candidate',
    periodDays: 5.122,
    semiMajorAxisAu: 0.02885,
    massEarth: '0.26 M⊕',
    inHabitableZone: false,
    colorHex: '#FB923C',
  },
  {
    id: 'proxima-b',
    name: 'Proxima b',
    classification: 'Temperate Rocky (HZ)',
    periodDays: 11.186,
    semiMajorAxisAu: 0.04857,
    massEarth: '1.07 M⊕',
    inHabitableZone: true,
    colorHex: '#2DD4BF',
  },
  {
    id: 'proxima-c',
    name: 'Proxima c',
    classification: 'Cold Super-Earth Candidate',
    periodDays: 1928,
    semiMajorAxisAu: 1.489,
    massEarth: '7.0 M⊕',
    inHabitableZone: false,
    colorHex: '#93C5FD',
  },
];

export const TRAPPIST_1_PLANETS: TrappistPlanetSpec[] = [
  { letter: 'b', periodDays: 1.51087, semiMajorAxisAu: 0.01154, radiusEarth: 1.116, inHabitableZone: false, colorHex: '#F97316' },
  { letter: 'c', periodDays: 2.42194, semiMajorAxisAu: 0.01580, radiusEarth: 1.097, inHabitableZone: false, colorHex: '#FBBF24' },
  { letter: 'd', periodDays: 4.04922, semiMajorAxisAu: 0.02227, radiusEarth: 0.788, inHabitableZone: false, colorHex: '#FDE047' },
  { letter: 'e', periodDays: 6.10101, semiMajorAxisAu: 0.02925, radiusEarth: 0.920, inHabitableZone: true, colorHex: '#2DD4BF' },
  { letter: 'f', periodDays: 9.20754, semiMajorAxisAu: 0.03849, radiusEarth: 1.045, inHabitableZone: true, colorHex: '#34D399' },
  { letter: 'g', periodDays: 12.3524, semiMajorAxisAu: 0.04683, radiusEarth: 1.129, inHabitableZone: true, colorHex: '#67E8F9' },
  { letter: 'h', periodDays: 18.7680, semiMajorAxisAu: 0.06189, radiusEarth: 0.755, inHabitableZone: false, colorHex: '#AABFFF' },
];

interface RawEntrySeed {
  id: string;
  name: string;
  secondaryName?: string;
  category: StellarCategory;
  bodyCount: 1 | 2;
  spectralClass: string;
  raHours: number;
  decDeg: number;
  distanceLy: number;
  distanceUncertaintyPlusLy: number;
  distanceUncertaintyMinusLy: number;
  isContestedDistance: boolean;
  distanceNote?: string;
  apparentMagFromSol: number;
  tempK: number;
  massSolar: number;
  radiusSolar: number;
  radiusKm?: number;
  muRaStarMasYr?: number;
  muDecMasYr?: number;
  accentColor: string;
  trueColorHex: string;
  enhancedColorHex: string;
  signatureKey: StellarSignatureKey;
  signatureTitle: string;
  signatureDescription: string;
  navigationRole: string;
  falseColorLabel?: string;
  sourceName: string;
  sourceDetails: string;
  sourceUrl: string;
  companion?: CompanionBodySpec;
  trappistPlanets?: TrappistPlanetSpec[];
  proximaPlanets?: ExoplanetRingMember[];
  pulsarPeriodMs?: number;
  spinPeriodSec?: number;
}

const RAW_STELLAR_SEEDS: RawEntrySeed[] = [
  {
    id: 'sol',
    name: 'Sol',
    secondaryName: 'The Sun',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'G2V',
    raHours: 0,
    decDeg: 0,
    distanceLy: 0,
    distanceUncertaintyPlusLy: 0,
    distanceUncertaintyMinusLy: 0,
    isContestedDistance: false,
    apparentMagFromSol: -26.74,
    tempK: 5772,
    massSolar: 1.0,
    radiusSolar: 1.0,
    accentColor: '#FFF4EA',
    trueColorHex: '#FFF4EA',
    enhancedColorHex: '#FFB347',
    signatureKey: 'sol-granulation',
    signatureTitle: 'Voronoi Photosphere Granulation & Fresnel Corona',
    signatureDescription:
      'Active G2V hydrogen-burning photosphere featuring multi-scale boiling convective granulation cells, Eddington limb darkening, and magnetic corona streamers.',
    navigationRole: 'Origin reference anchor (0, 0, 0) for the Local Interstellar Neighborhood.',
    sourceName: 'IAU 2015 Resolution B3',
    sourceDetails: 'IAU nominal solar conversion constants (T_eff = 5772 K, 1.0 M☉, 1.0 R☉).',
    sourceUrl: 'https://www.iau.org/static/resolutions/IAU2015_English.pdf',
  },
  {
    id: 'proxima-centauri',
    name: 'Proxima Centauri',
    secondaryName: 'Alpha Centauri C',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'M5.5Ve',
    raHours: raHmsToHours(14, 29, 42.95),
    decDeg: decDmsToDeg(-1, 62, 40, 46.16),
    distanceLy: 4.2465,
    distanceUncertaintyPlusLy: 0.0003,
    distanceUncertaintyMinusLy: 0.0003,
    isContestedDistance: false,
    apparentMagFromSol: 11.13,
    tempK: 3042,
    massSolar: 0.1221,
    radiusSolar: 0.1542,
    muRaStarMasYr: -3781.741,
    muDecMasYr: 769.465,
    accentColor: '#FB4D6D',
    trueColorHex: '#FF9D6F',
    enhancedColorHex: '#FB4D6D',
    signatureKey: 'proxima-flare-hz',
    signatureTitle: 'Stochastic H-alpha Superflares & Proxima b HZ Ring',
    signatureDescription:
      'Fully convective M5.5Ve flare star emitting stochastic magnetic superflares alongside the temperate 11.186-day Proxima Centauri b habitable-zone orbital marker.',
    navigationRole: 'Closest extrasolar star to Sol (1.302 pc) in the southern sky.',
    sourceName: 'Gaia DR3 / Anglada-Escudé 2016 / Faria 2022',
    sourceDetails: 'Gaia DR3 5853498713160606720; Proxima b (Nature 2016), d (A&A 2022), c (Sci. Adv. 2020).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Proxima+Centauri',
    proximaPlanets: PROXIMA_PLANETS,
  },
  {
    id: 'barnards-star',
    name: "Barnard's Star",
    secondaryName: 'GJ 699',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'M4.0V',
    raHours: raHmsToHours(17, 57, 48.50),
    decDeg: decDmsToDeg(1, 4, 41, 36.1),
    distanceLy: 5.963,
    distanceUncertaintyPlusLy: 0.001,
    distanceUncertaintyMinusLy: 0.001,
    isContestedDistance: false,
    apparentMagFromSol: 9.51,
    tempK: 3134,
    massSolar: 0.144,
    radiusSolar: 0.196,
    muRaStarMasYr: -802.8,
    muDecMasYr: 10362.5,
    accentColor: '#FF9D6F',
    trueColorHex: '#FF9D6F',
    enhancedColorHex: '#FB4D6D',
    signatureKey: 'barnard-proper-motion',
    signatureTitle: 'Record 10.36″/yr Proper Motion Time-Lapse Vector',
    signatureDescription:
      'Fastest-moving star across Earth’s sky (10.36″/yr, vt ≈ 90.2 km/s), visualized with a sky-tangent proper-motion epoch trajectory trail spanning ±1,000 years.',
    navigationRole: 'Kinematic benchmark for stellar proper motion near the celestial equator.',
    sourceName: 'Gaia DR3',
    sourceDetails: 'Gaia DR3 4472832130942575872 (μα* = -802.8 mas/yr, μδ = +10362.5 mas/yr, π = 546.98 mas).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Barnard%27s+Star',
  },
  {
    id: 'luhman-16',
    name: 'Luhman 16 A+B',
    secondaryName: 'WISE J1049−5319',
    category: 'dwarf',
    bodyCount: 2,
    spectralClass: 'L7.5 + T0.5',
    raHours: raHmsToHours(10, 49, 18.72),
    decDeg: decDmsToDeg(-1, 53, 19, 10.0),
    distanceLy: 6.50,
    distanceUncertaintyPlusLy: 0.01,
    distanceUncertaintyMinusLy: 0.01,
    isContestedDistance: false,
    apparentMagFromSol: 14.5,
    tempK: 1305,
    massSolar: 0.032,
    radiusSolar: 0.085,
    muRaStarMasYr: -2759.0,
    muDecMasYr: 354.0,
    accentColor: '#E879F9',
    trueColorHex: '#D97757',
    enhancedColorHex: '#E879F9',
    signatureKey: 'luhman-16-weather-bands',
    signatureTitle: 'Nearest Brown Dwarf Binary with Iron-Cloud Weather Bands',
    signatureDescription:
      'Tight 27.5-year L7.5/T0.5 substellar pair; Luhman 16B exhibits strong global patchy molten-iron & silicate storm bands mapped by VLT Doppler imaging.',
    navigationRole: 'Closest known brown dwarf system at 6.50 ly (1.99 pc).',
    sourceName: 'Luhman 2013 / Crossfield 2014',
    sourceDetails: 'Discovery by Luhman (ApJL 2013); global cloud weather map by Crossfield et al. (Nature 2014).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Luhman+16',
    companion: {
      id: 'luhman-16b',
      name: 'Luhman 16 B',
      spectralClass: 'T0.5',
      tempK: 1210,
      massSolar: 0.027,
      radiusSolar: 0.082,
      colorHex: '#C2594B',
      orbitalPeriodYears: 27.54,
      semiMajorAxisAu: 3.56,
      eccentricity: 0.34,
      trueAngularSepArcsec: '~1.5″ (~3.56 AU)',
      exaggeratedSceneSep: 0.28,
    },
  },
  {
    id: 'wise-0855',
    name: 'WISE 0855−0714',
    secondaryName: 'WISE J085510.83−071442.5',
    category: 'dwarf',
    bodyCount: 1,
    spectralClass: 'Y2',
    raHours: raHmsToHours(8, 55, 10.83),
    decDeg: decDmsToDeg(-1, 7, 14, 42.53),
    distanceLy: 7.43,
    distanceUncertaintyPlusLy: 0.04,
    distanceUncertaintyMinusLy: 0.04,
    isContestedDistance: false,
    apparentMagFromSol: 25.0,
    tempK: 250,
    massSolar: 0.005,
    radiusSolar: 0.1,
    muRaStarMasYr: -8123.7,
    muDecMasYr: 673.2,
    accentColor: '#E879F9',
    trueColorHex: '#3B1835',
    enhancedColorHex: '#E879F9',
    signatureKey: 'wise-0855-cold-ember',
    signatureTitle: '250 K Coldest Free Substellar Object (False-Color IR Ember)',
    signatureDescription:
      'Room-temperature Y2 brown dwarf (~3–10 Jupiter masses) shrouded in condensed water-ice clouds; practically invisible in optical light and rendered as labeled 4.5μm IR ember.',
    navigationRole: 'Coldest compact object in the immediate solar neighborhood (2.28 pc).',
    falseColorLabel: 'False-Color IR (4.5 μm Ember)',
    sourceName: 'Luhman 2014 / Kirkpatrick 2019',
    sourceDetails: 'Luhman (ApJL 2014) discovery; Spitzer parallax π = 439.0 ± 2.4 mas, T_eff ≈ 250 K.',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=WISE+0855-0714',
  },
  {
    id: 'sirius',
    name: 'Sirius A+B',
    secondaryName: 'Alpha Canis Majoris',
    category: 'star',
    bodyCount: 2,
    spectralClass: 'A1V + DA2',
    raHours: raHmsToHours(6, 45, 8.92),
    decDeg: decDmsToDeg(-1, 16, 42, 58.02),
    distanceLy: 8.60,
    distanceUncertaintyPlusLy: 0.04,
    distanceUncertaintyMinusLy: 0.04,
    isContestedDistance: false,
    apparentMagFromSol: -1.46,
    tempK: 9940,
    massSolar: 2.063,
    radiusSolar: 1.711,
    muRaStarMasYr: -546.01,
    muDecMasYr: -1223.08,
    accentColor: '#CAD7FF',
    trueColorHex: '#CAD7FF',
    enhancedColorHex: '#67E8F9',
    signatureKey: 'sirius-binary-diffraction',
    signatureTitle: 'Diffraction-Spike Brilliance & 50.1-yr Sirius B Binary',
    signatureDescription:
      'Brightest star in Earth’s night sky (A1V, 25.4 L☉) paired in a 50.13-year eccentric orbit with Sirius B — a 25,200 K, 1.018 M☉ Earth-sized DA2 white dwarf.',
    navigationRole: 'Dominant luminous binary lighthouse inside 10 light-years.',
    sourceName: 'Hipparcos / Bond et al. 2017',
    sourceDetails: 'Hipparcos parallax (379.21 mas); HST orbital & mass solution by Bond et al. (ApJ 2017).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Sirius',
    companion: {
      id: 'sirius-b',
      name: 'Sirius B',
      spectralClass: 'DA2 White Dwarf',
      tempK: 25200,
      massSolar: 1.018,
      radiusSolar: 0.0084,
      colorHex: '#AABFFF',
      orbitalPeriodYears: 50.13,
      semiMajorAxisAu: 19.8,
      eccentricity: 0.5914,
      trueAngularSepArcsec: '7.5″ (~19.8 AU)',
      exaggeratedSceneSep: 0.28,
    },
  },
  {
    id: 'van-maanens-star',
    name: "Van Maanen's Star",
    secondaryName: 'Van Maanen 2 · GJ 35',
    category: 'dwarf',
    bodyCount: 1,
    spectralClass: 'DZ8',
    raHours: raHmsToHours(0, 49, 9.90),
    decDeg: decDmsToDeg(1, 5, 23, 18.99),
    distanceLy: 14.07,
    distanceUncertaintyPlusLy: 0.01,
    distanceUncertaintyMinusLy: 0.01,
    isContestedDistance: false,
    apparentMagFromSol: 12.38,
    tempK: 6110,
    massSolar: 0.68,
    radiusSolar: 0.011,
    muRaStarMasYr: 1231.399,
    muDecMasYr: -2711.883,
    accentColor: '#67E8F9',
    trueColorHex: '#DCE8FF',
    enhancedColorHex: '#67E8F9',
    signatureKey: 'van-maanen-metal-accretion',
    signatureTitle: 'Metal-Polluted DZ8 White Dwarf & Debris Accretion Stream',
    signatureDescription:
      'Nearest solitary white dwarf, showing photospheric Ca, Fe, and Mg pollution fed by a spiraling circumstellar rocky planetesimal debris accretion stream.',
    navigationRole: 'Nearest isolated white dwarf (4.31 pc) in Pisces.',
    sourceName: 'Gaia DR3 / Farihi 2016',
    sourceDetails: 'Gaia DR3 2552928187080872832 (π = 231.78 mas); circumstellar metal-pollution review Farihi (2016).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Van+Maanen%27s+Star',
  },
  {
    id: 'vega',
    name: 'Vega',
    secondaryName: 'Alpha Lyrae',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'A0V',
    raHours: raHmsToHours(18, 36, 56.34),
    decDeg: decDmsToDeg(1, 38, 47, 1.29),
    distanceLy: 25.04,
    distanceUncertaintyPlusLy: 0.07,
    distanceUncertaintyMinusLy: 0.07,
    isContestedDistance: false,
    apparentMagFromSol: 0.03,
    tempK: 9602,
    massSolar: 2.135,
    radiusSolar: 2.818,
    muRaStarMasYr: 200.94,
    muDecMasYr: 286.23,
    accentColor: '#AABFFF',
    trueColorHex: '#CAD7FF',
    enhancedColorHex: '#AABFFF',
    signatureKey: 'vega-oblate-gravity-darkening',
    signatureTitle: 'Pole-On Oblate Rotator, Gravity Darkening & Debris Disk',
    signatureDescription:
      'Rapid 12.5-hour rotator viewed nearly pole-on (i ≈ 5°); centrifugal flattening (R_eq/R_pole ≈ 1.19) drives a 2,170 K von Zeipel temperature drop from pole to equator inside an extended dusty debris belt.',
    navigationRole: 'Northern photometric calibration anchor at 25.04 ly (7.68 pc).',
    sourceName: 'Hipparcos / Monnier et al. 2007',
    sourceDetails: 'Hipparcos π = 130.23 mas; CHARA interferometry of oblate gravity darkening by Monnier et al. (Science 2007).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Vega',
  },
  {
    id: 'trappist-1',
    name: 'TRAPPIST-1',
    secondaryName: '2MASS J23062928−0502285',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'M8.0V',
    raHours: raHmsToHours(23, 6, 29.37),
    decDeg: decDmsToDeg(-1, 5, 2, 29.04),
    distanceLy: 40.66,
    distanceUncertaintyPlusLy: 0.04,
    distanceUncertaintyMinusLy: 0.04,
    isContestedDistance: false,
    apparentMagFromSol: 18.8,
    tempK: 2566,
    massSolar: 0.0898,
    radiusSolar: 0.1192,
    muRaStarMasYr: 930.788,
    muDecMasYr: -479.038,
    accentColor: '#2DD4BF',
    trueColorHex: '#FF7B54',
    enhancedColorHex: '#2DD4BF',
    signatureKey: 'trappist-1-transiting-system',
    signatureTitle: '7 Resonant Transiting Worlds (b–h, 3 in Habitable Zone)',
    signatureDescription:
      'Ultra-cool M8V dwarf hosting 7 Earth-sized rocky worlds in a tight Laplace orbital resonance (periods 1.51–18.77 d), with e, f, and g spanning the temperate Habitable Zone.',
    navigationRole: 'Premier multi-planet resonant benchmark at 40.66 ly.',
    sourceName: 'Gaia DR3 / Gillon 2017 / Agol 2021',
    sourceDetails: 'Gaia DR3 2635476908753563008 (π = 80.21 mas); TTV masses & periods from Agol et al. (PSJ 2021) / NASA Exoplanet Archive.',
    sourceUrl: 'https://exoplanetarchive.ipac.caltech.edu/overview/TRAPPIST-1',
    trappistPlanets: TRAPPIST_1_PLANETS,
  },
  {
    id: 'rx-j1856',
    name: 'RX J1856.5−3754',
    secondaryName: 'Magnificent Seven INS',
    category: 'neutron',
    bodyCount: 1,
    spectralClass: 'Isolated Neutron Star',
    raHours: raHmsToHours(18, 56, 35.41),
    decDeg: decDmsToDeg(-1, 37, 54, 35.8),
    distanceLy: 400,
    distanceUncertaintyPlusLy: 60,
    distanceUncertaintyMinusLy: 60,
    isContestedDistance: true,
    distanceNote: 'Contested distance (~400 ± 60 ly; HST parallax spans ~120–160 pc).',
    apparentMagFromSol: 25.7,
    tempK: 700000,
    massSolar: 1.4,
    radiusSolar: 0.0000172,
    radiusKm: 12,
    spinPeriodSec: 7.055,
    accentColor: '#67E8F9',
    trueColorHex: '#BAE6FD',
    enhancedColorHex: '#67E8F9',
    signatureKey: 'rx-j1856-thermal-only',
    signatureTitle: '700,000 K Pure Thermal Blackbody (No Radio/Gamma Beams)',
    signatureDescription:
      'Radio-quiet 12-km isolated neutron star glowing steadily at ~700 kK surface thermal blackbody temperature (kT ≈ 60 eV) with zero magnetospheric lighthouse beams.',
    navigationRole: 'Closest confirmed neutron star (~400 ly) in Corona Australis.',
    sourceName: 'van Kerkwijk & Kaplan 2007 / SIMBAD',
    sourceDetails: 'Thermal X-ray / optical spectrum & HST parallax analysis (Ap&SS 2007; P = 7.055 s).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=RX+J185635-3754',
  },
  {
    id: 'betelgeuse',
    name: 'Betelgeuse',
    secondaryName: 'Alpha Orionis',
    category: 'star',
    bodyCount: 1,
    spectralClass: 'M1-2Ia-ab',
    raHours: raHmsToHours(5, 55, 10.31),
    decDeg: decDmsToDeg(1, 7, 24, 25.43),
    distanceLy: 548,
    distanceUncertaintyPlusLy: 90,
    distanceUncertaintyMinusLy: 49,
    isContestedDistance: true,
    distanceNote: 'Contested distance (~548 +90/−49 ly due to bright convective photocenter shift).',
    apparentMagFromSol: 0.42,
    tempK: 3600,
    massSolar: 16.5,
    radiusSolar: 764,
    muRaStarMasYr: 26.42,
    muDecMasYr: 9.60,
    accentColor: '#FFB347',
    trueColorHex: '#FF7A45',
    enhancedColorHex: '#FFB347',
    signatureKey: 'betelgeuse-convective-dimming',
    signatureTitle: 'Giant Convective Boil, Pulsation & Great Dimming 2019–20',
    signatureDescription:
      'Evolved red supergiant with giant convective surface cells, 400-day radial pulsation, and an episodic southern-hemisphere silicate dust veil replaying the 2019–2020 Great Dimming.',
    navigationRole: 'Outer stellar horizon supergiant (~548 ly) in Orion.',
    sourceName: 'Joyce et al. 2020 / Hipparcos',
    sourceDetails: 'Seismic + evolutionary radius & distance ~168 pc (~548 +90/−49 ly) by Joyce et al. (ApJ 2020).',
    sourceUrl: 'https://simbad.cds.unistra.fr/simbad/sim-id?Ident=Betelgeuse',
  },
  {
    id: 'geminga',
    name: 'Geminga',
    secondaryName: 'PSR J0633+1746',
    category: 'neutron',
    bodyCount: 1,
    spectralClass: 'γ-Ray Pulsar (Radio-Quiet)',
    raHours: raHmsToHours(6, 33, 54.15),
    decDeg: decDmsToDeg(1, 17, 46, 12.9),
    distanceLy: 800,
    distanceUncertaintyPlusLy: 300,
    distanceUncertaintyMinusLy: 200,
    isContestedDistance: true,
    distanceNote: 'Contested distance (~800 +300/−200 ly from faint optical HST parallax).',
    apparentMagFromSol: 25.5,
    tempK: 520000,
    massSolar: 1.4,
    radiusSolar: 0.0000172,
    radiusKm: 12,
    pulsarPeriodMs: 237.1,
    accentColor: '#A78BFA',
    trueColorHex: '#DDD6FE',
    enhancedColorHex: '#E879F9',
    signatureKey: 'geminga-gamma-pulsar',
    signatureTitle: 'Radio-Quiet 237 ms GeV Gamma-Only Fan Beams',
    signatureDescription:
      'Middle-aged (~340 kyr) neutron star whose radio cone misses Earth, shining exclusively via outer-magnetosphere 237 ms pulsed GeV gamma-ray slot-gap fan beams.',
    navigationRole: 'Radio-quiet high-energy gamma pulsar benchmark (~800 ly).',
    sourceName: 'ATNF / Bignami & Caraveo 1996',
    sourceDetails: 'ATNF Pulsar Catalogue PSR J0633+1746 (P = 0.2371 s); HST distance & identification Bignami & Caraveo (1996).',
    sourceUrl: 'https://www.atnf.csiro.au/research/pulsar/psrcat/',
  },
  {
    id: 'vela-pulsar',
    name: 'Vela Pulsar',
    secondaryName: 'PSR B0833−45 · J0835−4510',
    category: 'neutron',
    bodyCount: 1,
    spectralClass: 'Radio / γ-Ray Pulsar',
    raHours: raHmsToHours(8, 35, 20.61),
    decDeg: decDmsToDeg(-1, 45, 10, 35.2),
    distanceLy: 940,
    distanceUncertaintyPlusLy: 150,
    distanceUncertaintyMinusLy: 150,
    isContestedDistance: true,
    distanceNote: 'Contested VLBI / SNR range (~940 ± 150 ly; Dodson et al. VLBI 287 +19/−17 pc).',
    apparentMagFromSol: 23.6,
    tempK: 680000,
    massSolar: 1.4,
    radiusSolar: 0.0000172,
    radiusKm: 12,
    pulsarPeriodMs: 89.33,
    accentColor: '#67E8F9',
    trueColorHex: '#93C5FD',
    enhancedColorHex: '#2DD4BF',
    signatureKey: 'vela-fast-pulsar-glitch',
    signatureTitle: '89 ms (11.2 Hz) Sweeping Beams & Superfluid Glitch Spin-Ups',
    signatureDescription:
      'Young ~11 kyr supernova-remnant pulsar sweeping 11.2 Hz collimated radio/X-ray cones and undergoing abrupt crust-superfluid rotational glitch spin-ups.',
    navigationRole: 'Outer boundary pulsar beacon (~940 ly) inside the 1,000 ly scale shell.',
    sourceName: 'ATNF / Dodson et al. 2003',
    sourceDetails: 'ATNF PSR J0835−4510 (P = 89.33 ms, 11.19 Hz); VLBI parallax Dodson et al. (ApJ 2003).',
    sourceUrl: 'https://www.atnf.csiro.au/research/pulsar/psrcat/',
  },
];

export const STELLAR_CATALOG: StellarCatalogEntry[] = RAW_STELLAR_SEEDS.map((seed) => {
  const positionLy = radecToVec3(seed.raHours, seed.decDeg, seed.distanceLy);
  const properMotion =
    seed.muRaStarMasYr !== undefined && seed.muDecMasYr !== undefined
      ? {
          muRaStarMasYr: seed.muRaStarMasYr,
          muDecMasYr: seed.muDecMasYr,
          totalArcsecYr: Number(
            (Math.hypot(seed.muRaStarMasYr, seed.muDecMasYr) / 1000).toFixed(3)
          ),
          transverseVelKmS: Number(
            computeTransverseVelocityKmS(
              seed.muRaStarMasYr,
              seed.muDecMasYr,
              seed.distanceLy
            ).toFixed(2)
          ),
        }
      : undefined;

  return {
    id: seed.id,
    name: seed.name,
    secondaryName: seed.secondaryName,
    category: seed.category,
    bodyCount: seed.bodyCount,
    spectralClass: seed.spectralClass,
    raHours: seed.raHours,
    decDeg: seed.decDeg,
    raDisplay: seed.id === 'sol' ? '00h 00m 00.00s (Origin)' : formatRaHMS(seed.raHours, 2),
    decDisplay: seed.id === 'sol' ? '+00° 00′ 00.0″ (Origin)' : formatDecDMS(seed.decDeg, 1),
    distanceLy: seed.distanceLy,
    distancePc: lyToPc(seed.distanceLy),
    distanceUncertaintyPlusLy: seed.distanceUncertaintyPlusLy,
    distanceUncertaintyMinusLy: seed.distanceUncertaintyMinusLy,
    isContestedDistance: seed.isContestedDistance,
    distanceNote: seed.distanceNote,
    lookbackYears: seed.distanceLy,
    apparentMagFromSol: seed.apparentMagFromSol,
    tempK: seed.tempK,
    massSolar: seed.massSolar,
    radiusSolar: seed.radiusSolar,
    radiusKm: seed.radiusKm,
    properMotion,
    positionLy,
    accentColor: seed.accentColor,
    trueColorHex: seed.trueColorHex,
    enhancedColorHex: seed.enhancedColorHex,
    signatureKey: seed.signatureKey,
    signatureTitle: seed.signatureTitle,
    signatureDescription: seed.signatureDescription,
    navigationRole: seed.navigationRole,
    falseColorLabel: seed.falseColorLabel,
    sourceName: seed.sourceName,
    sourceDetails: seed.sourceDetails,
    sourceUrl: seed.sourceUrl,
    companion: seed.companion,
    trappistPlanets: seed.trappistPlanets,
    proximaPlanets: seed.proximaPlanets,
    pulsarPeriodMs: seed.pulsarPeriodMs,
    spinPeriodSec: seed.spinPeriodSec,
  };
}).sort((a, b) => a.distanceLy - b.distanceLy);

export const STELLAR_CATALOG_BY_ID: Record<string, StellarCatalogEntry> = Object.fromEntries(
  STELLAR_CATALOG.map((entry) => [entry.id, entry])
);

export const TOTAL_CATALOG_ENTRIES = STELLAR_CATALOG.length;
export const TOTAL_CATALOG_BODIES = STELLAR_CATALOG.reduce((sum, e) => sum + e.bodyCount, 0);
