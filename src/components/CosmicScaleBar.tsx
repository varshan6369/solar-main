import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToDot,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Pause,
  Play,
} from 'lucide-react';
import {
  cameraToCosmicLogU,
  COSMIC_CHECKPOINTS,
  CosmicCheckpoint,
  EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT,
  formatCosmicReadout,
} from '../astronomy/extragalacticCatalog';
import { computeMetricScaleRuler } from '../astronomy/cosmology';
import { AU_METERS, LY_METERS } from '../astronomy/floatingOrigin';
import { getScaleStoryForLogU } from '../astronomy/scaleStory';
import type { ViewMode } from '../three/solarTypes';

export interface CosmicTourState {
  playing: boolean;
  direction: 'out' | 'in';
  speed: 0.5 | 1 | 2;
}

interface CosmicScaleBarProps {
  viewMode: ViewMode;
  cameraDistanceUnits: number;
  selectedId: string | null;
  tour: CosmicTourState;
  fovDeg?: number;
  onToggleTour: () => void;
  onStartUniverseToEarth?: () => void;
  onToggleDirection: () => void;
  onCycleSpeed: () => void;
  onSeekLogU: (u: number) => void;
  onSelectCheckpoint: (cp: CosmicCheckpoint) => void;
  /** Optional compact control slot (e.g. Display & Ephemeris settings popover) rendered inline. */
  trailingSlot?: React.ReactNode;
}

const AU_PER_LY = LY_METERS / AU_METERS;

function estimateDistanceLy(mode: ViewMode, distUnits: number): number {
  const d = Math.max(0.01, Number.isFinite(distUnits) ? distUnits : 1);
  switch (mode) {
    case 'solar': {
      // Frozen camera mapping: TRUE_AU_SCENE_UNITS = 18.0 up to 233.3 AU clamp
      if (d < 218) {
        const au = Math.max(0.05, Math.pow(d / 20.5, 1.55));
        return au / AU_PER_LY;
      }
      return d / 500;
    }
    case 'neighborhood':
      return d;
    case 'milkyway':
      return d * 560; // 1 unit ~ 0.56 kly
    case 'localgroup':
      return d * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.localgroup * 1e6;
    case 'virgo':
      return d * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.virgo * 1e6;
    case 'supercluster':
      return d * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.supercluster * 1e6;
    case 'cosmicweb':
      return d * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.cosmicweb * 1e6;
    case 'universe':
      return d * EXTRAGALACTIC_TIER_SCALES_MLY_PER_UNIT.universe * 1e6;
    default:
      return d;
  }
}

function getTierProvenanceCaption(mode: ViewMode): string | null {
  switch (mode) {
    case 'neighborhood':
      return 'HYG v4 (CC BY-SA 4.0) / Gaia DR3 · J2000 Galactic XYZ';
    case 'milkyway':
      return 'Barred-spiral model after GLIMPSE/Spitzer — arm geometry illustrative';
    case 'localgroup':
    case 'virgo':
    case 'supercluster':
      return 'Measured CF4 / 2MRS / NED · Galactic Y-up frame';
    case 'cosmicweb':
    case 'universe':
      return 'Measured CF4/2MRS · Modeled flat ΛCDM (>1.4 Gly) · 90.44 Gly CMB / 93.0 Gly horizon';
    default:
      return null;
  }
}

