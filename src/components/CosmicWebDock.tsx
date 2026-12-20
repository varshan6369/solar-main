import React, { useEffect, useRef, useState } from 'react';
import { Flame, Layers, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  COSMIC_WEB_MODE_PRESETS,
  CosmicWebMode,
  CosmicWebSettings,
  DEFAULT_COSMIC_WEB_SETTINGS,
} from '../astronomy/cosmicWebConfig';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface CosmicWebDockProps {
  settings: CosmicWebSettings;
  tierLabel: string;
  onChange: (next: CosmicWebSettings) => void;
}

const MODE_ORDER: readonly CosmicWebMode[] = ['composite', 'dark-matter', 'thermal-gas'];

/**
 * Compact frosted-glass Cosmic Web visualization switcher + collapsible live tuning popover.
 * All slider adjustments update GPU shader uniforms directly with zero geometry rebuilds.
 */
export const CosmicWebDock: React.FC<CosmicWebDockProps> = ({
  settings,
  tierLabel,
  onChange,
}) => {
  const [tuneOpen, setTuneOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tuneOpen) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setTuneOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    const offEsc = registerEscapeHandler('cosmic-web-tune', ESCAPE_PRIORITY.POPOVER, () => {
      setTuneOpen(false);
      return true;
    });
    return () => {
      window.removeEventListener('mousedown', onDown);
      offEsc();
    };
  }, [tuneOpen]);

  const patch = (partial: Partial<CosmicWebSettings>) => {
    onChange({ ...settings, ...partial });
  };

  return (
    <div
      ref={rootRef}
      data-testid="cosmic-web-dock"
      className="relative z-20 pointer-events-auto max-w-[calc(100vw-1rem)] flex flex-col items-center gap-2"
    >
      {tuneOpen && (
        <div className="glass-panel-elevated w-[290px] sm:w-[320px] rounded-2xl p-3.5 text-xs text-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-white tracking-tight">Cosmic Web Parameters</div>
              <div className="text-[10px] text-slate-400">{tierLabel} · Live GPU uniforms</div>
            </div>
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_COSMIC_WEB_SETTINGS, mode: settings.mode })}
              title="Reset tuning sliders"
              className="glass-control inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] text-slate-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <div className="space-y-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Filament Density</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(settings.filamentIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={2.0}
                step={0.05}
                value={settings.filamentIntensity}
                onChange={(e) => patch({ filamentIntensity: Number(e.target.value) })}
                className="w-full accent-indigo-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Thermal WHIM Gas</span>
                <span className="font-mono tabular-nums text-amber-300">
                  {Math.round(settings.thermalIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.0}
                max={2.0}
                step={0.05}
                value={settings.thermalIntensity}
                onChange={(e) => patch({ thermalIntensity: Number(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Node Core Glow</span>
                <span className="font-mono tabular-nums text-violet-300">
                  {Math.round(settings.nodeGlow * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.35}
                max={2.0}
                step={0.05}
                value={settings.nodeGlow}
                onChange={(e) => patch({ nodeGlow: Number(e.target.value) })}
                className="w-full accent-violet-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300">Infall Flow Speed</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {settings.flowSpeed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.0}
                max={2.5}
                step={0.05}
                value={settings.flowSpeed}
                onChange={(e) => patch({ flowSpeed: Number(e.target.value) })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>

            <div className="pt-1 border-t border-white/10 flex items-center justify-between">
              <span className="text-[11px] text-slate-300">Optical Galaxy Sprites</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showGalaxies}
                onClick={() => patch({ showGalaxies: !settings.showGalaxies })}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-medium cursor-pointer transition-colors ${
                  settings.showGalaxies ? 'glass-control-active' : 'glass-control text-slate-400'
                }`}
              >
                {settings.showGalaxies ? 'Visible' : 'Hidden'}
              </button>
            </div>
          </div>

          <p className="text-[10px] text-slate-400 leading-snug">
            {COSMIC_WEB_MODE_PRESETS[settings.mode].shortDesc}.
          </p>
        </div>
      )}

      <div className="glass-bar inline-flex items-center gap-1 p-1 rounded-2xl">
        {MODE_ORDER.map((m) => {
          const active = settings.mode === m;
          const preset = COSMIC_WEB_MODE_PRESETS[m];
          return (
            <button
              key={m}
              type="button"
              onClick={() => patch({ mode: m })}
              title={preset.shortDesc}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-medium transition-all cursor-pointer ${
                active
                  ? m === 'thermal-gas'
                    ? 'glass-control-amber text-amber-100'
                    : 'glass-control-active text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              {m === 'composite' && <Layers className="w-3.5 h-3.5" aria-hidden="true" />}
              {m === 'dark-matter' && <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
              {m === 'thermal-gas' && <Flame className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{preset.label}</span>
            </button>
          );
        })}

        <div className="glass-divider h-4 mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setTuneOpen((o) => !o)}
          aria-expanded={tuneOpen}
          title="Live-edit filament density, thermal gas, node glow, and infall flow"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition-all cursor-pointer ${
            tuneOpen
              ? 'glass-control-active text-white'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Tune</span>
        </button>
      </div>
    </div>
  );
};
