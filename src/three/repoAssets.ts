import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const dracoLoader = new DRACOLoader();

const textureLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();

let dracoReadyPromise: Promise<boolean> | null = null;
let dracoAttached = false;

function isWasmMagic(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const view = new Uint8Array(buf, 0, 4);
  return view[0] === 0x00 && view[1] === 0x61 && view[2] === 0x73 && view[3] === 0x6d;
}

function isLikelyHtml(text: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) return true;
  const trimmed = text.trimStart();
  return trimmed.startsWith('<');
}

async function fetchValidatedDracoBlobs(): Promise<{ js: string; wasm: string } | null> {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const jsUrl = `${base}draco/draco_wasm_wrapper.js`;
  const wasmUrl = `${base}draco/draco_decoder.wasm`;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const [jsRes, wasmRes] = await Promise.all([fetch(jsUrl), fetch(wasmUrl)]);
      if (jsRes.ok && wasmRes.ok) {
        const [jsText, wasmBuf] = await Promise.all([jsRes.text(), wasmRes.arrayBuffer()]);
        if (
          jsText.length > 0 &&
          !isLikelyHtml(jsText, jsRes.headers.get('content-type') || '') &&
          isWasmMagic(wasmBuf)
        ) {
          const jsBlobUrl = URL.createObjectURL(
            new Blob([jsText], { type: 'text/javascript' })
          );
          const wasmBlobUrl = URL.createObjectURL(
            new Blob([wasmBuf], { type: 'application/wasm' })
          );
          return { js: jsBlobUrl, wasm: wasmBlobUrl };
        }
      }
    } catch {
      // Transient network / server restart error — retry once below
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return null;
}

/**
 * Lazily validates and attaches DRACOLoader using verified JS + WASM bytes so
 * a transient HTML fallback (e.g. SPA 200 HTML or dev-server restart) can never
 * be compiled into DRACOLoader's blob Web Worker and throw `Unexpected token '<'`.
 */
function ensureDracoLoaderReady(): Promise<boolean> {
  if (dracoAttached) return Promise.resolve(true);
  if (dracoReadyPromise) return dracoReadyPromise;

  dracoReadyPromise = (async () => {
    const blobs = await fetchValidatedDracoBlobs();
    if (!blobs) {
      dracoReadyPromise = null;
      return false;
    }
    // three@0.187 DRACOLoader.setDecoderPath accepts { js, wasm } object URLs
    (dracoLoader as unknown as { setDecoderPath: (p: { js: string; wasm: string }) => void }).setDecoderPath(
      blobs
    );
    gltfLoader.setDRACOLoader(dracoLoader);
    try {
      // Preload copies JS + WASM bytes into DRACOLoader memory so temporary blob URLs can be revoked cleanly
      const preloadPending = (
        dracoLoader as unknown as { preload?: () => { decoderPending?: Promise<void> } }
      ).preload?.()?.decoderPending;
      if (preloadPending) {
        await preloadPending;
      }
    } catch {
      // Leave decoder fallback intact if preload fails transiently
    } finally {
      URL.revokeObjectURL(blobs.js);
      URL.revokeObjectURL(blobs.wasm);
    }
    dracoAttached = true;
    return true;
  })();

  return dracoReadyPromise;
}

const assetExistsCache = new Map<string, Promise<boolean>>();
const texturePromiseCache = new Map<string, Promise<THREE.Texture | null>>();
const gltfGeometryCache = new Map<string, Promise<NormalizedGltfAsset | null>>();
const gltfSceneTemplateCache = new Map<string, Promise<THREE.Group | null>>();

export interface NormalizedGltfPart {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  bumpMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  emissiveMap: THREE.Texture | null;
  color: number;
  roughness: number;
  metalness: number;
}

export interface NormalizedGltfAsset {
  parts: NormalizedGltfPart[];
}

export interface LoadTextureOptions {
  srgb?: boolean;
  maxAnisotropy?: number;
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
}

/**
 * Checks whether a static binary/JSON file genuinely exists under `/public/...`
 * without tripping over Vite's SPA HTML fallback (which serves `index.html` with 200 OK).
 */
export function checkRepoAssetExists(url: string): Promise<boolean> {
  const cached = assetExistsCache.get(url);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) return false;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/xhtml')) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  })();

  assetExistsCache.set(url, promise);
  return promise;
}

