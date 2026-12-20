import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Flame,
  Gauge,
  Globe2,
  Link2,
  Pause,
  Play,
  Satellite,
  Scale,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  REGIONS_BY_ID,
  SPACECRAFT_BY_ID,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { dateToJulianDate } from '../astronomy/ephemeris';
import {
  FLAG_META,
  RenderingFlagKey,
  resolveRenderingFlags,
  setRenderingFlagOverride,
} from '../three/featureFlags';
import { VIZ_FILL_DISCLOSURE } from '../three/pr45Runtime';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';
import {
  DOCK_BAR_MOTION,
  DOCK_COLLAPSED_CHIP_MOTION,
  POPOVER_TRAY_MOTION,
} from '../utils/panelMotion';
import {
  CameraMode,
  CameraPresetKind,
  DeepSpaceStage,
  ExposureMode,
  MilkyWayZoomKind,
  ViewMode,
} from '../three/SolarSystemCanvas';

export interface SpeedPreset {
  id: string;
  label: string;
  daysPerSec: number;
}

export const SPEED_PRESETS: SpeedPreset[] = [
  { id: 'realtime', label: 'Real 1×', daysPerSec: 1 / 86400 },
  { id: '1hr', label: '1 hr/s', daysPerSec: 1 / 24 },
  { id: '1day', label: '1 day/s', daysPerSec: 1 },
  { id: '1wk', label: '1 wk/s', daysPerSec: 7 },
  { id: '1mo', label: '1 mo/s', daysPerSec: 30 },
  { id: '1yr', label: '1 yr/s', daysPerSec: 365.25 },
];

const EPOCH_MIN_JD = dateToJulianDate(new Date(Date.UTC(1750, 0, 1)));
const EPOCH_MAX_JD = dateToJulianDate(new Date(Date.UTC(2250, 0, 1)));

type ActivePopover = 'explore' | 'time' | 'physics' | null;

interface ControlDockProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  flySpeed: number;
  isPlaying: boolean;
  speedDaysPerSec: number;
  currentJulianDate: number;
  currentYear: number;
  selectedId: CelestialBodyId | null;
  showSolarFlares: boolean;
  trueScalePlanets?: boolean;
  onToggleTrueScalePlanets?: () => void;
  exposureMode: ExposureMode;
  showSpacetimeMatrix: boolean;
  matrixWarpStrength: number;
  collapsed: boolean;
  onTogglePlay: () => void;
  onChangeSpeed: (daysPerSec: number) => void;
  onScrubEpoch: (jd: number) => void;
  onVisitBody: (id: CelestialBodyId) => void;
  onReturnOverview: () => void;
  onToggleSolarFlares: () => void;
  onToggleExposureMode: () => void;
  onToggleSpacetimeMatrix: () => void;
  onChangeMatrixWarp: (strength: number) => void;
  onMilkyWayZoom: (kind: MilkyWayZoomKind) => void;
  onToggleCollapsed: () => void;
  onSelectPreset: (preset: CameraPresetKind) => void;
  onTriggerDestinationWarp: (stage: DeepSpaceStage) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onHistoryBack?: () => void;
  onHistoryForward?: () => void;
  eventTimelineOpen?: boolean;
  onToggleEventTimeline?: () => void;
  onOpenScaleCompare?: () => void;
  onCopyViewLink?: () => void;
  onEnterZenMode?: () => void;
}

const REALTIME_DAYS_PER_SEC = 1 / 86400;

function formatSpeedLabel(daysPerSec: number): string {
  const sign = daysPerSec < 0 ? '−' : '';
  const abs = Math.abs(daysPerSec);
  if (abs === 0) return '0× Paused';
  const ratioToLive = abs / REALTIME_DAYS_PER_SEC;
  if (ratioToLive < 0.92) return `${sign}${ratioToLive.toFixed(2)}×`;
  if (ratioToLive <= 1.08) return `${sign}1× Live`;
  if (abs < 1 / 24) return `${sign}${Math.round(abs * 1440)} min/s`;
  if (abs < 1) return `${sign}${(abs * 24).toFixed(abs < 0.1 ? 1 : 0)} hr/s`;
  if (abs < 14) return `${sign}${abs.toFixed(abs < 2 ? 1 : 0)} d/s`;
  if (abs < 60) return `${sign}${(abs / 7).toFixed(0)} wk/s`;
  return `${sign}${(abs / 365.25).toFixed(1)} yr/s`;
}

