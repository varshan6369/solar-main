/**
 * Layer 1 · Main-Thread Orchestrator for the 4-Layer High-Performance Engine Stack.
 *
 * Spawns:
 *   - Layer 2: Physics & World Web Worker (compiled `.wasm` Float64 kernel)
 *   - Layer 3: Render & Compute Web Worker (`OffscreenCanvas` WebGPU WGSL / WebGL2 GLSL)
 *   - Layer 4: SharedMemoryBridge (`SharedArrayBuffer` + Atomics or transferable ping-pong)
 */

import {
  createEngineBuffer,
  encodeLogDepth,
  MemoryTransportMode,
  REFERENCE_FRAME_LABELS,
  ReferenceFrameId,
} from './sharedMemoryBridge';
import type { RenderBackendKind } from './renderWorker';

export interface EngineTelemetrySnapshot {
  transportMode: MemoryTransportMode;
  crossOriginIsolated: boolean;
  wasmLoaded: boolean;
  wasmError: string | null;
  wasmMemBytes: number;
  physicsHz: number;
  bodyCount: number;
  collisionCount: number;
  referenceFrame: string;
  energyDriftRel: number;
  camDistAu: number;
  renderBackend: RenderBackendKind;
  computeActive: boolean;
  renderFps: number;
  particleCount: number;
  tick: number;
  logDepthSampleAt10m: number;
  logDepthSampleAt93Gly: number;
}

