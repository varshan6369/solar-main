import {
  decDmsToDeg,
  formatDecDMS,
  formatRaHMS,
  lookbackYearsFromDistanceLy,
  lyToPc,
  radecToVec3,
  raHmsToHours,
  Vec3Coords,
} from './coords';

export type GasCloudType =
  | 'warm-ionized'
  | 'molecular-dark'
  | 'reflection'
  | 'hii-emission'
  | 'supernova-remnant';

export interface InterstellarGasCloudEntry {
  id: string;
  name: string;
  designation: string;
  cloudType: GasCloudType;
  raHours: number;
  decDeg: number;
  raDisplay: string;
  decDisplay: string;
  distanceLy: number;
  distancePc: number;
  distanceUncertaintyPlusLy: number;
  distanceUncertaintyMinusLy: number;
  lookbackYears: number;
  positionLy: Vec3Coords;
  /** Characteristic half-width / radius in light-years */
  radiusLy: number;
  /** Elongation axes multipliers [x, y, z] for natural filament/complex aspect ratio */
  shapeScale: readonly [number, number, number];
  /** Tilt orientation (radians) in ICRS local frame */
  orientationEulerRad: readonly [number, number, number];
  temperatureK: number;
  densityCm3: number;
  dominantTracers: string;
  primaryColorHex: string;
  secondaryColorHex: string;
  /** Calibrated peak volumetric opacity so real diffuse clouds never look like solid neon spheres */
  opticalOpacity: number;
  description: string;
  sourceName: string;
  sourceDetails: string;
  sourceUrl: string;
}

interface RawGasCloudSpec {
  id: string;
  name: string;
  designation: string;
  cloudType: GasCloudType;
  raHours: number;
  decDeg: number;
  distanceLy: number;
  distanceUncertaintyPlusLy: number;
  distanceUncertaintyMinusLy: number;
  radiusLy: number;
  shapeScale: readonly [number, number, number];
  orientationEulerRad: readonly [number, number, number];
  temperatureK: number;
  densityCm3: number;
  dominantTracers: string;
  primaryColorHex: string;
  secondaryColorHex: string;
  opticalOpacity: number;
  description: string;
  sourceName: string;
  sourceDetails: string;
  sourceUrl: string;
}