function getSelectedDisplayName(selectedId: CelestialBodyId | null): string | null {
  if (!selectedId) return null;
  if (selectedId in CELESTIAL_BODIES) {
    return CELESTIAL_BODIES[selectedId as keyof typeof CELESTIAL_BODIES].name;
  }
  if (selectedId in SPACECRAFT_BY_ID) {
    return SPACECRAFT_BY_ID[selectedId as keyof typeof SPACECRAFT_BY_ID].name;
  }
  if (selectedId in COMETS_BY_ID) {
    return COMETS_BY_ID[selectedId as keyof typeof COMETS_BY_ID].name;
  }
  if (selectedId in REGIONS_BY_ID) {
    return REGIONS_BY_ID[selectedId as keyof typeof REGIONS_BY_ID].name;
  }
  if (selectedId === 'solar-galactic') return 'Orion Spur';
  if (selectedId === 'sagittarius-a') return 'Sagittarius A*';
  if (selectedId === 'ton618') return 'TON 618';
  if (selectedId in EXOTIC_BODIES_BY_ID) {
    return EXOTIC_BODIES_BY_ID[selectedId as keyof typeof EXOTIC_BODIES_BY_ID].name;
  }
  return null;
}

const PLANET_IDS = BODY_ORDER.filter(
  (id) => !['ceres', 'pluto', 'haumea', 'makemake', 'eris'].includes(id)
);
const DWARF_IDS = BODY_ORDER.filter((id) =>
  ['ceres', 'pluto', 'haumea', 'makemake', 'eris'].includes(id)
);

