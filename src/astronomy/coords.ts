/**
 * ICRS J2000 Astrometric Coordinate & Kinematical Conversions for Helios Tier 2 (Stellar Neighborhood).
 *
 * Scene Coordinate Convention (1 scene unit = 1 light-year):
 * - Origin (0, 0, 0) = Sol (IAU nominal)
 * - +X = Vernal Equinox (RA = 0h, Dec = 0°)
 * - +Y = ICRS Celestial North Pole (Dec = +90°)
 * - -Z = RA = 6h, Dec = 0° (preserving a right-handed 3D frame: X × Y = Z)
 *
 * Exact Conversion Formulas:
 *   α = RA_hours × 15°
 *   δ = Dec°
 *   x = d × cos(δ) × cos(α)
 *   y = d × sin(δ)
 *   z = −d × cos(δ) × sin(α)
 */

export const PC_TO_LY = 3.26156;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const ARCSEC_TO_RAD = Math.PI / (180 * 3600);
export const KM_S_PER_ARCSEC_YR_PC = 4.74047;
/** IAU 2006 / J2000.0 mean obliquity of the ecliptic (degrees) */
export const OBLIQUITY_J2000_DEG = 23.4392911;
export const OBLIQUITY_J2000_RAD = OBLIQUITY_J2000_DEG * DEG_TO_RAD;
const COS_OBLIQ = Math.cos(OBLIQUITY_J2000_RAD);
const SIN_OBLIQ = Math.sin(OBLIQUITY_J2000_RAD);

export interface Vec3Coords {
  x: number;
  y: number;
  z: number;
}

export interface RaDecDist {
  raHours: number;
  decDeg: number;
  distanceLy: number;
}

export function lyToPc(ly: number): number {
  return ly / PC_TO_LY;
}

export function pcToLy(pc: number): number {
  return pc * PC_TO_LY;
}

export function lookbackYearsFromDistanceLy(distanceLy: number): number {
  return Math.max(0, distanceLy);
}

export function formatLookbackTime(distanceLy: number): string {
  if (distanceLy < 0.01) return '0.00 yr (Origin)';
  if (distanceLy < 100) return `${distanceLy.toFixed(2)} yr`;
  return `${Math.round(distanceLy).toLocaleString('en-US')} yr`;
}

export function raHmsToHours(hours: number, minutes: number, seconds: number): number {
  const raw = hours + minutes / 60 + seconds / 3600;
  return ((raw % 24) + 24) % 24;
}

export function decDmsToDeg(
  sign: 1 | -1,
  degrees: number,
  arcminutes: number,
  arcseconds: number
): number {
  return sign * (Math.abs(degrees) + arcminutes / 60 + arcseconds / 3600);
}

export function formatRaHMS(raHours: number, decimals = 2): string {
  const norm = ((raHours % 24) + 24) % 24;
  const totalSec = norm * 3600;
  const factor = Math.pow(10, decimals);
  let roundedSec = Math.round(totalSec * factor) / factor;
  if (roundedSec >= 24 * 3600) roundedSec -= 24 * 3600;

  const h = Math.floor(roundedSec / 3600);
  const rem = roundedSec - h * 3600;
  const m = Math.floor(rem / 60);
  const s = rem - m * 60;

  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = s.toFixed(decimals).padStart(decimals > 0 ? 3 + decimals : 2, '0');
  return `${hh}h ${mm}m ${ss}s`;
}

export function formatDecDMS(decDeg: number, decimals = 1): string {
  const sign = decDeg < 0 ? '−' : '+';
  const absTotalSec = Math.min(90 * 3600, Math.abs(decDeg) * 3600);
  const factor = Math.pow(10, decimals);
  const roundedSec = Math.round(absTotalSec * factor) / factor;

  const d = Math.floor(roundedSec / 3600);
  const rem = roundedSec - d * 3600;
  const m = Math.floor(rem / 60);
  const s = rem - m * 60;

  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = s.toFixed(decimals).padStart(decimals > 0 ? 3 + decimals : 2, '0');
  return `${sign}${dd}° ${mm}′ ${ss}″`;
}