const RAW_GAS_CLOUDS: RawGasCloudSpec[] = [
  {
    id: 'local-interstellar-cloud',
    name: 'Local Interstellar Cloud',
    designation: 'LIC · Local Fluff',
    cloudType: 'warm-ionized',
    raHours: raHmsToHours(16, 52, 0),
    decDeg: decDmsToDeg(-1, 18, 0, 0),
    distanceLy: 6.5,
    distanceUncertaintyPlusLy: 2.5,
    distanceUncertaintyMinusLy: 2.5,
    radiusLy: 11.5,
    shapeScale: [1.35, 0.72, 1.05],
    orientationEulerRad: [0.22, -0.45, 0.18],
    temperatureK: 7500,
    densityCm3: 0.27,
    dominantTracers: 'H I · He I · Mg II · Fe II (UV absorption)',
    primaryColorHex: '#5EEAD4',
    secondaryColorHex: '#38BDF8',
    opticalOpacity: 0.055,
    description:
      'Tenuous ~7,500 K partially ionized warm cloud surrounding the Solar System; Sol sits near its inner edge moving toward the Scorpius–Ophiuchus boundary.',
    sourceName: 'Redfield & Linsky (2008); Frisch et al. (2011)',
    sourceDetails:
      'HST STIS/GHRS UV sightlines + IBEX neutral He inflow vector, ApJ 673, 283 & ARA&A 49, 237.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2008ApJ...673..283R',
  },
  {
    id: 'g-cloud',
    name: 'G-Cloud Complex',
    designation: 'G Cloud · α Cen Sightline',
    cloudType: 'warm-ionized',
    raHours: raHmsToHours(14, 40, 0),
    decDeg: decDmsToDeg(-1, 58, 0, 0),
    distanceLy: 7.4,
    distanceUncertaintyPlusLy: 2.0,
    distanceUncertaintyMinusLy: 2.0,
    radiusLy: 6.2,
    shapeScale: [1.2, 0.8, 0.95],
    orientationEulerRad: [-0.3, 0.55, 0.1],
    temperatureK: 5500,
    densityCm3: 0.22,
    dominantTracers: 'Warm H I · Fe II · Mg II · D I',
    primaryColorHex: '#FBBF24',
    secondaryColorHex: '#FB7185',
    opticalOpacity: 0.05,
    description:
      'Adjacent warm interstellar cloud bordering the heliosphere toward the Galactic Center; Alpha & Proxima Centauri lie along this cloud complex.',
    sourceName: 'Redfield & Linsky (2008)',
    sourceDetails:
      '15-cloud dynamical morphology of the Local ISM from 157 sightlines, ApJ 673, 283.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2008ApJ...673..283R',
  },
  {
    id: 'rho-ophiuchi',
    name: 'ρ Ophiuchi Cloud Complex',
    designation: 'L1688 · IC 4604',
    cloudType: 'reflection',
    raHours: raHmsToHours(16, 27, 0),
    decDeg: decDmsToDeg(-1, 24, 28, 0),
    distanceLy: 450,
    distanceUncertaintyPlusLy: 12,
    distanceUncertaintyMinusLy: 12,
    radiusLy: 18,
    shapeScale: [1.55, 0.78, 1.15],
    orientationEulerRad: [0.42, 0.62, -0.25],
    temperatureK: 18,
    densityCm3: 8500,
    dominantTracers: 'CO (J=1–0) · NH₃ · Optical B-star reflection',
    primaryColorHex: '#60A5FA',
    secondaryColorHex: '#F59E0B',
    opticalOpacity: 0.26,
    description:
      'Closest active star-forming molecular core (L1688) and blue reflection nebula illuminated by ρ Ophiuchi along the Scorpius–Centaurus OB association.',
    sourceName: 'Ortiz-León et al. (2018)',
    sourceDetails:
      'VLBA + Gaia DR2 astrometry of Ophiuchus young stars (138.4 ± 2.6 pc), ApJ 869, L33.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2018ApJ...869L..33O',
  },
  {
    id: 'taurus-tmc1',
    name: 'Taurus Molecular Cloud',
    designation: 'TMC-1 · Heiles Cloud 2',
    cloudType: 'molecular-dark',
    raHours: raHmsToHours(4, 41, 42),
    decDeg: decDmsToDeg(1, 25, 41, 27),
    distanceLy: 460,
    distanceUncertaintyPlusLy: 15,
    distanceUncertaintyMinusLy: 15,
    radiusLy: 34,
    shapeScale: [2.15, 0.68, 0.92],
    orientationEulerRad: [-0.28, 0.35, 0.44],
    temperatureK: 10,
    densityCm3: 12000,
    dominantTracers: '¹³CO · C¹⁸O · HC₃N · Dust extinction',
    primaryColorHex: '#92400E',
    secondaryColorHex: '#451A03',
    opticalOpacity: 0.34,
    description:
      'Cold ~10 K filamentary molecular dark cloud rich in cyanopolyyne carbon-chain chemistry and low-mass T Tauri protostars.',
    sourceName: 'Galli et al. (2019)',
    sourceDetails:
      'Gaia DR2 + VLBI 3D structure and distances of Taurus sub-clouds (141 ± 4 pc), A&A 630, A137.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2019A%26A...630A.137G',
  },
  {
    id: 'lupus-complex',
    name: 'Lupus Molecular Cloud',
    designation: 'Lupus I–IV',
    cloudType: 'molecular-dark',
    raHours: raHmsToHours(15, 42, 0),
    decDeg: decDmsToDeg(-1, 34, 10, 0),
    distanceLy: 515,
    distanceUncertaintyPlusLy: 20,
    distanceUncertaintyMinusLy: 20,
    radiusLy: 25,
    shapeScale: [1.85, 0.62, 0.95],
    orientationEulerRad: [0.55, -0.4, 0.32],
    temperatureK: 12,
    densityCm3: 6500,
    dominantTracers: 'CO · Dust extinction · Herschel sub-mm',
    primaryColorHex: '#78350F',
    secondaryColorHex: '#B45309',
    opticalOpacity: 0.3,
    description:
      'Chain of dark filamentary star-forming clouds bordering the Scorpius–Centaurus OB association on the wall of the Local Bubble.',
    sourceName: 'Galli et al. (2020)',
    sourceDetails:
      'Gaia EDR3 astrometry of Lupus I–IV star-forming complexes (158 ± 6 pc), A&A 643, A148.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2020A%26A...643A.148G',
  },
  {
    id: 'chamaeleon-complex',
    name: 'Chamaeleon Cloud Complex',
    designation: 'Cha I–III',
    cloudType: 'molecular-dark',
    raHours: raHmsToHours(11, 7, 0),
    decDeg: decDmsToDeg(-1, 77, 30, 0),
    distanceLy: 625,
    distanceUncertaintyPlusLy: 20,
    distanceUncertaintyMinusLy: 20,
    radiusLy: 27,
    shapeScale: [1.6, 0.72, 1.1],
    orientationEulerRad: [-0.4, 0.85, -0.2],
    temperatureK: 14,
    densityCm3: 5200,
    dominantTracers: 'CO · CH · Far-IR dust filaments',
    primaryColorHex: '#7C2D12',
    secondaryColorHex: '#3B82F6',
    opticalOpacity: 0.28,
    description:
      'Southern molecular complex (Cha I, II, III) hosting low-mass protostars and embedded reflection nebulae near the south celestial pole.',
    sourceName: 'Voirin et al. (2018)',
    sourceDetails:
      'Gaia DR1/Tycho extinction-distance mapping of Chamaeleon I–III (192 ± 6 pc), A&A 610, A64.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2018A%26A...610A..64V',
  },
  {
    id: 'perseus-cloud',
    name: 'Perseus Molecular Cloud',
    designation: 'NGC 1333 · IC 348',
    cloudType: 'reflection',
    raHours: raHmsToHours(3, 36, 0),
    decDeg: decDmsToDeg(1, 31, 18, 0),
    distanceLy: 960,
    distanceUncertaintyPlusLy: 45,
    distanceUncertaintyMinusLy: 45,
    radiusLy: 42,
    shapeScale: [2.1, 0.7, 0.85],
    orientationEulerRad: [0.18, 0.48, -0.35],
    temperatureK: 15,
    densityCm3: 9000,
    dominantTracers: 'CO · NH₃ · Reflection dust (NGC 1333)',
    primaryColorHex: '#38BDF8',
    secondaryColorHex: '#D97706',
    opticalOpacity: 0.25,
    description:
      '30-pc ridge of active intermediate-mass star formation containing the NGC 1333 and IC 348 reflection clusters along the Local Bubble outer edge.',
    sourceName: 'Zucker et al. (2018)',
    sourceDetails:
      'Gaia DR2 + 3D dust-reddening tomography across the Perseus ridge (294 ± 14 pc), ApJ 869, 83.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2018ApJ...869...83Z',
  },
  {
    id: 'gum-vela-snr',
    name: 'Gum Nebula & Vela Shell',
    designation: 'Gum 12 · Vela SNR',
    cloudType: 'supernova-remnant',
    raHours: raHmsToHours(8, 35, 20),
    decDeg: decDmsToDeg(-1, 45, 10, 35),
    distanceLy: 1150,
    distanceUncertaintyPlusLy: 180,
    distanceUncertaintyMinusLy: 180,
    radiusLy: 210,
    shapeScale: [1.18, 1.02, 1.12],
    orientationEulerRad: [0.35, -0.25, 0.15],
    temperatureK: 10000,
    densityCm3: 1.8,
    dominantTracers: 'Hα [656.3 nm] · [O III] · [N II] ionized filaments',
    primaryColorHex: '#FB7185',
    secondaryColorHex: '#22D3EE',
    opticalOpacity: 0.12,
    description:
      'Vast expanding Hα shell ionized by OB stars (ζ Puppis, γ² Velorum) and fossil supernova shocks, enclosing the Vela Pulsar.',
    sourceName: 'Sushch et al. (2011); Woermann et al. (2001)',
    sourceDetails:
      'Gum Nebula Hα/OH shell expansion + Vela SNR/PWN multi-wavelength cavity modeling, A&A 525, A154.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2011A%26A...525A.154S',
  },
  {
    id: 'orion-m42',
    name: 'Orion Nebula & OMC-1',
    designation: 'M42 · NGC 1976',
    cloudType: 'hii-emission',
    raHours: raHmsToHours(5, 35, 17.3),
    decDeg: decDmsToDeg(-1, 5, 23, 28),
    distanceLy: 1344,
    distanceUncertaintyPlusLy: 20,
    distanceUncertaintyMinusLy: 20,
    radiusLy: 54,
    shapeScale: [1.45, 1.75, 1.05],
    orientationEulerRad: [-0.22, 0.3, 0.42],
    temperatureK: 10000,
    densityCm3: 5000,
    dominantTracers: 'Hα [656.3 nm] · [O III] [500.7 nm] · CO (OMC-1)',
    primaryColorHex: '#F472B6',
    secondaryColorHex: '#2DD4BF',
    opticalOpacity: 0.32,
    description:
      'Closest massive star-forming H II region to Earth, blister-ionized by the O6V Trapezium cluster in front of the dense Orion A molecular filament.',
    sourceName: 'Großschedl et al. (2018); Kounkel et al. (2017)',
    sourceDetails:
      'Gaia DR2 3D spine of Orion A & VLBA parallax of M42 YSOs (412 ± 6 pc), A&A 619, A106.',
    sourceUrl: 'https://ui.adsabs.harvard.edu/abs/2018A%26A...619A.106G',
  },
];

export const REAL_GAS_CLOUDS: InterstellarGasCloudEntry[] = RAW_GAS_CLOUDS.map((raw) => ({
  ...raw,
  distancePc: lyToPc(raw.distanceLy),
  raDisplay: formatRaHMS(raw.raHours, 2),
  decDisplay: formatDecDMS(raw.decDeg, 1),
  lookbackYears: lookbackYearsFromDistanceLy(raw.distanceLy),
  positionLy: radecToVec3(raw.raHours, raw.decDeg, raw.distanceLy),
}));

export const GAS_CLOUDS_BY_ID: Record<string, InterstellarGasCloudEntry> = Object.fromEntries(
  REAL_GAS_CLOUDS.map((c) => [c.id, c])
);
