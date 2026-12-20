import * as THREE from 'three';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  EXOTIC_ORDER,
  isCometId,
  isExoticBodyId,
  isMoonId,
  isSpacecraftId,
  MOONS_BY_ID,
  PLANET_ORDER,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { auToSceneRadius, TRUE_AU_SCENE_UNITS } from '../astronomy/ephemeris';
import { getExoticHeroStageSpec } from '../astronomy/galactic';
import { REAL_GAS_CLOUDS } from '../astronomy/gasClouds';
import { NAKED_EYE_MAG_LIMIT, STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import {
  SOLAR_BRIDGE_FADE_END,
  SOLAR_BRIDGE_FADE_START,
  SOLAR_TO_NB_SCALE,
} from './solarSkyBridge';
import { EXTRAGALACTIC_CATALOG } from '../astronomy/extragalacticCatalog';
import { frameBudget } from './frameBudget';
import {
  computeLabelSafeArea,
  LabelCandidate,
  resolveLabelCollisions,
} from './labelCollision';
import {
  CanvasRuntimeProps,
  isDeepSpaceView,
  isExtragalacticView,
  SharedScratch,
  SolarSceneHandles,
  TON618_WORLD_POS,
  ViewMode,
  WarpState,
} from './solarTypes';

export interface LabelProjectorContext {
  sceneHandles: SolarSceneHandles;
  propsRef: { current: CanvasRuntimeProps };
  labelRefs: { current: Record<string, HTMLButtonElement | null> };
  stellarLabelRefs: { current: Record<string, HTMLButtonElement | null> };
  stellarBridgeLabelRefs: { current: Record<string, HTMLButtonElement | null> };
  gasCloudLabelRefs: { current: Record<string, HTMLSpanElement | null> };
  extragalacticLabelRefs?: { current: Record<string, HTMLButtonElement | null> };
  waypointLabelRef: { current: HTMLSpanElement | null };
  constellationLabelRefs: { current: Record<string, HTMLSpanElement | null> };
  scratch: SharedScratch;
}

export function createLabelProjector(ctx: LabelProjectorContext) {
  const {
    sceneHandles,
    propsRef,
    labelRefs,
    stellarLabelRefs,
    stellarBridgeLabelRefs,
    gasCloudLabelRefs,
    extragalacticLabelRefs,
    waypointLabelRef,
    constellationLabelRefs,
    scratch,
  } = ctx;
  const {
    container,
    camera,
    solarGroup,
    sun,
    planets,
    moonMap,
    comet,
    spacecraft,
    getMilkyWayStage,
    getNeighborhoodStage,
  } = sceneHandles;

  let cachedVw = container.clientWidth || window.innerWidth;
  let cachedVh = container.clientHeight || window.innerHeight;
  const resizeObs = new ResizeObserver(() => {
    cachedVw = container.clientWidth || window.innerWidth;
    cachedVh = container.clientHeight || window.innerHeight;
  });
  resizeObs.observe(container);

  const placedBoxesScratch: Array<{ x: number; y: number; hw: number; hh: number }> = [];
  const starCandidatesScratch: Array<{
    el: HTMLButtonElement;
    px: number;
    py: number;
    isPriority: boolean;
    rank: number;
  }> = [];
  let stellarHiddenClean = false;
  let bridgeHiddenClean = false;
  let constellationsHiddenClean = false;
  let extragalacticHiddenClean = false;

  function getBodyWorldPos(id: CelestialBodyId, out: THREE.Vector3): THREE.Vector3 {
    if (id === 'sagittarius-a') {
      return out.set(0, 0, 0);
    }
    if (id === 'ton618') {
      return out.copy(TON618_WORLD_POS);
    }
    if (id === 'solar-galactic') {
      const mw = getMilkyWayStage();
      return mw ? mw.milkyWay.solarSystemMarker.getWorldPosition(out) : out.set(0, 0, 0);
    }
    if (isExoticBodyId(id)) {
      if (propsRef.current.viewMode === id) {
        return out.copy(getExoticHeroStageSpec(id).stagePos);
      }
      const mw = getMilkyWayStage();
      return mw
        ? mw.exoticAssemblies[id].root.getWorldPosition(out)
        : out.copy(getExoticHeroStageSpec(id).stagePos);
    }
    if (id === 'sun') {
      return sun.root.getWorldPosition(out);
    }
    if (id === 'asteroid-belt') {
      const r =
        (propsRef.current.scaleMode ?? 'true-1to1') === 'true-1to1'
          ? 2.7 * TRUE_AU_SCENE_UNITS
          : auToSceneRadius(2.7);
      return out.set(r, 0, 0).add(solarGroup.position);
    }
    if (id === 'kuiper-belt') {
      const r =
        (propsRef.current.scaleMode ?? 'true-1to1') === 'true-1to1'
          ? 37.5 * TRUE_AU_SCENE_UNITS
          : auToSceneRadius(37.5);
      return out.set(r, 0, 0).add(solarGroup.position);
    }
    if (isMoonId(id)) {
      const m = moonMap.get(id);
      if (m) return m.mesh.getWorldPosition(out);
    }
    if (isSpacecraftId(id)) {
      const sc = spacecraft[id];
      if (sc?.root) return sc.root.getWorldPosition(out);
    }
    if (isCometId(id) && comet?.root) {
      return comet.root.getWorldPosition(out);
    }
    if (id in planets) {
      const pl = planets[id as keyof typeof planets];
      if (pl?.root) return pl.root.getWorldPosition(out);
    }
    return out.set(0, 0, 0);
  }

  function getRecommendedFocusDistance(id: CelestialBodyId): number {
    if (id === 'sagittarius-a') return 36;
    if (id === 'ton618') return 72;
    if (id === 'solar-galactic') return 22;
    if (isExoticBodyId(id)) {
      if (propsRef.current.viewMode === id) {
        return id === 'stephenson-218' ? 54 : 42;
      }
      return id === 'stephenson-218' ? 14 : 11.5;
    }
    if (id === 'asteroid-belt') return 14;
    if (id === 'kuiper-belt') return 26;
    if (isCometId(id)) return 6.4;
    if (isSpacecraftId(id)) return id === 'voyager1' ? 3.2 : 1.05;
    if (isMoonId(id)) {
      const m = moonMap.get(id);
      return Math.max(0.85, (m?.sceneRadius ?? 0.2) * 5.2);
    }
    const r = CELESTIAL_BODIES[id as keyof typeof CELESTIAL_BODIES]?.sceneRadius ?? 1.0;
    const ringBoost = id === 'saturn' ? 1.85 : id === 'uranus' ? 1.35 : 1.0;
    return Math.max(2.8, r * 4.3 * ringBoost);
  }

  const labelStyleCache = new WeakMap<
    HTMLElement,
    { visible: boolean; opacity: string; pe: string; x: number; y: number; centered: boolean }
  >();

  function setLabelHidden(el: HTMLElement | null | undefined, clearPointer = true) {
    if (!el) return;
    const prev = labelStyleCache.get(el);
    if (prev && !prev.visible) return;
    el.style.opacity = '0';
    el.setAttribute('aria-hidden', 'true');
    if (el instanceof HTMLButtonElement) el.tabIndex = -1;
    if (clearPointer) el.style.pointerEvents = 'none';
    if (prev) {
      prev.visible = false;
      prev.opacity = '0';
      if (clearPointer) prev.pe = 'none';
    } else {
      labelStyleCache.set(el, {
        visible: false,
        opacity: '0',
        pe: clearPointer ? 'none' : '',
        x: NaN,
        y: NaN,
        centered: false,
      });
    }
  }

  function setLabelShown(
    el: HTMLElement,
    px: number,
    py: number,
    opacity: string,
    pointerEvents: string | null,
    centered = false
  ) {
    const rx = Math.round(px * 2) * 0.5;
    const ry = Math.round(py * 2) * 0.5;
    const prev = labelStyleCache.get(el);
    if (!prev || !prev.visible || prev.x !== rx || prev.y !== ry || prev.centered !== centered) {
      el.style.transform = centered
        ? `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`
        : `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
    }
    if (!prev || !prev.visible) {
      el.removeAttribute('aria-hidden');
      if (el instanceof HTMLButtonElement) el.tabIndex = 0;
    }
    if (!prev || prev.opacity !== opacity) {
      el.style.opacity = opacity;
    }
    if (pointerEvents !== null && (!prev || prev.pe !== pointerEvents)) {
      el.style.pointerEvents = pointerEvents;
    }
    if (prev) {
      prev.visible = true;
      prev.opacity = opacity;
      if (pointerEvents !== null) prev.pe = pointerEvents;
      prev.x = rx;
      prev.y = ry;
      prev.centered = centered;
    } else {
      labelStyleCache.set(el, {
        visible: true,
        opacity,
        pe: pointerEvents ?? '',
        x: rx,
        y: ry,
        centered,
      });
    }
  }

  function projectLabel(
    key: string,
    worldPos: THREE.Vector3,
    yOffset: number,
    visible: boolean,
    emphasized: boolean,
    vw: number,
    vh: number
  ) {
    const el = labelRefs?.current?.[key];
    if (!el) return;
    if (!visible) {
      setLabelHidden(el, true);
      return;
    }
    scratch.vec.copy(worldPos);
    scratch.vec.y += yOffset;
    scratch.vec.project(camera);

    const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
    const px = (scratch.vec.x * 0.5 + 0.5) * vw;
    const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
    const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;

    if (inFront && inBounds) {
      setLabelShown(el, px, py, emphasized ? '1' : '0.86', 'auto', false);
    } else {
      setLabelHidden(el, true);
    }
  }

  function hideAllStellarBridgeLabels() {
    if (bridgeHiddenClean || !stellarBridgeLabelRefs?.current) return;
    bridgeHiddenClean = true;
    for (const entry of STELLAR_CATALOG) {
      if (entry.id === 'sol') continue;
      setLabelHidden(stellarBridgeLabelRefs.current[entry.id], true);
    }
  }

  function hideAllGasCloudLabels() {
    if (!gasCloudLabelRefs?.current) return;
    for (const cloud of REAL_GAS_CLOUDS) {
      setLabelHidden(gasCloudLabelRefs.current[cloud.id], false);
    }
  }

  function hideAllStellarLabels() {
    if (stellarHiddenClean) return;
    stellarHiddenClean = true;
    if (stellarLabelRefs?.current) {
      for (const entry of STELLAR_CATALOG) {
        setLabelHidden(stellarLabelRefs.current[entry.id], true);
      }
    }
    hideAllGasCloudLabels();
    setLabelHidden(waypointLabelRef?.current, false);
  }

  function hideAllExtragalacticLabels() {
    if (extragalacticHiddenClean || !extragalacticLabelRefs?.current) return;
    extragalacticHiddenClean = true;
    for (const entry of EXTRAGALACTIC_CATALOG) {
      setLabelHidden(extragalacticLabelRefs.current[entry.id], true);
    }
  }

  function projectAllLabels(
    curSelected: CelestialBodyId | null,
    hoveredId: CelestialBodyId | null,
    labelsVis: boolean,
    mode: ViewMode,
    constellOpacity: number,
    warpState: WarpState,
    hoveredStellarId: string | null = null,
    hoveredBridgeId: string | null = null,
    hoveredCloudId: string | null = null,
    hoveredExtragalacticId: string | null = null
  ) {
    const vw = cachedVw;
    const vh = cachedVh;

    const mwStage = getMilkyWayStage();
    const showConstellationLabels = mode === 'milkyway' && labelsVis && constellOpacity > 0.12 && mwStage !== null;
    if (mwStage && constellationLabelRefs?.current) {
      if (!showConstellationLabels) {
        if (!constellationsHiddenClean) {
          constellationsHiddenClean = true;
          for (const anchor of mwStage.constellations.labelAnchors) {
            setLabelHidden(constellationLabelRefs.current[anchor.id], false);
          }
        }
      } else {
        constellationsHiddenClean = false;
        for (const anchor of mwStage.constellations.labelAnchors) {
          const el = constellationLabelRefs.current[anchor.id];
          if (!el) continue;
          scratch.vec.copy(anchor.position).project(camera);
          const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
          const px = (scratch.vec.x * 0.5 + 0.5) * vw;
          const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
          const inBounds = px > 48 && px < vw - 48 && py > 58 && py < vh - 98;
          if (inFront && inBounds) {
            setLabelShown(el, px, py, (constellOpacity * 0.78).toFixed(2), null, true);
          } else {
            setLabelHidden(el, false);
          }
        }
      }
    }

    if (mode !== 'solar' || warpState.active) {
      hideAllStellarBridgeLabels();
    }

    if (isExtragalacticView(mode)) {
      hideAllStellarLabels();
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
      projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
      for (const eId of EXOTIC_ORDER) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      if (!extragalacticLabelRefs?.current) return;
      extragalacticHiddenClean = false;
      const curEg = propsRef.current.selectedExtragalacticId ?? null;
      const placed = placedBoxesScratch;
      placed.length = 0;
      const candidates = starCandidatesScratch;
      candidates.length = 0;

      for (const entry of EXTRAGALACTIC_CATALOG) {
        const el = extragalacticLabelRefs.current[entry.id];
        if (!el) continue;
        if (entry.tier !== mode || !labelsVis || warpState.active) {
          setLabelHidden(el, true);
          continue;
        }
        scratch.vec.set(entry.pos.x, entry.pos.y + entry.visualRadius * 1.15 + 1.2, entry.pos.z);
        const camDist = camera.position.distanceTo(scratch.vec);
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 32 && px < vw - 32 && py > 58 && py < vh - 88;
        if (!inFront || !inBounds) {
          setLabelHidden(el, true);
          continue;
        }
        const isSel = curEg === entry.id;
        const isHov = hoveredExtragalacticId === entry.id;
        const isHome =
          entry.id === 'lg-milky-way' ||
          entry.id === 'sc-local-group' ||
          entry.id === 'uni-laniakea' ||
          entry.id === 'lg-andromeda' ||
          entry.id === 'sc-great-attractor' ||
          entry.id === 'uni-cmb-horizon';
        const rank = isSel ? -4e6 : isHov ? -3e6 : isHome ? -1e6 + camDist : camDist;
        candidates.push({ el, px, py, isPriority: isSel || isHov, rank });
      }

      candidates.sort((a, b) => a.rank - b.rank);
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const cy = c.py - 11;
        let overlaps = false;
        for (let j = 0; j < placed.length; j++) {
          const b = placed[j];
          if (Math.abs(c.px - b.x) < 58 + b.hw && Math.abs(cy - b.y) < 14 + b.hh) {
            overlaps = true;
            break;
          }
        }
        if (!c.isPriority && overlaps) {
          setLabelHidden(c.el, true);
          continue;
        }
        placed.push({ x: c.px, y: cy, hw: 58, hh: 14 });
        setLabelShown(c.el, c.px, c.py, c.isPriority ? '1' : '0.88', 'auto', false);
      }
      return;
    }

    hideAllExtragalacticLabels();

    if (mode === 'neighborhood') {
      stellarHiddenClean = false;
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
      projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
      for (const eId of EXOTIC_ORDER) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      const nb = getNeighborhoodStage();
      const nbControls = propsRef.current.neighborhoodControls;
      const curStellar = propsRef.current.selectedStellarId;
      const showTier2 = nbControls.showLabels && (!warpState.active || warpState.progress > 0.72);

      // Collect projected candidates and suppress screen-space overlaps when zoomed far out
      const placedBoxes = placedBoxesScratch;
      placedBoxes.length = 0;
      const overlapsPlaced = (px: number, py: number, hw: number, hh: number): boolean => {
        for (let i = 0; i < placedBoxes.length; i++) {
          const b = placedBoxes[i];
          if (Math.abs(px - b.x) < hw + b.hw && Math.abs(py - b.y) < hh + b.hh) {
            return true;
          }
        }
        return false;
      };

      const starCandidates = starCandidatesScratch;
      starCandidates.length = 0;

      for (const entry of STELLAR_CATALOG) {
        const el = stellarLabelRefs.current[entry.id];
        if (!el) continue;
        const isSel = curStellar === entry.id;
        const isHov = hoveredStellarId === entry.id;
        const inRange = entry.distanceLy <= nbControls.labelRangeLy || isSel || isHov;
        if (!showTier2 || !inRange) {
          setLabelHidden(el, true);
          continue;
        }
        const asm = nb?.byId[entry.id];
        const yOff = (asm ? asm.baseVisualRadius : 0.2) * nbControls.starSize + 0.35;
        if (asm) {
          asm.root.getWorldPosition(scratch.vec);
        } else {
          scratch.vec.set(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);
        }
        const camDist = camera.position.distanceTo(scratch.vec);
        scratch.vec.y += yOff;
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
        if (!inFront || !inBounds) {
          setLabelHidden(el, true);
          continue;
        }
        const isPriority = isSel || isHov;
        const rank = isSel
          ? -3e6
          : isHov
            ? -2e6
            : entry.id === 'sol'
              ? -1e6 + camDist
              : camDist;
        starCandidates.push({ el, px, py, isPriority, rank });
      }

      starCandidates.sort((a, b) => a.rank - b.rank);
      const maxNonPriorityLabels = Math.max(4, frameBudget.knobs.labelCount);
      let nonPriorityShown = 0;
      for (let i = 0; i < starCandidates.length; i++) {
        const c = starCandidates[i];
        const cy = c.py - 11; // label is bottom-anchored (-100%)
        if (!c.isPriority && (nonPriorityShown >= maxNonPriorityLabels || overlapsPlaced(c.px, cy, 46, 13))) {
          setLabelHidden(c.el, true);
          continue;
        }
        if (!c.isPriority) nonPriorityShown++;
        placedBoxes.push({ x: c.px, y: cy, hw: 46, hh: 13 });
        setLabelShown(c.el, c.px, c.py, c.isPriority ? '1' : '0.88', 'auto', false);
      }

      const camDistWorld = camera.position.length();
      for (const cloud of REAL_GAS_CLOUDS) {
        const el = gasCloudLabelRefs.current[cloud.id];
        if (!el) continue;
        const isHov = hoveredCloudId === cloud.id;
        const showCloudLabel =
          showTier2 &&
          nbControls.showGasClouds &&
          (isHov || (cloud.distanceLy > 25 && cloud.distanceLy <= nbControls.labelRangeLy && camDistWorld > 25));
        if (!showCloudLabel) {
          setLabelHidden(el, false);
          continue;
        }
        const cAsm = nb?.gasClouds.byId[cloud.id];
        if (cAsm) {
          cAsm.root.getWorldPosition(scratch.vec);
        } else {
          scratch.vec.set(cloud.positionLy.x, cloud.positionLy.y, cloud.positionLy.z);
        }
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 32 && px < vw - 32 && py > 56 && py < vh - 98;
        if (inFront && inBounds && (isHov || !overlapsPlaced(px, py, 76, 14))) {
          placedBoxes.push({ x: px, y: py, hw: 76, hh: 14 });
          setLabelShown(el, px, py, isHov ? '0.96' : '0.68', null, true);
        } else {
          setLabelHidden(el, false);
        }
      }

      if (waypointLabelRef.current) {
        if (nb && nb.waypointGroup.visible && showTier2) {
          nb.waypointGroup.getWorldPosition(scratch.vec);
          scratch.vec.y += 1.05;
          scratch.vec.project(camera);
          const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
          const px = (scratch.vec.x * 0.5 + 0.5) * vw;
          const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
          const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
          if (inFront && inBounds) {
            setLabelShown(waypointLabelRef.current, px, py, '0.95', null, false);
          } else {
            setLabelHidden(waypointLabelRef.current, false);
          }
        } else {
          setLabelHidden(waypointLabelRef.current, false);
        }
      }
      return;
    }

    hideAllStellarLabels();

    if (isDeepSpaceView(mode)) {
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
      projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
      for (const eId of EXOTIC_ORDER) {
        if (eId !== mode) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);
      }
      if (mode !== 'ton618') projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      const activeTargetId: CelestialBodyId = mode;
      getBodyWorldPos(activeTargetId, scratch.vec2);
      const yOff = mode === 'ton618' ? 11 : mode === 'stephenson-218' ? 12 : 9;
      projectLabel(
        activeTargetId,
        scratch.vec2,
        yOff,
        labelsVis && (!warpState.active || warpState.progress > 0.72),
        curSelected === activeTargetId,
        vw,
        vh
      );
      return;
    }

    if (mode === 'milkyway') {
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);

      const isZen =
        typeof document !== 'undefined' && document.body.dataset.zenMode === 'true';
      const safeMw = computeLabelSafeArea({
        vw,
        vh,
        zenMode: isZen,
        hasLeftPanel: false,
        hasRightPanel: !isZen && curSelected !== null,
        bottomDockHeightPx: 108,
      });
      if (!isZen && curSelected !== null && vw >= 900) {
        safeMw.right = Math.max(safeMw.right, 392);
      }

      const mwEntries: Array<{ id: string; yOff: number; hw: number; baseRank: number }> = [
        { id: 'sagittarius-a', yOff: 3.2, hw: 74, baseRank: 10 },
        { id: 'solar-galactic', yOff: 4.4, hw: 112, baseRank: 20 },
        { id: 'ton618', yOff: 4.0, hw: 58, baseRank: 30 },
        ...EXOTIC_ORDER.map((eId, i) => ({
          id: eId,
          yOff: eId === 'stephenson-218' ? 3.5 : 3.0,
          hw: 64,
          baseRank: 40 + i,
        })),
      ];

      const mwCandidates: LabelCandidate[] = [];
      for (const item of mwEntries) {
        const el = labelRefs?.current?.[item.id];
        if (!el) continue;
        if (!labelsVis) {
          setLabelHidden(el, true);
          continue;
        }
        getBodyWorldPos(item.id as CelestialBodyId, scratch.vec2);
        if (item.id === 'ton618' && scratch.vec2.length() > 140) {
          scratch.vec2.normalize().multiplyScalar(118);
        }
        scratch.vec2.y += item.yOff;
        scratch.vec2.project(camera);
        if (scratch.vec2.z < -1 || scratch.vec2.z > 1) {
          setLabelHidden(el, true);
          continue;
        }
        const px = (scratch.vec2.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec2.y * 0.5 + 0.5) * vh;
        const isSel = curSelected === item.id;
        const isHov = hoveredId === item.id;
        mwCandidates.push({
          id: item.id,
          px,
          py,
          hw: item.hw,
          hh: 14,
          priority: isSel ? -1000 : isHov ? -500 : item.baseRank,
          pinned: isSel || isHov,
        });
      }

      const resolvedMw = resolveLabelCollisions(mwCandidates, vw, vh, safeMw, 16);
      for (let i = 0; i < resolvedMw.length; i++) {
        const r = resolvedMw[i];
        const el = labelRefs?.current?.[r.id];
        if (!el) continue;
        if (r.visible) {
          setLabelShown(el, r.px, r.py, r.opacity.toFixed(2), 'auto', false);
        } else {
          setLabelHidden(el, true);
        }
      }
      return;
    }

    projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
    projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
    projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);
    for (const eId of EXOTIC_ORDER) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);

    const camDistSun = scratch.target.subVectors(camera.position, solarGroup.position).length();
    const bridgeVis = THREE.MathUtils.smoothstep(
      camDistSun,
      SOLAR_BRIDGE_FADE_START,
      SOLAR_BRIDGE_FADE_END
    );
    const solarDetailAlpha = warpState.active ? 1.0 : 1.0 - bridgeVis;
    const showSolarDetails = labelsVis && solarDetailAlpha > 0.15;

    const autoMarkersActive =
      !propsRef.current.spaceship?.active && (propsRef.current.markerMode ?? 'auto') !== 'off';
    const isZenSolar =
      typeof document !== 'undefined' && document.body.dataset.zenMode === 'true';
    const solarSafe = computeLabelSafeArea({
      vw,
      vh,
      zenMode: isZenSolar,
      hasLeftPanel: false,
      hasRightPanel: !isZenSolar && curSelected !== null,
      bottomDockHeightPx: 98,
    });
    if (!isZenSolar && curSelected !== null && vw >= 900) {
      solarSafe.right = Math.max(solarSafe.right, 392);
    }
    const solarBodyCandidates: LabelCandidate[] = [];
    const SOLAR_PRIORITY: Partial<Record<CelestialBodyId, number>> = {
      sun: 1,
      earth: 5,
      jupiter: 6,
      saturn: 7,
      mars: 10,
      venus: 12,
      mercury: 14,
      uranus: 16,
      neptune: 18,
    };
    for (let i = 0; i < BODY_ORDER.length; i++) {
      const id = BODY_ORDER[i];
      const el = labelRefs?.current?.[id];
      if (!el) continue;
      const showThisLabel = autoMarkersActive
        ? false
        : id === 'sun'
          ? labelsVis
          : showSolarDetails;
      if (!showThisLabel) {
        setLabelHidden(el, true);
        continue;
      }
      getBodyWorldPos(id, scratch.vec2);
      const radius = CELESTIAL_BODIES[id].sceneRadius;
      scratch.vec2.y += id === 'sun' ? radius * solarDetailAlpha + 2.4 : radius + 0.85;
      scratch.vec2.project(camera);
      if (scratch.vec2.z < -1 || scratch.vec2.z > 1) {
        setLabelHidden(el, true);
        continue;
      }
      const px = (scratch.vec2.x * 0.5 + 0.5) * vw;
      const py = (-scratch.vec2.y * 0.5 + 0.5) * vh;
      const isSel = curSelected === id;
      const isHov = hoveredId === id;
      solarBodyCandidates.push({
        id,
        px,
        py,
        hw: 48,
        hh: 14,
        priority: isSel ? -1000 : isHov ? -500 : (SOLAR_PRIORITY[id] ?? 30 + i),
        pinned: isSel || isHov,
      });
    }
    if (solarBodyCandidates.length > 0) {
      const resolvedSolar = resolveLabelCollisions(solarBodyCandidates, vw, vh, solarSafe, 18);
      for (let i = 0; i < resolvedSolar.length; i++) {
        const r = resolvedSolar[i];
        const el = labelRefs?.current?.[r.id];
        if (!el) continue;
        if (r.visible) {
          setLabelShown(el, r.px, r.py, r.opacity.toFixed(2), 'auto', false);
        } else {
          setLabelHidden(el, true);
        }
      }
    }

    const illustrativeVis = Boolean(propsRef.current.showIllustrative);
    for (const cId of COMET_ORDER) {
      getBodyWorldPos(cId, scratch.vec2);
      projectLabel(
        cId,
        scratch.vec2,
        1.15,
        illustrativeVis && showSolarDetails,
        illustrativeVis && (curSelected === cId || hoveredId === cId),
        vw,
        vh
      );
    }

    for (const id of PLANET_ORDER) {
      const pPos = planets[id].root.getWorldPosition(scratch.vec2);
      const distToPlanet = camera.position.distanceTo(pPos);
      const showParentMoons =
        showSolarDetails &&
        (distToPlanet < 32 ||
          curSelected === id ||
          (curSelected !== null && isMoonId(curSelected) && MOONS_BY_ID[curSelected].parentId === id));
      for (const m of planets[id].moons) {
        m.mesh.getWorldPosition(scratch.target);
        projectLabel(
          m.id,
          scratch.target,
          m.sceneRadius + 0.35,
          showParentMoons,
          curSelected === m.id || hoveredId === m.id,
          vw,
          vh
        );
      }
    }

    for (const sId of SPACECRAFT_ORDER) {
      const sPos = spacecraft[sId].root.getWorldPosition(scratch.target);
      const distToCraft = camera.position.distanceTo(sPos);
      const showCraft =
        showSolarDetails &&
        (distToCraft < 36 ||
          curSelected === sId ||
          (sId === 'parker' && distToCraft < 75) ||
          (sId === 'voyager1' && distToCraft < 160));
      projectLabel(
        sId,
        sPos,
        sId === 'voyager1' ? 2.4 : sId === 'parker' ? 0.9 : 0.45,
        showCraft,
        curSelected === sId || hoveredId === sId,
        vw,
        vh
      );
    }

    const nb = getNeighborhoodStage();
    if (camDistSun < 340 || !labelsVis || bridgeVis <= 0.08 || warpState.active || !nb || !nb.root.visible) {
      hideAllStellarBridgeLabels();
    } else {
      bridgeHiddenClean = false;
      const nbControls = propsRef.current.neighborhoodControls;
      for (const entry of STELLAR_CATALOG) {
        if (entry.id === 'sol') continue;
        const el = stellarBridgeLabelRefs.current[entry.id];
        if (!el) continue;
        const asm = nb.byId[entry.id];
        if (
          !asm ||
          (camDistSun < 440 && entry.apparentMagFromSol > NAKED_EYE_MAG_LIMIT) ||
          entry.distanceLy > Math.min(80, nbControls.labelRangeLy)
        ) {
          setLabelHidden(el, true);
          continue;
        }
        asm.root.getWorldPosition(scratch.vec);
        scratch.vec.y += asm.baseVisualRadius * SOLAR_TO_NB_SCALE * nbControls.starSize * 0.45 + 14;
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
        if (inFront && inBounds) {
          setLabelShown(
            el,
            px,
            py,
            hoveredBridgeId === entry.id ? '1' : (bridgeVis * 0.9).toFixed(2),
            'auto',
            false
          );
        } else {
          setLabelHidden(el, true);
        }
      }
    }
  }

  return {
    getBodyWorldPos,
    getRecommendedFocusDistance,
    projectAllLabels,
    dispose: () => resizeObs.disconnect(),
  };
}
