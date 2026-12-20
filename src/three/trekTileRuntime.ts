/**
 * Runtime NASA Trek WMTS surface tile quadtree streamer.
 * Uses `selectVisibleTrekTiles` hysteresis (tracked independently per layer) +
 * `TrekTileVramCache` strict LRU eviction to stream real Moon LRO / Mars MOLA /
 * Ceres Dawn tiles from `/api/trek/tile/...` and mount them as spherical patches.
 */

import * as THREE from 'three';
import { isTextureImageReady } from './demStreamCache';
import {
  buildTrekProxyUrl,
  DEFAULT_TREK_QUADTREE_CONFIG,
  selectVisibleTrekTiles,
  type TrekLayerId,
  TrekTileVramCache,
} from './trekTileQuadtree';

export interface TrekTileRuntimeHandle {
  update: (params: {
    layerId: TrekLayerId;
    cameraDirFromBody: [number, number, number];
    bodyPixelDiameter: number;
    nowMs: number;
    onTileReady?: (id: string, z: number, r: number, c: number, tex: THREE.Texture) => void;
    onTileEvict?: (id: string) => void;
  }) => { visibleCount: number; cachedCount: number; cachedBytes: number };
  dispose: () => void;
}

export interface TrekPatchOverlayHandle {
  group: THREE.Group;
  attachTile: (id: string, z: number, r: number, c: number, tex: THREE.Texture) => void;
  removeTile: (id: string) => void;
  clear: () => void;
  dispose: () => void;
}

const ESTIMATED_TILE_VRAM_BYTES = 256 * 256 * 4 * 1.33; // ~349 KB incl mipmaps

/**
 * Builds an outward-facing equirectangular spherical patch matching Three.js `SphereGeometry`
 * and NASA Trek WMTS 2:1 root grid (`cols = 2^(z+1)`, `rows = 2^z`, East = right-handed -Z from +X).
 */
