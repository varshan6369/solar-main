import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveSolarBodyRadius,
  computePlanetTrueRatioMultiplier,
  computeShipFramingMetrics,
  computeSolarSpeedScaleKmPerUnit,
  computeSolidBodyCollisionRadius,
  formatShipPhysicalSpeed,
  getTierMeta,
  UNIVERSE_TIERS,
} from './playerSpaceship';
import { AU_METERS, SPEED_OF_LIGHT_MS } from '../astronomy/floatingOrigin';
import { TRUE_AU_SCENE_UNITS } from '../astronomy/ephemeris';
import { GALACTIC_KLY_PER_SCENE_UNIT } from '../astronomy/galactic';
import {
  EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT,
  UNIVERSE_GLY_PER_SCENE_UNIT,
} from '../astronomy/extragalacticCatalog';
import { CELESTIAL_BODIES } from '../astronomy/planetsData';

const C_KM_S = SPEED_OF_LIGHT_MS / 1000;

test('solar tier uses the authoritative AU/scene-unit conversion in true-1to1 mode', () => {
  const expectedC = (AU_METERS / 1000 / TRUE_AU_SCENE_UNITS) / C_KM_S;
  const label = formatShipPhysicalSpeed('solar', 1, { scaleMode: 'true-1to1' });
  assert.ok(label.endsWith('c'), `expected relativistic label, got ${label}`);
  assert.ok(
    Math.abs(parseFloat(label) - expectedC) < 0.05,
    `${label} should be ≈${expectedC.toFixed(1)} c`
  );
});

test('solar tier comparison mode derives local radial tangent km/unit speed', () => {
  const kmPerUInner = computeSolarSpeedScaleKmPerUnit('comparison', 18.8);
  const kmPerUOuter = computeSolarSpeedScaleKmPerUnit('comparison', 110);
  assert.ok(Number.isFinite(kmPerUInner) && Number.isFinite(kmPerUOuter));
  assert.ok(
    kmPerUOuter > kmPerUInner * 1.5,
    `outer compressed scale (${kmPerUOuter}) should exceed inner (${kmPerUInner})`
  );
  const innerLabel = formatShipPhysicalSpeed('solar', 1, {
    scaleMode: 'comparison',
    sunDistSceneUnits: 18.8,
  });
  const outerLabel = formatShipPhysicalSpeed('solar', 1, {
    scaleMode: 'comparison',
    sunDistSceneUnits: 110,
  });
  assert.notEqual(innerLabel, outerLabel);
});

test('regression guard: legacy 14000 factor never returns', () => {
  assert.ok(!formatShipPhysicalSpeed('solar', 1).includes('14,000'));
});

test('zero and negative speeds clamp', () => {
  assert.equal(formatShipPhysicalSpeed('solar', 0), '0 km/s');
  assert.equal(formatShipPhysicalSpeed('solar', -5), '0 km/s');
});

test('all 8 cosmic tiers format speeds directly from authoritative scale constants', () => {
  assert.equal(formatShipPhysicalSpeed('neighborhood', 1), '1.00 ly/s');
  assert.equal(formatShipPhysicalSpeed('neighborhood', 0.05), `${(0.05 * 365.25).toFixed(1)} ld/s`);

  // Milky Way: 500 ly/u = 0.50 kly/u (never legacy 0.45)
  assert.equal(GALACTIC_KLY_PER_SCENE_UNIT, 0.5);
  assert.equal(formatShipPhysicalSpeed('milkyway', 1), '500 ly/s');
  assert.equal(formatShipPhysicalSpeed('milkyway', 4), '2.00 kly/s');

  assert.equal(
    formatShipPhysicalSpeed('localgroup', 20),
    `${(20 * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.localgroup).toFixed(2)} Mly/s`
  );
  assert.equal(
    formatShipPhysicalSpeed('virgo', 10),
    `${(10 * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.virgo).toFixed(1)} Mly/s`
  );
  assert.equal(
    formatShipPhysicalSpeed('supercluster', 10),
    `${(10 * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.supercluster).toFixed(0)} Mly/s`
  );
  assert.equal(
    formatShipPhysicalSpeed('cosmicweb', 10),
    `${Math.round(10 * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.cosmicweb)} Mly/s`
  );
  assert.equal(
    formatShipPhysicalSpeed('cosmicweb', 20),
    `${((20 * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.cosmicweb) / 1000).toFixed(2)} Gly/s`
  );
  assert.equal(
    formatShipPhysicalSpeed('universe', 10),
    `${(10 * UNIVERSE_GLY_PER_SCENE_UNIT).toFixed(2)} Gly/s`
  );
});

