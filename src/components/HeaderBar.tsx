import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Box,
  ChevronDown,
  Compass,
  Globe,
  Info,
  Layers,
  Monitor,
  Navigation,
  Orbit,
  Palette,
  Radio,
  Rocket,
  RotateCcw,
  SlidersHorizontal,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraMode, GraphicsTheme, ViewMode } from '../three/SolarSystemCanvas';
import {
  RESOLUTION_PRESETS,
  type ResolutionPreset,
  type ResolutionStatus,
} from '../three/displayResolution';
import {
  QUALITY_TIER_KNOBS,
  QUALITY_TIER_ORDER,
  type QualityOverride,
  type QualityTier,
} from '../three/frameBudget';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface HeaderBarProps {
  isLiveMode: boolean;
  viewMode: ViewMode;
  cameraMode: CameraMode;
  helicalMode: boolean;
  graphicsTheme: GraphicsTheme;
  resolutionPreset: ResolutionPreset;
  resolutionStatus?: ResolutionStatus | null;
  fourKSupported: boolean;
  fourKReason: string;
  onChangeResolutionPreset: (preset: ResolutionPreset) => void;
  qualityOverride: QualityOverride;
  qualityStatus?: {
    tier: QualityTier;
    autoTier: QualityTier;
    renderScale: number;
    probeMs: number;
  } | null;
  onChangeQualityOverride: (mode: QualityOverride) => void;
  showOrbits: boolean;
  showGuides: boolean;
  showIllustrative: boolean;
  showBelts: boolean;
  showLabels: boolean;
  showGravityWell: boolean;
  showSpacetimeMatrix: boolean;
  showVectors: boolean;
  showConstellations: boolean;
  hasSelection: boolean;
  audioMuted: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleCameraMode: () => void;
  spaceshipActive: boolean;
  onToggleSpaceship: () => void;
  onToggleHelical: () => void;
  onCycleTheme: () => void;
  onToggleOrbits: () => void;
  onToggleGuides: () => void;
  onToggleIllustrative: () => void;
  onToggleBelts: () => void;
  onToggleLabels: () => void;
  onToggleGravityWell: () => void;
  onToggleSpacetimeMatrix: () => void;
  onToggleVectors: () => void;
  onToggleConstellations: () => void;
  onToggleAudioMute: () => void;
  onReturnOverview: () => void;
  liveFeedsOpen: boolean;
  onToggleLiveFeeds: () => void;
  exoplanetsOpen: boolean;
  exoplanetActive: boolean;
  onToggleExoplanets: () => void;
  togetherOpen: boolean;
  roomPeerCount: number;
  onToggleTogether: () => void;
  bookmarksOpen: boolean;
  onToggleBookmarks: () => void;
  toolsOpen: boolean;
  onToggleTools: () => void;
  onSyncLive: () => void;
  onOpenCredits: () => void;
}



const DEEP_SPACE_ITEMS: ReadonlyArray<{
  id: ViewMode;
  testId: string;
  label: string;
  shortLabel: string;
  sub: string;
}> = [
  {
    id: 'pulsar',
    testId: 'view-pulsar-btn',
    label: 'Crab Pulsar & M1',
    shortLabel: 'Crab Pulsar',
    sub: 'Chandra 3D X-ray remnant',
  },
  {
    id: 'neutron-star',
    testId: 'view-neutron-star-btn',
    label: 'Neutron Star',
    shortLabel: 'Neutron Star',
    sub: 'Relativistic lensing core',
  },
  {
    id: 'stephenson-218',
    testId: 'view-stephenson-218-btn',
    label: 'Stephenson 2-18',
    shortLabel: 'St. 2-18',
    sub: 'Red hypergiant convection',
  },
  {
    id: 'ton618',
    testId: 'view-ton618-btn',
    label: 'TON 618 Quasar',
    shortLabel: 'TON 618',
    sub: 'Raymarched Kerr black hole',
  },
];