/**
 * Converts ICRS J2000 (RA hours, Dec deg, Distance ly) -> right-handed 3D Cartesian (ly).
 */
export function radecToVec3(
  raHours: number,
  decDeg: number,
  distanceLy: number,
  out: Vec3Coords = { x: 0, y: 0, z: 0 }
): Vec3Coords {
  const alphaRad = raHours * 15 * DEG_TO_RAD;
  const deltaRad = decDeg * DEG_TO_RAD;
  const cosDec = Math.cos(deltaRad);

  const x = distanceLy * cosDec * Math.cos(alphaRad);
  const y = distanceLy * Math.sin(deltaRad);
  const z = -distanceLy * cosDec * Math.sin(alphaRad);

  out.x = x === 0 ? 0 : x;
  out.y = y === 0 ? 0 : y;
  out.z = z === 0 ? 0 : z;
  return out;
}

/**
 * Inverse transform: right-handed 3D Cartesian (ly) -> ICRS J2000 (RA hours, Dec deg, Distance ly).
 */
export function vec3ToRaDecDist(x: number, y: number, z: number): RaDecDist {
  const d = Math.hypot(x, y, z);
  if (d <= 1e-15) {
    return { raHours: 0, decDeg: 0, distanceLy: 0 };
  }
  const sinDec = Math.max(-1, Math.min(1, y / d));
  const decDeg = Math.asin(sinDec) * RAD_TO_DEG;
  let alphaRad = Math.atan2(-z, x);
  if (alphaRad < 0) alphaRad += Math.PI * 2;
  const raHours = (alphaRad * RAD_TO_DEG) / 15;
  return { raHours, decDeg, distanceLy: d };
}

/**
 * Computes tangential transverse velocity (km/s):
 *   vt = 4.74047 * mu_arcsec_per_yr * d_pc
 * where mu_arcsec_per_yr = hypot(muRaStar_mas, muDec_mas) / 1000.
 */
export function computeTransverseVelocityKmS(
  muRaStarMasYr: number,
  muDecMasYr: number,
  distanceLy: number
): number {
  const muArcsecYr = Math.hypot(muRaStarMasYr, muDecMasYr) / 1000;
  const distPc = lyToPc(distanceLy);
  return KM_S_PER_ARCSEC_YR_PC * muArcsecYr * distPc;
}

/**
 * Computes the 3D sky-tangent displacement vector in light-years per year
 * from ICRS proper motion components (mu_alpha* = mu_alpha * cos(delta), mu_delta in mas/yr).
 */
export function computeProperMotionVectorLyPerYear(
  raHours: number,
  decDeg: number,
  distanceLy: number,
  muRaStarMasYr: number,
  muDecMasYr: number,
  out: Vec3Coords = { x: 0, y: 0, z: 0 }
): Vec3Coords {
  const alpha = raHours * 15 * DEG_TO_RAD;
  const delta = decDeg * DEG_TO_RAD;

  // Orthonormal tangent basis on the celestial sphere:
  // e_alpha (East, +RA): (-sin(alpha), 0, -cos(alpha))
  // e_delta (North, +Dec): (-sin(delta)*cos(alpha), cos(delta), sin(delta)*sin(alpha))
  const eAlphaX = -Math.sin(alpha);
  const eAlphaY = 0;
  const eAlphaZ = -Math.cos(alpha);

  const eDeltaX = -Math.sin(delta) * Math.cos(alpha);
  const eDeltaY = Math.cos(delta);
  const eDeltaZ = Math.sin(delta) * Math.sin(alpha);

  const dRaLyYr = distanceLy * (muRaStarMasYr / 1000) * ARCSEC_TO_RAD;
  const dDecLyYr = distanceLy * (muDecMasYr / 1000) * ARCSEC_TO_RAD;

  out.x = dRaLyYr * eAlphaX + dDecLyYr * eDeltaX;
  out.y = dRaLyYr * eAlphaY + dDecLyYr * eDeltaY;
  out.z = dRaLyYr * eAlphaZ + dDecLyYr * eDeltaZ;
  return out;
}

