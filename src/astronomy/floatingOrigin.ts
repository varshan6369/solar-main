/**
 * Double-precision (Float64) Floating-Origin Universe Kernel.
 * All astronomical positions, velocities, and camera states live in true physical
 * meters / AU / parsecs; camera subtraction runs in Float64 on the CPU before uploading
 * small Float32 camera-relative coordinates to WebGL2 (eliminating jitter & z-fighting).
 */

export const AU_METERS = 149_597_870_700;
export const AU_KM = 149_597_870.7;
export const PARSEC_METERS = 3.0856775814913673e16;
export const LY_METERS = 9.4607304725808e15;
export const MPC_METERS = PARSEC_METERS * 1e6;
export const GLY_METERS = LY_METERS * 1e9;
export const SOLAR_RADIUS_M = 696_340_000;
export const EARTH_RADIUS_M = 6_371_000;
export const MOON_MEAN_DISTANCE_M = 384_400_000;
export const SPEED_OF_LIGHT_MS = 299_792_458;
export const J2000_OBLIQUITY_RAD = (23.439291111 * Math.PI) / 180;

export type UniverseOriginFrame = 'heliocentric' | 'local-body' | 'galactocentric';

export type AutoMarkerPhase = 'reticle' | 'crossfade' | 'geometry';

export interface Vec3d {
  x: number;
  y: number;
  z: number;
}

export interface FloatingOriginFrame {
  frame: UniverseOriginFrame;
  cameraPosM: Vec3d;
  activeAnchorId: string | null;
  metersPerUnit: number;
}

export interface AutoMarkerState {
  angularDiameterRad: number;
  pixelDiameter: number;
  phase: AutoMarkerPhase;
  markerOpacity: number;
  geometryOpacity: number;
}

/**
 * Exact IAU/Hipparcos J2000 ICRS Equatorial -> Galactic rotation matrix (row-major).
 * Transforms unit vector [x_eq, y_eq, z_eq] into [x_gal, y_gal, z_gal] where +X points
 * toward the Galactic Center (Sgr A*, l=0, b=0) and +Z points toward the North Galactic Pole.
 */
export const ICRS_TO_GALACTIC_MATRIX: readonly [
  number, number, number,
  number, number, number,
  number, number, number,
] = [
  -0.0548755604162154, -0.8734370902348850, -0.4838350155487132,
   0.4941094278755837, -0.4448296299600112,  0.7469822444972189,
  -0.8676661490190047, -0.1980763734312015,  0.4559837761750669,
];

