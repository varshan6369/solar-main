import React, { useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Minus,
  Orbit,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { PC_TO_LY } from '../astronomy/coords';
import { STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import { STELLAR_PHYSICS_CONFIG } from '../astronomy/stellarPhysicsConfig';
import { NeighborhoodControlsState, StellarScaleMode } from '../three/stellarModels';

interface NeighborhoodDockProps {
  controls: NeighborhoodControlsState;
  selectedStellarId: string | null;
  cameraDistanceLy: number;
  autoTourActive: boolean;
  onChangeControls: (patch: Partial<NeighborhoodControlsState>) => void;
  onSelectStellarId: (id: string | null) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onReset: () => void;
  onRandomize: () => void;
  onToggleAutoTour: () => void;
  onWarpOut: () => void;
  onExportPng: () => void;
  onOpenCredits?: () => void;
}

interface SliderSpec {
  key: keyof NeighborhoodControlsState;
  label: string;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
}

const SLIDER_SPECS: SliderSpec[] = [
  { key: 'starGain', label: 'Star Gain', min: 0.4, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'starSize', label: 'Body Scale', min: 0.4, max: 2.2, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'bloom', label: 'Bloom', min: 0, max: 1.2, step: 0.02, fmt: (v) => v.toFixed(2) },
  { key: 'exposure', label: 'Exposure', min: 0.6, max: 1.8, step: 0.02, fmt: (v) => v.toFixed(2) },
  { key: 'timeScale', label: 'Time Rate', min: 0, max: 4, step: 0.1, fmt: (v) => `${v.toFixed(1)}×` },
  { key: 'cameraDrift', label: 'Cam Drift', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'labelRangeLy', label: 'Label Range', min: 20, max: 1200, step: 10, fmt: (v) => `${Math.round(v)} ly` },
  { key: 'flareBeamIntensity', label: 'Flare/Beam', min: 0.2, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
];

const NeighborhoodDockInner: React.FC<NeighborhoodDockProps> = ({
  controls,
  selectedStellarId,
  cameraDistanceLy,
  autoTourActive,
  onChangeControls,
  onSelectStellarId,
  onZoomIn,
  onZoomOut,
  onReset,
  onRandomize,
  onToggleAutoTour,
  onWarpOut,
  onExportPng,
  onOpenCredits,
}) => {
  const [showSliders, setShowSliders] = useState(false);

  const camDistFormatted =
    controls.unitMode === 'pc'
      ? `${(cameraDistanceLy / PC_TO_LY).toFixed(2)} pc`
      : `${cameraDistanceLy < 100 ? cameraDistanceLy.toFixed(2) : Math.round(cameraDistanceLy)} ly`;

  const isTrueRatioActive =
    controls.scaleMode === 'true-ratio' ||
    (controls.scaleMode === 'auto' && Boolean(selectedStellarId) && selectedStellarId !== 'sol');
  const activeScaleLabel = isTrueRatioActive ? 'Scale: True Ratios' : 'Scale: Compressed';
  const selectedPhys = selectedStellarId ? STELLAR_PHYSICS_CONFIG[selectedStellarId] : undefined;

  return (
    <section
      aria-label="Stellar Neighborhood Controls"
      data-testid="neighborhood-dock"
      className="relative z-20 pointer-events-auto max-w-[calc(100vw-1rem)] flex flex-col items-center gap-2"
    >
      {/* Expandable Controls & Display Settings Popover (opens upward) */}
      {showSliders && (
        <div className="w-[min(780px,calc(100vw-1.5rem))] rounded-2xl glass-panel-elevated p-3 space-y-2.5 max-h-[42vh] overflow-y-auto helios-scroll">
          {/* Quick Display & Utility Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Radius scale mode"
                data-testid="scale-mode-select"
                value={controls.scaleMode}
                onChange={(e) => onChangeControls({ scaleMode: e.target.value as StellarScaleMode })}
                className="px-2 py-1 rounded-lg border border-white/12 bg-white/[0.04] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400"
              >
                <option value="auto" className="bg-[#0a101e]">{activeScaleLabel}</option>
                <option value="compressed" className="bg-[#0a101e]">Scale: Compressed (Log)</option>
                <option value="true-ratio" className="bg-[#0a101e]">Scale: True Ratios</option>
              </select>

              <button
                type="button"
                data-testid="texture-res-toggle-btn"
                onClick={() =>
                  onChangeControls({
                    textureResolution: controls.textureResolution === '2k' ? '8k' : '2k',
                  })
                }
                title="Toggle Sun SDO texture resolution (2K default / optional 8K)"
                className="px-2 py-1 rounded-lg glass-control text-[11px] font-mono text-amber-200 whitespace-nowrap cursor-pointer"
              >
                Tex: {controls.textureResolution.toUpperCase()}
              </button>

              <button
                type="button"
                data-testid="unit-toggle-btn"
                onClick={() => onChangeControls({ unitMode: controls.unitMode === 'ly' ? 'pc' : 'ly' })}
                className="px-2 py-1 rounded-lg glass-control text-[11px] font-mono text-sky-300 whitespace-nowrap cursor-pointer"
              >
                Units: {controls.unitMode}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="neighborhood-randomize-btn"
                onClick={onRandomize}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg glass-control text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="w-3 h-3 text-teal-400" aria-hidden="true" />
                <span>Random</span>
              </button>

              <button
                type="button"
                data-testid="neighborhood-export-png-btn"
                onClick={onExportPng}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg glass-control text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-3 h-3 text-sky-400" aria-hidden="true" />
                <span>PNG</span>
              </button>

              {onOpenCredits && (
                <button
                  type="button"
                  data-testid="neighborhood-credits-btn"
                  onClick={onOpenCredits}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg glass-control text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Credits</span>
                </button>
              )}
            </div>
          </div>

          {/* 8 Physics & Rendering Sliders */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3.5 gap-y-2">
            {SLIDER_SPECS.map((spec) => {
              const val = controls[spec.key] as number;
              return (
                <label key={spec.key} className="block space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400 truncate">{spec.label}</span>
                    <span className="text-slate-200 tabular-nums">{spec.fmt(val)}</span>
                  </div>
                  <input
                    type="range"
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={val}
                    data-testid={`slider-${spec.key}`}
                    onChange={(e) =>
                      onChangeControls({ [spec.key]: Number(e.target.value) } as Partial<NeighborhoodControlsState>)
                    }
                    className="w-full celestial-slider"
                  />
                </label>
              );
            })}
          </div>

          {/* Layer Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-white/[0.08]">
            {(
              [
                { key: 'showLabels', label: 'Labels' },
                { key: 'showScaleRings', label: 'Scale Rings' },
                { key: 'showGasClouds', label: 'Gas Clouds' },
                { key: 'pmTimeLapse', label: 'PM Time-Lapse' },
                { key: 'enhancedColor', label: 'Enhanced Color' },
                { key: 'binaryExaggerated', label: 'Binary Exag.' },
                { key: 'decorativeBackdrop', label: 'HYG Backdrop' },
              ] as const
            ).map((t) => {
              const active = controls[t.key];
              return (
                <button
                  key={t.key}
                  type="button"
                  data-testid={`toggle-${t.key}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChangeControls({ [t.key]: !active } as Partial<NeighborhoodControlsState>)
                  }
                  className={`px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-400/22 text-sky-100'
                      : 'bg-white/[0.04] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Single-Row Centered Bar (no overlap with CatalogDrawer) */}
      <div className="rounded-2xl glass-panel px-2.5 py-1.5 flex items-center gap-1.5 sm:gap-2 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setShowSliders((s) => !s)}
          aria-expanded={showSliders}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            showSliders
              ? 'glass-control-active'
              : 'glass-control text-slate-200 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          <span>Controls</span>
          {showSliders ? (
            <ChevronDown className="w-3 h-3 text-slate-300" aria-hidden="true" />
          ) : (
            <ChevronUp className="w-3 h-3 text-slate-400" aria-hidden="true" />
          )}
        </button>

        <select
          aria-label="Jump to stellar catalog object"
          data-testid="neighborhood-jump-select"
          value={selectedStellarId ?? ''}
          onChange={(e) => onSelectStellarId(e.target.value || null)}
          className="px-2 py-1.5 rounded-[10px] border border-white/10 bg-white/[0.04] text-[11px] text-slate-200 focus:outline-none focus:border-sky-400 max-w-[165px] truncate shrink-0 cursor-pointer"
        >
          <option value="" className="bg-[#0a101e]">Overview</option>
          {STELLAR_CATALOG.map((entry) => (
            <option key={entry.id} value={entry.id} className="bg-[#0a101e]">
              {entry.name} ({entry.distanceLy === 0 ? '0 ly' : `${entry.distanceLy.toFixed(1)} ly`})
            </option>
          ))}
        </select>

        {(onZoomIn || onZoomOut) && (
          <div className="inline-flex items-center rounded-[10px] border border-white/10 bg-white/[0.04] overflow-hidden shrink-0">
            {onZoomOut && (
              <button
                type="button"
                aria-label="Zoom out"
                data-testid="neighborhood-zoom-out-btn"
                onClick={onZoomOut}
                className="px-2 py-1.5 text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <Minus className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {onZoomIn && (
              <button
                type="button"
                aria-label="Zoom in"
                data-testid="neighborhood-zoom-in-btn"
                onClick={onZoomIn}
                className="px-2 py-1.5 border-l border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <span
          data-testid="neighborhood-scale-hud"
          className="hidden sm:inline px-1 text-[11px] font-mono tabular-nums text-slate-300 whitespace-nowrap shrink-0"
        >
          Sol · {camDistFormatted}
        </span>

        {selectedPhys?.spinPeriodMs && (
          <span
            data-testid="pulsar-slowmo-badge"
            className="hidden md:inline px-1 text-[11px] font-mono tabular-nums text-sky-300 whitespace-nowrap shrink-0"
          >
            ×{controls.pulsarSlowdown} slow
          </span>
        )}

        {selectedStellarId === 'wise-0855' && (
          <button
            type="button"
            data-testid="wise-mode-dock-btn"
            onClick={() =>
              onChangeControls({
                wiseViewMode: controls.wiseViewMode === 'infrared' ? 'visible' : 'infrared',
              })
            }
            className="px-2 py-1.5 rounded-[10px] border border-fuchsia-400/40 bg-fuchsia-500/15 text-[11px] font-medium text-fuchsia-200 hover:bg-fuchsia-500/25 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {controls.wiseViewMode === 'infrared' ? 'IR View' : 'Visible'}
          </button>
        )}

        <button
          type="button"
          data-testid="neighborhood-autotour-btn"
          onClick={onToggleAutoTour}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
            autoTourActive
              ? 'glass-control-amber'
              : 'glass-control text-slate-200 hover:text-white'
          }`}
        >
          {autoTourActive ? (
            <Square className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Play className="w-3 h-3" aria-hidden="true" />
          )}
          <span>{autoTourActive ? 'Stop' : 'Tour'}</span>
        </button>

        <button
          type="button"
          data-testid="neighborhood-reset-btn"
          onClick={onReset}
          title="Reset neighborhood view"
          aria-label="Reset neighborhood view"
          className="p-1.5 rounded-[10px] glass-control text-slate-300 hover:text-white shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          data-testid="neighborhood-warp-out-btn"
          onClick={onWarpOut}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] glass-control-amber text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Orbit className="w-3 h-3" aria-hidden="true" />
          <span>Solar</span>
        </button>
      </div>
    </section>
  );
};

export const NeighborhoodDock = React.memo(NeighborhoodDockInner);
