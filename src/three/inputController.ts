import * as THREE from 'three';
import {
  CelestialBodyId,
  PLANET_ORDER,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { NAKED_EYE_MAG_LIMIT, STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { stellarAudio } from './stellarAudio';
import { computeBloomBufferSize, computeTargetPixelRatio } from './displayResolution';
import { frameBudget } from './frameBudget';
import {
  CanvasRuntimeProps,
  isExoticView,
  isExtragalacticView,
  SeamlessHandoffState,
  SharedScratch,
  SolarSceneHandles,
  TransitionState,
} from './solarTypes';

/** Allowlist of KeyboardEvent.code values tracked in keysDown for flight & camera movement. */
const FLIGHT_KEY_CODES = new Set<string>([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyZ',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'PageUp', 'PageDown',
  'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight',
  'Space',
]);

export interface InputControllerContext {
  sceneHandles: SolarSceneHandles;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  seamlessHandoffRef: { current: SeamlessHandoffState };
  hoveredLabelRef: { current: CelestialBodyId | null };
  hoveredStellarLabelRef: { current: string | null };
  hoveredBridgeLabelRef: { current: string | null };
  hoveredCloudLabelRef: { current: string | null };
  hoveredExtragalacticLabelRef?: { current: string | null };
  suppressLabelClickRef: { current: boolean };
  onHoveredBodyChange: (id: CelestialBodyId | null) => void;
  onHoveredStellarChange: (id: string | null) => void;
  onHoveredBridgeChange: (id: string | null) => void;
  onHoveredGasCloudChange: (id: string | null) => void;
  onHoveredExtragalacticChange?: (id: string | null) => void;
  onHoveredLocalBodyChange?: (
    info: { id: string; name: string; sub: string; accent: string } | null
  ) => void;
  scratch: SharedScratch;
}

export interface InputController {
  keysDown: Set<string>;
  freeVelocity: THREE.Vector3;
  raycaster: THREE.Raycaster;
  getFreeFlySpeed: () => number;
  setFreeFlySpeed: (speed: number) => void;
  getIsLookDragging: () => boolean;
  setIsLookDragging: (dragging: boolean) => void;
  getLookAngles: () => { yaw: number; pitch: number; targetYaw: number; targetPitch: number };
  setLookAngles: (yaw: number, pitch: number) => void;
  nudgeLookAngles: (dYaw: number, dPitch: number) => void;
  syncLookAnglesFromCamera: () => void;
  getPointerSteer: () => { x: number; y: number; active: boolean };
  resetPointerSteer: () => void;
  isPointerInsideCanvas: () => boolean;
  pollHover: (now: number) => CelestialBodyId | null;
  getHoveredStellarId: () => string | null;
  getHoveredBridgeId: () => string | null;
  getHoveredGasCloudId: () => string | null;
  getHoveredLocalBodyId: () => string | null;
  getHoveredExtragalacticId: () => string | null;
  consumeOrbitZoomLog: () => number;
  clearOrbitZoomLog: () => void;
  dispose: () => void;
}

export function createInputController(ctx: InputControllerContext): InputController {
  const {
    sceneHandles,
    propsRef,
    transitionRef,
    seamlessHandoffRef,
    hoveredLabelRef,
    hoveredStellarLabelRef,
    hoveredBridgeLabelRef,
    hoveredCloudLabelRef,
    hoveredExtragalacticLabelRef,
    suppressLabelClickRef,
    onHoveredBodyChange,
    onHoveredStellarChange,
    onHoveredBridgeChange,
    onHoveredGasCloudChange,
    onHoveredExtragalacticChange,
    onHoveredLocalBodyChange,
    scratch,
  } = ctx;

  const {
    container,
    viewportEl,
    canvas,
    camera,
    solarGroup,
    planets,
    planetInteractables,
    spacecraft,
    getMilkyWayStage,
    getTon618Stage,
    getNeighborhoodStage,
    getExtragalacticStage,
  } = sceneHandles;

  const keysDown = new Set<string>();
  let freeFlySpeed = 28;
  const freeVelocity = new THREE.Vector3();
  let isLookDragging = false;
  let lookYaw = 0;
  let lookPitch = -0.35;
  let targetLookYaw = 0;
  let targetLookPitch = -0.35;
  let prevPointerX = 0;
  let prevPointerY = 0;
  let pointerDownX = 0;
  let pointerDownY = 0;

  const syncLookAnglesFromCamera = () => {
    scratch.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    lookYaw = scratch.euler.y;
    lookPitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, scratch.euler.x));
    targetLookYaw = lookYaw;
    targetLookPitch = lookPitch;
  };
  syncLookAnglesFromCamera();

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    stellarAudio.unlock();
    const tgt = e.target;
    const isTextInput =
      (tgt instanceof HTMLInputElement &&
        tgt.type !== 'range' &&
        tgt.type !== 'button' &&
        tgt.type !== 'checkbox') ||
      tgt instanceof HTMLTextAreaElement ||
      tgt instanceof HTMLSelectElement;
    if (isTextInput) return;
    if (
      propsRef.current.cameraMode === 'free' &&
      (e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'PageUp' ||
        e.code === 'PageDown')
    ) {
      e.preventDefault();
      if (tgt instanceof HTMLInputElement && tgt.type === 'range') {
        tgt.blur();
      }
    }
    if (FLIGHT_KEY_CODES.has(e.code)) {
      keysDown.add(e.code);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keysDown.delete(e.code);
  };
  const onWindowBlur = () => {
    keysDown.clear();
    isLookDragging = false;
    pointerSteerActive = false;
    lastFreeHoverX = null;
    lastFreeHoverY = null;
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);

  const raycaster = new THREE.Raycaster();
  let rayHoveredId: CelestialBodyId | null = null;
  let rayHoveredStellarId: string | null = null;
  let rayHoveredBridgeId: string | null = null;
  let rayHoveredCloudId: string | null = null;
  let rayHoveredExtragalacticId: string | null = null;
  let rayHoveredLocalBody: { id: string; name: string; sub: string; accent: string } | null = null;
  let lastEmittedHover: CelestialBodyId | null = null;
  let lastEmittedStellarHover: string | null = null;
  let lastEmittedBridgeHover: string | null = null;
  let lastEmittedCloudHover: string | null = null;
  let lastEmittedExtragalacticHover: string | null = null;
  let lastEmittedLocalBodyId: string | null = null;
  let pointerInsideCanvas = false;
  let pointerSteerActive = false;
  let pointerSteerX = 0;
  let pointerSteerY = 0;
  let lastFreeHoverX: number | null = null;
  let lastFreeHoverY: number | null = null;
  let hoverDirty = false;
  let lastHoverCheck = 0;
  let pointerButtons = 0;
  let cachedCanvasW = canvas.clientWidth || container.clientWidth || window.innerWidth;
  let cachedCanvasH = canvas.clientHeight || container.clientHeight || window.innerHeight;
  const pickWorldScratch = new THREE.Vector3();
  const interactablesScratch: THREE.Object3D[] = [];
  const heroSingleScratch: THREE.Object3D[] = [];

  const updateRayMouse = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    scratch.rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    scratch.rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  /**
   * Projects visible catalog stars into viewport pixel space so distant stars (10–1000 ly)
   * remain effortlessly clickable and hovering/clicking never gets trapped by the current star's halo.
   */
  const pickStellarByScreenPos = (
    maxRadiusPx: number,
    excludeId: string | null,
    solarMagGate: boolean
  ): string | null => {
    const nb = getNeighborhoodStage();
    if (!nb || !nb.root.visible) return null;
    const w = cachedCanvasW;
    const h = cachedCanvasH;
    if (w <= 0 || h <= 0) return null;

    const mx = (scratch.rayMouse.x * 0.5 + 0.5) * w;
    const my = (-scratch.rayMouse.y * 0.5 + 0.5) * h;
    let bestId: string | null = null;
    let bestDistSq = maxRadiusPx * maxRadiusPx;

    for (const asm of nb.assemblies) {
      const id = asm.entry.id;
      if (excludeId && id === excludeId) continue;
      if (!asm.root.visible) continue;
      if (solarMagGate && asm.entry.apparentMagFromSol > NAKED_EYE_MAG_LIMIT) continue;

      asm.root.getWorldPosition(pickWorldScratch);
      pickWorldScratch.project(camera);
      if (pickWorldScratch.z < -1 || pickWorldScratch.z > 1) continue;

      const sx = (pickWorldScratch.x * 0.5 + 0.5) * w;
      const sy = (-pickWorldScratch.y * 0.5 + 0.5) * h;
      const dx = sx - mx;
      const dy = sy - my;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = id;
      }
    }
    return bestId;
  };

  function getActiveInteractables(): THREE.Object3D[] {
    const m = propsRef.current.viewMode;
    interactablesScratch.length = 0;
    if (m === 'neighborhood') {
      const nb = getNeighborhoodStage();
      if (!nb) return interactablesScratch;
      for (const obj of nb.localInteractables) {
        if (obj.visible) interactablesScratch.push(obj);
      }
      for (const obj of nb.interactables) interactablesScratch.push(obj);
      if (propsRef.current.neighborhoodControls.showGasClouds) {
        for (const obj of nb.gasCloudInteractables) interactablesScratch.push(obj);
      }
      return interactablesScratch;
    }
    if (m === 'milkyway') {
      const mw = getMilkyWayStage();
      return mw ? mw.milkyWayInteractables : interactablesScratch;
    }
    if (m === 'ton618') {
      const t6 = getTon618Stage();
      return t6 ? t6.ton618Interactables : interactablesScratch;
    }
    if (isExtragalacticView(m)) {
      const eg = getExtragalacticStage();
      return eg ? eg.interactablesByTier[m] : interactablesScratch;
    }
    if (isExoticView(m)) {
      const mw = getMilkyWayStage();
      if (!mw) return interactablesScratch;
      heroSingleScratch[0] = mw.exoticAssemblies[m].heroHitProxy;
      return heroSingleScratch;
    }
    for (const id of PLANET_ORDER) {
      const pPos = planets[id].root.getWorldPosition(scratch.vec);
      const camDist = camera.position.distanceTo(pPos);
      if (camDist < 42 || propsRef.current.selectedId === id) {
        for (const moon of planets[id].moons) {
          interactablesScratch.push(moon.hitProxy);
        }
      }
    }
    for (const sId of SPACECRAFT_ORDER) {
      const sPos = spacecraft[sId].root.getWorldPosition(scratch.vec);
      if (camera.position.distanceTo(sPos) < 48 || propsRef.current.selectedId === sId) {
        interactablesScratch.push(spacecraft[sId].hitProxy);
      }
    }
    const includeIllustrative = Boolean(propsRef.current.showIllustrative);
    for (const obj of planetInteractables) {
      if (!includeIllustrative && obj.userData?.bodyId === 'comet') continue;
      interactablesScratch.push(obj);
    }
    const nb = getNeighborhoodStage();
    const solarDist = camera.position.distanceTo(solarGroup.position);
    if (nb && nb.root.visible && solarDist >= 310) {
      for (const obj of nb.interactables) {
        const sid = obj.userData.stellarId as string | undefined;
        if (!sid || sid === 'sol') continue;
        const entry = STELLAR_CATALOG_BY_ID[sid];
        if (solarDist < 430 && (!entry || entry.apparentMagFromSol > NAKED_EYE_MAG_LIMIT)) continue;
        interactablesScratch.push(obj);
      }
    }
    return interactablesScratch;
  }

  const onPointerDown = (e: PointerEvent) => {
    stellarAudio.unlock();
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    prevPointerX = e.clientX;
    prevPointerY = e.clientY;
    pointerButtons = e.buttons;
    suppressLabelClickRef.current = false;
    if (e.target === canvas) {
      canvas.focus({ preventScroll: true });
      if (propsRef.current.cosmicTour?.playing) {
        propsRef.current.onUserInterruptTour?.();
      }
    }

    if (propsRef.current.cameraMode === 'free' && e.target === canvas) {
      const isShipDesktopLeftClick =
        Boolean(propsRef.current.spaceship?.active) &&
        e.button === 0 &&
        e.pointerType !== 'touch' &&
        !e.altKey;

      if (isShipDesktopLeftClick) {
        if (
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === 'function'
        ) {
          try {
            void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
          } catch {
            // Pointer lock may be unavailable in sandboxed iframes; unlocked 1:1 hover steering remains active
          }
        }
        transitionRef.current.active = false;
        lastFreeHoverX = e.clientX;
        lastFreeHoverY = e.clientY;
        canvas.style.cursor = 'crosshair';
      } else if (e.button === 0 || e.button === 2) {
        isLookDragging = true;
        transitionRef.current.active = false;
        syncLookAnglesFromCamera();
        canvas.style.cursor = 'crosshair';
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    pointerButtons = e.buttons;
    const isFreeMode = propsRef.current.cameraMode === 'free';

    if (document.pointerLockElement === canvas && isFreeMode) {
      pointerSteerActive = false;
      lastFreeHoverX = null;
      lastFreeHoverY = null;
      const mx = Math.max(-220, Math.min(220, e.movementX));
      const my = Math.max(-220, Math.min(220, e.movementY));
      if (Math.hypot(mx, my) > 1) {
        transitionRef.current.active = false;
      }
      targetLookYaw -= mx * 0.0026;
      targetLookPitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, targetLookPitch - my * 0.0026)
      );
      return;
    }

    if (isLookDragging && isFreeMode) {
      const dx = e.clientX - prevPointerX;
      const dy = e.clientY - prevPointerY;
      prevPointerX = e.clientX;
      prevPointerY = e.clientY;
      lastFreeHoverX = e.clientX;
      lastFreeHoverY = e.clientY;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 4) {
        suppressLabelClickRef.current = true;
      }
      targetLookYaw -= dx * 0.0038;
      targetLookPitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, targetLookPitch - dy * 0.0038)
      );
      return;
    }

    if (e.target !== canvas) {
      pointerInsideCanvas = false;
      pointerSteerActive = false;
      lastFreeHoverX = null;
      lastFreeHoverY = null;
      hoverDirty = false;
      rayHoveredId = null;
      return;
    }

    pointerInsideCanvas = true;
    updateRayMouse(e);

    if (isFreeMode && e.pointerType !== 'touch' && !e.altKey) {
      // Direct 1:1 game-style cursor mouselook: stops turning the instant the mouse stops
      if (lastFreeHoverX === null || lastFreeHoverY === null) {
        lastFreeHoverX = e.clientX;
        lastFreeHoverY = e.clientY;
      } else {
        const dx = e.clientX - lastFreeHoverX;
        const dy = e.clientY - lastFreeHoverY;
        lastFreeHoverX = e.clientX;
        lastFreeHoverY = e.clientY;
        if (Math.abs(dx) < 280 && Math.abs(dy) < 280) {
          if (Math.hypot(dx, dy) > 1) {
            transitionRef.current.active = false;
          }
          targetLookYaw -= dx * 0.0036;
          targetLookPitch = Math.max(
            -Math.PI * 0.48,
            Math.min(Math.PI * 0.48, targetLookPitch - dy * 0.0036)
          );
        }
      }
      // Track normalized position only for gentle outer screen-edge pan fallback
      pointerSteerX = scratch.rayMouse.x;
      pointerSteerY = scratch.rayMouse.y;
      pointerSteerActive = true;
    } else {
      lastFreeHoverX = null;
      lastFreeHoverY = null;
      pointerSteerActive = false;
    }
    hoverDirty = true;
  };

  const onPointerLeave = () => {
    pointerInsideCanvas = false;
    pointerSteerActive = false;
    lastFreeHoverX = null;
    lastFreeHoverY = null;
    hoverDirty = false;
    rayHoveredId = null;
    rayHoveredStellarId = null;
    rayHoveredBridgeId = null;
    rayHoveredCloudId = null;
    rayHoveredExtragalacticId = null;
    rayHoveredLocalBody = null;
  };

  const onPointerUp = (e: PointerEvent) => {
    pointerButtons = e.buttons;
    const wasDragging = isLookDragging;
    if (isLookDragging) {
      isLookDragging = false;
      canvas.style.cursor = propsRef.current.cameraMode === 'free' ? 'crosshair' : 'grab';
    }
    if (e.target !== canvas) return;
    if (wasDragging && e.button === 2) return;
    if (propsRef.current.spaceship?.active && document.pointerLockElement === canvas) return;

    const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (dist > 6) return;

    updateRayMouse(e);
    raycaster.setFromCamera(scratch.rayMouse, camera);
    const hits = raycaster.intersectObjects(getActiveInteractables(), false);

    if (propsRef.current.viewMode === 'neighborhood') {
      const curSelected = propsRef.current.selectedStellarId;
      const localHit = hits.find((h) => typeof h.object.userData.localBodyId === 'string');
      const otherStarId = pickStellarByScreenPos(28, curSelected, false);

      if (localHit) {
        const localId = localHit.object.userData.localBodyId as string;
        const parentId = localHit.object.userData.stellarId as string;
        if (!otherStarId || localId !== propsRef.current.selectedLocalBodyId) {
          propsRef.current.onSelectLocalBody(localId, parentId);
          return;
        }
      }

      const otherRayHit = hits.find(
        (h) =>
          typeof h.object.userData.stellarId === 'string' &&
          h.object.userData.stellarId !== curSelected
      );
      const targetOtherId =
        otherStarId ?? (otherRayHit?.object.userData.stellarId as string | undefined) ?? null;

      if (targetOtherId) {
        transitionRef.current = {
          active: true,
          targetId: null,
          stellarTargetId: targetOtherId,
          localBodyTargetId: null,
          toOverview: false,
          customPos: null,
          customTarget: null,
          protectUntil: performance.now() + 260,
        };
        propsRef.current.onSelectStellarId(targetOtherId);
        return;
      }

      const selfHit = hits.find((h) => typeof h.object.userData.stellarId === 'string');
      if (selfHit) {
        const sid = selfHit.object.userData.stellarId as string;
        transitionRef.current = {
          active: true,
          targetId: null,
          stellarTargetId: sid,
          localBodyTargetId: null,
          toOverview: false,
          customPos: null,
          customTarget: null,
          protectUntil: performance.now() + 260,
        };
        propsRef.current.onPickSkyStar?.(null);
        propsRef.current.onSelectStellarId(sid);
        return;
      }
      const skyStar = sceneHandles.starfield.pickStarByDirection(raycaster.ray.direction, 0.022);
      propsRef.current.onPickSkyStar?.(skyStar);
      return;
    }

    if (propsRef.current.viewMode === 'solar') {
      const solarDist = camera.position.distanceTo(solarGroup.position);
      const stellarRayHit = hits.find(
        (h) =>
          typeof h.object.userData.stellarId === 'string' &&
          h.object.userData.stellarId !== 'sol'
      );
      const stellarId =
        (stellarRayHit?.object.userData.stellarId as string | undefined) ??
        (solarDist >= 310 ? pickStellarByScreenPos(24, 'sol', solarDist < 430) : null);
      if (stellarId && stellarId !== 'sol') {
        scratch.delta.subVectors(camera.position, solarGroup.position);
        if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.4, 0.35, 0.85);
        scratch.delta.normalize();
        const dirVec = { x: scratch.delta.x, y: scratch.delta.y, z: scratch.delta.z };
        seamlessHandoffRef.current = {
          active: true,
          toStage: 'neighborhood',
          dirVec,
          targetStellarId: stellarId,
          preserveView: false,
        };
        propsRef.current.onSolarBridgeHandoff?.('neighborhood', dirVec, stellarId, false);
        return;
      }
    }

    if (isExtragalacticView(propsRef.current.viewMode)) {
      const egHit = hits.find((h) => typeof h.object.userData.extragalacticId === 'string');
      if (egHit) {
        const egId = egHit.object.userData.extragalacticId as string;
        transitionRef.current = {
          active: true,
          targetId: null,
          extragalacticTargetId: egId,
          toOverview: false,
          customPos: null,
          customTarget: null,
          protectUntil: performance.now() + 260,
        };
        propsRef.current.onSelectExtragalacticId?.(egId);
      }
      return;
    }

    if (hits.length > 0) {
      const hitId = hits[0].object.userData.bodyId as CelestialBodyId;
      if (hitId) {
        propsRef.current.onPickSkyStar?.(null);
        propsRef.current.onSelectBody(hitId);
        return;
      }
    }
    if (propsRef.current.viewMode === 'solar') {
      const skyStar = sceneHandles.starfield.pickStarByDirection(raycaster.ray.direction, 0.022);
      propsRef.current.onPickSkyStar?.(skyStar);
    }
  };

  let pendingOrbitWheelLog = 0;

  const onWheel = (e: WheelEvent) => {
    if (propsRef.current.cameraMode === 'free') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      freeFlySpeed = Math.max(0.5, Math.min(240, freeFlySpeed * factor));
      propsRef.current.onFlySpeedChange?.(freeFlySpeed);
      return;
    }

    // Intercept wheel zoom before OrbitControls to prevent 120Hz trackpad bursts & runaway exponential jumps
    e.preventDefault();
    e.stopImmediatePropagation();

    if (propsRef.current.cosmicTour?.playing) {
      propsRef.current.onUserInterruptTour?.();
    }

    // Cancel active non-protected or non-body camera fly-to transitions immediately when the user scrolls
    if (
      transitionRef.current.active &&
      (!transitionRef.current.targetId ||
        !transitionRef.current.protectUntil ||
        performance.now() > transitionRef.current.protectUntil)
    ) {
      transitionRef.current.active = false;
      transitionRef.current.toOverview = false;
      transitionRef.current.customPos = null;
      transitionRef.current.customTarget = null;
    }

    // Normalize across pixel (trackpad), line (mouse wheel), and page delta modes
    let deltaPx = e.deltaY;
    if (e.deltaMode === 1) deltaPx *= 18;
    else if (e.deltaMode === 2) deltaPx *= 120;
    if (!Number.isFinite(deltaPx) || Math.abs(deltaPx) < 0.01) return;

    const clampedPx = Math.max(-135, Math.min(135, deltaPx));
    const zoomScale = e.ctrlKey ? 0.0042 : 0.00145; // Support trackpad pinch (ctrlKey + wheel)
    pendingOrbitWheelLog = Math.max(
      -0.48,
      Math.min(0.48, pendingOrbitWheelLog + clampedPx * zoomScale)
    );
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  const onPointerLockChange = () => {
    lastFreeHoverX = null;
    lastFreeHoverY = null;
    pointerSteerActive = false;
  };

  canvas.style.cursor = 'grab';
  viewportEl.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerleave', onPointerLeave);
  viewportEl.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  viewportEl.addEventListener('wheel', onWheel, { passive: false, capture: true });

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    cachedCanvasW = w;
    cachedCanvasH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const curOverride = propsRef.current.qualityOverride ?? 'auto';
    const effectiveTier =
      curOverride !== 'auto'
        ? curOverride
        : frameBudget.qualityTier;
    const curResPreset = propsRef.current.resolutionPreset ?? 'auto';
    const explicitFourK = curResPreset === '4k' && sceneHandles.fourKSupport.supported;
    const appliedTier =
      curOverride !== 'auto'
        ? curOverride
        : explicitFourK
          ? 'high'
          : effectiveTier;
    const appliedScale =
      curOverride !== 'auto' || explicitFourK
        ? undefined
        : frameBudget.renderScale;
    const targetPr = computeTargetPixelRatio({
      cssWidth: w,
      cssHeight: h,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl: sceneHandles.isSoftwareGl,
      gpuTier: appliedTier,
      renderScale: appliedScale,
      maxRenderDim: sceneHandles.maxRenderDim,
      resolutionPreset: curResPreset,
      systemSpecs: sceneHandles.systemSpecs,
    });
    sceneHandles.renderer.setPixelRatio(targetPr);
    sceneHandles.renderer.setSize(w, h, false);
    if (sceneHandles.composer) {
      sceneHandles.composer.setPixelRatio(targetPr);
      sceneHandles.composer.setSize(w, h);
    }
    if (sceneHandles.bloomPass) {
      const bloomSize = computeBloomBufferSize(w, h, targetPr, appliedTier);
      sceneHandles.bloomPass.setSize(bloomSize.width, bloomSize.height);
    }
    if (propsRef.current.onResolutionStatus) {
      const drawBuf = new THREE.Vector2();
      sceneHandles.renderer.getDrawingBufferSize(drawBuf);
      propsRef.current.onResolutionStatus({
        width: drawBuf.x,
        height: drawBuf.y,
        pixelRatio: sceneHandles.renderer.getPixelRatio(),
        preset: curResPreset,
      });
    }
  };
  let resizeRafId = 0;
  const resizeObs = new ResizeObserver(() => {
    if (resizeRafId) return;
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = 0;
      handleResize();
    });
  });
  resizeObs.observe(container);

  const pollHover = (now: number): CelestialBodyId | null => {
    const isNeighborhood = propsRef.current.viewMode === 'neighborhood';
    const isSolar = propsRef.current.viewMode === 'solar';
    const isExtragalactic = isExtragalacticView(propsRef.current.viewMode);
    if (pointerInsideCanvas && !isLookDragging && pointerButtons === 0 && (hoverDirty || now - lastHoverCheck >= 95)) {
      hoverDirty = false;
      lastHoverCheck = now;
      raycaster.setFromCamera(scratch.rayMouse, camera);
      const hits = raycaster.intersectObjects(getActiveInteractables(), false);
      if (isExtragalactic) {
        rayHoveredId = null;
        rayHoveredStellarId = null;
        rayHoveredBridgeId = null;
        rayHoveredCloudId = null;
        rayHoveredLocalBody = null;
        const egHit = hits.find((h) => typeof h.object.userData.extragalacticId === 'string');
        rayHoveredExtragalacticId = (egHit?.object.userData.extragalacticId as string | undefined) ?? null;
      } else if (isNeighborhood) {
        rayHoveredExtragalacticId = null;
        rayHoveredId = null;
        rayHoveredBridgeId = null;
        const curSelected = propsRef.current.selectedStellarId;
        const localHit = hits.find((h) => typeof h.object.userData.localBodyId === 'string');
        const otherScreenStar = pickStellarByScreenPos(26, curSelected, false);
        const otherRayHit = hits.find(
          (h) =>
            typeof h.object.userData.stellarId === 'string' &&
            h.object.userData.stellarId !== curSelected
        );
        const anyStellarHit = hits.find((h) => typeof h.object.userData.stellarId === 'string');
        const cloudHit = hits.find((h) => typeof h.object.userData.gasCloudId === 'string');
        if (localHit && (!otherScreenStar || localHit.object.userData.localBodyId !== propsRef.current.selectedLocalBodyId)) {
          const ud = localHit.object.userData;
          rayHoveredLocalBody = {
            id: ud.localBodyId as string,
            name: (ud.localBodyName as string) || (ud.localBodyId as string),
            sub: (ud.localBodyClass as string) || 'Cluster Member',
            accent: (ud.localBodyAccent as string) || '#2DD4BF',
          };
          rayHoveredStellarId = null;
          rayHoveredCloudId = null;
        } else {
          rayHoveredLocalBody = null;
          const resolvedStar =
            otherScreenStar ??
            (otherRayHit?.object.userData.stellarId as string | undefined) ??
            (anyStellarHit?.object.userData.stellarId as string | undefined) ??
            null;
          rayHoveredStellarId = resolvedStar;
          rayHoveredCloudId = !resolvedStar && cloudHit ? (cloudHit.object.userData.gasCloudId as string) : null;
        }
      } else {
        rayHoveredExtragalacticId = null;
        rayHoveredStellarId = null;
        rayHoveredCloudId = null;
        rayHoveredLocalBody = null;
        const firstHit = hits[0]?.object;
        const bridgeId = firstHit?.userData.stellarId as string | undefined;
        const solarDist = isSolar ? camera.position.distanceTo(solarGroup.position) : 0;
        const screenBridgeId =
          isSolar && solarDist >= 310 ? pickStellarByScreenPos(24, 'sol', solarDist < 430) : null;
        if (isSolar && ((bridgeId && bridgeId !== 'sol') || screenBridgeId)) {
          rayHoveredBridgeId = (bridgeId && bridgeId !== 'sol' ? bridgeId : screenBridgeId) ?? null;
          rayHoveredId = null;
        } else {
          rayHoveredBridgeId = null;
          rayHoveredId = (firstHit?.userData.bodyId as CelestialBodyId) ?? null;
        }
      }
    } else if (!pointerInsideCanvas) {
      rayHoveredId = null;
      rayHoveredStellarId = null;
      rayHoveredBridgeId = null;
      rayHoveredCloudId = null;
      rayHoveredExtragalacticId = null;
      rayHoveredLocalBody = null;
    }

    const hoveredId = isNeighborhood || isExtragalactic ? null : (hoveredLabelRef.current ?? rayHoveredId);
    if (hoveredId !== lastEmittedHover) {
      lastEmittedHover = hoveredId;
      onHoveredBodyChange(hoveredId);
    }

    const hoveredStellarId = isNeighborhood ? (hoveredStellarLabelRef.current ?? rayHoveredStellarId) : null;
    if (hoveredStellarId !== lastEmittedStellarHover) {
      lastEmittedStellarHover = hoveredStellarId;
      onHoveredStellarChange(hoveredStellarId);
    }

    const hoveredBridgeId = isSolar ? (hoveredBridgeLabelRef.current ?? rayHoveredBridgeId) : null;
    if (hoveredBridgeId !== lastEmittedBridgeHover) {
      lastEmittedBridgeHover = hoveredBridgeId;
      onHoveredBridgeChange(hoveredBridgeId);
    }

    const hoveredCloudId = isNeighborhood ? (hoveredCloudLabelRef.current ?? rayHoveredCloudId) : null;
    if (hoveredCloudId !== lastEmittedCloudHover) {
      lastEmittedCloudHover = hoveredCloudId;
      onHoveredGasCloudChange(hoveredCloudId);
    }

    const hoveredExtragalacticId = isExtragalactic
      ? (hoveredExtragalacticLabelRef?.current ?? rayHoveredExtragalacticId)
      : null;
    if (hoveredExtragalacticId !== lastEmittedExtragalacticHover) {
      lastEmittedExtragalacticHover = hoveredExtragalacticId;
      onHoveredExtragalacticChange?.(hoveredExtragalacticId);
    }

    const curLocalId = isNeighborhood ? (rayHoveredLocalBody?.id ?? null) : null;
    if (curLocalId !== lastEmittedLocalBodyId) {
      lastEmittedLocalBodyId = curLocalId;
      onHoveredLocalBodyChange?.(isNeighborhood ? rayHoveredLocalBody : null);
    }

    if (!isLookDragging) {
      canvas.style.cursor = (hoveredId || hoveredStellarId || hoveredBridgeId || hoveredCloudId || hoveredExtragalacticId || curLocalId)
        ? 'pointer'
        : propsRef.current.cameraMode === 'free'
          ? 'crosshair'
          : 'grab';
    }
    return hoveredId;
  };

  const dispose = () => {
    resizeObs.disconnect();
    if (resizeRafId) {
      cancelAnimationFrame(resizeRafId);
      resizeRafId = 0;
    }
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    viewportEl.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    viewportEl.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointerlockchange', onPointerLockChange);
    viewportEl.removeEventListener('wheel', onWheel, true);
  };

  return {
    keysDown,
    freeVelocity,
    raycaster,
    getFreeFlySpeed: () => freeFlySpeed,
    setFreeFlySpeed: (speed: number) => {
      freeFlySpeed = speed;
    },
    getIsLookDragging: () => isLookDragging,
    setIsLookDragging: (dragging: boolean) => {
      isLookDragging = dragging;
    },
    getLookAngles: () => ({
      yaw: lookYaw,
      pitch: lookPitch,
      targetYaw: targetLookYaw,
      targetPitch: targetLookPitch,
    }),
    setLookAngles: (yaw: number, pitch: number) => {
      lookYaw = yaw;
      lookPitch = pitch;
    },
    nudgeLookAngles: (dYaw: number, dPitch: number) => {
      targetLookYaw += dYaw;
      targetLookPitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, targetLookPitch + dPitch)
      );
    },
    syncLookAnglesFromCamera,
    getPointerSteer: () => ({
      x: pointerSteerX,
      y: pointerSteerY,
      active: pointerSteerActive && pointerInsideCanvas,
    }),
    resetPointerSteer: () => {
      pointerSteerActive = false;
      pointerSteerX = 0;
      pointerSteerY = 0;
      lastFreeHoverX = null;
      lastFreeHoverY = null;
    },
    isPointerInsideCanvas: () => pointerInsideCanvas,
    pollHover,
    getHoveredStellarId: () =>
      propsRef.current.viewMode === 'neighborhood'
        ? (hoveredStellarLabelRef.current ?? rayHoveredStellarId)
        : null,
    getHoveredBridgeId: () =>
      propsRef.current.viewMode === 'solar'
        ? (hoveredBridgeLabelRef.current ?? rayHoveredBridgeId)
        : null,
    getHoveredGasCloudId: () =>
      propsRef.current.viewMode === 'neighborhood'
        ? (hoveredCloudLabelRef.current ?? rayHoveredCloudId)
        : null,
    getHoveredLocalBodyId: () =>
      propsRef.current.viewMode === 'neighborhood' ? (rayHoveredLocalBody?.id ?? null) : null,
    getHoveredExtragalacticId: () =>
      isExtragalacticView(propsRef.current.viewMode)
        ? (hoveredExtragalacticLabelRef?.current ?? rayHoveredExtragalacticId)
        : null,
    consumeOrbitZoomLog: () => {
      const v = pendingOrbitWheelLog;
      pendingOrbitWheelLog = 0;
      return v;
    },
    clearOrbitZoomLog: () => {
      pendingOrbitWheelLog = 0;
    },
    dispose,
  };
}
