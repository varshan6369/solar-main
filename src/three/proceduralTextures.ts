import * as THREE from 'three';
import { MoonId, PlanetId } from '../astronomy/planetsData';

export interface PlanetTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  cloudMap?: THREE.CanvasTexture;
  ringMap?: THREE.CanvasTexture;
}

/** Deterministic integer hash for fast repeatable procedural noise */
function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let n =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Seamless 3D value noise sampled on unit sphere so equirectangular maps have zero seam */
function noise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const fz = smoothstep(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);

  return lerp(nxy0, nxy1, fz);
}

function fbm3D(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    value += amp * noise3D(x * freq, y * freq, z * freq, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return value / norm;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  wrapClamp = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft circular radial glow sprite texture for crisp stars, nebula puffs, and solar wind.
 */
export function createSoftGlowSpriteTexture(size = 64, softFalloff = 2.4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half + 0.5) / half;
      const dy = (y - half + 0.5) / half;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const t = Math.max(0, 1 - dist);
      const core = Math.pow(t, softFalloff);
      const hotCenter = Math.pow(t, softFalloff * 2.8) * 0.6;
      const alpha = Math.min(1, core + hotCenter);
      const idx = (y * size + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface Crater {
  nx: number;
  ny: number;
  nz: number;
  radius: number;
  depth: number;
}

function generateCraters(count: number, seed: number): Crater[] {
  const craters: Crater[] = [];
  for (let i = 0; i < count; i++) {
    const theta = hash2(i, 1, seed) * Math.PI * 2;
    const u = hash2(i, 2, seed) * 2 - 1;
    const s = Math.sqrt(1 - u * u);
    craters.push({
      nx: s * Math.cos(theta),
      ny: u,
      nz: s * Math.sin(theta),
      radius: 0.04 + Math.pow(hash2(i, 3, seed), 2.3) * 0.2,
      depth: 0.4 + hash2(i, 4, seed) * 0.6,
    });
  }
  return craters;
}

export function createMoonTextures(
  moonId: MoonId,
  maxAnisotropy: number,
  lowDetail = false
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const width = lowDetail ? 128 : 256;
  const height = lowDetail ? 64 : 128;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const seedBase =
    moonId === 'moon'
      ? 1100
      : moonId === 'io'
        ? 2200
        : moonId === 'europa'
          ? 3300
          : moonId === 'titan'
            ? 4400
            : moonId === 'enceladus'
              ? 5500
              : 6600;

  const craters =
    moonId === 'moon' || moonId === 'callisto' || moonId === 'phobos' || moonId === 'deimos'
      ? generateCraters(24, seedBase)
      : [];

  for (let py = 0; py < height; py++) {
    const phi = (py / (height - 1)) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let px = 0; px < width; px++) {
      const theta = (px / width) * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);

      const n1 = fbm3D(nx * 3.5, ny * 3.5, nz * 3.5, seedBase + 13, 3);
      const n2 = fbm3D(nx * 9.0, ny * 9.0, nz * 9.0, seedBase + 47, 3);

      let craterDelta = 0;
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        const dot = nx * cr.nx + ny * cr.ny + nz * cr.nz;
        const dist = Math.acos(Math.min(1, Math.max(-1, dot)));
        if (dist < cr.radius * 1.25) {
          const norm = dist / cr.radius;
          if (norm < 0.85) craterDelta -= (1 - norm / 0.85) * cr.depth * 0.4;
          else craterDelta += Math.exp(-Math.pow((norm - 0.96) / 0.16, 2)) * cr.depth * 0.25;
        }
      }

      let r = 180;
      let g = 185;
      let b = 195;
      let bumpVal = 128;

      if (moonId === 'io') {
        // Vibrant volcanic sulfur yellow/orange with dark basaltic calderas
        const caldera = n2 > 0.7 ? (n2 - 0.7) * 2.8 : 0;
        r = lerp(215, 250, n1) - caldera * 165;
        g = lerp(145, 218, n1) - caldera * 145;
        b = lerp(38, 86, n2) - caldera * 40;
        bumpVal = clampByte(128 + (n1 - 0.5) * 90 - caldera * 110);
      } else if (moonId === 'europa') {
        // Icy white shell crisscrossed by reddish-ochre tectonic lineae fractures
        const crack = Math.abs(Math.sin((nx * 6 + n1 * 3.2) * 3.5) * Math.cos((ny * 6 - n2 * 2.8) * 3.5));
        const lineae = crack < 0.16 ? 1 - crack / 0.16 : 0;
        r = lerp(226, 245, n1) - lineae * 55;
        g = lerp(230, 246, n1) - lineae * 95;
        b = lerp(235, 252, n2) - lineae * 115;
        bumpVal = clampByte(140 - lineae * 90 + (n2 - 0.5) * 30);
      } else if (moonId === 'titan') {
        // Golden nitrogen-methane haze bands
        const band = 0.5 + 0.5 * Math.sin(ny * 8.0 + n1 * 2.2);
        r = lerp(208, 245, band);
        g = lerp(142, 184, band);
        b = lerp(64, 98, n2);
        bumpVal = clampByte(128 + band * 16);
      } else if (moonId === 'enceladus') {
        // Brilliant white-cyan reflective ice with south polar tiger stripes
        const tiger = ny < -0.55 && Math.sin(nx * 24 + n1 * 4) > 0.72 ? 1 : 0;
        r = tiger ? 135 : lerp(228, 250, n1);
        g = tiger ? 215 : lerp(238, 252, n1);
        b = tiger ? 252 : lerp(246, 255, n2);
        bumpVal = clampByte(128 + (n2 - 0.5) * 50 - tiger * 55);
      } else if (moonId === 'triton') {
        // Pale frost pink/blue cantaloupe terrain
        const dimple = Math.sin(n2 * 18.0) * 0.15;
        r = lerp(195, 226, n1) + dimple * 30;
        g = lerp(192, 218, n1);
        b = lerp(212, 242, n2);
        bumpVal = clampByte(128 + dimple * 140 + (n1 - 0.5) * 60);
      } else if (moonId === 'moon') {
        // Lunar basaltic maria vs bright highlands
        const maria = n1 < 0.45 ? (0.45 - n1) * 1.4 : 0;
        const lum = Math.max(0.25, Math.min(0.95, 0.72 - maria * 0.42 + craterDelta * 0.4 + (n2 - 0.5) * 0.15));
        r = lum * 218;
        g = lum * 218;
        b = lum * 224;
        bumpVal = clampByte(128 + craterDelta * 165 + (n2 - 0.5) * 65);
      } else {
        // Ganymede / Callisto / Titania / Phobos / Deimos
        const tint = moonId === 'titania' ? [182, 224, 244] : moonId === 'ganymede' ? [168, 178, 192] : [138, 134, 130];
        const lum = Math.max(0.3, Math.min(1.0, 0.72 + (n1 - 0.5) * 0.35 + craterDelta * 0.35));
        r = tint[0] * lum;
        g = tint[1] * lum;
        b = tint[2] * lum;
        bumpVal = clampByte(128 + craterDelta * 140 + (n2 - 0.5) * 70);
      }

      const idx = (py * width + px) * 4;
      colorImg.data[idx] = clampByte(r);
      colorImg.data[idx + 1] = clampByte(g);
      colorImg.data[idx + 2] = clampByte(b);
      colorImg.data[idx + 3] = 255;

      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(colorCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
  };
}

export function createPlanetTextures(
  id: PlanetId,
  maxAnisotropy: number,
  lowDetail = false
): PlanetTextureSet {
  const width = lowDetail ? 256 : 512;
  const height = lowDetail ? 128 : 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  const craters =
    id === 'mercury'
      ? generateCraters(55, 101)
      : id === 'mars'
        ? generateCraters(28, 404)
        : [];

  for (let py = 0; py < height; py++) {
    const v = py / (height - 1);
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const lat = 1 - Math.abs(cosPhi);

    for (let px = 0; px < width; px++) {
      const u = px / width;
      const theta = u * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);

      const idx = (py * width + px) * 4;
      let r = 128;
      let g = 128;
      let b = 128;
      let bumpVal = 128;
      let roughVal = 180;

      if (id === 'mercury') {
        const base = fbm3D(nx * 3.8, ny * 3.8, nz * 3.8, 11, 4);
        const fine = fbm3D(nx * 11, ny * 11, nz * 11, 29, 3);
        let craterDelta = 0;
        let rimHighlight = 0;
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const dot = nx * cr.nx + ny * cr.ny + nz * cr.nz;
          const dist = Math.acos(Math.min(1, Math.max(-1, dot)));
          if (dist < cr.radius * 1.4) {
            const norm = dist / cr.radius;
            if (norm < 0.85) {
              craterDelta -= (1 - (norm / 0.85) * (norm / 0.85)) * cr.depth * 0.45;
            } else {
              const rim = Math.exp(-Math.pow((norm - 0.98) / 0.16, 2));
              craterDelta += rim * cr.depth * 0.25;
              rimHighlight += rim * 0.18;
            }
          }
        }
        const lum = Math.max(0.24, Math.min(0.98, 0.44 + base * 0.3 + fine * 0.16 + craterDelta + rimHighlight));
        r = lum * 184;
        g = lum * 176;
        b = lum * 168;
        bumpVal = clampByte(128 + craterDelta * 165 + (fine - 0.5) * 70);
        roughVal = clampByte(205 + (1 - lum) * 40);
      } else if (id === 'venus') {
        const swirl = fbm3D(nx * 2.5, ny * 5.2, nz * 2.5, 202, 4);
        const band = Math.sin(ny * 10 + swirl * 4.5 + Math.sin(theta * 2 + swirl * 3) * 0.35);
        const t = 0.5 + 0.5 * band;
        const streak = fbm3D(nx * 5 + swirl, ny * 9, nz * 5, 208, 3);
        r = lerp(204, 248, t * 0.7 + streak * 0.3);
        g = lerp(148, 210, t * 0.65 + streak * 0.35);
        b = lerp(78, 134, t * 0.6 + streak * 0.4);
        bumpVal = clampByte(128 + (band * 0.5 + (streak - 0.5)) * 38);
        roughVal = clampByte(162 + (1 - t) * 40);
      } else if (id === 'earth') {
        const cont = fbm3D(nx * 2.35 + 0.4, ny * 2.35 - 0.2, nz * 2.35 + 0.7, 303, 5);
        const detail = fbm3D(nx * 7.5, ny * 7.5, nz * 7.5, 319, 3);
        const elevation = cont * 0.8 + detail * 0.2;
        const polarLat = Math.abs(ny) + (detail - 0.5) * 0.08;

        if (polarLat > 0.86) {
          r = 236;
          g = 246;
          b = 255;
          bumpVal = 148;
          roughVal = 150;
        } else if (elevation > 0.525) {
          const alt = (elevation - 0.525) / 0.475;
          const moisture = fbm3D(nx * 3.4, ny * 3.4, nz * 3.4, 355, 3);
          if (alt > 0.52) {
            r = lerp(118, 214, alt);
            g = lerp(110, 208, alt);
            b = lerp(98, 204, alt);
            bumpVal = clampByte(165 + alt * 90);
            roughVal = 230;
          } else if (moisture < 0.44 && lat > 0.25) {
            r = lerp(196, 224, moisture);
            g = lerp(158, 182, moisture);
            b = lerp(96, 120, moisture);
            bumpVal = clampByte(138 + alt * 55);
            roughVal = 215;
          } else {
            r = lerp(30, 74, moisture);
            g = lerp(98, 148, detail);
            b = lerp(42, 66, moisture);
            bumpVal = clampByte(136 + alt * 50);
            roughVal = 200;
          }
        } else {
          const depth = elevation / 0.525;
          const shelf = Math.pow(Math.max(0, depth), 4.0);
          r = lerp(10, 36, shelf);
          g = lerp(46, 134, shelf);
          b = lerp(108, 198, shelf);
          bumpVal = 112;
          roughVal = 58;
        }
      } else if (id === 'mars') {
        const terrain = fbm3D(nx * 2.8, ny * 2.8, nz * 2.8, 401, 4);
        const albedoVar = fbm3D(nx * 5.4, ny * 5.4, nz * 5.4, 417, 3);
        const polarLat = Math.abs(ny) + (albedoVar - 0.5) * 0.06;

        let craterDelta = 0;
        for (let c = 0; c < craters.length; c++) {
          const cr = craters[c];
          const dot = nx * cr.nx + ny * cr.ny + nz * cr.nz;
          const dist = Math.acos(Math.min(1, Math.max(-1, dot)));
          if (dist < cr.radius * 1.2) {
            const norm = dist / cr.radius;
            if (norm < 0.85) craterDelta -= (1 - norm / 0.85) * cr.depth * 0.35;
            else craterDelta += Math.exp(-Math.pow((norm - 0.96) / 0.16, 2)) * cr.depth * 0.2;
          }
        }
        const canyon =
          Math.abs(ny) < 0.14 && nx > 0.15 && nx < 0.82 && nz > -0.25 && nz < 0.25
            ? -0.35 * Math.exp(-Math.pow(ny / 0.05, 2))
            : 0;

        if (polarLat > 0.9) {
          r = 242;
          g = 236;
          b = 230;
          bumpVal = 148;
          roughVal = 185;
        } else {
          const darkRegion = albedoVar < 0.46 ? (0.46 - albedoVar) * 1.4 : 0;
          const rust = Math.max(0.25, Math.min(1, terrain * 0.7 + 0.35 - darkRegion * 0.45));
          r = lerp(128, 228, rust);
          g = lerp(64, 118, rust);
          b = lerp(42, 70, rust);
          bumpVal = clampByte(128 + (terrain - 0.5) * 85 + craterDelta * 130 + canyon * 150);
          roughVal = 220;
        }
      } else if (id === 'jupiter') {
        const turb = fbm3D(nx * 4.5, ny * 9.0, nz * 4.5, 505, 4);
        const latCoord = ny * 11.5 + (turb - 0.5) * 1.45;
        const zone = Math.sin(latCoord * Math.PI);
        const fineBand = Math.sin(ny * 28.0 + turb * 5.0);

        const dTheta = Math.atan2(Math.sin(theta - 1.6), Math.cos(theta - 1.6));
        const dLat = ny + 0.36;
        const grsDist = Math.sqrt((dTheta * 0.55) ** 2 + (dLat * 1.55) ** 2);
        const grsMask = grsDist < 0.22 ? Math.pow(1 - grsDist / 0.22, 1.4) : 0;

        const blend = clampByte(((zone * 0.5 + 0.5) * 0.72 + (fineBand * 0.5 + 0.5) * 0.28) * 255) / 255;
        r = lerp(168, 240, blend);
        g = lerp(114, 212, blend);
        b = lerp(78, 174, blend);

        if (grsMask > 0) {
          const swirlSpot = 0.5 + 0.5 * Math.sin(grsDist * 38.0 + turb * 4.0);
          r = lerp(r, lerp(206, 238, swirlSpot), grsMask * 0.9);
          g = lerp(g, lerp(76, 108, swirlSpot), grsMask * 0.9);
          b = lerp(b, lerp(48, 68, swirlSpot), grsMask * 0.9);
        }
        bumpVal = clampByte(128 + zone * 18 + (turb - 0.5) * 24);
        roughVal = clampByte(155 + (1 - blend) * 35);
      } else if (id === 'saturn') {
        const turb = fbm3D(nx * 3.2, ny * 7.5, nz * 3.2, 606, 3);
        const band = Math.sin(ny * 18.0 + (turb - 0.5) * 0.7);
        const polarDark = Math.abs(ny) > 0.78 ? (Math.abs(ny) - 0.78) * 2.2 : 0;
        const t = 0.5 + 0.5 * band;
        r = lerp(202, 244, t) - polarDark * 48;
        g = lerp(176, 218, t) - polarDark * 38;
        b = lerp(120, 168, t) - polarDark * 12;
        bumpVal = clampByte(128 + band * 12);
        roughVal = 170;
      } else if (id === 'uranus') {
        const haze = fbm3D(nx * 2.5, ny * 6.0, nz * 2.5, 707, 3);
        const band = 0.5 + 0.5 * Math.sin(ny * 10.0 + (haze - 0.5) * 0.35);
        r = lerp(128, 178, band);
        g = lerp(216, 242, band);
        b = lerp(228, 248, band);
        bumpVal = 128;
        roughVal = 144;
      } else if (id === 'neptune') {
        const turb = fbm3D(nx * 4.2, ny * 8.0, nz * 4.2, 808, 4);
        const band = 0.5 + 0.5 * Math.sin(ny * 14.0 + (turb - 0.5) * 1.1);
        const cirrus = turb > 0.66 ? (turb - 0.66) * 2.6 : 0;
        const dTheta = Math.atan2(Math.sin(theta - 2.4), Math.cos(theta - 2.4));
        const dLat = ny + 0.25;
        const spotDist = Math.sqrt((dTheta * 0.7) ** 2 + (dLat * 1.8) ** 2);
        const spotMask = spotDist < 0.2 ? (1 - spotDist / 0.2) * 0.55 : 0;

        r = lerp(32, 78, band) + cirrus * 135 - spotMask * 25;
        g = lerp(82, 148, band) + cirrus * 120 - spotMask * 40;
        b = lerp(198, 248, band) + cirrus * 45 - spotMask * 45;
        bumpVal = clampByte(128 + (band - 0.5) * 20 + cirrus * 30);
        roughVal = 140;
      }

      colorImg.data[idx] = clampByte(r);
      colorImg.data[idx + 1] = clampByte(g);
      colorImg.data[idx + 2] = clampByte(b);
      colorImg.data[idx + 3] = 255;

      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;

      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const result: PlanetTextureSet = {
    map: finalizeTexture(colorCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, maxAnisotropy),
  };

  if (id === 'earth') {
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = width;
    cloudCanvas.height = height;
    const cloudCtx = cloudCanvas.getContext('2d')!;
    const cloudImg = cloudCtx.createImageData(width, height);

    for (let py = 0; py < height; py++) {
      const phi = (py / (height - 1)) * Math.PI;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      for (let px = 0; px < width; px++) {
        const theta = (px / width) * Math.PI * 2;
        const nx = sinPhi * Math.cos(theta);
        const ny = cosPhi;
        const nz = sinPhi * Math.sin(theta);

        const wisp = fbm3D(nx * 4.2 + 1.1, ny * 5.0, nz * 4.2 - 0.8, 991, 4);
        const alpha = wisp > 0.51 ? Math.min(235, ((wisp - 0.51) / 0.25) * 235) : 0;
        const idx = (py * width + px) * 4;
        cloudImg.data[idx] = 248;
        cloudImg.data[idx + 1] = 251;
        cloudImg.data[idx + 2] = 255;
        cloudImg.data[idx + 3] = clampByte(alpha);
      }
    }
    cloudCtx.putImageData(cloudImg, 0, 0);
    result.cloudMap = finalizeTexture(cloudCanvas, true, maxAnisotropy);
  }

  if (id === 'saturn' || id === 'uranus') {
    const ringSize = 512;
    const ringCanvas = document.createElement('canvas');
    ringCanvas.width = ringSize;
    ringCanvas.height = 16;
    const rCtx = ringCanvas.getContext('2d')!;
    const rImg = rCtx.createImageData(ringSize, 16);

    for (let x = 0; x < ringSize; x++) {
      const t = x / (ringSize - 1);
      let r = 220;
      let g = 200;
      let b = 160;
      let a = 0;

      if (id === 'saturn') {
        const fine = 0.82 + 0.18 * Math.sin(t * 210) * Math.cos(t * 73);
        if (t > 0.04 && t < 0.22) {
          a = 0.26 * fine * Math.sin(((t - 0.04) / 0.18) * Math.PI);
          r = 172;
          g = 158;
          b = 136;
        } else if (t >= 0.22 && t < 0.58) {
          a = (0.76 + 0.2 * Math.sin(t * 90)) * fine;
          r = lerp(222, 246, fine);
          g = lerp(198, 222, fine);
          b = lerp(154, 182, fine);
        } else if (t >= 0.58 && t < 0.65) {
          a = 0.05;
        } else if (t >= 0.65 && t < 0.91) {
          const encke = Math.abs(t - 0.84) < 0.012 ? 0.08 : 1.0;
          a = 0.62 * fine * encke;
          r = 210;
          g = 192;
          b = 158;
        } else if (t >= 0.94 && t < 0.97) {
          a = 0.38;
        }
      } else {
        const ringBand =
          Math.exp(-Math.pow((t - 0.32) / 0.03, 2)) * 0.26 +
          Math.exp(-Math.pow((t - 0.58) / 0.025, 2)) * 0.22 +
          Math.exp(-Math.pow((t - 0.84) / 0.035, 2)) * 0.45;
        r = 158;
        g = 224;
        b = 240;
        a = Math.min(0.58, ringBand);
      }

      for (let y = 0; y < 16; y++) {
        const idx = (y * ringSize + x) * 4;
        rImg.data[idx] = clampByte(r);
        rImg.data[idx + 1] = clampByte(g);
        rImg.data[idx + 2] = clampByte(b);
        rImg.data[idx + 3] = clampByte(a * 255);
      }
    }
    rCtx.putImageData(rImg, 0, 0);
    result.ringMap = finalizeTexture(ringCanvas, true, maxAnisotropy, true);
  }

  return result;
}
