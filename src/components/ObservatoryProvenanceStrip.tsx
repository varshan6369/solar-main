import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, HelpCircle, SlidersHorizontal } from 'lucide-react';
import type { EphemerisFrame, EphemerisProvenance } from '../astronomy/horizonsVectors';
import type { SkySurveyId } from '../astronomy/healpix';
import type { MarkerMode, MarsLayerMode, ScaleMode } from './AutoMarkersOverlay';
import type { ExposureMode, ViewMode } from '../three/SolarSystemCanvas';
import type { SolarEngineTelemetry } from '../three/solarWasmBridge';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface ObservatoryProvenanceStripProps {
  viewMode: ViewMode;
  exposureMode: ExposureMode;
  ephemerisSource: EphemerisProvenance;
  ephemerisFrame: EphemerisFrame;
  scaleMode: ScaleMode;
  markerMode: MarkerMode;
  skySurvey: SkySurveyId;
  marsLayer: MarsLayerMode;
  engineTelemetry?: SolarEngineTelemetry;
  onToggleExposureMode: () => void;
  onToggleScaleMode: () => void;
  onCycleMarkerMode: () => void;
  onChangeSkySurvey: (survey: SkySurveyId) => void;
  onToggleMarsLayer: () => void;
  onToggleEphemerisFrame: () => void;
  onOpenEngineLab?: () => void;
  onToggleZenMode?: () => void;
}

const SURVEY_LABELS: Record<SkySurveyId, string> = {
  'dss2-color': 'Color',
  '2mass-color': 'Infrared',
  'minimal-stars': 'Stars',
};

const SURVEY_ORDER: ReadonlyArray<SkySurveyId> = ['dss2-color', '2mass-color', 'minimal-stars'];

const MARKER_LABELS: Record<MarkerMode, string> = {
  auto: 'Auto',
  always: 'On',
  off: 'Off',
};

/**
 * Compact inline trigger + popover unifying ephemeris provenance, display toggles
 * (spacing, reference frame, markers, sky survey, Mars relief, exposure curve), and
 * the plain-English observatory guide inside the consolidated bottom dock.
 */
