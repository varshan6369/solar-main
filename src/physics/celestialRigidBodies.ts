/**
 * Authoritative solid rigid-body definitions for solar-system celestial objects,
 * including real SI mass, radius, spin, oblateness, atmosphere scale height,
 * hard-surface restitution, Hill sphere, and Roche limit.
 *
 * Major planetary orbits remain ephemeris-authoritative (JPL Horizons / VSOP87),
 * while spacecraft, asteroids, and debris respond physically to gravity,
 * atmospheric drag, and hard-surface bounce against these solid rigid bodies.
 */

import { AU_METERS } from '../astronomy/floatingOrigin';

export const GRAVITATIONAL_CONSTANT = 6.67430e-11; // m^3 kg^-1 s^-2

export interface CelestialRigidBody {
  id: string;
  name: string;
  kind: 'star' | 'planet' | 'dwarf' | 'moon' | 'asteroid';
  /** Solid rocky/icy crust vs fluid gas/plasma envelope (damped buoyancy instead of rocky bounce). */
  envelopeType: 'solid' | 'fluid';
  massKg: number;
  gmM3S2: number;
  radiusM: number;
  oblateness: number;
  spinPeriodHours: number; // negative = retrograde
  axialTiltDeg: number;
  atmosphereTopM: number; // 0 if airless
  seaLevelDensityKgM3: number;
  scaleHeightM: number;
  restitution: number; // hard-surface bounce coefficient [0..1]
  surfaceGravityMs2: number;
  escapeVelocityMs: number;
  /** Approximate heliocentric/parent Hill sphere radius in meters (for orbital sphere of influence). */
  hillRadiusM: number;
  /** Fluid Roche limit against a rocky body (rho ~ 3000 kg/m^3) in meters. */
  rocheLimitM: number;
}

export interface SolidContactTelemetry {
  nearestBodyId: string;
  altitudeM: number;
  surfaceGravityMs2: number;
  atmoDensityKgM3: number;
  dragAccelMs2: number;
  relSpeedMs: number;
  timeToImpactS: number | null;
  contactState: 'clear' | 'atmo' | 'contact' | 'impact';
  impactSpeedMs: number;
}

function makeBody(input: {
  id: string;
  name: string;
  kind: CelestialRigidBody['kind'];
  envelopeType?: CelestialRigidBody['envelopeType'];
  massKg: number;
  radiusM: number;
  oblateness?: number;
  spinPeriodHours: number;
  axialTiltDeg: number;
  atmosphereTopM?: number;
  seaLevelDensityKgM3?: number;
  scaleHeightM?: number;
  restitution?: number;
  parentSemiMajorAxisM?: number;
  parentMassKg?: number;
}): CelestialRigidBody {
  const gmM3S2 = GRAVITATIONAL_CONSTANT * input.massKg;
  const surfaceGravityMs2 = gmM3S2 / (input.radiusM * input.radiusM);
  const escapeVelocityMs = Math.sqrt((2 * gmM3S2) / input.radiusM);
  const densityBody = input.massKg / ((4 / 3) * Math.PI * Math.pow(input.radiusM, 3));
  const rocheLimitM = 2.44 * input.radiusM * Math.cbrt(densityBody / 3000);
  const hillRadiusM =
    input.parentSemiMajorAxisM && input.parentMassKg
      ? input.parentSemiMajorAxisM * Math.cbrt(input.massKg / (3 * input.parentMassKg))
      : input.radiusM * 500;

  return {
    id: input.id,
    name: input.name,
    kind: input.kind,
    envelopeType: input.envelopeType ?? 'solid',
    massKg: input.massKg,
    gmM3S2,
    radiusM: input.radiusM,
    oblateness: input.oblateness ?? 0,
    spinPeriodHours: input.spinPeriodHours,
    axialTiltDeg: input.axialTiltDeg,
    atmosphereTopM: input.atmosphereTopM ?? 0,
    seaLevelDensityKgM3: input.seaLevelDensityKgM3 ?? 0,
    scaleHeightM: input.scaleHeightM ?? 1,
    restitution: input.restitution ?? 0.35,
    surfaceGravityMs2,
    escapeVelocityMs,
    hillRadiusM,
    rocheLimitM,
  };
}

const M_SUN = 1.98847e30;
const AU = AU_METERS;