test('true-ratio planet multiplier preserves physical Sun-to-planet ratios without 0.14 inflation', () => {
  const sunDiam = CELESTIAL_BODIES.sun.diameterKm;
  const sunBaseR = CELESTIAL_BODIES.sun.sceneRadius;
  const earth = CELESTIAL_BODIES.earth;
  const mercury = CELESTIAL_BODIES.mercury;
  const jupiter = CELESTIAL_BODIES.jupiter;

  const earthMult = computePlanetTrueRatioMultiplier(
    earth.diameterKm,
    earth.sceneRadius,
    sunDiam,
    sunBaseR
  );
  const mercuryMult = computePlanetTrueRatioMultiplier(
    mercury.diameterKm,
    mercury.sceneRadius,
    sunDiam,
    sunBaseR
  );
  const jupiterMult = computePlanetTrueRatioMultiplier(
    jupiter.diameterKm,
    jupiter.sceneRadius,
    sunDiam,
    sunBaseR
  );

  const earthEffR = computeEffectiveSolarBodyRadius(earth.sceneRadius, earthMult);
  const mercuryEffR = computeEffectiveSolarBodyRadius(mercury.sceneRadius, mercuryMult);
  const jupiterEffR = computeEffectiveSolarBodyRadius(jupiter.sceneRadius, jupiterMult);

  assert.ok(earthMult < 0.14, `Earth multiplier (${earthMult}) must not clamp at legacy 0.14`);
  assert.ok(mercuryMult < earthMult, 'Mercury must stay physically smaller than Earth');
  assert.ok(
    Math.abs(earthEffR / sunBaseR - earth.diameterKm / sunDiam) < 1e-6,
    'Earth rendered ratio must match true diameterKm / sunDiameterKm'
  );
  assert.ok(
    Math.abs(mercuryEffR / sunBaseR - mercury.diameterKm / sunDiam) < 1e-6,
    'Mercury rendered ratio must match true diameterKm / sunDiameterKm'
  );
  assert.ok(
    Math.abs(jupiterEffR / sunBaseR - jupiter.diameterKm / sunDiam) < 1e-6,
    'Jupiter rendered ratio must match true diameterKm / sunDiameterKm'
  );

  assert.ok(
    Math.abs(computeSolidBodyCollisionRadius('sun', sunBaseR) - sunBaseR * 1.08) < 1e-6
  );
  assert.ok(
    Math.abs(computeSolidBodyCollisionRadius('earth', earthEffR) - earthEffR * 1.04) < 1e-6
  );
});

test('ship framing metrics keep hull scale bounded and extra collision clearance ahead of prow', () => {
  for (const near of [0.04, 0.25, 1.2, 1.8, 12.0]) {
    for (const view of ['chase', 'cockpit', 'wing', 'top', 'cinematic'] as const) {
      const m = computeShipFramingMetrics(near, view);
      assert.ok(m.shipScale <= 0.95 + 1e-9, `hull scale ${m.shipScale} exceeded 0.95 cap`);
      assert.ok(m.anchorDist >= 1.85 && m.anchorDist <= 6.4);
      if (view === 'cockpit') {
        assert.equal(m.forwardDist, 0);
        assert.ok(m.extraCollisionClearance >= 0.18);
      } else {
        assert.ok(
          m.extraCollisionClearance >= m.forwardDist + m.noseHalfLen - 1e-9,
          `clearance ${m.extraCollisionClearance} must cover ship prow reach`
        );
      }
    }
  }
});

test('ship framing scales hull well below visited star, planet, and moon radii', () => {
  const bodies = [
    { name: 'Proxima Centauri', radius: 0.095 },
    { name: 'TRAPPIST-1', radius: 0.095 },
    { name: 'Sol', radius: 0.22 },
    { name: 'Sol close', radius: 0.0096 },
    { name: 'Betelgeuse', radius: 0.42 },
    { name: 'Earth', radius: 1.0 },
    { name: 'Moon', radius: 0.27 },
  ];
  for (const body of bodies) {
    const near = body.radius < 0.05 ? 0.001 : 0.04;
    for (const view of ['chase', 'cockpit', 'wing', 'top', 'cinematic'] as const) {
      const m = computeShipFramingMetrics(near, view, body.radius);
      const hullLength = m.noseHalfLen * 2;
      assert.ok(
        hullLength < body.radius * 0.25,
        `${body.name} (${view}): hullLength ${hullLength} should be < 25% of radius ${body.radius}`
      );
      if (view !== 'cockpit') {
        assert.ok(m.extraCollisionClearance >= m.forwardDist + m.noseHalfLen - 1e-9);
      }
    }
  }
});

test('tier table integrity', () => {
  assert.equal(UNIVERSE_TIERS.length, 8);
  assert.deepEqual(
    UNIVERSE_TIERS.map((t) => t.index),
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
  assert.equal(new Set(UNIVERSE_TIERS.map((t) => t.id)).size, 8);
});

test('exotic stages resolve to index 0 with named labels', () => {
  for (const id of ['pulsar', 'neutron-star', 'stephenson-218', 'ton618'] as const) {
    assert.equal(getTierMeta(id).index, 0);
    assert.ok(getTierMeta(id).name.length > 0);
  }
});
