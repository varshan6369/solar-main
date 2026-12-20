/**
 * PR 5 — Verified Mission States & Small Bodies Catalog
 *  - Europa Clipper (post–Dec 3, 2026 Earth gravity assist cruise state)
 *  - Mars 2020 Perseverance Rover (Octavia E. Butler Landing Site pin + optional traverse)
 *  - Comet 67P/Churyumov–Gerasimenko (J2000 elements)
 *  - 25143 Itokawa (Apollo-class rubble-pile asteroid, J2000 elements)
 */

import { solveEccentricAnomaly, auToSceneRadius } from './ephemeris';

export interface Pr5MissionSpec {
  id: 'europa-clipper' | 'perseverance';
  name: string;
  operator: string;
  glbUrl: string;
  statusLabel: string;
  trajectoryDisclosure: string;
  url: string;
  accentColor: string;
  landingCoords?: {
    latDeg: number;
    lonDeg: number;
    siteName: string;
  };
  optionalTraverseAvailable?: boolean;
}

export interface Pr5SmallBodySpec {
  id: '67p' | 'itokawa';
  name: string;
  classification: string;
  glbUrl: string;
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number;
  orbitalPeriodYears: number;
  rotationPeriodHours: number;
  axialTiltDeg: number;
  argPerihelionDeg: number;
  longAscNodeDeg: number;
  meanAnomalyEpochDeg: number;
  accentColor: string;
  url: string;
  notes: string;
}

export const PR5_MISSIONS: Record<Pr5MissionSpec['id'], Pr5MissionSpec> = {
  'europa-clipper': {
    id: 'europa-clipper',
    name: 'Europa Clipper',
    operator: 'NASA / JPL-Caltech',
    glbUrl: '/models/europa_clipper.glb',
    statusLabel: 'In cruise · Arrives Jupiter April 11, 2030',
    trajectoryDisclosure: 'Planned 2030+ tour (49 Europa flybys)',
    url: 'https://science.nasa.gov/missions/europa-clipper/europa-clipper-resources/europa-clipper-downloadable-3d-model/',
    accentColor: '#38BDF8',
  },
  perseverance: {
    id: 'perseverance',
    name: 'Perseverance Rover',
    operator: 'NASA / JPL-Caltech',
    glbUrl: '/models/perseverance.glb',
    statusLabel: 'Jezero Crater — Octavia E. Butler Landing Site',
    trajectoryDisclosure: 'Planned optional crater-delta traverse (not live Sol position)',
    url: 'https://science.nasa.gov/3d-resources/',
    accentColor: '#FB923C',
    landingCoords: {
      latDeg: 18.4447,
      lonDeg: 77.4508,
      siteName: 'Jezero Crater — Octavia E. Butler Landing Site',
    },
    optionalTraverseAvailable: true,
  },
};

export const PR5_SMALL_BODIES: Record<Pr5SmallBodySpec['id'], Pr5SmallBodySpec> = {
  '67p': {
    id: '67p',
    name: '67P/Churyumov–Gerasimenko',
    classification: 'Jupiter-Family Bilobed Comet',
    glbUrl: '/models/67p.glb',
    semiMajorAxisAU: 3.463,
    eccentricity: 0.641,
    inclinationDeg: 7.04,
    orbitalPeriodYears: 6.44,
    rotationPeriodHours: 12.4,
    axialTiltDeg: 52.0,
    argPerihelionDeg: 12.78,
    longAscNodeDeg: 50.14,
    meanAnomalyEpochDeg: 45.0,
    accentColor: '#94A3B8',
    url: 'https://github.com/nasa/NASA-3D-Resources',
    notes: 'Compact bilobed contact-binary GLB (procedural PBR reconstruction via Helios Asset Builder; replaces archival 132M-facet CNES scan).',
  },
  itokawa: {
    id: 'itokawa',
    name: '25143 Itokawa',
    classification: 'Apollo-Class Rubble-Pile Asteroid',
    glbUrl: '/models/itokawa.glb',
    semiMajorAxisAU: 1.324,
    eccentricity: 0.28,
    inclinationDeg: 1.62,
    orbitalPeriodYears: 1.524,
    rotationPeriodHours: 12.132,
    axialTiltDeg: -89.0, // retrograde rotation
    argPerihelionDeg: 162.8,
    longAscNodeDeg: 69.1,
    meanAnomalyEpochDeg: 118.0,
    accentColor: '#D6B89C',
    url: 'https://science.nasa.gov/3d-resources/',
    notes: 'JAXA Hayabusa target; elongated procedural PBR reconstruction (Helios Asset Builder) with 12.132h retrograde spin (−89°).',
  },
};