/**
 * Parses flexible RA input: decimal hours ("14.495"), or HMS ("14h 29m 42.95s", "14:29:42.95", "14 29 42.95").
 * Returns null if invalid.
 */
export function parseRaInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 && val <= 24 ? val % 24 : null;
  }

  const normalized = trimmed.replace(/[hms°′'"″]/gi, ' ').replace(/:/g, ' ').trim();
  const parts = normalized.split(/\s+/).map(Number);
  if (parts.some((n) => !Number.isFinite(n)) || parts.length === 0 || parts.length > 3) {
    return null;
  }
  const [h, m = 0, s = 0] = parts;
  if (h < 0 || h >= 24 || m < 0 || m >= 60 || s < 0 || s >= 60) return null;
  return raHmsToHours(h, m, s);
}

/**
 * Parses flexible Dec input: decimal degrees ("-62.679"), or DMS ("-62° 40′ 46″", "-62:40:46", "+04 41 36").
 * Returns null if invalid.
 */
export function parseDecInput(raw: string): number | null {
  const trimmed = raw.trim().replace(/−/g, '-');
  if (!trimmed) return null;

  if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= -90 && val <= 90 ? val : null;
  }

  const sign: 1 | -1 = trimmed.startsWith('-') ? -1 : 1;
  const unsigned = trimmed.replace(/^[+-]/, '');
  const normalized = unsigned.replace(/[d°′'"″]/gi, ' ').replace(/:/g, ' ').trim();
  const parts = normalized.split(/\s+/).map(Number);
  if (parts.some((n) => !Number.isFinite(n)) || parts.length === 0 || parts.length > 3) {
    return null;
  }
  const [d, m = 0, s = 0] = parts;
  if (d < 0 || d > 90 || m < 0 || m >= 60 || s < 0 || s >= 60) return null;
  const deg = decDmsToDeg(sign, d, m, s);
  return deg >= -90 && deg <= 90 ? deg : null;
}

/**
 * Converts a vector from ICRS J2000 Equatorial scene frame (+X Vernal Equinox, +Y Celestial North, -Z RA 6h)
 * into Solar System Ecliptic J2000 scene frame (+X Vernal Equinox, +Y Ecliptic North, -Z lon 90°).
 * Exact rotation around the shared +X Vernal Equinox axis by the J2000 obliquity (23.4392911°).
 */
export function icrsToEclipticVec3(
  x: number,
  y: number,
  z: number,
  out: Vec3Coords = { x: 0, y: 0, z: 0 }
): Vec3Coords {
  const xEc = x;
  const yEc = y * COS_OBLIQ + z * SIN_OBLIQ;
  const zEc = -y * SIN_OBLIQ + z * COS_OBLIQ;
  out.x = xEc === 0 ? 0 : xEc;
  out.y = yEc === 0 ? 0 : yEc;
  out.z = zEc === 0 ? 0 : zEc;
  return out;
}

/**
 * Inverse transform: Solar System Ecliptic J2000 scene frame -> ICRS J2000 Equatorial scene frame.
 */
export function eclipticToIcrsVec3(
  x: number,
  y: number,
  z: number,
  out: Vec3Coords = { x: 0, y: 0, z: 0 }
): Vec3Coords {
  const xEq = x;
  const yEq = y * COS_OBLIQ - z * SIN_OBLIQ;
  const zEq = y * SIN_OBLIQ + z * COS_OBLIQ;
  out.x = xEq === 0 ? 0 : xEq;
  out.y = yEq === 0 ? 0 : yEq;
  out.z = zEq === 0 ? 0 : zEq;
  return out;
}
