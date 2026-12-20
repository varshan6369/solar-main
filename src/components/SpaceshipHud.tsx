import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Map as MapIcon,
  OctagonX,
  Play,
  Rocket,
  X,
  Zap,
} from 'lucide-react';
import type { ViewMode } from '../three/solarTypes';
import {
  SHIP_CAMERA_VIEWS,
  SHIP_HULL_CATALOG,
  ShipCameraView,
  ShipHullId,
  SpaceshipControlState,
  SpaceshipTelemetry,
  UNIVERSE_TIERS,
} from '../three/playerSpaceship';
import { FlightDeckHud } from './FlightDeckHud';

interface SpaceshipHudProps {
  state: SpaceshipControlState;
  telemetry: SpaceshipTelemetry;
  viewMode: ViewMode;
  onChangeHull: (hull: ShipHullId) => void;
  onChangeView: (view: ShipCameraView) => void;
  onChangeThrottle: (throttle: number) => void;
  onToggleCruise: () => void;
  onSetBoosting: (boosting: boolean) => void;
  onBrake: () => void;
  onWarpToTier: (tier: ViewMode) => void;
  onExitShip: () => void;
}

export const SpaceshipHud: React.FC<SpaceshipHudProps> = ({
  state,
  telemetry,
  viewMode,
  onChangeHull,
  onChangeView,
  onChangeThrottle,
  onToggleCruise,
  onSetBoosting,
  onBrake,
  onWarpToTier,
  onExitShip,
}) => {
  const [warpMenuOpen, setWarpMenuOpen] = useState(false);
  const [fleetMenuOpen, setFleetMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [flightDeckOpen, setFlightDeckOpen] = useState(true);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [pointerLockNote, setPointerLockNote] = useState<string | null>(null);
  const lockNoteTimerRef = useRef<number | null>(null);
  const isCockpit = state.view === 'cockpit';
  const activeViewMeta =
    SHIP_CAMERA_VIEWS.find((v) => v.id === state.view) ?? SHIP_CAMERA_VIEWS[0];
  const roll = Number.isFinite(telemetry.rollDeg) ? telemetry.rollDeg : 0;
  const throttlePct = Math.round(state.throttle * 100);
  const activeHull =
    SHIP_HULL_CATALOG.find((h) => h.id === state.hull) ?? SHIP_HULL_CATALOG[0];

  const relBeta = telemetry.relBeta ?? 0;

  // Lightweight zero-rerender DOM ref for a subtle center velocity pip that follows mouse deltas and springs back to center
  const pipRef = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    let lastX: number | null = null;
    let lastY: number | null = null;
    let resetTimer: number | null = null;

    const resetPip = () => {
      lastX = null;
      lastY = null;
      if (pipRef.current) {
        pipRef.current.setAttribute('cx', '60');
        pipRef.current.setAttribute('cy', '60');
      }
    };

    const onMove = (e: PointerEvent) => {
      const pip = pipRef.current;
      if (!pip) return;
      const locked = Boolean(document.pointerLockElement);
      const isCanvas = e.target instanceof HTMLCanvasElement;
      if ((!locked && !isCanvas) || e.pointerType === 'touch' || e.altKey) {
        resetPip();
        return;
      }
      let dx = 0;
      let dy = 0;
      if (locked) {
        dx = Math.max(-180, Math.min(180, e.movementX));
        dy = Math.max(-180, Math.min(180, e.movementY));
      } else {
        if (lastX === null || lastY === null) {
          lastX = e.clientX;
          lastY = e.clientY;
          return;
        }
        dx = e.clientX - lastX;
        dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (Math.abs(dx) >= 260 || Math.abs(dy) >= 260) {
          resetPip();
          return;
        }
      }
      const ox = Math.max(-16, Math.min(16, dx * 0.45));
      const oy = Math.max(-16, Math.min(16, dy * 0.45));
      pip.setAttribute('cx', (60 + ox).toFixed(1));
      pip.setAttribute('cy', (60 + oy).toFixed(1));
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        if (pipRef.current) {
          pipRef.current.setAttribute('cx', '60');
          pipRef.current.setAttribute('cy', '60');
        }
      }, 85);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', resetPip);
    document.addEventListener('mouseleave', resetPip);

    const showLockNote = (msg: string) => {
      setPointerLockNote(msg);
      if (lockNoteTimerRef.current !== null) window.clearTimeout(lockNoteTimerRef.current);
      lockNoteTimerRef.current = window.setTimeout(() => {
        setPointerLockNote(null);
      }, 4200);
    };

    const toggleLock = () => {
      try {
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
          return;
        }
        const canvas = document.querySelector<HTMLCanvasElement>(
          'canvas[data-testid="solar-system-canvas"]'
        );
        if (!canvas || typeof canvas.requestPointerLock !== 'function') {
          showLockNote('360° cursor lock unsupported here — move cursor freely to steer.');
          return;
        }
        void Promise.resolve(canvas.requestPointerLock()).catch(() => {
          showLockNote('Cursor lock blocked by browser/frame — free-cursor steering active.');
        });
      } catch {
        showLockNote('Cursor lock blocked by browser/frame — free-cursor steering active.');
      }
    };
    const onLockChange = () => {
      const locked = Boolean(document.pointerLockElement);
      setPointerLocked(locked);
      if (locked) setPointerLockNote(null);
      resetPip();
    };
    const onLockError = () => {
      showLockNote('Cursor lock unavailable — free-cursor steering remains active.');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tgt = e.target;
      if (tgt instanceof HTMLInputElement || tgt instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyL') {
        e.preventDefault();
        toggleLock();
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        const idx = SHIP_CAMERA_VIEWS.findIndex((v) => v.id === state.view);
        const next = SHIP_CAMERA_VIEWS[(idx + 1) % SHIP_CAMERA_VIEWS.length];
        onChangeView(next.id);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        setFlightDeckOpen((v) => !v);
      }
    };
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('pointerlockerror', onLockError);
    window.addEventListener('keydown', onKey);
    return () => {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      if (lockNoteTimerRef.current !== null) window.clearTimeout(lockNoteTimerRef.current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', resetPip);
      document.removeEventListener('mouseleave', resetPip);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerlockerror', onLockError);
      window.removeEventListener('keydown', onKey);
      if (document.pointerLockElement) {
        try {
          document.exitPointerLock?.();
        } catch {
          // Ignore unlock failure on unmount
        }
      }
    };
  }, []);

  const handleTogglePointerLock = () => {
    const showNote = (msg: string) => {
      setPointerLockNote(msg);
      if (lockNoteTimerRef.current !== null) window.clearTimeout(lockNoteTimerRef.current);
      lockNoteTimerRef.current = window.setTimeout(() => {
        setPointerLockNote(null);
      }, 4200);
    };
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
        return;
      }
      const canvas = document.querySelector<HTMLCanvasElement>(
        'canvas[data-testid="solar-system-canvas"]'
      );
      if (!canvas || typeof canvas.requestPointerLock !== 'function') {
        showNote('360° cursor lock unsupported here — move cursor freely to steer.');
        return;
      }
      void Promise.resolve(canvas.requestPointerLock()).catch(() => {
        showNote('Cursor lock blocked by browser/frame — free-cursor steering active.');
      });
    } catch {
      showNote('Cursor lock blocked by browser/frame — free-cursor steering active.');
    }
  };

  return (
    <div
      data-testid="spaceship-hud"
      className="pointer-events-none fixed inset-0 z-30 select-none"
    >
      {/* Toggleable Precision Flight Deck Avionics Overlay */}
      <FlightDeckHud
        telemetry={telemetry}
        visible={flightDeckOpen}
        hideTelemetry={fleetMenuOpen || viewMenuOpen}
      />

      {/* First-Person Cockpit Canopy Struts (Cockpit view only) */}
      {isCockpit && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="none"
            className="w-full h-full opacity-55"
          >
            <path d="M0,0 L270,185 L210,900 L0,900 Z" fill="#030712" fillOpacity="0.34" />
            <path d="M1440,0 L1170,185 L1230,900 L1440,900 Z" fill="#030712" fillOpacity="0.34" />
            <line x1="0" y1="0" x2="270" y2="185" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="2" />
            <line x1="270" y1="185" x2="210" y2="900" stroke="#38bdf8" strokeOpacity="0.16" strokeWidth="2" />
            <line x1="1440" y1="0" x2="1170" y2="185" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="2" />
            <line x1="1170" y1="185" x2="1230" y2="900" stroke="#38bdf8" strokeOpacity="0.16" strokeWidth="2" />
          </svg>
        </div>
      )}

      {/* Subtle Aerospace Cockpit Canopy Frame (Cockpit View only) */}
      {isCockpit && (
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 720"
          preserveAspectRatio="none"
          className="pointer-events-none fixed inset-0 w-full h-full opacity-55"
        >
          <path
            d="M0,720 L165,120 L215,0 L250,0 L198,132 L68,720 Z"
            fill="#070d18"
            stroke="#38bdf8"
            strokeOpacity="0.22"
            strokeWidth="1.5"
          />
          <path
            d="M1200,720 L1035,120 L985,0 L950,0 L1002,132 L1132,720 Z"
            fill="#070d18"
            stroke="#38bdf8"
            strokeOpacity="0.22"
            strokeWidth="1.5"
          />
          <path
            d="M0,695 Q600,605 1200,695 L1200,720 L0,720 Z"
            fill="#050a14"
            stroke="#38bdf8"
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
          <path
            d="M210,18 Q600,-12 990,18 L990,0 L210,0 Z"
            fill="#050a14"
            stroke="#38bdf8"
            strokeOpacity="0.16"
            strokeWidth="1"
          />
        </svg>
      )}
      {/* True-Center Flight Reticle & Artificial Horizon (matches exact camera flight ray) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center"
      >
        <div
          className="relative w-28 h-28 flex items-center justify-center transition-transform duration-75"
          style={{ transform: `rotate(${(-roll * 0.65).toFixed(1)}deg)` }}
        >
          <svg viewBox="0 0 120 120" className="w-full h-full">
            <circle
              cx="60"
              cy="60"
              r={relBeta > 0.25 ? 36 : 26}
              fill="none"
              stroke={relBeta > 0.25 ? '#93c5fd' : '#38bdf8'}
              strokeOpacity={relBeta > 0.25 ? 0.42 : 0.26}
              strokeWidth="1.1"
              strokeDasharray="8 14"
            />
            <path d="M60,24 L56.5,29.5 L63.5,29.5 Z" fill="#7dd3fc" fillOpacity="0.45" />
            <path d="M60,96 L56.5,90.5 L63.5,90.5 Z" fill="#7dd3fc" fillOpacity="0.32" />
            <path d="M24,60 L29.5,56.5 L29.5,63.5 Z" fill="#7dd3fc" fillOpacity="0.38" />
            <path d="M96,60 L90.5,56.5 L90.5,63.5 Z" fill="#7dd3fc" fillOpacity="0.38" />
            <line x1="35" y1="60" x2="49" y2="60" stroke="#7dd3fc" strokeOpacity="0.46" strokeWidth="1.1" />
            <line x1="71" y1="60" x2="85" y2="60" stroke="#7dd3fc" strokeOpacity="0.46" strokeWidth="1.1" />
            {/* Fixed center bore-sight dot */}
            <circle
              cx="60"
              cy="60"
              r="1.9"
              fill={relBeta > 0.25 ? '#dbeafe' : '#e0f2fe'}
              fillOpacity="0.92"
            />
            {/* Dynamic cursor-turn velocity pip (springs back to dead-center when idle) */}
            <circle
              ref={pipRef}
              cx="60"
              cy="60"
              r="4.2"
              fill="none"
              stroke="#bae6fd"
              strokeOpacity="0.72"
              strokeWidth="1.15"
              style={{ transition: 'cx 90ms ease-out, cy 90ms ease-out' }}
            />
          </svg>
        </div>
      </div>

      {/* TOP-LEFT CORNER: Tier Label + 13-Vehicle Fleet Selector + View */}
      <div className="pointer-events-auto fixed top-3.5 left-3.5 sm:top-4 sm:left-5 z-40 flex flex-col gap-1.5 items-start">
        <div className="flex items-center gap-2 text-xs">
          <Rocket className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          <span className="font-display font-semibold tracking-tight text-white drop-shadow">
            {telemetry.tierName}
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-sky-300 tabular-nums">
            {telemetry.tierIndex > 0 ? `Tier ${telemetry.tierIndex}/8` : 'Deep Space'}
          </span>
          {viewMode === 'milkyway' && (
            <>
              <span className="hidden md:inline text-slate-500" aria-hidden="true">·</span>
              <span className="hidden md:inline font-mono text-[10px] text-amber-300/95">
                Enter Neighborhood via Orion Spur Gate (26.7 kly)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Compact 13-Vehicle Fleet Dropdown (Ships, Rockets, NASA GLB Satellites) */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setFleetMenuOpen((v) => !v);
                setViewMenuOpen(false);
                setWarpMenuOpen(false);
              }}
              aria-expanded={fleetMenuOpen}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                fleetMenuOpen
                  ? 'bg-sky-400/25 border-sky-400/50 text-white'
                  : 'bg-[#070b14]/80 border-white/12 text-white hover:bg-white/[0.1]'
              }`}
            >
              <span>{activeHull.label}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                  fleetMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {fleetMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-64 max-h-[calc(100vh-236px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated p-1.5 space-y-0.5 z-50">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Fleet · Rockets &amp; Satellites ({SHIP_HULL_CATALOG.length})
                </div>
                {SHIP_HULL_CATALOG.map((item) => {
                  const active = state.hull === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeHull(item.id);
                        setFleetMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-400/22 text-white'
                          : 'text-slate-200 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="text-xs font-medium">{item.label}</div>
                      <div className="text-[10px] text-slate-400">{item.sub}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setViewMenuOpen((v) => !v);
                setFleetMenuOpen(false);
                setWarpMenuOpen(false);
              }}
              aria-expanded={viewMenuOpen}
              title="Switch spacecraft camera view (V to cycle)"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                viewMenuOpen
                  ? 'bg-sky-400/25 border-sky-400/50 text-white'
                  : 'bg-[#070b14]/80 border-white/12 text-slate-200 hover:text-white hover:bg-white/[0.1]'
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>{activeViewMeta.short}</span>
              <ChevronDown
                className={`w-3 h-3 text-slate-400 transition-transform ${
                  viewMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {viewMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-44 max-h-[calc(100vh-236px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated p-1.5 space-y-0.5 z-50">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Camera View (V)
                </div>
                {SHIP_CAMERA_VIEWS.map((v) => {
                  const active = state.view === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeView(v.id);
                        setViewMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-400/22 text-white font-medium'
                          : 'text-slate-200 hover:bg-white/[0.08]'
                      }`}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleTogglePointerLock();
            }}
            aria-pressed={pointerLocked}
            title="Toggle 360° Cursor Lock (L) · Esc releases"
            className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
              pointerLocked
                ? 'bg-sky-400/25 border-sky-400/55 text-sky-100'
                : 'bg-[#070b14]/80 border-white/12 text-slate-300 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{pointerLocked ? '360° Locked' : '360° Lock'}</span>
          </button>
        </div>
        {pointerLockNote && (
          <div
            role="status"
            aria-live="polite"
            className="mt-1.5 max-w-[300px] px-2.5 py-1 rounded-lg bg-[#070b14]/90 border border-amber-400/35 text-[10px] text-amber-200/95 shadow-lg"
          >
            {pointerLockNote}
          </div>
        )}
      </div>

      {/* TOP-RIGHT CORNER: Flight Deck Toggle + Warp Map Popover + Exit Ship */}
      <div className="pointer-events-auto fixed top-3.5 right-3.5 sm:top-4 sm:right-5 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setFlightDeckOpen((v) => !v);
          }}
          aria-pressed={flightDeckOpen}
          title="Toggle Precision Flight Deck Avionics (F)"
          className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
            flightDeckOpen
              ? 'bg-emerald-400/20 border-emerald-400/45 text-emerald-100'
              : 'bg-[#070b14]/80 border-white/12 text-slate-300 hover:text-white hover:bg-white/[0.1]'
          }`}
        >
          <span>Deck</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setWarpMenuOpen((v) => !v);
              setFleetMenuOpen(false);
              setViewMenuOpen(false);
            }}
            aria-expanded={warpMenuOpen}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
              warpMenuOpen
                ? 'bg-sky-400/25 border-sky-400/50 text-white'
                : 'bg-[#070b14]/80 border-white/12 text-slate-200 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Jump Map</span>
          </button>

          {warpMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 max-h-[calc(100vh-140px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated p-1.5 space-y-0.5 z-50">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Jump to Tier (Keys 1–8)
              </div>
              {UNIVERSE_TIERS.map((tier) => {
                const active = viewMode === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onWarpToTier(tier.id);
                      setWarpMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-400/22 text-white font-medium'
                        : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="truncate">
                      <span className="font-mono text-[10px] text-slate-500 mr-1.5">
                        {tier.index}
                      </span>
                      {tier.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0 ml-2">
                      {tier.span}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onExitShip}
          title="Exit Spaceship (Esc)"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#070b14]/80 border border-white/12 hover:bg-rose-500/20 hover:border-rose-400/40 text-slate-200 hover:text-rose-100 text-[11px] font-medium transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Exit</span>
        </button>
      </div>

      {/* BOTTOM-LEFT CORNER: Speedometer, Relativistic β Factor, Throttle & Triggers */}
      <div className="pointer-events-auto fixed bottom-4 left-3.5 sm:bottom-5 sm:left-5 z-20 w-[240px] flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <div
            className={`font-mono tabular-nums text-xl sm:text-2xl font-semibold tracking-tight drop-shadow ${
              relBeta > 0.35 ? 'text-sky-200' : 'text-white'
            }`}
          >
            {telemetry.speedLabel}
          </div>
          {telemetry.tierIndex !== 2 && (
            <span
              title="Relativistic aberration & Doppler factor (β = v/c applied to real catalog stars)"
              className="font-mono tabular-nums text-[11px] font-medium text-sky-300/90"
            >
              {relBeta > 0.01 ? `β ${relBeta.toFixed(2)}c` : 'β 0.00c'}
            </span>
          )}
        </div>
        {telemetry.scaleNote && (
          <div className="font-mono text-[10px] text-amber-300/85 -mt-1">
            {telemetry.scaleNote}
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            aria-label="Throttle"
            type="range"
            min={0}
            max={100}
            value={throttlePct}
            onChange={(e) => onChangeThrottle(Number(e.target.value) / 100)}
            onPointerUp={(e) => e.currentTarget.blur()}
            onMouseUp={(e) => e.currentTarget.blur()}
            className="w-full celestial-slider h-2"
          />
          <span className="font-mono tabular-nums text-[10px] text-slate-300 w-8 text-right shrink-0">
            {throttlePct}%
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleCruise();
            }}
            aria-pressed={state.cruise}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
              state.cruise
                ? 'bg-sky-400/25 border-sky-400/50 text-sky-100'
                : 'bg-[#070b14]/75 border-white/12 text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            <span>{state.cruise ? 'Cruise' : 'Auto'}</span>
          </button>

          <button
            type="button"
            onPointerDown={() => onSetBoosting(true)}
            onPointerUp={(e) => {
              e.currentTarget.blur();
              onSetBoosting(false);
            }}
            onPointerLeave={() => onSetBoosting(false)}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetBoosting(!state.boosting);
            }}
            aria-pressed={telemetry.boosting}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
              telemetry.boosting
                ? 'bg-sky-300 border-sky-200 text-slate-950'
                : 'bg-sky-400/20 border-sky-400/40 text-sky-100 hover:bg-sky-400/30'
            }`}
          >
            {telemetry.boosting ? (
              <Zap className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Flame className="w-3 h-3" aria-hidden="true" />
            )}
            <span>Boost</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onBrake();
            }}
            title="Full stop (Z)"
            aria-label="Full stop"
            className="p-1.5 rounded-lg bg-[#070b14]/75 border border-white/12 hover:bg-rose-500/25 hover:border-rose-400/40 text-slate-300 hover:text-rose-100 transition-colors cursor-pointer"
          >
            <OctagonX className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT CORNER: Unboxed Heading & Quiet Flight Controls Legend */}
      <div className="fixed bottom-4 right-3.5 sm:bottom-5 sm:right-5 hidden sm:flex flex-col items-end gap-1 text-right">
        <div className="inline-flex items-center gap-2 font-mono tabular-nums text-xs text-slate-200 drop-shadow">
          <Compass className="w-3.5 h-3.5 text-sky-400/80" aria-hidden="true" />
          <span>HDG {String(Math.round(telemetry.headingDeg)).padStart(3, '0')}°</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>
            PIT {telemetry.pitchDeg >= 0 ? '+' : ''}
            {Math.round(telemetry.pitchDeg)}°
          </span>
        </div>
        <div className="font-mono text-[10px] text-slate-400/90 drop-shadow">
          Mouse steer · L lock · V camera · F deck · WASD fly · Shift/Space boost · Z stop · 1–8 jump
        </div>
      </div>
    </div>
  );
};
