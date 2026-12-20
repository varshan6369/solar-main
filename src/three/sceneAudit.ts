import * as THREE from 'three';
import type { CanvasRuntimeProps, SolarSceneHandles, TransitionState } from './solarTypes';

export type SceneObjectCategory =
  | 'physical-body'
  | 'real-orbit-path'
  | 'non-physical-guide'
  | 'illustrative-or-procedural'
  | 'backdrop';

export interface SceneAuditEntry {
  uuid: string;
  name: string;
  path: string;
  type: string;
  category: SceneObjectCategory;
  reason: string;
  visible: boolean;
  effectiveVisible: boolean;
  opacity: number | null;
  geometryType: string | null;
  materialType: string | null;
  worldPos: [number, number, number];
  screenX: number | null;
  screenY: number | null;
  inViewport: boolean;
}

export interface FrustumAuditMetrics {
  viewMode: string;
  scaleMode: string;
  trueScalePlanets: boolean;
  selectedId: string | null;
  selectedStellarId: string | null;
  camPos: [number, number, number];
  targetPos: [number, number, number];
  camDistOrigin: number;
  solarDistSun: number;
  focusDist: number;
  near: number;
  far: number;
  farNearRatio: number;
  minDistance: number;
  maxDistance: number;
  showNbInSolar: boolean;
  drawCalls: number;
  triangles: number;
  points: number;
  lines: number;
  programs: number;
  frameBudget: unknown;
}

export interface HeliosAuditApi {
  auditSolarScene: (includeBackdrop?: boolean) => SceneAuditEntry[];
  setHighlightNonPhysical: (enabled: boolean) => SceneAuditEntry[];
  isHighlightEnabled: () => boolean;
  getFrustumMetrics: () => FrustumAuditMetrics;
  setCameraPose: (pos: [number, number, number], target?: [number, number, number]) => void;
  setCameraDistanceFromSun: (distUnits: number, dir?: [number, number, number]) => void;
  dispatchWheelZoom: (deltaY: number, steps?: number) => void;
  syncDebugOverlay: () => void;
  dispose: () => void;
}

const PLANET_ROOT_RE = /^(?:planet|body):([a-z0-9-]+)$/;
const ORBIT_LINE_RE = /^orbit:([a-z0-9-]+)$/;
const SPACECRAFT_ROOT_RE = /^spacecraft:([a-z0-9-]+)$/;

function isEffectiveVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function getObjectPath(obj: THREE.Object3D): string {
  const parts: string[] = [];
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const label = cur.name || cur.type;
    parts.push(label);
    cur = cur.parent;
  }
  return parts.reverse().join('/');
}

function isHitProxyOrInvisibleMaterial(obj: THREE.Object3D): boolean {
  const mat = (obj as THREE.Mesh).material;
  if (!mat) return true;
  if (Array.isArray(mat)) {
    return mat.every((m) => m.colorWrite === false || (m.transparent && m.opacity === 0 && !m.visible));
  }
  return mat.colorWrite === false;
}

function extractMaterialMeta(obj: THREE.Object3D): {
  materialType: string | null;
  opacity: number | null;
} {
  const mat = (obj as THREE.Mesh).material;
  if (!mat) return { materialType: null, opacity: null };
  const first = Array.isArray(mat) ? mat[0] : mat;
  if (!first) return { materialType: null, opacity: null };
  let opacity: number | null = typeof first.opacity === 'number' ? first.opacity : null;
  if (first instanceof THREE.ShaderMaterial && first.uniforms?.uOpacity?.value !== undefined) {
    opacity = Number(first.uniforms.uOpacity.value);
  }
  return {
    materialType: first.type || first.constructor?.name || null,
    opacity,
  };
}