export const CosmicScaleBar: React.FC<CosmicScaleBarProps> = ({
  viewMode,
  cameraDistanceUnits,
  selectedId,
  tour,
  fovDeg = 50,
  onToggleTour,
  onStartUniverseToEarth,
  onToggleDirection,
  onCycleSpeed,
  onSeekLogU,
  onSelectCheckpoint,
  trailingSlot,
}) => {
  const isOnLadder =
    viewMode === 'solar' ||
    viewMode === 'neighborhood' ||
    viewMode === 'milkyway' ||
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe';

  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined'
      ? { w: window.innerWidth, h: Math.max(1, window.innerHeight) }
      : { w: 1280, h: 720 }
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewport({ w: window.innerWidth, h: Math.max(1, window.innerHeight) });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const logU = useMemo(
    () => (isOnLadder ? cameraToCosmicLogU(viewMode, cameraDistanceUnits) : 0.54),
    [isOnLadder, viewMode, cameraDistanceUnits]
  );

  const [showStory, setShowStory] = useState(false);

  const readout = useMemo(
    () => formatCosmicReadout(viewMode, cameraDistanceUnits, selectedId),
    [viewMode, cameraDistanceUnits, selectedId]
  );

  const story = useMemo(() => getScaleStoryForLogU(logU), [logU]);

  // Horizontal frame width in light-years: 2 * d * tan(fov/2) * aspect
  const viewSpanLy = useMemo(() => {
    const distLy = estimateDistanceLy(viewMode, cameraDistanceUnits);
    const halfFovRad = ((Math.max(20, Math.min(110, fovDeg)) * Math.PI) / 180) * 0.5;
    const aspect = viewport.w / Math.max(1, viewport.h);
    return 2 * distLy * Math.tan(halfFovRad) * aspect;
  }, [viewMode, cameraDistanceUnits, fovDeg, viewport.w, viewport.h]);

  const metricRuler = useMemo(
    () => computeMetricScaleRuler(viewSpanLy, viewport.w, 48, Math.min(480, Math.round(viewport.w * 0.65))),
    [viewSpanLy, viewport.w]
  );

  const provenanceCaption = getTierProvenanceCaption(viewMode);

  const activeCheckpointId = useMemo(() => {
    if (!isOnLadder) return '';
    if (viewMode === 'solar' && selectedId === 'earth' && cameraDistanceUnits < 14) {
      return 'earth';
    }
    let best = COSMIC_CHECKPOINTS[0];
    let bestDist = Infinity;
    for (const cp of COSMIC_CHECKPOINTS) {
      const d = Math.abs(cp.u - logU);
      if (d < bestDist) {
        bestDist = d;
        best = cp;
      }
    }
    return best.id;
  }, [isOnLadder, viewMode, selectedId, cameraDistanceUnits, logU]);

  const sliderVal = Math.round(logU * 1000);

  return (
    <div
      data-testid="cosmic-scale-bar"
      className="glass-bottom-bar relative w-full z-10 pointer-events-auto px-3 sm:px-5 pt-1.5 pb-1.5 select-none"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col gap-1">
        {/* Compact centered white double-headed metric scale ruler (←—— N unit ——→) */}
        <div
          data-testid="metric-scale-ruler"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 leading-none"
        >
          <div className="flex items-center gap-2">
            <div
              className="relative flex items-center justify-between text-white/85"
              style={{ width: `${Math.min(180, Math.max(72, Math.round(metricRuler.arrowWidthPx * 0.65)))}px` }}
              aria-label={`Horizontal scale ruler: ${metricRuler.label}`}
            >
              <svg width="6" height="8" viewBox="0 0 7 9" fill="none" className="shrink-0" aria-hidden="true">
                <path d="M6.5 1L1.5 4.5L6.5 8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="flex-1 h-[1px] bg-white/80" />
              <svg width="6" height="8" viewBox="0 0 7 9" fill="none" className="shrink-0" aria-hidden="true">
                <path d="M0.5 1L5.5 4.5L0.5 8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <span
              data-testid="metric-scale-ruler-label"
              className="font-mono tabular-nums text-[10.5px] sm:text-[11px] tracking-[0.05em] text-white/95 whitespace-nowrap"
            >
              {metricRuler.label}
            </span>
          </div>
          {provenanceCaption && (
            <span
              data-testid="tier-provenance-caption"
              className="hidden md:inline font-mono text-[9.5px] tracking-wide text-slate-400/90 truncate max-w-[520px]"
            >
              {provenanceCaption}
            </span>
          )}
        </div>

        {isOnLadder && showStory && (
          <div
            data-testid="scale-story-caption"
            className="hidden sm:flex items-baseline justify-between gap-4 py-1 border-y border-white/[0.08] text-[11.5px] leading-snug"
          >
            <div className="min-w-0 truncate flex items-baseline gap-2">
              <span className="font-display font-semibold tracking-tight text-white shrink-0">
                {story.title}
              </span>
              <span className="text-slate-500 shrink-0" aria-hidden="true">·</span>
              <span className="text-slate-300 truncate">{story.comparison}</span>
            </div>
            <span className="font-mono tabular-nums text-[10px] tracking-wider text-slate-300 whitespace-nowrap shrink-0">
              {story.scaleLabel}
            </span>
          </div>
        )}

        {/* Compact controls & unboxed tabular-nums cosmic readout */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[11px] leading-none">
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={onToggleTour}
              data-testid="cosmic-tour-toggle"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                tour.playing
                  ? 'bg-white/15 border-white/40 text-white'
                  : 'bg-white/[0.05] border-white/[0.14] text-slate-100 hover:bg-white/[0.12] hover:text-white'
              }`}
              title={tour.playing ? 'Pause Auto-Zoom Tour' : 'Start Continuous Cosmic Auto-Zoom Tour'}
            >
              {tour.playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{tour.playing ? 'Pause' : 'Auto-Zoom'}</span>
            </button>

            {onStartUniverseToEarth && (
              <button
                type="button"
                data-testid="universe-to-earth-btn"
                onClick={onStartUniverseToEarth}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-violet-400/35 bg-violet-500/15 hover:bg-violet-500/25 text-violet-100 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
                title="Jump to the Observable Universe and glide continuously inward to Earth"
              >
                <ArrowDownToDot className="w-3 h-3" aria-hidden="true" />
                <span className="hidden xs:inline">Universe → Earth</span>
                <span className="xs:hidden">U→E</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDirection}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.1] text-slate-200 text-[10px] font-mono tracking-wide cursor-pointer"
              title="Toggle zoom tour direction"
            >
              {tour.direction === 'out' ? (
                <>
                  <span>Out</span>
                  <ArrowRight className="w-2.5 h-2.5 text-slate-300" />
                </>
              ) : (
                <>
                  <ArrowLeft className="w-2.5 h-2.5 text-violet-300" />
                  <span>In</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              className="px-2 py-1 rounded border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.1] text-slate-200 text-[10px] font-mono tabular-nums cursor-pointer"
              title="Cycle tour zoom speed"
            >
              {tour.speed}×
            </button>

            <button
              type="button"
              onClick={() => onSelectCheckpoint(COSMIC_CHECKPOINTS[0])}
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white text-[10px] tracking-wide cursor-pointer"
              title="Return to Earth"
            >
              <Compass className="w-3 h-3 text-slate-300" aria-hidden="true" />
              <span>Earth</span>
            </button>

            <button
              type="button"
              onClick={() => setShowStory((s) => !s)}
              aria-pressed={showStory}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] tracking-wide cursor-pointer ${
                showStory
                  ? 'bg-white/15 border-white/35 text-white'
                  : 'bg-white/[0.03] border-white/[0.12] text-slate-400 hover:text-slate-100'
              }`}
              title="Toggle scale narrative caption"
            >
              <BookOpen className="w-3 h-3" aria-hidden="true" />
              <span className="hidden lg:inline">Notes</span>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 font-mono tabular-nums text-[10.5px] shrink-0 ml-auto">
            <span className="text-white font-medium whitespace-nowrap">{readout.distanceText}</span>
            <span className="text-white/25 hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-slate-300 hidden sm:inline whitespace-nowrap">{readout.lightTimeText}</span>
            <span className="text-white/25 hidden md:inline" aria-hidden="true">·</span>
            <span className="text-slate-400 text-[10px] hidden md:inline whitespace-nowrap">{readout.tierText}</span>
            {trailingSlot}
          </div>
        </div>

        {/* Logarithmic scale rail + 9 clickable checkpoints */}
        <div className="relative pt-0.5">
          <div className="relative flex items-center h-3">
            <div className="w-full h-[2px] bg-white/15 overflow-hidden pointer-events-none">
              <div
                className="h-full bg-gradient-to-r from-slate-200 via-slate-300 to-violet-400 transition-[width] duration-75"
                style={{ width: `${Math.max(0, Math.min(100, logU * 100))}%` }}
              />
            </div>

            {COSMIC_CHECKPOINTS.map((cp) => (
              <span
                key={`tick-${cp.id}`}
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2px] h-[6px] pointer-events-none ${
                  cp.u <= logU + 0.005 ? 'bg-white' : 'bg-white/28'
                }`}
                style={{ left: `${cp.u * 100}%` }}
              />
            ))}

            <input
              type="range"
              aria-label="Cosmic logarithmic scale from Earth to Observable Universe"
              min={0}
              max={1000}
              step={1}
              value={sliderVal}
              onChange={(e) => onSeekLogU(Number(e.target.value) / 1000)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
            />

            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white ring-1 ring-black pointer-events-none"
              style={{ left: `${Math.max(0, Math.min(100, logU * 100))}%` }}
            />
          </div>

          <div className="relative h-3.5 mt-0.5">
            {COSMIC_CHECKPOINTS.map((cp, idx) => {
              const isActive = cp.id === activeCheckpointId;
              const showOnMobile =
                cp.id === 'earth' ||
                cp.id === 'milkyway' ||
                cp.id === 'laniakea' ||
                cp.id === 'universe';
              const alignClass =
                idx === 0
                  ? 'translate-x-0 text-left'
                  : idx === COSMIC_CHECKPOINTS.length - 1
                    ? '-translate-x-full text-right'
                    : '-translate-x-1/2 text-center';
              return (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => onSelectCheckpoint(cp)}
                  data-testid={`cosmic-cp-${cp.id}`}
                  style={{ left: `${cp.u * 100}%` }}
                  className={`absolute top-0 ${showOnMobile ? 'inline-block' : 'hidden sm:inline-block'} ${alignClass} text-[9.5px] sm:text-[10px] font-mono tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white font-semibold'
                      : 'text-slate-300/75 hover:text-white'
                  }`}
                >
                  {cp.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
