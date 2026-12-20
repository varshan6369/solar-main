import * as THREE from 'three';
import { MAJOR_CONSTELLATIONS } from '../astronomy/constellations';
import { HygCatalogObject, loadHygBrightCatalog } from '../astronomy/hygCache';
import {
  NAMED_ANCHOR_STAR_META,
  PickedSkyStar,
  StarSpatialIndex,
} from '../astronomy/starSpatialIndex';

const J2000_OBLIQUITY_RAD = THREE.MathUtils.degToRad(23.4392911);
const COS_OBL = Math.cos(J2000_OBLIQUITY_RAD);
const SIN_OBL = Math.sin(J2000_OBLIQUITY_RAD);

/**
 * Bright J2000 Hipparcos / Yale anchor catalog ([raHours, decDeg, vMag, bvColorIndex]).
 * Covers all first- to third-magnitude naked-eye stars visible accurately from the Solar System,
 * supplemented by deduplicated stars from `MAJOR_CONSTELLATIONS` (and up to 5,000 stars if
 * `/data/hyg_bright.json` is supplied).
 */
const J2000_ANCHOR_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.7525, -16.7161, -1.46, 0.0],    // Sirius (alpha CMa)
  [6.3992, -52.6957, -0.74, 0.15],   // Canopus (alpha Car)
  [14.6601, -60.8351, -0.01, 0.71],  // Rigil Kentaurus (alpha Cen)
  [14.2610, 19.1824, -0.05, 1.23],   // Arcturus (alpha Boo)
  [18.6156, 38.7837, 0.03, 0.0],     // Vega (alpha Lyr)
  [5.2782, 45.9980, 0.08, 0.80],     // Capella (alpha Aur)
  [5.2423, -8.2016, 0.13, -0.03],    // Rigel (beta Ori)
  [7.6550, 5.2250, 0.34, 0.42],      // Procyon (alpha CMi)
  [5.9195, 7.4071, 0.42, 1.85],      // Betelgeuse (alpha Ori)
  [1.6286, -57.2368, 0.46, -0.16],   // Achernar (alpha Eri)
  [14.0637, -60.3730, 0.61, -0.23],  // Hadar (beta Cen)
  [19.8464, 8.8683, 0.76, 0.22],     // Altair (alpha Aql)
  [12.4433, -63.0991, 0.77, -0.24],  // Acrux (alpha Cru)
  [4.5987, 16.5093, 0.86, 1.54],     // Aldebaran (alpha Tau)
  [16.4901, -26.4320, 0.96, 1.83],   // Antares (alpha Sco)
  [13.4199, -11.1613, 0.97, -0.23],  // Spica (alpha Vir)
  [7.7553, 28.0262, 1.14, 1.00],     // Pollux (beta Gem)
  [22.9608, -29.6222, 1.16, 0.09],   // Fomalhaut (alpha PsA)
  [20.6905, 45.2803, 1.25, 0.09],    // Deneb (alpha Cyg)
  [12.7953, -59.6888, 1.25, -0.23],  // Mimosa (beta Cru)
  [10.1395, 11.9672, 1.35, -0.11],   // Regulus (alpha Leo)
  [6.9771, -28.9721, 1.50, -0.21],   // Adhara (epsilon CMa)
  [7.5767, 31.8883, 1.58, 0.03],     // Castor (alpha Gem)
  [17.5601, -37.1038, 1.62, -0.22],  // Shaula (lambda Sco)
  [12.5194, -57.1133, 1.63, 1.59],   // Gacrux (gamma Cru)
  [5.4189, 6.3497, 1.64, -0.22],     // Bellatrix (gamma Ori)
  [5.4382, 28.6074, 1.65, -0.13],    // Elnath (beta Tau)
  [9.2200, -69.7172, 1.68, 0.0],     // Miaplacidus (beta Car)
  [5.6036, -1.2019, 1.69, -0.18],    // Alnilam (epsilon Ori)
  [22.1372, -46.9610, 1.74, -0.13],  // Alnair (alpha Gru)
  [5.6793, -1.9426, 1.77, -0.21],    // Alnitak (zeta Ori)
  [12.9005, 55.9598, 1.77, -0.02],   // Alioth (epsilon UMa)
  [11.0621, 61.7510, 1.79, 1.07],    // Dubhe (alpha UMa)
  [3.4054, 49.8612, 1.79, 0.48],     // Mirfak (alpha Per)
  [7.1399, -26.3932, 1.83, 0.67],    // Wezen (delta CMa)
  [18.4029, -34.3846, 1.85, -0.03],  // Kaus Australis (epsilon Sgr)
  [8.3752, -59.5095, 1.86, 1.28],    // Avior (epsilon Car)
  [13.7923, 49.3133, 1.86, -0.19],   // Alkaid (eta UMa)
  [17.6220, -42.9978, 1.86, 0.40],   // Sargas (theta Sco)
  [5.9921, 44.9474, 1.90, 0.03],     // Menkalinan (beta Aur)
  [16.8111, -69.0277, 1.91, 1.44],   // Atria (alpha TrA)
  [6.6285, 16.3993, 1.93, 0.00],     // Alhena (gamma Gem)
  [20.4275, -56.7351, 1.94, -0.20],  // Peacock (alpha Pav)
  [8.7450, -54.7088, 1.96, 0.04],    // Alsephina (delta Vel)
  [6.3783, -17.9559, 1.98, -0.24],   // Mirzam (beta CMa)
  [9.4598, -8.6586, 1.98, 1.44],     // Alphard (alpha Hya)
  [2.5303, 89.2641, 1.98, 0.60],     // Polaris (alpha UMi)
  [2.0663, 23.4624, 2.00, 1.15],     // Hamal (alpha Ari)
  [10.3329, 19.8415, 2.01, 1.15],    // Algieba (gamma Leo)
  [0.7265, -17.9866, 2.04, 1.02],    // Diphda (beta Cet)
  [1.1622, 35.6206, 2.05, 1.58],     // Mirach (beta And)
  [18.9211, -26.2967, 2.05, -0.20],  // Nunki (sigma Sgr)
  [14.1114, -36.3699, 2.06, 1.01],   // Menkent (theta Cen)
  [0.1398, 29.0904, 2.06, -0.11],    // Alpheratz (alpha And)
  [5.7959, -9.6696, 2.09, -0.17],    // Saiph (kappa Ori)
  [14.8451, 74.1555, 2.08, 1.47],    // Kochab (beta UMi)
  [17.5822, 12.5600, 2.08, 0.15],    // Rasalhague (alpha Oph)
  [2.0650, 42.3297, 2.10, 1.20],     // Almach (gamma And)
  [3.1361, 40.9556, 2.12, -0.05],    // Algol (beta Per)
  [11.8177, 14.5721, 2.14, 0.09],    // Denebola (beta Leo)
  [9.1333, -43.4326, 2.21, 1.66],    // Suhail (lambda Vel)
  [20.3705, 40.2567, 2.23, 0.67],    // Sadr (gamma Cyg)
  [0.6751, 56.5373, 2.23, 1.17],     // Schedar (alpha Cas)
  [5.5334, -0.2991, 2.23, -0.22],    // Mintaka (delta Ori)
  [15.5781, 26.7147, 2.23, -0.02],   // Alphecca (alpha CrB)
  [9.2848, -59.2752, 2.25, 0.18],    // Aspidiske (iota Car)
  [17.9434, 51.4889, 2.23, 1.52],    // Etamin (gamma Dra)
  [13.3987, 54.9254, 2.27, 0.02],    // Mizar (zeta UMa)
  [0.1529, 59.1498, 2.27, 0.34],     // Caph (beta Cas)
  [16.8361, -34.2933, 2.29, 1.15],   // Larawag (epsilon Sco)
  [16.0056, -22.6217, 2.32, -0.12],  // Dschubba (delta Sco)
  [11.0307, 56.3824, 2.37, -0.01],   // Merak (beta UMa)
  [21.7364, 9.8750, 2.39, 1.52],     // Enif (epsilon Peg)
  [23.0629, 28.0828, 2.42, 1.67],    // Scheat (beta Peg)
  [11.8972, 53.6948, 2.44, 0.00],    // Phecda (gamma UMa)
  [7.4016, -29.3031, 2.45, -0.08],   // Aludra (eta CMa)
  [20.7702, 33.9703, 2.46, 1.03],    // Gienah (epsilon Cyg)
  [0.9451, 60.7167, 2.47, -0.15],    // Gamma Cas
  [23.0793, 15.2053, 2.48, -0.04],   // Markab (alpha Peg)
  [16.6194, -10.5671, 2.54, 0.02],   // Sabik (eta Oph)
  [11.2351, 20.5237, 2.56, 0.12],    // Zosma (delta Leo)
  [19.0435, -29.8800, 2.60, 0.08],   // Ascella (zeta Sgr)
  [16.0906, -19.8055, 2.62, -0.07],  // Graffias (beta Sco)
  [1.4303, 60.2353, 2.68, 0.13],     // Ruchbah (delta Cas)
  [18.3499, -29.8281, 2.70, 1.38],   // Kaus Media (delta Sgr)
  [19.7710, 10.6132, 2.72, 1.52],    // Tarazed (gamma Aql)
  [14.7498, 27.0742, 2.37, 0.97],    // Izar (epsilon Boo)
  [13.9114, 18.3977, 2.68, 0.58],    // Muphrid (eta Boo)
  [15.7378, 6.4256, 2.65, 1.17],     // Unukalhai (alpha Ser)
  [17.5072, 52.3014, 2.79, 0.98],    // Rastaban (beta Dra)
  [12.2524, -58.7489, 2.80, -0.19],  // Imai (delta Cru)
  [18.4660, -25.4217, 2.81, 1.04],   // Kaus Borealis (lambda Sgr)
  [0.2206, 15.1836, 2.84, -0.23],    // Algenib (gamma Peg)
  [3.9020, 31.8836, 2.85, 0.12],     // Atik (zeta Per)
  [3.7914, 24.1051, 2.87, -0.09],    // Alcyone (eta Tau)
  [19.7496, 45.1308, 2.87, -0.03],   // Fawaris (delta Cyg)
  [21.7843, -16.1272, 2.87, 0.29],   // Deneb Algedi (delta Cap)
  [15.9810, -26.1142, 2.89, -0.19],  // Fang (pi Sco)
  [3.9642, 40.0102, 2.89, -0.18],    // Epsilon Per
  [3.0793, 53.5060, 2.93, 0.70],     // Gamma Per
  [22.7171, 30.2212, 2.94, 0.86],    // Matar (eta Peg)
  [18.0968, -30.4240, 2.99, 1.00],   // Alnasl (gamma Sgr)
  [19.0902, 13.8635, 2.99, 0.01],    // Okab (zeta Aql)
  [5.6274, 21.1425, 3.00, -0.19],    // Tianguan (zeta Tau)
  [3.7153, 47.7875, 3.01, -0.13],    // Delta Per
  [19.5123, 27.9597, 3.08, 1.13],    // Albireo (beta Cyg)
  [20.3501, -14.7815, 3.08, 0.79],   // Dabih (beta Cap)
  [18.7609, -26.9908, 3.17, -0.22],  // Nunki neighbor (phi Sgr)
  [20.1880, -0.8215, 3.23, -0.07],   // Theta Aql
  [18.9824, 32.6896, 3.24, -0.09],   // Sulafat (gamma Lyr)
  [0.6554, 30.8610, 3.27, 1.28],     // Delta And
  [12.2571, 57.0326, 3.31, 0.08],    // Megrez (delta UMa)
  [5.5855, 9.9342, 3.33, -0.18],     // Meissa (lambda Ori)
  [11.2373, 15.4296, 3.33, 0.06],    // Chertan (theta Leo)
  [1.9065, 63.6701, 3.37, -0.13],    // Segin (epsilon Cas)
  [4.4770, 15.8709, 3.40, 0.95],     // Chamukuy (theta Tau)
  [22.6911, 10.8314, 3.41, -0.09],   // Homam (zeta Peg)
  [10.2782, 23.4173, 3.44, 0.25],    // Adhafera (zeta Leo)
  [19.1042, -4.8825, 3.44, -0.09],   // Lambda Aql
  [10.1223, 16.7627, 3.52, -0.03],   // Eta Leo
  [18.8347, 33.3627, 3.52, -0.00],   // Sheliak (beta Lyr)
  [4.4769, 19.1804, 3.53, 1.01],     // Ain (epsilon Tau)
  [20.3007, -12.5449, 3.57, 1.07],   // Algedi (alpha2 Cap)
  [16.9096, -42.3620, 3.62, 1.36],   // Zeta2 Sco
  [4.3299, 15.6276, 3.65, 0.99],     // Prima Hyadum (gamma Tau)
  [21.6678, -16.6623, 3.68, 0.29],   // Nashira (gamma Cap)
  [19.9219, 6.4068, 3.71, 0.86],     // Alshain (beta Aql)
  [21.4452, -22.4113, 3.74, 1.00],   // Zeta Cap
  [0.9463, 38.4993, 3.87, 0.13],     // Mu And
  [9.8789, 26.0070, 3.88, 1.22],     // Rasalas (mu Leo)
  [7.0628, -15.6333, 4.12, -0.11],   // Muliphein (gamma CMa)
  [20.8644, -26.9193, 4.12, 1.20],   // Omega Cap
  [18.7463, 37.6051, 4.36, 0.19],    // Zeta1 Lyr
  [18.7389, 39.6699, 4.60, 0.16],    // Epsilon Lyr
];