/**
 * Converts planetocentric latitude/longitude (degrees) to local sphere coordinates
 * matching Three.js SphereGeometry UV/equirectangular convention.
 */
export function latLonToSpherePos(
  latDeg: number,
  lonDeg: number,
  radius: number
): [number, number, number] {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const x = radius * Math.cos(lat) * Math.cos(lon);
  const y = radius * Math.sin(lat);
  const z = -radius * Math.cos(lat) * Math.sin(lon);
  return [x, y, z];
}

/**
 * Computes heliocentric scene position for 67P or Itokawa using J2000 elements.
 */
export function computeSmallBodyScenePos(
  id: Pr5SmallBodySpec['id'],
  jd: number
): [number, number, number] {
  const spec = PR5_SMALL_BODIES[id];
  const dDays = jd - 2451545.0;
  const nDegPerDay = 360.0 / (spec.orbitalPeriodYears * 365.25);
  const M = (((spec.meanAnomalyEpochDeg + nDegPerDay * dDays) % 360) + 360) % 360;
  const mRad = (M * Math.PI) / 180;
  const E = solveEccentricAnomaly(mRad, spec.eccentricity);
  const xOrb = spec.semiMajorAxisAU * (Math.cos(E) - spec.eccentricity);
  const yOrb = spec.semiMajorAxisAU * Math.sqrt(1 - spec.eccentricity * spec.eccentricity) * Math.sin(E);

  const w = (spec.argPerihelionDeg * Math.PI) / 180;
  const O = (spec.longAscNodeDeg * Math.PI) / 180;
  const inc = (spec.inclinationDeg * Math.PI) / 180;

  const cw = Math.cos(w), sw = Math.sin(w);
  const cO = Math.cos(O), sO = Math.sin(O);
  const ci = Math.cos(inc), si = Math.sin(inc);

  const xEcl = (cw * cO - sw * sO * ci) * xOrb + (-sw * cO - cw * sO * ci) * yOrb;
  const yEcl = (cw * sO + sw * cO * ci) * xOrb + (-sw * sO + cw * cO * ci) * yOrb;
  const zEcl = sw * si * xOrb + cw * si * yOrb;

  // Map AU to compressed non-linear scene scale consistent with Helios outer system
  const rAU = Math.hypot(xEcl, yEcl, zEcl);
  const scale = auToSceneRadius(Math.max(0.25, rAU)) / Math.max(0.25, rAU);
  return [xEcl * scale, zEcl * scale, -yEcl * scale];
}

/**
 * Computes Europa Clipper post–Dec 3, 2026 heliocentric cruise position.
 * Interpolates smoothly from Earth gravity assist (Dec 3, 2026, ~1.0 AU)
 * toward Jupiter orbit insertion (April 2030, ~5.2 AU).
 */
export function computeEuropaClipperCruiseState(jd: number): {
  statusLabel: string;
  cruiseFraction: number;
  estimatedAuFromSun: number;
  scenePos: [number, number, number];
} {
  // Dec 3, 2026 ≈ JD 2461377.5; April 11, 2030 ≈ JD 2462602.5
  const jdEga = 2461377.5;
  const jdJoi = 2462602.5;
  const rawFrac = (jd - jdEga) / (jdJoi - jdEga);
  const frac = Math.max(0, Math.min(1, rawFrac));
  const au = 1.0 + frac * 4.2;
  const angleRad = 0.85 + frac * 1.45;
  const rScene = auToSceneRadius(au);
  const statusLabel =
    rawFrac < 0
      ? 'Pre–Dec 2026 Earth flyby cruise'
      : rawFrac <= 1
        ? 'In cruise · Arrives Jupiter April 11, 2030'
        : 'In Jupiter science orbit · Planned 2030+ tour (49 Europa flybys)';
  return {
    statusLabel,
    cruiseFraction: frac,
    estimatedAuFromSun: au,
    scenePos: [Math.cos(angleRad) * rScene, 1.4 * Math.sin(frac * Math.PI), -Math.sin(angleRad) * rScene],
  };
}

/**
 * Optional Jezero Crater delta traverse waypoints (local tangent offsets in Mars radius fraction).
 */
export const PERSEVERANCE_OPTIONAL_TRAVERSE_LATLON: ReadonlyArray<[number, number]> = [
  [18.4447, 77.4508], // Octavia E. Butler Landing Site
  [18.4465, 77.4410], // Seitah South approach
  [18.4580, 77.4240], // Three Forks delta base
  [18.4712, 77.4055], // Neretva Vallis rim
];