function configureTexture(
  tex: THREE.Texture,
  srgb: boolean,
  maxAnisotropy: number,
  wrapS: THREE.Wrapping,
  wrapT: THREE.Wrapping
): THREE.Texture {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  if (tex.image) {
    tex.needsUpdate = true;
  }
  return tex;
}

function loadViaTextureLoader(
  url: string,
  srgb: boolean,
  maxAnisotropy: number,
  wrapS: THREE.Wrapping,
  wrapT: THREE.Wrapping
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    textureLoader.load(
      url,
      (tex) => resolve(configureTexture(tex, srgb, maxAnisotropy, wrapS, wrapT)),
      undefined,
      () => resolve(null)
    );
  });
}

/**
 * Asynchronously loads and caches a texture from `/public/textures/...`:
 * - Protects against Vite SPA HTML fallbacks for optional/missing maps
 * - Enforces `SRGBColorSpace` for albedo/emissive maps and `NoColorSpace` for linear data maps
 */
export function loadRepoTexture(
  url: string,
  options: LoadTextureOptions = {}
): Promise<THREE.Texture | null> {
  const {
    srgb = true,
    maxAnisotropy = 4,
    wrapS = THREE.RepeatWrapping,
    wrapT = THREE.ClampToEdgeWrapping,
  } = options;

  const key = `${url}|${srgb ? 'srgb' : 'lin'}|${wrapS}|${wrapT}`;
  const existing = texturePromiseCache.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<THREE.Texture | null> => {
    if (url.toLowerCase().endsWith('.ktx2')) {
      return null;
    }

    if (!(await checkRepoAssetExists(url))) {
      return null;
    }

    return loadViaTextureLoader(url, srgb, maxAnisotropy, wrapS, wrapT);
  })();

  texturePromiseCache.set(key, promise);
  return promise;
}

/**
 * Tries candidate texture URLs in priority order (e.g. `.ktx2`, `.jpg`, `.png`),
 * returning the first texture that exists and loads cleanly, or `null`.
 */
export async function loadFirstAvailableTexture(
  urls: string[],
  options: LoadTextureOptions = {}
): Promise<THREE.Texture | null> {
  for (const url of urls) {
    const tex = await loadRepoTexture(url, options);
    if (tex) return tex;
  }
  return null;
}

/**
 * Loads a GLB/GLTF model from `/public/models/...` (supporting Draco geometry),
 * checks existence safely, extracts all Mesh geometries, preserves transform hierarchy per mesh,
 * and normalizes bounding radius around the origin.
 */
export function loadNormalizedGltfParts(url: string): Promise<NormalizedGltfAsset | null> {
  const existing = gltfGeometryCache.get(url);
  if (existing) return existing;

  const promise = (async (): Promise<NormalizedGltfAsset | null> => {
    if (!(await checkRepoAssetExists(url))) {
      return null;
    }
    await ensureDracoLoaderReady();

    return new Promise<NormalizedGltfAsset | null>((resolve) => {
      gltfLoader.load(
        url,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const parts: NormalizedGltfPart[] = [];
          const box = new THREE.Box3();
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();

          gltf.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh || !mesh.geometry) return;

            const geom = mesh.geometry.clone();
            geom.computeBoundingBox();
            if (geom.boundingBox) {
              box.copy(geom.boundingBox);
              box.getCenter(center);
              box.getSize(size);
              geom.translate(-center.x, -center.y, -center.z);
              const maxHalf = Math.max(size.x, size.y, size.z) * 0.5;
              if (maxHalf > 1e-6) {
                const inv = 1 / maxHalf;
                geom.scale(inv, inv, inv);
              }
            }
            if (!geom.attributes.normal) {
              geom.computeVertexNormals();
            }
            geom.computeBoundingSphere();

            const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const stdMat = mat as THREE.MeshStandardMaterial | undefined;
            if (stdMat?.map) stdMat.map.colorSpace = THREE.SRGBColorSpace;
            if (stdMat?.emissiveMap) stdMat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if (stdMat?.normalMap) stdMat.normalMap.colorSpace = THREE.NoColorSpace;
            if (stdMat?.bumpMap) stdMat.bumpMap.colorSpace = THREE.NoColorSpace;
            if (stdMat?.roughnessMap) stdMat.roughnessMap.colorSpace = THREE.NoColorSpace;
            if (stdMat?.metalnessMap) stdMat.metalnessMap.colorSpace = THREE.NoColorSpace;

            parts.push({
              geometry: geom,
              map: stdMat?.map ?? null,
              normalMap: stdMat?.normalMap ?? null,
              bumpMap: stdMat?.bumpMap ?? null,
              roughnessMap: stdMat?.roughnessMap ?? null,
              metalnessMap: stdMat?.metalnessMap ?? null,
              emissiveMap: stdMat?.emissiveMap ?? null,
              color: stdMat?.color ? stdMat.color.getHex() : 0xffffff,
              roughness: typeof stdMat?.roughness === 'number' ? stdMat.roughness : 0.75,
              metalness: typeof stdMat?.metalness === 'number' ? stdMat.metalness : 0.1,
            });
          });

          if (parts.length === 0) {
            resolve(null);
          } else {
            resolve({ parts });
          }
        },
        undefined,
        () => resolve(null)
      );
    });
  })();

  gltfGeometryCache.set(url, promise);
  return promise;
}