export function createTrekTilePatchGeometry(
  radius: number,
  z: number,
  r: number,
  c: number,
  segments = 8
): THREE.BufferGeometry {
  const rows = 1 << z;
  const cols = 1 << (z + 1);
  const lon0 = (c / cols) * Math.PI * 2 - Math.PI;
  const lon1 = ((c + 1) / cols) * Math.PI * 2 - Math.PI;
  const latNorth = Math.PI * 0.5 - (r / rows) * Math.PI;
  const latSouth = Math.PI * 0.5 - ((r + 1) / rows) * Math.PI;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segments; iy++) {
    const v = iy / segments;
    const lat = latSouth + (latNorth - latSouth) * v;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    for (let ix = 0; ix <= segments; ix++) {
      const u = ix / segments;
      const lon = lon0 + (lon1 - lon0) * u;
      positions.push(
        radius * cosLat * Math.cos(lon),
        radius * sinLat,
        -radius * cosLat * Math.sin(lon)
      );
      uvs.push(u, v);
    }
  }

  for (let iy = 0; iy < segments; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iy * (segments + 1) + ix;
      const b = a + 1;
      const cIdx = a + segments + 1;
      const d = cIdx + 1;
      // Outward CCW winding: East x North = Outward
      indices.push(a, b, d, a, d, cIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lightweight spherical patch container attached to a rotating planet/moon mesh so streamed
 * NASA Trek WMTS tiles render directly above the global base map without z-fighting.
 */
export function createTrekTilePatchOverlay(
  bodyRadius: number,
  name: string
): TrekPatchOverlayHandle {
  const group = new THREE.Group();
  group.name = name;
  const patches = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }>();

  const attachTile = (id: string, z: number, r: number, c: number, tex: THREE.Texture) => {
    if (z < 1 || patches.has(id)) return;
    // Slight zoom-ordered radial lift prevents z-fighting between base sphere and nested LOD patches
    const shellRadius = bodyRadius * (1.003 + Math.min(5, z) * 0.0006);
    const geo = createTrekTilePatchGeometry(shellRadius, z, r, c);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.92,
      metalness: 0.02,
      transparent: true,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `trek-patch-${id}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
    patches.set(id, { mesh, mat });
  };

  const removeTile = (id: string) => {
    const entry = patches.get(id);
    if (!entry) return;
    group.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    entry.mat.dispose();
    patches.delete(id);
  };

  const clear = () => {
    for (const entry of patches.values()) {
      group.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.mat.dispose();
    }
    patches.clear();
  };

  return { group, attachTile, removeTile, clear, dispose: clear };
}

export function createTrekTileRuntime(
  isSoftwareGl: boolean,
  terrainTileCacheSize = 48
): TrekTileRuntimeHandle {
  const safeCacheTiles = Math.max(8, terrainTileCacheSize);
  const maxBytes = isSoftwareGl
    ? Math.min(8 * 1024 * 1024, safeCacheTiles * ESTIMATED_TILE_VRAM_BYTES)
    : safeCacheTiles * ESTIMATED_TILE_VRAM_BYTES;
  const cache = new TrekTileVramCache(maxBytes);
  const textures = new Map<string, THREE.Texture>();
  const evictCallbacks = new Map<string, (id: string) => void>();
  const inflight = new Set<string>();
  const failed = new Set<string>();
  const layerState = new Map<TrekLayerId, { splitIds: Set<string>; lastScanMs: number }>();
  let disposed = false;

  const loader = new THREE.TextureLoader();

  const getLayerState = (layerId: TrekLayerId) => {
    let st = layerState.get(layerId);
    if (!st) {
      st = { splitIds: new Set<string>(), lastScanMs: 0 };
      layerState.set(layerId, st);
    }
    return st;
  };

  const update: TrekTileRuntimeHandle['update'] = ({
    layerId,
    cameraDirFromBody,
    bodyPixelDiameter,
    nowMs,
    onTileReady,
    onTileEvict,
  }) => {
    if (disposed || bodyPixelDiameter < 120) {
      return { visibleCount: 0, cachedCount: textures.size, cachedBytes: cache.sizeBytes };
    }
    const st = getLayerState(layerId);
    if (nowMs - st.lastScanMs < 350) {
      return { visibleCount: st.splitIds.size, cachedCount: textures.size, cachedBytes: cache.sizeBytes };
    }
    st.lastScanMs = nowMs;

    const { tiles, nextSplitIds } = selectVisibleTrekTiles({
      layerId,
      cameraDirFromBody,
      bodyPixelDiameter,
      previouslySplitIds: st.splitIds,
      config: {
        ...DEFAULT_TREK_QUADTREE_CONFIG,
        maxZoom: isSoftwareGl || safeCacheTiles <= 12 ? 2 : 4,
        maxVisibleTiles: Math.max(8, Math.min(32, Math.floor(safeCacheTiles * 0.5))),
        maxVramBytes: maxBytes,
      },
    });
    st.splitIds = nextSplitIds;

    const protectedIds = new Set<string>(tiles.map((t) => t.id));
    for (const tile of tiles) {
      const existingTex = textures.get(tile.id);
      if (existingTex) {
        cache.touch(tile.id);
        onTileReady?.(tile.id, tile.z, tile.r, tile.c, existingTex);
        continue;
      }
      if (inflight.has(tile.id) || failed.has(tile.id) || inflight.size >= 4) {
        continue;
      }
      inflight.add(tile.id);
      const url = buildTrekProxyUrl(tile.layerId, tile.z, tile.r, tile.c);
      loader.load(
        url,
        (tex) => {
          inflight.delete(tile.id);
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          if (!isTextureImageReady(tex)) {
            tex.dispose();
            failed.add(tile.id);
            return;
          }
          tex.needsUpdate = true;

          textures.set(tile.id, tex);
          if (onTileEvict) evictCallbacks.set(tile.id, onTileEvict);
          const evicted = cache.insert(tile.id, ESTIMATED_TILE_VRAM_BYTES, protectedIds);
          for (const victimId of evicted) {
            const oldTex = textures.get(victimId);
            if (oldTex) {
              oldTex.dispose();
              textures.delete(victimId);
            }
            const victimEvict = evictCallbacks.get(victimId);
            evictCallbacks.delete(victimId);
            (victimEvict ?? onTileEvict)?.(victimId);
          }
          onTileReady?.(tile.id, tile.z, tile.r, tile.c, tex);
        },
        undefined,
        () => {
          inflight.delete(tile.id);
          failed.add(tile.id);
        }
      );
    }

    return {
      visibleCount: tiles.length,
      cachedCount: textures.size,
      cachedBytes: cache.sizeBytes,
    };
  };

  const dispose = () => {
    disposed = true;
    for (const [id, tex] of textures) {
      tex.dispose();
      evictCallbacks.get(id)?.(id);
    }
    textures.clear();
    evictCallbacks.clear();
    inflight.clear();
    layerState.clear();
  };

  return { update, dispose };
}
