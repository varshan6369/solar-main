import * as THREE from 'three';
import {
  computeSolarGalacticPosition,
  GALACTIC_CONSTANTS,
  lyToGalacticScene,
  sampleLogSpiralPoint,
} from '../astronomy/galactic';
import { CelestialBodyId } from '../astronomy/planetsData';
import {
  createBoxyPeanutBulgeMaterial,
  createDarkDustShaderMaterial,
  createGalacticStarShaderMaterial,
  createHiiNebulaShaderMaterial,
  createMilkyWayDiskShaderMaterial,
  createSgrAAccretionShaderMaterial,
  createWarpedGalacticDiskGeometry,
  MILKY_WAY_BAR_ANGLE_RAD,
  MILKY_WAY_DISK_RADIUS_UNITS,
  MILKY_WAY_PITCH_ANGLE_RAD,
  sampleGalacticWarpY,
  sampleSpiralTangentAngleRad,
} from './milkyWayShaders';

export interface MilkyWayAssembly {
  root: THREE.Group;
  solarSystemMarker: THREE.Group;
  miniPlanetsGroup: THREE.Group;
  trailLine: THREE.Line;
  trailPositions: Float32Array;
  trailCount: number;
  apexArrow: THREE.ArrowHelper;
  sgrCoreGroup: THREE.Group;
  sgrAHitProxy: THREE.Mesh;
  solarHitProxy: THREE.Mesh;
  armLabelAnchors: Array<{ name: string; position: THREE.Vector3 }>;
  updateGalacticMotion: (phaseRad: number, elapsedVisual?: number) => void;
}

const TRAIL_SEGMENTS = 160;
const GALACTIC_PATTERN_SPIN_RAD_S = 0.0045;

function createGalacticCircleGeometry(radius: number, segments = 160): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * Builds the upgraded multi-layered 3D Milky Way Barred Spiral Galaxy (scale: 1 unit = 500 ly):
 *  1) Multi-layer 3D warped GLSL barred-spiral photometric disk + boxy/peanut X-bulge volume
 *  2) Triaxial nuclear cusp, X-bulge, 27-deg bar, and Central Molecular Zone (CMZ) ring
 *  3) Four warped logarithmic spiral arms + Orion-Cygnus Spur (midplane & foreground supergiants)
 *  4) Volumetric FBM H-II emission nebulae along arm shock fronts
 *  5) Perspective-aligned anisotropic dark molecular dust filaments
 *  6) EHT-calibrated geodesic raymarched Sgr A* black hole core
 *  7) Barred-irregular LMC (with Tarantula Nebula), SMC, Magellanic Stream, and Globular Halo
 */
