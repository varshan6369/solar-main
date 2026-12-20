export interface HorizonsMissionSpec {
  command: string;
  name: string;
  center: string;
  endIso?: string;
  note?: string;
  arcDays: number;
  arcStep: string;
}

export interface HorizonsReferenceVector {
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  distanceAU: number;
  speedKmS: number;
  ref: 'Heliocentric' | 'Geocentric';
  note?: string;
  source?: 'offline' | 'historical';
  epochUtc?: string;
}

export interface NormalizedExoplanet {
  name: string;
  hostStar: string;
  distanceLy: number;
  radiusEarth: number;
  massEarth: number;
  orbitalPeriodDays: number;
  semiMajorAxisAu: number;
  eqTempK: number;
  insolationFlux: number;
  starTempK: number;
  starRadiusSolar: number;
  spectralType: string;
  discoveryYear: number;
  discoveryMethod: string;
  discoveryFacility: string;
}

export interface TrekLayerSpec {
  body: 'Moon' | 'Mars' | 'Mercury' | 'Ceres' | 'Vesta';
  layer: string;
  ext: 'jpg' | 'png';
  maxZoom: number;
  mime: string;
}

export const HORIZONS_MISSION_ALLOWLIST: Record<string, HorizonsMissionSpec> = {
  voyager1: { command: '-31', name: 'Voyager 1', center: '500@10', arcDays: 3650, arcStep: '180 d' },
  jwst: { command: '-170', name: 'James Webb Space Telescope', center: '500@10', arcDays: 180, arcStep: '10 d' },
  juno: { command: '-61', name: 'Juno Orbiter', center: '500@10', arcDays: 360, arcStep: '20 d' },
  parker: { command: '-96', name: 'Parker Solar Probe', center: '500@10', arcDays: 90, arcStep: '5 d' },
  hubble: { command: '-48', name: 'Hubble Space Telescope', center: '500@399', arcDays: 1, arcStep: '1 h' },
  iss: { command: '-125544', name: 'International Space Station', center: '500@399', arcDays: 1, arcStep: '1 h' },
  cassini: {
    command: '-82',
    name: 'Cassini–Huygens',
    center: '500@10',
    endIso: '2017-09-14T12:00',
    note: 'Historical final orbit (Grand Finale ended 2017-09-15)',
    arcDays: 180,
    arcStep: '10 d',
  },
};

export const HORIZONS_REFERENCE_VECTORS: Record<string, HorizonsReferenceVector> = {
  voyager1: {
    xAU: -28.6,
    yAU: -131.8,
    zAU: 97.6,
    vxAuDay: -0.0017,
    vyAuDay: -0.0078,
    vzAuDay: 0.0056,
    distanceAU: 166.4,
    speedKmS: 16.99,
    ref: 'Heliocentric',
  },
  jwst: {
    xAU: 0.24,
    yAU: 0.98,
    zAU: 0.002,
    vxAuDay: -0.0168,
    vyAuDay: 0.0041,
    vzAuDay: 0.0,
    distanceAU: 1.01,
    speedKmS: 29.8,
    ref: 'Heliocentric',
  },
  parker: {
    xAU: 0.31,
    yAU: -0.22,
    zAU: 0.02,
    vxAuDay: 0.024,
    vyAuDay: 0.034,
    vzAuDay: 0.002,
    distanceAU: 0.382,
    speedKmS: 72.4,
    ref: 'Heliocentric',
  },
  juno: {
    xAU: 1.48,
    yAU: 4.92,
    zAU: -0.06,
    vxAuDay: -0.0072,
    vyAuDay: 0.0022,
    vzAuDay: 0.0001,
    distanceAU: 5.14,
    speedKmS: 13.06,
    ref: 'Heliocentric',
  },
  iss: {
    xAU: 0.000032,
    yAU: 0.000028,
    zAU: 0.000016,
    vxAuDay: -0.0029,
    vyAuDay: 0.0024,
    vzAuDay: 0.0022,
    distanceAU: 0.000045,
    speedKmS: 7.66,
    ref: 'Geocentric',
  },
  hubble: {
    xAU: -0.000034,
    yAU: 0.000029,
    zAU: 0.000011,
    vxAuDay: -0.0026,
    vyAuDay: -0.0031,
    vzAuDay: 0.0014,
    distanceAU: 0.000046,
    speedKmS: 7.59,
    ref: 'Geocentric',
  },
  cassini: {
    xAU: -1.12,
    yAU: -9.98,
    zAU: 0.21,
    vxAuDay: 0.0052,
    vyAuDay: -0.0006,
    vzAuDay: -0.0002,
    distanceAU: 10.04,
    speedKmS: 9.68,
    ref: 'Heliocentric',
    source: 'historical',
    epochUtc: '2017-09-14 12:00 UTC',
    note: 'Historical final orbit (Grand Finale ended 2017-09-15)',
  },
};

