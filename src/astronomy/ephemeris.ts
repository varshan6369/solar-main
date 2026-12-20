import * as Astronomy from 'astronomy-engine';
import {
  AU_KM,
  AU_METERS,
  SOLAR_RADIUS_M,
  SPEED_OF_LIGHT_MS,
} from './floatingOrigin';
import {
  CELESTIAL_BODIES,
  CometId,
  COMETS_BY_ID,
  OrbitalElementsJ2000,
  PLANET_ORDER,
  PlanetId,
} from './planetsData';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const J2000_OBLIQUITY_RAD = 23.4392911 * DEG2RAD;
const COS_OBL = Math.cos(J2000_OBLIQUITY_RAD);
const SIN_OBL = Math.sin(J2000_OBLIQUITY_RAD);
/** Safe high-precision VSOP87 epoch window in astronomy-engine (~1750 to ~2250 CE) */
const ASTRONOMY_MIN_JD = 2360234.5;
const ASTRONOMY_MAX_JD = 2542854.5;

const PLANET_TO_ASTRONOMY_BODY: Record<PlanetId, Astronomy.Body> = {
  mercury: Astronomy.Body.Mercury,
  venus: Astronomy.Body.Venus,
  earth: Astronomy.Body.Earth,
  mars: Astronomy.Body.Mars,
  jupiter: Astronomy.Body.Jupiter,
  saturn: Astronomy.Body.Saturn,
  uranus: Astronomy.Body.Uranus,
  neptune: Astronomy.Body.Neptune,
};

export interface EclipsePrediction {
  type: 'solar' | 'lunar';
  kind: string;
  peakDate: Date;
  peakJd: number;
  peakUtcLabel: string;
  obscuration?: number;
  magnitude?: number;
  durationMin?: number;
}
const SOLAR_RADIUS_KM = SOLAR_RADIUS_M / 1000;
/** Standard gravitational parameter of the Sun in AU^3 / day^2 */
const GM_SUN_AU_DAY = 0.0002959122082855911;
/** Standard gravitational parameter of the Sun in m^3 / s^2 */
const GM_SUN_M3_S2 = 1.32712440018e20;
const SOLAR_CONSTANT_WM2 = 1361.0;
const SUN_MASS_EARTH = 332_946.0487;
const SECONDS_PER_DAY = 86400;

export interface HeliocentricState {
  /** Real heliocentric ecliptic coordinates in AU (ecliptic plane = X-Y, Z = north) */
  xAU: number;
  yAU: number;
  zAU: number;
  /** Three.js scene coordinates (Y = ecliptic north, X = vernal equinox, Z = -yAU) */
  sceneX: number;
  sceneY: number;
  sceneZ: number;
  /** Instantaneous distance from the Sun in AU */
  distanceAU: number;
  /** Instantaneous distance from the Sun in million km */
  distanceMillionKm: number;
  /** Heliocentric ecliptic longitude in degrees [0, 360) */
  eclipticLongitudeDeg: number;
  /** Instantaneous orbital speed in km/s (vis-viva equation) */
  orbitalVelocityKmS: number;
  /** True anomaly in degrees [0, 360) */
  trueAnomalyDeg: number;
}

/**
 * Converts a JS Date (UTC) into Julian Date (JD).
 * J2000.0 epoch (2000-01-01T12:00:00Z) equals 2451545.0.
 */
export function dateToJulianDate(date: Date): number {
  return date.getTime() / 86_400_000 + 2440587.5;
}

/**
 * Converts a Julian Date back to a JS Date (UTC).
 */
export function julianDateToDate(jd: number): Date {
  return new Date((jd - 2440587.5) * 86_400_000);
}

/**
 * Normalizes an angle in degrees to [0, 360).
 */
export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * Normalizes an angle in degrees to [-180, 180].
 */
export function normalizeSignedDeg(deg: number): number {
  const n = normalizeDeg(deg);
  return n > 180 ? n - 360 : n;
}

/**
 * Solves Kepler's Equation M = E - e * sin(E) for eccentric anomaly E (radians)
 * using Newton-Raphson iteration.
 */
