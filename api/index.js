// server/catalogData.ts
var HORIZONS_MISSION_ALLOWLIST = {
  voyager1: { command: "-31", name: "Voyager 1", center: "500@10", arcDays: 3650, arcStep: "180 d" },
  jwst: { command: "-170", name: "James Webb Space Telescope", center: "500@10", arcDays: 180, arcStep: "10 d" },
  juno: { command: "-61", name: "Juno Orbiter", center: "500@10", arcDays: 360, arcStep: "20 d" },
  parker: { command: "-96", name: "Parker Solar Probe", center: "500@10", arcDays: 90, arcStep: "5 d" },
  hubble: { command: "-48", name: "Hubble Space Telescope", center: "500@399", arcDays: 1, arcStep: "1 h" },
  iss: { command: "-125544", name: "International Space Station", center: "500@399", arcDays: 1, arcStep: "1 h" },
  cassini: {
    command: "-82",
    name: "Cassini\u2013Huygens",
    center: "500@10",
    endIso: "2017-09-14T12:00",
    note: "Historical final orbit (Grand Finale ended 2017-09-15)",
    arcDays: 180,
    arcStep: "10 d"
  }
};
var HORIZONS_REFERENCE_VECTORS = {
  voyager1: {
    xAU: -28.6,
    yAU: -131.8,
    zAU: 97.6,
    vxAuDay: -17e-4,
    vyAuDay: -78e-4,
    vzAuDay: 56e-4,
    distanceAU: 166.4,
    speedKmS: 16.99,
    ref: "Heliocentric"
  },
  jwst: {
    xAU: 0.24,
    yAU: 0.98,
    zAU: 2e-3,
    vxAuDay: -0.0168,
    vyAuDay: 41e-4,
    vzAuDay: 0,
    distanceAU: 1.01,
    speedKmS: 29.8,
    ref: "Heliocentric"
  },
  parker: {
    xAU: 0.31,
    yAU: -0.22,
    zAU: 0.02,
    vxAuDay: 0.024,
    vyAuDay: 0.034,
    vzAuDay: 2e-3,
    distanceAU: 0.382,
    speedKmS: 72.4,
    ref: "Heliocentric"
  },
  juno: {
    xAU: 1.48,
    yAU: 4.92,
    zAU: -0.06,
    vxAuDay: -72e-4,
    vyAuDay: 22e-4,
    vzAuDay: 1e-4,
    distanceAU: 5.14,
    speedKmS: 13.06,
    ref: "Heliocentric"
  },
  iss: {
    xAU: 32e-6,
    yAU: 28e-6,
    zAU: 16e-6,
    vxAuDay: -29e-4,
    vyAuDay: 24e-4,
    vzAuDay: 22e-4,
    distanceAU: 45e-6,
    speedKmS: 7.66,
    ref: "Geocentric"
  },
  hubble: {
    xAU: -34e-6,
    yAU: 29e-6,
    zAU: 11e-6,
    vxAuDay: -26e-4,
    vyAuDay: -31e-4,
    vzAuDay: 14e-4,
    distanceAU: 46e-6,
    speedKmS: 7.59,
    ref: "Geocentric"
  },
  cassini: {
    xAU: -1.12,
    yAU: -9.98,
    zAU: 0.21,
    vxAuDay: 52e-4,
    vyAuDay: -6e-4,
    vzAuDay: -2e-4,
    distanceAU: 10.04,
    speedKmS: 9.68,
    ref: "Heliocentric",
    source: "historical",
    epochUtc: "2017-09-14 12:00 UTC",
    note: "Historical final orbit (Grand Finale ended 2017-09-15)"
  }
};
var FALLBACK_NEOS = [
  { id: "2099942", name: "99942 Apophis", hazardous: true, diameterMinM: 310, diameterMaxM: 370, missLunar: 0.08, missKm: 31600, velocityKmS: 7.42, approachTime: "2029-Apr-13 21:46 UTC (Ref)" },
  { id: "2101955", name: "101955 Bennu", hazardous: true, diameterMinM: 460, diameterMaxM: 510, missLunar: 1.95, missKm: 749600, velocityKmS: 5.99, approachTime: "OSIRIS-REx Target (Ref)" },
  { id: "2065803", name: "65803 Didymos", hazardous: true, diameterMinM: 740, diameterMaxM: 820, missLunar: 15.3, missKm: 5881e3, velocityKmS: 6.14, approachTime: "DART Target System (Ref)" },
  { id: "2162173", name: "162173 Ryugu", hazardous: true, diameterMinM: 850, diameterMaxM: 920, missLunar: 24.8, missKm: 9533e3, velocityKmS: 4.82, approachTime: "Hayabusa2 Target (Ref)" },
  { id: "2000433", name: "433 Eros", hazardous: false, diameterMinM: 16400, diameterMaxM: 17200, missLunar: 58.1, missKm: 22334e3, velocityKmS: 5.56, approachTime: "NEAR Shoemaker Target (Ref)" }
];
var FALLBACK_EXOPLANETS = [
  { name: "TRAPPIST-1 e", hostStar: "TRAPPIST-1", distanceLy: 40.66, radiusEarth: 0.92, massEarth: 0.692, orbitalPeriodDays: 6.101, semiMajorAxisAu: 0.02925, eqTempK: 251, insolationFlux: 0.646, starTempK: 2566, starRadiusSolar: 0.119, spectralType: "M8V", discoveryYear: 2017, discoveryMethod: "Transit", discoveryFacility: "Spitzer / TRAPPIST" },
  { name: "Proxima Cen b", hostStar: "Proxima Cen", distanceLy: 4.246, radiusEarth: 1.07, massEarth: 1.07, orbitalPeriodDays: 11.186, semiMajorAxisAu: 0.04856, eqTempK: 234, insolationFlux: 0.65, starTempK: 3042, starRadiusSolar: 0.141, spectralType: "M5.5V", discoveryYear: 2016, discoveryMethod: "Radial Velocity", discoveryFacility: "La Silla Observatory" },
  { name: "Kepler-186 f", hostStar: "Kepler-186", distanceLy: 582, radiusEarth: 1.17, massEarth: 1.71, orbitalPeriodDays: 129.944, semiMajorAxisAu: 0.432, eqTempK: 188, insolationFlux: 0.29, starTempK: 3755, starRadiusSolar: 0.52, spectralType: "M1V", discoveryYear: 2014, discoveryMethod: "Transit", discoveryFacility: "Kepler" },
  { name: "K2-18 b", hostStar: "K2-18", distanceLy: 124, radiusEarth: 2.61, massEarth: 8.63, orbitalPeriodDays: 32.94, semiMajorAxisAu: 0.1429, eqTempK: 255, insolationFlux: 0.94, starTempK: 3457, starRadiusSolar: 0.44, spectralType: "M2.8V", discoveryYear: 2015, discoveryMethod: "Transit", discoveryFacility: "K2" },
  { name: "TOI-700 d", hostStar: "TOI-700", distanceLy: 101.4, radiusEarth: 1.073, massEarth: 1.25, orbitalPeriodDays: 37.424, semiMajorAxisAu: 0.1633, eqTempK: 269, insolationFlux: 0.86, starTempK: 3480, starRadiusSolar: 0.42, spectralType: "M2V", discoveryYear: 2020, discoveryMethod: "Transit", discoveryFacility: "TESS" },
  { name: "LHS 1140 b", hostStar: "LHS 1140", distanceLy: 48.8, radiusEarth: 1.73, massEarth: 5.6, orbitalPeriodDays: 24.737, semiMajorAxisAu: 0.0946, eqTempK: 226, insolationFlux: 0.43, starTempK: 3096, starRadiusSolar: 0.216, spectralType: "M4.5V", discoveryYear: 2017, discoveryMethod: "Transit", discoveryFacility: "MEarth Project" },
  { name: "55 Cnc e", hostStar: "55 Cnc", distanceLy: 41, radiusEarth: 1.875, massEarth: 7.99, orbitalPeriodDays: 0.7365, semiMajorAxisAu: 0.01544, eqTempK: 1958, insolationFlux: 2630, starTempK: 5172, starRadiusSolar: 0.943, spectralType: "K0IV-V", discoveryYear: 2004, discoveryMethod: "Radial Velocity", discoveryFacility: "McDonald Observatory" },
  { name: "Kepler-452 b", hostStar: "Kepler-452", distanceLy: 1800, radiusEarth: 1.63, massEarth: 3.29, orbitalPeriodDays: 384.843, semiMajorAxisAu: 1.046, eqTempK: 265, insolationFlux: 1.1, starTempK: 5757, starRadiusSolar: 1.11, spectralType: "G2V", discoveryYear: 2015, discoveryMethod: "Transit", discoveryFacility: "Kepler" },
  { name: "Kepler-22 b", hostStar: "Kepler-22", distanceLy: 635, radiusEarth: 2.1, massEarth: 9.1, orbitalPeriodDays: 289.862, semiMajorAxisAu: 0.812, eqTempK: 279, insolationFlux: 1.09, starTempK: 5596, starRadiusSolar: 0.87, spectralType: "G5V", discoveryYear: 2011, discoveryMethod: "Transit", discoveryFacility: "Kepler" },
  { name: "HD 189733 b", hostStar: "HD 189733", distanceLy: 64.5, radiusEarth: 12.67, massEarth: 360, orbitalPeriodDays: 2.2186, semiMajorAxisAu: 0.031, eqTempK: 1209, insolationFlux: 356, starTempK: 5052, starRadiusSolar: 0.78, spectralType: "K2V", discoveryYear: 2005, discoveryMethod: "Transit", discoveryFacility: "Haute-Provence Observatory" },
  { name: "WASP-121 b", hostStar: "WASP-121", distanceLy: 858, radiusEarth: 19.65, massEarth: 368, orbitalPeriodDays: 1.2749, semiMajorAxisAu: 0.02596, eqTempK: 2358, insolationFlux: 5140, starTempK: 6776, starRadiusSolar: 1.46, spectralType: "F6V", discoveryYear: 2015, discoveryMethod: "Transit", discoveryFacility: "SuperWASP" },
  { name: "GJ 1214 b", hostStar: "GJ 1214", distanceLy: 47.8, radiusEarth: 2.74, massEarth: 8.17, orbitalPeriodDays: 1.5804, semiMajorAxisAu: 0.0149, eqTempK: 596, insolationFlux: 16.4, starTempK: 3250, starRadiusSolar: 0.215, spectralType: "M4.5V", discoveryYear: 2009, discoveryMethod: "Transit", discoveryFacility: "MEarth Project" },
  { name: "Teegarden's Star b", hostStar: "Teegarden's Star", distanceLy: 12.5, radiusEarth: 1.02, massEarth: 1.05, orbitalPeriodDays: 4.91, semiMajorAxisAu: 0.0252, eqTempK: 264, insolationFlux: 1.15, starTempK: 2904, starRadiusSolar: 0.107, spectralType: "M7V", discoveryYear: 2019, discoveryMethod: "Radial Velocity", discoveryFacility: "Calar Alto Observatory" },
  { name: "Kepler-10 b", hostStar: "Kepler-10", distanceLy: 608, radiusEarth: 1.47, massEarth: 3.26, orbitalPeriodDays: 0.8375, semiMajorAxisAu: 0.01685, eqTempK: 2169, insolationFlux: 3690, starTempK: 5708, starRadiusSolar: 1.065, spectralType: "G3V", discoveryYear: 2011, discoveryMethod: "Transit", discoveryFacility: "Kepler" },
  { name: "TRAPPIST-1 g", hostStar: "TRAPPIST-1", distanceLy: 40.66, radiusEarth: 1.13, massEarth: 1.32, orbitalPeriodDays: 12.352, semiMajorAxisAu: 0.04683, eqTempK: 199, insolationFlux: 0.258, starTempK: 2566, starRadiusSolar: 0.119, spectralType: "M8V", discoveryYear: 2017, discoveryMethod: "Transit", discoveryFacility: "Spitzer Space Telescope" },
  { name: "OGLE-2005-BLG-390L b", hostStar: "OGLE-2005-BLG-390L", distanceLy: 21500, radiusEarth: 2.18, massEarth: 5.5, orbitalPeriodDays: 3285, semiMajorAxisAu: 2.6, eqTempK: 50, insolationFlux: 1e-3, starTempK: 3200, starRadiusSolar: 0.22, spectralType: "M4V", discoveryYear: 2006, discoveryMethod: "Microlensing", discoveryFacility: "OGLE" }
];
var TREK_LAYER_ALLOWLIST = {
  "moon-albedo": {
    body: "Moon",
    layer: "LRO_WAC_Mosaic_Global_303ppd_v02",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "moon-relief": {
    body: "Moon",
    layer: "LRO_LOLA_ClrShade_Global_128ppd_v04",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  },
  "mars-albedo": {
    body: "Mars",
    layer: "Mars_Viking_MDIM21_ClrMosaic_global_232m",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "mars-relief": {
    body: "Mars",
    layer: "Mars_MGS_MOLA_ClrShade_merge_global_463m",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "mercury-color": {
    body: "Mercury",
    layer: "Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  },
  "mercury-bdr": {
    body: "Mercury",
    layer: "Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "ceres-relief": {
    body: "Ceres",
    layer: "Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  },
  "vesta-albedo": {
    body: "Vesta",
    layer: "Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  },
  // Runtime quadtree ID aliases mapped directly to verified NASA Trek WMTS layers
  "moon-lro": {
    body: "Moon",
    layer: "LRO_WAC_Mosaic_Global_303ppd_v02",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "mars-viking": {
    body: "Mars",
    layer: "Mars_Viking_MDIM21_ClrMosaic_global_232m",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "mars-mola": {
    body: "Mars",
    layer: "Mars_MGS_MOLA_ClrShade_merge_global_463m",
    ext: "jpg",
    maxZoom: 6,
    mime: "image/jpeg"
  },
  "ceres-dawn": {
    body: "Ceres",
    layer: "Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  },
  "vesta-dawn": {
    body: "Vesta",
    layer: "Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd",
    ext: "jpg",
    maxZoom: 5,
    mime: "image/jpeg"
  }
};

// src/astronomy/horizonsVectors.ts
var HORIZONS_PLANET_NAIF_IDS = {
  sun: "10",
  mercury: "199",
  venus: "299",
  earth: "399",
  moon: "301",
  mars: "499",
  jupiter: "599",
  saturn: "699",
  uranus: "799",
  neptune: "899",
  pluto: "999",
  ceres: "1;",
  vesta: "4;",
  eros: "433;",
  apophis: "99942;",
  bennu: "101955;",
  ryugu: "162173;",
  didymos: "65803;",
  itokawa: "25143;",
  halley: "90000001",
  "67p": "90000674"
};
function parseHorizonsVectorWindow(rawText) {
  const soe = rawText.indexOf("$$SOE");
  const eoe = rawText.indexOf("$$EOE");
  if (soe === -1 || eoe === -1 || eoe <= soe) return [];
  const body = rawText.slice(soe + 5, eoe);
  const lines = body.split(/\r?\n/);
  const samples = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(",").map((c) => c.trim());
    if (cols.length < 8) continue;
    const jd = Number(cols[0]);
    const xAU = Number(cols[2]);
    const yAU = Number(cols[3]);
    const zAU = Number(cols[4]);
    const vxAuDay = Number(cols[5]);
    const vyAuDay = Number(cols[6]);
    const vzAuDay = Number(cols[7]);
    if (!Number.isFinite(jd) || !Number.isFinite(xAU) || !Number.isFinite(yAU) || !Number.isFinite(zAU) || !Number.isFinite(vxAuDay) || !Number.isFinite(vyAuDay) || !Number.isFinite(vzAuDay)) {
      continue;
    }
    samples.push({ jd, xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay });
  }
  samples.sort((a, b) => a.jd - b.jd);
  return samples;
}

// src/astronomy/healpix.ts
var HIPS_SURVEYS = {
  "dss2-color": {
    id: "dss2-color",
    label: "DSS2 Color",
    baseUrl: "https://alasky.cds.unistra.fr/DSS/DSSColor",
    maxOrder: 4,
    ext: "jpg",
    attribution: "CDS / STScI Digitized Sky Survey 2"
  },
  "2mass-color": {
    id: "2mass-color",
    label: "2MASS IR",
    baseUrl: "https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color",
    maxOrder: 4,
    ext: "jpg",
    attribution: "IPAC / CDS 2MASS All-Sky Survey"
  }
};
function hipsDirBucket(npix) {
  return Math.floor(Math.max(0, npix) / 1e4) * 1e4;
}
function hipsTileCount(order) {
  const nside = 2 ** order;
  return 12 * nside * nside;
}
function buildUpstreamHipsUrl(survey, order, npix) {
  const spec = HIPS_SURVEYS[survey];
  const dir = hipsDirBucket(npix);
  return `${spec.baseUrl}/Norder${order}/Dir${dir}/Npix${npix}.${spec.ext}`;
}

// src/astronomy/floatingOrigin.ts
var AU_METERS = 149597870700;
var AU_KM = 1495978707e-1;
var PARSEC_METERS = 30856775814913670;
var LY_METERS = 9460730472580800;
var MPC_METERS = PARSEC_METERS * 1e6;
var GLY_METERS = LY_METERS * 1e9;
var J2000_OBLIQUITY_RAD = 23.439291111 * Math.PI / 180;
var ICRS_TO_GALACTIC_MATRIX = [
  -0.0548755604162154,
  -0.873437090234885,
  -0.4838350155487132,
  0.4941094278755837,
  -0.4448296299600112,
  0.746982244497219,
  -0.8676661490190047,
  -0.1980763734312015,
  0.4559837761750669
];
function icrsToGalactic(v) {
  const m = ICRS_TO_GALACTIC_MATRIX;
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z
  };
}

// src/astronomy/cosmology.ts
var PLANCK2018_H0_KM_S_MPC = 67.4;
var PLANCK2018_H = PLANCK2018_H0_KM_S_MPC / 100;
var PLANCK2018_OMEGA_M = 0.315;
var PLANCK2018_OMEGA_LAMBDA = 0.685;
var PLANCK2018_OMEGA_GAMMA = 247e-7 / (PLANCK2018_H * PLANCK2018_H);
var PLANCK2018_OMEGA_R = 92e-6;
var C_KM_S = 299792.458;
var MPC_TO_GLY = 0.003261563777;
var SEC_PER_GYR = 365.25 * 86400 * 1e9;
var KM_PER_MPC = 3085677581491367e4;
var KM_PER_LY = LY_METERS / 1e3;
var SOLAR_CLAMP_HANDOFF_AU = 4200 / 18;
var SOLAR_CLAMP_HANDOFF_LY = SOLAR_CLAMP_HANDOFF_AU * AU_METERS / LY_METERS;
var SCATTERED_DISC_100B_KM_AU = 1e11 / AU_KM;
var SCATTERED_DISC_100B_KM_LY = 1e11 / KM_PER_LY;
var OUTER_OORT_AU = 1e5;
var OUTER_OORT_LY = OUTER_OORT_AU * AU_METERS / LY_METERS;
var CMB_RECOMBINATION_Z = 1089.8;
function flatLambdaCdmE(z, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  const opz = 1 + Math.max(0, z);
  const opz2 = opz * opz;
  return Math.sqrt(Math.max(1e-30, omegaR * opz2 * opz2 + omegaM * opz2 * opz + omegaLambda));
}
function integrateLogOpz(z, integrand, steps = 1024, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  const safeZ = Math.max(0, z);
  if (safeZ === 0) return 0;
  const n = steps % 2 === 0 ? steps : steps + 1;
  const uMax = Math.log(1 + safeZ);
  const h = uMax / n;
  const evalAtU = (u) => {
    const opz = Math.exp(u);
    const eVal = flatLambdaCdmE(opz - 1, omegaM, omegaLambda, omegaR);
    return integrand(opz, eVal);
  };
  let sum = evalAtU(0) + evalAtU(uMax);
  for (let i = 1; i < n; i++) {
    sum += (i % 2 === 0 ? 2 : 4) * evalAtU(i * h);
  }
  return h / 3 * sum;
}
function comovingGly(z, h0 = PLANCK2018_H0_KM_S_MPC, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  if (!(z > 0)) return 0;
  const integral = integrateLogOpz(z, (opz, eVal) => opz / eVal, 1024, omegaM, omegaLambda, omegaR);
  return C_KM_S / h0 * integral * MPC_TO_GLY;
}
function lookbackGyr(z, h0 = PLANCK2018_H0_KM_S_MPC, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  if (!(z > 0)) return 0;
  const h0PerGyr = h0 / KM_PER_MPC * SEC_PER_GYR;
  const integral = integrateLogOpz(z, (_opz, eVal) => 1 / eVal, 1024, omegaM, omegaLambda, omegaR);
  return integral / h0PerGyr;
}
function luminosityGly(z, h0 = PLANCK2018_H0_KM_S_MPC, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  return (1 + Math.max(0, z)) * comovingGly(z, h0, omegaM, omegaLambda, omegaR);
}
function angularDiameterGly(z, h0 = PLANCK2018_H0_KM_S_MPC, omegaM = PLANCK2018_OMEGA_M, omegaLambda = PLANCK2018_OMEGA_LAMBDA, omegaR = PLANCK2018_OMEGA_R) {
  return comovingGly(z, h0, omegaM, omegaLambda, omegaR) / (1 + Math.max(0, z));
}
var OBSERVABLE_CMB_RADIUS_GLY = comovingGly(CMB_RECOMBINATION_Z);
var RULER_MIN_LY = SOLAR_CLAMP_HANDOFF_LY;
var RULER_MAX_LY = 1e11;
var RULER_SPAN_DECADES_FROM_CLAMP = Math.log10(RULER_MAX_LY / RULER_MIN_LY);
var RULER_SPAN_DECADES_FROM_001_LY = Math.log10(RULER_MAX_LY / 0.01);

// src/astronomy/galaxyCatalog.ts
var PLANCK_H0_KM_S_MPC = PLANCK2018_H0_KM_S_MPC;
var PLANCK_OMEGA_M = PLANCK2018_OMEGA_M;
var PLANCK_OMEGA_LAMBDA = PLANCK2018_OMEGA_LAMBDA;
var PLANCK_OMEGA_R = PLANCK2018_OMEGA_R;
var SPEED_OF_LIGHT_KM_S = C_KM_S;
function computeLambdaCdmDistances(z, h0 = PLANCK_H0_KM_S_MPC, omegaM = PLANCK_OMEGA_M, omegaLambda = PLANCK_OMEGA_LAMBDA, omegaR = PLANCK_OMEGA_R) {
  const safeZ = Math.max(0, z);
  if (safeZ === 0) {
    return { comovingMpc: 0, lookbackGyr: 0, luminosityMpc: 0, angularDiameterMpc: 0, czKmS: 0 };
  }
  const comovingMpc = comovingGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  const lookback = lookbackGyr(safeZ, h0, omegaM, omegaLambda, omegaR);
  const luminosityMpc = luminosityGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  const angularDiameterMpc = angularDiameterGly(safeZ, h0, omegaM, omegaLambda, omegaR) / MPC_TO_GLY;
  return {
    comovingMpc,
    lookbackGyr: lookback,
    luminosityMpc,
    angularDiameterMpc,
    czKmS: SPEED_OF_LIGHT_KM_S * safeZ
  };
}
function galaxySphericalToGalacticMpc(raDeg, decDeg, distanceMpc) {
  const ra = raDeg * Math.PI / 180;
  const dec = decDeg * Math.PI / 180;
  const cosD = Math.cos(dec);
  const icrs = {
    x: cosD * Math.cos(ra),
    y: cosD * Math.sin(ra),
    z: Math.sin(dec)
  };
  const gal = icrsToGalactic(icrs);
  return {
    gxMpc: gal.x * distanceMpc,
    gyMpc: gal.y * distanceMpc,
    gzMpc: gal.z * distanceMpc
  };
}
function distanceModulusToMpc(mu) {
  return Math.pow(10, (mu - 25) / 5);
}
function parseVizieRTsvCatalog(tsv, catalog, hubbleConstant = PLANCK_H0_KM_S_MPC) {
  const lines = tsv.split(/\r?\n/);
  if (lines.length < 2) return [];
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l.startsWith("#")) continue;
    headerIdx = i;
    break;
  }
  if (headerIdx === -1) return [];
  const cols = lines[headerIdx].split("	").map((c) => c.trim().replace(/^"|"$/g, ""));
  const idxRa = cols.findIndex((c) => /^(raj2000|ra|radeg|_raj2000)$/i.test(c));
  const idxDec = cols.findIndex((c) => /^(dej2000|dec|dedeg|_dej2000)$/i.test(c));
  const idxCz = cols.findIndex((c) => /^(cz|vcmb|vel|vhel)$/i.test(c));
  const idxDm = cols.findIndex((c) => /^(dm|mod|mu)$/i.test(c));
  const idxName = cols.findIndex((c) => /^(id|name|pgc|tmass|2masx)$/i.test(c));
  if (idxRa === -1 || idxDec === -1) return [];
  const out = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const row = raw.split("	");
    const raDeg = Number(row[idxRa]);
    const decDeg = Number(row[idxDec]);
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg)) continue;
    const cz = idxCz >= 0 ? Number(row[idxCz]) : NaN;
    const dm = idxDm >= 0 ? Number(row[idxDm]) : NaN;
    let distMpc;
    if (catalog === "cf4" && Number.isFinite(dm) && dm > 10 && dm < 46) {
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
      kind: "galaxy"
    });
  }
  return out;
}
var RAW_LANDMARKS = [
  // Local Group & immediate dwarfs (0 – 1.5 Mpc)
  { id: "mw", name: "Milky Way", raDeg: 0, decDeg: 0, distanceMpc: 1e-3, weight: 1, kind: "galaxy" },
  { id: "lmc", name: "Large Magellanic Cloud", raDeg: 80.89, decDeg: -69.76, distanceMpc: 0.05, weight: 0.85, kind: "galaxy" },
  { id: "smc", name: "Small Magellanic Cloud", raDeg: 13.16, decDeg: -72.8, distanceMpc: 0.06, weight: 0.78, kind: "galaxy" },
  { id: "ngc6822", name: "Barnard Galaxy (NGC 6822)", raDeg: 296.23, decDeg: -14.8, distanceMpc: 0.5, weight: 0.62, kind: "galaxy" },
  { id: "ic1613", name: "IC 1613", raDeg: 16.2, decDeg: 2.13, distanceMpc: 0.73, weight: 0.58, kind: "galaxy" },
  { id: "m31", name: "Andromeda (M31)", raDeg: 10.6847, decDeg: 41.2687, distanceMpc: 0.77, weight: 1, kind: "galaxy" },
  { id: "m32", name: "M32", raDeg: 10.674, decDeg: 40.865, distanceMpc: 0.76, weight: 0.68, kind: "galaxy" },
  { id: "m110", name: "M110", raDeg: 10.092, decDeg: 41.685, distanceMpc: 0.82, weight: 0.68, kind: "galaxy" },
  { id: "m33", name: "Triangulum (M33)", raDeg: 23.4621, decDeg: 30.6602, distanceMpc: 0.85, weight: 0.86, kind: "galaxy" },
  { id: "ngc3109", name: "NGC 3109", raDeg: 150.78, decDeg: -26.16, distanceMpc: 1.33, weight: 0.56, kind: "galaxy" },
  // Local Sheet / M81 / Sculptor / Centaurus A groups (2 – 12 Mpc)
  { id: "ic342", name: "IC 342", raDeg: 56.7, decDeg: 68.1, distanceMpc: 3.3, weight: 0.74, kind: "galaxy" },
  { id: "ngc253", name: "Sculptor Galaxy (NGC 253)", raDeg: 11.888, decDeg: -25.288, distanceMpc: 3.5, weight: 0.82, kind: "galaxy" },
  { id: "m81", name: "Bode Galaxy (M81)", raDeg: 148.888, decDeg: 69.065, distanceMpc: 3.6, weight: 0.84, kind: "galaxy" },
  { id: "m82", name: "Cigar Galaxy (M82)", raDeg: 148.968, decDeg: 69.68, distanceMpc: 3.6, weight: 0.8, kind: "galaxy" },
  { id: "cen-a", name: "Centaurus A (NGC 5128)", raDeg: 201.365, decDeg: -43.019, distanceMpc: 3.8, weight: 0.85, kind: "galaxy" },
  { id: "m83", name: "Southern Pinwheel (M83)", raDeg: 204.254, decDeg: -29.866, distanceMpc: 4.6, weight: 0.82, kind: "galaxy" },
  { id: "m94", name: "Croc's Eye Galaxy (M94)", raDeg: 192.721, decDeg: 41.12, distanceMpc: 4.7, weight: 0.76, kind: "galaxy" },
  { id: "ngc2403", name: "NGC 2403", raDeg: 114.214, decDeg: 65.603, distanceMpc: 3.2, weight: 0.7, kind: "galaxy" },
  { id: "m101", name: "Pinwheel Galaxy (M101)", raDeg: 210.802, decDeg: 54.349, distanceMpc: 6.4, weight: 0.84, kind: "galaxy" },
  { id: "m64", name: "Black Eye Galaxy (M64)", raDeg: 194.182, decDeg: 21.683, distanceMpc: 5.3, weight: 0.74, kind: "galaxy" },
  { id: "m51", name: "Whirlpool Galaxy (M51)", raDeg: 202.47, decDeg: 47.195, distanceMpc: 8.6, weight: 0.88, kind: "galaxy" },
  { id: "m104", name: "Sombrero Galaxy (M104)", raDeg: 189.998, decDeg: -11.623, distanceMpc: 9.5, weight: 0.86, kind: "galaxy" },
  { id: "m106", name: "M106", raDeg: 184.74, decDeg: 47.304, distanceMpc: 7.6, weight: 0.78, kind: "galaxy" },
  { id: "m66", name: "Leo Triplet (M66)", raDeg: 170.063, decDeg: 12.992, distanceMpc: 10.2, weight: 0.76, kind: "galaxy" },
  { id: "ngc4565", name: "Needle Galaxy (NGC 4565)", raDeg: 189.087, decDeg: 25.988, distanceMpc: 11.9, weight: 0.78, kind: "galaxy" },
  // Virgo, Fornax, Ursa Major & Eridanus local supercluster volume (12 – 35 Mpc)
  { id: "m109", name: "M109 (Ursa Major)", raDeg: 179.4, decDeg: 53.375, distanceMpc: 18.6, weight: 0.75, kind: "galaxy" },
  { id: "m86", name: "M86 (Virgo)", raDeg: 186.549, decDeg: 12.946, distanceMpc: 16.2, weight: 0.82, kind: "galaxy" },
  { id: "m49", name: "M49 (Virgo B)", raDeg: 187.445, decDeg: 8, distanceMpc: 16.7, weight: 0.86, kind: "galaxy" },
  { id: "m60", name: "M60 (Virgo)", raDeg: 190.917, decDeg: 11.553, distanceMpc: 16.8, weight: 0.82, kind: "galaxy" },
  { id: "virgo", name: "Virgo Cluster (M87)", raDeg: 187.7059, decDeg: 12.3911, distanceMpc: 16.5, weight: 1, kind: "cluster" },
  { id: "m99", name: "M99 (Virgo)", raDeg: 184.707, decDeg: 14.416, distanceMpc: 15.8, weight: 0.74, kind: "galaxy" },
  { id: "fornax", name: "Fornax Cluster (NGC 1399)", raDeg: 54.62, decDeg: -35.45, distanceMpc: 19, weight: 0.9, kind: "cluster" },
  { id: "ngc1365", name: "Great Barred Spiral (NGC 1365)", raDeg: 53.402, decDeg: -36.14, distanceMpc: 18.1, weight: 0.78, kind: "galaxy" },
  { id: "ngc1407", name: "Eridanus Group (NGC 1407)", raDeg: 55.049, decDeg: -18.58, distanceMpc: 23, weight: 0.76, kind: "cluster" },
  { id: "ngc5846", name: "NGC 5846 Group", raDeg: 226.622, decDeg: 1.606, distanceMpc: 26, weight: 0.75, kind: "cluster" },
  { id: "dorado", name: "Dorado Group", raDeg: 64.93, decDeg: -55.8, distanceMpc: 19.5, weight: 0.72, kind: "cluster" },
  { id: "antlia", name: "Antlia Cluster (Abell S0636)", raDeg: 157.52, decDeg: -35.33, distanceMpc: 40.7, redshiftZ: 94e-4, weight: 0.84, kind: "cluster" },
  // Hydra-Centaurus, Great Attractor, Perseus-Pisces & Pavo-Indus (40 – 90 Mpc)
  { id: "centaurus", name: "Centaurus Cluster (Abell 3526)", raDeg: 192.2, decDeg: -41.31, distanceMpc: 48, redshiftZ: 0.0114, weight: 0.92, kind: "cluster" },
  { id: "hydra", name: "Hydra Cluster (Abell 1060)", raDeg: 159.17, decDeg: -27.53, distanceMpc: 54, redshiftZ: 0.0126, weight: 0.9, kind: "cluster" },
  { id: "pavo", name: "Pavo-Indus Supercluster", raDeg: 304.6, decDeg: -70.8, distanceMpc: 62, redshiftZ: 0.014, weight: 0.85, kind: "supercluster" },
  { id: "norma", name: "Norma Cluster (Great Attractor)", raDeg: 243.8, decDeg: -60.9, distanceMpc: 68, redshiftZ: 0.0157, weight: 0.98, kind: "supercluster" },
  { id: "pegasus", name: "Pegasus I Cluster", raDeg: 350.1, decDeg: 8.2, distanceMpc: 55, redshiftZ: 0.0129, weight: 0.78, kind: "cluster" },
  { id: "pisces", name: "Pisces Cluster", raDeg: 18.8, decDeg: 32.4, distanceMpc: 70, redshiftZ: 0.0167, weight: 0.86, kind: "cluster" },
  { id: "abell262", name: "Abell 262 (Perseus-Pisces)", raDeg: 28.2, decDeg: 36.15, distanceMpc: 68, redshiftZ: 0.0163, weight: 0.85, kind: "cluster" },
  { id: "perseus", name: "Perseus Cluster (Abell 426)", raDeg: 49.95, decDeg: 41.51, distanceMpc: 73, redshiftZ: 0.0179, weight: 0.95, kind: "cluster" },
  { id: "abell3571", name: "Abell 3571", raDeg: 206.87, decDeg: -32.87, distanceMpc: 170, redshiftZ: 0.0391, weight: 0.86, kind: "cluster" },
  { id: "abell194", name: "Abell 194", raDeg: 21.45, decDeg: -1.43, distanceMpc: 76, redshiftZ: 0.018, weight: 0.78, kind: "cluster" },
  { id: "abell539", name: "Abell 539", raDeg: 79.16, decDeg: 6.44, distanceMpc: 125, redshiftZ: 0.0285, weight: 0.82, kind: "cluster" },
  // Coma Wall, Leo, Ophiuchus, Hercules & Shapley Superclusters (90 – 250+ Mpc)
  { id: "leo", name: "Leo Cluster (Abell 1367)", raDeg: 176.12, decDeg: 19.84, distanceMpc: 94, redshiftZ: 0.022, weight: 0.92, kind: "cluster" },
  { id: "coma", name: "Coma Cluster (Abell 1656)", raDeg: 194.953, decDeg: 27.9807, distanceMpc: 99, redshiftZ: 0.0231, weight: 1, kind: "cluster" },
  { id: "ophiuchus", name: "Ophiuchus Supercluster", raDeg: 258.12, decDeg: -23.37, distanceMpc: 114, redshiftZ: 0.028, weight: 0.94, kind: "supercluster" },
  { id: "abell2199", name: "Abell 2199", raDeg: 247.16, decDeg: 39.55, distanceMpc: 132, redshiftZ: 0.0301, weight: 0.88, kind: "cluster" },
  { id: "hercules", name: "Hercules Supercluster (Abell 2151)", raDeg: 241.3, decDeg: 17.7, distanceMpc: 154, redshiftZ: 0.0366, weight: 0.92, kind: "supercluster" },
  { id: "abell1689", name: "Abell 1689", raDeg: 197.87, decDeg: -1.34, distanceMpc: 790, redshiftZ: 0.183, weight: 0.9, kind: "cluster" },
  { id: "shapley", name: "Shapley Supercluster (A3558)", raDeg: 202, decDeg: -31.5, distanceMpc: 200, redshiftZ: 0.048, weight: 1, kind: "supercluster" },
  { id: "columba", name: "Columba Supercluster", raDeg: 85, decDeg: -26, distanceMpc: 225, redshiftZ: 0.053, weight: 0.84, kind: "supercluster" },
  { id: "pisces-cetus", name: "Pisces-Cetus Supercluster", raDeg: 10.5, decDeg: -10, distanceMpc: 260, redshiftZ: 0.062, weight: 0.94, kind: "supercluster" },
  { id: "horologium", name: "Horologium-Reticulum Supercluster", raDeg: 50, decDeg: -50, distanceMpc: 280, redshiftZ: 0.067, weight: 0.96, kind: "supercluster" }
];
var LANDMARK_GALAXY_CATALOG = {
  source: "curated-landmark-snapshot",
  fetchedAtIso: "2026-01-01T00:00:00.000Z",
  hubbleConstant: PLANCK_H0_KM_S_MPC,
  galaxies: RAW_LANDMARKS.map((g) => {
    const lcdm = g.redshiftZ !== void 0 ? computeLambdaCdmDistances(g.redshiftZ) : null;
    const placementMpc = lcdm ? lcdm.comovingMpc : g.distanceMpc;
    return {
      id: g.id,
      name: g.name,
      raDeg: g.raDeg,
      decDeg: g.decDeg,
      distanceMpc: placementMpc,
      czKmS: lcdm ? lcdm.czKmS : g.distanceMpc * PLANCK_H0_KM_S_MPC,
      ...lcdm ? {
        redshiftZ: g.redshiftZ,
        comovingMpc: lcdm.comovingMpc,
        lookbackGyr: lcdm.lookbackGyr,
        luminosityMpc: lcdm.luminosityMpc,
        angularDiameterMpc: lcdm.angularDiameterMpc
      } : {},
      ...galaxySphericalToGalacticMpc(g.raDeg, g.decDeg, placementMpc),
      weight: g.weight,
      kind: g.kind
    };
  })
};

// src/astronomy/sbdbCatalog.ts
var HORIZONS_KEY_BY_DES = {
  "1": "ceres",
  "4": "vesta",
  "433": "eros",
  "99942": "apophis",
  "101955": "bennu",
  "162173": "ryugu",
  "65803": "didymos",
  "25143": "itokawa",
  "1p": "halley",
  "67p": "67p"
};
function resolveSbdbHorizonsKey(desOrName) {
  const clean = desOrName.trim().toLowerCase();
  const desToken = clean.split(/[\s/(]+/)[0];
  if (desToken && desToken in HORIZONS_KEY_BY_DES) {
    return HORIZONS_KEY_BY_DES[desToken];
  }
  if (clean.includes("apophis")) return "apophis";
  if (clean.includes("bennu")) return "bennu";
  if (clean.includes("vesta")) return "vesta";
  if (clean.includes("eros")) return "eros";
  if (clean.includes("ceres")) return "ceres";
  if (clean.includes("ryugu")) return "ryugu";
  if (clean.includes("didymos")) return "didymos";
  if (clean.includes("itokawa")) return "itokawa";
  if (clean.includes("halley")) return "halley";
  if (clean.includes("67p") || clean.includes("churyumov")) return "67p";
  return null;
}
function sanitizeSbdbQuery(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^a-zA-Z0-9\s\-/().]/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length < 1 || cleaned.length > 48) return null;
  return cleaned;
}
function numOrNull(raw) {
  if (raw === null || raw === void 0 || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
function findEntryValue(arr, name) {
  if (!Array.isArray(arr)) return null;
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (item && String(item.name) === name && item.value !== void 0 && item.value !== null) {
      return item.value;
    }
  }
  return null;
}
function parseSbdbObjectResponse(rawJson) {
  if (!rawJson || typeof rawJson !== "object") return null;
  const root = rawJson;
  const obj = root.object;
  if (!obj || !obj.des && !obj.fullname) return null;
  const des = String(obj.des || "").trim();
  const fullName = String(obj.fullname || des).trim();
  const shortName = String(obj.shortname || fullName).trim();
  const spkid = String(obj.spkid || des).trim();
  const orbitEls = root.orbit?.elements ?? [];
  const physArr = root.phys_par ?? [];
  const aAu = numOrNull(findEntryValue(orbitEls, "a"));
  const e = numOrNull(findEntryValue(orbitEls, "e"));
  const iDeg = numOrNull(findEntryValue(orbitEls, "i"));
  const qAu = numOrNull(findEntryValue(orbitEls, "q"));
  const adAu = numOrNull(findEntryValue(orbitEls, "ad"));
  const omDeg = numOrNull(findEntryValue(orbitEls, "om"));
  const wDeg = numOrNull(findEntryValue(orbitEls, "w"));
  const perDays = numOrNull(findEntryValue(orbitEls, "per"));
  const periodYr = perDays !== null ? Math.round(perDays / 365.25 * 1e3) / 1e3 : null;
  const rawSpecT = findEntryValue(physArr, "spec_T");
  const rawSpecB = findEntryValue(physArr, "spec_B");
  const spectralType = typeof rawSpecT === "string" && rawSpecT.trim() ? rawSpecT.trim() : typeof rawSpecB === "string" && rawSpecB.trim() ? rawSpecB.trim() : null;
  let nextCa = null;
  if (Array.isArray(root.ca_data) && root.ca_data.length > 0) {
    const todayIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const earthApproaches = root.ca_data.filter(
      (c) => (!c.body || String(c.body).toLowerCase() === "earth") && c.cd && numOrNull(c.dist) !== null
    );
    const futureCa = earthApproaches.find((c) => String(c.cd) >= todayIso) ?? earthApproaches[0];
    if (futureCa) {
      const distAu = numOrNull(futureCa.dist);
      if (distAu !== null) {
        nextCa = {
          dateUtc: String(futureCa.cd),
          body: String(futureCa.body || "Earth"),
          distAu,
          vRelKmS: numOrNull(futureCa.v_rel)
        };
      }
    }
  }
  const kindRaw = String(obj.kind || "").toLowerCase();
  const isComet = kindRaw.startsWith("c") || /^[0-9]*[pc]\//i.test(des);
  return {
    spkid,
    des,
    fullName,
    shortName,
    horizonsKey: resolveSbdbHorizonsKey(des) ?? resolveSbdbHorizonsKey(fullName),
    kind: isComet ? "comet" : "asteroid",
    neo: Boolean(obj.neo),
    pha: Boolean(obj.pha),
    orbitClass: String(obj.orbit_class?.name || (isComet ? "Periodic Comet" : "Small Body")),
    epochJd: numOrNull(root.orbit?.epoch),
    moidAu: numOrNull(root.orbit?.moid),
    elements: {
      aAu,
      e,
      iDeg,
      qAu,
      adAu,
      omDeg,
      wDeg,
      periodYr
    },
    physical: {
      diameterKm: numOrNull(findEntryValue(physArr, "diameter")),
      albedo: numOrNull(findEntryValue(physArr, "albedo")),
      absMagH: numOrNull(findEntryValue(physArr, "H")),
      rotPeriodHr: numOrNull(findEntryValue(physArr, "rot_per")),
      spectralType
    },
    nextCloseApproach: nextCa,
    source: "sbdb-live"
  };
}
var SBDB_NOTABLE_QUERIES = [
  "99942",
  // Apophis
  "101955",
  // Bennu
  "162173",
  // Ryugu
  "65803",
  // Didymos
  "433",
  // Eros
  "4",
  // Vesta
  "25143",
  // Itokawa
  "1P",
  // Halley
  "67P"
  // Churyumov-Gerasimenko
];
var FALLBACK_SBDB_NOTABLE = [
  {
    spkid: "2099942",
    des: "99942",
    fullName: "99942 Apophis (2004 MN4)",
    shortName: "99942 Apophis",
    horizonsKey: "apophis",
    kind: "asteroid",
    neo: true,
    pha: true,
    orbitClass: "Aten",
    epochJd: 24606005e-1,
    moidAu: 253e-6,
    elements: { aAu: 0.9224, e: 0.1912, iDeg: 3.341, qAu: 0.7461, adAu: 1.0987, omDeg: 204.45, wDeg: 126.4, periodYr: 0.89 },
    physical: { diameterKm: 0.37, albedo: 0.3, absMagH: 19.09, rotPeriodHr: 30.56, spectralType: "Sq" },
    nextCloseApproach: { dateUtc: "2029-Apr-13", body: "Earth", distAu: 254e-6, vRelKmS: 7.42 },
    source: "reference-catalog"
  },
  {
    spkid: "2101955",
    des: "101955",
    fullName: "101955 Bennu (1999 RQ36)",
    shortName: "101955 Bennu",
    horizonsKey: "bennu",
    kind: "asteroid",
    neo: true,
    pha: true,
    orbitClass: "Apollo",
    epochJd: 24606005e-1,
    moidAu: 319e-5,
    elements: { aAu: 1.1264, e: 0.2037, iDeg: 6.035, qAu: 0.8969, adAu: 1.3559, omDeg: 2.06, wDeg: 66.22, periodYr: 1.2 },
    physical: { diameterKm: 0.49, albedo: 0.044, absMagH: 20.63, rotPeriodHr: 4.296, spectralType: "B" },
    nextCloseApproach: { dateUtc: "2060-Sep-23", body: "Earth", distAu: 501e-5, vRelKmS: 6.05 },
    source: "reference-catalog"
  },
  {
    spkid: "2162173",
    des: "162173",
    fullName: "162173 Ryugu (1999 JU3)",
    shortName: "162173 Ryugu",
    horizonsKey: "ryugu",
    kind: "asteroid",
    neo: true,
    pha: true,
    orbitClass: "Apollo",
    epochJd: 24606005e-1,
    moidAu: 64e-5,
    elements: { aAu: 1.1896, e: 0.1903, iDeg: 5.884, qAu: 0.9633, adAu: 1.4159, omDeg: 251.62, wDeg: 211.43, periodYr: 1.3 },
    physical: { diameterKm: 0.896, albedo: 0.045, absMagH: 19.25, rotPeriodHr: 7.633, spectralType: "Cg" },
    nextCloseApproach: { dateUtc: "2076-Dec-05", body: "Earth", distAu: 91e-4, vRelKmS: 5.81 },
    source: "reference-catalog"
  },
  {
    spkid: "2065803",
    des: "65803",
    fullName: "65803 Didymos (1996 GT)",
    shortName: "65803 Didymos",
    horizonsKey: "didymos",
    kind: "asteroid",
    neo: true,
    pha: true,
    orbitClass: "Apollo",
    epochJd: 24606005e-1,
    moidAu: 0.0402,
    elements: { aAu: 1.6442, e: 0.3838, iDeg: 3.408, qAu: 1.0131, adAu: 2.2753, omDeg: 73.21, wDeg: 319.32, periodYr: 2.11 },
    physical: { diameterKm: 0.78, albedo: 0.15, absMagH: 18.16, rotPeriodHr: 2.26, spectralType: "S" },
    nextCloseApproach: { dateUtc: "2123-Nov-04", body: "Earth", distAu: 0.0394, vRelKmS: 6.18 },
    source: "reference-catalog"
  },
  {
    spkid: "2000433",
    des: "433",
    fullName: "433 Eros (A898 PA)",
    shortName: "433 Eros",
    horizonsKey: "eros",
    kind: "asteroid",
    neo: true,
    pha: false,
    orbitClass: "Amor",
    epochJd: 24606005e-1,
    moidAu: 0.1489,
    elements: { aAu: 1.4583, e: 0.2227, iDeg: 10.828, qAu: 1.1335, adAu: 1.783, omDeg: 304.3, wDeg: 178.82, periodYr: 1.76 },
    physical: { diameterKm: 16.84, albedo: 0.25, absMagH: 10.31, rotPeriodHr: 5.27, spectralType: "S" },
    nextCloseApproach: { dateUtc: "2056-Jan-23", body: "Earth", distAu: 0.1497, vRelKmS: 6.32 },
    source: "reference-catalog"
  },
  {
    spkid: "2000004",
    des: "4",
    fullName: "4 Vesta (A807 FA)",
    shortName: "4 Vesta",
    horizonsKey: "vesta",
    kind: "asteroid",
    neo: false,
    pha: false,
    orbitClass: "Main-belt Asteroid",
    epochJd: 24606005e-1,
    moidAu: 1.139,
    elements: { aAu: 2.3618, e: 0.0887, iDeg: 7.142, qAu: 2.1523, adAu: 2.5713, omDeg: 103.85, wDeg: 151.2, periodYr: 3.63 },
    physical: { diameterKm: 525.4, albedo: 0.4228, absMagH: 3.22, rotPeriodHr: 5.342, spectralType: "V" },
    nextCloseApproach: null,
    source: "reference-catalog"
  },
  {
    spkid: "2025143",
    des: "25143",
    fullName: "25143 Itokawa (1998 SF36)",
    shortName: "25143 Itokawa",
    horizonsKey: "itokawa",
    kind: "asteroid",
    neo: true,
    pha: true,
    orbitClass: "Apollo",
    epochJd: 24606005e-1,
    moidAu: 0.0131,
    elements: { aAu: 1.3241, e: 0.2802, iDeg: 1.621, qAu: 0.9531, adAu: 1.6951, omDeg: 69.08, wDeg: 162.81, periodYr: 1.52 },
    physical: { diameterKm: 0.33, albedo: 0.27, absMagH: 19.26, rotPeriodHr: 12.132, spectralType: "S(IV)" },
    nextCloseApproach: null,
    source: "reference-catalog"
  },
  {
    spkid: "1000036",
    des: "1P",
    fullName: "1P/Halley",
    shortName: "1P/Halley",
    horizonsKey: "halley",
    kind: "comet",
    neo: false,
    pha: false,
    orbitClass: "Halley-type Comet",
    epochJd: 24494005e-1,
    moidAu: 0.0638,
    elements: { aAu: 17.834, e: 0.9671, iDeg: 162.26, qAu: 0.586, adAu: 35.082, omDeg: 58.42, wDeg: 111.33, periodYr: 75.32 },
    physical: { diameterKm: 11, albedo: 0.04, absMagH: 5.5, rotPeriodHr: 52.8, spectralType: null },
    nextCloseApproach: { dateUtc: "2061-Jul-29", body: "Earth", distAu: 0.43, vRelKmS: 54.6 },
    source: "reference-catalog"
  },
  {
    spkid: "1000012",
    des: "67P",
    fullName: "67P/Churyumov-Gerasimenko",
    shortName: "67P/C-G",
    horizonsKey: "67p",
    kind: "comet",
    neo: false,
    pha: false,
    orbitClass: "Jupiter-family Comet",
    epochJd: 24606005e-1,
    moidAu: 0.244,
    elements: { aAu: 3.457, e: 0.6498, iDeg: 3.872, qAu: 1.211, adAu: 5.703, omDeg: 36.33, wDeg: 22.14, periodYr: 6.43 },
    physical: { diameterKm: 3.4, albedo: 0.06, absMagH: 15.35, rotPeriodHr: 12.404, spectralType: null },
    nextCloseApproach: null,
    source: "reference-catalog"
  }
];

// server/apiCore.ts
var USER_AGENT = "Helios-3D-Astronomy-Explorer/1.0 (https://lucifer-solar.vercel.app)";
var AU_KM2 = 1495978707e-1;
var SECONDS_PER_DAY = 86400;
var NASA_MEDIA_HOSTS = ["images-assets.nasa.gov"];
var APOD_ALLOWED_HOSTS = ["apod.nasa.gov", "nasa.gov", "img.youtube.com", "i.vimeocdn.com"];
var EXO_FILTERS = /* @__PURE__ */ new Set(["all", "habitable", "lava", "ocean", "ice", "gas", "nearest", "rocky", "nearby", "hot"]);
var MAX_INSTANCE_CACHE_BYTES = 32 * 1024 * 1024;
var MAX_UPSTREAM_RESPONSE_BYTES = 8 * 1024 * 1024;
var unifiedCache = /* @__PURE__ */ new Map();
var totalCacheBytes = 0;
var REFRESH_COOLDOWN_MS = 15e3;
var lastRefreshByKey = /* @__PURE__ */ new Map();
var RATE_LIMIT_WINDOW_MS = 6e4;
var GENERAL_RATE_LIMIT_MAX = 120;
var TREK_RATE_LIMIT_MAX = 600;
var ipHits = /* @__PURE__ */ new Map();
function getNasaApiKey() {
  const envKey = (process.env.NASA_API_KEY || "").trim();
  return envKey.length > 0 ? envKey : "DEMO_KEY";
}
function isSafeHttpsUrl(raw, allowedHosts) {
  if (typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some((h) => host === h || host.endsWith(`.${h}`)) ? parsed.toString() : null;
  } catch {
    return null;
  }
}
function parseJsonPreservingBigInts(raw) {
  const safe = raw.replace(/([\[,:\s])(-?\d{16,})(?=[,\s\]}])/g, '$1"$2"');
  return JSON.parse(safe);
}
function parseHorizonsVectors(resultText) {
  const startIdx = resultText.indexOf("$$SOE");
  const endIdx = resultText.indexOf("$$EOE");
  if (startIdx < 0 || endIdx <= startIdx) return null;
  const block = resultText.slice(startIdx + 5, endIdx).trim();
  const lines = block.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) return null;
  const trailSamplesAu = [];
  let primary = null;
  for (const line of lines) {
    const cols = line.split(",").map((c) => c.trim());
    if (cols.length < 8) continue;
    const [xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay] = cols.slice(2, 8).map(Number);
    if (![xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay].every(Number.isFinite)) continue;
    trailSamplesAu.push([xAU, yAU, zAU]);
    if (!primary) {
      primary = { epochUtc: cols[1] || "", xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay };
    }
  }
  if (!primary) return null;
  const distanceAU = Math.hypot(primary.xAU, primary.yAU, primary.zAU);
  const speedAuDay = Math.hypot(primary.vxAuDay, primary.vyAuDay, primary.vzAuDay);
  return {
    ...primary,
    distanceAU,
    distanceKm: distanceAU * AU_KM2,
    speedKmS: speedAuDay * AU_KM2 / SECONDS_PER_DAY,
    trailSamplesAu: trailSamplesAu.slice(0, 28)
  };
}
function normalizeExoRow(r) {
  if (!r.pl_name || !r.hostname) return null;
  const distPc = Number(r.sy_dist);
  const radiusEarth = Number(r.pl_rade);
  const eqTempK = Number(r.pl_eqt);
  if (!Number.isFinite(distPc) || !Number.isFinite(radiusEarth) || !Number.isFinite(eqTempK)) {
    return null;
  }
  const massRaw = Number(r.pl_bmasse);
  const estMass = Number.isFinite(massRaw) && massRaw > 0 ? massRaw : Math.pow(radiusEarth, radiusEarth < 1.6 ? 3.2 : 2.1);
  const starTempRaw = Number(r.st_teff);
  const starRadRaw = Number(r.st_rad);
  const orbPerRaw = Number(r.pl_orbper);
  const smaxRaw = Number(r.pl_orbsmax);
  const insolRaw = Number(r.pl_insol);
  return {
    name: String(r.pl_name).trim(),
    hostStar: String(r.hostname).trim(),
    distanceLy: Math.round(distPc * 3.26156 * 100) / 100,
    radiusEarth: Math.round(radiusEarth * 100) / 100,
    massEarth: Math.round(estMass * 100) / 100,
    orbitalPeriodDays: Number.isFinite(orbPerRaw) && orbPerRaw > 0 ? Math.round(orbPerRaw * 1e3) / 1e3 : 30,
    semiMajorAxisAu: Number.isFinite(smaxRaw) && smaxRaw > 0 ? Math.round(smaxRaw * 1e4) / 1e4 : 0.15,
    eqTempK: Math.round(eqTempK),
    insolationFlux: Number.isFinite(insolRaw) && insolRaw > 0 ? Math.round(insolRaw * 100) / 100 : Math.max(0.01, Math.round(Math.pow(eqTempK / 255, 4) * 100) / 100),
    starTempK: Number.isFinite(starTempRaw) && starTempRaw > 1e3 ? Math.round(starTempRaw) : 4800,
    starRadiusSolar: Number.isFinite(starRadRaw) && starRadRaw > 0.05 ? Math.round(starRadRaw * 1e3) / 1e3 : 0.75,
    spectralType: typeof r.st_spectype === "string" && r.st_spectype.trim() ? r.st_spectype.trim() : "Main Seq",
    discoveryYear: Number.isFinite(Number(r.disc_year)) ? Number(r.disc_year) : 2020,
    discoveryMethod: typeof r.discoverymethod === "string" && r.discoverymethod.trim() ? r.discoverymethod.trim() : "Transit",
    discoveryFacility: typeof r.disc_facility === "string" && r.disc_facility.trim() ? r.disc_facility.trim() : "NASA Exoplanet Archive"
  };
}
function filterFallbackExoplanets(filter, q, limit) {
  const ql = q.toLowerCase();
  return FALLBACK_EXOPLANETS.filter((p) => {
    if (ql && !p.name.toLowerCase().includes(ql) && !p.hostStar.toLowerCase().includes(ql)) return false;
    if (filter === "habitable") return p.eqTempK >= 180 && p.eqTempK <= 320 && p.radiusEarth <= 2.2;
    if (filter === "rocky") return p.radiusEarth <= 1.8;
    if (filter === "nearby") return p.distanceLy <= 100;
    if (filter === "hot") return p.eqTempK >= 1e3;
    if (filter === "lava") return p.eqTempK >= 1100 && p.radiusEarth <= 3;
    if (filter === "ocean") return p.eqTempK >= 220 && p.eqTempK <= 380 && p.radiusEarth >= 1.5 && p.radiusEarth <= 3.5;
    if (filter === "ice") return p.eqTempK < 195 && p.radiusEarth <= 3.5;
    if (filter === "gas") return p.radiusEarth > 3.5;
    return true;
  }).sort((a, b) => filter === "nearest" || filter === "nearby" ? a.distanceLy - b.distanceLy : 0).slice(0, limit);
}
function validateTrekTileCoords(spec, z, row, col) {
  if (!Number.isInteger(z) || !Number.isInteger(row) || !Number.isInteger(col)) return false;
  if (z < 0 || z > spec.maxZoom) return false;
  const rows = 1 << z;
  const cols = rows * 2;
  return row >= 0 && row < rows && col >= 0 && col < cols;
}
function deleteCacheEntry(cacheKey) {
  const existing = unifiedCache.get(cacheKey);
  if (!existing) return;
  unifiedCache.delete(cacheKey);
  totalCacheBytes = Math.max(0, totalCacheBytes - existing.bytes);
}
function putCacheEntry(cacheKey, entry) {
  deleteCacheEntry(cacheKey);
  if (entry.bytes <= 0 || entry.bytes > MAX_UPSTREAM_RESPONSE_BYTES) {
    return;
  }
  while (totalCacheBytes + entry.bytes > MAX_INSTANCE_CACHE_BYTES && unifiedCache.size > 0) {
    const oldestKey = unifiedCache.keys().next().value;
    if (!oldestKey) break;
    deleteCacheEntry(oldestKey);
  }
  if (totalCacheBytes + entry.bytes <= MAX_INSTANCE_CACHE_BYTES) {
    unifiedCache.set(cacheKey, entry);
    totalCacheBytes += entry.bytes;
  }
}
function getCached(key, allowBypass) {
  const cacheKey = `json:${key}`;
  const entry = unifiedCache.get(cacheKey);
  if (!entry || entry.kind !== "json") return null;
  if (Date.now() > entry.expiresAt) {
    deleteCacheEntry(cacheKey);
    return null;
  }
  if (allowBypass) {
    const last = lastRefreshByKey.get(key) ?? 0;
    if (Date.now() - last >= REFRESH_COOLDOWN_MS) {
      lastRefreshByKey.set(key, Date.now());
      return null;
    }
  }
  unifiedCache.delete(cacheKey);
  unifiedCache.set(cacheKey, entry);
  return entry.value;
}
function setCached(key, value, ttlMs) {
  const cacheKey = `json:${key}`;
  let bytes = 0;
  try {
    bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
  } catch {
    return;
  }
  putCacheEntry(cacheKey, {
    kind: "json",
    value,
    expiresAt: Date.now() + ttlMs,
    bytes
  });
}
function getCachedBinary(pool, key) {
  const cacheKey = `${pool}:${key}`;
  const entry = unifiedCache.get(cacheKey);
  if (!entry || entry.kind !== "binary") return null;
  if (Date.now() > entry.expiresAt) {
    deleteCacheEntry(cacheKey);
    return null;
  }
  unifiedCache.delete(cacheKey);
  unifiedCache.set(cacheKey, entry);
  return { buf: entry.buf, mime: entry.mime };
}
function setCachedBinary(pool, key, buf, mime, ttlMs = 864e5) {
  putCacheEntry(`${pool}:${key}`, {
    kind: "binary",
    buf,
    mime,
    expiresAt: Date.now() + ttlMs,
    bytes: buf.byteLength
  });
}
function checkRateLimit(req, bucketType) {
  const fwd = req.headers["x-forwarded-for"];
  const ip = (typeof fwd === "string" ? fwd.split(",")[0]?.trim() : Array.isArray(fwd) ? fwd[0]?.trim() : "") || req.socket?.remoteAddress || "unknown";
  const key = `${bucketType}:${ip}`;
  const maxHits = bucketType === "trek" ? TREK_RATE_LIMIT_MAX : GENERAL_RATE_LIMIT_MAX;
  const now = Date.now();
  const entry = ipHits.get(key);
  if (!entry || now >= entry.resetAt) {
    if (ipHits.size > 4e3) ipHits.clear();
    ipHits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0, remaining: maxHits - 1 };
  }
  entry.count += 1;
  if (entry.count > maxHits) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1e3)),
      remaining: 0
    };
  }
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxHits - entry.count) };
}
function sendJson(res, status, body, cacheControl) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.end(JSON.stringify(body));
}
function buildCacheHeader(bypass, sMaxAgeSec, staleSec = sMaxAgeSec * 2) {
  if (bypass) return "no-store, max-age=0";
  return `public, s-maxage=${sMaxAgeSec}, stale-while-revalidate=${staleSec}`;
}
var UpstreamPayloadTooLargeError = class extends Error {
  constructor(bytes) {
    super(`Upstream response exceeded ${MAX_UPSTREAM_RESPONSE_BYTES} byte limit (${bytes})`);
    this.name = "UpstreamPayloadTooLargeError";
  }
};
async function readResponseBufferBounded(res, controller, maxBytes = MAX_UPSTREAM_RESPONSE_BYTES) {
  const rawContentLen = res.headers?.get?.("content-length");
  if (rawContentLen) {
    const declared = Number(rawContentLen);
    if (Number.isFinite(declared) && declared > maxBytes) {
      controller.abort();
      try {
        await res.body?.cancel();
      } catch {
      }
      throw new UpstreamPayloadTooLargeError(declared);
    }
  }
  const body = res.body;
  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          controller.abort();
          try {
            await reader.cancel();
          } catch {
          }
          throw new UpstreamPayloadTooLargeError(total);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new UpstreamPayloadTooLargeError(ab.byteLength);
  }
  return Buffer.from(ab);
}
async function fetchUpstreamWithTimeoutAndLimit(url, fetchImpl, init = {}, timeoutMs = 8e3, maxBytes = MAX_UPSTREAM_RESPONSE_BYTES) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: controller.signal
    });
    if (!res.ok) {
      try {
        await res.body?.cancel();
      } catch {
      }
      return { ok: false, status: res.status, buf: Buffer.alloc(0), tooLarge: false };
    }
    const buf = await readResponseBufferBounded(res, controller, maxBytes);
    return { ok: true, status: res.status, buf, tooLarge: false };
  } catch (err) {
    if (err instanceof UpstreamPayloadTooLargeError) {
      return { ok: false, status: 502, buf: Buffer.alloc(0), tooLarge: true };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function fetchJsonWithTimeout(url, fetchImpl, timeoutMs = 8e3) {
  const upstream = await fetchUpstreamWithTimeoutAndLimit(
    url,
    fetchImpl,
    { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } },
    timeoutMs
  );
  let data = null;
  if (upstream.ok && upstream.buf.byteLength > 0) {
    try {
      data = JSON.parse(upstream.buf.toString("utf8"));
    } catch {
      data = null;
    }
  }
  return { ok: upstream.ok, status: upstream.status, data };
}
function safeParseRequestUrl(req) {
  try {
    const rawReqUrl = req.originalUrl || req.url || "/";
    const rawHost = Array.isArray(req.headers?.host) ? req.headers.host[0] : req.headers?.host;
    const sanitizedHost = typeof rawHost === "string" && /^[a-zA-Z0-9.\-:\[\]]+$/.test(rawHost.trim()) ? rawHost.trim() : "localhost";
    return new URL(rawReqUrl, `https://${sanitizedHost}`);
  } catch {
    return null;
  }
}
async function handleApiRequest(req, res, ctx = { runtime: "express", wsAvailable: false }) {
  try {
    await handleApiRequestInner(req, res, ctx);
  } catch (err) {
    const errId = `api-${Date.now().toString(36)}`;
    console.error(`[${errId}] handleApiRequest failed:`, err instanceof Error ? err.message : "unknown");
    if (!res.headersSent && !res.writableEnded) {
      sendJson(
        res,
        500,
        { error: "Internal server error.", errorId: errId },
        "no-store, max-age=0"
      );
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
async function handleApiRequestInner(req, res, ctx) {
  const fetchImpl = ctx.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    sendJson(res, 500, { error: "Upstream fetch unavailable in runtime." }, "no-store, max-age=0");
    return;
  }
  const url = safeParseRequestUrl(req);
  if (!url) {
    sendJson(res, 400, { error: "Malformed request URL or Host header." }, "no-store, max-age=0");
    return;
  }
  const rewrittenPath = url.searchParams.get("__path");
  const rawPathname = rewrittenPath !== null && (url.pathname === "/api" || url.pathname === "/api/" || url.pathname === "/api/index") ? `/api/${rewrittenPath.replace(/^\/+/, "")}` : url.pathname;
  const pathname = rawPathname.replace(/\/+$/, "");
  const bypass = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";
  if (pathname === "/api/health") {
    const stats = ctx.wsStats ? ctx.wsStats() : null;
    sendJson(
      res,
      200,
      {
        ok: true,
        runtime: ctx.runtime,
        wsAvailable: ctx.wsAvailable,
        wsPath: ctx.wsAvailable ? "/ws/rooms" : null,
        nasaApiKeyConfigured: Boolean((process.env.NASA_API_KEY || "").trim()),
        ...stats ? { wsStats: stats } : {}
      },
      "no-store, max-age=0"
    );
    return;
  }
  const isTileRoute = pathname.startsWith("/api/trek/tile/") || pathname.startsWith("/api/hips/");
  const rl = checkRateLimit(req, isTileRoute ? "trek" : "general");
  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    sendJson(res, 429, { error: "Rate limit exceeded. Please retry shortly." }, "no-store, max-age=0");
    return;
  }
  if (pathname === "/api/nasa/neos") {
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const key = `neos:${today}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 1800, 3600));
      return;
    }
    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const { ok, status, data } = await fetchJsonWithTimeout(
        `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${apiKey}`,
        fetchImpl
      );
      if (!ok || !data || typeof data !== "object") {
        sendJson(
          res,
          200,
          {
            source: "offline",
            date: today,
            fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
            message: status === 429 ? "NASA API rate limit reached \u2014 showing verified NASA CNEOS reference catalog." : "NASA NeoWs live feed unavailable \u2014 showing verified NASA CNEOS reference catalog.",
            neos: FALLBACK_NEOS
          },
          "no-store, max-age=0"
        );
        return;
      }
      const rawMap = data.near_earth_objects || {};
      const dayList = Array.isArray(rawMap[today]) ? rawMap[today] : Object.values(rawMap)[0] || [];
      const neos = dayList.slice(0, 20).map((item) => {
        const obj = item;
        const est = obj.estimated_diameter?.meters;
        const approaches = Array.isArray(obj.close_approach_data) ? obj.close_approach_data : [];
        const first = approaches[0] || {};
        const miss = first.miss_distance || {};
        const vel = first.relative_velocity || {};
        return {
          id: String(obj.id || ""),
          name: String(obj.name || "Unnamed NEO").replace(/[()]/g, "").trim(),
          hazardous: Boolean(obj.is_potentially_hazardous_asteroid),
          diameterMinM: Math.round(Number(est?.estimated_diameter_min || 0)),
          diameterMaxM: Math.round(Number(est?.estimated_diameter_max || 0)),
          missLunar: Number(Number(miss.lunar || 0).toFixed(2)),
          missKm: Math.round(Number(miss.kilometers || 0)),
          velocityKmS: Number(Number(vel.kilometers_per_second || 0).toFixed(2)),
          approachTime: String(first.close_approach_date_full || today)
        };
      });
      neos.sort((a, b) => a.missLunar - b.missLunar);
      const payload = {
        source: "live",
        date: today,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        neos
      };
      setCached(key, payload, 45 * 60 * 1e3);
      sendJson(res, 200, payload, buildCacheHeader(bypass, 1800, 3600));
      return;
    } catch {
      sendJson(
        res,
        200,
        {
          source: "offline",
          date: today,
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          message: "NASA NeoWs live feed unavailable \u2014 showing verified NASA CNEOS reference catalog.",
          neos: FALLBACK_NEOS
        },
        "no-store, max-age=0"
      );
      return;
    }
  }
  if (pathname === "/api/nasa/apod") {
    const key = "apod:latest";
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 3600, 7200));
      return;
    }
    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const { ok, status, data } = await fetchJsonWithTimeout(
        `https://api.nasa.gov/planetary/apod?api_key=${apiKey}&thumbs=true`,
        fetchImpl
      );
      if (ok && data && typeof data === "object") {
        const d = data;
        const imageUrl = d.media_type === "image" ? isSafeHttpsUrl(d.url, APOD_ALLOWED_HOSTS) : isSafeHttpsUrl(d.thumbnail_url, APOD_ALLOWED_HOSTS);
        const payload = {
          source: "live",
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          apod: {
            date: String(d.date || ""),
            title: String(d.title || "Astronomy Picture of the Day"),
            explanation: String(d.explanation || ""),
            mediaType: String(d.media_type || "image"),
            imageUrl,
            copyright: typeof d.copyright === "string" ? d.copyright.trim() : "Public Domain / NASA"
          }
        };
        setCached(key, payload, 60 * 60 * 1e3);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }
      try {
        const libResp = await fetchJsonWithTimeout(
          "https://images-api.nasa.gov/search?q=Carina+Nebula+Hubble+mystic+mountain&media_type=image&page_size=2",
          fetchImpl,
          7e3
        );
        const libItems = libResp.data?.collection?.items;
        const first = Array.isArray(libItems) ? libItems[0] : null;
        const meta = first?.data?.[0];
        const rawHref = first?.links?.find((l) => l.rel === "preview" && l.href)?.href ?? null;
        const liveImg = rawHref ? isSafeHttpsUrl(rawHref.replace(/^http:\/\//i, "https://"), NASA_MEDIA_HOSTS) : null;
        if (meta?.title && liveImg) {
          const payload = {
            source: "live",
            fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
            message: status === 429 ? "NASA APOD rate-limited \u2014 displaying live NASA Image Library observation." : void 0,
            apod: {
              date: String(meta.date_created || "").slice(0, 10) || "NASA Archive",
              title: String(meta.title).trim(),
              explanation: String(meta.description || "").replace(/<[^>]*>/g, "").trim().slice(0, 520),
              mediaType: "image",
              imageUrl: liveImg,
              copyright: String(meta.secondary_creator || `Public Domain / NASA ${meta.center || "STScI"}`)
            }
          };
          setCached(key, payload, 60 * 60 * 1e3);
          sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
          return;
        }
      } catch {
      }
      sendJson(
        res,
        200,
        {
          source: "offline",
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          message: status === 429 ? "NASA API rate limit reached \u2014 displaying verified NASA SDO photosphere reference." : "NASA APOD live feed unavailable \u2014 displaying verified NASA SDO photosphere reference.",
          apod: {
            date: "Reference Archive",
            title: "Solar Photosphere Granulation & Active Regions (NASA SDO)",
            explanation: "High-resolution equirectangular observation of the Sun\u2019s convective photosphere captured by NASA\u2019s Solar Dynamics Observatory. Millions of boiling plasma granules continuously transport thermal energy from the solar interior into the chromosphere and corona.",
            mediaType: "image",
            imageUrl: "/textures/sun.jpg",
            copyright: "Public Domain / NASA SDO"
          }
        },
        "no-store, max-age=0"
      );
      return;
    } catch {
      sendJson(
        res,
        200,
        {
          source: "offline",
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          message: "NASA APOD live feed unavailable \u2014 displaying verified NASA SDO photosphere reference.",
          apod: {
            date: "Reference Archive",
            title: "Solar Photosphere Granulation & Active Regions (NASA SDO)",
            explanation: "High-resolution equirectangular observation of the Sun\u2019s convective photosphere captured by NASA\u2019s Solar Dynamics Observatory.",
            mediaType: "image",
            imageUrl: "/textures/sun.jpg",
            copyright: "Public Domain / NASA SDO"
          }
        },
        "no-store, max-age=0"
      );
      return;
    }
  }
  if (pathname === "/api/nasa/epic") {
    const key = "epic:natural";
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 3600, 7200));
      return;
    }
    try {
      const { ok, data } = await fetchJsonWithTimeout("https://epic.gsfc.nasa.gov/api/natural", fetchImpl);
      if (ok && Array.isArray(data) && data.length > 0) {
        const latest = data[data.length - 1];
        const rawDate = String(latest.date || "");
        const imageName = String(latest.image || "").replace(/[^a-zA-Z0-9_-]/g, "");
        const dateMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const imageUrl = dateMatch && imageName ? `https://epic.gsfc.nasa.gov/archive/natural/${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}/jpg/${imageName}.jpg` : null;
        const coords = latest.centroid_coordinates || {};
        const payload = {
          source: "live",
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          epic: {
            date: rawDate,
            caption: String(latest.caption || "DSCOVR EPIC Earth observation from Sun\u2013Earth L1"),
            imageUrl,
            lat: Number(Number(coords.lat || 0).toFixed(2)),
            lon: Number(Number(coords.lon || 0).toFixed(2))
          }
        };
        setCached(key, payload, 60 * 60 * 1e3);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }
    } catch {
    }
    sendJson(
      res,
      200,
      {
        source: "offline",
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        message: "DSCOVR EPIC live feed unavailable \u2014 showing NASA Visible Earth reference composite.",
        epic: {
          date: "Reference Observation",
          caption: "NASA Visible Earth / DSCOVR L1 reference sunlit Earth composite (1.5 million km sunward).",
          imageUrl: "/textures/earth_daymap.jpg",
          lat: 12.4,
          lon: -42.8
        }
      },
      "no-store, max-age=0"
    );
    return;
  }
  if (pathname === "/api/jpl/horizons") {
    const missionParam = (url.searchParams.get("mission") || "voyager1").toLowerCase();
    const includeArc = url.searchParams.get("arc") === "1";
    const targets = missionParam === "all" ? Object.keys(HORIZONS_MISSION_ALLOWLIST) : missionParam in HORIZONS_MISSION_ALLOWLIST ? [missionParam] : null;
    if (!targets) {
      sendJson(res, 400, { error: "Unknown mission identifier." }, "no-store, max-age=0");
      return;
    }
    const now = /* @__PURE__ */ new Date();
    const results = {};
    let liveCount = 0;
    await Promise.all(
      targets.map(async (id) => {
        const cacheKey = `horizons:${id}:${includeArc ? "arc" : "pt"}`;
        const hit = getCached(cacheKey, bypass);
        if (hit) {
          results[id] = hit;
          if (hit.source === "live") liveCount++;
          return;
        }
        const spec = HORIZONS_MISSION_ALLOWLIST[id];
        const baseDate = spec.endIso ? /* @__PURE__ */ new Date(`${spec.endIso}:00Z`) : now;
        const startDate = includeArc ? new Date(baseDate.getTime() - spec.arcDays * 864e5 * 0.5) : baseDate;
        const stopDate = includeArc ? new Date(
          Math.min(
            spec.endIso ? baseDate.getTime() : Infinity,
            baseDate.getTime() + spec.arcDays * 864e5 * 0.5
          )
        ) : new Date(baseDate.getTime() + 60 * 60 * 1e3);
        const startIso = startDate.toISOString().slice(0, 16);
        const stopIso = stopDate.toISOString().slice(0, 16);
        const qs = new URLSearchParams({
          format: "json",
          COMMAND: `'${spec.command}'`,
          EPHEM_TYPE: "VECTORS",
          CENTER: `'${spec.center}'`,
          START_TIME: `'${startIso}'`,
          STOP_TIME: `'${stopIso}'`,
          STEP_SIZE: `'${includeArc ? spec.arcStep : "1 h"}'`,
          OUT_UNITS: `'AU-D'`,
          VEC_TABLE: `'2'`,
          CSV_FORMAT: `'YES'`
        });
        const buildFallback = () => {
          const rv = HORIZONS_REFERENCE_VECTORS[id];
          return rv ? {
            id,
            name: spec.name,
            source: rv.source ?? "offline",
            reference: rv.ref,
            xAU: rv.xAU,
            yAU: rv.yAU,
            zAU: rv.zAU,
            vxAuDay: rv.vxAuDay,
            vyAuDay: rv.vyAuDay,
            vzAuDay: rv.vzAuDay,
            distanceAU: rv.distanceAU,
            distanceKm: rv.distanceAU * AU_KM2,
            speedKmS: rv.speedKmS,
            epochUtc: rv.epochUtc ?? "JPL Reference Snapshot",
            validityNote: rv.note ?? spec.note ?? null,
            trailSamplesAu: []
          } : { id, name: spec.name, source: "offline" };
        };
        try {
          const { ok, data } = await fetchJsonWithTimeout(
            `https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`,
            fetchImpl,
            7e3
          );
          const resultText = ok && data && typeof data === "object" ? String(data.result || "") : "";
          const parsed = parseHorizonsVectors(resultText);
          if (parsed) {
            const entry = {
              id,
              name: spec.name,
              source: spec.endIso ? "historical" : "live",
              reference: spec.center === "500@10" ? "Heliocentric" : "Geocentric",
              validityNote: spec.note ?? null,
              ...parsed
            };
            setCached(cacheKey, entry, (spec.endIso ? 24 * 60 : 30) * 60 * 1e3);
            results[id] = entry;
            if (!spec.endIso) liveCount++;
            return;
          }
        } catch {
        }
        results[id] = buildFallback();
      })
    );
    sendJson(
      res,
      200,
      {
        source: liveCount > 0 ? "live" : "offline",
        fetchedAt: now.toISOString(),
        missions: results
      },
      liveCount > 0 ? buildCacheHeader(bypass, 1800, 3600) : "no-store, max-age=0"
    );
    return;
  }
  if (pathname === "/api/nasa/media") {
    const rawQ = url.searchParams.get("q") || "";
    const q = rawQ.replace(/[^\w\s\-+.'"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (!q) {
      sendJson(res, 400, { error: "Missing search query", items: [] }, "no-store, max-age=0");
      return;
    }
    const rawType = (url.searchParams.get("type") || "image").toLowerCase();
    const mediaType = rawType === "video" ? "video" : rawType === "all" ? "image,video" : "image";
    const limit = Math.max(1, Math.min(12, Number(url.searchParams.get("limit")) || 4));
    const key = `nasa-media:${mediaType}:${limit}:${q.toLowerCase()}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }
    try {
      const qs = new URLSearchParams({ q, media_type: mediaType, page_size: String(limit) });
      const { ok, data } = await fetchJsonWithTimeout(
        `https://images-api.nasa.gov/search?${qs.toString()}`,
        fetchImpl,
        8500
      );
      if (!ok || !data || typeof data !== "object") {
        sendJson(res, 200, { source: "offline", query: q, items: [] }, "no-store, max-age=0");
        return;
      }
      const rawItems = data.collection?.items;
      const list = Array.isArray(rawItems) ? rawItems : [];
      const items = list.map((entry) => {
        const obj = entry;
        const meta = obj.data?.[0];
        if (!meta?.nasa_id || !meta?.title) return null;
        const previewLink = obj.links?.find((l) => l.rel === "preview" && l.href)?.href ?? obj.links?.find((l) => l.render === "image" && l.href)?.href ?? null;
        const safeThumb = previewLink ? isSafeHttpsUrl(previewLink.replace(/^http:\/\//i, "https://"), NASA_MEDIA_HOSTS) : null;
        if (!safeThumb) return null;
        const rawDesc = String(meta.description || "").replace(/<[^>]*>/g, "").trim();
        return {
          nasaId: String(meta.nasa_id),
          title: String(meta.title).trim(),
          description: rawDesc.length > 420 ? `${rawDesc.slice(0, 417)}...` : rawDesc,
          dateCreated: String(meta.date_created || "").slice(0, 10),
          center: String(meta.center || "NASA"),
          credit: String(meta.secondary_creator || meta.photographer || `NASA / ${meta.center || "Public Archive"}`),
          mediaType: meta.media_type === "video" ? "video" : "image",
          thumbUrl: safeThumb
        };
      }).filter((x) => x !== null).slice(0, limit);
      const payload = { source: "live", query: q, fetchedAt: (/* @__PURE__ */ new Date()).toISOString(), items };
      setCached(key, payload, 6 * 60 * 60 * 1e3);
      sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
      return;
    } catch {
      sendJson(res, 200, { source: "offline", query: q, items: [] }, "no-store, max-age=0");
      return;
    }
  }
  if (pathname === "/api/nasa/video-src") {
    const rawId = (url.searchParams.get("nasaId") || "").trim();
    if (!rawId || rawId.length > 140 || /[\\/?#&]/.test(rawId) || rawId.includes("..")) {
      sendJson(res, 400, { error: "Invalid nasaId", videoUrl: null }, "no-store, max-age=0");
      return;
    }
    const key = `nasa-video:${rawId}`;
    const hit = getCached(key, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 43200, 86400));
      return;
    }
    try {
      const { ok, data } = await fetchJsonWithTimeout(
        `https://images-api.nasa.gov/asset/${encodeURIComponent(rawId)}`,
        fetchImpl,
        8500
      );
      if (!ok || !data || typeof data !== "object") {
        sendJson(res, 200, { videoUrl: null }, "no-store, max-age=0");
        return;
      }
      const rawItems = data.collection?.items ?? [];
      const hrefs = rawItems.map((it) => typeof it?.href === "string" ? it.href.replace(/^http:\/\//i, "https://") : "").filter((h) => h.toLowerCase().endsWith(".mp4")).map((h) => isSafeHttpsUrl(h, NASA_MEDIA_HOSTS)).filter((h) => h !== null);
      const pick = hrefs.find((h) => /~medium\.mp4$/i.test(h)) ?? hrefs.find((h) => /~small\.mp4$/i.test(h)) ?? hrefs.find((h) => /~mobile\.mp4$/i.test(h)) ?? hrefs[0] ?? null;
      const payload = { videoUrl: pick };
      if (pick) setCached(key, payload, 12 * 60 * 60 * 1e3);
      sendJson(res, 200, payload, pick ? buildCacheHeader(bypass, 43200, 86400) : "no-store, max-age=0");
      return;
    } catch {
      sendJson(res, 200, { videoUrl: null }, "no-store, max-age=0");
      return;
    }
  }
  if (pathname === "/api/exoplanets") {
    const rawFilter = (url.searchParams.get("filter") || "all").trim().toLowerCase();
    const filter = EXO_FILTERS.has(rawFilter) ? rawFilter : "all";
    const rawQ = (url.searchParams.get("q") || "").trim();
    const safeQ = rawQ.replace(/[^a-zA-Z0-9\s.+\-']/g, "").slice(0, 60);
    const limitNum = Number(url.searchParams.get("limit"));
    const limit = Number.isFinite(limitNum) ? Math.max(1, Math.min(48, Math.round(limitNum))) : 24;
    const cacheKey = `exoplanets:${filter}:${safeQ.toLowerCase()}:${limit}`;
    const hit = getCached(cacheKey, bypass);
    if (hit) {
      sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }
    const whereParts = [
      "pl_rade is not null",
      "pl_eqt is not null",
      "sy_dist is not null",
      "sy_dist > 0",
      "pl_rade > 0.2"
    ];
    if (filter === "habitable") whereParts.push("pl_eqt between 180 and 320", "pl_rade <= 2.2");
    else if (filter === "rocky") whereParts.push("pl_rade <= 1.8");
    else if (filter === "nearby") whereParts.push("sy_dist <= 31");
    else if (filter === "hot") whereParts.push("pl_eqt >= 1000");
    else if (filter === "lava") whereParts.push("pl_eqt >= 1100", "pl_rade <= 3.0");
    else if (filter === "ocean") whereParts.push("pl_eqt between 220 and 380", "pl_rade between 1.5 and 3.5");
    else if (filter === "ice") whereParts.push("pl_eqt < 195", "pl_rade <= 3.5");
    else if (filter === "gas") whereParts.push("pl_rade > 3.5");
    if (safeQ.length > 0) {
      const escaped = safeQ.replace(/'/g, "''").toUpperCase();
      whereParts.push(`(upper(pl_name) like '%${escaped}%' or upper(hostname) like '%${escaped}%')`);
    }
    const orderBy = filter === "nearest" || filter === "nearby" ? "sy_dist asc" : filter === "lava" || filter === "hot" ? "pl_eqt desc" : filter === "habitable" ? "sy_dist asc" : "disc_year desc, sy_dist asc";
    const adql = `select top ${limit} pl_name,hostname,sy_dist,pl_rade,pl_bmasse,pl_orbper,pl_orbsmax,pl_eqt,pl_insol,st_teff,st_rad,st_spectype,disc_year,discoverymethod,disc_facility from pscomppars where ${whereParts.join(" and ")} order by ${orderBy}`;
    const tapUrl = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(adql)}&format=json`;
    try {
      const { ok, data } = await fetchJsonWithTimeout(tapUrl, fetchImpl, 9e3);
      if (ok && Array.isArray(data)) {
        const normalized = data.map((row) => normalizeExoRow(row)).filter((item) => item !== null);
        let finalList = normalized;
        if (filter === "all" && safeQ.length === 0) {
          const seen = /* @__PURE__ */ new Set();
          const merged = [];
          for (const p of [...FALLBACK_EXOPLANETS.slice(0, 8), ...normalized]) {
            const k = p.name.toLowerCase();
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(p);
            }
          }
          finalList = merged.slice(0, limit);
        }
        const payload = { source: "live", planets: finalList };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1e3);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
        return;
      }
    } catch {
    }
    const fallback = filterFallbackExoplanets(filter, safeQ, limit);
    sendJson(res, 200, { source: "fallback", planets: fallback }, "no-store, max-age=0");
    return;
  }
  if (pathname === "/api/gaia/cone") {
    const raRaw = Number(url.searchParams.get("ra"));
    const decRaw = Number(url.searchParams.get("dec"));
    const radRaw = Number(url.searchParams.get("radius") ?? 4);
    const magRaw = Number(url.searchParams.get("maxMag") ?? 11.5);
    const limRaw = Number(url.searchParams.get("limit") ?? 450);
    if (!Number.isFinite(raRaw) || !Number.isFinite(decRaw)) {
      sendJson(res, 400, { error: "Invalid numeric ra/dec parameters." }, "no-store, max-age=0");
      return;
    }
    const ra = (raRaw % 360 + 360) % 360;
    const dec = Math.max(-90, Math.min(90, decRaw));
    const radius = Number.isFinite(radRaw) ? Math.max(0.25, Math.min(12, radRaw)) : 4;
    const maxMag = Number.isFinite(magRaw) ? Math.max(4, Math.min(15.5, magRaw)) : 11.5;
    const limit = Number.isFinite(limRaw) ? Math.max(1, Math.min(1500, Math.round(limRaw))) : 450;
    const cacheKey = `gaia:${ra.toFixed(1)}:${dec.toFixed(1)}:${radius.toFixed(1)}:${maxMag.toFixed(1)}:${limit}`;
    const cached = getCached(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, buildCacheHeader(bypass, 3600, 7200));
      return;
    }
    const adql = [
      `SELECT TOP ${limit}`,
      `source_id, ra, dec, parallax, parallax_over_error, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp`,
      `FROM gaiadr3.gaia_source`,
      `WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${ra.toFixed(4)}, ${dec.toFixed(4)}, ${radius.toFixed(3)}))`,
      `AND phot_g_mean_mag <= ${maxMag.toFixed(2)}`,
      `AND parallax IS NOT NULL AND parallax > 0.05 AND parallax_over_error > 10`,
      `ORDER BY phot_g_mean_mag ASC`
    ].join(" ");
    try {
      const body = new URLSearchParams({
        REQUEST: "doQuery",
        LANG: "ADQL",
        FORMAT: "json",
        PHASE: "RUN",
        QUERY: adql
      });
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        "https://gea.esac.esa.int/tap-server/tap/sync",
        fetchImpl,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT
          },
          body: body.toString()
        },
        9e3
      );
      if (upstream.ok) {
        const rawText = upstream.buf.toString("utf8");
        const json = parseJsonPreservingBigInts(rawText);
        const cols = (json.metadata ?? []).map((m) => m.name);
        const rows = (json.data ?? []).map((arr) => {
          const obj = {};
          for (let i = 0; i < cols.length; i++) obj[cols[i]] = arr[i] ?? null;
          return obj;
        });
        const payload = { source: "live", epoch: "J2016.0", catalog: "gaiadr3", syncCap: 2e3, count: rows.length, stars: rows };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1e3);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 3600, 7200));
        return;
      }
    } catch {
    }
    sendJson(
      res,
      200,
      { source: "offline", epoch: "J2016.0", catalog: "gaiadr3", count: 0, stars: [] },
      "no-store, max-age=0"
    );
    return;
  }
  const trekMatch = pathname.match(/^\/api\/trek\/tile\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)$/);
  if (trekMatch) {
    const [, layerId, zStr, rStr, cStr] = trekMatch;
    const spec = TREK_LAYER_ALLOWLIST[layerId];
    if (!spec) {
      sendJson(res, 400, { error: "Unknown NASA Trek layer." }, "no-store, max-age=0");
      return;
    }
    const z = Number(zStr);
    const row = Number(rStr);
    const col = Number(cStr);
    if (!validateTrekTileCoords(spec, z, row, col)) {
      sendJson(res, 400, { error: "Invalid WMTS tile coordinates." }, "no-store, max-age=0");
      return;
    }
    const tileKey = `${spec.body}:${layerId}:EQ:default028mm:${z}:${row}:${col}`;
    const hit = bypass ? null : getCachedBinary("trek", tileKey);
    if (hit) {
      res.statusCode = 200;
      res.setHeader("Content-Type", hit.mime);
      res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=86400");
      res.end(hit.buf);
      return;
    }
    const tileUrl = `https://trek.nasa.gov/tiles/${spec.body}/EQ/${spec.layer}/1.0.0/default/default028mm/${z}/${row}/${col}.${spec.ext}`;
    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        tileUrl,
        fetchImpl,
        { headers: { "User-Agent": USER_AGENT } },
        8e3
      );
      if (upstream.status === 404) {
        res.statusCode = 404;
        res.setHeader("X-Trek-Status", "no-coverage");
        res.setHeader("Cache-Control", "public, s-maxage=3600, max-age=3600");
        res.end();
        return;
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.end();
        return;
      }
      if (upstream.buf.byteLength > 0) {
        setCachedBinary("trek", tileKey, upstream.buf, spec.mime);
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", spec.mime);
      res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=86400");
      res.end(upstream.buf);
      return;
    } catch {
      res.statusCode = 504;
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end();
      return;
    }
  }
  if (pathname === "/api/jpl/vectors") {
    const body = (url.searchParams.get("body") || "earth").toLowerCase();
    const naifId = HORIZONS_PLANET_NAIF_IDS[body];
    if (!naifId) {
      sendJson(res, 400, { error: "Unknown body identifier." }, "no-store, max-age=0");
      return;
    }
    const startRaw = url.searchParams.get("start") || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const stopRaw = url.searchParams.get("stop") || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const stepRaw = url.searchParams.get("step") || "1d";
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const stepRe = /^\d{1,3}[dhm]$/i;
    if (!dateRe.test(startRaw) || !dateRe.test(stopRaw) || !stepRe.test(stepRaw)) {
      sendJson(res, 400, { error: "Invalid date range or step size." }, "no-store, max-age=0");
      return;
    }
    const centerParam = (url.searchParams.get("center") || "helio").toLowerCase();
    let centerFrame;
    let centerNaifId;
    if (centerParam === "helio" || centerParam === "heliocentric") {
      centerFrame = "heliocentric";
      centerNaifId = "500@10";
    } else if (centerParam === "ssb" || centerParam === "barycentric") {
      centerFrame = "ssb";
      centerNaifId = "500@0";
    } else {
      sendJson(res, 400, { error: "Invalid center frame. Use helio or ssb." }, "no-store, max-age=0");
      return;
    }
    const cacheKey = `horizons-vec:${centerFrame}:${body}:${startRaw}:${stopRaw}:${stepRaw}`;
    const cached = getCached(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, "public, s-maxage=3600, max-age=1800");
      return;
    }
    const qs = new URLSearchParams({
      format: "text",
      COMMAND: `'${naifId}'`,
      MAKE_EPHEM: "YES",
      EPHEM_TYPE: "VECTORS",
      CENTER: `'${centerNaifId}'`,
      REF_PLANE: `'ECLIPTIC'`,
      OUT_UNITS: `'AU-D'`,
      VEC_TABLE: `'2'`,
      CSV_FORMAT: `'YES'`,
      START_TIME: `'${startRaw}'`,
      STOP_TIME: `'${stopRaw}'`,
      STEP_SIZE: `'${stepRaw}'`
    });
    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        `https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`,
        fetchImpl,
        { headers: { "User-Agent": USER_AGENT } },
        8e3
      );
      if (upstream.ok) {
        const text = upstream.buf.toString("utf8");
        const samples = parseHorizonsVectorWindow(text);
        if (samples.length > 0) {
          const payload = {
            bodyId: body,
            naifId,
            centerFrame,
            centerNaifId,
            source: "horizons-live",
            fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
            samples
          };
          setCached(cacheKey, payload, 6 * 36e5);
          sendJson(res, 200, payload, "public, s-maxage=3600, max-age=1800");
          return;
        }
      }
    } catch {
    }
    sendJson(
      res,
      200,
      {
        bodyId: body,
        naifId,
        centerFrame,
        centerNaifId,
        source: "analytical-fallback",
        fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
        samples: []
      },
      "no-store, max-age=0"
    );
    return;
  }
  const hipsMatch = pathname.match(/^\/api\/hips\/([a-z0-9-]+)\/(\d)\/(\d{1,7})$/);
  if (hipsMatch) {
    const survey = hipsMatch[1];
    const order = Number(hipsMatch[2]);
    const npix = Number(hipsMatch[3]);
    const spec = HIPS_SURVEYS[survey];
    if (!spec || !Number.isInteger(order) || order < 0 || order > spec.maxOrder) {
      sendJson(res, 400, { error: "Invalid HiPS survey or order." }, "no-store, max-age=0");
      return;
    }
    const maxTiles = hipsTileCount(order);
    if (!Number.isInteger(npix) || npix < 0 || npix >= maxTiles) {
      sendJson(res, 400, { error: "HEALPix index out of range." }, "no-store, max-age=0");
      return;
    }
    const tileKey = `${survey}:${order}:${npix}`;
    const hit = bypass ? null : getCachedBinary("hips", tileKey);
    if (hit) {
      res.statusCode = 200;
      res.setHeader("Content-Type", hit.mime);
      res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=86400");
      res.end(hit.buf);
      return;
    }
    try {
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        buildUpstreamHipsUrl(survey, order, npix),
        fetchImpl,
        { headers: { "User-Agent": USER_AGENT } },
        7e3
      );
      if (upstream.status === 404) {
        res.statusCode = 404;
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.end();
        return;
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.end();
        return;
      }
      const mime = spec.ext === "png" ? "image/png" : "image/jpeg";
      if (upstream.buf.byteLength > 0) {
        setCachedBinary("hips", tileKey, upstream.buf, mime);
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", mime);
      res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=86400");
      res.end(upstream.buf);
      return;
    } catch {
      res.statusCode = 504;
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end();
      return;
    }
  }
  const catMatch = pathname.match(/^\/api\/catalog\/(2mrs|cf4)$/);
  if (catMatch) {
    const catId = catMatch[1];
    const limitParam = Number(url.searchParams.get("limit") || "1200");
    const limit = Math.max(50, Math.min(3e3, Number.isFinite(limitParam) ? Math.floor(limitParam) : 1200));
    const cacheKey = `galaxy-cat:${catId}:${limit}`;
    const cached = getCached(cacheKey, bypass);
    if (cached) {
      sendJson(res, 200, cached, "public, s-maxage=86400, max-age=43200");
      return;
    }
    const adql = catId === "2mrs" ? `SELECT TOP ${limit} ID, RAJ2000, DEJ2000, cz FROM "J/ApJS/199/26/table1" WHERE cz > 100 AND cz < 35000` : `SELECT TOP ${limit} PGC, RAJ2000, DEJ2000, DM, Vcmb FROM "J/ApJ/944/94/table2" WHERE DM > 15 AND DM < 40`;
    try {
      const tapUrl = `https://tapvizier.cds.unistra.fr/TAPVizieR/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=tsv&QUERY=${encodeURIComponent(adql)}`;
      const upstream = await fetchUpstreamWithTimeoutAndLimit(
        tapUrl,
        fetchImpl,
        { headers: { "User-Agent": USER_AGENT } },
        9e3
      );
      if (upstream.ok) {
        const tsv = upstream.buf.toString("utf8");
        const galaxies = parseVizieRTsvCatalog(tsv, catId, PLANCK_H0_KM_S_MPC);
        if (galaxies.length >= 25) {
          const payload = {
            source: catId === "2mrs" ? "2mrs-live" : "cf4-live",
            fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
            hubbleConstant: PLANCK_H0_KM_S_MPC,
            galaxies
          };
          setCached(cacheKey, payload, 24 * 36e5);
          sendJson(res, 200, payload, "public, s-maxage=86400, max-age=43200");
          return;
        }
      }
    } catch {
    }
    sendJson(res, 200, LANDMARK_GALAXY_CATALOG, "no-store, max-age=0");
    return;
  }
  if (pathname === "/api/jpl/sbdb") {
    const preset = (url.searchParams.get("preset") || "").trim().toLowerCase();
    const rawSstr = url.searchParams.get("sstr");
    if (preset === "notable" || !rawSstr && !preset) {
      const cacheKey = "sbdb:notable";
      const hit = getCached(cacheKey, bypass);
      if (hit) {
        sendJson(res, 200, hit, buildCacheHeader(bypass, 21600, 43200));
        return;
      }
      let liveCount = 0;
      const settled = await Promise.all(
        SBDB_NOTABLE_QUERIES.map(async (q, idx) => {
          const fallback = FALLBACK_SBDB_NOTABLE[idx] ?? null;
          try {
            const { ok, data } = await fetchJsonWithTimeout(
              `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(q)}&phys-par=1&ca-data=1`,
              fetchImpl,
              6500
            );
            const parsed = ok ? parseSbdbObjectResponse(data) : null;
            if (parsed) {
              liveCount++;
              return parsed;
            }
          } catch {
          }
          return fallback;
        })
      );
      const bodies = settled.filter((x) => x !== null);
      const payload = {
        source: liveCount > 0 ? "live" : "offline",
        fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
        bodies
      };
      if (liveCount > 0) {
        setCached(cacheKey, payload, 6 * 36e5);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
      } else {
        sendJson(res, 200, payload, "no-store, max-age=0");
      }
      return;
    }
    const cleanQ = sanitizeSbdbQuery(rawSstr ?? "");
    if (!cleanQ) {
      sendJson(res, 400, { error: "Invalid SBDB query string." }, "no-store, max-age=0");
      return;
    }
    const itemKey = `sbdb:item:${cleanQ.toLowerCase()}`;
    const itemHit = getCached(itemKey, bypass);
    if (itemHit) {
      sendJson(res, 200, itemHit, buildCacheHeader(bypass, 21600, 43200));
      return;
    }
    try {
      const { ok, data } = await fetchJsonWithTimeout(
        `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(cleanQ)}&phys-par=1&ca-data=1`,
        fetchImpl,
        7500
      );
      const parsed = ok ? parseSbdbObjectResponse(data) : null;
      if (parsed) {
        const payload = {
          source: "live",
          query: cleanQ,
          fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
          body: parsed
        };
        setCached(itemKey, payload, 6 * 36e5);
        sendJson(res, 200, payload, buildCacheHeader(bypass, 21600, 43200));
        return;
      }
      if (ok && data && typeof data === "object" && "message" in data) {
        sendJson(
          res,
          200,
          {
            source: "live",
            query: cleanQ,
            fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
            body: null,
            message: String(data.message || "Object not found in JPL SBDB.")
          },
          "no-store, max-age=0"
        );
        return;
      }
    } catch {
    }
    const ql = cleanQ.toLowerCase();
    const localMatch = FALLBACK_SBDB_NOTABLE.find(
      (b) => b.des.toLowerCase() === ql || b.fullName.toLowerCase().includes(ql) || b.shortName.toLowerCase().includes(ql)
    ) ?? null;
    sendJson(
      res,
      200,
      {
        source: "offline",
        query: cleanQ,
        fetchedAtIso: (/* @__PURE__ */ new Date()).toISOString(),
        body: localMatch,
        message: localMatch ? "JPL SBDB live query unavailable \u2014 displaying verified JPL reference parameters." : "JPL SBDB live query unavailable for this designation right now."
      },
      "no-store, max-age=0"
    );
    return;
  }
  sendJson(res, 404, { error: "API route not found." }, "no-store, max-age=0");
}

// api/index.ts
async function handler(req, res) {
  try {
    await handleApiRequest(req, res, {
      runtime: "serverless",
      wsAvailable: false
    });
  } catch (err) {
    const errId = `api-${Date.now().toString(36)}`;
    console.error(`[${errId}] Unhandled serverless API error:`, err instanceof Error ? err.message : "unknown");
    if (!res.headersSent && !res.writableEnded) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.end(JSON.stringify({ error: "Internal server error.", errorId: errId }));
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
export {
  handler as default
};