export const FALLBACK_NEOS = [
  { id: '2099942', name: '99942 Apophis', hazardous: true, diameterMinM: 310, diameterMaxM: 370, missLunar: 0.08, missKm: 31600, velocityKmS: 7.42, approachTime: '2029-Apr-13 21:46 UTC (Ref)' },
  { id: '2101955', name: '101955 Bennu', hazardous: true, diameterMinM: 460, diameterMaxM: 510, missLunar: 1.95, missKm: 749600, velocityKmS: 5.99, approachTime: 'OSIRIS-REx Target (Ref)' },
  { id: '2065803', name: '65803 Didymos', hazardous: true, diameterMinM: 740, diameterMaxM: 820, missLunar: 15.3, missKm: 5881000, velocityKmS: 6.14, approachTime: 'DART Target System (Ref)' },
  { id: '2162173', name: '162173 Ryugu', hazardous: true, diameterMinM: 850, diameterMaxM: 920, missLunar: 24.8, missKm: 9533000, velocityKmS: 4.82, approachTime: 'Hayabusa2 Target (Ref)' },
  { id: '2000433', name: '433 Eros', hazardous: false, diameterMinM: 16400, diameterMaxM: 17200, missLunar: 58.1, missKm: 22334000, velocityKmS: 5.56, approachTime: 'NEAR Shoemaker Target (Ref)' },
] as const;