const ControlDockInner: React.FC<ControlDockProps> = ({
  viewMode,
  cameraMode,
  flySpeed,
  isPlaying,
  speedDaysPerSec,
  currentJulianDate,
  currentYear,
  selectedId,
  showSolarFlares,
  trueScalePlanets,
  onToggleTrueScalePlanets,
  exposureMode,
  showSpacetimeMatrix,
  matrixWarpStrength,
  collapsed,
  onTogglePlay,
  onChangeSpeed,
  onScrubEpoch,
  onVisitBody,
  onReturnOverview,
  onToggleSolarFlares,
  onToggleExposureMode,
  onToggleSpacetimeMatrix,
  onChangeMatrixWarp,
  onMilkyWayZoom,
  onToggleCollapsed,
  onSelectPreset,
  onTriggerDestinationWarp,
  onChangeViewMode,
  canGoBack = false,
  canGoForward = false,
  onHistoryBack,
  onHistoryForward,
  eventTimelineOpen = false,
  onToggleEventTimeline,
  onOpenScaleCompare,
  onCopyViewLink,
  onEnterZenMode,
}) => {
  const [openPopover, setOpenPopover] = useState<ActivePopover>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
    };
  }, []);

  useEffect(() => {
    if (!openPopover) return;
    return registerEscapeHandler('control-dock-popover', ESCAPE_PRIORITY.POPOVER, () => {
      setOpenPopover(null);
      return true;
    });
  }, [openPopover]);

  useEffect(() => {
    if (collapsed) setOpenPopover(null);
  }, [collapsed]);

  const isGalaxy = viewMode === 'milkyway';
  const isTon618 = viewMode === 'ton618';
  const isExoticHero =
    viewMode === 'pulsar' || viewMode === 'neutron-star' || viewMode === 'stephenson-218';
  const isSolar = viewMode === 'solar';

  const isReversed = speedDaysPerSec < 0;
  const speedDir = isReversed ? -1 : 1;
  const minLog = Math.log10(1 / 86400);
  const maxLog = Math.log10(365.25);
  const sliderVal = Math.max(
    0,
    Math.min(
      100,
      ((Math.log10(Math.max(1 / 86400, Math.abs(speedDaysPerSec))) - minLog) / (maxLog - minLog)) * 100
    )
  );
  const epochVal = Math.max(
    0,
    Math.min(100, ((currentJulianDate - EPOCH_MIN_JD) / (EPOCH_MAX_JD - EPOCH_MIN_JD)) * 100)
  );

  const selectedLabel = getSelectedDisplayName(selectedId);

  const togglePop = (name: ActivePopover) => {
    setOpenPopover((prev) => (prev === name ? null : name));
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {collapsed ? (
        <motion.div
          key="dock-collapsed-chip"
          {...DOCK_COLLAPSED_CHIP_MOTION}
          className="relative z-20 pointer-events-none flex justify-center"
        >
          <button
            type="button"
            data-testid="dock-collapse-toggle"
            onClick={onToggleCollapsed}
            aria-label="Show controls bar"
            className="pointer-events-auto glass-panel rounded-full px-3.5 py-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200 hover:text-white hover:border-white/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <ChevronUp className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Controls</span>
          </button>
        </motion.div>
      ) : (
        <motion.div
          key="dock-expanded"
          {...DOCK_BAR_MOTION}
          ref={containerRef}
          data-testid="control-dock"
          className="relative z-20 pointer-events-none max-w-[calc(100vw-1rem)] flex flex-col items-center gap-2"
        >
          {/* Progressive Disclosure Popover Tray (at most one open at a time) */}
          <AnimatePresence mode="wait">
            {openPopover === 'explore' && (
              <motion.div
                key="popover-explore"
                {...POPOVER_TRAY_MOTION}
                role="dialog"
                aria-label="Explore destinations"
                className="pointer-events-auto w-[min(640px,calc(100vw-2rem))] max-h-[52vh] overflow-y-auto helios-scroll glass-panel-elevated rounded-2xl p-4 text-xs"
              >
          <div className="flex items-center justify-between mb-3">
            <span className="font-display font-semibold text-sm text-white">
              {isSolar
                ? 'Explore Solar System'
                : isGalaxy
                  ? 'Milky Way & Deep Space'
                  : 'Deep Space Transit'}
            </span>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close explore menu"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isSolar ? (
            <div className="space-y-3.5">
              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">Sun & Major Planets</div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {PLANET_IDS.map((id) => {
                    const b = CELESTIAL_BODIES[id];
                    const active = selectedId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`dock-body-${id}`}
                        onClick={() => {
                          onVisitBody(id);
                          setOpenPopover(null);
                        }}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-[10px] text-left cursor-pointer ${
                          active
                            ? 'glass-control-active'
                            : 'glass-control text-slate-200 hover:text-white'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: b.accentColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">{b.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-px glass-divider" />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">Dwarf Planets & Comets</div>
                  <div className="flex flex-wrap gap-1.5">
                    {DWARF_IDS.map((id) => {
                      const b = CELESTIAL_BODIES[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`dock-body-${id}`}
                          onClick={() => {
                            onVisitBody(id);
                            setOpenPopover(null);
                          }}
                          className={`px-2.5 py-1.5 rounded-[10px] cursor-pointer ${
                            selectedId === id
                              ? 'glass-control-active'
                              : 'glass-control text-slate-300 hover:text-white'
                          }`}
                        >
                          {b.name}
                        </button>
                      );
                    })}
                    {COMET_ORDER.map((id) => (
                      <button
                        key={id}
                        type="button"
                        data-testid={`dock-body-${id}`}
                        onClick={() => {
                          onVisitBody(id);
                          setOpenPopover(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-[10px] cursor-pointer ${
                          selectedId === id
                            ? 'glass-control-active'
                            : 'glass-control text-slate-300 hover:text-white'
                        }`}
                      >
                        {COMETS_BY_ID[id].name}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">NASA 3D Spacecraft</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SPACECRAFT_ORDER.map((id) => (
                      <button
                        key={id}
                        type="button"
                        data-testid={`dock-body-${id}`}
                        onClick={() => {
                          onVisitBody(id);
                          setOpenPopover(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] cursor-pointer ${
                          selectedId === id
                            ? 'glass-control-active'
                            : 'glass-control text-slate-300 hover:text-white'
                        }`}
                      >
                        <Satellite className="w-3 h-3 text-sky-400" aria-hidden="true" />
                        <span>{SPACECRAFT_BY_ID[id].name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="h-px glass-divider" />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(['asteroid-belt', 'kuiper-belt'] as const).map((rId) => (
                    <button
                      key={rId}
                      type="button"
                      onClick={() => {
                        onVisitBody(rId);
                        setOpenPopover(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-[10px] cursor-pointer ${
                        selectedId === rId
                          ? 'glass-control-active'
                          : 'glass-control text-slate-300 hover:text-white'
                      }`}
                    >
                      {REGIONS_BY_ID[rId].name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onReturnOverview();
                    setOpenPopover(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] glass-control text-amber-300 hover:text-amber-200 cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>System Overview</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {isGalaxy && (
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">Galactic Landmarks</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onVisitBody('sagittarius-a');
                        setOpenPopover(null);
                      }}
                      className={`px-3 py-2 rounded-[10px] text-left cursor-pointer ${
                        selectedId === 'sagittarius-a'
                          ? 'glass-control-amber'
                          : 'glass-control text-slate-200'
                      }`}
                    >
                      <div className="font-medium">Sagittarius A*</div>
                      <div className="text-[11px] text-slate-400">Galactic Core · 4.3M M☉</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onVisitBody('solar-galactic');
                        setOpenPopover(null);
                      }}
                      className={`px-3 py-2 rounded-[10px] text-left cursor-pointer ${
                        selectedId === 'solar-galactic'
                          ? 'glass-control-active'
                          : 'glass-control text-slate-200'
                      }`}
                    >
                      <div className="font-medium">Orion Spur</div>
                      <div className="text-[11px] text-slate-400">Zoom in to enter Neighborhood</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeViewMode('neighborhood');
                        setOpenPopover(null);
                      }}
                      className="px-3 py-2 rounded-[10px] text-left glass-control text-teal-200 cursor-pointer"
                    >
                      <div className="font-medium inline-flex items-center gap-1">
                        <span>Nearby Stars</span>
                        <ArrowRight className="w-3 h-3" />
                      </div>
                      <div className="text-[11px] text-slate-400">Enter 3D star catalog</div>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">Deep Space Warps</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {EXOTIC_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onTriggerDestinationWarp(id);
                        setOpenPopover(null);
                      }}
                      className={`px-3 py-2 rounded-[10px] text-left cursor-pointer ${
                        viewMode === id ? 'glass-control-active' : 'glass-control text-slate-200'
                      }`}
                    >
                      <div className="font-medium truncate">{EXOTIC_BODIES_BY_ID[id].name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {id === 'pulsar' ? 'Chandra 3D' : id === 'neutron-star' ? 'Lensing' : 'Hypergiant'}
                      </div>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerDestinationWarp('ton618');
                      setOpenPopover(null);
                    }}
                    className={`px-3 py-2 rounded-[10px] text-left cursor-pointer ${
                      viewMode === 'ton618' ? 'glass-control-active' : 'glass-control text-slate-200'
                    }`}
                  >
                    <div className="font-medium truncate">TON 618</div>
                    <div className="text-[11px] text-slate-400 truncate">Kerr Quasar</div>
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}

      {openPopover === 'time' && (
        <motion.div
          key="popover-time"
          {...POPOVER_TRAY_MOTION}
          role="dialog"
          aria-label="Simulation time and epoch controls"
          className="pointer-events-auto w-[min(420px,calc(100vw-2rem))] glass-panel-elevated rounded-2xl p-4 text-xs space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <span className="font-display font-semibold text-sm text-white">Time & Epoch</span>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close time panel"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] gap-2">
              <span className="text-slate-400">Orbital Speed</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeSpeed(-speedDaysPerSec)}
                  aria-pressed={isReversed}
                  title="Reverse orbital time direction (great for observing retrograde motion)"
                  className={`px-2 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                    isReversed ? 'glass-control-amber' : 'glass-control text-slate-300'
                  }`}
                >
                  {isReversed ? '◀ Reverse' : 'Forward ▶'}
                </button>
                <span className="font-mono tabular-nums text-sky-300">
                  {formatSpeedLabel(speedDaysPerSec)}
                </span>
              </div>
            </div>
            <input
              type="range"
              aria-label="Simulation orbital speed"
              min={0}
              max={100}
              step={0.5}
              value={sliderVal}
              onChange={(e) => {
                const pct = Number(e.target.value) / 100;
                onChangeSpeed(speedDir * Math.pow(10, minLog + pct * (maxLog - minLog)));
              }}
              className="celestial-slider w-full"
            />
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 pt-0.5">
              {SPEED_PRESETS.map((p) => {
                const active = Math.abs(Math.abs(speedDaysPerSec) - p.daysPerSec) / Math.max(p.daysPerSec, 1e-6) < 0.08;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChangeSpeed(speedDir * p.daysPerSec)}
                    className={`px-1.5 py-1.5 rounded-[8px] font-mono text-[10px] tabular-nums cursor-pointer ${
                      active ? 'glass-control-active' : 'glass-control text-slate-300'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {isSolar && (
            <>
              <div className="h-px glass-divider" />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Epoch Scrubber (1750–2250 · VSOP87)</span>
                  <span className="font-mono tabular-nums text-amber-300">
                    {currentYear < 0 ? `${Math.abs(currentYear)} BC` : `${currentYear} AD`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Scrub simulation epoch year"
                  min={0}
                  max={100}
                  step={0.1}
                  value={epochVal}
                  onChange={(e) => {
                    const pct = Number(e.target.value) / 100;
                    onScrubEpoch(EPOCH_MIN_JD + pct * (EPOCH_MAX_JD - EPOCH_MIN_JD));
                  }}
                  className="celestial-slider w-full"
                />
                <div className="flex items-center justify-between gap-1 pt-0.5">
                  {[
                    { label: '1054 AD', yr: 1054 },
                    { label: '1750', yr: 1750 },
                    { label: 'J2000', yr: 2000 },
                    { label: '2250', yr: 2250 },
                    { label: '3000 AD', yr: 3000 },
                  ].map((q) => (
                    <button
                      key={q.yr}
                      type="button"
                      onClick={() => {
                        const d = new Date(0);
                        d.setUTCFullYear(q.yr, 0, 1);
                        onScrubEpoch(dateToJulianDate(d));
                      }}
                      className="flex-1 px-1 py-1 rounded font-mono text-[9.5px] text-slate-300 glass-control hover:text-white cursor-pointer"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </motion.div>
      )}

      {openPopover === 'physics' && (
        <motion.div
          key="popover-physics"
          {...POPOVER_TRAY_MOTION}
          role="dialog"
          aria-label="Physics and camera options"
          className="pointer-events-auto w-[min(360px,calc(100vw-2rem))] glass-panel-elevated rounded-2xl p-4 text-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="font-display font-semibold text-sm text-white">Physics & Optics</span>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close physics panel"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            {isSolar && (
              <button
                type="button"
                onClick={onToggleSolarFlares}
                aria-pressed={showSolarFlares}
                className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] glass-control text-slate-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Solar Prominences & Flares</span>
                </span>
                <span className={`font-mono text-[11px] ${showSolarFlares ? 'text-amber-300' : 'text-slate-500'}`}>
                  {showSolarFlares ? 'On' : 'Off'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleExposureMode}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] glass-control text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Sun className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Exposure Model</span>
              </span>
              <span className="font-mono text-[11px] text-sky-300">
                {exposureMode === 'auto-hdr' ? 'Auto HDR' : '1/r² Physical'}
              </span>
            </button>
            <p className="px-1 -mt-1 text-[10px] leading-snug text-slate-400/90">
              {exposureMode === 'auto-hdr'
                ? 'Focal-AU auto-exposure HDR over inverse-square 1/r² flux with subtle dark-side fill — outer worlds lift naturally as you visit them.'
                : 'Uncompensated inverse-square 1/r² solar flux — authentic deep-twilight contrast across outer giants.'}
            </p>

            {onToggleTrueScalePlanets && viewMode === 'solar' && (
              <button
                type="button"
                onClick={onToggleTrueScalePlanets}
                aria-pressed={Boolean(trueScalePlanets)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] glass-control text-slate-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Globe2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  <span>Planet Scale</span>
                </span>
                <span className={`font-mono text-[11px] ${trueScalePlanets ? 'text-sky-300' : 'text-slate-400'}`}>
                  {trueScalePlanets ? 'True Ratio' : 'Readable'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSpacetimeMatrix}
              aria-pressed={showSpacetimeMatrix}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[10px] glass-control text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Box className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                <span>3D Spacetime Matrix</span>
              </span>
              <span className={`font-mono text-[11px] ${showSpacetimeMatrix ? 'text-cyan-300' : 'text-slate-500'}`}>
                {showSpacetimeMatrix ? 'On' : 'Off'}
              </span>
            </button>

            {showSpacetimeMatrix && (
              <div className="px-1 pt-1 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Curvature Strength</span>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {matrixWarpStrength.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Spacetime curvature warp strength"
                  min={0.2}
                  max={2.6}
                  step={0.1}
                  value={matrixWarpStrength}
                  onChange={(e) => onChangeMatrixWarp(Number(e.target.value))}
                  className="celestial-slider w-full"
                />
              </div>
            )}
          </div>

          <div className="h-px glass-divider" />

          <div>
            <div className="text-[11px] text-slate-400 mb-1.5">Camera Angles</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'ecliptic-top', label: 'Top' },
                  { id: 'ecliptic-edge', label: 'Edge' },
                  { id: 'north-pole', label: 'North' },
                  { id: 'apex', label: '3/4' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectPreset(p.id);
                    setOpenPopover(null);
                  }}
                  className="py-1.5 rounded-[8px] glass-control text-[11px] text-slate-200 hover:text-white cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-px glass-divider" />

          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-400">
              Rendering Pipeline Overrides (reload applies)
            </div>
            {(Object.keys(FLAG_META) as RenderingFlagKey[]).map((key) => {
              const cur = resolveRenderingFlags()[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setRenderingFlagOverride(key, !cur);
                    window.location.reload();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] glass-control text-[11px] text-slate-200 hover:text-white cursor-pointer"
                >
                  <span className="truncate">{FLAG_META[key].label}</span>
                  <span className={`font-mono text-[10px] ${cur ? 'text-emerald-300' : 'text-slate-400'}`}>
                    {cur ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
            <p className="text-[10px] font-mono text-slate-400/90 leading-snug pt-0.5">
              {VIZ_FILL_DISCLOSURE}
            </p>
          </div>

          {cameraMode === 'free' && (
            <div className="text-[11px] text-slate-400 font-mono tabular-nums pt-0.5">
              Free-fly thrust: {flySpeed.toFixed(1)} u/s · WASD + scroll to adjust
            </div>
          )}
        </motion.div>
      )}
          </AnimatePresence>

      {/* Slim Single-Row Floating Frosted Glass Dock */}
      <div className="pointer-events-auto glass-panel rounded-full px-1.5 py-1 flex items-center gap-1 text-xs max-w-[calc(100vw-1rem)] overflow-x-auto scrollbar-none">
        {/* Group 1: Playback & Epoch */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="play-pause-btn"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause simulation (Space)' : 'Resume simulation (Space)'}
            aria-label={isPlaying ? 'Pause simulation' : 'Resume simulation'}
            className={`w-8 h-8 rounded-[10px] inline-flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
              isPlaying
                ? 'glass-control-active'
                : 'glass-control text-slate-200 hover:text-white'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          <button
            type="button"
            data-testid="dock-time-btn"
            onClick={() => togglePop('time')}
            aria-expanded={openPopover === 'time'}
            className={`h-8 px-2.5 rounded-[10px] inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
              openPopover === 'time'
                ? 'glass-control-active'
                : 'glass-control text-slate-200 hover:text-white'
            }`}
          >
            <Gauge className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{formatSpeedLabel(speedDaysPerSec)}</span>
            {isSolar && (
              <>
                <span className="text-slate-500 hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-slate-300 hidden sm:inline">{currentYear}</span>
              </>
            )}
          </button>
        </div>

        <span className="w-px h-4 glass-divider shrink-0 mx-0.5" aria-hidden="true" />

        {/* Group 2: Explore, Presets, Optics & Events */}
        <div className="flex items-center gap-1 shrink-0">
          {isGalaxy ? (
            <div className="flex items-center gap-1">
              {(
                [
                  { kind: 'core', label: 'Core' },
                  { kind: 'disk', label: 'Disk' },
                  { kind: 'halo', label: 'Halo' },
                ] as const
              ).map((z) => (
                <button
                  key={z.kind}
                  type="button"
                  onClick={() => onMilkyWayZoom(z.kind)}
                  className="h-8 px-2.5 rounded-[10px] glass-control text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
                >
                  {z.label}
                </button>
              ))}
            </div>
          ) : isTon618 || isExoticHero ? (
            <div className="flex items-center gap-1">
              {(isTon618
                ? ([
                    { preset: 'ton618-core', label: 'Core' },
                    { preset: 'ton618-disk', label: 'Disk' },
                    { preset: 'ton618-jet', label: 'Jet' },
                  ] as const)
                : ([
                    { preset: 'hero-core', label: 'Core' },
                    { preset: 'hero-disk', label: 'Shell' },
                    { preset: 'hero-companion', label: 'Wide' },
                  ] as const)
              ).map((p) => (
                <button
                  key={p.preset}
                  type="button"
                  onClick={() => onSelectPreset(p.preset)}
                  className="h-8 px-2.5 rounded-[10px] glass-control text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : null}

          <button
            type="button"
            data-testid="dock-explore-btn"
            onClick={() => togglePop('explore')}
            aria-expanded={openPopover === 'explore'}
            className={`h-8 px-3 rounded-[10px] inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
              openPopover === 'explore'
                ? 'glass-control-active'
                : 'glass-control text-slate-100 hover:text-white'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{selectedLabel ?? (isSolar ? 'Explore' : 'Destinations')}</span>
          </button>

          <button
            type="button"
            data-testid="dock-physics-btn"
            onClick={() => togglePop('physics')}
            aria-expanded={openPopover === 'physics'}
            title="Physics overlays, exposure & camera angles"
            className={`h-8 px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
              openPopover === 'physics' || showSpacetimeMatrix
                ? 'glass-control-active'
                : 'glass-control text-slate-200 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Optics</span>
          </button>

          {isSolar && onToggleEventTimeline && (
            <button
              type="button"
              data-testid="dock-events-btn"
              onClick={onToggleEventTimeline}
              aria-pressed={eventTimelineOpen}
              title="Astronomical event timeline (eclipses, Europa Clipper, 67P)"
              aria-label="Toggle event timeline"
              className={`h-8 px-2.5 rounded-[10px] inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
                eventTimelineOpen
                  ? 'glass-control-active'
                  : 'glass-control text-slate-300 hover:text-white'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Events</span>
            </button>
          )}
        </div>

        <span className="w-px h-4 glass-divider shrink-0 mx-0.5" aria-hidden="true" />

        {/* Group 3: Secondary Utilities */}
        <div className="flex items-center gap-1 shrink-0">
          {onOpenScaleCompare && (
            <button
              type="button"
              data-testid="dock-compare-btn"
              onClick={onOpenScaleCompare}
              title="Compare planet & moon diameters side-by-side"
              aria-label="Open scale compare"
              className="w-8 h-8 rounded-[10px] inline-flex items-center justify-center glass-control text-slate-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <Scale className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {(onHistoryBack || onHistoryForward) && (
            <div className="hidden sm:flex items-center gap-0.5">
              <button
                type="button"
                data-testid="dock-history-back-btn"
                onClick={onHistoryBack}
                disabled={!canGoBack}
                title="Previous view (Alt+←)"
                aria-label="Previous camera view"
                className="w-7 h-8 rounded-[9px] inline-flex items-center justify-center glass-control text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="dock-history-forward-btn"
                onClick={onHistoryForward}
                disabled={!canGoForward}
                title="Next view (Alt+→)"
                aria-label="Next camera view"
                className="w-7 h-8 rounded-[9px] inline-flex items-center justify-center glass-control text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {onCopyViewLink && (
            <button
              type="button"
              data-testid="dock-copy-link-btn"
              onClick={onCopyViewLink}
              title="Copy shareable deep link to this view & epoch"
              aria-label="Copy shareable view link"
              className="w-8 h-8 rounded-[10px] inline-flex items-center justify-center glass-control text-slate-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {onEnterZenMode && (
            <button
              type="button"
              data-testid="dock-zen-btn"
              onClick={onEnterZenMode}
              title="Zen Mode — hide all UI (Z)"
              aria-label="Enter Zen Mode"
              className="w-8 h-8 rounded-[10px] inline-flex items-center justify-center glass-control text-slate-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid="dock-collapse-toggle"
            onClick={onToggleCollapsed}
            title="Hide controls bar (H)"
            aria-label="Hide controls bar"
            className="w-7 h-8 rounded-[10px] inline-flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const ControlDock = React.memo(ControlDockInner);
