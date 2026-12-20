/**
 * Phase 3 Bridge: Connects the Main Solar System Simulation Loop to Layer 2
 * (Compiled WebAssembly Float64 N-Body + Floating-Origin Worker) and Layer 4
 * (SharedArrayBuffer + Atomics / Transferable Ping-Pong).
 *
 * Designed for zero per-frame allocations inside the 60+ FPS Three.js loop:
 * camera state is pushed throttled (~15 Hz), while the physics worker computes
 * continuous Float64 Verlet orbits & energy drift telemetry off the main thread.
 */

import {
  createEngineBuffer,
  MemoryTransportMode,
  REFERENCE_FRAME_LABELS,
  ReferenceFrameId,
} from '../engine/sharedMemoryBridge';

export interface SolarEngineTelemetry {
  wasmLoaded: boolean;
  wasmError: string | null;
  transportMode: MemoryTransportMode;
  physicsHz: number;
  bodyCount: number;
  collisionCount: number;
  referenceFrame: string;
  energyDriftRel: number;
  tick: number;
  recenterCount: number;
}

export interface SolarWasmBridgeHandle {
  syncCamera(params: {
    camXSunUnits: number;
    camYSunUnits: number;
    camZSunUnits: number;
    metersPerUnit: number;
    simRateDaysPerSec: number;
    paused: boolean;
  }): void;
  getTelemetry(): SolarEngineTelemetry;
  dispose(): void;
}

const AU_METERS = 149_597_870_700;
const UNITS_PER_AU_BASELINE = 18;
const SYNC_INTERVAL_MS = 64; // ~15 Hz upstream camera push

export function createSolarWasmBridge(): SolarWasmBridgeHandle | null {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  let physicsWorker: Worker;
  try {
    physicsWorker = new Worker(new URL('../engine/physicsWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return null;
  }

  const { buffer, mode } = createEngineBuffer(true);
  const telemetry: SolarEngineTelemetry = {
    wasmLoaded: false,
    wasmError: null,
    transportMode: mode,
    physicsHz: 0,
    bodyCount: 0,
    collisionCount: 0,
    referenceFrame: 'heliocentric',
    energyDriftRel: 0,
    tick: 0,
    recenterCount: 0,
  };

  let lastPushMs = 0;
  let lastPaused: boolean | null = null;
  let disposed = false;

  physicsWorker.onmessage = (ev: MessageEvent<any>) => {
    if (disposed) return;
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ready') {
      telemetry.wasmLoaded = Boolean(msg.wasmLoaded);
      telemetry.wasmError = typeof msg.wasmError === 'string' ? msg.wasmError : null;
      telemetry.transportMode = msg.transportMode ?? mode;
      telemetry.bodyCount = Number(msg.bodyCount || 0);
    } else if (msg.type === 'telemetry') {
      telemetry.wasmLoaded = Boolean(msg.wasmLoaded);
      telemetry.wasmError = typeof msg.wasmError === 'string' ? msg.wasmError : null;
      telemetry.physicsHz = Number(msg.hz || 0);
      telemetry.tick = Number(msg.tick || 0);
      telemetry.bodyCount = Number(msg.bodyCount || 0);
      telemetry.collisionCount = Number(msg.collisionCount || 0);
      telemetry.referenceFrame =
        REFERENCE_FRAME_LABELS[msg.frameId as ReferenceFrameId] ?? 'heliocentric';
      telemetry.energyDriftRel = Number(msg.energyDriftRel || 0);
    } else if (msg.type === 'frame-buffer' && msg.buffer instanceof ArrayBuffer) {
      // Immediately recycle ping-pong buffer when main viewport runs headless Layer 2+4 without Layer 3 canvas transfer
      physicsWorker.postMessage({ type: 'recycle-buffer', buffer: msg.buffer }, [msg.buffer]);
    }
  };

  const base = import.meta.env.BASE_URL || '/';
  const wasmUrl = new URL(`${base}wasm/helios_physics.wasm`, window.location.origin).href;

  if (mode === 'shared-array-buffer') {
    physicsWorker.postMessage({ type: 'init', buffer, mode, wasmUrl });
  } else {
    physicsWorker.postMessage({ type: 'init', buffer, mode, wasmUrl }, [buffer as ArrayBuffer]);
  }

  return {
    syncCamera({
      camXSunUnits,
      camYSunUnits,
      camZSunUnits,
      metersPerUnit,
      simRateDaysPerSec,
      paused,
    }) {
      if (disposed) return;
      if (lastPaused !== paused) {
        lastPaused = paused;
        physicsWorker.postMessage({ type: 'pause', paused });
      }
      const now = performance.now();
      if (now - lastPushMs < SYNC_INTERVAL_MS) return;
      lastPushMs = now;

      const unitToMeters =
        Number.isFinite(metersPerUnit) && metersPerUnit > 0
          ? metersPerUnit
          : AU_METERS / UNITS_PER_AU_BASELINE;
      const rateClamped = Number.isFinite(simRateDaysPerSec)
        ? Math.max(0.05, Math.min(20, Math.abs(simRateDaysPerSec)))
        : 1;

      physicsWorker.postMessage({
        type: 'camera',
        camX: (Number.isFinite(camXSunUnits) ? camXSunUnits : 0) * unitToMeters,
        camY: (Number.isFinite(camYSunUnits) ? camYSunUnits : 0) * unitToMeters,
        camZ: (Number.isFinite(camZSunUnits) ? camZSunUnits : 0) * unitToMeters,
        metersPerUnit: unitToMeters,
        simRate: rateClamped,
      });
    },
    getTelemetry() {
      return telemetry;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        physicsWorker.postMessage({ type: 'dispose' });
      } catch {
        physicsWorker.terminate();
      }
    },
  };
}