export const ObservatoryProvenanceStrip: React.FC<ObservatoryProvenanceStripProps> = ({
  viewMode,
  exposureMode,
  ephemerisSource,
  ephemerisFrame,
  scaleMode,
  markerMode,
  skySurvey,
  marsLayer,
  engineTelemetry,
  onToggleExposureMode,
  onToggleScaleMode,
  onCycleMarkerMode,
  onChangeSkySurvey,
  onToggleMarsLayer,
  onToggleEphemerisFrame,
  onOpenEngineLab,
  onToggleZenMode,
}) => {
  const [open, setOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isLive = ephemerisSource === 'horizons-live';

  useEffect(() => {
    if (!open) return;
    const offEsc = registerEscapeHandler('provenance-settings-popover', ESCAPE_PRIORITY.POPOVER, () => {
      setOpen(false);
      return true;
    });
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      offEsc();
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const handleCycleSurvey = () => {
    const idx = SURVEY_ORDER.indexOf(skySurvey);
    onChangeSkySurvey(SURVEY_ORDER[(idx + 1) % SURVEY_ORDER.length]);
  };

  return (
    <div ref={rootRef} className="relative flex items-center shrink-0">
      {open && (
        <div
          role="dialog"
          aria-label="Display & Data Settings"
          data-testid="observatory-settings-popover"
          className="absolute bottom-full mb-2.5 left-0 sm:left-auto sm:right-0 w-[min(92vw,340px)] rounded-2xl glass-panel-elevated p-3.5 text-left text-[12px] text-slate-200 z-50"
        >
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/[0.1]">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
              <span className="font-display text-[12.5px] font-semibold text-white tracking-tight truncate">
                Display &amp; Ephemeris
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                aria-expanded={showGuide}
                aria-label="Toggle observatory guide"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] cursor-pointer transition-colors ${
                  showGuide
                    ? 'bg-sky-400/20 text-sky-200'
                    : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                <HelpCircle className="w-3 h-3" aria-hidden="true" />
                <span>Guide</span>
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2 py-0.5 rounded-lg text-[10.5px] bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={onToggleScaleMode}
              className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                scaleMode === 'true-1to1'
                  ? 'border-sky-400/40 bg-sky-400/12 text-sky-100'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
              }`}
            >
              <span className="text-slate-400 text-[10px]">Spacing</span>
              <span className="font-mono font-medium">
                {scaleMode === 'true-1to1' ? '1:1' : 'Compact'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleEphemerisFrame}
              className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                ephemerisFrame === 'ssb'
                  ? 'border-sky-400/40 bg-sky-400/12 text-sky-100'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
              }`}
            >
              <span className="text-slate-400 text-[10px]">Frame</span>
              <span className="font-mono font-medium">
                {ephemerisFrame === 'ssb' ? 'SSB' : 'Sun'}
              </span>
            </button>

            <button
              type="button"
              onClick={onCycleMarkerMode}
              className="flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 text-left transition-colors cursor-pointer"
            >
              <span className="text-slate-400 text-[10px]">Markers</span>
              <span className="font-mono font-medium">{MARKER_LABELS[markerMode]}</span>
            </button>

            <button
              type="button"
              onClick={handleCycleSurvey}
              className="flex items-center justify-between px-2.5 py-2 rounded-lg border border-sky-400/25 bg-sky-400/[0.07] hover:bg-sky-400/[0.14] text-sky-100 text-left transition-colors cursor-pointer"
            >
              <span className="text-sky-200/75 text-[10px]">Sky</span>
              <span className="font-mono font-medium">{SURVEY_LABELS[skySurvey]}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMarsLayer}
              className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                marsLayer === 'mars-mola'
                  ? 'border-amber-400/40 bg-amber-400/12 text-amber-100'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
              }`}
            >
              <span className="text-slate-400 text-[10px]">Mars</span>
              <span className="font-mono font-medium">
                {marsLayer === 'mars-mola' ? 'Elevation' : 'Color'}
              </span>
            </button>

            {viewMode === 'solar' && (
              <button
                type="button"
                data-testid="solar-exposure-disclosure"
                onClick={onToggleExposureMode}
                title={
                  exposureMode === 'auto-hdr'
                    ? 'Auto-exposure HDR adapts the camera iris to the focused AU over 1/r² solar flux with subtle dark-side fill. Click for raw 1/r² physical mode.'
                    : 'Raw inverse-square solar falloff (1/r²) with minimal space fill. Click to restore Auto HDR exposure.'
                }
                className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  exposureMode === 'auto-hdr'
                    ? 'border-amber-400/35 bg-amber-400/10 text-amber-100'
                    : 'border-sky-400/35 bg-sky-400/10 text-sky-100'
                }`}
              >
                <span className="text-slate-400 text-[10px]">Exp</span>
                <span className="font-mono font-medium">
                  {exposureMode === 'auto-hdr' ? 'Auto HDR' : '1/r²'}
                </span>
              </button>
            )}

            {onOpenEngineLab && (
              <button
                type="button"
                data-testid="open-engine-lab-btn"
                onClick={() => {
                  setOpen(false);
                  onOpenEngineLab();
                }}
                className="flex items-center justify-between px-2.5 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/[0.08] hover:bg-cyan-500/[0.16] text-cyan-100 text-left transition-colors cursor-pointer"
              >
                <span className="text-cyan-200/75 text-[10px]">Engine</span>
                <span className="font-mono font-medium">Lab</span>
              </button>
            )}

            {onToggleZenMode && (
              <button
                type="button"
                data-testid="enter-zen-from-display-btn"
                onClick={() => {
                  setOpen(false);
                  onToggleZenMode();
                }}
                className="flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 text-left transition-colors cursor-pointer"
              >
                <span className="text-slate-400 text-[10px]">Layout</span>
                <span className="font-mono font-medium">Zen</span>
              </button>
            )}
          </div>

          <div className="mt-2.5 pt-2 border-t border-white/[0.08] flex items-center justify-between text-[10.5px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  isLive
                    ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]'
                    : 'bg-amber-400/90'
                }`}
                aria-hidden="true"
              />
              <span className={isLive ? 'text-emerald-200' : 'text-amber-200'}>
                {isLive ? 'JPL Horizons Live' : 'Analytical Fallback'}
              </span>
            </span>
            <span>{ephemerisFrame === 'ssb' ? '500@0' : '500@10'}</span>
          </div>

          {engineTelemetry && (
            <div
              data-testid="display-wasm-telemetry"
              className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums"
            >
              <span className={engineTelemetry.wasmLoaded ? 'text-cyan-200/90' : 'text-slate-400'}>
                {engineTelemetry.wasmLoaded
                  ? `Wasm f64 · ${engineTelemetry.physicsHz.toFixed(0)} Hz`
                  : 'Physics Worker'}
              </span>
              <span>
                {engineTelemetry.transportMode === 'shared-array-buffer' ? 'SAB' : 'Ping-Pong'} ·{' '}
                {engineTelemetry.referenceFrame}
              </span>
            </div>
          )}

          {showGuide && (
            <dl className="mt-2.5 pt-2.5 border-t border-white/[0.08] space-y-1.5 text-[11px] leading-snug text-slate-300 max-h-[180px] overflow-y-auto pr-1">
              <div>
                <dt className="font-medium text-sky-200">1:1 Spacing vs Compact</dt>
                <dd className="text-slate-300/85">
                  1:1 preserves real planetary distance ratios with slightly enlarged spheres; Compact pulls outer planets closer.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-emerald-200">JPL Live vs Analytical</dt>
                <dd className="text-slate-300/85">
                  Live state vectors come from NASA JPL Horizons; Analytical uses local orbital models offline.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-100">Frame: Sun vs SSB</dt>
                <dd className="text-slate-300/85">
                  Sun centers on our star (500@10). SSB centers on the Solar System Barycenter (500@0).
                </dd>
              </div>
              <div>
                <dt className="font-medium text-amber-200">Auto HDR vs 1/r² Physical</dt>
                <dd className="text-slate-300/85">
                  Auto HDR adapts iris sensitivity to your focused planet over inverse-square flux with subtle dark-side fill. 1/r² shows raw solar falloff.
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}

      <button
        type="button"
        data-testid="observatory-provenance-strip"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Open display and ephemeris settings"
        title={
          isLive
            ? 'Live JPL Horizons vectors active — click for display & sky settings'
            : 'Analytical orbital model active — click for display & sky settings'
        }
        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] font-mono tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
          open
            ? 'bg-sky-400/20 border-sky-400/45 text-sky-100'
            : 'bg-white/[0.04] border-white/[0.14] text-slate-200 hover:bg-white/[0.1] hover:text-white'
        }`}
      >
        <span
          className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
            isLive
              ? 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)]'
              : 'bg-amber-400/90'
          }`}
          aria-hidden="true"
        />
        <span className="hidden sm:inline">{isLive ? 'Live' : 'Display'}</span>
        <ChevronUp
          className={`w-2.5 h-2.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
    </div>
  );
};