export function solveEccentricAnomaly(meanAnomalyRad: number, eccentricity: number): number {
  // Wrap meanAnomalyRad to [-PI, PI] for fastest convergence
  let M = meanAnomalyRad % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;

  let E = eccentricity < 0.8 ? M + eccentricity * Math.sin(M) : M + Math.sign(M || 1) * eccentricity * 0.85;
  for (let iter = 0; iter < 24; iter++) {
    const f = E - eccentricity * Math.sin(E) - M;
    const fPrime = 1 - eccentricity * Math.cos(E);
    const delta = f / Math.max(1e-6, fPrime);
    E -= delta;
    if (Math.abs(delta) < 1e-11) break;
  }
  return E;
}

/**
 * Maps real heliocentric distance in AU to compressed 3D scene units
 * so inner rocky planets remain spacious around the Sun while outer giants
 * up to 30 AU fit within a navigable, well-proportioned heliocentric stage.
 */
export function auToSceneRadius(rAU: number): number {
  if (rAU <= 0) return 0;
  return 5.2 + 13.6 * Math.pow(rAU, 0.62);
}

/** Linear 1:1 AU-to-scene factor preserving exact heliocentric spacing ratios (Earth = 18 u, Neptune = 541 u). */
export const TRUE_AU_SCENE_UNITS = 18.0;

/** Authoritative meters per solar scene unit (AU_METERS / TRUE_AU_SCENE_UNITS). */
export const METERS_PER_SOLAR_SCENE_UNIT = AU_METERS / TRUE_AU_SCENE_UNITS;

/**
 * Maps real AU orbital 3D vector to exact linear Three.js coordinates (zero distance compression)
 * while preserving exact heliocentric direction and orbital ratios.
 */
export function eclipticAuToTrueScalePosition(
  xAU: number,
  yAU: number,
  zAU: number
): { sceneX: number; sceneY: number; sceneZ: number } {
  return {
    sceneX: xAU * TRUE_AU_SCENE_UNITS,
    sceneY: zAU * TRUE_AU_SCENE_UNITS,
    sceneZ: -yAU * TRUE_AU_SCENE_UNITS,
  };
}

/**
 * Maps real AU orbital 3D vector to compressed Three.js coordinates while
 * preserving exact heliocentric direction (ecliptic longitude & inclination).
 */
export function eclipticAuToScenePosition(
  xAU: number,
  yAU: number,
  zAU: number
): { sceneX: number; sceneY: number; sceneZ: number } {
  const rAU = Math.hypot(xAU, yAU, zAU);
  if (rAU < 1e-9) {
    return { sceneX: 0, sceneY: 0, sceneZ: 0 };
  }
  const scale = auToSceneRadius(rAU) / rAU;
  return {
    sceneX: xAU * scale,
    sceneY: zAU * scale,
    sceneZ: -yAU * scale,
  };
}

/**
 * Computes the J2000.0 heliocentric state for an arbitrary orbital element set at Julian Date `jd`.
 */
