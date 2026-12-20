/**
 * Modular Runtime Integration for PR 4 (Feature-Flagged Atmosphere, SVS IBL, DEM Relief LOD)
 * and PR 5 (Europa Clipper, Perseverance, Comet 67P, 25143 Itokawa).
 */
import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { CELESTIAL_BODIES, PlanetId } from '../astronomy/planetsData';
import {
  computeEuropaClipperCruiseState,
  computeSmallBodyScenePos,
  latLonToSpherePos,
  PERSEVERANCE_OPTIONAL_TRAVERSE_LATLON,
  PR5_MISSIONS,
  PR5_SMALL_BODIES,
} from '../astronomy/missionsPr5';
import {
  AtmospherePresetKind,
  createDualAtmosphereShell,
  updateDualAtmosphereTier,
} from './atmosphereShader';
import {
  loadIfFlagEnabled,
  RenderingFlags,
  resolveRenderingFlags,
} from './featureFlags';
import { GpuQualityTier, QualityTier, recordCpuEma } from './frameBudget';
import {
  evaluateReliefLodHysteresis,
  LOWPASS_MESH_SEGS_H,
  LOWPASS_MESH_SEGS_W,
  PLANETARY_DEM_SPECS,
  selectSafeHeightUploadFormat,
} from './reliefLod';
import { loadNormalizedGltfScene } from './repoAssets';
import { isTextureImageReady, loadCachedDemTexture } from './demStreamCache';
import type { MoonAssembly, PlanetAssembly } from './celestialModels';

export const VIZ_FILL_DISCLOSURE = 'Visualization fill light — not physical illumination';
export const VIZ_FILL_INTENSITY = 0.075; // Within pinned 0.03–0.08 range

export interface Pr45RuntimeHandle {
  flags: RenderingFlags;
  getEnvTex(): THREE.Texture | null;
  update(params: {
    simJd: number;
    elapsedVisual: number;
    cameraPos: THREE.Vector3;
    gpuTier: QualityTier | GpuQualityTier;
    showOrbits: boolean;
    showGuides?: boolean;
    showTraverse?: boolean;
    exposureByPlanet?: Partial<Record<PlanetId, number>>;
  }): void;
  setGpuTier(tier: QualityTier | GpuQualityTier): void;
  setTraverseVisible(visible: boolean): void;
  dispose(): void;
}

const ATMOSPHERE_PLANET_MAP: Partial<Record<PlanetId, AtmospherePresetKind>> = {
  earth: 'earth',
  mars: 'mars',
  venus: 'venus',
  jupiter: 'jupiter',
  saturn: 'saturn',
  uranus: 'ice-giant',
  neptune: 'ice-giant',
};

/**
 * Decodes a packed 16-bit RG8 height PNG (hi=R, lo=G) into a seamless Sobel tangent-space
 * normal DataTexture once on CPU so Mars/Moon close-up relief pops without byte-wrap spikes.
 */
function buildSobelNormalFromPackedRg8(
  tex: THREE.Texture,
  strength: number
): THREE.DataTexture | null {
  const img = tex.image as HTMLImageElement | undefined;
  if (!img || !img.width || !img.height || typeof document === 'undefined') return null;

  const w = Math.min(1024, img.width);
  const h = Math.min(512, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;

  const heights = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const hi = src[i * 4];
    const lo = src[i * 4 + 1];
    heights[i] = (hi * 256 + lo) / 65535;
  }

  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : w - 1;
      const xp = x < w - 1 ? x + 1 : 0;
      const tl = heights[ym * w + xm];
      const tc = heights[ym * w + x];
      const tr = heights[ym * w + xp];
      const ml = heights[y * w + xm];
      const mr = heights[y * w + xp];
      const bl = heights[yp * w + xm];
      const bc = heights[yp * w + x];
      const br = heights[yp * w + xp];

      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      const nx = -gx * strength;
      const ny = -gy * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  const normalTex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.ClampToEdgeWrapping;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.needsUpdate = true;
  return normalTex;
}