function equatorialToEclipticScene(
  raHours: number,
  decDeg: number,
  radius: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const ra = (raHours / 24) * Math.PI * 2;
  const dec = THREE.MathUtils.degToRad(decDeg);
  const cosDec = Math.cos(dec);
  const xEq = cosDec * Math.cos(ra);
  const yEq = cosDec * Math.sin(ra);
  const zEq = Math.sin(dec);

  // Rotate J2000 equatorial -> J2000 ecliptic (around vernal equinox X axis)
  const yEcl = yEq * COS_OBL + zEq * SIN_OBL;
  const zEcl = -yEq * SIN_OBL + zEq * COS_OBL;

  // Map ecliptic (x, y, z) to Three.js scene axes (X = vernal equinox, Y = ecliptic north, Z = -yEcl)
  return out.set(xEq * radius, zEcl * radius, -yEcl * radius);
}

/**
 * Converts an astronomical B-V color index (range -0.35 O/B hot blue .. +1.85 M cool red-orange)
 * into a physically calibrated linear-sRGB star chromaticity using Ballesteros' Planckian formula.
 */
function bvIndexToLinearRgb(bv: number, out: THREE.Color): THREE.Color {
  const clampedBv = Math.max(-0.35, Math.min(1.9, bv));
  const tEff =
    4600 * (1 / (0.92 * clampedBv + 1.7) + 1 / (0.92 * clampedBv + 0.62));

  const t = Math.max(2600, Math.min(32000, tEff)) / 100;
  let r = 1.0;
  let g = 1.0;
  let b = 1.0;

  if (t <= 66) {
    r = 1.0;
    g = Math.max(0, Math.min(1, (99.4708025861 * Math.log(t) - 161.1195681661) / 255));
    if (t <= 19) {
      b = 0.0;
    } else {
      b = Math.max(0, Math.min(1, (138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255));
    }
  } else {
    r = Math.max(0, Math.min(1, (329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255));
    g = Math.max(0, Math.min(1, (288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255));
    b = 1.0;
  }

  out.setRGB(
    0.16 + 0.84 * r,
    0.18 + 0.82 * g,
    0.18 + 0.82 * b
  );
  return out;
}

/**
 * High-performance astronomical star-field rendering real J2000 bright stars at optical infinity
 * plus an IAU-aligned faint unresolved Milky Way & deep-field telescopic stellar layer.
 * Zero fake bright foreground stars appear inside the Solar System; 3D parallax is gated off inside
 * the Heliosphere (`parallaxGain = 0`) and engages smoothly upon entering interstellar space.
 */
export class DistantStarField {
  public readonly starCount: number;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.ShaderMaterial;
  public readonly points: THREE.Points;
  public readonly warpGeometry: THREE.BufferGeometry;
  public readonly warpMaterial: THREE.ShaderMaterial;
  public readonly warpLines: THREE.LineSegments;

  private readonly _parallaxDelta = new THREE.Vector3();
  private readonly spatialIndex: StarSpatialIndex;
  private lastEpochCenturies = 0;
  private disposed = false;

  constructor(starCount = 56_000, _minRadius = 1150, maxRadius = 2850) {
    this.starCount = starCount;

    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const depths = new Float32Array(starCount);
    const magnitudes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const twinkleSpeeds = new Float32Array(starCount);
    const seeds = new Float32Array(starCount);
    const scintAmps = new Float32Array(starCount);
    const starKinds = new Float32Array(starCount); // 0=MS, 1=O/B halo, 2=K/M giant pulser, 3=visual binary
    const properMotions = new Float32Array(starCount * 3); // ecliptic scene units per Julian century
    const vMags = new Float32Array(starCount);
    const bvColors = new Float32Array(starCount);

    const tempPos = new THREE.Vector3();
    const tempCol = new THREE.Color();

    const writeCatalogStar = (
      slot: number,
      raHours: number,
      decDeg: number,
      vMag: number,
      bvIndex: number
    ) => {
      const catalogRadius = maxRadius * 0.985;
      equatorialToEclipticScene(raHours, decDeg, catalogRadius, tempPos);
      positions[slot * 3] = tempPos.x;
      positions[slot * 3 + 1] = tempPos.y;
      positions[slot * 3 + 2] = tempPos.z;
      depths[slot] = 1.0;

      const clampedMag = Math.max(-1.5, Math.min(8.5, vMag));
      vMags[slot] = clampedMag;
      bvColors[slot] = bvIndex;
      // Convert published or galactic-dispersion proper motion (mas/yr) into subtle century tangent vector
      const anchorMeta = slot < NAMED_ANCHOR_STAR_META.length ? NAMED_ANCHOR_STAR_META[slot] : null;
      const pmScale = catalogRadius * 0.00048; // amplified subtly so multi-century scrubbing reveals true motion vectors
      const pmRa = anchorMeta ? anchorMeta.pmRa : (((slot * 2654435761) >>> 0) / 4294967295 - 0.5) * 45;
      const pmDec = anchorMeta ? anchorMeta.pmDec : (((slot * 1013904223) >>> 0) / 4294967295 - 0.5) * 45;
      const raRad = (raHours / 24) * Math.PI * 2;
      const eastX = -Math.sin(raRad);
      const eastY = Math.cos(raRad);
      const vxEq = (pmRa / 1000) * eastX * pmScale;
      const vyEq = (pmRa / 1000) * eastY * pmScale;
      const vzEq = (pmDec / 1000) * pmScale;
      const vyEcl = vyEq * COS_OBL + vzEq * SIN_OBL;
      const vzEcl = -vyEq * SIN_OBL + vzEq * COS_OBL;
      properMotions[slot * 3] = vxEq;
      properMotions[slot * 3 + 1] = vzEcl;
      properMotions[slot * 3 + 2] = -vyEcl;

      // True wide-dynamic-range astronomical flux feel: anchor stars pop crisply over fine faint background
      const starSize = THREE.MathUtils.clamp(16.0 - clampedMag * 2.15, 1.85, 18.5);
      sizes[slot] = starSize;
      magnitudes[slot] = Math.max(0.18, Math.min(1.85, Math.pow(10, -0.20 * (clampedMag - 3.3))));

      bvIndexToLinearRgb(bvIndex, tempCol);
      // Subtle realistic blackbody color purity without oversaturated confetti tints
      const avg = (tempCol.r + tempCol.g + tempCol.b) / 3;
      const satBoost = bvIndex < 0.0 || bvIndex > 0.9 ? 1.08 : 1.03;
      const sr = THREE.MathUtils.clamp(avg + (tempCol.r - avg) * satBoost, 0, 1);
      const sg = THREE.MathUtils.clamp(avg + (tempCol.g - avg) * satBoost, 0, 1);
      const sb = THREE.MathUtils.clamp(avg + (tempCol.b - avg) * satBoost, 0, 1);
      const lumScale = 0.56 + 0.44 * Math.min(1.3, magnitudes[slot]);
      colors[slot * 3] = sr * lumScale;
      colors[slot * 3 + 1] = sg * lumScale;
      colors[slot * 3 + 2] = sb * lumScale;

      // Classify real catalog star into physically motivated visual class using B-V color & brightness
      if (bvIndex <= -0.05 && clampedMag < 4.4) {
        starKinds[slot] = 1.0; // Hot O/B supergiant / blue-white star with sapphire optical corona
        scintAmps[slot] = 0.14;
      } else if (bvIndex >= 1.15 && clampedMag < 5.0) {
        starKinds[slot] = 2.0; // Evolved K/M red-orange giant / supergiant (slow irregular variability)
        scintAmps[slot] = 0.22;
      } else if (clampedMag < 4.8 && ((slot * 2654435761) >>> 0) % 13 === 0) {
        starKinds[slot] = 3.0; // Tight visual binary pair (e.g. Albireo / Mizar / Castor character)
        sizes[slot] = Math.max(starSize, 6.4);
        scintAmps[slot] = 0.11;
      } else {
        starKinds[slot] = 0.0;
        scintAmps[slot] = clampedMag < 2.4 ? 0.16 : 0.10;
      }
    };

    // Build deduplicated combined J2000 bright sky catalog (anchor table + all constellation stars)
    const brightCatalog: Array<readonly [number, number, number, number]> = [...J2000_ANCHOR_STARS];
    for (const con of MAJOR_CONSTELLATIONS) {
      for (const cs of con.stars) {
        const raRadA = (cs.raHours / 24) * Math.PI * 2;
        const decRadA = THREE.MathUtils.degToRad(cs.decDeg);
        const dup = brightCatalog.some(([raB, decB]) => {
          const raRadB = (raB / 24) * Math.PI * 2;
          const decRadB = THREE.MathUtils.degToRad(decB);
          const dCos =
            Math.sin(decRadA) * Math.sin(decRadB) +
            Math.cos(decRadA) * Math.cos(decRadB) * Math.cos(raRadA - raRadB);
          return dCos > 0.99998; // ~0.36 deg angular duplicate check
        });
        if (!dup) {
          brightCatalog.push([cs.raHours, cs.decDeg, cs.mag, 0.15]);
        }
      }
    }

    // Deterministic pseudo-random generator for faint unresolved galactic & deep-field stars (V > 6.4)
    let seedState = 0x2c1b3c6d;
    const nextRand = (): number => {
      seedState |= 0;
      seedState = (seedState + 0x6d2b79f5) | 0;
      let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // True J2000 IAU Galactic frame basis in ecliptic scene coordinates:
    // North Galactic Pole: RA = 12h 51m 26.28s (12.8573h), Dec = +27.1283°
    // Galactic Center (Sgr A*): RA = 17h 45m 40.04s (17.7611h), Dec = -29.0078°
    const galPole = new THREE.Vector3();
    const galCenter = new THREE.Vector3();
    equatorialToEclipticScene(12.8573, 27.1283, 1, galPole);
    galPole.normalize();
    equatorialToEclipticScene(17.7611, -29.0078, 1, galCenter);
    galCenter.addScaledVector(galPole, -galCenter.dot(galPole)).normalize();
    const galEast = new THREE.Vector3().crossVectors(galPole, galCenter).normalize();

    // Real-sky inspired open-cluster & globular-cluster knot centers (galactic lon lDeg, lat bDeg, spreadDeg, isYoungOB)
    const clusterCenters: Array<readonly [number, number, number, boolean]> = [
      [166.6, -23.5, 1.4, true],  // Pleiades-like OB knot
      [209.0, -19.4, 2.2, true],  // Orion OB1 association
      [134.8, -3.7, 1.3, true],   // Double Cluster in Perseus
      [287.6, -0.6, 2.4, true],   // Carina OB star cloud
      [353.2, 0.7, 2.1, true],    // Scorpius / Butterfly region
      [75.5, 1.2, 2.6, true],     // Cygnus star cloud
      [6.0, -1.3, 2.8, false],    // Sagittarius Lagoon/M24 cloud
      [2.5, -3.4, 3.2, false],    // Baade's Window warm bulge knot
      [309.1, 14.9, 0.9, false],  // Omega Centauri globular knot
      [59.0, 40.9, 0.7, false],   // M13 Hercules globular knot
      [305.9, -44.9, 0.8, false], // 47 Tucanae globular knot
      [280.5, -32.9, 3.4, true],  // Large Magellanic Cloud direction
      [302.8, -44.3, 1.8, true],  // Small Magellanic Cloud direction
      [205.5, -1.7, 1.6, true],   // Rosette / Monoceros OB knot
    ];

    const fillUnresolvedDeepField = (startSlot: number) => {
      seedState = 0x2c1b3c6d;
      const rSphere = maxRadius * 0.992;
      for (let i = startSlot; i < starCount; i++) {
        const popRoll = nextRand();
        let isGalacticBand = false;
        let bv = 0.45;

        if (popRoll < 0.08) {
          // 8%: Open-cluster, globular-cluster, and Magellanic star-cloud knots
          isGalacticBand = true;
          const [lDeg, bDeg, spreadDeg, isYoungOB] =
            clusterCenters[Math.floor(nextRand() * clusterCenters.length)];
          const u1 = Math.max(1e-5, nextRand());
          const u2 = nextRand();
          const rad = Math.sqrt(-2.0 * Math.log(u1)) * spreadDeg * 0.48;
          const ang = u2 * Math.PI * 2;
          const lRad = THREE.MathUtils.degToRad(lDeg + Math.cos(ang) * rad);
          const bRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(bDeg + Math.sin(ang) * rad, -88, 88));
          const cosB = Math.cos(bRad);
          tempPos
            .copy(galCenter)
            .multiplyScalar(cosB * Math.cos(lRad))
            .addScaledVector(galEast, cosB * Math.sin(lRad))
            .addScaledVector(galPole, Math.sin(bRad))
            .multiplyScalar(rSphere);

          const magRoll = Math.pow(nextRand(), 2.3);
          sizes[i] = 1.2 + magRoll * 3.1;
          magnitudes[i] = 0.09 + magRoll * 0.34;
          bv = isYoungOB ? -0.25 + nextRand() * 0.55 : 0.42 + nextRand() * 0.95;
          starKinds[i] = isYoungOB && magRoll > 0.72 ? 1.0 : !isYoungOB && magRoll > 0.76 ? 2.0 : 0.0;
          depths[i] = 0.94 + nextRand() * 0.06;
        } else if (popRoll < 0.66) {
          // 58%: Unresolved IAU Galactic plane starlight band with Great Rift dark dust lanes
          isGalacticBand = true;
          const u1 = Math.max(1e-5, nextRand());
          const u2 = nextRand();
          const gauss = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
          const sigmaDeg = nextRand() < 0.66 ? 5.8 : 14.8;
          const bRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(gauss * sigmaDeg, -68, 68));
          let lRad = nextRand() * Math.PI * 2;
          if (nextRand() < 0.36) {
            lRad = (nextRand() - 0.5) * Math.PI * 0.90;
          }
          const cosB = Math.cos(bRad);
          tempPos
            .copy(galCenter)
            .multiplyScalar(cosB * Math.cos(lRad))
            .addScaledVector(galEast, cosB * Math.sin(lRad))
            .addScaledVector(galPole, Math.sin(bRad))
            .multiplyScalar(rSphere);

          // Multi-harmonic Great Rift & Cygnus-Aquila dark molecular dust-lane extinction
          const riftCenter = 0.012 * Math.sin(lRad * 3.0 + 0.4);
          const riftWave =
            0.48 +
            0.30 * Math.sin(lRad * 2.0 - 0.6) +
            0.22 * Math.cos(lRad * 5.0 + 1.2);
          const distFromRift = Math.abs(bRad - riftCenter);
          const dustAtten =
            distFromRift < 0.072
              ? 0.22 + 0.78 * THREE.MathUtils.smoothstep(distFromRift, 0.008, 0.072) * riftWave
              : 1.0;

          const centerBoost = 0.68 + 0.48 * Math.max(0, Math.cos(lRad));
          const magRoll = Math.pow(nextRand(), 2.8);
          sizes[i] = 1.0 + magRoll * 2.6;
          magnitudes[i] = (0.055 + magRoll * 0.25) * dustAtten * centerBoost;
          // Galactic bulge is warmer old K/G population; outer arms mix hot O/B blue-white & M dwarfs
          const nearBulge = Math.cos(lRad) > 0.45 && Math.abs(bRad) < 0.22;
          bv = nearBulge ? 0.38 + nextRand() * 1.15 : -0.28 + nextRand() * 1.55;
          starKinds[i] =
            magRoll > 0.88 && bv < 0.0
              ? 1.0
              : magRoll > 0.86 && bv > 1.2
                ? 2.0
                : magRoll > 0.94 && nextRand() < 0.35
                  ? 3.0
                  : 0.0;
          depths[i] = 0.90 + nextRand() * 0.10;
        } else {
          // 34%: Isotropic faint telescopic field stars (V = 6.5 .. 11.2) across full spectral range
          const z = nextRand() * 2.0 - 1.0;
          const phi = nextRand() * Math.PI * 2.0;
          const rXY = Math.sqrt(Math.max(0, 1.0 - z * z));
          tempPos.set(rXY * Math.cos(phi), z, rXY * Math.sin(phi)).multiplyScalar(rSphere);

          const magRoll = Math.pow(nextRand(), 3.0);
          sizes[i] = 0.95 + magRoll * 2.8;
          magnitudes[i] = 0.06 + magRoll * 0.29;
          // Realistic Salpeter/IMF-inspired B-V distribution (rich mix of K/M warm, G/F ivory, A/B blue-white)
          const spec = nextRand();
          bv =
            spec < 0.12
              ? -0.28 + nextRand() * 0.28
              : spec < 0.40
                ? 0.0 + nextRand() * 0.48
                : spec < 0.72
                  ? 0.48 + nextRand() * 0.45
                  : 0.93 + nextRand() * 0.85;
          starKinds[i] =
            magRoll > 0.88 && bv > 1.2
              ? 2.0
              : magRoll > 0.92 && bv < -0.05
                ? 1.0
                : magRoll > 0.95 && nextRand() < 0.4
                  ? 3.0
                  : 0.0;
          depths[i] = 0.84 + nextRand() * 0.16;
        }

        bvIndexToLinearRgb(bv, tempCol);
        const avg = (tempCol.r + tempCol.g + tempCol.b) / 3;
        const sat = 1.06;
        positions[i * 3] = tempPos.x;
        positions[i * 3 + 1] = tempPos.y;
        positions[i * 3 + 2] = tempPos.z;
        colors[i * 3] = THREE.MathUtils.clamp(avg + (tempCol.r - avg) * sat, 0, 1);
        colors[i * 3 + 1] = THREE.MathUtils.clamp(avg + (tempCol.g - avg) * sat, 0, 1);
        colors[i * 3 + 2] = THREE.MathUtils.clamp(avg + (tempCol.b - avg) * sat, 0, 1);
        phases[i] = nextRand() * Math.PI * 2.0;
        twinkleSpeeds[i] = starKinds[i] === 2.0 ? 0.35 + nextRand() * 0.65 : 0.75 + nextRand() * 1.45;
        seeds[i] = isGalacticBand ? 1.0 : 0.0;
        scintAmps[i] = starKinds[i] === 2.0 ? 0.22 : 0.11;
        vMags[i] = 6.4 + nextRand() * 4.8;
        bvColors[i] = bv;
        properMotions[i * 3] = (nextRand() - 0.5) * 0.08;
        properMotions[i * 3 + 1] = (nextRand() - 0.5) * 0.06;
        properMotions[i * 3 + 2] = (nextRand() - 0.5) * 0.08;
      }
    };

    // Reserve leading slots for verified J2000 catalog stars, then fill unresolved galactic & deep-field layer
    const initialCatalogCount = Math.min(brightCatalog.length, starCount);
    for (let k = 0; k < initialCatalogCount; k++) {
      const [ra, dec, mag, bv] = brightCatalog[k];
      writeCatalogStar(k, ra, dec, mag, bv);
      phases[k] = nextRand() * Math.PI * 2.0;
      twinkleSpeeds[k] = starKinds[k] === 2.0 ? 0.25 + nextRand() * 0.4 : 0.4 + nextRand() * 0.8;
      seeds[k] = 0.0;
    }
    fillUnresolvedDeepField(initialCatalogCount);

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const depthAttr = new THREE.BufferAttribute(depths, 1);
    const magAttr = new THREE.BufferAttribute(magnitudes, 1);
    const phaseAttr = new THREE.BufferAttribute(phases, 1);
    const speedAttr = new THREE.BufferAttribute(twinkleSpeeds, 1);
    const seedAttr = new THREE.BufferAttribute(seeds, 1);
    const scintAttr = new THREE.BufferAttribute(scintAmps, 1);
    const kindAttr = new THREE.BufferAttribute(starKinds, 1);
    const pmAttr = new THREE.BufferAttribute(properMotions, 3);

    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('aColor', colAttr);
    this.geometry.setAttribute('aSize', sizeAttr);
    this.geometry.setAttribute('aDepth', depthAttr);
    this.geometry.setAttribute('aMag', magAttr);
    this.geometry.setAttribute('aPhase', phaseAttr);
    this.geometry.setAttribute('aTwinkleSpeed', speedAttr);
    this.geometry.setAttribute('aSeed', seedAttr);
    this.geometry.setAttribute('aScintAmp', scintAttr);
    this.geometry.setAttribute('aStarKind', kindAttr);
    this.geometry.setAttribute('aProperMotion', pmAttr);
    const geom = this.geometry;
    geom.setDrawRange(0, starCount);

    const spatialIndex = new StarSpatialIndex(
      positions,
      properMotions,
      vMags,
      bvColors,
      starCount,
      initialCatalogCount
    );
    this.spatialIndex = spatialIndex;

    // True 3D real-star relativistic aberration streak layer (`LineSegments`) locked to the
    // actual brightest 2,200 catalog stars sitting in front of the camera (zero fake 2D lines).
    const WARP_STAR_CAP = Math.min(2200, starCount);
    const warpPositions = new Float32Array(WARP_STAR_CAP * 2 * 3);
    const warpColors = new Float32Array(WARP_STAR_CAP * 2 * 3);
    const warpMags = new Float32Array(WARP_STAR_CAP * 2);
    const warpEnds = new Float32Array(WARP_STAR_CAP * 2); // 0 = aberrated real star head, 1 = Lorentz tail
    const warpPms = new Float32Array(WARP_STAR_CAP * 2 * 3);
    const warpDepths = new Float32Array(WARP_STAR_CAP * 2);

    const fillWarpLines = (catalogLen: number) => {
      // Prioritize real J2000 bright stars first, then stride evenly through the galactic/field layer
      let outSlot = 0;
      const pushStarLine = (srcIdx: number) => {
        if (outSlot >= WARP_STAR_CAP) return;
        const s3 = srcIdx * 3;
        const d0 = outSlot * 2;
        const d1 = d0 + 1;
        for (let k = 0; k < 2; k++) {
          const dst = d0 + k;
          const dst3 = dst * 3;
          warpPositions[dst3] = positions[s3];
          warpPositions[dst3 + 1] = positions[s3 + 1];
          warpPositions[dst3 + 2] = positions[s3 + 2];
          warpColors[dst3] = colors[s3];
          warpColors[dst3 + 1] = colors[s3 + 1];
          warpColors[dst3 + 2] = colors[s3 + 2];
          warpPms[dst3] = properMotions[s3];
          warpPms[dst3 + 1] = properMotions[s3 + 1];
          warpPms[dst3 + 2] = properMotions[s3 + 2];
          warpMags[dst] = Math.min(1.8, magnitudes[srcIdx]);
          warpDepths[dst] = depths[srcIdx];
        }
        warpEnds[d0] = 0.0; // real star head
        warpEnds[d1] = 1.0; // relativistic aberration tail
        outSlot++;
      };

      const headCat = Math.min(catalogLen, Math.floor(WARP_STAR_CAP * 0.62));
      for (let i = 0; i < headCat; i++) pushStarLine(i);
      const remain = WARP_STAR_CAP - outSlot;
      const poolStart = Math.min(catalogLen, starCount - 1);
      const stride = Math.max(1, Math.floor((starCount - poolStart) / Math.max(1, remain)));
      for (let i = poolStart; i < starCount && outSlot < WARP_STAR_CAP; i += stride) {
        pushStarLine(i);
      }
      if (this.warpGeometry) {
        this.warpGeometry.setDrawRange(0, outSlot * 2);
      }
    };

    this.warpGeometry = new THREE.BufferGeometry();
    const wPosAttr = new THREE.BufferAttribute(warpPositions, 3);
    const wColAttr = new THREE.BufferAttribute(warpColors, 3);
    const wMagAttr = new THREE.BufferAttribute(warpMags, 1);
    const wEndAttr = new THREE.BufferAttribute(warpEnds, 1);
    const wPmAttr = new THREE.BufferAttribute(warpPms, 3);
    const wDepthAttr = new THREE.BufferAttribute(warpDepths, 1);
    this.warpGeometry.setAttribute('position', wPosAttr);
    this.warpGeometry.setAttribute('aColor', wColAttr);
    this.warpGeometry.setAttribute('aMag', wMagAttr);
    this.warpGeometry.setAttribute('aEnd', wEndAttr);
    this.warpGeometry.setAttribute('aProperMotion', wPmAttr);
    this.warpGeometry.setAttribute('aDepth', wDepthAttr);
    fillWarpLines(initialCatalogCount);

    this.warpMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uParallaxDelta: { value: new THREE.Vector3() },
        uParallaxScale: { value: 0.0 },
        uRelBeta: { value: 0.0 },
        uTravelDir: { value: new THREE.Vector3(0, 0, -1) },
        uEpochDeltaCenturies: { value: 0.0 },
        uExtragalacticMix: { value: 0.0 },
        uGlobalOpacity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aMag;
        attribute float aEnd;
        attribute vec3 aProperMotion;
        attribute float aDepth;

        uniform vec3 uParallaxDelta;
        uniform float uParallaxScale;
        uniform float uRelBeta;
        uniform vec3 uTravelDir;
        uniform float uEpochDeltaCenturies;
        uniform float uExtragalacticMix;
        uniform float uGlobalOpacity;

        varying vec3 vColor;
        varying float vAlpha;

        vec3 applyDoppler(vec3 baseCol, float doppler) {
          float shift = clamp(log2(max(0.2, doppler)), -1.8, 1.8);
          if (shift >= 0.0) {
            return mix(baseCol, vec3(0.66, 0.86, 1.0), clamp(shift * 0.58, 0.0, 0.78));
          }
          return mix(baseCol, vec3(1.0, 0.56, 0.28), clamp(-shift * 0.62, 0.0, 0.75));
        }

        void main() {
          float beta = clamp(uRelBeta, 0.0, 0.90);
          float rawShiftMag = length(uParallaxDelta);
          vec3 boundedDelta = rawShiftMag > 1e-4
            ? uParallaxDelta * (260.0 / (rawShiftMag + 260.0))
            : vec3(0.0);
          vec3 basePos =
            position + aProperMotion * uEpochDeltaCenturies - boundedDelta * (1.0 - aDepth) * uParallaxScale;

          float distR = max(1e-3, length(basePos));
          vec3 dHat = basePos / distR;
          vec3 vHat = normalize(uTravelDir);
          float cosT = clamp(dot(dHat, vHat), -1.0, 1.0);

          // Exact Lorentz stellar aberration: head stays on the real star, tail trails at lower beta
          // so every streak coincides strictly with the actual 3D star in front of your ship.
          float streakRamp = smoothstep(0.08, 0.82, beta);
          float streakSpan = streakRamp * (0.14 + 0.34 * beta);
          float effBeta = aEnd > 0.5 ? max(0.0, beta - streakSpan) : beta;
          float denom = max(0.08, 1.0 + effBeta * cosT);
          float cosTp = clamp((cosT + effBeta) / denom, -1.0, 1.0);
          float sinTp = sqrt(max(0.0, 1.0 - cosTp * cosTp));
          vec3 perp = dHat - vHat * cosT;
          float perpLen = length(perp);
          vec3 warpedDir = perpLen > 1e-5 ? (vHat * cosTp + (perp / perpLen) * sinTp) : dHat;

          float gamma = inversesqrt(max(0.04, 1.0 - beta * beta));
          float doppler = gamma * max(0.08, 1.0 + beta * cosT);
          // Tail fades cleanly to zero so streaks taper organically from the bright star head
          float headFade = aEnd > 0.5 ? 0.0 : 1.0;
          float magVis = clamp(0.32 + aMag * 0.72, 0.25, 1.0);
          float sinWeight = smoothstep(0.03, 0.32, sinTp);
          vAlpha = streakRamp * headFade * magVis * sinWeight * (1.0 - uExtragalacticMix * 0.85) * uGlobalOpacity;
          vColor = applyDoppler(aColor, doppler) * (1.15 + 0.45 * streakRamp);

          vec4 mvPos = modelViewMatrix * vec4(warpedDir * distR, 1.0);
          vec4 clipPos = projectionMatrix * mvPos;
          if (mvPos.z < 0.0 && clipPos.w > 1e-4) {
            clipPos.z = clipPos.w * 0.9997;
          }
          gl_Position = clipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec3 safeCol = clamp(vColor * vAlpha, vec3(0.0), vec3(2.5));
          gl_FragColor = vec4(safeCol, clamp(vAlpha, 0.0, 0.92));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.warpLines = new THREE.LineSegments(this.warpGeometry, this.warpMaterial);
    this.warpLines.name = 'true-star-warp-streaks';
    this.warpLines.frustumCulled = false;
    this.warpLines.visible = false;
    this.warpLines.renderOrder = -4;

    // Load real J2000 Hipparcos / HYG star catalog (~13,144 stars) via shared singleton cache
    void (async () => {
      try {
        const rows = await loadHygBrightCatalog();
        if (!Array.isArray(rows) || this.disposed) return;

        const maxCatalog = Math.min(rows.length, starCount);
        for (let i = 0; i < maxCatalog; i++) {
          const row = rows[i];
          if (Array.isArray(row)) {
            writeCatalogStar(i, row[0] ?? 0, row[1] ?? 0, row[2] ?? 5.5, row[3] ?? 0.35);
          } else if (row && typeof row === 'object') {
            const obj = row as HygCatalogObject;
            writeCatalogStar(
              i,
              obj.raHours ?? obj.ra ?? 0,
              obj.decDeg ?? obj.dec ?? 0,
              obj.mag ?? 5.5,
              obj.ci ?? obj.bv ?? 0.35
            );
          }
          seeds[i] = 0.0;
        }
        fillUnresolvedDeepField(maxCatalog);
        geom.setDrawRange(0, starCount);
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        depthAttr.needsUpdate = true;
        magAttr.needsUpdate = true;
        phaseAttr.needsUpdate = true;
        speedAttr.needsUpdate = true;
        seedAttr.needsUpdate = true;
        scintAttr.needsUpdate = true;
        kindAttr.needsUpdate = true;
        pmAttr.needsUpdate = true;
        fillWarpLines(maxCatalog);
        wPosAttr.needsUpdate = true;
        wColAttr.needsUpdate = true;
        wMagAttr.needsUpdate = true;
        wEndAttr.needsUpdate = true;
        wPmAttr.needsUpdate = true;
        wDepthAttr.needsUpdate = true;
        spatialIndex.rebuild(maxCatalog);
      } catch {
        // Keep built-in J2000 anchor stars + galactic background cleanly
      }
    })();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uThemeIntensity: { value: 1.0 },
        uPixelRatio: { value: 1.0 },
        uParallaxDelta: { value: new THREE.Vector3() },
        uParallaxScale: { value: 0.0 },
        uExtragalacticMix: { value: 0.0 },
        uGlobalOpacity: { value: 1.0 },
        uDensityBoost: { value: 0.45 },
        uRelBeta: { value: 0.0 },
        uTravelDir: { value: new THREE.Vector3(0, 0, -1) },
        uEpochDeltaCenturies: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aDepth;
        attribute float aMag;
        attribute float aPhase;
        attribute float aTwinkleSpeed;
        attribute float aSeed;
        attribute float aScintAmp;
        attribute float aStarKind;
        attribute vec3 aProperMotion;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uParallaxDelta;
        uniform float uParallaxScale;
        uniform float uExtragalacticMix;
        uniform float uGlobalOpacity;
        uniform float uDensityBoost;
        uniform float uRelBeta;
        uniform vec3 uTravelDir;
        uniform float uEpochDeltaCenturies;

        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vKind;
        varying float vPhase;
        varying vec2 vStretchDir;
        varying float vStretchAmt;

        vec3 applyDopplerShift(vec3 baseCol, float doppler) {
          // Physically motivated blackbody chromatic shift for D = gamma * (1 + beta * cos(theta))
          float shift = clamp(log2(max(0.2, doppler)), -1.8, 1.8);
          vec3 blueTint = vec3(0.62, 0.80, 1.0);
          vec3 violetTint = vec3(0.76, 0.72, 1.0);
          vec3 redTint = vec3(1.0, 0.54, 0.26);
          if (shift >= 0.0) {
            float t1 = clamp(shift * 0.65, 0.0, 1.0);
            float t2 = clamp((shift - 0.85) * 0.55, 0.0, 1.0);
            vec3 c = mix(baseCol, max(baseCol, blueTint), t1 * 0.72);
            return mix(c, violetTint, t2 * 0.42);
          } else {
            float tR = clamp(-shift * 0.7, 0.0, 1.0);
            return mix(baseCol, baseCol * redTint + redTint * 0.18, tR * 0.8);
          }
        }

        void main() {
          vKind = aStarKind;
          vPhase = aPhase;

          // Asynchronous multi-harmonic optical scintillation so stars subtly breathe and sparkle naturally
          float h1 = sin(uTime * aTwinkleSpeed + aPhase);
          float h2 = sin(uTime * aTwinkleSpeed * 1.61803 + aPhase * 2.31);
          float h3 = sin(uTime * aTwinkleSpeed * 0.43 + aPhase * 0.77);
          float wave = 0.50 * h1 + 0.32 * h2 + 0.18 * h3;
          float glint = pow(max(1e-4, 0.5 + 0.5 * sin(uTime * aTwinkleSpeed * 0.87 + aPhase * 3.17)), 7.0)
                        * smoothstep(0.55, 1.45, aMag) * 0.24;
          vTwinkle = clamp(1.0 + wave * aScintAmp + glint, 0.72, 1.42);

          // Dark-adapted zoom-out exposure: faint deep-field stars progressively emerge as you zoom out
          float faintFactor = 1.0 - smoothstep(0.18, 0.72, aMag);
          float zoomDensityReveal = mix(mix(0.42, 1.0, 1.0 - faintFactor), 1.0 + faintFactor * 0.65, uDensityBoost);

          // As camera pulls outside the Milky Way disk, fade out the inner galactic plane band (aSeed == 1.0)
          // while preserving rich isotropic deep-space stars around the galaxy
          float bandMask = mix(1.0, 1.0 - aSeed * 0.92, uExtragalacticMix);
          float scaledMag = mix(aMag * zoomDensityReveal, min(aMag * 1.15, 0.58) * 0.68, uExtragalacticMix);

          float rawShiftMag = length(uParallaxDelta);
          vec3 boundedDelta = rawShiftMag > 1e-4
            ? uParallaxDelta * (260.0 / (rawShiftMag + 260.0))
            : vec3(0.0);
          vec3 shiftedPos =
            position + aProperMotion * uEpochDeltaCenturies - boundedDelta * (1.0 - aDepth) * uParallaxScale;

          // Special-Relativistic Stellar Aberration, Doppler Shift & Per-Star Optical Elongation
          // cos(theta') = (cos(theta) + beta) / (1 + beta * cos(theta))
          // D = gamma * (1 + beta * cos(theta))
          float doppler = 1.0;
          float relSizeBoost = 1.0;
          float sinTpOut = 0.0;
          vec3 vHatWorld = normalize(uTravelDir);
          float beta = clamp(uRelBeta, 0.0, 0.90);
          if (beta > 0.002) {
            float distR = length(shiftedPos);
            if (distR > 1e-3) {
              vec3 dHat = shiftedPos / distR;
              float cosT = clamp(dot(dHat, vHatWorld), -1.0, 1.0);
              float denom = max(0.08, 1.0 + beta * cosT);
              float cosTp = clamp((cosT + beta) / denom, -1.0, 1.0);
              float sinTp = sqrt(max(0.0, 1.0 - cosTp * cosTp));
              sinTpOut = sinTp;
              vec3 perp = dHat - vHatWorld * cosT;
              float perpLen = length(perp);
              vec3 warpedDir = perpLen > 1e-5
                ? (vHatWorld * cosTp + (perp / perpLen) * sinTp)
                : dHat;
              shiftedPos = warpedDir * distR;

              float gamma = inversesqrt(max(0.04, 1.0 - beta * beta));
              doppler = gamma * denom;
              // Softly tonemapped relativistic headlight beaming + subtle peripheral fade behind
              float beam = clamp(pow(max(1e-4, doppler), 0.72), 0.24, 2.55);
              scaledMag *= beam;
              relSizeBoost = clamp(0.84 + 0.26 * doppler, 0.68, 1.55);
            }
          }

          vColor = beta > 0.002 ? applyDopplerShift(aColor, doppler) : aColor;
          vMag = scaledMag * bandMask * uGlobalOpacity;

          // Delicate 4-point telescopic spider diffraction cross on bright anchor stars
          vFlare = smoothstep(0.92, 1.62, aMag) * (1.0 - uExtragalacticMix * 0.65) * (0.9 + glint * 1.4);

          vec4 mvPosition = modelViewMatrix * vec4(shiftedPos, 1.0);
          float viewDist = max(140.0, -mvPosition.z);
          vec4 clipPos = projectionMatrix * mvPosition;

          // Compute exact screen-space radial direction away from the relativistic velocity apex
          vStretchDir = vec2(1.0, 0.0);
          vStretchAmt = 0.0;
          if (beta > 0.05 && mvPosition.z < -1.0) {
            vec3 apexPos = vHatWorld * length(shiftedPos);
            vec4 apexClip = projectionMatrix * (modelViewMatrix * vec4(apexPos, 1.0));
            vec2 starNdc = clipPos.xy / max(0.001, abs(clipPos.w));
            vec2 apexNdc = apexClip.xy / max(0.001, abs(apexClip.w));
            // If apex is behind the camera, flip radial sign so stars converge toward the anti-apex
            float signFlip = apexClip.w >= 0.0 ? 1.0 : -1.0;
            vec2 radial = (starNdc - apexNdc) * signFlip;
            // gl_PointCoord.y runs top-to-bottom whereas NDC.y runs bottom-to-top
            vec2 pcRadial = vec2(radial.x, -radial.y);
            float rLen = length(pcRadial);
            if (rLen > 1e-4) {
              vStretchDir = pcRadial / rLen;
              float betaRamp = smoothstep(0.05, 0.85, beta);
              // Transverse angular rate peaks around sin(theta') near 1 and vanishes directly at apex
              float depthWeight = mix(0.65, 1.35, 1.0 - aDepth);
              vStretchAmt = clamp(betaRamp * sinTpOut * depthWeight * 4.8, 0.0, 4.6);
            }
          }

          float kindSizeMult = aStarKind > 2.5 ? 1.25 : (aStarKind > 0.5 ? 1.14 : 0.94);
          float sizeExtraScale = mix(1.0, 0.74, uExtragalacticMix);
          float sizeShimmer = 0.95 + 0.05 * vTwinkle;
          float basePt = aSize * 0.72 * kindSizeMult * sizeExtraScale * sizeShimmer * relSizeBoost * uPixelRatio * (1180.0 / viewDist);
          float maxPt = mix(11.4, 4.2, uExtragalacticMix) * (1.0 + vStretchAmt * 0.62);
          gl_PointSize = clamp(
            basePt * (1.0 + vStretchAmt * 0.72),
            0.85,
            min(44.0 * uPixelRatio, maxPt)
          );
          if (mvPosition.z < 0.0) {
            clipPos.z = clipPos.w * 0.9998;
          }
          gl_Position = clipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uThemeIntensity;
        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vKind;
        varying float vPhase;
        varying vec2 vStretchDir;
        varying float vStretchAmt;

        void main() {
          if (vMag <= 0.003) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          // Anisotropically stretch each individual real star along its exact relativistic aberration vector
          float along = dot(uv, vStretchDir);
          float across = dot(uv, vec2(-vStretchDir.y, vStretchDir.x));
          float stretchScale = 1.0 + vStretchAmt * 1.65;
          vec2 warpedUv = vStretchAmt > 0.02
            ? vec2(along / stretchScale, across * (1.0 + vStretchAmt * 0.62))
            : uv;
          float d = length(warpedUv) * 2.0;
          if (d > 1.0) discard;

          float edgeFade = smoothstep(1.0, 0.45, d);
          vec3 col = vColor;
          float shapeLum = 0.0;

          float r2 = d * d;
          if (vKind > 2.5) {
            // Class 3: Tight contrasting visual binary star pair (primary + secondary companion)
            float ca = cos(vPhase);
            float sa = sin(vPhase);
            vec2 sep = vec2(ca, sa) * 0.16;
            float d1 = length((uv - sep) * 2.0);
            float d2 = length((uv + sep) * 2.0);
            float pCore = exp(-d1 * d1 * 72.0) + pow(1.0 + d1 * d1 * 18.0, -2.1) * 0.22;
            float sCore = (exp(-d2 * d2 * 88.0) + pow(1.0 + d2 * d2 * 22.0, -2.2) * 0.16) * 0.64;
            vec3 compCol = vColor.r > vColor.b ? vec3(0.74, 0.89, 1.0) : vec3(1.0, 0.86, 0.68);
            shapeLum = (pCore + sCore) * edgeFade;
            float blend = sCore / max(1e-4, pCore + sCore);
            col = mix(mix(vColor, vec3(1.0), clamp(pCore * 0.78, 0.0, 0.95)), compCol, blend);
          } else if (vKind > 1.5) {
            // Class 2: Evolved K/M red-orange giant / supergiant (Airy core + warm Moffat aura)
            float core = exp(-r2 * 60.0);
            float warmCorona = pow(1.0 + r2 * 11.5, -1.95) * 0.34 * edgeFade;
            shapeLum = core + warmCorona;
            vec3 warmAmber = mix(vColor, vec3(1.0, 0.85, 0.68), 0.32);
            col = mix(warmAmber, vec3(1.0, 0.98, 0.92), clamp(core * 0.86, 0.0, 0.96));
          } else if (vKind > 0.5) {
            // Class 1: Hot O/B blue supergiant (incandescent core + sapphire Moffat halo + 1st Airy ring)
            float core = exp(-r2 * 68.0);
            float halo = pow(1.0 + r2 * 13.0, -2.0) * 0.30 * edgeFade;
            float airyRing = exp(-pow((d - 0.33) * 18.5, 2.0)) * 0.08 * edgeFade;
            shapeLum = core + halo + airyRing;
            vec3 sapphire = mix(vColor, vec3(0.68, 0.85, 1.0), 0.35);
            col = mix(sapphire, vec3(1.0), clamp(core * 0.88, 0.0, 0.97));
          } else {
            // Class 0: Razor-sharp main-sequence Airy + Moffat pinpoint
            float core = exp(-r2 * 76.0);
            float halo = pow(1.0 + r2 * 16.5, -2.15) * 0.20 * edgeFade;
            shapeLum = core + halo;
            col = mix(vColor, vec3(1.0), clamp(core * 0.82, 0.0, 0.95));
          }

          // Delicate 4-point telescopic spider diffraction cross on bright anchors
          if (vFlare > 0.01) {
            float ax = abs(uv.x) * 2.0;
            float ay = abs(uv.y) * 2.0;
            float spikeH = exp(-ay * 48.0) * exp(-ax * 3.5);
            float spikeV = exp(-ax * 48.0) * exp(-ay * 3.5);
            shapeLum += (spikeH + spikeV) * 0.34 * vFlare * edgeFade;
          }

          // Energy-conserving brightness balance when elongated so individual stretched stars stay crisp
          float stretchEnergy = 1.0 / (1.0 + vStretchAmt * 0.14);
          float lum = shapeLum * vMag * vTwinkle * 0.96 * stretchEnergy;
          vec3 safeOut = clamp(col * uThemeIntensity * lum, vec3(0.0), vec3(4.0));
          gl_FragColor = vec4(safeOut, clamp(lum, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'distant-star-field';
    this.points.frustumCulled = false;
    this.points.renderOrder = -5;
  }

  /**
   * Updates parallax relative to the camera's anchoring infinity boundary, scale-dependent opacity,
   * and special-relativistic aberration + Doppler shift (beta = v/c along travelDir).
   * Zero per-frame heap allocations.
   */
  public update(
    cameraWorldPos: THREE.Vector3,
    anchorInfinityPos: THREE.Vector3,
    elapsedTime: number,
    themeIntensity: number,
    pixelRatio: number,
    parallaxGain = 1.0,
    extragalacticMix = 0.0,
    globalOpacity = 1.0,
    densityBoost = 0.45,
    relBeta = 0.0,
    travelDir?: THREE.Vector3,
    epochDeltaCenturies = 0.0
  ): void {
    this.points.position.copy(cameraWorldPos);
    this._parallaxDelta.subVectors(cameraWorldPos, anchorInfinityPos);
    this.lastEpochCenturies = epochDeltaCenturies;

    this.material.uniforms.uParallaxDelta.value.copy(this._parallaxDelta);
    this.material.uniforms.uParallaxScale.value = 0.30 * parallaxGain;
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uThemeIntensity.value = 0.92 + (themeIntensity - 1.0) * 0.45;
    this.material.uniforms.uPixelRatio.value = pixelRatio;
    this.material.uniforms.uExtragalacticMix.value = extragalacticMix;
    this.material.uniforms.uGlobalOpacity.value = globalOpacity;
    this.material.uniforms.uDensityBoost.value = densityBoost;
    const clampedBeta = THREE.MathUtils.clamp(relBeta, 0, 0.90);
    this.material.uniforms.uRelBeta.value = clampedBeta;
    this.material.uniforms.uEpochDeltaCenturies.value = epochDeltaCenturies;
    if (travelDir && travelDir.lengthSq() > 1e-6) {
      this.material.uniforms.uTravelDir.value.copy(travelDir).normalize();
      this.warpMaterial.uniforms.uTravelDir.value.copy(this.material.uniforms.uTravelDir.value);
    }

    // Keep true 3D star-aligned Lorentz warp streaks locked to the exact same star origin
    this.warpLines.position.copy(cameraWorldPos);
    this.warpLines.visible = this.points.visible && clampedBeta > 0.085 && globalOpacity > 0.06;
    if (this.warpLines.visible) {
      this.warpMaterial.uniforms.uParallaxDelta.value.copy(this._parallaxDelta);
      this.warpMaterial.uniforms.uParallaxScale.value = 0.30 * parallaxGain;
      this.warpMaterial.uniforms.uRelBeta.value = clampedBeta;
      this.warpMaterial.uniforms.uEpochDeltaCenturies.value = epochDeltaCenturies;
      this.warpMaterial.uniforms.uExtragalacticMix.value = extragalacticMix;
      this.warpMaterial.uniforms.uGlobalOpacity.value = globalOpacity;
    }
  }

  public pickStarByDirection(rayDir: THREE.Vector3, maxAngleRad = 0.018): PickedSkyStar | null {
    if (this.disposed) return null;
    return this.spatialIndex.pickByDirection(
      rayDir.x,
      rayDir.y,
      rayDir.z,
      this.lastEpochCenturies,
      maxAngleRad
    );
  }

  public dispose(): void {
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
    this.warpGeometry.dispose();
    this.warpMaterial.dispose();
  }
}