export const CELESTIAL_RIGID_BODIES: Record<string, CelestialRigidBody> = {
  sun: makeBody({
    id: 'sun',
    name: 'Sun',
    kind: 'star',
    envelopeType: 'fluid',
    massKg: M_SUN,
    radiusM: 696_340_000,
    oblateness: 9e-6,
    spinPeriodHours: 609.12,
    axialTiltDeg: 7.25,
    atmosphereTopM: 50_000_000,
    seaLevelDensityKgM3: 1e-4,
    scaleHeightM: 5_000_000,
    restitution: 0.08,
  }),
  mercury: makeBody({
    id: 'mercury',
    name: 'Mercury',
    kind: 'planet',
    massKg: 3.3011e23,
    radiusM: 2_439_700,
    spinPeriodHours: 1407.6,
    axialTiltDeg: 0.034,
    restitution: 0.32,
    parentSemiMajorAxisM: 0.387 * AU,
    parentMassKg: M_SUN,
  }),
  venus: makeBody({
    id: 'venus',
    name: 'Venus',
    kind: 'planet',
    massKg: 4.8675e24,
    radiusM: 6_051_800,
    spinPeriodHours: -5832.5,
    axialTiltDeg: 177.36,
    atmosphereTopM: 250_000,
    seaLevelDensityKgM3: 65.0,
    scaleHeightM: 15_900,
    restitution: 0.3,
    parentSemiMajorAxisM: 0.723 * AU,
    parentMassKg: M_SUN,
  }),
  earth: makeBody({
    id: 'earth',
    name: 'Earth',
    kind: 'planet',
    massKg: 5.97217e24,
    radiusM: 6_371_000,
    oblateness: 0.00335,
    spinPeriodHours: 23.9345,
    axialTiltDeg: 23.439,
    atmosphereTopM: 140_000,
    seaLevelDensityKgM3: 1.225,
    scaleHeightM: 8_500,
    restitution: 0.34,
    parentSemiMajorAxisM: 1.0 * AU,
    parentMassKg: M_SUN,
  }),
  moon: makeBody({
    id: 'moon',
    name: 'Moon',
    kind: 'moon',
    massKg: 7.342e22,
    radiusM: 1_737_400,
    spinPeriodHours: 655.72,
    axialTiltDeg: 6.68,
    restitution: 0.28,
    parentSemiMajorAxisM: 384_400_000,
    parentMassKg: 5.97217e24,
  }),
  mars: makeBody({
    id: 'mars',
    name: 'Mars',
    kind: 'planet',
    massKg: 6.4171e23,
    radiusM: 3_389_500,
    oblateness: 0.00589,
    spinPeriodHours: 24.6229,
    axialTiltDeg: 25.19,
    atmosphereTopM: 110_000,
    seaLevelDensityKgM3: 0.02,
    scaleHeightM: 11_100,
    restitution: 0.32,
    parentSemiMajorAxisM: 1.524 * AU,
    parentMassKg: M_SUN,
  }),
  jupiter: makeBody({
    id: 'jupiter',
    name: 'Jupiter',
    kind: 'planet',
    envelopeType: 'fluid',
    massKg: 1.8982e27,
    radiusM: 69_911_000,
    oblateness: 0.06487,
    spinPeriodHours: 9.925,
    axialTiltDeg: 3.13,
    atmosphereTopM: 1_200_000,
    seaLevelDensityKgM3: 0.16,
    scaleHeightM: 27_000,
    restitution: 0.12,
    parentSemiMajorAxisM: 5.204 * AU,
    parentMassKg: M_SUN,
  }),
  saturn: makeBody({
    id: 'saturn',
    name: 'Saturn',
    kind: 'planet',
    envelopeType: 'fluid',
    massKg: 5.6834e26,
    radiusM: 58_232_000,
    oblateness: 0.09796,
    spinPeriodHours: 10.656,
    axialTiltDeg: 26.73,
    atmosphereTopM: 1_400_000,
    seaLevelDensityKgM3: 0.19,
    scaleHeightM: 59_500,
    restitution: 0.12,
    parentSemiMajorAxisM: 9.583 * AU,
    parentMassKg: M_SUN,
  }),
  uranus: makeBody({
    id: 'uranus',
    name: 'Uranus',
    kind: 'planet',
    envelopeType: 'fluid',
    massKg: 8.6810e25,
    radiusM: 25_362_000,
    oblateness: 0.02293,
    spinPeriodHours: -17.24,
    axialTiltDeg: 97.77,
    atmosphereTopM: 800_000,
    seaLevelDensityKgM3: 0.42,
    scaleHeightM: 27_700,
    restitution: 0.1,
    parentSemiMajorAxisM: 19.201 * AU,
    parentMassKg: M_SUN,
  }),
  neptune: makeBody({
    id: 'neptune',
    name: 'Neptune',
    kind: 'planet',
    envelopeType: 'fluid',
    massKg: 1.02413e26,
    radiusM: 24_622_000,
    oblateness: 0.01708,
    spinPeriodHours: 16.11,
    axialTiltDeg: 28.32,
    atmosphereTopM: 700_000,
    seaLevelDensityKgM3: 0.45,
    scaleHeightM: 19_700,
    restitution: 0.1,
    parentSemiMajorAxisM: 30.047 * AU,
    parentMassKg: M_SUN,
  }),
  pluto: makeBody({
    id: 'pluto',
    name: 'Pluto',
    kind: 'dwarf',
    massKg: 1.303e22,
    radiusM: 1_188_300,
    spinPeriodHours: -153.29,
    axialTiltDeg: 122.53,
    atmosphereTopM: 150_000,
    seaLevelDensityKgM3: 1e-5,
    scaleHeightM: 50_000,
    restitution: 0.3,
    parentSemiMajorAxisM: 39.482 * AU,
    parentMassKg: M_SUN,
  }),
  ceres: makeBody({
    id: 'ceres',
    name: 'Ceres',
    kind: 'dwarf',
    massKg: 9.3835e20,
    radiusM: 469_730,
    oblateness: 0.072,
    spinPeriodHours: 9.074,
    axialTiltDeg: 4.0,
    restitution: 0.25,
    parentSemiMajorAxisM: 2.767 * AU,
    parentMassKg: M_SUN,
  }),
};

