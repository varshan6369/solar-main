import React from 'react';
import { motion } from 'motion/react';
import { INSPECTOR_LEFT_MOTION } from '../utils/panelMotion';
import { Box, X } from 'lucide-react';
import { SpacetimeMatrixMode } from '../three/spacetimeMatrix';
import { SpacetimeMatrixProbe } from '../three/SolarSystemCanvas';

interface SpacetimeMatrixPanelProps {
  mode: SpacetimeMatrixMode;
  warpStrength: number;
  probe: SpacetimeMatrixProbe | null;
  onChangeMode: (mode: SpacetimeMatrixMode) => void;
  onChangeWarp: (strength: number) => void;
  onClose: () => void;
}

const MATRIX_MODES: Array<{ id: SpacetimeMatrixMode; label: string }> = [
  { id: 'tensor', label: 'Tensor 3D' },
  { id: 'funnel', label: 'Metric Funnel' },
  { id: 'waves', label: 'GW Ripples' },
];

const SpacetimeMatrixPanelInner: React.FC<SpacetimeMatrixPanelProps> = ({
  mode,
  warpStrength,
  probe,
  onChangeMode,
  onChangeWarp,
  onClose,
}) => {
  const escapeDisplay = probe
    ? probe.escapeFractionC >= 0.01
      ? `${(probe.escapeFractionC * 100).toFixed(1)}% c`
      : `${Math.round(probe.escapeVelKmS).toLocaleString('en-US')} km/s`
    : '—';

  return (
    <motion.aside
      {...INSPECTOR_LEFT_MOTION}
      aria-label="3D Spacetime Matrix Viewer controls and relativistic probe"
      data-testid="spacetime-matrix-panel"
      className="fixed top-[72px] left-3 sm:left-4 z-20 w-[min(272px,calc(100vw-1.5rem))] max-h-[calc(100vh-268px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-3.5 pt-3 pb-2.5 border-b border-white/[0.11]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold tracking-tight text-white truncate">
              3D Spacetime Matrix
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400 truncate">
            {probe ? probe.anchorLabel : 'Schwarzschild Lattice Field'}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close 3D Spacetime Matrix panel"
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Mode Segmented Control */}
      <div className="px-3.5 py-2.5 border-b border-white/[0.11] space-y-2.5">
        <div
          role="group"
          aria-label="Spacetime metric lattice mode"
          className="grid grid-cols-3 gap-1 p-0.5 rounded-lg glass-segment"
        >
          {MATRIX_MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`matrix-mode-${m.id}`}
                onClick={() => onChangeMode(m.id)}
                aria-pressed={active}
                className={`px-1.5 py-1 rounded-full text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white/28 text-white'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* 3D Curvature Warp Slider */}
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="panel-matrix-warp"
            className="text-[11px] text-slate-300 whitespace-nowrap"
          >
            3D Warp
          </label>
          <input
            id="panel-matrix-warp"
            data-testid="panel-matrix-warp-slider"
            type="range"
            min={0.4}
            max={2.6}
            step={0.1}
            value={warpStrength}
            onChange={(e) => onChangeWarp(Number(e.target.value))}
            aria-label="3D Spacetime Matrix curvature warp factor"
            className="celestial-slider flex-1"
          />
          <span className="font-mono text-[11px] text-cyan-300 tabular-nums w-8 text-right">
            {warpStrength.toFixed(1)}×
          </span>
        </div>
      </div>

      {/* Live Metric Probe Telemetry */}
      <div className="px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10.5px]">
          <span className="uppercase tracking-wider text-slate-400 font-medium">
            Relativistic Probe
          </span>
          <span
            data-testid="matrix-probe-source"
            className={`font-mono font-medium ${
              probe?.isCursorHover ? 'text-amber-300' : 'text-cyan-300'
            }`}
          >
            {probe?.isCursorHover ? 'Cursor Probe' : 'Reference Horizon'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <div className="text-[10.5px] text-slate-400">Radius</div>
            <div
              data-testid="matrix-probe-radius"
              className="mt-0.5 font-mono text-[11.5px] font-semibold text-white tabular-nums truncate"
            >
              {probe ? probe.physicalDistanceLabel : '—'}
            </div>
          </div>

          <div>
            <div className="text-[10.5px] text-slate-400">Strain</div>
            <div
              data-testid="matrix-probe-strain"
              className="mt-0.5 font-mono text-[11.5px] font-semibold text-fuchsia-300 tabular-nums"
            >
              {probe ? `${probe.curvaturePct.toFixed(1)}%` : '—'}
            </div>
          </div>

          <div>
            <div className="text-[10.5px] text-slate-400">Escape Speed</div>
            <div
              data-testid="matrix-probe-escape"
              className="mt-0.5 font-mono text-[11.5px] font-semibold text-emerald-300 tabular-nums"
            >
              {escapeDisplay}
            </div>
          </div>

          <div>
            <div className="text-[10.5px] text-slate-400">Time Dilation (γ⁻¹)</div>
            <div
              data-testid="matrix-probe-dilation"
              className="mt-0.5 font-mono text-[11.5px] font-semibold text-amber-300 tabular-nums"
            >
              {probe ? `${probe.timeDilationFactor.toFixed(4)}×` : '—'}
            </div>
          </div>
        </div>

        <p className="pt-1 border-t border-white/[0.11]/80 text-[10.5px] leading-snug text-slate-400">
          Move cursor across 3D matrix grid to probe local metric curvature.
        </p>
      </div>
    </motion.aside>
  );
};

export const SpacetimeMatrixPanel = React.memo(SpacetimeMatrixPanelInner);
