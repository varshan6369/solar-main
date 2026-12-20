/**
 * Cache API-backed lazy asset streamer for heavy planetary relief heightmaps
 * (`moon_lola_2k_rg8.png`, `mars_mola_2k_rg8.png` — ~5.3 MB combined).
 *
 * Ensures textures download strictly on camera proximity/focus and persist
 * across sessions in the browser Cache API for instant repeat loads.
 */
import * as THREE from 'three';

const DEM_CACHE_NAME = 'helios-dem-v1';

export function isTextureImageReady(tex: THREE.Texture | null | undefined): boolean {
  if (!tex) return false;
  const img = tex.image as
    | { width?: number; height?: number; naturalWidth?: number; complete?: boolean }
    | null
    | undefined;
  if (!img) return false;
  if (typeof img.complete === 'boolean' && !img.complete) return false;
  const w = img.naturalWidth ?? img.width ?? 0;
  const h = img.height ?? 0;
  return w > 0 && h > 0;
}

export async function loadCachedDemTexture(url: string): Promise<THREE.Texture> {
  const loader = new THREE.TextureLoader();

  if (typeof caches !== 'undefined' && typeof fetch === 'function' && typeof URL !== 'undefined') {
    try {
      const cache = await caches.open(DEM_CACHE_NAME);
      let resp = await cache.match(url);
      if (!resp) {
        const net = await fetch(url);
        if (net.ok) {
          await cache.put(url, net.clone());
          resp = net;
        }
      }
      if (resp && resp.ok) {
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          const tex = await loader.loadAsync(objectUrl);
          return tex;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch {
      // Fall back transparently to standard TextureLoader if Cache API is blocked
    }
  }

  return loader.loadAsync(url);
}