/**
 * Exponential barometric atmosphere density (kg/m^3). Strictly 0 outside `atmosphereTopM`.
 */
export function computeAtmosphereDensityKgM3(
  body: CelestialRigidBody,
  altitudeM: number
): number {
  if (body.atmosphereTopM <= 0 || body.seaLevelDensityKgM3 <= 0) return 0;
  if (altitudeM >= body.atmosphereTopM) return 0;
  const h = Math.max(0, altitudeM);
  return body.seaLevelDensityKgM3 * Math.exp(-h / Math.max(1, body.scaleHeightM));
}

/**
 * Computes inverse-square gravitational acceleration (m/s^2) toward a body center,
 * clamped at 1.0 × body radius to stay consistent with rigid-body contact gravity.
 * Writes `out` cleanly by default; pass `accumulate = true` for multi-body N-body sums.
 */
export function computeGravityAccelFromBody(
  posX: number,
  posY: number,
  posZ: number,
  bodyX: number,
  bodyY: number,
  bodyZ: number,
  body: CelestialRigidBody,
  out: { ax: number; ay: number; az: number },
  accumulate = false
): number {
  const dx = bodyX - posX;
  const dy = bodyY - posY;
  const dz = bodyZ - posZ;
  const distSq = dx * dx + dy * dy + dz * dz;
  const actualDist = Math.sqrt(distSq);
  const minDistSq = body.radiusM * body.radiusM;
  const safeSq = Math.max(distSq, minDistSq);
  const gMag = body.gmM3S2 / safeSq;
  const invDirDist = actualDist > 1e-6 ? 1 / actualDist : 0;
  const gx = dx * invDirDist * gMag;
  const gy = dy * invDirDist * gMag;
  const gz = dz * invDirDist * gMag;
  if (accumulate) {
    out.ax += gx;
    out.ay += gy;
    out.az += gz;
  } else {
    out.ax = gx;
    out.ay = gy;
    out.az = gz;
  }
  return gMag;
}

/**
 * Resolves solid hard-surface contact, atmospheric drag deceleration, and damped bounce
 * for a dynamic body (spacecraft or asteroid) interacting with a celestial rigid body.
 */