export function createMilkyWayAssembly(): MilkyWayAssembly {
  const root = new THREE.Group();
  root.name = 'milky-way-galaxy';

  // Coherent rotating galactic disk & bar frame (rotates clockwise from Galactic North +Y)
  const galacticPatternGroup = new THREE.Group();
  galacticPatternGroup.name = 'milky-way-pattern-group';
  root.add(galacticPatternGroup);

  let seed = 88421;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const gauss = () => {
    const u1 = Math.max(1e-6, rand());
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(u2 * Math.PI * 2);
  };

  const color = new THREE.Color();
  const barAngleRad = MILKY_WAY_BAR_ANGLE_RAD;
  const cosBar = Math.cos(barAngleRad);
  const sinBar = Math.sin(barAngleRad);

  // =========================================================================
  // 1. MULTI-LAYER 3D WARPED GLSL PHOTOMETRIC DISK & X-SHAPED BULGE VOLUME
  // =========================================================================
  const midDiskGeo = createWarpedGalacticDiskGeometry(MILKY_WAY_DISK_RADIUS_UNITS, 56, 128, 0, 1.0);
  const spiralDiskMesh = new THREE.Mesh(
    midDiskGeo,
    createMilkyWayDiskShaderMaterial({ opacity: 0.94, layerSeed: 0.0, detailGain: 1.18 })
  );
  spiralDiskMesh.name = 'milky-way-photometric-disk';
  spiralDiskMesh.renderOrder = -1;
  galacticPatternGroup.add(spiralDiskMesh);

  const thickDiskGeoUpper = createWarpedGalacticDiskGeometry(
    MILKY_WAY_DISK_RADIUS_UNITS * 0.96,
    34,
    96,
    0.72,
    0.92
  );
  const upperThickDisk = new THREE.Mesh(
    thickDiskGeoUpper,
    createMilkyWayDiskShaderMaterial({ opacity: 0.30, layerSeed: 1.85, detailGain: 0.80 })
  );
  upperThickDisk.name = 'milky-way-photometric-disk-upper';
  upperThickDisk.renderOrder = -2;
  galacticPatternGroup.add(upperThickDisk);

  const thickDiskGeoLower = createWarpedGalacticDiskGeometry(
    MILKY_WAY_DISK_RADIUS_UNITS * 0.96,
    34,
    96,
    -0.72,
    0.92
  );
  const lowerThickDisk = new THREE.Mesh(
    thickDiskGeoLower,
    createMilkyWayDiskShaderMaterial({ opacity: 0.30, layerSeed: -1.85, detailGain: 0.80 })
  );
  lowerThickDisk.name = 'milky-way-photometric-disk-lower';
  lowerThickDisk.renderOrder = -2;
  galacticPatternGroup.add(lowerThickDisk);

  // Triaxial Boxy/Peanut Bulge Halo Envelope aligned exactly on bar major axis
  const bulgeEnvelopeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 36, 24),
    createBoxyPeanutBulgeMaterial()
  );
  bulgeEnvelopeMesh.name = 'milky-way-bulge-volume';
  bulgeEnvelopeMesh.scale.set(25.5, 7.6, 11.4);
  bulgeEnvelopeMesh.rotation.y = -barAngleRad;
  bulgeEnvelopeMesh.renderOrder = 0;
  galacticPatternGroup.add(bulgeEnvelopeMesh);

  // =========================================================================
  // 2. CENTRAL BULGE, X-BULGE & 27-DEG GALACTIC BAR (8,200 stars) + CMZ RING
  // =========================================================================
  const coreCount = 8200;
  const corePos = new Float32Array(coreCount * 3);
  const coreCol = new Float32Array(coreCount * 3);
  const coreSize = new Float32Array(coreCount);
  const coreBright = new Float32Array(coreCount);

  for (let i = 0; i < coreCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;

    if (i < 2700) {
      // Spheroidal nuclear cusp concentrating steeply toward Sgr A*
      const r = Math.pow(rand(), 1.95) * 11.5;
      const a = rand() * Math.PI * 2;
      const cosPhi = 2 * rand() - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      x = r * sinPhi * Math.cos(a);
      z = r * sinPhi * Math.sin(a);
      y = r * cosPhi * 0.48;
    } else if (i < 5100) {
      // Boxy / Peanut X-bulge stars flaring at +/-5..11 units along the bar
      const signU = rand() < 0.5 ? -1 : 1;
      const u = signU * (2.2 + Math.pow(rand(), 0.85) * 11.8);
      const v = gauss() * 2.55;
      const xFlare = 1.0 + 0.65 * Math.exp(-Math.pow((Math.abs(u) - 7.4) / 3.8, 2));
      x = u * cosBar - v * sinBar;
      z = u * sinBar + v * cosBar;
      y = gauss() * 1.42 * xFlare;
    } else {
      // Elongated 27-deg Galactic Bar spanning ~25,000 ly (+/-25 units)
      const u = (rand() + rand() - 1) * 23.5;
      const taper = 0.38 + 0.62 * Math.max(0, 1 - Math.abs(u) / 25);
      const v = (rand() + rand() - 1) * (5.4 * taper);
      x = u * cosBar - v * sinBar;
      z = u * sinBar + v * cosBar;
      const rPlane = Math.hypot(x, z);
      y = (rand() + rand() - 1) * (2.8 * Math.exp(-rPlane / 16.5));
    }

    corePos[i * 3] = x;
    corePos[i * 3 + 1] = y;
    corePos[i * 3 + 2] = z;

    const radialDist = Math.hypot(x, z);
    const coreProximity = Math.exp(-radialDist / 10.8);
    const lum = 0.48 + coreProximity * 0.56 + rand() * 0.24;
    const tempRoll = rand();
    if (tempRoll > 0.78) {
      // Hot golden-white nuclear giants
      color.setRGB(1.0, 0.94 - rand() * 0.05, 0.76 + coreProximity * 0.18);
    } else {
      // Classic K/M giant warm amber-ivory bar stellar population
      color.setRGB(
        1.0,
        0.79 + coreProximity * 0.16 - rand() * 0.08,
        0.46 + coreProximity * 0.38 - rand() * 0.10
      );
    }
    coreCol[i * 3] = color.r;
    coreCol[i * 3 + 1] = color.g;
    coreCol[i * 3 + 2] = color.b;
    coreSize[i] = 1.35 + Math.pow(rand(), 2.3) * 2.5 + coreProximity * 0.85;
    coreBright[i] = Math.min(1.22, lum);
  }

  const coreGeo = new THREE.BufferGeometry();
  coreGeo.setAttribute('position', new THREE.BufferAttribute(corePos, 3));
  coreGeo.setAttribute('aColor', new THREE.BufferAttribute(coreCol, 3));
  coreGeo.setAttribute('aSize', new THREE.BufferAttribute(coreSize, 1));
  coreGeo.setAttribute('aBright', new THREE.BufferAttribute(coreBright, 1));
  const corePoints = new THREE.Points(coreGeo, createGalacticStarShaderMaterial(0.86));
  corePoints.name = 'milky-way-core-bulge';
  corePoints.frustumCulled = false;
  corePoints.renderOrder = 0;
  galacticPatternGroup.add(corePoints);

  // Central Molecular Zone (CMZ) Elliptical Star-Forming Gas & Cluster Ring around Sgr A*
  const cmzCount = 720;
  const cmzPos = new Float32Array(cmzCount * 3);
  const cmzCol = new Float32Array(cmzCount * 3);
  const cmzSize = new Float32Array(cmzCount);
  const cmzBright = new Float32Array(cmzCount);
  for (let i = 0; i < cmzCount; i++) {
    const phi = rand() * Math.PI * 2;
    const radJitter = 0.82 + rand() * 0.36;
    const u = Math.cos(phi) * 5.8 * radJitter;
    const v = Math.sin(phi) * 2.75 * radJitter;
    cmzPos[i * 3] = u * cosBar - v * sinBar;
    cmzPos[i * 3 + 1] = (rand() - 0.5) * 0.42;
    cmzPos[i * 3 + 2] = u * sinBar + v * cosBar;

    if (rand() > 0.72) {
      // Dense ionized H-alpha & Quintuplet-like nuclear clusters
      color.setRGB(0.98, 0.48, 0.56);
    } else {
      color.setRGB(1.0, 0.84, 0.52);
    }
    cmzCol[i * 3] = color.r;
    cmzCol[i * 3 + 1] = color.g;
    cmzCol[i * 3 + 2] = color.b;
    cmzSize[i] = 1.65 + rand() * 2.1;
    cmzBright[i] = 0.42 + rand() * 0.44;
  }
  const cmzGeo = new THREE.BufferGeometry();
  cmzGeo.setAttribute('position', new THREE.BufferAttribute(cmzPos, 3));
  cmzGeo.setAttribute('aColor', new THREE.BufferAttribute(cmzCol, 3));
  cmzGeo.setAttribute('aSize', new THREE.BufferAttribute(cmzSize, 1));
  cmzGeo.setAttribute('aBright', new THREE.BufferAttribute(cmzBright, 1));
  const cmzPoints = new THREE.Points(cmzGeo, createGalacticStarShaderMaterial(0.72));
  cmzPoints.name = 'milky-way-cmz-ring';
  cmzPoints.frustumCulled = false;
  cmzPoints.renderOrder = 1;
  galacticPatternGroup.add(cmzPoints);

  // =========================================================================
  // 3. FOUR WARPED LOGARITHMIC SPIRAL ARMS + ORION SPUR (16,400 stars)
  // =========================================================================
  function buildSpiralArmPoints(count: number, renderOrder: number, isForeground: boolean): THREE.Points {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const br = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      const isSpur = i > count * 0.89 && i <= count * 0.96;
      const isOuterFeathered = i > count * 0.96;

      if (isOuterFeathered) {
        // Diffuse outer disk & tidal edge stars obeying galactic HI warp
        const r = 68 + rand() * 44;
        const theta = rand() * Math.PI * 2;
        x = r * Math.cos(theta);
        z = r * Math.sin(theta);
        y = sampleGalacticWarpY(x, z) + gauss() * 1.1;
      } else if (!isSpur) {
        const armIndex = i % 4;
        const t = Math.pow(rand(), 0.86);
        const pt = sampleLogSpiralPoint(armIndex, 4, t, MILKY_WAY_PITCH_ANGLE_RAD);
        const isTightRidge = rand() < 0.64;
        const ridge = isTightRidge ? 1.4 + t * 3.4 : 2.7 + t * 7.6;
        x = pt.x + (rand() + rand() - 1) * ridge;
        z = pt.z + (rand() + rand() - 1) * ridge;
        const warpY = sampleGalacticWarpY(x, z);
        y = warpY + (rand() + rand() - 1) * (isForeground ? 1.5 - t * 0.45 : 1.08 - t * 0.48);
        if (isForeground) {
          y += y >= warpY ? 0.36 : -0.36;
        }
      } else {
        // Orion-Cygnus Local Spur around Solar galactocentric radius (~53.34 units)
        const spurT = rand();
        const angle = 0.22 + spurT * 0.92;
        const r = 47.5 + spurT * 11.2 + (rand() - 0.5) * 3.1;
        x = r * Math.cos(angle);
        z = r * Math.sin(angle);
        y = sampleGalacticWarpY(x, z) + (rand() - 0.5) * 1.05;
      }

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      const roll = rand();
      const lum = isOuterFeathered ? 0.32 + rand() * 0.35 : 0.54 + rand() * 0.54;
      if (roll > 0.955) {
        // H-alpha star-forming emission knot stars
        color.setRGB(0.96, 0.42, 0.56);
      } else if (roll > 0.36) {
        // Young hot O/B spiral-arm supergiants (sapphire-blue -> icy blue-white)
        const blueMix = (roll - 0.36) / 0.595;
        color.setRGB(0.54 + blueMix * 0.30, 0.77 + blueMix * 0.17, 1.0);
      } else if (roll > 0.14) {
        // Crisp white A/F stars
        color.setRGB(0.92, 0.95, 1.0);
      } else {
        // Warm disk G/K stars
        color.setRGB(0.98, 0.87, 0.68);
      }

      col[i * 3] = color.r;
      col[i * 3 + 1] = color.g;
      col[i * 3 + 2] = color.b;
      sz[i] = roll > 0.91 ? 2.8 + rand() * 2.3 : 1.25 + Math.pow(rand(), 1.8) * 1.95;
      br[i] = Math.min(1.24, lum);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(br, 1));

    const pts = new THREE.Points(geo, createGalacticStarShaderMaterial(0.92));
    pts.frustumCulled = false;
    pts.renderOrder = renderOrder;
    return pts;
  }

  const armPoints = buildSpiralArmPoints(14_000, 1, false);
  armPoints.name = 'milky-way-spiral-arms';
  galacticPatternGroup.add(armPoints);

  const armForegroundPoints = buildSpiralArmPoints(2_400, 4, true);
  armForegroundPoints.name = 'milky-way-spiral-foreground';
  galacticPatternGroup.add(armForegroundPoints);

  // =========================================================================
  // 4. VOLUMETRIC FBM H-II EMISSION NEBULAE (680 star-forming complexes)
  // =========================================================================
  const hiiCount = 680;
  const hiiPos = new Float32Array(hiiCount * 3);
  const hiiCol = new Float32Array(hiiCount * 3);
  const hiiSize = new Float32Array(hiiCount);
  const hiiBright = new Float32Array(hiiCount);
  const hiiSeed = new Float32Array(hiiCount);

  for (let i = 0; i < hiiCount; i++) {
    const isOrionKnot = i > hiiCount * 0.87;
    let x = 0;
    let y = 0;
    let z = 0;
    if (!isOrionKnot) {
      const armIdx = i % 4;
      const t = 0.10 + Math.pow(rand(), 0.90) * 0.78;
      const pt = sampleLogSpiralPoint(armIdx, 4, t, MILKY_WAY_PITCH_ANGLE_RAD);
      const spread = 0.9 + t * 2.15;
      x = pt.x + (rand() + rand() - 1) * spread;
      z = pt.z + (rand() + rand() - 1) * spread;
      y = sampleGalacticWarpY(x, z) + (rand() - 0.5) * 0.52;
    } else {
      const st = rand();
      const ang = 0.24 + st * 0.86;
      const r = 47.8 + st * 10.6 + (rand() - 0.5) * 2.1;
      x = r * Math.cos(ang);
      z = r * Math.sin(ang);
      y = sampleGalacticWarpY(x, z) + (rand() - 0.5) * 0.45;
    }
    hiiPos[i * 3] = x;
    hiiPos[i * 3 + 1] = y;
    hiiPos[i * 3 + 2] = z;

    const pinkMix = rand();
    hiiCol[i * 3] = 0.94;
    hiiCol[i * 3 + 1] = 0.34 + pinkMix * 0.22;
    hiiCol[i * 3 + 2] = 0.52 + pinkMix * 0.22;
    hiiSize[i] = 3.8 + Math.pow(rand(), 1.85) * 5.2;
    hiiBright[i] = 0.28 + rand() * 0.34;
    hiiSeed[i] = rand();
  }
  const hiiGeo = new THREE.BufferGeometry();
  hiiGeo.setAttribute('position', new THREE.BufferAttribute(hiiPos, 3));
  hiiGeo.setAttribute('aColor', new THREE.BufferAttribute(hiiCol, 3));
  hiiGeo.setAttribute('aSize', new THREE.BufferAttribute(hiiSize, 1));
  hiiGeo.setAttribute('aBright', new THREE.BufferAttribute(hiiBright, 1));
  hiiGeo.setAttribute('aSeed', new THREE.BufferAttribute(hiiSeed, 1));
  const hiiPoints = new THREE.Points(hiiGeo, createHiiNebulaShaderMaterial(0.64));
  hiiPoints.name = 'milky-way-hii-knots';
  hiiPoints.frustumCulled = false;
  hiiPoints.renderOrder = 2;
  galacticPatternGroup.add(hiiPoints);

  // =========================================================================
  // 5. ANISOTROPIC DARK INTERSTELLAR DUST FILAMENTS (4,600 clouds)
  // =========================================================================
  const darkDustCount = 4600;
  const darkPos = new Float32Array(darkDustCount * 3);
  const darkCol = new Float32Array(darkDustCount * 3);
  const darkSize = new Float32Array(darkDustCount);
  const darkAlpha = new Float32Array(darkDustCount);
  const darkSeed = new Float32Array(darkDustCount);
  const darkTangent = new Float32Array(darkDustCount * 3);

  for (let i = 0; i < darkDustCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let tx = 1;
    let tz = 0;
    let baseOp = 0.72;
    let ptSize = 5.4;

    if (i < 720) {
      // Subtle translucent dust wisps along outer edges of the 27-deg galactic bar (never blocking the bright golden core)
      const side = i % 2 === 0 ? 1 : -1;
      const u = (rand() * 0.78 + 0.22) * 24.5 * side;
      const v = side * (3.8 + rand() * 1.8) + (rand() - 0.5) * 2.4;
      x = u * cosBar - v * sinBar;
      z = u * sinBar + v * cosBar;
      y = (rand() - 0.5) * 0.55;
      tx = cosBar;
      tz = sinBar;
      baseOp = 0.06 + rand() * 0.06;
      ptSize = 2.6 + rand() * 2.2;
    } else {
      // Delicate translucent shock-front dust wisps complementing Spitzer's baked dust lanes
      const armIndex = i % 4;
      const t = 0.14 + Math.pow(rand(), 0.88) * 0.82;
      const pt = sampleLogSpiralPoint(armIndex, 4, t, MILKY_WAY_PITCH_ANGLE_RAD);
      const rLen = Math.hypot(pt.x, pt.z) || 1;
      const inwardShift = 1.65 + t * 2.9;
      const rFactor = Math.max(0.24, (rLen - inwardShift) / rLen);
      const jitter = 1.2 + t * 2.6;
      x = pt.x * rFactor + (rand() - 0.5) * jitter;
      z = pt.z * rFactor + (rand() - 0.5) * jitter;
      y = sampleGalacticWarpY(x, z) + (rand() - 0.5) * 0.44;
      const tanAngle = sampleSpiralTangentAngleRad(x, z, MILKY_WAY_PITCH_ANGLE_RAD);
      tx = Math.cos(tanAngle);
      tz = Math.sin(tanAngle);
      baseOp = (0.05 + rand() * 0.07) * (1.0 - t * 0.28);
      ptSize = 2.4 + t * 3.0 + rand() * 1.6;
    }

    darkPos[i * 3] = x;
    darkPos[i * 3 + 1] = y;
    darkPos[i * 3 + 2] = z;

    darkTangent[i * 3] = tx;
    darkTangent[i * 3 + 1] = 0;
    darkTangent[i * 3 + 2] = tz;

    // Warm dark-umber interstellar dust (#120905 .. #28160c)
    const shade = 0.65 + rand() * 0.45;
    darkCol[i * 3] = 0.088 * shade;
    darkCol[i * 3 + 1] = 0.044 * shade;
    darkCol[i * 3 + 2] = 0.025 * shade;
    darkSize[i] = ptSize;
    darkAlpha[i] = Math.min(0.16, baseOp);
    darkSeed[i] = rand();
  }

  const darkDustGeo = new THREE.BufferGeometry();
  darkDustGeo.setAttribute('position', new THREE.BufferAttribute(darkPos, 3));
  darkDustGeo.setAttribute('aColor', new THREE.BufferAttribute(darkCol, 3));
  darkDustGeo.setAttribute('aSize', new THREE.BufferAttribute(darkSize, 1));
  darkDustGeo.setAttribute('aOpacity', new THREE.BufferAttribute(darkAlpha, 1));
  darkDustGeo.setAttribute('aSeed', new THREE.BufferAttribute(darkSeed, 1));
  darkDustGeo.setAttribute('aTangent', new THREE.BufferAttribute(darkTangent, 3));

  const darkDustPoints = new THREE.Points(darkDustGeo, createDarkDustShaderMaterial());
  darkDustPoints.name = 'milky-way-dark-dust-lanes';
  darkDustPoints.frustumCulled = false;
  darkDustPoints.renderOrder = 3;
  galacticPatternGroup.add(darkDustPoints);

  // =========================================================================
  // 6. SAGITTARIUS A* SUPERMASSIVE BLACK HOLE CORE (Relativistic Raymarcher)
  // =========================================================================
  const sgrCoreGroup = new THREE.Group();
  const sgrEventHorizon = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 28, 28),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  sgrEventHorizon.renderOrder = 4;
  sgrCoreGroup.add(sgrEventHorizon);

  const sgrAccretionMat = createSgrAAccretionShaderMaterial();
  const sgrBoundGeo = new THREE.SphereGeometry(7.4, 36, 28);
  const sgrAccretionDisk = new THREE.Mesh(sgrBoundGeo, sgrAccretionMat);
  sgrAccretionDisk.name = 'sgr-a-raymarched-core';
  sgrAccretionDisk.renderOrder = 5;
  sgrCoreGroup.add(sgrAccretionDisk);

  const sgrAHitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(5.5, 14, 14),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  sgrAHitProxy.userData.bodyId = 'sagittarius-a' as CelestialBodyId;
  sgrCoreGroup.add(sgrAHitProxy);
  root.add(sgrCoreGroup);

  // =========================================================================
  // 7. SOLAR GALACTIC ORBIT CIRCLE & GALACTOCENTRIC SCALE RINGS
  // =========================================================================
  const sunOrbitRadius = lyToGalacticScene(GALACTIC_CONSTANTS.galactocentricRadiusLy);
  const galacticOrbitRing = new THREE.LineLoop(
    createGalacticCircleGeometry(sunOrbitRadius, 220),
    new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    })
  );
  root.add(galacticOrbitRing);

  [20_000, 40_000, 52_000].forEach((ly) => {
    const gridRing = new THREE.LineLoop(
      createGalacticCircleGeometry(lyToGalacticScene(ly), 160),
      new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      })
    );
    gridRing.position.y = -0.15;
    root.add(gridRing);
  });

  // Live Dynamic Gradient Trailing Galactic Trajectory Line
  const trailPositions = new Float32Array(TRAIL_SEGMENTS * 3);
  const trailColors = new Float32Array(TRAIL_SEGMENTS * 3);
  for (let i = 0; i < TRAIL_SEGMENTS; i++) {
    const frac = i / (TRAIL_SEGMENTS - 1);
    trailColors[i * 3] = 0.08 + frac * 0.22;
    trailColors[i * 3 + 1] = 0.25 + frac * 0.65;
    trailColors[i * 3 + 2] = 0.45 + frac * 0.55;
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  const trailLine = new THREE.Line(
    trailGeo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
    })
  );
  trailLine.frustumCulled = false;
  root.add(trailLine);

  // =========================================================================
  // 8. SOLAR SYSTEM MARKER (Calibrated dual targeting reticle + G2V beacon)
  // =========================================================================
  const solarSystemMarker = new THREE.Group();
  const sunBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  solarSystemMarker.add(sunBeacon);

  const locatorRing = new THREE.LineLoop(
    createGalacticCircleGeometry(3.2, 64),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48, depthWrite: false })
  );
  solarSystemMarker.add(locatorRing);

  const outerLocatorRing = new THREE.LineLoop(
    createGalacticCircleGeometry(4.4, 72),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.18, depthWrite: false })
  );
  solarSystemMarker.add(outerLocatorRing);

  // Kept as an empty group for interface compatibility
  const miniPlanetsGroup = new THREE.Group();
  solarSystemMarker.add(miniPlanetsGroup);

  const apexArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, 0),
    10.0,
    0x38bdf8,
    2.0,
    1.0
  );
  solarSystemMarker.add(apexArrow);

  const solarHitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 14, 14),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  solarHitProxy.userData.bodyId = 'solar-galactic' as CelestialBodyId;
  solarSystemMarker.add(solarHitProxy);

  root.add(solarSystemMarker);

  // =========================================================================
  // 9. SATELLITE DWARF GALAXIES (LMC Barred-Irregular + Tarantula, SMC,
  //    Magellanic Stream, & Population II Globular Cluster Halo)
  // =========================================================================
  function buildLmcAssembly() {
    const cx = -68;
    const cy = -58;
    const cz = -96;
    const lmcStarCount = 1020;
    const pos = new Float32Array(lmcStarCount * 3);
    const col = new Float32Array(lmcStarCount * 3);
    const sz = new Float32Array(lmcStarCount);
    const br = new Float32Array(lmcStarCount);
    const tilt = 0.56;
    const cT = Math.cos(tilt);
    const sT = Math.sin(tilt);

    for (let i = 0; i < lmcStarCount; i++) {
      let lx = 0;
      let ly = 0;
      let lz = 0;
      if (i < 420) {
        // Off-center LMC Golden-White Bar
        const u = (rand() + rand() - 1) * 11.2;
        const v = gauss() * 1.9;
        lx = u * cT - v * sT;
        lz = u * sT + v * cT;
        ly = gauss() * 1.35;
        color.setRGB(1.0, 0.89 - rand() * 0.08, 0.68 + rand() * 0.16);
        sz[i] = 1.6 + rand() * 2.5;
        br[i] = 0.42 + rand() * 0.48;
      } else {
        // Asymmetric outer spiral wrap + scattered irregular halo
        const ang = (rand() * 1.45 - 0.15) * Math.PI;
        const rad = 5.5 + rand() * 10.5;
        lx = Math.cos(ang) * rad * 1.15 + gauss() * 1.8;
        lz = Math.sin(ang) * rad * 0.82 + gauss() * 1.8;
        ly = gauss() * 2.4;
        if (rand() > 0.86) {
          color.setRGB(0.96, 0.44, 0.64);
        } else {
          color.setRGB(0.62 + rand() * 0.25, 0.82 + rand() * 0.14, 1.0);
        }
        sz[i] = 1.4 + rand() * 2.8;
        br[i] = 0.34 + rand() * 0.52;
      }
      pos[i * 3] = cx + lx;
      pos[i * 3 + 1] = cy + ly;
      pos[i * 3 + 2] = cz + lz;
      col[i * 3] = color.r;
      col[i * 3 + 1] = color.g;
      col[i * 3 + 2] = color.b;
    }

    const lmcGeo = new THREE.BufferGeometry();
    lmcGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lmcGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    lmcGeo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    lmcGeo.setAttribute('aBright', new THREE.BufferAttribute(br, 1));
    const lmcPts = new THREE.Points(lmcGeo, createGalacticStarShaderMaterial(0.88));
    lmcPts.name = 'milky-way-lmc';
    root.add(lmcPts);

    // 30 Doradus (Tarantula Nebula) bright ionized emission knot in LMC
    const tarCount = 42;
    const tarPos = new Float32Array(tarCount * 3);
    const tarCol = new Float32Array(tarCount * 3);
    const tarSz = new Float32Array(tarCount);
    const tarBr = new Float32Array(tarCount);
    const tarSeed = new Float32Array(tarCount);
    for (let i = 0; i < tarCount; i++) {
      tarPos[i * 3] = cx + 4.8 + gauss() * 1.65;
      tarPos[i * 3 + 1] = cy + 0.5 + gauss() * 0.7;
      tarPos[i * 3 + 2] = cz - 2.6 + gauss() * 1.5;
      tarCol[i * 3] = 0.98;
      tarCol[i * 3 + 1] = 0.38 + rand() * 0.25;
      tarCol[i * 3 + 2] = 0.62 + rand() * 0.22;
      tarSz[i] = 3.2 + rand() * 3.8;
      tarBr[i] = 0.35 + rand() * 0.42;
      tarSeed[i] = rand();
    }
    const tarGeo = new THREE.BufferGeometry();
    tarGeo.setAttribute('position', new THREE.BufferAttribute(tarPos, 3));
    tarGeo.setAttribute('aColor', new THREE.BufferAttribute(tarCol, 3));
    tarGeo.setAttribute('aSize', new THREE.BufferAttribute(tarSz, 1));
    tarGeo.setAttribute('aBright', new THREE.BufferAttribute(tarBr, 1));
    tarGeo.setAttribute('aSeed', new THREE.BufferAttribute(tarSeed, 1));
    const tarPts = new THREE.Points(tarGeo, createHiiNebulaShaderMaterial(0.75));
    tarPts.name = 'milky-way-lmc-tarantula';
    root.add(tarPts);
  }
  buildLmcAssembly();

  const makeDwarfCloud = (
    name: string,
    cx: number,
    cy: number,
    cz: number,
    spreadX: number,
    spreadY: number,
    spreadZ: number,
    starCount: number,
    tintA: THREE.Color,
    tintB: THREE.Color,
    minBr = 0.25,
    maxBr = 0.90
  ) => {
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    const sz = new Float32Array(starCount);
    const br = new Float32Array(starCount);
    const tmp = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      pos[i * 3] = cx + gauss() * spreadX;
      pos[i * 3 + 1] = cy + gauss() * spreadY;
      pos[i * 3 + 2] = cz + gauss() * spreadZ;
      tmp.copy(tintA).lerp(tintB, rand());
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
      sz[i] = 1.6 + rand() * 3.8;
      br[i] = minBr + Math.pow(rand(), 1.75) * (maxBr - minBr);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(br, 1));
    const pts = new THREE.Points(geo, createGalacticStarShaderMaterial(0.86));
    pts.name = name;
    root.add(pts);
  };

  // Small Magellanic Cloud (SMC, ~200 kly)
  makeDwarfCloud(
    'milky-way-smc',
    -42,
    -86,
    -118,
    8.2,
    3.4,
    5.8,
    480,
    new THREE.Color('#bfdbfe'),
    new THREE.Color('#fde68a')
  );

  // Magellanic Tidal Stream arc bridging SMC/LMC toward the Milky Way halo
  {
    const streamCount = 260;
    const sPos = new Float32Array(streamCount * 3);
    const sCol = new Float32Array(streamCount * 3);
    const sSz = new Float32Array(streamCount);
    const sBr = new Float32Array(streamCount);
    for (let i = 0; i < streamCount; i++) {
      const t = rand();
      const bx = THREE.MathUtils.lerp(-66, -12, t) + Math.sin(t * Math.PI) * 18;
      const by = THREE.MathUtils.lerp(-84, -22, t) - Math.sin(t * Math.PI) * 8;
      const bz = THREE.MathUtils.lerp(-116, -42, t) + Math.cos(t * Math.PI * 0.5) * 12;
      sPos[i * 3] = bx + gauss() * 3.8;
      sPos[i * 3 + 1] = by + gauss() * 3.0;
      sPos[i * 3 + 2] = bz + gauss() * 4.2;
      sCol[i * 3] = 0.55;
      sCol[i * 3 + 1] = 0.72;
      sCol[i * 3 + 2] = 0.96;
      sSz[i] = 2.6 + rand() * 4.2;
      sBr[i] = 0.12 + rand() * 0.22;
    }
    const streamGeo = new THREE.BufferGeometry();
    streamGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    streamGeo.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3));
    streamGeo.setAttribute('aSize', new THREE.BufferAttribute(sSz, 1));
    streamGeo.setAttribute('aBright', new THREE.BufferAttribute(sBr, 1));
    const streamPts = new THREE.Points(streamGeo, createGalacticStarShaderMaterial(0.45));
    streamPts.name = 'milky-way-magellanic-stream';
    root.add(streamPts);
  }

  // Spherical Population II Globular Cluster Halo (~160 clusters + diffuse halo stars)
  makeDwarfCloud(
    'milky-way-globular-halo',
    0,
    0,
    0,
    42,
    34,
    42,
    360,
    new THREE.Color('#fef08a'),
    new THREE.Color('#fdba74'),
    0.30,
    1.12
  );

  const pPerseus = sampleLogSpiralPoint(0, 4, 0.62, MILKY_WAY_PITCH_ANGLE_RAD);
  const pSag = sampleLogSpiralPoint(2, 4, 0.45, MILKY_WAY_PITCH_ANGLE_RAD);
  const basePerseus = new THREE.Vector3(
    pPerseus.x,
    sampleGalacticWarpY(pPerseus.x, pPerseus.z) + 1.8,
    pPerseus.z
  );
  const baseSag = new THREE.Vector3(
    pSag.x,
    sampleGalacticWarpY(pSag.x, pSag.z) + 1.8,
    pSag.z
  );
  const armLabelAnchors = [
    { name: 'Sagittarius A* (Core)', position: new THREE.Vector3(0, 2.2, 0) },
    { name: 'Perseus Arm', position: basePerseus.clone() },
    { name: 'Sagittarius Arm', position: baseSag.clone() },
  ];

  const _tangent = new THREE.Vector3();

  function updateGalacticMotion(phaseRad: number, elapsedVisual = 0) {
    const st = computeSolarGalacticPosition(phaseRad);
    const sx = lyToGalacticScene(st.xLy);
    const sy = lyToGalacticScene(st.yLy);
    const sz = lyToGalacticScene(st.zLy);

    solarSystemMarker.position.set(sx, sy, sz);
    sgrAccretionMat.uniforms.uTime.value = elapsedVisual;
    sgrCoreGroup.rotation.y = elapsedVisual * 0.35;
    locatorRing.rotation.y = -elapsedVisual * 0.25;
    outerLocatorRing.rotation.y = elapsedVisual * 0.14;

    const patternAngleY = -elapsedVisual * GALACTIC_PATTERN_SPIN_RAD_S;
    galacticPatternGroup.rotation.y = patternAngleY;

    (corePoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (cmzPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armForegroundPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (hiiPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;

    // Keep arm label anchors phase-locked to rotating galacticPatternGroup
    const cosY = Math.cos(patternAngleY);
    const sinY = Math.sin(patternAngleY);
    armLabelAnchors[1].position.set(
      basePerseus.x * cosY + basePerseus.z * sinY,
      basePerseus.y,
      -basePerseus.x * sinY + basePerseus.z * cosY
    );
    armLabelAnchors[2].position.set(
      baseSag.x * cosY + baseSag.z * sinY,
      baseSag.y,
      -baseSag.x * sinY + baseSag.z * cosY
    );

    _tangent.set(-Math.sin(phaseRad), 0, Math.cos(phaseRad)).normalize();
    apexArrow.setDirection(_tangent);

    const arcSpan = 1.15;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const frac = i / (TRAIL_SEGMENTS - 1);
      const pPhase = phaseRad - (1 - frac) * arcSpan;
      const pSt = computeSolarGalacticPosition(pPhase);
      trailPositions[i * 3] = lyToGalacticScene(pSt.xLy);
      trailPositions[i * 3 + 1] = lyToGalacticScene(pSt.yLy);
      trailPositions[i * 3 + 2] = lyToGalacticScene(pSt.zLy);
    }
    trailGeo.attributes.position.needsUpdate = true;
  }

  updateGalacticMotion(0.65, 0);

  return {
    root,
    solarSystemMarker,
    miniPlanetsGroup,
    trailLine,
    trailPositions,
    trailCount: TRAIL_SEGMENTS,
    apexArrow,
    sgrCoreGroup,
    sgrAHitProxy,
    solarHitProxy,
    armLabelAnchors,
    updateGalacticMotion,
  };
}