export function createPr45Runtime(params: {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  solarGroup: THREE.Group;
  planets: Record<PlanetId, PlanetAssembly>;
  moonMap: Map<string, MoonAssembly>;
  initialJd: number;
  initialGpuTier: QualityTier | GpuQualityTier;
  onEnvReady?: (tex: THREE.Texture) => void;
}): Pr45RuntimeHandle {
  const { scene, renderer, solarGroup, planets, moonMap, initialJd, initialGpuTier, onEnvReady } = params;
  const flags = resolveRenderingFlags();
  let disposed = false;

  // ── 1. Deep-Space SVS 1K EXR IBL (zero fetch when flag off) ──────────────
  let iblEnvRt: THREE.WebGLRenderTarget | null = null;
  let iblEnvTex: THREE.Texture | null = null;
  const iblT0 = performance.now();
  loadIfFlagEnabled(flags.enableSvsSpaceIbl, async () => {
    const loader = new EXRLoader();
    const rawTex = await loader.loadAsync('/textures/svs_milkyway_1k.exr');
    if (disposed) {
      rawTex.dispose();
      return null;
    }
    rawTex.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(rawTex);
    rawTex.dispose();
    pmrem.dispose();
    if (disposed) {
      rt.dispose();
      return null;
    }
    iblEnvRt = rt;
    iblEnvTex = rt.texture;
    scene.environment = iblEnvTex;
    // Deep-space Milky Way EXR has low linear radiance; lift environmentIntensity slightly
    // so metallic spacecraft (metalness ~0.85) gleam while dark planet night sides stay ~0.025.
    scene.environmentIntensity = 1.45;
    onEnvReady?.(iblEnvTex);
    recordCpuEma('ibl', performance.now() - iblT0);
    return iblEnvTex;
  }).catch(() => {
    // Graceful silent fallback if EXR unavailable (instant deep-space PMREM stays active)
  });

  // ── 2. Feature-Flagged Dual-Mesh Rayleigh/Mie Atmosphere Shells ──────────
  // Keep FrontSide inner haze/aurora mesh visible & pair with upgraded BackSide raymarched halo.
  const atmosShells: Array<{
    planetId: PlanetId;
    mesh: THREE.Mesh;
    planetRoot: THREE.Object3D;
    radius: number;
    baseIntensity: number;
  }> = [];
  if (flags.enableDualAtmosphere) {
    const t0 = performance.now();
    for (const [pid, preset] of Object.entries(ATMOSPHERE_PLANET_MAP) as Array<
      [PlanetId, AtmospherePresetKind]
    >) {
      const pAsm = planets[pid];
      if (!pAsm || !preset) continue;
      const pRadius = CELESTIAL_BODIES[pid].sceneRadius;
      const shell = createDualAtmosphereShell(pRadius, preset, initialGpuTier);
      if (shell) {
        if (pAsm.atmosphereMesh) pAsm.atmosphereMesh.visible = true;
        if (pAsm.atmosphereOuterMesh) pAsm.atmosphereOuterMesh.visible = false;
        pAsm.root.add(shell);
        const mat = shell.material as THREE.ShaderMaterial;
        atmosShells.push({
          planetId: pid,
          mesh: shell,
          planetRoot: pAsm.root,
          radius: pRadius,
          baseIntensity: Number(mat.uniforms?.uIntensity?.value ?? 1.2),
        });
      }
    }
    recordCpuEma('atmosphere', performance.now() - t0);
  }

  // ── 3. Feature-Flagged 2K DEM Relief LOD (Mars & Moon only, 11R/13R) ─────
  const gl = renderer.getContext();
  const hasHalfFloatRenderTarget = Boolean(
    gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float')
  );
  const heightFormat = selectSafeHeightUploadFormat(hasHalfFloatRenderTarget, true);
  const demCache: Record<'mars' | 'moon', {
    requested: boolean;
    active: boolean;
    texture: THREE.Texture | null;
    normalTex: THREE.DataTexture | null;
    highGeo: THREE.SphereGeometry | null;
    origGeo: THREE.BufferGeometry | null;
  }> = {
    mars: { requested: false, active: false, texture: null, normalTex: null, highGeo: null, origGeo: null },
    moon: { requested: false, active: false, texture: null, normalTex: null, highGeo: null, origGeo: null },
  };

  function ensureDemLoaded(body: 'mars' | 'moon', mesh: THREE.Mesh) {
    const entry = demCache[body];
    if (entry.requested || !flags.enableDemReliefLod) return;
    entry.requested = true;
    const t0 = performance.now();
    loadIfFlagEnabled(flags.enableDemReliefLod, async () => {
      const tex = await loadCachedDemTexture(PLANETARY_DEM_SPECS[body].textureUrl);
      if (disposed || !isTextureImageReady(tex)) {
        tex.dispose();
        return null;
      }
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      // Packed RG8 hi/lo bytes must use NearestFilter to avoid wrap artifacts during hardware filtering;
      // Sobel decoding below reads exact 16-bit heights once on CPU into a smooth tangent-space normal map.
      const filter = heightFormat === 'RG8_PACKED' ? THREE.NearestFilter : THREE.LinearFilter;
      tex.minFilter = filter;
      tex.magFilter = filter;
      entry.texture = tex;
      entry.origGeo = mesh.geometry;
      entry.highGeo = new THREE.SphereGeometry(1, LOWPASS_MESH_SEGS_W, LOWPASS_MESH_SEGS_H);
      const sobelNormal = buildSobelNormalFromPackedRg8(tex, body === 'mars' ? 9.5 : 11.0);
      if (sobelNormal) {
        sobelNormal.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        entry.normalTex = sobelNormal;
        const stdMat = mesh.material;
        if (stdMat instanceof THREE.MeshStandardMaterial) {
          stdMat.bumpMap = null;
          stdMat.normalMap = sobelNormal;
          stdMat.normalScale.set(body === 'mars' ? 1.15 : 1.05, body === 'mars' ? 1.15 : 1.05);
          stdMat.needsUpdate = true;
        }
      }
      mesh.userData.demHeightFormat = heightFormat;
      mesh.userData.demLoaded = true;
      recordCpuEma('relief', performance.now() - t0);
      return tex;
    }).catch(() => {
      // Safe fallback to baseline sphere
    });
  }

  // ── 4. PR 5 Missions & Small Bodies (GLBs < 400 KB + procedural fallbacks) ─
  const missionGroup = new THREE.Group();
  missionGroup.name = 'pr5-missions-and-small-bodies';
  solarGroup.add(missionGroup);

  // 4a. Europa Clipper (cruise state + dashed planned 2030+ Europa flyby tour)
  const clipperRoot = new THREE.Group();
  clipperRoot.name = 'europa-clipper-root';
  clipperRoot.userData.statusLabel = PR5_MISSIONS['europa-clipper'].statusLabel;
  const clipperFallback = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.08, 0.72),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.75, roughness: 0.3 })
  );
  clipperRoot.add(clipperFallback);
  const clipperInit = computeEuropaClipperCruiseState(initialJd);
  clipperRoot.position.set(...clipperInit.scenePos);
  missionGroup.add(clipperRoot);

  // Dashed "Planned 2030+ Europa flyby tour" trajectory arc near Jupiter
  const tourPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const rx = 5.4 + Math.sin(a * 3) * 0.45;
    const rz = 4.6 + Math.cos(a * 2) * 0.45;
    tourPts.push(new THREE.Vector3(Math.cos(a) * rx, Math.sin(a * 2) * 0.65, Math.sin(a) * rz));
  }
  const clipperTourLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(tourPts),
    new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 0.35,
      gapSize: 0.25,
      transparent: true,
      opacity: 0.48,
    })
  );
  clipperTourLine.computeLineDistances();
  clipperTourLine.name = 'europa-clipper-planned-tour';
  clipperTourLine.userData.disclosure = 'Planned 2030+ Europa flyby tour';
  clipperTourLine.visible = false;
  planets.jupiter?.root.add(clipperTourLine);

  loadNormalizedGltfScene(PR5_MISSIONS['europa-clipper'].glbUrl)
    .then((model) => {
      if (!model || disposed) return;
      model.scale.setScalar(0.95);
      clipperFallback.visible = false;
      clipperRoot.add(model);
    })
    .catch(() => {});

  // 4b. Perseverance Rover surface pin on Mars (18.4447° N, 77.4508° E)
  const marsR = CELESTIAL_BODIES.mars.sceneRadius;
  const persyPin = new THREE.Group();
  persyPin.name = 'perseverance-jezero-pin';
  persyPin.userData.statusLabel = PR5_MISSIONS.perseverance.statusLabel;
  const pLocal = latLonToSpherePos(18.4447, 77.4508, marsR * 1.018);
  persyPin.position.set(...pLocal);
  persyPin.lookAt(pLocal[0] * 2, pLocal[1] * 2, pLocal[2] * 2);
  const persyBeacon = new THREE.Mesh(
    new THREE.ConeGeometry(0.028, 0.08, 8),
    new THREE.MeshBasicMaterial({ color: 0xfb923c })
  );
  persyBeacon.rotation.x = Math.PI * 0.5;
  persyBeacon.position.z = 0.04;
  persyPin.add(persyBeacon);
  planets.mars?.axialGroup?.add(persyPin);

  // Optional crater-delta traverse polyline (off by default — not live Sol position)
  const travPts = PERSEVERANCE_OPTIONAL_TRAVERSE_LATLON.map(([la, lo]) => {
    const v = latLonToSpherePos(la, lo, marsR * 1.016);
    return new THREE.Vector3(v[0], v[1], v[2]);
  });
  const persyTraverseLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(travPts),
    new THREE.LineBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.78 })
  );
  persyTraverseLine.visible = false;
  persyTraverseLine.name = 'perseverance-optional-traverse';
  planets.mars?.axialGroup?.add(persyTraverseLine);

  loadNormalizedGltfScene(PR5_MISSIONS.perseverance.glbUrl)
    .then((model) => {
      if (!model || disposed) return;
      model.scale.setScalar(0.09);
      model.rotation.x = Math.PI * 0.5;
      persyPin.add(model);
    })
    .catch(() => {});

  // 4c. Comet 67P & 25143 Itokawa
  const buildSmallBodyNode = (id: '67p' | 'itokawa') => {
    const spec = PR5_SMALL_BODIES[id];
    const root = new THREE.Group();
    root.name = `small-body-${id}`;
    root.rotation.z = THREE.MathUtils.degToRad(spec.axialTiltDeg);
    const spinPivot = new THREE.Group();
    const fallbackMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.18, 1),
      new THREE.MeshStandardMaterial({
        color: spec.accentColor,
        roughness: 0.94,
        metalness: 0.04,
      })
    );
    if (id === '67p') fallbackMesh.scale.set(1.35, 0.85, 0.92);
    else fallbackMesh.scale.set(1.6, 0.78, 0.62);
    spinPivot.add(fallbackMesh);
    root.add(spinPivot);
    const initPos = computeSmallBodyScenePos(id, initialJd);
    root.position.set(...initPos);
    missionGroup.add(root);

    loadNormalizedGltfScene(spec.glbUrl)
      .then((model) => {
        if (!model || disposed) return;
        model.scale.setScalar(0.42);
        fallbackMesh.visible = false;
        spinPivot.add(model);
      })
      .catch(() => {});

    return { root, spinPivot, spec };
  };

  const comet67p = buildSmallBodyNode('67p');
  const itokawa = buildSmallBodyNode('itokawa');

  const scratchPos = new THREE.Vector3();
  const scratchSun = new THREE.Vector3();
  const scratchBufSize = new THREE.Vector2();

  return {
    flags,
    getEnvTex: () => iblEnvTex,
    update({
      simJd,
      elapsedVisual,
      cameraPos,
      gpuTier,
      showOrbits,
      showGuides,
      showTraverse,
      exposureByPlanet,
    }) {
      if (disposed) return;

      // Update atmosphere sun directions + screen-scale culling & 4K adaptive step scaling
      if (atmosShells.length > 0) {
        const solarVisible = solarGroup.visible;
        renderer.getDrawingBufferSize(scratchBufSize);
        const isHighResBuffer = scratchBufSize.x * scratchBufSize.y >= 4_600_000;
        if (solarVisible) {
          solarGroup.getWorldPosition(scratchSun);
        }
        for (let i = 0; i < atmosShells.length; i++) {
          const item = atmosShells[i];
          if (!solarVisible) {
            item.mesh.visible = false;
            continue;
          }
          item.planetRoot.getWorldPosition(scratchPos);
          const distToCam = cameraPos.distanceTo(scratchPos);
          if (distToCam > item.radius * 220) {
            item.mesh.visible = false;
            continue;
          }
          item.mesh.visible = true;
          const mat = item.mesh.material as THREE.ShaderMaterial;
          if (mat.uniforms?.uSunDir) {
            mat.uniforms.uSunDir.value.subVectors(scratchSun, scratchPos).normalize();
            mat.uniforms.uPlanetCenter.value.copy(scratchPos);
          }
          if (mat.uniforms?.uIntensity) {
            const mult = exposureByPlanet?.[item.planetId] ?? 1.0;
            mat.uniforms.uIntensity.value = item.baseIntensity * mult;
          }
          const desiredStepTier: QualityTier | GpuQualityTier =
            isHighResBuffer && distToCam > item.radius * 18 ? 'medium' : gpuTier;
          updateDualAtmosphereTier(item.mesh, desiredStepTier);
        }
      }

      // Update DEM relief LOD hysteresis (11R / 13R) when flag is enabled
      if (flags.enableDemReliefLod) {
        const allowDisp = gpuTier !== 'fallback' && gpuTier !== 'minimal';
        const targets: Array<{ body: 'mars' | 'moon'; mesh: THREE.Mesh | undefined; r: number }> = [
          { body: 'mars', mesh: planets.mars?.surfaceMesh, r: CELESTIAL_BODIES.mars.sceneRadius },
          {
            body: 'moon',
            mesh: moonMap.get('moon')?.mesh,
            r: Math.max(0.085, CELESTIAL_BODIES.earth.sceneRadius * 0.27),
          },
        ];
        for (const t of targets) {
          if (!t.mesh) continue;
          t.mesh.getWorldPosition(scratchPos);
          const dist = cameraPos.distanceTo(scratchPos);
          const entry = demCache[t.body];
          const nextActive = evaluateReliefLodHysteresis(dist, t.r, entry.active, allowDisp);
          if (nextActive && !entry.requested) {
            ensureDemLoaded(t.body, t.mesh);
          }
          if (nextActive !== entry.active) {
            entry.active = nextActive;
            if (nextActive && entry.highGeo) {
              t.mesh.geometry = entry.highGeo;
            } else if (!nextActive && entry.origGeo) {
              t.mesh.geometry = entry.origGeo;
            }
          }
        }
      }

      // Update PR 5 mission positions & small-body spins
      const mT0 = performance.now();
      const clipperState = computeEuropaClipperCruiseState(simJd);
      clipperRoot.position.set(...clipperState.scenePos);
      clipperRoot.userData.statusLabel = clipperState.statusLabel;
      clipperTourLine.visible = Boolean(showGuides) && showOrbits;

      if (typeof showTraverse === 'boolean') {
        persyTraverseLine.visible = showTraverse;
      }

      const p67 = computeSmallBodyScenePos('67p', simJd);
      comet67p.root.position.set(...p67);
      comet67p.spinPivot.rotation.y = elapsedVisual * (24 / comet67p.spec.rotationPeriodHours) * 0.22;

      const pIto = computeSmallBodyScenePos('itokawa', simJd);
      itokawa.root.position.set(...pIto);
      // Retrograde spin (−89° axial tilt)
      itokawa.spinPivot.rotation.y = -elapsedVisual * (24 / itokawa.spec.rotationPeriodHours) * 0.22;
      recordCpuEma('missions', performance.now() - mT0);
    },
    setGpuTier(tier) {
      for (const item of atmosShells) {
        updateDualAtmosphereTier(item.mesh, tier);
      }
    },
    setTraverseVisible(visible) {
      persyTraverseLine.visible = visible;
    },
    dispose() {
      disposed = true;
      if (iblEnvRt) {
        iblEnvRt.dispose();
        iblEnvRt = null;
      }
      iblEnvTex = null;
      for (const item of atmosShells) {
        item.mesh.parent?.remove(item.mesh);
        item.mesh.geometry.dispose();
        (item.mesh.material as THREE.Material).dispose();
      }
      for (const body of ['mars', 'moon'] as const) {
        demCache[body].texture?.dispose();
        demCache[body].normalTex?.dispose();
        demCache[body].highGeo?.dispose();
      }
      clipperTourLine.parent?.remove(clipperTourLine);
      clipperTourLine.geometry.dispose();
      (clipperTourLine.material as THREE.Material).dispose();
      persyPin.parent?.remove(persyPin);
      persyTraverseLine.parent?.remove(persyTraverseLine);
      persyTraverseLine.geometry.dispose();
      (persyTraverseLine.material as THREE.Material).dispose();
      missionGroup.parent?.remove(missionGroup);
    },
  };
}
