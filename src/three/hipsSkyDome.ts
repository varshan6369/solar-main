/**
 * Progressive HiPS / HEALPix All-Sky Survey Dome (`dss2-color` & `2mass-color`).
 * Streams real CDS Alasky & IRSA sky plates via `/api/hips/:survey/:order/:npix`,
 * aligned accurately to the IAU J2000 ICRS equatorial frame with a strict LRU texture cap.
 */

import * as THREE from 'three';
import { isTextureImageReady } from './demStreamCache';
import {
  buildLocalHipsProxyUrl,
  pix2cornersNest,
  pix2vecNestContinuous,
  type SkySurveyId,
  selectVisibleHipsTiles,
} from '../astronomy/healpix';
import { eclipticJ2000ToIcrs, icrsToEclipticJ2000 } from '../astronomy/floatingOrigin';

export interface HipsSkyDomeHandle {
  group: THREE.Group;
  update: (survey: SkySurveyId, camera: THREE.Camera, nowMs: number) => void;
  dispose: () => void;
}

const SKY_RADIUS = 12_000;
const ORDER_DEPTH = 1; // 48 crisp HEALPix tiles covering the full sky at low bandwidth
const MAX_ACTIVE_LOADS = 4;

/**
 * Builds an exact curved spherical HEALPix diamond patch for nested pixel `(order, npix)`
 * using continuous Górski et al. (2005) boundary coordinates so adjacent sky survey plates
 * meet identically along shared edges with zero tangent-plane overlap or corner gaps.
 * Tiles touching a celestial pole use finer subdivision to minimize polar UV skew.
 */
function createTilePatchGeometry(order: number, npix: number): THREE.BufferGeometry {
  const corners = pix2cornersNest(order, npix);
  const touchesPole = corners.some((c) => Math.abs(c.z) >= 0.999999);
  const segs = touchesPole ? 8 : 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segs; iy++) {
    const v = iy / segs;
    for (let ix = 0; ix <= segs; ix++) {
      const u = ix / segs;
      const icrs = pix2vecNestContinuous(order, npix, u, v);
      const ecl = icrsToEclipticJ2000(icrs);
      // Map Ecliptic J2000 to Three.js (X = vernal equinox, Y = +ecliptic north, Z = -y_ecl)
      positions.push(ecl.x * SKY_RADIUS, ecl.z * SKY_RADIUS, -ecl.y * SKY_RADIUS);
      uvs.push(u, v);
    }
  }

  for (let iy = 0; iy < segs; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * (segs + 1) + ix;
      const b = a + 1;
      const c = a + segs + 1;
      const d = c + 1;
      // DoubleSide inward-visible spherical quad winding
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function createHipsSkyDome(isSoftwareGl: boolean): HipsSkyDomeHandle {
  const group = new THREE.Group();
  group.name = 'hips-all-sky-survey-dome';
  group.renderOrder = -1000;

  const maxCached = isSoftwareGl ? 18 : 36;
  const loader = new THREE.TextureLoader();
  const tileCache = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; tex: THREE.Texture | null; lastUsed: number }
  >();
  const inflight = new Set<string>();
  const failed = new Set<string>();
  const lookScratch = new THREE.Vector3();

  let activeSurvey: SkySurveyId = 'minimal-stars';
  let lastScanMs = 0;
  let disposed = false;

  const evictIfNeeded = () => {
    while (tileCache.size > maxCached) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, entry] of tileCache) {
        if (entry.lastUsed < oldestTime) {
          oldestTime = entry.lastUsed;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = tileCache.get(oldestKey)!;
      group.remove(victim.mesh);
      victim.mesh.geometry.dispose();
      victim.tex?.dispose();
      victim.mat.dispose();
      tileCache.delete(oldestKey);
    }
  };

  const update = (survey: SkySurveyId, camera: THREE.Camera, nowMs: number) => {
    if (disposed) return;

    if (survey !== activeSurvey) {
      activeSurvey = survey;
      // Hide tiles from other surveys smoothly without thrashing already-cached textures
      for (const [k, entry] of tileCache) {
        entry.mesh.visible = survey !== 'minimal-stars' && k.startsWith(`${survey}:`);
      }
      lastScanMs = 0;
    }

    // Anchor sky sphere on camera so parallax stays strictly at infinity, and scale inside camera.far
    // so tiles never clip or pop when dynamic frustum planes tighten across tiers.
    group.position.copy(camera.position);
    if (camera instanceof THREE.PerspectiveCamera) {
      const safeRadius = Math.max(camera.near * 10, camera.far * 0.78);
      group.scale.setScalar(Math.min(1, safeRadius / SKY_RADIUS));
    }

    if (survey === 'minimal-stars') {
      group.visible = false;
      return;
    }
    group.visible = true;

    // Throttle HEALPix frustum selection & network queueing to ~2.5 Hz
    if (nowMs - lastScanMs < 400) return;
    lastScanMs = nowMs;

    camera.getWorldDirection(lookScratch);
    // Exact inverse rotation from Three.js Ecliptic J2000 `(x_ecl, z_ecl, -y_ecl)` back to ICRS
    const lookIcrs = eclipticJ2000ToIcrs({
      x: lookScratch.x,
      y: -lookScratch.z,
      z: lookScratch.y,
    });

    const visibleTiles = selectVisibleHipsTiles(ORDER_DEPTH, lookIcrs, -0.35, isSoftwareGl ? 14 : 28);
    const keepKeys = new Set<string>();

    for (const tile of visibleTiles) {
      const key = `${survey}:${tile.order}:${tile.npix}`;
      keepKeys.add(key);

      const existing = tileCache.get(key);
      if (existing) {
        existing.lastUsed = nowMs;
        existing.mesh.visible = true;
        continue;
      }

      if (inflight.has(key) || failed.has(key) || inflight.size >= MAX_ACTIVE_LOADS) {
        continue;
      }

      inflight.add(key);
      const url = buildLocalHipsProxyUrl(survey, tile.order, tile.npix);
      loader.load(
        url,
        (tex) => {
          inflight.delete(key);
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          if (!isTextureImageReady(tex)) {
            tex.dispose();
            failed.add(key);
            return;
          }
          tex.needsUpdate = true;

          const geo = createTilePatchGeometry(tile.order, tile.npix);
          const mat = new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            // Subtle scientific sky-plate blend so catalog stars remain crisp on top
            opacity: survey === '2mass-color' ? 0.34 : 0.28,
            depthWrite: false,
            depthTest: false,
            side: THREE.DoubleSide,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.visible = activeSurvey === survey;
          mesh.renderOrder = -1000;
          group.add(mesh);
          tileCache.set(key, { mesh, mat, tex, lastUsed: performance.now() });
          evictIfNeeded();
        },
        undefined,
        () => {
          inflight.delete(key);
          failed.add(key);
        }
      );
    }

    for (const [k, entry] of tileCache) {
      if (k.startsWith(`${survey}:`) && !keepKeys.has(k)) {
        entry.mesh.visible = false;
      }
    }
  };

  const dispose = () => {
    disposed = true;
    for (const entry of tileCache.values()) {
      group.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.tex?.dispose();
      entry.mat.dispose();
    }
    tileCache.clear();
    inflight.clear();
  };

  return { group, update, dispose };
}