export function computeStateFromElements(
  el: OrbitalElementsJ2000,
  jd: number
): HeliocentricState {
  // Julian centuries past J2000.0
  const T = (jd - 2451545.0) / 36525.0;

  const a = el.a + el.aDot * T;
  const e = el.e + el.eDot * T;
  const iDeg = el.i + el.iDot * T;
  const LDeg = el.L + el.LDot * T;
  const varpiDeg = el.varpi + el.varpiDot * T;
  const OmegaDeg = el.Omega + el.OmegaDot * T;

  const omegaDeg = varpiDeg - OmegaDeg;
  let MDeg = LDeg - varpiDeg;
  if (el.b !== undefined && el.c !== undefined && el.s !== undefined && el.f !== undefined) {
    MDeg +=
      el.b * T * T +
      el.c * Math.cos(el.f * T * DEG2RAD) +
      el.s * Math.sin(el.f * T * DEG2RAD);
  }
  const MRad = normalizeSignedDeg(MDeg) * DEG2RAD;
  const E = solveEccentricAnomaly(MRad, e);

  // Orbital plane coordinates (x' along perihelion, y' perpendicular in orbital plane)
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const xOrb = a * (cosE - e);
  const yOrb = a * sqrtOneMinusESq * sinE;

  // Transform from orbital plane to heliocentric J2000 ecliptic coordinates
  const omega = omegaDeg * DEG2RAD;
  const Omega = OmegaDeg * DEG2RAD;
  const inc = iDeg * DEG2RAD;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);

  const xAU =
    (cosw * cosO - sinw * sinO * cosi) * xOrb +
    (-sinw * cosO - cosw * sinO * cosi) * yOrb;
  const yAU =
    (cosw * sinO + sinw * cosO * cosi) * xOrb +
    (-sinw * sinO + cosw * cosO * cosi) * yOrb;
  const zAU = sinw * sini * xOrb + cosw * sini * yOrb;

  const distanceAU = Math.hypot(xAU, yAU, zAU);
  const eclipticLongitudeDeg = normalizeDeg(Math.atan2(yAU, xAU) * RAD2DEG);
  const trueAnomalyDeg = normalizeDeg(Math.atan2(yOrb, xOrb) * RAD2DEG);

  // Vis-viva equation: v = sqrt(GM * (2/r - 1/a)) in AU/day -> km/s
  const vAuPerDay = Math.sqrt(Math.max(0, GM_SUN_AU_DAY * (2 / distanceAU - 1 / a)));
  const orbitalVelocityKmS = (vAuPerDay * AU_KM) / SECONDS_PER_DAY;

  const { sceneX, sceneY, sceneZ } = eclipticAuToScenePosition(xAU, yAU, zAU);

  return {
    xAU,
    yAU,
    zAU,
    sceneX,
    sceneY,
    sceneZ,
    distanceAU,
    distanceMillionKm: (distanceAU * AU_KM) / 1_000_000,
    eclipticLongitudeDeg,
    orbitalVelocityKmS,
    trueAnomalyDeg,
  };
}

/**
 * Computes the J2000.0 heliocentric state of a planet at a given Julian Date.
 * Uses astronomy-engine (VSOP87/NOVAS-grade) inside 1750–2250 CE and falls back
 * seamlessly to J2000 secular Keplerian elements for deep-time epochs.
 */
export function computePlanetState(planetId: PlanetId, jd: number): HeliocentricState {
  const el = CELESTIAL_BODIES[planetId].elements;
  if (!el) {
    throw new Error(`Missing orbital elements for ${planetId}`);
  }

  if (jd >= ASTRONOMY_MIN_JD && jd <= ASTRONOMY_MAX_JD) {
    try {
      const body = PLANET_TO_ASTRONOMY_BODY[planetId];
      const astroTime = Astronomy.MakeTime(julianDateToDate(jd));
      const eqj = Astronomy.HelioVector(body, astroTime);
      // Rotate J2000 mean equatorial (EQJ) -> J2000 mean ecliptic (ECL)
      const xAU = eqj.x;
      const yAU = eqj.y * COS_OBL + eqj.z * SIN_OBL;
      const zAU = -eqj.y * SIN_OBL + eqj.z * COS_OBL;
      const distanceAU = Math.hypot(xAU, yAU, zAU);
      const eclipticLongitudeDeg = normalizeDeg(Math.atan2(yAU, xAU) * RAD2DEG);
      const T = (jd - 2451545.0) / 36525.0;
      const a = el.a + el.aDot * T;
      const varpiDeg = el.varpi + el.varpiDot * T;
      const trueAnomalyDeg = normalizeDeg(eclipticLongitudeDeg - varpiDeg);
      const vAuPerDay = Math.sqrt(Math.max(0, GM_SUN_AU_DAY * (2 / distanceAU - 1 / a)));
      const orbitalVelocityKmS = (vAuPerDay * AU_KM) / SECONDS_PER_DAY;
      const { sceneX, sceneY, sceneZ } = eclipticAuToScenePosition(xAU, yAU, zAU);
      return {
        xAU,
        yAU,
        zAU,
        sceneX,
        sceneY,
        sceneZ,
        distanceAU,
        distanceMillionKm: (distanceAU * AU_KM) / 1_000_000,
        eclipticLongitudeDeg,
        orbitalVelocityKmS,
        trueAnomalyDeg,
      };
    } catch {
      // Fall through to analytical J2000 elements on any range issue
    }
  }

  return computeStateFromElements(el, jd);
}

/**
 * Returns the geocentric Moon vector rotated to J2000 ecliptic coordinates (AU)
 * using astronomy-engine's ELP/MPP02-derived GeoMoon solver.
 */