export interface EngineLabSession {
  setView(yaw: number, pitch: number, distUnits: number): void;
  setSimRate(rate: number): void;
  setPaused(paused: boolean): void;
  recenterWorld(dxMeters: number, dyMeters: number, dzMeters: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

const AU_M = 149_597_870_700;
const UNIVERSE_FAR_M = 9.3e10 * 9.4607304725808e15;

export function startFourLayerEngineLab(
  canvasEl: HTMLCanvasElement,
  onTelemetry: (snap: EngineTelemetrySnapshot) => void
): EngineLabSession | null {
  if (typeof Worker === 'undefined' || typeof canvasEl.transferControlToOffscreen !== 'function') {
    return null;
  }

  const offscreen = canvasEl.transferControlToOffscreen();
  const rect = canvasEl.getBoundingClientRect();
  const width = Math.max(240, Math.round(rect.width || 640));
  const height = Math.max(180, Math.round(rect.height || 360));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const { buffer, mode } = createEngineBuffer(true);
  const physicsWorker = new Worker(new URL('./physicsWorker.ts', import.meta.url), {
    type: 'module',
  });
  const renderWorker = new Worker(new URL('./renderWorker.ts', import.meta.url), {
    type: 'module',
  });

  const snapshot: EngineTelemetrySnapshot = {
    transportMode: mode,
    crossOriginIsolated: Boolean(globalThis.crossOriginIsolated),
    wasmLoaded: false,
    wasmError: null,
    wasmMemBytes: 0,
    physicsHz: 0,
    bodyCount: 0,
    collisionCount: 0,
    referenceFrame: 'heliocentric',
    energyDriftRel: 0,
    camDistAu: 4.98,
    renderBackend: 'unavailable',
    computeActive: false,
    renderFps: 0,
    particleCount: 0,
    tick: 0,
    logDepthSampleAt10m: encodeLogDepth(10, UNIVERSE_FAR_M),
    logDepthSampleAt93Gly: encodeLogDepth(UNIVERSE_FAR_M * 0.99, UNIVERSE_FAR_M),
  };

  let curYaw = 0.55;
  let curPitch = 0.42;
  let curDistUnits = 115;
  let curRate = 1;

  const emit = () => onTelemetry({ ...snapshot });

  physicsWorker.onmessage = (ev: MessageEvent<any>) => {
    const msg = ev.data;
    if (msg.type === 'ready') {
      snapshot.wasmLoaded = Boolean(msg.wasmLoaded);
      snapshot.wasmError = typeof msg.wasmError === 'string' ? msg.wasmError : null;
      snapshot.wasmMemBytes = Number(msg.wasmMemBytes || 0);
      snapshot.transportMode = msg.transportMode;
      snapshot.bodyCount = Number(msg.bodyCount || 0);
      emit();
    } else if (msg.type === 'telemetry') {
      snapshot.wasmLoaded = Boolean(msg.wasmLoaded);
      snapshot.wasmError = typeof msg.wasmError === 'string' ? msg.wasmError : null;
      snapshot.wasmMemBytes = Number(msg.wasmMemBytes || 0);
      snapshot.physicsHz = Number(msg.hz || 0);
      snapshot.tick = Number(msg.tick || 0);
      snapshot.bodyCount = Number(msg.bodyCount || 0);
      snapshot.collisionCount = Number(msg.collisionCount || 0);
      snapshot.referenceFrame =
        REFERENCE_FRAME_LABELS[msg.frameId as ReferenceFrameId] ?? 'heliocentric';
      snapshot.energyDriftRel = Number(msg.energyDriftRel || 0);
      snapshot.camDistAu = Number(msg.camDistAu || 0);
      emit();
    } else if (msg.type === 'frame-buffer' && msg.buffer instanceof ArrayBuffer) {
      // Zero-copy pointer relay to Layer 3 Render Worker when SAB is unavailable
      renderWorker.postMessage({ type: 'frame-buffer', buffer: msg.buffer }, [msg.buffer]);
    }
  };

  renderWorker.onmessage = (ev: MessageEvent<any>) => {
    const msg = ev.data;
    if (msg.type === 'ready') {
      snapshot.renderBackend = msg.backend;
      snapshot.computeActive = Boolean(msg.computeActive);
      snapshot.particleCount = Number(msg.particleCount || 0);
      emit();
    } else if (msg.type === 'render-telemetry') {
      snapshot.renderBackend = msg.backend;
      snapshot.computeActive = Boolean(msg.computeActive);
      snapshot.renderFps = Number(msg.fps || 0);
      snapshot.particleCount = Number(msg.particleCount || 0);
      emit();
    } else if (msg.type === 'recycle-buffer' && msg.buffer instanceof ArrayBuffer) {
      physicsWorker.postMessage({ type: 'recycle-buffer', buffer: msg.buffer }, [msg.buffer]);
    }
  };

  const base = import.meta.env.BASE_URL || '/';
  const wasmUrl = new URL(`${base}wasm/helios_physics.wasm`, window.location.origin).href;

  // Initialize Layer 2 (Wasm Physics Worker)
  if (mode === 'shared-array-buffer') {
    physicsWorker.postMessage({ type: 'init', buffer, mode, wasmUrl });
    renderWorker.postMessage(
      { type: 'init', canvas: offscreen, buffer, mode, width, height, dpr },
      [offscreen]
    );
  } else {
    const renderCopy = new ArrayBuffer(buffer.byteLength);
    physicsWorker.postMessage({ type: 'init', buffer, mode, wasmUrl }, [buffer as ArrayBuffer]);
    renderWorker.postMessage(
      { type: 'init', canvas: offscreen, buffer: renderCopy, mode, width, height, dpr },
      [offscreen, renderCopy]
    );
  }

  const pushCamera = () => {
    const camMeters = (curDistUnits / 18) * AU_M;
    physicsWorker.postMessage({
      type: 'camera',
      camX: Math.cos(curPitch) * Math.sin(curYaw) * camMeters,
      camY: Math.sin(curPitch) * camMeters,
      camZ: Math.cos(curPitch) * Math.cos(curYaw) * camMeters,
      metersPerUnit: AU_M / 18,
      simRate: curRate,
    });
    renderWorker.postMessage({ type: 'view', yaw: curYaw, pitch: curPitch, distUnits: curDistUnits });
  };

  return {
    setView(yaw, pitch, distUnits) {
      curYaw = yaw;
      curPitch = Math.max(-1.42, Math.min(1.42, pitch));
      curDistUnits = Math.max(22, Math.min(420, distUnits));
      pushCamera();
    },
    setSimRate(rate) {
      curRate = rate;
      pushCamera();
    },
    setPaused(paused) {
      physicsWorker.postMessage({ type: 'pause', paused });
    },
    recenterWorld(dxMeters, dyMeters, dzMeters) {
      physicsWorker.postMessage({ type: 'recenter', dx: dxMeters, dy: dyMeters, dz: dzMeters });
    },
    resize(nextW, nextH, nextDpr) {
      renderWorker.postMessage({ type: 'resize', width: nextW, height: nextH, dpr: nextDpr });
    },
    dispose() {
      physicsWorker.postMessage({ type: 'dispose' });
      renderWorker.postMessage({ type: 'dispose' });
    },
  };
}
