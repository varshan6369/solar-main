import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Gauge, Layers, Pause, Play, X } from 'lucide-react';
import {
  EngineLabSession,
  EngineTelemetrySnapshot,
  startFourLayerEngineLab,
} from '../engine/engineBridgeClient';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface EngineLabModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Calibrated observatory sandbox running Helios's live 4-Layer High-Performance Engine:
 *   Layer 1: React + TypeScript Main UI Shell
 *   Layer 2: Compiled WebAssembly (.wasm) 64-bit Float64 N-body Worker
 *   Layer 3: OffscreenCanvas WebGPU (WGSL Compute) / WebGL2 Fallback Worker
 *   Layer 4: SharedArrayBuffer + Atomics Seqlock (or zero-copy Transferable Ping-Pong)
 */
export const EngineLabModal: React.FC<EngineLabModalProps> = ({ open, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<EngineLabSession | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw: 0.55,
    pitch: 0.42,
  });
  const distRef = useRef<number>(115);

  const [paused, setPaused] = useState(false);
  const [simRate, setSimRate] = useState(1);
  const [unavailable, setUnavailable] = useState(false);
  const [snap, setSnap] = useState<EngineTelemetrySnapshot | null>(null);

  useEffect(() => {
    if (!open) return;
    return registerEscapeHandler('engine-lab-modal', ESCAPE_PRIORITY.MODAL, () => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const session = startFourLayerEngineLab(canvas, (next) => {
      setSnap(next);
    });
    if (!session) {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    sessionRef.current = session;

    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        session.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, 2));
      }
    });
    ro.observe(canvas);

    return () => {
      ro.disconnect();
      session.dispose();
      sessionRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  const handleTogglePause = () => {
    setPaused((p) => {
      const next = !p;
      sessionRef.current?.setPaused(next);
      return next;
    });
  };

  const handleRate = (r: number) => {
    setSimRate(r);
    sessionRef.current?.setSimRate(r);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="4-Layer Web Engine Lab"
      data-testid="engine-lab-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-[min(96vw,960px)] rounded-2xl border border-white/[0.1] bg-[#0B0E17] text-slate-100 overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-white truncate">
              4-Layer Engine Stack
            </h2>
            <span className="hidden sm:inline text-[11px] text-slate-400 whitespace-nowrap">
              Wasm · OffscreenCanvas · WebGPU/WebGL2 · Zero-Copy Bridge
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Engine Lab"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px]">
          <div className="relative bg-[#05080E] min-h-[320px] lg:min-h-[420px]">
            {unavailable ? (
              <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-300">
                OffscreenCanvas Web Workers are not supported in this browser environment.
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                data-testid="engine-lab-canvas"
                className="w-full h-full block cursor-grab active:cursor-grabbing"
                onMouseDown={(e) => {
                  dragRef.current = {
                    active: true,
                    x: e.clientX,
                    y: e.clientY,
                    yaw: dragRef.current.yaw,
                    pitch: dragRef.current.pitch,
                  };
                }}
                onMouseMove={(e) => {
                  if (!dragRef.current.active) return;
                  const dx = e.clientX - dragRef.current.x;
                  const dy = e.clientY - dragRef.current.y;
                  dragRef.current.x = e.clientX;
                  dragRef.current.y = e.clientY;
                  dragRef.current.yaw += dx * 0.008;
                  dragRef.current.pitch = Math.max(-1.4, Math.min(1.4, dragRef.current.pitch + dy * 0.008));
                  sessionRef.current?.setView(dragRef.current.yaw, dragRef.current.pitch, distRef.current);
                }}
                onMouseUp={() => {
                  dragRef.current.active = false;
                }}
                onMouseLeave={() => {
                  dragRef.current.active = false;
                }}
                onWheel={(e) => {
                  distRef.current = Math.max(24, Math.min(400, distRef.current * (e.deltaY > 0 ? 1.1 : 0.91)));
                  sessionRef.current?.setView(dragRef.current.yaw, dragRef.current.pitch, distRef.current);
                }}
              />
            )}

            <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#07090E]/85 px-2.5 py-1.5 text-[11px]">
              <button
                type="button"
                onClick={handleTogglePause}
                className="inline-flex items-center gap-1 text-slate-200 hover:text-white cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/[0.08]"
              >
                {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                <span>{paused ? 'Resume' : 'Pause'}</span>
              </button>
              <span className="text-slate-600" aria-hidden="true">|</span>
              {[1, 5, 20].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => handleRate(r)}
                  className={`font-mono tabular-nums px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    simRate === r
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {r}×
                </button>
              ))}
            </div>
          </div>

          <aside className="border-t lg:border-t-0 lg:border-l border-white/[0.08] p-4 space-y-4 text-[11.5px] bg-[#07090E]">
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-medium">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                <span>Layer 2 · Physics &amp; World Worker</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono tabular-nums text-[11px]">
                <dt className="text-slate-500">Kernel</dt>
                <dd className={snap?.wasmLoaded ? 'text-emerald-300' : 'text-amber-300'}>
                  {snap?.wasmLoaded ? 'Wasm f64' : 'JS fallback'}
                </dd>
                <dt className="text-slate-500">Rate</dt>
                <dd className="text-slate-100">{snap ? `${snap.physicsHz.toFixed(1)} Hz` : '—'}</dd>
                <dt className="text-slate-500">Bodies / Hits</dt>
                <dd className="text-slate-100">
                  {snap ? `${snap.bodyCount} / ${snap.collisionCount}` : '—'}
                </dd>
                <dt className="text-slate-500">Origin Frame</dt>
                <dd className="text-cyan-200 truncate">{snap?.referenceFrame ?? '—'}</dd>
                <dt className="text-slate-500">Energy Drift</dt>
                <dd className="text-slate-100">
                  {snap ? snap.energyDriftRel.toExponential(1) : '—'}
                </dd>
              </dl>
              {snap?.wasmError && (
                <p className="text-[10px] text-amber-300/90 break-words">
                  Wasm note: {snap.wasmError}
                </p>
              )}
            </section>

            <section className="space-y-1.5 pt-3 border-t border-white/[0.08]">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-medium">
                <Gauge className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Layer 3 · Render &amp; Compute Worker</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono tabular-nums text-[11px]">
                <dt className="text-slate-500">Backend</dt>
                <dd className="text-slate-100">
                  {snap?.renderBackend === 'webgpu-wgsl'
                    ? 'WebGPU WGSL'
                    : snap?.renderBackend === 'webgl2-glsl'
                      ? 'WebGL2 GLSL'
                      : 'Initializing'}
                </dd>
                <dt className="text-slate-500">Compute</dt>
                <dd className={snap?.computeActive ? 'text-emerald-300' : 'text-slate-400'}>
                  {snap?.computeActive ? 'WGSL active' : 'CPU fallback'}
                </dd>
                <dt className="text-slate-500">Frame Rate</dt>
                <dd className="text-slate-100">{snap ? `${snap.renderFps.toFixed(0)} FPS` : '—'}</dd>
                <dt className="text-slate-500">Particles</dt>
                <dd className="text-slate-100">
                  {snap ? snap.particleCount.toLocaleString('en-US') : '—'}
                </dd>
              </dl>
            </section>

            <section className="space-y-1.5 pt-3 border-t border-white/[0.08]">
              <div className="text-slate-400 text-[11px] font-medium">
                Layer 4 · Shared Memory Bridge
              </div>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono tabular-nums text-[11px]">
                <dt className="text-slate-500">Transport</dt>
                <dd className={snap?.transportMode === 'shared-array-buffer' ? 'text-emerald-300' : 'text-amber-200'}>
                  {snap?.transportMode === 'shared-array-buffer' ? 'SAB + Atomics' : 'Ping-Pong AB'}
                </dd>
                <dt className="text-slate-500">Isolated</dt>
                <dd className="text-slate-100">{snap?.crossOriginIsolated ? 'Yes' : 'No (iframe)'}</dd>
                <dt className="text-slate-500">LogZ @ 10 m</dt>
                <dd className="text-slate-100">{snap ? snap.logDepthSampleAt10m.toFixed(4) : '—'}</dd>
                <dt className="text-slate-500">LogZ @ 93 Gly</dt>
                <dd className="text-slate-100">{snap ? snap.logDepthSampleAt93Gly.toFixed(4) : '—'}</dd>
              </dl>
              <p className="pt-1 text-[10.5px] leading-relaxed text-slate-400">
                Drag to orbit and scroll to zoom. Runs completely off the React UI thread using the compiled Wasm f64 kernel with a Rust C-ABI twin.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
};