export function classifySceneObject(
  obj: THREE.Object3D,
  path: string
): { category: SceneObjectCategory; reason: string } {
  const name = obj.name || '';
  const pathLower = path.toLowerCase();

  // Backdrops (top-level scene items outside solarGroup or field star backdrops)
  if (
    pathLower.includes('deep-space-nebula') ||
    pathLower.includes('hips-sky-dome') ||
    pathLower.includes('hips-all-sky-survey-dome') ||
    pathLower.includes('distant-starfield') ||
    pathLower.includes('distant-star-field') ||
    name === 'hyg-decorative-backdrop' ||
    name === 'orion-spur-3d-field-stars' ||
    pathLower.includes('milky-way') ||
    pathLower.includes('warp-streaks')
  ) {
    return {
      category: name === 'orion-spur-3d-field-stars' ? 'illustrative-or-procedural' : 'backdrop',
      reason:
        name === 'orion-spur-3d-field-stars'
          ? 'Procedural PRNG Orion-Spur field stars'
          : 'Sky backdrop / global starfield',
    };
  }

  // Non-physical solar guides & visual overlays
  if (
    pathLower.includes('orbit-guides:') ||
    name === 'perihelion' ||
    name === 'aphelion' ||
    name === 'ascendingNode' ||
    name === 'descendingNode'
  ) {
    return {
      category: 'non-physical-guide',
      reason: 'Apsis / ecliptic-node indicator sphere on orbit line',
    };
  }
  if (name.startsWith('orbit-dropline:') || pathLower.includes('orbit-dropline:')) {
    return { category: 'non-physical-guide', reason: 'Vertical ecliptic projection drop-line' };
  }
  if (pathLower.includes('ecliptic-grid')) {
    return { category: 'non-physical-guide', reason: 'Ecliptic AU concentric rings and cross axes' };
  }
  if (pathLower.includes('solar-to-neighborhood-sky-bridge')) {
    return {
      category: 'non-physical-guide',
      reason: 'Termination Shock / Heliopause sheath / Bow Wave / ICRS rings',
    };
  }
  if (pathLower.includes('neighborhood-scale-rings')) {
    return {
      category: 'non-physical-guide',
      reason: 'Neighborhood light-year rings, sprites, and crosshairs',
    };
  }
  if (pathLower.includes('gravity-well') || pathLower.includes('spacetime-matrix')) {
    return { category: 'non-physical-guide', reason: 'Spacetime / gravity curvature wireframe grid' };
  }
  if (name === 'solar-wind-particles' || pathLower.includes('solar-wind')) {
    return { category: 'non-physical-guide', reason: 'Decorative solar-wind dot particles' };
  }
  if (name === 'europa-clipper-planned-tour') {
    return { category: 'non-physical-guide', reason: 'Dashed planned 2030+ Europa flyby trajectory arc' };
  }
  if (name === 'perseverance-optional-traverse') {
    return { category: 'non-physical-guide', reason: 'Optional Perseverance traverse polyline' };
  }

  // Fictional / procedural solar objects
  if (
    pathLower.includes('comet-borealis') ||
    name === 'orbit:comet' ||
    name === 'comet-orbit' ||
    pathLower.includes('comet-tail')
  ) {
    return {
      category: 'illustrative-or-procedural',
      reason: 'Fictional / illustrative Comet Borealis and coma/tail',
    };
  }
  if (pathLower.includes('asteroid-belt') || pathLower.includes('kuiper-belt')) {
    return {
      category: 'illustrative-or-procedural',
      reason: 'Procedural seeded asteroid/Kuiper belt rocks & spark particles',
    };
  }

  // Real orbit paths
  if (ORBIT_LINE_RE.test(name) && name !== 'orbit:comet') {
    return { category: 'real-orbit-path', reason: 'Planet / dwarf-planet Keplerian orbit curve' };
  }

  // Voyager radial ray / unlabeled Lines inside solarGroup or body:*
  if (
    name === 'selection-ring' ||
    name === 'selection-ticks' ||
    pathLower.includes('arrowhelper') ||
    pathLower.includes('helical') ||
    obj.type === 'LineSegments'
  ) {
    return { category: 'non-physical-guide', reason: '3D reticle ticks / vector arrow / helical path' };
  }
  if (obj.type === 'Line' && !name && pathLower.includes('solar-system-stage')) {
    return { category: 'non-physical-guide', reason: 'Voyager 1 radial escape ray / helper line' };
  }
  if (
    obj.type === 'LineLoop' &&
    pathLower.includes('solar-system-stage') &&
    (pathLower.includes('body:') || pathLower.includes('planet:') || pathLower.includes('spacecraft:') || pathLower.includes('orbitgroup') || pathLower.includes('group/lineloop'))
  ) {
    const mat = (obj as THREE.Line).material as THREE.LineBasicMaterial | undefined;
    const op = mat && typeof mat.opacity === 'number' ? mat.opacity : 1;
    if (op === 0 || obj.parent?.name?.startsWith('body:') || obj.parent?.name?.startsWith('spacecraft:')) {
      return { category: 'non-physical-guide', reason: 'Selection reticle ring (zero opacity when unselected)' };
    }
    return { category: 'real-orbit-path', reason: 'Moon or spacecraft orbital path ring' };
  }

  // Real physical bodies (Sun, planets, moons, atmospheres, spacecraft, real small bodies)
  if (
    pathLower.includes('sun-root') ||
    pathLower.includes('body:') ||
    PLANET_ROOT_RE.test(name) ||
    pathLower.includes('planet:') ||
    SPACECRAFT_ROOT_RE.test(name) ||
    pathLower.includes('spacecraft:') ||
    name.startsWith('moon-') ||
    name.startsWith('dual-atmosphere-') ||
    name === 'solar-flares' ||
    name.startsWith('small-body-') ||
    pathLower.includes('small-body-') ||
    pathLower.includes('europa-clipper-root') ||
    pathLower.includes('perseverance-jezero-pin')
  ) {
    return { category: 'physical-body', reason: 'Physical celestial body, atmosphere, moon, or NASA spacecraft' };
  }

  return { category: 'non-physical-guide', reason: 'Unclassified auxiliary renderable in scene' };
}