/** Converts ICRS right ascension (deg), declination (deg), and distance into Cartesian Vec3d. */
export function icrsSphericalToCartesian(raDeg: number, decDeg: number, dist = 1): Vec3d {
  const ra = (raDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const cosDec = Math.cos(dec);
  return {
    x: dist * cosDec * Math.cos(ra),
    y: dist * cosDec * Math.sin(ra),
    z: dist * Math.sin(dec),
  };
}

/** Converts Cartesian ICRS vector to Galactic coordinates using the exact IAU J2000 matrix. */
export function icrsToGalactic(v: Vec3d): Vec3d {
  const m = ICRS_TO_GALACTIC_MATRIX;
  return {
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
  };
}

/** Inverse transform (Galactic -> ICRS) using transpose of orthonormal IAU matrix. */
export function galacticToIcrs(v: Vec3d): Vec3d {
  const m = ICRS_TO_GALACTIC_MATRIX;
  return {
    x: m[0] * v.x + m[3] * v.y + m[6] * v.z,
    y: m[1] * v.x + m[4] * v.y + m[7] * v.z,
    z: m[2] * v.x + m[5] * v.y + m[8] * v.z,
  };
}

/** Converts ICRS equatorial Cartesian vector to J2000 heliocentric ecliptic Cartesian vector. */
export function icrsToEclipticJ2000(v: Vec3d): Vec3d {
  const cosE = Math.cos(J2000_OBLIQUITY_RAD);
  const sinE = Math.sin(J2000_OBLIQUITY_RAD);
  return {
    x: v.x,
    y: v.y * cosE + v.z * sinE,
    z: -v.y * sinE + v.z * cosE,
  };
}

/** Converts J2000 ecliptic Cartesian vector back to ICRS equatorial Cartesian vector. */
export function eclipticJ2000ToIcrs(v: Vec3d): Vec3d {
  const cosE = Math.cos(J2000_OBLIQUITY_RAD);
  const sinE = Math.sin(J2000_OBLIQUITY_RAD);
  return {
    x: v.x,
    y: v.y * cosE - v.z * sinE,
    z: v.y * sinE + v.z * cosE,
  };
}

/** Converts Galactic Cartesian (x=GC, y=rot, z=NGP) into Galactic longitude/latitude (deg). */
export function galacticCartesianToLonLat(v: Vec3d): { lDeg: number; bDeg: number; dist: number } {
  const dist = Math.hypot(v.x, v.y, v.z);
  if (dist < 1e-18) return { lDeg: 0, bDeg: 0, dist: 0 };
  let lDeg = (Math.atan2(v.y, v.x) * 180) / Math.PI;
  if (lDeg < 0) lDeg += 360;
  const bDeg = (Math.asin(Math.max(-1, Math.min(1, v.z / dist))) * 180) / Math.PI;
  return { lDeg, bDeg, dist };
}

/**
 * Exact Float64 floating-origin transform into camera-relative WebGL coordinates.
 * Preserves full 53-bit precision before narrowing to GPU Float32.
 */
export function worldToCameraRelative(
  worldPosM: Vec3d,
  cameraPosM: Vec3d,
  metersPerUnit = 1,
  out: Vec3d = { x: 0, y: 0, z: 0 }
): Vec3d {
  const inv = metersPerUnit > 0 ? 1 / metersPerUnit : 1;
  out.x = (worldPosM.x - cameraPosM.x) * inv;
  out.y = (worldPosM.y - cameraPosM.y) * inv;
  out.z = (worldPosM.z - cameraPosM.z) * inv;
  return out;
}

/**
 * True 1:1 AU-to-meters helper preserving exact physical ratios (zero auToSceneRadius compression).
 */
export function eclipticAuToMetersVec3(xAU: number, yAU: number, zAU: number): Vec3d {
  // Three.js convention: Y = ecliptic north (+zAU), X = vernal equinox (+xAU), Z = -yAU
  return {
    x: xAU * AU_METERS,
    y: zAU * AU_METERS,
    z: -yAU * AU_METERS,
  };
}

/**
 * Computes exact angular diameter (radians) of a sphere of radius `radiusM` at `distanceM`.
 */
export function computeAngularDiameterRad(radiusM: number, distanceM: number): number {
  if (!(radiusM > 0) || !(distanceM > 0)) return 0;
  if (distanceM <= radiusM) return Math.PI;
  return 2 * Math.asin(Math.min(1, radiusM / distanceM));
}

/**
 * Smart auto-marker state for true 1:1 viewing:
 * - Below 3.5 px screen diameter: crisp optical reticle marker (`reticle`).
 * - Between 3.5 px and 14 px: smooth cross-fade into real 3D geometry (`crossfade`).
 * - Above 14 px: full lit PBR geometry with reticle completely faded out (`geometry`).
 */
export function computeAutoMarkerState(
  radiusM: number,
  distanceM: number,
  viewportHeightPx: number,
  verticalFovDeg: number
): AutoMarkerState {
  const angularDiameterRad = computeAngularDiameterRad(radiusM, distanceM);
  const fovRad = Math.max(1e-4, (verticalFovDeg * Math.PI) / 180);
  const halfTan = Math.tan(fovRad * 0.5);
  const pixelDiameter =
    viewportHeightPx > 0
      ? (Math.tan(Math.min(Math.PI * 0.49, angularDiameterRad * 0.5)) / halfTan) * viewportHeightPx
      : 0;

  if (pixelDiameter <= 3.5) {
    return {
      angularDiameterRad,
      pixelDiameter,
      phase: 'reticle',
      markerOpacity: 1,
      geometryOpacity: 0.25,
    };
  }
  if (pixelDiameter < 14) {
    const t = (pixelDiameter - 3.5) / (14 - 3.5);
    const smooth = t * t * (3 - 2 * t);
    return {
      angularDiameterRad,
      pixelDiameter,
      phase: 'crossfade',
      markerOpacity: 1 - smooth,
      geometryOpacity: 0.25 + 0.75 * smooth,
    };
  }
  return {
    angularDiameterRad,
    pixelDiameter,
    phase: 'geometry',
    markerOpacity: 0,
    geometryOpacity: 1,
  };
}

/**
 * Scale-adaptive logarithmic flight speed in m/s based on altitude above nearest body surface.
 * Feels identical 10 meters from a spacecraft, in orbit around Mars, or crossing the Local Group.
 */
export function computeScaleAdaptiveSpeedMs(
  nearestAltitudeM: number,
  throttleFactor = 1.0
): number {
  const safeAlt = Math.max(1, nearestAltitudeM);
  const clampedThrottle = Math.max(0.01, Math.min(20, throttleFactor));
  // Smooth baseline: ~0.45 * altitude/sec, bounded below by 2 m/s and above by 100 Mly/s
  const raw = Math.max(2.0, safeAlt * 0.45) * clampedThrottle;
  return Math.min(raw, 1e8 * LY_METERS);
}

/** Computes exact light-travel time in seconds across `distanceM`. */
export function computeLightTimeSeconds(distanceM: number): number {
  return Math.max(0, distanceM) / SPEED_OF_LIGHT_MS;
}

/** Formats physical distance cleanly across 26 orders of magnitude (m -> km -> AU -> ly -> Mly -> Gly). */
export function formatPrecisionDistance(distanceM: number): string {
  const d = Math.max(0, distanceM);
  if (d < 1000) return `${d.toFixed(d < 10 ? 1 : 0)} m`;
  if (d < 1e7) return `${(d / 1000).toLocaleString('en-US', { maximumFractionDigits: d < 1e5 ? 1 : 0 })} km`;
  if (d < 0.05 * LY_METERS) return `${(d / AU_METERS).toFixed(d < 10 * AU_METERS ? 4 : 2)} AU`;
  if (d < 1e6 * LY_METERS) {
    const ly = d / LY_METERS;
    return `${ly.toLocaleString('en-US', { maximumFractionDigits: ly < 100 ? 2 : 0 })} ly`;
  }
  if (d < GLY_METERS) return `${(d / (1e6 * LY_METERS)).toFixed(2)} Mly`;
  return `${(d / GLY_METERS).toFixed(2)} Gly`;
}

/** Formats light travel time cleanly (ms / s / min s / hr m / yr). */
export function formatLightTime(seconds: number): string {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  if (seconds < 86400 * 2) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  const yr = seconds / (365.25 * 86400);
  if (yr < 1e6) return `${yr.toLocaleString('en-US', { maximumFractionDigits: yr < 100 ? 2 : 0 })} yr`;
  return `${(yr / 1e6).toFixed(2)} Myr`;
}

/** Computes exact Float64 Euclidean distance between two vectors. */
export function distanceVec3d(a: Vec3d, b: Vec3d): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Angular separation in degrees between two vectors from the origin. */
export function angularSeparationDeg(a: Vec3d, b: Vec3d): number {
  const ma = Math.hypot(a.x, a.y, a.z);
  const mb = Math.hypot(b.x, b.y, b.z);
  if (ma < 1e-18 || mb < 1e-18) return 0;
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (ma * mb);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}