const COSMIC_LADDER_ITEMS: ReadonlyArray<{
  id: ViewMode;
  label: string;
  shortLabel: string;
  sub: string;
}> = [
  { id: 'localgroup', label: 'Local Group', shortLabel: 'Local Group', sub: 'Milky Way & Andromeda · 10 Mly' },
  { id: 'virgo', label: 'Virgo Supercluster', shortLabel: 'Virgo', sub: 'M87 & Local Volume · 110 Mly' },
  { id: 'supercluster', label: 'Laniakea Supercluster', shortLabel: 'Laniakea', sub: '100,000 galaxies · 520 Mly' },
  { id: 'cosmicweb', label: 'Cosmic Web', shortLabel: 'Cosmic Web', sub: 'Dark-matter filaments · 2.5 Gly' },
  { id: 'universe', label: 'Observable Universe', shortLabel: 'Universe', sub: '90.4 Gly CMB · 93 Gly horizon' },
];

const HeaderBarInner: React.FC<HeaderBarProps> = ({
  isLiveMode,
  viewMode,
  cameraMode,
  helicalMode,
  graphicsTheme,
  resolutionPreset,
  resolutionStatus,
  fourKSupported,
  fourKReason,
  onChangeResolutionPreset,
  qualityOverride,
  qualityStatus,
  onChangeQualityOverride,
  showOrbits,
  showGuides,
  showIllustrative,
  showBelts,
  showLabels,
  showGravityWell,
  showSpacetimeMatrix,
  showVectors,
  showConstellations,
  hasSelection,
  audioMuted,
  onChangeViewMode,
  onToggleCameraMode,
  spaceshipActive,
  onToggleSpaceship,
  onToggleHelical,
  onCycleTheme,
  onToggleOrbits,
  onToggleGuides,
  onToggleIllustrative,
  onToggleBelts,
  onToggleLabels,
  onToggleGravityWell,
  onToggleSpacetimeMatrix,
  onToggleVectors,
  onToggleConstellations,
  onToggleAudioMute,
  onReturnOverview,
  liveFeedsOpen,
  onToggleLiveFeeds,
  exoplanetsOpen,
  exoplanetActive,
  onToggleExoplanets,
  togetherOpen,
  roomPeerCount,
  onToggleTogether,
  bookmarksOpen,
  onToggleBookmarks,
  toolsOpen,
  onToggleTools,
  onSyncLive,
  onOpenCredits,
}) => {
  const [deepMenuOpen, setDeepMenuOpen] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [debugHighlight, setDebugHighlight] = useState(false);
  const deepRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (deepRef.current && !deepRef.current.contains(e.target as Node)) {
        setDeepMenuOpen(false);
      }
      if (layersRef.current && !layersRef.current.contains(e.target as Node)) {
        setLayersMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
    };
  }, []);

  useEffect(() => {
    if (!deepMenuOpen && !layersMenuOpen) return;
    return registerEscapeHandler('header-menus', ESCAPE_PRIORITY.POPOVER, () => {
      setDeepMenuOpen(false);
      setLayersMenuOpen(false);
      return true;
    });
  }, [deepMenuOpen, layersMenuOpen]);

  const themeLabel =
    graphicsTheme === 'vibrant' ? 'Vibrant' : graphicsTheme === 'spectral' ? 'Spectral' : 'Natural';
  const isExtragalactic =
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe';
  const isDeepSpace =
    viewMode === 'pulsar' ||
    viewMode === 'neutron-star' ||
    viewMode === 'stephenson-218' ||
    viewMode === 'ton618';
  const activeDeepItem =
    DEEP_SPACE_ITEMS.find((i) => i.id === viewMode) ??
    COSMIC_LADDER_ITEMS.find((i) => i.id === viewMode);

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-30 px-2 sm:px-5 pt-2.5 sm:pt-3">
      <div className="pointer-events-auto max-w-[1440px] mx-auto glass-panel rounded-full px-3 sm:px-5 h-12 flex items-center justify-between gap-1.5 sm:gap-5">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={onReturnOverview}
          className="font-display text-[15px] sm:text-[17px] font-semibold tracking-tight text-white hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 focus-visible:outline-offset-4 rounded"
        >
          Helios
        </button>

        {/* Zone 2: Clean Single-Line Typographic Stage Navigation */}
        <nav
          aria-label="Cosmic scale stages"
          className="flex items-center gap-1.5 sm:gap-3 lg:gap-4 text-[11px] lg:text-xs font-medium min-w-0 py-1"
        >
          <button
            type="button"
            data-testid="view-solar-btn"
            onClick={() => onChangeViewMode('solar')}
            aria-pressed={viewMode === 'solar'}
            className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-sm ${
              viewMode === 'solar'
                ? 'text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <span className="sm:hidden">Solar</span>
            <span className="hidden sm:inline">Solar System</span>
            {viewMode === 'solar' && (
              <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-sky-400" />
            )}
          </button>

          <button
            type="button"
            data-testid="view-neighborhood-btn"
            onClick={() => onChangeViewMode('neighborhood')}
            aria-pressed={viewMode === 'neighborhood'}
            className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-sm hidden md:inline-block ${
              viewMode === 'neighborhood'
                ? 'text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <span>Nearby Stars</span>
            {viewMode === 'neighborhood' && (
              <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-teal-400" />
            )}
          </button>

          <button
            type="button"
            data-testid="view-milkyway-btn"
            onClick={() => onChangeViewMode('milkyway')}
            aria-pressed={viewMode === 'milkyway'}
            className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-sm hidden lg:inline-block ${
              viewMode === 'milkyway'
                ? 'text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <span>Milky Way</span>
            {viewMode === 'milkyway' && (
              <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-amber-400" />
            )}
          </button>

          {/* Deep Space & Extragalactic Popover Menu */}
          <div ref={deepRef} className="relative min-w-0 shrink">
            <button
              type="button"
              data-testid="deep-space-menu-btn"
              onClick={() => {
                setDeepMenuOpen((v) => !v);
                setLayersMenuOpen(false);
              }}
              aria-expanded={deepMenuOpen}
              className={`relative inline-flex items-center gap-1 max-w-full py-1.5 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-sm ${
                isDeepSpace || isExtragalactic
                  ? 'text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <span className="sm:hidden truncate max-w-[92px]">
                {activeDeepItem ? activeDeepItem.shortLabel : 'Explore'}
              </span>
              <span className="hidden sm:inline">
                {activeDeepItem ? activeDeepItem.label : 'Deep Space'}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  deepMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
              {(isDeepSpace || isExtragalactic) && (
                <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-sky-400" />
              )}
            </button>

            {deepMenuOpen && (
              <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-3 w-64 max-h-[75vh] overflow-y-auto rounded-2xl glass-panel-elevated p-1.5 z-40">
                <div className="sm:hidden">
                  <div className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-slate-400">
                    Primary Scales &amp; Worlds
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeViewMode('neighborhood');
                      setDeepMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 rounded-[10px] text-slate-200 hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-medium">Nearby Stars</div>
                    <div className="text-[11px] text-slate-400">Gaia DR3 &amp; local neighborhood</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeViewMode('milkyway');
                      setDeepMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 rounded-[10px] text-slate-200 hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-medium">Milky Way</div>
                    <div className="text-[11px] text-slate-400">Barred spiral &amp; constellations</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleExoplanets();
                      setDeepMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 rounded-[10px] text-slate-200 hover:bg-white/[0.07] transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-medium">Exoplanets</div>
                    <div className="text-[11px] text-slate-400">NASA archive &amp; surface landings</div>
                  </button>
                  <div className="my-1.5 mx-2 h-px glass-divider" />
                </div>
                <div className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-slate-400">
                  Featured Objects
                </div>
                {DEEP_SPACE_ITEMS.map((item) => {
                  const active = viewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.testId}
                      onClick={() => {
                        onChangeViewMode(item.id);
                        setDeepMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-[10px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-400/18 text-white'
                          : 'text-slate-200 hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="text-xs font-medium">{item.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.sub}</div>
                    </button>
                  );
                })}
                <div className="my-1.5 mx-2 h-px glass-divider" />
                <div className="px-3 pt-1 pb-1 text-[11px] font-medium text-slate-400">
                  Extragalactic Scales
                </div>
                {COSMIC_LADDER_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeViewMode(item.id);
                      setDeepMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer ${
                      viewMode === item.id
                        ? 'bg-sky-400/18 text-white'
                        : 'text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-xs font-medium">{item.label}</div>
                    <div className="text-[11px] text-slate-400">{item.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="exoplanets-nav-btn"
            onClick={onToggleExoplanets}
            aria-pressed={exoplanetsOpen || exoplanetActive}
            className={`relative hidden sm:inline-flex items-center gap-1 py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-sm ${
              exoplanetsOpen || exoplanetActive
                ? 'text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Globe className="w-3.5 h-3.5 hidden md:inline" aria-hidden="true" />
            <span>Exoplanets</span>
            {(exoplanetsOpen || exoplanetActive) && (
              <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-sky-400" />
            )}
          </button>
        </nav>

        {/* Zone 3: Logically Grouped Frosted Glass Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Group A: Flight & Camera */}
          <div className="flex items-center gap-1 p-0.5 rounded-xl glass-segment">
            <button
              type="button"
              data-testid="camera-mode-btn"
              onClick={onToggleCameraMode}
              aria-pressed={cameraMode === 'free'}
              title="Switch between Orbit and Free Fly camera (F)"
              className={`hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[9px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                cameraMode === 'free'
                  ? 'glass-control-amber'
                  : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {cameraMode === 'free' ? (
                <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">{cameraMode === 'free' ? 'Free Fly' : 'Orbit'}</span>
            </button>

            <button
              type="button"
              data-testid="spaceship-pilot-btn"
              onClick={onToggleSpaceship}
              aria-pressed={spaceshipActive}
              title="Pilot a 3D spaceship across the 8-tier universe (P)"
              className={`inline-flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-[9px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                spaceshipActive
                  ? 'glass-control-active text-white'
                  : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">{spaceshipActive ? 'Piloting' : 'Fly Ship'}</span>
            </button>
          </div>

          {/* Group B: Observatory View & Tools */}
          <div className="flex items-center gap-1 p-0.5 rounded-xl glass-segment">
            <div ref={layersRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="layers-menu-btn"
                onClick={() => {
                  setLayersMenuOpen((v) => !v);
                  setDeepMenuOpen(false);
                }}
                aria-expanded={layersMenuOpen}
                title="Display layers, color profile, audio & credits"
                className={`inline-flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-[9px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  layersMenuOpen
                    ? 'glass-control-active'
                    : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">View</span>
              </button>

              {layersMenuOpen && (
                <div className="absolute right-0 top-full mt-3 w-64 rounded-2xl bg-[#080c14]/95 border border-white/15 shadow-2xl p-2 z-40 space-y-0.5 text-xs">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
                    Scene Layers
                  </div>
                  {[
                    { label: 'Orbit Lines', active: showOrbits, onClick: onToggleOrbits, show: !isDeepSpace, testId: 'toggle-orbits-btn' },
                    { label: 'Show Guides', active: showGuides, onClick: onToggleGuides, show: viewMode === 'solar', testId: 'toggle-guides-btn' },
                    { label: 'Show Illustrative Objects', active: showIllustrative, onClick: onToggleIllustrative, show: viewMode === 'solar', testId: 'toggle-illustrative-btn' },
                    { label: 'Asteroid & Kuiper Belts', active: showBelts, onClick: onToggleBelts, show: viewMode === 'solar', testId: 'toggle-belts-btn' },
                    { label: 'Object Labels', active: showLabels, onClick: onToggleLabels, show: true, testId: 'toggle-labels-btn' },
                    { label: 'Velocity & Gravity Vectors', active: showVectors, onClick: onToggleVectors, show: viewMode === 'solar' || viewMode === 'milkyway', testId: 'toggle-vectors-btn' },
                    { label: 'Helical Vortex Path', active: helicalMode, onClick: onToggleHelical, show: viewMode === 'solar', testId: 'toggle-helical-btn' },
                    { label: 'Spacetime Gravity Well', active: showGravityWell, onClick: onToggleGravityWell, show: viewMode === 'solar', testId: 'toggle-gravity-well-btn' },
                    { label: 'Constellations', active: showConstellations, onClick: onToggleConstellations, show: viewMode === 'milkyway', testId: 'toggle-constellations-btn' },
                  ]
                    .filter((i) => i.show)
                    .map((row) => (
                      <button
                        key={row.label}
                        type="button"
                        data-testid={row.testId}
                        onClick={row.onClick}
                        aria-pressed={row.active}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <span>{row.label}</span>
                        <span
                          className={`font-mono text-[11px] ${
                            row.active ? 'text-sky-300 font-medium' : 'text-slate-500'
                          }`}
                        >
                          {row.active ? 'On' : 'Off'}
                        </span>
                      </button>
                    ))}

                    <button
                      type="button"
                      data-testid="debug-nonphysical-highlight-btn"
                      onClick={() => {
                        const audit = (
                          window as unknown as {
                            __HELIOS_AUDIT__?: {
                              setHighlightNonPhysical: (v: boolean) => unknown;
                              isHighlightEnabled: () => boolean;
                            };
                          }
                        ).__HELIOS_AUDIT__;
                        if (!audit) return;
                        const next = !audit.isHighlightEnabled();
                        audit.setHighlightNonPhysical(next);
                        setDebugHighlight(next);
                      }}
                      aria-pressed={debugHighlight}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-fuchsia-200 hover:bg-fuchsia-500/15 transition-colors cursor-pointer"
                    >
                      <span>Debug: Highlight Non-Physical</span>
                      <span
                        className={`font-mono text-[11px] ${
                          debugHighlight ? 'text-fuchsia-300 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {debugHighlight ? 'On' : 'Off'}
                      </span>
                    </button>

                  {viewMode !== 'neighborhood' && !isExtragalactic && (
                    <button
                      type="button"
                      data-testid="spacetime-matrix-btn"
                      onClick={onToggleSpacetimeMatrix}
                      aria-pressed={showSpacetimeMatrix}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Box className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                        <span>3D Spacetime Matrix</span>
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          showSpacetimeMatrix ? 'text-sky-300 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {showSpacetimeMatrix ? 'On' : 'Off'}
                      </span>
                    </button>
                  )}

                  {hasSelection && (
                    <button
                      type="button"
                      onClick={() => {
                        setLayersMenuOpen(false);
                        onReturnOverview();
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-amber-200 hover:bg-amber-400/10 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        <span>Return to Overview</span>
                      </span>
                    </button>
                  )}

                  <div className="my-1.5 mx-1.5 h-px glass-divider" />

                  <button
                    type="button"
                    onClick={onCycleTheme}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>Color Profile</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-300">{themeLabel}</span>
                  </button>

                  <div className="px-2.5 pt-1.5 pb-1 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-slate-300">
                        <Monitor className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                        <span>Resolution</span>
                      </span>
                      <span className="font-mono text-[10px] text-sky-300">
                        {resolutionStatus && resolutionStatus.width > 0
                          ? `${resolutionPreset.toUpperCase()} · ${resolutionStatus.width}×${resolutionStatus.height}`
                          : resolutionPreset === '4k' && !fourKSupported
                            ? '1440P'
                            : resolutionPreset.toUpperCase()}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Render resolution preset"
                      className="grid grid-cols-5 gap-0.5 p-0.5 rounded-lg glass-segment"
                    >
                      {RESOLUTION_PRESETS.map((opt) => {
                        const disabled = opt.id === '4k' && !fourKSupported;
                        const active = resolutionPreset === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`resolution-${opt.id}-btn`}
                            disabled={disabled}
                            aria-pressed={active}
                            title={disabled ? fourKReason : `Set render resolution to ${opt.label}`}
                            onClick={() => onChangeResolutionPreset(opt.id)}
                            className={`py-1 rounded-md text-[10px] font-mono transition-colors ${
                              disabled
                                ? 'text-slate-600 cursor-not-allowed'
                                : active
                                  ? 'glass-control-active text-sky-200 cursor-pointer'
                                  : 'text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] leading-snug text-slate-400/90">
                      {fourKSupported
                        ? fourKReason
                        : `4K locked: ${fourKReason}`}
                    </p>
                  </div>

                  <div className="px-2.5 pt-1 pb-1.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300">Quality Tier</span>
                      <span
                        data-testid="quality-status-readout"
                        className="font-mono text-[10px] text-sky-300 uppercase"
                      >
                        {qualityOverride === 'auto'
                          ? `AUTO · ${(qualityStatus?.tier ?? 'high').toUpperCase()} · ${Math.round((qualityStatus?.renderScale ?? 1) * 100)}%`
                          : `${qualityOverride.toUpperCase()} · ${Math.round((qualityStatus?.renderScale ?? QUALITY_TIER_KNOBS[qualityOverride].renderScale) * 100)}%`}
                      </span>
                    </div>
                    <select
                      aria-label="Graphics quality tier"
                      data-testid="quality-override-select"
                      value={qualityOverride}
                      onChange={(e) => onChangeQualityOverride(e.target.value as QualityOverride)}
                      className="w-full px-2 py-1 rounded-lg border border-white/12 bg-white/[0.05] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
                    >
                      <option value="auto" className="bg-[#0a101e]">
                        Auto ({QUALITY_TIER_KNOBS[qualityStatus?.autoTier ?? 'high'].label})
                      </option>
                      {QUALITY_TIER_ORDER.map((tierId) => (
                        <option key={tierId} value={tierId} className="bg-[#0a101e]">
                          {QUALITY_TIER_KNOBS[tierId].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={onSyncLive}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <RotateCcw className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>Sync Live UTC</span>
                    </span>
                    <span
                      className={`font-mono text-[11px] ${
                        isLiveMode ? 'text-sky-300 font-medium' : 'text-slate-400'
                      }`}
                    >
                      {isLiveMode ? 'Live' : 'Sync'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="audio-mute-btn"
                    onClick={onToggleAudioMute}
                    aria-pressed={audioMuted}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {audioMuted ? (
                        <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                      )}
                      <span>Soundscape</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {audioMuted ? 'Muted' : 'On'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLayersMenuOpen(false);
                      onOpenCredits();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>Sources & Credits</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="observatory-tools-btn"
              onClick={onToggleTools}
              aria-pressed={toolsOpen}
              title="Observatory Tools: Mission Planner, NASA Trek Tiles, Gaia DR3, Profiles & Sync"
              className={`inline-flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-[9px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                toolsOpen
                  ? 'glass-control-active text-white'
                  : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span className="hidden lg:inline">Tools</span>
            </button>
          </div>

          {/* Group C: Saved, Rooms & Live Feeds */}
          <div className="flex items-center gap-1 p-0.5 rounded-xl glass-segment">
            <button
              type="button"
              data-testid="bookmarks-btn"
              onClick={onToggleBookmarks}
              aria-pressed={bookmarksOpen}
              title="Saved bookmarks and custom multi-stop tours"
              className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-[9px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                bookmarksOpen
                  ? 'glass-control-active'
                  : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Saved</span>
            </button>

            <button
              type="button"
              data-testid="together-btn"
              onClick={onToggleTogether}
              aria-pressed={togetherOpen}
              title="Explore together in a shared real-time room"
              className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-[9px] text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                togetherOpen
                  ? 'glass-control-active'
                  : roomPeerCount > 0
                    ? 'glass-control-amber'
                    : 'text-slate-200 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">
                {roomPeerCount > 0 ? `Room (${roomPeerCount})` : 'Together'}
              </span>
            </button>
          </div>

          <button
            type="button"
            data-testid="live-feeds-btn"
            onClick={onToggleLiveFeeds}
            aria-pressed={liveFeedsOpen}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-xl text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              liveFeedsOpen
                ? 'bg-sky-400 text-slate-950 border border-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.4)]'
                : 'glass-control-active hover:bg-sky-400/28'
            }`}
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Live</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export const HeaderBar = React.memo(HeaderBarInner);