function cloneNormalizedScene(template: THREE.Group): THREE.Group {
  const cloned = template.clone(true);
  cloned.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => m.clone())
      : mesh.material.clone();
  });
  return cloned;
}

/**
 * Loads a raw GLTF scene (preserving multi-part sub-assembly hierarchy), normalized to unit max half-extent,
 * centered at origin. Cached per URL and cloned per caller so multi-part NASA spacecraft GLBs
 * (`iss.glb`, `jwst.glb`, `juno.glb`, `voyager1.glb`, `parker.glb`, `cassini.glb`, `hubble.glb`)
 * are fetched and Draco-decoded only once.
 */
export async function loadNormalizedGltfScene(url: string): Promise<THREE.Group | null> {
  let pending = gltfSceneTemplateCache.get(url);
  if (!pending) {
    pending = (async (): Promise<THREE.Group | null> => {
      if (!(await checkRepoAssetExists(url))) {
        return null;
      }
      await ensureDracoLoaderReady();

      return new Promise<THREE.Group | null>((resolve) => {
        gltfLoader.load(
      url,
      (gltf) => {
        const root = new THREE.Group();
        const model = gltf.scene;
        model.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(model);
        if (box.isEmpty()) {
          resolve(null);
          return;
        }
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxHalf = Math.max(size.x, size.y, size.z) * 0.5;
        if (!Number.isFinite(maxHalf) || maxHalf <= 1e-6) {
          resolve(null);
          return;
        }
        const scale = 1 / maxHalf;

        // Center BEFORE uniform scale via a nested pivot so off-origin NASA GLBs
        // (e.g. iss.glb at y≈+41) land at exact (0,0,0) instead of offsetting by -center.
        const pivot = new THREE.Group();
        model.position.sub(center);
        pivot.scale.setScalar(scale);
        pivot.add(model);

        let meshCount = 0;
        model.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          meshCount++;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            const std = m as THREE.MeshStandardMaterial;
            if (!std) return;
            if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
            if (std.emissiveMap) std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
            if (std.normalMap) std.normalMap.colorSpace = THREE.NoColorSpace;
            if (std.roughnessMap) std.roughnessMap.colorSpace = THREE.NoColorSpace;
            if (std.metalnessMap) std.metalnessMap.colorSpace = THREE.NoColorSpace;
            if (typeof std.envMapIntensity === 'number') {
              std.envMapIntensity = Math.max(
                std.envMapIntensity,
                std.metalness > 0.45 ? 1.85 : std.metalness > 0.2 ? 1.35 : 1.05
              );
            }
            if (std.emissive && std.emissive.getHex() === 0 && !std.emissiveMap) {
              // Subtle cool starlight bounce preserves deep shadow contrast without washing out MLI/carbon panels
              std.emissive.setRGB(0.025, 0.032, 0.045);
              std.emissiveIntensity = 1.0;
            }
            std.needsUpdate = true;
          });
        });

        if (meshCount === 0) {
          resolve(null);
          return;
        }

        root.add(pivot);
        root.updateMatrixWorld(true);
        resolve(root);
      },
      undefined,
      () => resolve(null)
    );
      });
    })();
    gltfSceneTemplateCache.set(url, pending);
  }

  const template = await pending;
  return template ? cloneNormalizedScene(template) : null;
}