export function computeMoonGeocentricEclipticAU(jd: number): {
  xAU: number;
  yAU: number;
  zAU: number;
  distanceKm: number;
} | null {
  if (jd < ASTRONOMY_MIN_JD || jd > ASTRONOMY_MAX_JD) return null;
  try {
    const astroTime = Astronomy.MakeTime(julianDateToDate(jd));
    const eqj = Astronomy.GeoMoon(astroTime);
    const xAU = eqj.x;
    const yAU = eqj.y * COS_OBL + eqj.z * SIN_OBL;
    const zAU = -eqj.y * SIN_OBL + eqj.z * COS_OBL;
    return {
      xAU,
      yAU,
      zAU,
      distanceKm: Math.hypot(xAU, yAU, zAU) * AU_KM,
    };
  } catch {
    return null;
  }
}

function formatUtcCompact(d: Date): string {
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/**
 * Predicts the next global Solar Eclipse after the given Julian Date via astronomy-engine.
 */
export function searchNextSolarEclipse(afterJd: number): EclipsePrediction | null {
  try {
    // Advance slightly past current peak so repeated clicks step to the following eclipse
    const start = Astronomy.MakeTime(julianDateToDate(afterJd + 1.5));
    const info = Astronomy.SearchGlobalSolarEclipse(start);
    const peakDate = info.peak.date;
    return {
      type: 'solar',
      kind: String(info.kind),
      peakDate,
      peakJd: dateToJulianDate(peakDate),
      peakUtcLabel: formatUtcCompact(peakDate),
      obscuration: typeof info.obscuration === 'number' ? info.obscuration : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Predicts the next Lunar Eclipse after the given Julian Date via astronomy-engine.
 */
export function searchNextLunarEclipse(afterJd: number): EclipsePrediction | null {
  try {
    const start = Astronomy.MakeTime(julianDateToDate(afterJd + 1.5));
    const info = Astronomy.SearchLunarEclipse(start);
    const peakDate = info.peak.date;
    const sdTotal = typeof info.sd_total === 'number' ? info.sd_total : 0;
    const sdPartial = typeof info.sd_partial === 'number' ? info.sd_partial : 0;
    const sdPenum = typeof info.sd_penum === 'number' ? info.sd_penum : 0;
    const durationMin = Math.round((sdTotal > 0 ? sdTotal : sdPartial > 0 ? sdPartial : sdPenum) * 2);
    return {
      type: 'lunar',
      kind: String(info.kind),
      peakDate,
      peakJd: dateToJulianDate(peakDate),
      peakUtcLabel: formatUtcCompact(peakDate),
      magnitude: typeof info.obscuration === 'number' ? info.obscuration : undefined,
      durationMin: durationMin > 0 ? durationMin : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Computes the J2000.0 heliocentric state of a comet at a given Julian Date.
 */
export function computeCometState(cometId: CometId, jd: number): HeliocentricState {
  return computeStateFromElements(COMETS_BY_ID[cometId].elements, jd);
}

/**
 * Computes normalized comet outgassing & tail intensity in [0.04, 1.0] based on heliocentric distance (AU).
 */
export function computeCometTailActivity(distanceAU: number): number {
  const r = Math.max(0.35, distanceAU);
  const insolation = Math.pow(0.82 / r, 1.35);
  const sublimationGate = Math.max(0.04, Math.min(1.0, (8.2 - r) / 6.2));
  return Math.max(0.04, Math.min(1.0, insolation * sublimationGate));
}

/**
 * Estimates physical comet tail extent in million km from normalized tail activity.
 */
export function computeCometTailMillionKm(activity: number): number {
  return 1.2 + Math.max(0, Math.min(1, activity)) * 44.0;
}

/**
 * Samples N points along any Keplerian ellipse at Julian Date `jd` in Three.js scene coordinates.
 */
export function sampleOrbitFromElements(
  el: OrbitalElementsJ2000,
  jd: number,
  segments = 192,
  scaleMode: 'true-1to1' | 'comparison' = 'comparison'
): Float32Array {
  const T = (jd - 2451545.0) / 36525.0;
  const a = el.a + el.aDot * T;
  const e = el.e + el.eDot * T;
  const inc = (el.i + el.iDot * T) * DEG2RAD;
  const varpiDeg = el.varpi + el.varpiDot * T;
  const Omega = (el.Omega + el.OmegaDot * T) * DEG2RAD;
  const omega = varpiDeg * DEG2RAD - Omega;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));

  const mapPos =
    scaleMode === 'true-1to1' ? eclipticAuToTrueScalePosition : eclipticAuToScenePosition;
  const positions = new Float32Array(segments * 3);
  for (let idx = 0; idx < segments; idx++) {
    const E = (idx / segments) * Math.PI * 2;
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * sqrtOneMinusESq * Math.sin(E);

    const xAU =
      (cosw * cosO - sinw * sinO * cosi) * xOrb +
      (-sinw * cosO - cosw * sinO * cosi) * yOrb;
    const yAU =
      (cosw * sinO + sinw * cosO * cosi) * xOrb +
      (-sinw * sinO + cosw * cosO * cosi) * yOrb;
    const zAU = sinw * sini * xOrb + cosw * sini * yOrb;

    const { sceneX, sceneY, sceneZ } = mapPos(xAU, yAU, zAU);
    positions[idx * 3] = sceneX;
    positions[idx * 3 + 1] = sceneY;
    positions[idx * 3 + 2] = sceneZ;
  }
  return positions;
}

/**
 * Samples N points along a planet's full 3D Keplerian ellipse at Julian Date `jd`
 * in Three.js scene coordinates for accurate orbital path rendering.
 */
export function sampleOrbitPath(
  planetId: PlanetId,
  jd: number,
  segments = 192,
  scaleMode: 'true-1to1' | 'comparison' = 'comparison'
): Float32Array {
  const body = CELESTIAL_BODIES[planetId];
  const el = body.elements;
  if (!el) return new Float32Array(0);

  const mapPos =
    scaleMode === 'true-1to1' ? eclipticAuToTrueScalePosition : eclipticAuToScenePosition;
  const periodDays = body.orbitalPeriodDays;
  const halfPeriod = periodDays * 0.5;
  if (
    periodDays > 0 &&
    jd - halfPeriod >= ASTRONOMY_MIN_JD &&
    jd + halfPeriod <= ASTRONOMY_MAX_JD
  ) {
    // Emit exactly `segments` unique points around [0, 2π) so THREE.LineLoop closes seamlessly without a zero-length seam.
    const out = new Float32Array(segments * 3);
    for (let i = 0; i < segments; i++) {
      const frac = i / segments;
      const sampleJd = jd - halfPeriod + frac * periodDays;
      const st = computePlanetState(planetId, sampleJd);
      const pos = scaleMode === 'true-1to1' ? mapPos(st.xAU, st.yAU, st.zAU) : st;
      out[i * 3] = pos.sceneX;
      out[i * 3 + 1] = pos.sceneY;
      out[i * 3 + 2] = pos.sceneZ;
    }
    return out;
  }

  return sampleOrbitFromElements(el, jd, segments, scaleMode);
}

/**
 * Samples N points along a comet's highly eccentric 3D Keplerian ellipse at Julian Date `jd`.
 * Uses non-uniform eccentric-anomaly spacing (`E = u - k * sin(u)`) so perihelion hairpin
 * curvature stays razor-crisp while every vertex lies strictly on the exact Keplerian ellipse.
 */
export function sampleCometOrbitPath(
  cometId: CometId,
  jd: number,
  segments = 256,
  scaleMode: 'true-1to1' | 'comparison' = 'comparison'
): Float32Array {
  const el = COMETS_BY_ID[cometId].elements;
  const T = (jd - 2451545.0) / 36525.0;
  const a = el.a + el.aDot * T;
  const e = el.e + el.eDot * T;
  const inc = (el.i + el.iDot * T) * DEG2RAD;
  const varpiDeg = el.varpi + el.varpiDot * T;
  const Omega = (el.Omega + el.OmegaDot * T) * DEG2RAD;
  const omega = varpiDeg * DEG2RAD - Omega;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);
  const sqrtOneMinusESq = Math.sqrt(Math.max(0, 1 - e * e));
  const concentrate = Math.min(0.75, e * 0.8);
  const mapPos =
    scaleMode === 'true-1to1' ? eclipticAuToTrueScalePosition : eclipticAuToScenePosition;

  const positions = new Float32Array(segments * 3);
  for (let idx = 0; idx < segments; idx++) {
    const u = (idx / segments) * Math.PI * 2;
    // Denser eccentric-anomaly sampling around perihelion (u = 0) while preserving exact ellipse locus
    const E = u - concentrate * Math.sin(u);
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * sqrtOneMinusESq * Math.sin(E);

    const xAU =
      (cosw * cosO - sinw * sinO * cosi) * xOrb +
      (-sinw * cosO - cosw * sinO * cosi) * yOrb;
    const yAU =
      (cosw * sinO + sinw * cosO * cosi) * xOrb +
      (-sinw * sinO + cosw * cosO * cosi) * yOrb;
    const zAU = sinw * sini * xOrb + cosw * sini * yOrb;

    const { sceneX, sceneY, sceneZ } = mapPos(xAU, yAU, zAU);
    positions[idx * 3] = sceneX;
    positions[idx * 3 + 1] = sceneY;
    positions[idx * 3 + 2] = sceneZ;
  }
  return positions;
}

export interface OrbitKeyPoints {
  perihelion: { sceneX: number; sceneY: number; sceneZ: number };
  aphelion: { sceneX: number; sceneY: number; sceneZ: number };
  ascendingNode: { sceneX: number; sceneY: number; sceneZ: number };
  descendingNode: { sceneX: number; sceneY: number; sceneZ: number };
}

/**
 * Computes exact 3D scene coordinates for osculating apsides (q, Q) and ecliptic nodes (☊, ☋).
 */
export function computeOrbitKeyPoints(
  el: OrbitalElementsJ2000,
  jd: number,
  scaleMode: 'true-1to1' | 'comparison' = 'comparison'
): OrbitKeyPoints {
  const T = (jd - 2451545.0) / 36525.0;
  const a = el.a + el.aDot * T;
  const e = el.e + el.eDot * T;
  const inc = (el.i + el.iDot * T) * DEG2RAD;
  const varpiDeg = el.varpi + el.varpiDot * T;
  const Omega = (el.Omega + el.OmegaDot * T) * DEG2RAD;
  const omega = varpiDeg * DEG2RAD - Omega;

  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosw = Math.cos(omega);
  const sinw = Math.sin(omega);
  const cosi = Math.cos(inc);
  const sini = Math.sin(inc);
  const mapPos =
    scaleMode === 'true-1to1' ? eclipticAuToTrueScalePosition : eclipticAuToScenePosition;

  const projectNu = (nuRad: number) => {
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(nuRad));
    const xOrb = r * Math.cos(nuRad);
    const yOrb = r * Math.sin(nuRad);
    const xAU =
      (cosw * cosO - sinw * sinO * cosi) * xOrb +
      (-sinw * cosO - cosw * sinO * cosi) * yOrb;
    const yAU =
      (cosw * sinO + sinw * cosO * cosi) * xOrb +
      (-sinw * sinO + cosw * cosO * cosi) * yOrb;
    const zAU = sinw * sini * xOrb + cosw * sini * yOrb;
    return mapPos(xAU, yAU, zAU);
  };

  return {
    perihelion: projectNu(0),
    aphelion: projectNu(Math.PI),
    ascendingNode: projectNu(-omega),
    descendingNode: projectNu(Math.PI - omega),
  };
}

/**
 * Returns the body's normalized orbital phase `[0..1)` matching the closed LineLoop parameterization
 * so trailing ephemeris arcs lock cleanly onto the orbiting planet.
 */
export function computeOrbitArcFraction(
  planetId: PlanetId,
  jd: number
): number {
  const body = CELESTIAL_BODIES[planetId];
  const periodDays = body.orbitalPeriodDays;
  if (periodDays > 0 && jd - periodDays * 0.5 >= ASTRONOMY_MIN_JD && jd + periodDays * 0.5 <= ASTRONOMY_MAX_JD) {
    // sampleOrbitPath starts at jd - halfPeriod, so current body is ALWAYS at exact phase 0.5!
    return 0.5;
  }
  const el = body.elements;
  if (!el) return 0;
  const T = (jd - 2451545.0) / 36525.0;
  const meanLon = el.L + el.LDot * T;
  const varpi = el.varpi + el.varpiDot * T;
  const M = normalizeDeg(meanLon - varpi) * DEG2RAD;
  const E = solveEccentricAnomaly(M, el.e + el.eDot * T);
  return ((E / (Math.PI * 2)) % 1 + 1) % 1;
}

export interface SolarBarycenterTelemetry {
  xAU: number;
  yAU: number;
  zAU: number;
  offsetAU: number;
  offsetKm: number;
  offsetSolarRadii: number;
  sceneX: number;
  sceneY: number;
  sceneZ: number;
}

export interface BodyAstrophysicsTelemetry {
  solarIrradianceWm2: number;
  radiationPressureUPa: number;
  grPrecessionArcsecCentury: number;
  solarPullMmS2: number;
  nBodyPerturbationMmS2: number;
  dominantPerturber: PlanetId;
  perturbationDirSceneX: number;
  perturbationDirSceneY: number;
  perturbationDirSceneZ: number;
}

/**
 * Total solar irradiance (W/m^2) following inverse-square law S(r) = 1361 / r_AU^2.
 */
export function computeSolarIrradianceWm2(distanceAU: number): number {
  const r = Math.max(0.05, distanceAU);
  return SOLAR_CONSTANT_WM2 / (r * r);
}

/**
 * Solar radiation pressure in micro-Pascals: P_rad = (1 + bondAlbedo) * S(r) / c.
 * Incident photon pressure alone (albedo = 0) at 1.00 AU is ~4.54 uPa.
 */
export function computeRadiationPressureUPa(distanceAU: number, bondAlbedo = 0): number {
  const irradiance = computeSolarIrradianceWm2(distanceAU);
  return ((1 + Math.max(0, Math.min(1, bondAlbedo))) * irradiance * 1e6) / SPEED_OF_LIGHT_MS;
}

/**
 * Exact General-Relativistic Schwarzschild perihelion advance in arcseconds per Julian century:
 * d_omega = 24 * pi^3 * a^2 / (T^2 * c^2 * (1 - e^2)) rad/orbit.
 */
export function computeGrPrecessionArcsecCentury(
  semiMajorAxisAU: number,
  eccentricity: number,
  orbitalPeriodDays: number
): number {
  if (semiMajorAxisAU <= 0 || orbitalPeriodDays <= 0 || eccentricity >= 1) return 0;
  const aM = semiMajorAxisAU * AU_METERS;
  const TSec = orbitalPeriodDays * SECONDS_PER_DAY;
  const radPerOrbit =
    (24 * Math.pow(Math.PI, 3) * aM * aM) /
    (TSec * TSec * SPEED_OF_LIGHT_MS * SPEED_OF_LIGHT_MS * Math.max(1e-4, 1 - eccentricity * eccentricity));
  const orbitsPerCentury = 36525 / orbitalPeriodDays;
  return radPerOrbit * orbitsPerCentury * RAD2DEG * 3600;
}

/**
 * Computes the instantaneous 3D Solar System Barycenter offset from the Sun's center
 * by summing m_i * r_i / (M_sun + sum(m_i)) across all major planets.
 */
export function computeSolarBarycenterOffset(
  planetStates: Record<string, HeliocentricState>
): SolarBarycenterTelemetry {
  let mx = 0;
  let my = 0;
  let mz = 0;
  let totalMassEarth = SUN_MASS_EARTH;

  for (const id of PLANET_ORDER) {
    const st = planetStates[id];
    if (!st) continue;
    const mEarth = CELESTIAL_BODIES[id].massEarth;
    totalMassEarth += mEarth;
    mx += mEarth * st.xAU;
    my += mEarth * st.yAU;
    mz += mEarth * st.zAU;
  }

  const xAU = mx / totalMassEarth;
  const yAU = my / totalMassEarth;
  const zAU = mz / totalMassEarth;
  const offsetAU = Math.hypot(xAU, yAU, zAU);
  const offsetKm = offsetAU * AU_KM;
  const offsetSolarRadii = offsetKm / SOLAR_RADIUS_KM;

  // Map barycenter wobble to Sun-scale scene coordinates (1 R_sun = sceneRadius)
  const sunSceneR = CELESTIAL_BODIES.sun.sceneRadius;
  const wobbleScale = offsetSolarRadii > 1e-7 ? (offsetSolarRadii * sunSceneR) / offsetAU : 0;

  return {
    xAU,
    yAU,
    zAU,
    offsetAU,
    offsetKm,
    offsetSolarRadii,
    sceneX: xAU * wobbleScale,
    sceneY: zAU * wobbleScale,
    sceneZ: -yAU * wobbleScale,
  };
}

/**
 * Computes instantaneous 3D N-body planetary gravitational perturbation acceleration (in mm/s^2),
 * GR perihelion precession, solar irradiance, and radiation pressure for a planet or comet.
 */
export function computeBodyAstrophysics(
  bodyId: PlanetId | CometId,
  state: HeliocentricState,
  planetStates: Record<string, HeliocentricState>
): BodyAstrophysicsTelemetry {
  const isComet = bodyId === 'comet';
  const body = isComet ? null : CELESTIAL_BODIES[bodyId];
  const comet = isComet ? COMETS_BY_ID.comet : null;

  const aAU = body?.elements?.a ?? comet?.elements.a ?? state.distanceAU;
  const ecc = body?.eccentricity ?? comet?.eccentricity ?? 0;
  const periodDays = body?.orbitalPeriodDays ?? comet?.orbitalPeriodDays ?? 365.25;
  const albedo = body?.bondAlbedo ?? 0.04;

  const rM = Math.max(0.05, state.distanceAU) * AU_METERS;
  const solarPullMmS2 = (GM_SUN_M3_S2 / (rM * rM)) * 1000;

  // Sum direct + indirect heliocentric N-body gravitational perturbations (mm/s^2):
  // a_pert = sum_j GM_j * [ (r_j - r_i)/|r_j - r_i|^3 - r_j/|r_j|^3 ]
  let ax = 0;
  let ay = 0;
  let az = 0;
  let maxSinglePull = -1;
  let dominantPerturber: PlanetId = bodyId === 'jupiter' ? 'saturn' : 'jupiter';

  for (const otherId of PLANET_ORDER) {
    if (otherId === bodyId) continue;
    const other = planetStates[otherId];
    if (!other) continue;
    const dx = other.xAU - state.xAU;
    const dy = other.yAU - state.yAU;
    const dz = other.zAU - state.zAU;
    const distAU = Math.hypot(dx, dy, dz);
    const otherRAU = Math.hypot(other.xAU, other.yAU, other.zAU);
    if (distAU < 1e-4 || otherRAU < 1e-4) continue;

    const massRatio = CELESTIAL_BODIES[otherId].massEarth / SUN_MASS_EARTH;
    const gmOther = GM_SUN_M3_S2 * massRatio;
    const distM = distAU * AU_METERS;
    const otherRM = otherRAU * AU_METERS;
    const directMagMmS2 = (gmOther / (distM * distM)) * 1000;
    const indirectMagMmS2 = (gmOther / (otherRM * otherRM)) * 1000;

    const pax = (directMagMmS2 * dx) / distAU - (indirectMagMmS2 * other.xAU) / otherRAU;
    const pay = (directMagMmS2 * dy) / distAU - (indirectMagMmS2 * other.yAU) / otherRAU;
    const paz = (directMagMmS2 * dz) / distAU - (indirectMagMmS2 * other.zAU) / otherRAU;
    ax += pax;
    ay += pay;
    az += paz;

    const singleMag = Math.hypot(pax, pay, paz);
    if (singleMag > maxSinglePull) {
      maxSinglePull = singleMag;
      dominantPerturber = otherId;
    }
  }

  const nBodyPerturbationMmS2 = Math.hypot(ax, ay, az);
  const invNorm = nBodyPerturbationMmS2 > 1e-12 ? 1 / nBodyPerturbationMmS2 : 0;

  return {
    solarIrradianceWm2: computeSolarIrradianceWm2(state.distanceAU),
    radiationPressureUPa: computeRadiationPressureUPa(state.distanceAU, albedo),
    grPrecessionArcsecCentury: computeGrPrecessionArcsecCentury(aAU, ecc, periodDays),
    solarPullMmS2,
    nBodyPerturbationMmS2,
    dominantPerturber,
    perturbationDirSceneX: ax * invNorm,
    perturbationDirSceneY: az * invNorm,
    perturbationDirSceneZ: -ay * invNorm,
  };
}