export function installHeliosAudit(params: {
  sceneHandles: SolarSceneHandles;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  overlayContainerRef: { current: HTMLDivElement | null };
}): HeliosAuditApi {
  const { sceneHandles, propsRef, transitionRef, overlayContainerRef } = params;
  const { scene, camera, renderer, controls, solarGroup } = sceneHandles;

  let highlightEnabled = false;
  const savedMaterials = new Map<string, { obj: THREE.Object3D; mat: THREE.Material | THREE.Material[] }>();
  const magentaMeshMat = new THREE.MeshBasicMaterial({
    color: 0xff00ff,
    side: THREE.DoubleSide,
  });
  const magentaShellMat = new THREE.MeshBasicMaterial({
    color: 0xff00ff,
    wireframe: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const magentaLineMat = new THREE.LineBasicMaterial({
    color: 0xff00ff,
    transparent: false,
    opacity: 1.0,
  });
  const magentaPointsMat = new THREE.PointsMaterial({
    color: 0xff00ff,
    size: 5,
    sizeAttenuation: false,
  });
  const magentaSpriteMat = new THREE.SpriteMaterial({
    color: 0xff00ff,
  });

  const scratchWorld = new THREE.Vector3();
  const scratchProj = new THREE.Vector3();
  const scratchDiff = new THREE.Vector3();

  const labelEls = new Map<string, HTMLDivElement>();

  const projectWorld = (w: THREE.Vector3): { sx: number | null; sy: number | null; inView: boolean } => {
    const vw = renderer.domElement.clientWidth || window.innerWidth;
    const vh = renderer.domElement.clientHeight || window.innerHeight;
    scratchProj.copy(w).project(camera);
    if (scratchProj.z < -1 || scratchProj.z > 1) {
      return { sx: null, sy: null, inView: false };
    }
    const sx = (scratchProj.x * 0.5 + 0.5) * vw;
    const sy = (-scratchProj.y * 0.5 + 0.5) * vh;
    const inView = sx >= 0 && sx <= vw && sy >= 0 && sy <= vh;
    return { sx, sy, inView };
  };

  const isRenderable = (obj: THREE.Object3D): boolean => {
    return (
      (obj as THREE.Mesh).isMesh ||
      (obj as THREE.Line).isLine ||
      (obj as THREE.Points).isPoints ||
      (obj as THREE.Sprite).isSprite
    );
  };

  const collectEntries = (includeBackdrop = false): Array<{ obj: THREE.Object3D; entry: SceneAuditEntry }> => {
    scene.updateMatrixWorld(true);
    const out: Array<{ obj: THREE.Object3D; entry: SceneAuditEntry }> = [];
    const rootObj = includeBackdrop ? scene : solarGroup;

    rootObj.traverse((obj) => {
      if (!isRenderable(obj)) return;
      if (isHitProxyOrInvisibleMaterial(obj)) return;
      const path = getObjectPath(obj);
      const { category, reason } = classifySceneObject(obj, path);
      if (!includeBackdrop && category === 'backdrop') return;

      obj.getWorldPosition(scratchWorld);
      const proj = projectWorld(scratchWorld);
      const meta = extractMaterialMeta(obj);
      const geom = (obj as THREE.Mesh).geometry;

      out.push({
        obj,
        entry: {
          uuid: obj.uuid,
          name: obj.name || `(${obj.type})`,
          path,
          type: obj.type,
          category,
          reason,
          visible: obj.visible,
          effectiveVisible: isEffectiveVisible(obj),
          opacity: meta.opacity,
          geometryType: geom ? geom.type : null,
          materialType: meta.materialType,
          worldPos: [
            Number(scratchWorld.x.toFixed(4)),
            Number(scratchWorld.y.toFixed(4)),
            Number(scratchWorld.z.toFixed(4)),
          ],
          screenX: proj.sx !== null ? Number(proj.sx.toFixed(1)) : null,
          screenY: proj.sy !== null ? Number(proj.sy.toFixed(1)) : null,
          inViewport: proj.inView,
        },
      });
    });

    if (!includeBackdrop) {
      const nb = sceneHandles.getNeighborhoodStage();
      if (nb && nb.root.visible) {
        nb.root.traverse((obj) => {
          if (!isRenderable(obj) || isHitProxyOrInvisibleMaterial(obj)) return;
          const path = getObjectPath(obj);
          const { category, reason } = classifySceneObject(obj, path);
          if (category === 'backdrop') return;
          obj.getWorldPosition(scratchWorld);
          const proj = projectWorld(scratchWorld);
          const meta = extractMaterialMeta(obj);
          const geom = (obj as THREE.Mesh).geometry;
          out.push({
            obj,
            entry: {
              uuid: obj.uuid,
              name: obj.name || `(${obj.type})`,
              path,
              type: obj.type,
              category,
              reason,
              visible: obj.visible,
              effectiveVisible: isEffectiveVisible(obj),
              opacity: meta.opacity,
              geometryType: geom ? geom.type : null,
              materialType: meta.materialType,
              worldPos: [
                Number(scratchWorld.x.toFixed(4)),
                Number(scratchWorld.y.toFixed(4)),
                Number(scratchWorld.z.toFixed(4)),
              ],
              screenX: proj.sx !== null ? Number(proj.sx.toFixed(1)) : null,
              screenY: proj.sy !== null ? Number(proj.sy.toFixed(1)) : null,
              inViewport: proj.inView,
            },
          });
        });
      }
    }

    return out;
  };

  const restoreSavedMaterials = () => {
    for (const saved of savedMaterials.values()) {
      (saved.obj as THREE.Mesh).material = saved.mat;
    }
    savedMaterials.clear();
  };

  const clearDebugDom = () => {
    for (const el of labelEls.values()) {
      el.remove();
    }
    labelEls.clear();
    if (overlayContainerRef.current) {
      overlayContainerRef.current.replaceChildren();
    }
  };

  const applyHighlightMaterials = (): SceneAuditEntry[] => {
    const items = collectEntries(true);
    const highlighted: SceneAuditEntry[] = [];
    for (const { obj, entry } of items) {
      if (
        entry.category !== 'non-physical-guide' &&
        entry.category !== 'illustrative-or-procedural'
      ) {
        continue;
      }
      if (!entry.effectiveVisible) continue;
      if (entry.opacity !== null && entry.opacity <= 0.008) continue;

      if (!savedMaterials.has(obj.uuid)) {
        savedMaterials.set(obj.uuid, { obj, mat: (obj as THREE.Mesh).material });
      }
      if ((obj as THREE.Points).isPoints) {
        (obj as THREE.Points).material = magentaPointsMat;
      } else if ((obj as THREE.Line).isLine) {
        (obj as THREE.Line).material = magentaLineMat;
      } else if ((obj as THREE.Sprite).isSprite) {
        (obj as THREE.Sprite).material = magentaSpriteMat;
      } else if ((obj as THREE.Mesh).isMesh) {
        const isEnclosingShell =
          entry.path.toLowerCase().includes('solar-to-neighborhood-sky-bridge') ||
          entry.path.toLowerCase().includes('comet-tail-plume');
        (obj as THREE.Mesh).material = isEnclosingShell ? magentaShellMat : magentaMeshMat;
      }
      highlighted.push(entry);
    }
    return highlighted;
  };

  const syncDebugOverlay = () => {
    const container = overlayContainerRef.current;
    if (!highlightEnabled) {
      if (labelEls.size > 0) clearDebugDom();
      return;
    }

    const highlighted = applyHighlightMaterials();
    if (!container) return;

    const seen = new Set<string>();
    const vw = renderer.domElement.clientWidth || window.innerWidth;
    const vh = renderer.domElement.clientHeight || window.innerHeight;

    let renderedCount = 0;
    for (const item of highlighted) {
      if (renderedCount >= 36) break;
      if (!item.inViewport || item.screenX === null || item.screenY === null) continue;
      if (item.screenX < 12 || item.screenX > vw - 12 || item.screenY < 48 || item.screenY > vh - 48) {
        continue;
      }
      seen.add(item.uuid);
      renderedCount++;

      let el = labelEls.get(item.uuid);
      if (!el) {
        el = document.createElement('div');
        el.style.position = 'absolute';
        el.style.top = '0px';
        el.style.left = '0px';
        el.style.padding = '1px 5px';
        el.style.fontSize = '10px';
        el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
        el.style.fontWeight = '700';
        el.style.color = '#ff00ff';
        el.style.background = 'rgba(12, 0, 18, 0.85)';
        el.style.border = '1px solid #ff00ff';
        el.style.borderRadius = '4px';
        el.style.whiteSpace = 'nowrap';
        el.style.pointerEvents = 'none';
        el.textContent = `${item.name} [${item.category}]`;
        container.appendChild(el);
        labelEls.set(item.uuid, el);
      }
      el.style.transform = `translate3d(${item.screenX.toFixed(1)}px, ${item.screenY.toFixed(1)}px, 0) translate(-50%, -120%)`;
    }

    for (const [uuid, el] of labelEls.entries()) {
      if (!seen.has(uuid)) {
        el.remove();
        labelEls.delete(uuid);
      }
    }
  };

  const api: HeliosAuditApi = {
    auditSolarScene: (includeBackdrop = false) => collectEntries(includeBackdrop).map((x) => x.entry),
    setHighlightNonPhysical: (enabled: boolean) => {
      highlightEnabled = enabled;
      if (!enabled) {
        restoreSavedMaterials();
        clearDebugDom();
        return [];
      }
      const list = applyHighlightMaterials();
      syncDebugOverlay();
      return list;
    },
    isHighlightEnabled: () => highlightEnabled,
    getFrustumMetrics: () => {
      const nb = sceneHandles.getNeighborhoodStage();
      const budget = (window as unknown as { __HELIOS_FRAME_BUDGET__?: unknown }).__HELIOS_FRAME_BUDGET__ ?? null;
      return {
        viewMode: propsRef.current.viewMode,
        scaleMode: propsRef.current.scaleMode ?? 'true-1to1',
        trueScalePlanets: Boolean(propsRef.current.trueScalePlanets),
        selectedId: propsRef.current.selectedId,
        selectedStellarId: propsRef.current.selectedStellarId,
        camPos: [camera.position.x, camera.position.y, camera.position.z],
        targetPos: [controls.target.x, controls.target.y, controls.target.z],
        camDistOrigin: camera.position.length(),
        solarDistSun: scratchDiff.subVectors(camera.position, solarGroup.position).length(),
        focusDist: camera.position.distanceTo(controls.target),
        near: camera.near,
        far: camera.far,
        farNearRatio: camera.far / Math.max(1e-9, camera.near),
        minDistance: controls.minDistance,
        maxDistance: controls.maxDistance,
        showNbInSolar: Boolean(nb && nb.root.visible && propsRef.current.viewMode === 'solar'),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        points: renderer.info.render.points,
        lines: renderer.info.render.lines,
        programs: renderer.info.programs?.length ?? 0,
        frameBudget: budget,
      };
    },
    setCameraPose: (pos, target) => {
      transitionRef.current.active = false;
      camera.position.set(pos[0], pos[1], pos[2]);
      if (target) {
        controls.target.set(target[0], target[1], target[2]);
      }
      const prevDamp = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = prevDamp;
    },
    setCameraDistanceFromSun: (distUnits, dir = [0.38, 0.34, 0.86]) => {
      transitionRef.current.active = false;
      const v = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
      controls.target.copy(solarGroup.position);
      camera.position.copy(solarGroup.position).addScaledVector(v, distUnits);
      const prevDamp = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = prevDamp;
    },
    dispatchWheelZoom: (deltaY, steps = 1) => {
      for (let i = 0; i < steps; i++) {
        renderer.domElement.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY,
            deltaMode: 0,
            bubbles: true,
            cancelable: true,
          })
        );
      }
    },
    syncDebugOverlay,
    dispose: () => {
      restoreSavedMaterials();
      clearDebugDom();
      magentaMeshMat.dispose();
      magentaShellMat.dispose();
      magentaLineMat.dispose();
      magentaPointsMat.dispose();
      magentaSpriteMat.dispose();
    },
  };

  return api;
}