export const FALLBACK_EXOPLANETS: NormalizedExoplanet[] = [
  { name: 'TRAPPIST-1 e', hostStar: 'TRAPPIST-1', distanceLy: 40.66, radiusEarth: 0.92, massEarth: 0.692, orbitalPeriodDays: 6.101, semiMajorAxisAu: 0.02925, eqTempK: 251, insolationFlux: 0.646, starTempK: 2566, starRadiusSolar: 0.119, spectralType: 'M8V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'Spitzer / TRAPPIST' },
  { name: 'Proxima Cen b', hostStar: 'Proxima Cen', distanceLy: 4.246, radiusEarth: 1.07, massEarth: 1.07, orbitalPeriodDays: 11.186, semiMajorAxisAu: 0.04856, eqTempK: 234, insolationFlux: 0.65, starTempK: 3042, starRadiusSolar: 0.141, spectralType: 'M5.5V', discoveryYear: 2016, discoveryMethod: 'Radial Velocity', discoveryFacility: 'La Silla Observatory' },
  { name: 'Kepler-186 f', hostStar: 'Kepler-186', distanceLy: 582, radiusEarth: 1.17, massEarth: 1.71, orbitalPeriodDays: 129.944, semiMajorAxisAu: 0.432, eqTempK: 188, insolationFlux: 0.29, starTempK: 3755, starRadiusSolar: 0.52, spectralType: 'M1V', discoveryYear: 2014, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
  { name: 'K2-18 b', hostStar: 'K2-18', distanceLy: 124, radiusEarth: 2.61, massEarth: 8.63, orbitalPeriodDays: 32.94, semiMajorAxisAu: 0.1429, eqTempK: 255, insolationFlux: 0.94, starTempK: 3457, starRadiusSolar: 0.44, spectralType: 'M2.8V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'K2' },
  { name: 'TOI-700 d', hostStar: 'TOI-700', distanceLy: 101.4, radiusEarth: 1.073, massEarth: 1.25, orbitalPeriodDays: 37.424, semiMajorAxisAu: 0.1633, eqTempK: 269, insolationFlux: 0.86, starTempK: 3480, starRadiusSolar: 0.42, spectralType: 'M2V', discoveryYear: 2020, discoveryMethod: 'Transit', discoveryFacility: 'TESS' },
  { name: 'LHS 1140 b', hostStar: 'LHS 1140', distanceLy: 48.8, radiusEarth: 1.73, massEarth: 5.6, orbitalPeriodDays: 24.737, semiMajorAxisAu: 0.0946, eqTempK: 226, insolationFlux: 0.43, starTempK: 3096, starRadiusSolar: 0.216, spectralType: 'M4.5V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'MEarth Project' },
  { name: '55 Cnc e', hostStar: '55 Cnc', distanceLy: 41.0, radiusEarth: 1.875, massEarth: 7.99, orbitalPeriodDays: 0.7365, semiMajorAxisAu: 0.01544, eqTempK: 1958, insolationFlux: 2630, starTempK: 5172, starRadiusSolar: 0.943, spectralType: 'K0IV-V', discoveryYear: 2004, discoveryMethod: 'Radial Velocity', discoveryFacility: 'McDonald Observatory' },
  { name: 'Kepler-452 b', hostStar: 'Kepler-452', distanceLy: 1800, radiusEarth: 1.63, massEarth: 3.29, orbitalPeriodDays: 384.843, semiMajorAxisAu: 1.046, eqTempK: 265, insolationFlux: 1.1, starTempK: 5757, starRadiusSolar: 1.11, spectralType: 'G2V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
  { name: 'Kepler-22 b', hostStar: 'Kepler-22', distanceLy: 635, radiusEarth: 2.1, massEarth: 9.1, orbitalPeriodDays: 289.862, semiMajorAxisAu: 0.812, eqTempK: 279, insolationFlux: 1.09, starTempK: 5596, starRadiusSolar: 0.87, spectralType: 'G5V', discoveryYear: 2011, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
  { name: 'HD 189733 b', hostStar: 'HD 189733', distanceLy: 64.5, radiusEarth: 12.67, massEarth: 360, orbitalPeriodDays: 2.2186, semiMajorAxisAu: 0.031, eqTempK: 1209, insolationFlux: 356, starTempK: 5052, starRadiusSolar: 0.78, spectralType: 'K2V', discoveryYear: 2005, discoveryMethod: 'Transit', discoveryFacility: 'Haute-Provence Observatory' },
  { name: 'WASP-121 b', hostStar: 'WASP-121', distanceLy: 858, radiusEarth: 19.65, massEarth: 368, orbitalPeriodDays: 1.2749, semiMajorAxisAu: 0.02596, eqTempK: 2358, insolationFlux: 5140, starTempK: 6776, starRadiusSolar: 1.46, spectralType: 'F6V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'SuperWASP' },
  { name: 'GJ 1214 b', hostStar: 'GJ 1214', distanceLy: 47.8, radiusEarth: 2.74, massEarth: 8.17, orbitalPeriodDays: 1.5804, semiMajorAxisAu: 0.0149, eqTempK: 596, insolationFlux: 16.4, starTempK: 3250, starRadiusSolar: 0.215, spectralType: 'M4.5V', discoveryYear: 2009, discoveryMethod: 'Transit', discoveryFacility: 'MEarth Project' },
  { name: "Teegarden's Star b", hostStar: "Teegarden's Star", distanceLy: 12.5, radiusEarth: 1.02, massEarth: 1.05, orbitalPeriodDays: 4.91, semiMajorAxisAu: 0.0252, eqTempK: 264, insolationFlux: 1.15, starTempK: 2904, starRadiusSolar: 0.107, spectralType: 'M7V', discoveryYear: 2019, discoveryMethod: 'Radial Velocity', discoveryFacility: 'Calar Alto Observatory' },
  { name: 'Kepler-10 b', hostStar: 'Kepler-10', distanceLy: 608, radiusEarth: 1.47, massEarth: 3.26, orbitalPeriodDays: 0.8375, semiMajorAxisAu: 0.01685, eqTempK: 2169, insolationFlux: 3690, starTempK: 5708, starRadiusSolar: 1.065, spectralType: 'G3V', discoveryYear: 2011, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
  { name: 'TRAPPIST-1 g', hostStar: 'TRAPPIST-1', distanceLy: 40.66, radiusEarth: 1.13, massEarth: 1.32, orbitalPeriodDays: 12.352, semiMajorAxisAu: 0.04683, eqTempK: 199, insolationFlux: 0.258, starTempK: 2566, starRadiusSolar: 0.119, spectralType: 'M8V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'Spitzer Space Telescope' },
  { name: 'OGLE-2005-BLG-390L b', hostStar: 'OGLE-2005-BLG-390L', distanceLy: 21500, radiusEarth: 2.18, massEarth: 5.5, orbitalPeriodDays: 3285, semiMajorAxisAu: 2.6, eqTempK: 50, insolationFlux: 0.001, starTempK: 3200, starRadiusSolar: 0.22, spectralType: 'M4V', discoveryYear: 2006, discoveryMethod: 'Microlensing', discoveryFacility: 'OGLE' },
];

export const TREK_LAYER_ALLOWLIST: Record<string, TrekLayerSpec> = {
  'moon-albedo': {
    body: 'Moon',
    layer: 'LRO_WAC_Mosaic_Global_303ppd_v02',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'moon-relief': {
    body: 'Moon',
    layer: 'LRO_LOLA_ClrShade_Global_128ppd_v04',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
  'mars-albedo': {
    body: 'Mars',
    layer: 'Mars_Viking_MDIM21_ClrMosaic_global_232m',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'mars-relief': {
    body: 'Mars',
    layer: 'Mars_MGS_MOLA_ClrShade_merge_global_463m',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'mercury-color': {
    body: 'Mercury',
    layer: 'Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
  'mercury-bdr': {
    body: 'Mercury',
    layer: 'Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'ceres-relief': {
    body: 'Ceres',
    layer: 'Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
  'vesta-albedo': {
    body: 'Vesta',
    layer: 'Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
  // Runtime quadtree ID aliases mapped directly to verified NASA Trek WMTS layers
  'moon-lro': {
    body: 'Moon',
    layer: 'LRO_WAC_Mosaic_Global_303ppd_v02',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'mars-viking': {
    body: 'Mars',
    layer: 'Mars_Viking_MDIM21_ClrMosaic_global_232m',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'mars-mola': {
    body: 'Mars',
    layer: 'Mars_MGS_MOLA_ClrShade_merge_global_463m',
    ext: 'jpg',
    maxZoom: 6,
    mime: 'image/jpeg',
  },
  'ceres-dawn': {
    body: 'Ceres',
    layer: 'Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
  'vesta-dawn': {
    body: 'Vesta',
    layer: 'Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd',
    ext: 'jpg',
    maxZoom: 5,
    mime: 'image/jpeg',
  },
};