export function resolveSolidRigidBodyContact(params: {
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  bodyPos: { x: number; y: number; z: number };
  bodyVel: { x: number; y: number; z: number };
  body: CelestialRigidBody;
  colliderRadiusM: number;
  dt: number;
  dragAreaOverMass?: number; // Cd * A / m (default ~0.04 m^2/kg)
  tangentialFriction?: number;
}): SolidContactTelemetry {
  const {
    pos,
    vel,
    bodyPos,
    bodyVel,
    body,
    colliderRadiusM,
    dt,
    dragAreaOverMass = 0.04,
    tangentialFriction = 0.12,
  } = params;

  const dx = pos.x - bodyPos.x;
  const dy = pos.y - bodyPos.y;
  const dz = pos.z - bodyPos.z;
  const dist = Math.hypot(dx, dy, dz);
  const surfaceDist = body.radiusM + Math.max(0, colliderRadiusM);
  const altitudeM = dist - surfaceDist;

  const rvx = vel.x - bodyVel.x;
  const rvy = vel.y - bodyVel.y;
  const rvz = vel.z - bodyVel.z;
  const relSpeedMs = Math.hypot(rvx, rvy, rvz);

  const safeDist = Math.max(dist, 1e-6);
  const nx = dist > 1e-6 ? dx / safeDist : 0;
  const ny = dist > 1e-6 ? dy / safeDist : 1;
  const nz = dist > 1e-6 ? dz / safeDist : 0;
  const radialVel = rvx * nx + rvy * ny + rvz * nz;

  const surfaceGravityMs2 = body.gmM3S2 / Math.max(dist * dist, body.radiusM * body.radiusM);

  // Atmospheric drag (quadratic) evaluated at the same surface altitude reference
  const atmoAltitudeM = Math.max(0, altitudeM);
  const atmoDensityKgM3 = computeAtmosphereDensityKgM3(body, atmoAltitudeM);
  let dragAccelMs2 = 0;
  if (atmoDensityKgM3 > 0 && relSpeedMs > 1e-3 && dt > 0) {
    dragAccelMs2 = 0.5 * atmoDensityKgM3 * relSpeedMs * relSpeedMs * dragAreaOverMass;
    // Clamp deceleration so drag never reverses velocity inside a single frame
    const maxDv = relSpeedMs * 0.85;
    const dv = Math.min(maxDv, dragAccelMs2 * dt);
    const invV = 1 / relSpeedMs;
    vel.x -= rvx * invV * dv;
    vel.y -= rvy * invV * dv;
    vel.z -= rvz * invV * dv;
  }

  let contactState: SolidContactTelemetry['contactState'] =
    atmoDensityKgM3 > 0 ? 'atmo' : 'clear';
  let impactSpeedMs = 0;

  if (altitudeM <= 0) {
    // Hard-surface positional projection (zero tunneling)
    pos.x = bodyPos.x + nx * surfaceDist;
    pos.y = bodyPos.y + ny * surfaceDist;
    pos.z = bodyPos.z + nz * surfaceDist;

    const currRvx = vel.x - bodyVel.x;
    const currRvy = vel.y - bodyVel.y;
    const currRvz = vel.z - bodyVel.z;
    const vn = currRvx * nx + currRvy * ny + currRvz * nz;

    if (vn < 0) {
      impactSpeedMs = -vn;
      if (body.envelopeType === 'fluid') {
        // Fluid gas/plasma envelope: energy-neutral normal cancellation with smooth fluid damping
        const fluidDamp = Math.exp(-3.5 * Math.max(dt, 0.016));
        vel.x = bodyVel.x + (currRvx - nx * vn) * fluidDamp;
        vel.y = bodyVel.y + (currRvy - ny * vn) * fluidDamp;
        vel.z = bodyVel.z + (currRvz - nz * vn) * fluidDamp;
        contactState = impactSpeedMs > 25 ? 'atmo' : 'contact';
      } else {
        // Smooth restitution ramp from 2 m/s (settled contact) to 10 m/s (full bounce)
        const bounceT = Math.max(0, Math.min(1, (impactSpeedMs - 2.0) / 8.0));
        const bounceFactor = 1.0 + body.restitution * bounceT;
        vel.x -= nx * vn * bounceFactor;
        vel.y -= ny * vn * bounceFactor;
        vel.z -= nz * vn * bounceFactor;

        // Tangential friction during contact
        const tvx = currRvx - nx * vn;
        const tvy = currRvy - ny * vn;
        const tvz = currRvz - nz * vn;
        vel.x -= tvx * tangentialFriction;
        vel.y -= tvy * tangentialFriction;
        vel.z -= tvz * tangentialFriction;

        contactState = impactSpeedMs > 25 ? 'impact' : 'contact';
      }
    } else {
      contactState = 'contact';
    }
  }

  const timeToImpactS =
    altitudeM > 0 && radialVel < -0.5 ? altitudeM / -radialVel : null;

  return {
    nearestBodyId: body.id,
    altitudeM: Math.max(0, altitudeM),
    surfaceGravityMs2,
    atmoDensityKgM3,
    dragAccelMs2,
    relSpeedMs,
    timeToImpactS,
    contactState,
    impactSpeedMs,
  };
}
