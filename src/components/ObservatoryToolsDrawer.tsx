import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { RIGHT_DRAWER_MOTION } from '../utils/panelMotion';
import {
  AlertTriangle,
  Compass,
  Cpu,
  Globe2,
  Layers,
  Loader2,
  MapPin,
  Orbit,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { dateToJulianDate, julianDateToDate } from '../astronomy/ephemeris';
import {
  findNextSynodicWindow,
  MISSION_ORIGIN_OPTIONS,
  MISSION_TARGET_OPTIONS,
  MissionNodeId,
  MissionPlanResult,
} from '../astronomy/orbitalMission';
import {
  buildTrekProxyTileUrl,
  getTrekLayerSpec,
  latLonToWmtsTile,
  NASA_TERRAIN_SITES,
  NASA_TREK_LAYERS,
  TrekBodyKey,
} from '../astronomy/nasaTrekTiles';
import {
  detectGpuAccelerationProfile,
  GAIA_SYNC_TAP_ROW_CAP,
  GaiaRawRow,
  gaiaRowToStreamedStar,
  GaiaSectorCache,
  GaiaStreamedStar,
  getGaiaSectorKey,
  GpuAccelerationProfile,
  parseGaiaTapJsonSafe,
} from '../astronomy/gaiaStreaming';
import {
  OBSERVATORY_PROFILES,
  ObservatoryProfile,
} from '../astronomy/observatoryProfiles';
import { CelestialBodyId } from '../astronomy/planetsData';
import { STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import { refreshMissionEphemeris } from '../astronomy/missionEphemeris';
import { getConfiguredWsOrigin, resolveRoomWsOrigin } from '../realtime/roomClient';
import type { ScaleMode } from './AutoMarkersOverlay';
import type { ViewMode } from '../three/SolarSystemCanvas';

export type ObservatoryToolTab = 'mission' | 'terrain' | 'gaia' | 'profiles' | 'sync';

export interface MissionPlannerConfig {
  originId: MissionNodeId;
  targetId: MissionNodeId;
  departureJd: number;
  tofOverrideDays: number | null;
  trimPrograde: number;
  trimRadial: number;
  trimNormal: number;
}

interface ObservatoryToolsDrawerProps {
  open: boolean;
  initialTab?: ObservatoryToolTab;
  onClose: () => void;
  viewMode: ViewMode;
  exoplanetActive: boolean;
  scaleMode: ScaleMode;
  missionConfig: MissionPlannerConfig;
  onChangeMissionConfig: React.Dispatch<React.SetStateAction<MissionPlannerConfig>>;
  activeMissionPlan: MissionPlanResult | null;
  missionArcVisible: boolean;
  missionProgress: number;
  onToggleMissionArcVisible: (visible: boolean) => void;
  onChangeMissionProgress: (progress01: number) => void;
  onEnsureSolarView: (frameOverview?: boolean) => void;
  onSyncSimClockToJd: (jd: number) => void;
  onSelectSolarBody: (id: CelestialBodyId | null) => void;
  activeProfileId: string;
  onChangeActiveProfileId: (id: string) => void;
  onApplyProfile: (profile: ObservatoryProfile) => void;
  onOpenTogether: () => void;
  roomPeerCount: number;
  roomCode: string | null;
  isRoomHost: boolean;
}

const GAIA_PRESET_REGIONS: ReadonlyArray<{ label: string; raDeg: number; decDeg: number; radiusDeg: number }> = [
  { label: 'Orion (M42)', raDeg: 83.82, decDeg: -5.39, radiusDeg: 2.5 },
  { label: 'Pleiades (M45)', raDeg: 56.75, decDeg: 24.12, radiusDeg: 2.5 },
  { label: 'Hyades', raDeg: 66.75, decDeg: 15.87, radiusDeg: 3.0 },
  { label: 'Galactic Center', raDeg: 266.42, decDeg: -29.01, radiusDeg: 1.5 },
  { label: 'Vega / Lyra', raDeg: 279.23, decDeg: 38.78, radiusDeg: 2.5 },
  { label: 'Barnard Region', raDeg: 269.45, decDeg: 4.69, radiusDeg: 2.0 },
];

const GAIA_TIMEOUT_MS = 20_000;

const TREK_BODY_OPTIONS: ReadonlyArray<{ id: TrekBodyKey; label: string; focusId: CelestialBodyId | null }> = [
  { id: 'moon', label: 'Moon', focusId: 'moon' },
  { id: 'mars', label: 'Mars', focusId: 'mars' },
  { id: 'mercury', label: 'Mercury', focusId: 'mercury' },
  { id: 'ceres', label: 'Ceres', focusId: null },
  { id: 'vesta', label: 'Vesta', focusId: null },
];

function buildBundledGaiaFallbackStars(): GaiaStreamedStar[] {
  const out: GaiaStreamedStar[] = [];
  for (const entry of STELLAR_CATALOG) {
    const plxMas = entry.distanceLy > 0 ? (1000 * 3.261563777) / entry.distanceLy : 100;
    const star = gaiaRowToStreamedStar({
      source_id: `bundled-${entry.id}`,
      ra: entry.raHours * 15,
      dec: entry.decDeg,
      parallax: plxMas,
      pmra: entry.properMotion?.muRaStarMasYr ?? 0,
      pmdec: entry.properMotion?.muDecMasYr ?? 0,
      radial_velocity: null,
      phot_g_mean_mag: entry.apparentMagFromSol,
      bp_rp: 0.9,
    });
    if (star) {
      out.push({ ...star, label: `${entry.name} (Bundled Ref)` });
    }
  }
  return out;
}

export const ObservatoryToolsDrawer: React.FC<ObservatoryToolsDrawerProps> = ({
  open,
  initialTab = 'mission',
  onClose,
  viewMode,
  exoplanetActive,
  scaleMode,
  missionConfig,
  onChangeMissionConfig,
  activeMissionPlan,
  missionArcVisible,
  missionProgress,
  onToggleMissionArcVisible,
  onChangeMissionProgress,
  onEnsureSolarView,
  onSyncSimClockToJd,
  onSelectSolarBody,
  activeProfileId,
  onChangeActiveProfileId,
  onApplyProfile,
  onOpenTogether,
  roomPeerCount,
  roomCode,
  isRoomHost,
}) => {
  const [tab, setTab] = useState<ObservatoryToolTab>(initialTab);

  const {
    originId,
    targetId,
    departureJd,
    trimPrograde,
    trimRadial,
    trimNormal,
  } = missionConfig;
  const [coasting, setCoasting] = useState(false);

  const missionProgressRef = useRef(missionProgress);
  missionProgressRef.current = missionProgress;
  const onChangeMissionProgressRef = useRef(onChangeMissionProgress);
  onChangeMissionProgressRef.current = onChangeMissionProgress;

  // ── NASA Trek WMTS state ──
  const [trekBody, setTrekBody] = useState<TrekBodyKey>('moon');
  const [trekLayerId, setTrekLayerId] = useState<string>('moon-albedo');
  const [trekZoom, setTrekZoom] = useState<number>(2);
  const [trekLat, setTrekLat] = useState<number>(0.674);
  const [trekLon, setTrekLon] = useState<number>(23.473);
  const [missingTiles, setMissingTiles] = useState<Record<string, boolean>>({});

  // ── Gaia DR3 streaming state ──
  const gaiaCacheRef = useRef<GaiaSectorCache>(new GaiaSectorCache(12_000));
  const gaiaAbortRef = useRef<AbortController | null>(null);
  const [gaiaRa, setGaiaRa] = useState(83.82);
  const [gaiaDec, setGaiaDec] = useState(-5.39);
  const [gaiaRadius, setGaiaRadius] = useState(2.5);
  const [gaiaLimit, setGaiaLimit] = useState(250);
  const [gaiaStatus, setGaiaStatus] = useState<'idle' | 'loading' | 'live' | 'timeout' | 'fallback'>('idle');
  const [gaiaMessage, setGaiaMessage] = useState<string>('');
  const [gaiaStars, setGaiaStars] = useState<GaiaStreamedStar[]>([]);
  const [gaiaCacheCount, setGaiaCacheCount] = useState(0);
  const [gpuProfile, setGpuProfile] = useState<GpuAccelerationProfile | null>(null);

  // ── Profiles state ──
  const [horizonsStatus, setHorizonsStatus] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Detect GPU backend once when Gaia tab opens
  useEffect(() => {
    if (!open || tab !== 'gaia' || gpuProfile) return;
    let alive = true;
    void detectGpuAccelerationProfile().then((p) => {
      if (alive) setGpuProfile(p);
    });
    return () => {
      alive = false;
    };
  }, [open, tab, gpuProfile]);

  // Abort pending Gaia request on unmount
  useEffect(() => {
    return () => {
      gaiaAbortRef.current?.abort();
    };
  }, []);

  const computedPlan = activeMissionPlan;

  // Stop coasting if origin == target
  useEffect(() => {
    if (!computedPlan && coasting) {
      setCoasting(false);
    }
  }, [computedPlan, coasting]);

  // Smooth coast playback loop when user clicks Play in Mission tab (refs avoid 60Hz effect restart)
  useEffect(() => {
    if (!coasting || !computedPlan) return;
    let raf = 0;
    let prev = performance.now();
    let cur = missionProgressRef.current >= 0.999 ? 0 : missionProgressRef.current;
    onChangeMissionProgressRef.current(cur);
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      cur = cur + dt * 0.14;
      if (cur >= 1) {
        onChangeMissionProgressRef.current(1);
        setCoasting(false);
        return;
      }
      onChangeMissionProgressRef.current(cur);
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [coasting, computedPlan]);

  const handleFindLaunchWindow = useCallback(() => {
    if (originId === targetId) return;
    const win = findNextSynodicWindow(originId, targetId, departureJd);
    onChangeMissionConfig((prev) => ({
      ...prev,
      departureJd: win.optimalJd,
      tofOverrideDays: null,
      trimPrograde: 0,
      trimRadial: 0,
      trimNormal: 0,
    }));
    onToggleMissionArcVisible(true);
    onEnsureSolarView(true);
  }, [originId, targetId, departureJd, onChangeMissionConfig, onToggleMissionArcVisible, onEnsureSolarView]);

  const handleSelectTrekBody = useCallback((body: TrekBodyKey) => {
    setTrekBody(body);
    const defaultLayer = getTrekLayerSpec(body, 'albedo');
    setTrekLayerId(defaultLayer.id);
    const site = NASA_TERRAIN_SITES.find((s) => s.body === body);
    if (site) {
      setTrekLat(site.latDeg);
      setTrekLon(site.lonDeg);
      setTrekZoom(Math.min(defaultLayer.maxZoom, site.defaultZoom));
    }
    setMissingTiles({});
  }, []);

  const trekLayersForBody = useMemo(
    () => Object.values(NASA_TREK_LAYERS).filter((l) => l.body === trekBody),
    [trekBody]
  );
  const activeTrekLayer = NASA_TREK_LAYERS[trekLayerId] ?? getTrekLayerSpec(trekBody, 'albedo');
  const trekSitesForBody = useMemo(
    () => NASA_TERRAIN_SITES.filter((s) => s.body === trekBody),
    [trekBody]
  );

  const centerTile = useMemo(
    () => latLonToWmtsTile(trekLat, trekLon, Math.min(trekZoom, activeTrekLayer.maxZoom)),
    [trekLat, trekLon, trekZoom, activeTrekLayer.maxZoom]
  );

  const handleQueryGaia = useCallback(async () => {
    gaiaAbortRef.current?.abort();
    const ctrl = new AbortController();
    gaiaAbortRef.current = ctrl;
    const timer = window.setTimeout(() => ctrl.abort(), GAIA_TIMEOUT_MS);

    const sectorKey = getGaiaSectorKey(gaiaRa, gaiaDec, 10);
    setGaiaStatus('loading');
    setGaiaMessage(`Querying ESA Gaia DR3 TAP (20s timeout budget, parallax/err > 10)…`);

    try {
      const qs = new URLSearchParams({
        ra: String(gaiaRa),
        dec: String(gaiaDec),
        radius: String(gaiaRadius),
        limit: String(Math.min(GAIA_SYNC_TAP_ROW_CAP, gaiaLimit)),
      });
      const res = await fetch(`/api/gaia/cone?${qs.toString()}`, { signal: ctrl.signal });
      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const parsed = parseGaiaTapJsonSafe(rawText) as {
        source?: string;
        stars?: GaiaRawRow[];
        rows?: GaiaRawRow[];
        message?: string;
      };
      const rows = Array.isArray(parsed.stars)
        ? parsed.stars
        : Array.isArray(parsed.rows)
          ? parsed.rows
          : [];
      const mapped = rows
        .map((r) => gaiaRowToStreamedStar(r))
        .filter((s): s is GaiaStreamedStar => s !== null);

      if (mapped.length === 0) {
        const fallback = buildBundledGaiaFallbackStars();
        setGaiaStars(fallback);
        setGaiaStatus('fallback');
        setGaiaMessage(
          parsed.message || 'No live Gaia stars returned for this cone — showing bundled neighborhood reference catalog.'
        );
      } else {
        gaiaCacheRef.current.set(sectorKey, mapped);
        setGaiaCacheCount(gaiaCacheRef.current.getTotalStars());
        setGaiaStars(mapped);
        setGaiaStatus(parsed.source === 'live' ? 'live' : 'fallback');
        setGaiaMessage(
          parsed.source === 'live'
            ? `Streamed ${mapped.length} Gaia DR3 stars (sector ${sectorKey}, epoch J2016.0).`
            : parsed.message || `Loaded ${mapped.length} reference stars (ESA archive unavailable).`
        );
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const fallback = buildBundledGaiaFallbackStars();
      setGaiaStars(fallback);
      setGaiaStatus(isAbort ? 'timeout' : 'fallback');
      setGaiaMessage(
        isAbort
          ? 'ESA Gaia TAP timed out after 20s — fell back to bundled stellar reference catalog.'
          : 'Live /api/gaia/cone unreachable — showing bundled stellar reference catalog.'
      );
    } finally {
      window.clearTimeout(timer);
    }
  }, [gaiaRa, gaiaDec, gaiaRadius, gaiaLimit]);

  const handleActivateProfile = useCallback(
    async (profile: ObservatoryProfile) => {
      onChangeActiveProfileId(profile.id);
      setHorizonsStatus(null);
      onApplyProfile(profile);
      if (profile.refreshJplHorizons) {
        setHorizonsStatus('Refreshing live JPL Horizons state vectors…');
        const ok = await refreshMissionEphemeris('all', true);
        setHorizonsStatus(
          ok
            ? 'Live JPL Horizons vectors synced for Voyager 1, Parker, Juno, JWST & Cassini.'
            : 'JPL Horizons unreachable — using verified cached reference epoch vectors.'
        );
      }
    },
    [onApplyProfile, onChangeActiveProfileId]
  );

  const wsOriginInfo = useMemo(() => {
    const configuredOrigin = getConfiguredWsOrigin();
    const resolved = resolveRoomWsOrigin(configuredOrigin);
    return { resolved, configured: Boolean(configuredOrigin) };
  }, []);

  if (!open) return null;

  const departureIso = julianDateToDate(departureJd).toISOString().slice(0, 10);
  const sixDCount = gaiaStars.filter((s) => s.hasRadialVelocity).length;

  return (
    <motion.aside
      {...RIGHT_DRAWER_MOTION}
      role="dialog"
      aria-label="Observatory Tools"
      data-testid="observatory-tools-drawer"
      className="fixed top-16 right-3 sm:right-5 bottom-4 z-40 w-[min(430px,calc(100vw-1.5rem))] glass-panel-elevated rounded-[24px] flex flex-col overflow-hidden"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-white/[0.03]">
        <div>
          <h2 className="font-display text-sm font-semibold text-white tracking-tight">
            Observatory Tools
          </h2>
          <p className="text-[10px] text-slate-400">
            Mission Planner · NASA Trek · Gaia DR3 · Profiles · Sync
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Observatory Tools"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 5-Tab Bar */}
      <div className="grid grid-cols-5 gap-1 p-1.5 border-b border-white/10 bg-white/[0.035] text-[11px] font-medium">
        {(
          [
            { id: 'mission', label: 'Mission', icon: Orbit },
            { id: 'terrain', label: 'Terrain', icon: Globe2 },
            { id: 'gaia', label: 'Gaia', icon: Sparkles },
            { id: 'profiles', label: 'Profiles', icon: Layers },
            { id: 'sync', label: 'Sync', icon: Users },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={active}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-400/20 text-sky-100 border border-sky-400/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs text-slate-200">
        {/* ═══ TAB 1: MISSION PLANNER ═══ */}
        {tab === 'mission' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                  3D Transfer Arc
                </span>
                <div className="text-[10px] text-slate-400">
                  {scaleMode === 'true-1to1' ? '1:1 AU spacing' : 'Compact layout'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="mission-sync-clock-btn"
                  onClick={() => onSyncSimClockToJd(departureJd)}
                  title="Sync 3D Solar System clock to departure date so planets align with the arc"
                  className="px-2 py-1 rounded-lg text-[10px] font-medium border border-white/15 bg-white/[0.05] text-slate-300 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
                >
                  Sync Clock
                </button>
                <button
                  type="button"
                  data-testid="mission-arc-toggle-btn"
                  onClick={() => {
                    const next = !missionArcVisible;
                    onToggleMissionArcVisible(next);
                    if (next) onEnsureSolarView(true);
                  }}
                  aria-pressed={missionArcVisible}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    missionArcVisible
                      ? 'bg-sky-400/25 border-sky-400/50 text-sky-100'
                      : 'bg-white/[0.05] border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  {missionArcVisible ? 'Arc Visible' : 'Show Arc in 3D'}
                </button>
              </div>
            </div>

            {missionArcVisible && (viewMode !== 'solar' || exoplanetActive) && (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-100 text-[10px]">
                <span>Switch back to Solar System view to inspect the 3D transfer arc.</span>
                <button
                  type="button"
                  onClick={() => onEnsureSolarView(true)}
                  className="shrink-0 px-2 py-1 rounded bg-sky-400/25 hover:bg-sky-400/35 border border-sky-400/50 text-white font-medium cursor-pointer"
                >
                  View Solar
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">Origin</span>
                <select
                  data-testid="mission-origin-select"
                  value={originId}
                  onChange={(e) => {
                    const val = e.target.value as MissionNodeId;
                    onChangeMissionConfig((prev) => ({
                      ...prev,
                      originId: val,
                      tofOverrideDays: null,
                    }));
                  }}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {MISSION_ORIGIN_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">Target</span>
                <select
                  data-testid="mission-target-select"
                  value={targetId}
                  onChange={(e) => {
                    const val = e.target.value as MissionNodeId;
                    onChangeMissionConfig((prev) => ({
                      ...prev,
                      targetId: val,
                      tofOverrideDays: null,
                    }));
                  }}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {MISSION_TARGET_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Departure Date (UTC)
                </span>
                <input
                  type="date"
                  value={departureIso}
                  onChange={(e) => {
                    const d = new Date(`${e.target.value}T00:00:00Z`);
                    if (!Number.isNaN(d.getTime())) {
                      const nextJd = dateToJulianDate(d);
                      onChangeMissionConfig((prev) => ({ ...prev, departureJd: nextJd }));
                    }
                  }}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                />
              </label>
              <button
                type="button"
                data-testid="mission-next-window-btn"
                onClick={handleFindLaunchWindow}
                disabled={originId === targetId}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 disabled:opacity-40 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Next Window</span>
              </button>
            </div>

            {originId === targetId && (
              <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px]">
                Select a different origin and target body to compute a heliocentric transfer.
              </div>
            )}

            {computedPlan && (() => {
              const tofMin = Math.max(20, Math.min(20000, Math.round(computedPlan.hohmann.tofDays * 0.35)));
              const tofMax = Math.max(tofMin + 10, Math.min(25000, Math.round(computedPlan.hohmann.tofDays * 2.2)));
              const clampedTof = Math.max(tofMin, Math.min(tofMax, Math.round(computedPlan.tofDays)));
              return (
              <>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Time of Flight</span>
                    <span className="font-mono text-slate-100">
                      {Math.round(computedPlan.tofDays)} days (Hohmann:{' '}
                      {Math.round(computedPlan.hohmann.tofDays)} d)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={tofMin}
                    max={tofMax}
                    value={clampedTof}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChangeMissionConfig((prev) => ({ ...prev, tofOverrideDays: val }));
                    }}
                    className="w-full celestial-slider h-2"
                  />
                </div>

                {/* Δv Readout Grid */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400">Departure Δv₁</div>
                    <div className="font-mono text-sm font-semibold text-sky-300 mt-0.5">
                      {computedPlan.dvDepartureKmS.toFixed(2)} km/s
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400">Arrival Δv₂</div>
                    <div className="font-mono text-sm font-semibold text-emerald-300 mt-0.5">
                      {computedPlan.dvArrivalKmS.toFixed(2)} km/s
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
                    <div className="text-[10px] text-slate-400">Total Ideal Δv</div>
                    <div className="font-mono text-sm font-semibold text-white mt-0.5">
                      {computedPlan.totalDvKmS.toFixed(2)} km/s
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-white/[0.035] border border-white/10 p-2.5 grid grid-cols-2 gap-y-1.5 text-[11px]">
                  <span className="text-slate-400">Regime</span>
                  <span className="font-mono text-right capitalize text-slate-100">
                    {computedPlan.transferRegime}
                    {computedPlan.isNear180Deg ? ' (180° fallback)' : ''}
                  </span>
                  <span className="text-slate-400">Phase / Error</span>
                  <span className="font-mono text-right text-slate-100">
                    {computedPlan.currentPhaseAngleDeg.toFixed(1)}° (Δ{' '}
                    {computedPlan.phaseErrorDeg.toFixed(1)}°)
                  </span>
                  <span className="text-slate-400">Eccentricity</span>
                  <span className="font-mono text-right text-slate-100">
                    {computedPlan.eccentricity.toFixed(3)}
                  </span>
                  <span className="text-slate-400">Closest Approach</span>
                  <span className="font-mono text-right text-slate-100">
                    {computedPlan.closestApproachAU < 0.05
                      ? `${Math.round(computedPlan.closestApproachKm).toLocaleString()} km`
                      : `${computedPlan.closestApproachAU.toFixed(3)} AU`}
                  </span>
                </div>

                {/* Manual Maneuver Trim Sliders */}
                <div className="space-y-2 rounded-xl bg-white/[0.07] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                      Maneuver Node Trim (km/s)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeMissionConfig((prev) => ({
                          ...prev,
                          trimPrograde: 0,
                          trimRadial: 0,
                          trimNormal: 0,
                        }))
                      }
                      className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </div>
                  {(
                    [
                      ['Prograde', 'trimPrograde', trimPrograde],
                      ['Radial', 'trimRadial', trimRadial],
                      ['Normal', 'trimNormal', trimNormal],
                    ] as const
                  ).map(([label, field, val]) => (
                    <div key={label} className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-400">{label}</span>
                        <span className="font-mono text-slate-200">
                          {val >= 0 ? '+' : ''}
                          {val.toFixed(2)} km/s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-3}
                        max={3}
                        step={0.05}
                        value={val}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onChangeMissionConfig((prev) => ({ ...prev, [field]: v }));
                        }}
                        className="w-full celestial-slider h-1.5"
                      />
                    </div>
                  ))}
                </div>

                {/* Mission Coast Playback */}
                <div className="space-y-1.5 rounded-xl bg-white/[0.07] p-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      data-testid="mission-play-coast-btn"
                      onClick={() => {
                        onToggleMissionArcVisible(true);
                        onEnsureSolarView(false);
                        setCoasting((c) => !c);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-100 text-[11px] font-medium cursor-pointer"
                    >
                      {coasting ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      <span>{coasting ? 'Pause Coast' : 'Play Coast'}</span>
                    </button>
                    <span
                      data-testid="mission-coast-day-readout"
                      className="font-mono text-[11px] text-slate-300"
                    >
                      Day {Math.round(missionProgress * computedPlan.tofDays)} /{' '}
                      {Math.round(computedPlan.tofDays)}
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="mission-coast-slider"
                    min={0}
                    max={1}
                    step={0.005}
                    value={missionProgress}
                    onChange={(e) => {
                      setCoasting(false);
                      onToggleMissionArcVisible(true);
                      onEnsureSolarView(false);
                      onChangeMissionProgress(Number(e.target.value));
                    }}
                    className="w-full celestial-slider h-1.5"
                  />
                </div>

                {computedPlan.nonKeplerianWarning && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/12 border border-amber-400/35 text-amber-200 text-[10px] leading-relaxed">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{computedPlan.nonKeplerianWarning}</span>
                  </div>
                )}

                <p className="text-[10px] text-slate-400 leading-relaxed">
                  {computedPlan.modelNote}
                </p>
              </>
              );
            })()}
          </>
        )}

        {/* ═══ TAB 2: NASA TREK WMTS TERRAIN ═══ */}
        {tab === 'terrain' && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {TREK_BODY_OPTIONS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleSelectTrekBody(b.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    trekBody === b.id
                      ? 'bg-sky-400/20 border-sky-400/50 text-white'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                  NASA Trek WMTS Layer ({activeTrekLayer.projection})
                </span>
                <select
                  value={activeTrekLayer.id}
                  onChange={(e) => {
                    setTrekLayerId(e.target.value);
                    setMissingTiles({});
                  }}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {trekLayersForBody.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-center justify-between text-[10px] px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-200">
                <span>
                  {activeTrekLayer.dataKind === 'shaded-relief-rgb'
                    ? 'Shaded Relief RGB (visual mosaic — not numeric elevation DEM)'
                    : 'Visual Imagery Mosaic (not numeric elevation DEM)'}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">WMTS Zoom Level (z)</span>
                <span className="font-mono text-slate-200">
                  z={centerTile.z} · row {centerTile.row}/{centerTile.rows - 1} · col{' '}
                  {centerTile.col}/{centerTile.cols - 1}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={activeTrekLayer.maxZoom}
                step={1}
                value={centerTile.z}
                onChange={(e) => {
                  setTrekZoom(Number(e.target.value));
                  setMissingTiles({});
                }}
                className="w-full celestial-slider h-1.5"
              />
            </div>

            {/* Live 3x1 / 3x2 WMTS tile viewport around selected lat/lon */}
            <div className="rounded-xl overflow-hidden border border-white/15 bg-black/60">
              <div className="grid grid-cols-3 gap-0">
                {[-1, 0, 1].map((dRow) =>
                  [-1, 0, 1].map((dCol) => {
                    const r = centerTile.row + dRow;
                    const c = ((centerTile.col + dCol) % centerTile.cols + centerTile.cols) % centerTile.cols;
                    const outOfBounds = r < 0 || r >= centerTile.rows;
                    const tileKey = `${activeTrekLayer.id}:${centerTile.z}:${r}:${c}`;
                    const cellKey = `${tileKey}:${dRow}:${dCol}`;
                    const url = buildTrekProxyTileUrl(activeTrekLayer.id, centerTile.z, r, c);
                    const isCenter = dRow === 0 && dCol === 0;
                    if (outOfBounds || missingTiles[tileKey]) {
                      return (
                        <div
                          key={cellKey}
                          className="aspect-square bg-slate-950/90 border border-white/5 flex items-center justify-center text-[9px] font-mono text-slate-500 text-center p-1"
                        >
                          {outOfBounds ? 'Pole' : 'No coverage'}
                        </div>
                      );
                    }
                    return (
                      <div key={cellKey} className="relative aspect-square bg-slate-950 overflow-hidden">
                        <img
                          src={url}
                          alt={`${activeTrekLayer.label} tile z${centerTile.z} r${r} c${c}`}
                          loading="lazy"
                          onError={() =>
                            setMissingTiles((prev) => (prev[tileKey] ? prev : { ...prev, [tileKey]: true }))
                          }
                          className="w-full h-full object-cover block"
                        />
                        {isCenter && (
                          <div className="pointer-events-none absolute inset-0 border border-sky-400/70" />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              <div className="px-2.5 py-1.5 flex items-center justify-between text-[10px] text-slate-400 bg-black/50 border-t border-white/10">
                <span className="font-mono">
                  {trekLat.toFixed(2)}°, {trekLon.toFixed(2)}°
                </span>
                <span className="truncate ml-2">{activeTrekLayer.attribution}</span>
              </div>
            </div>

            {/* Curated Landing Sites */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Curated Sites
                </span>
                {TREK_BODY_OPTIONS.find((b) => b.id === trekBody)?.focusId && (
                  <button
                    type="button"
                    onClick={() => {
                      const focusId = TREK_BODY_OPTIONS.find((b) => b.id === trekBody)?.focusId;
                      if (focusId) onSelectSolarBody(focusId);
                    }}
                    className="text-[10px] text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Focus in 3D →
                  </button>
                )}
              </div>
              {trekSitesForBody.map((site) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => {
                    setTrekLat(site.latDeg);
                    setTrekLon(site.lonDeg);
                    setTrekZoom(Math.min(activeTrekLayer.maxZoom, site.defaultZoom));
                    setMissingTiles({});
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                      <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
                      {site.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      ref {site.elevationKm >= 0 ? '+' : ''}
                      {site.elevationKm.toFixed(1)} km
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">{site.subtitle}</p>
                </button>
              ))}
            </div>
          </>
        )}

        {/* ═══ TAB 3: GAIA DR3 LIVE STREAMING ═══ */}
        {tab === 'gaia' && (
          <>
            {gpuProfile && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-[10px]">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Cpu className="w-3.5 h-3.5 text-sky-400" />
                  <span>{gpuProfile.label}</span>
                </span>
                <span className="font-mono text-slate-400 truncate max-w-[170px]">
                  {gpuProfile.adapterName}
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {GAIA_PRESET_REGIONS.map((r) => (
                <button
                  key={r.label}
                  type="button"
                  onClick={() => {
                    setGaiaRa(r.raDeg);
                    setGaiaDec(r.decDeg);
                    setGaiaRadius(r.radiusDeg);
                  }}
                  className="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-[10px] text-slate-200 cursor-pointer"
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">RA (deg, 0–360)</span>
                <input
                  type="number"
                  min={0}
                  max={360}
                  step={0.1}
                  value={gaiaRa}
                  onChange={(e) => setGaiaRa(Number(e.target.value))}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2 py-1 text-xs font-mono text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Dec (deg, -90..90)</span>
                <input
                  type="number"
                  min={-90}
                  max={90}
                  step={0.1}
                  value={gaiaDec}
                  onChange={(e) => setGaiaDec(Number(e.target.value))}
                  className="w-full rounded-lg bg-slate-900/90 border border-white/15 px-2 py-1 text-xs font-mono text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-0.5">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-400">Cone Radius</span>
                  <span className="font-mono text-slate-200">{gaiaRadius.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={gaiaRadius}
                  onChange={(e) => setGaiaRadius(Number(e.target.value))}
                  className="w-full celestial-slider h-1.5"
                />
              </div>
              <div className="space-y-0.5">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-400">Row Limit</span>
                  <span className="font-mono text-slate-200">{gaiaLimit}</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={GAIA_SYNC_TAP_ROW_CAP}
                  step={50}
                  value={gaiaLimit}
                  onChange={(e) => setGaiaLimit(Number(e.target.value))}
                  className="w-full celestial-slider h-1.5"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleQueryGaia()}
                disabled={gaiaStatus === 'loading'}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/45 text-sky-100 text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {gaiaStatus === 'loading' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{gaiaStatus === 'loading' ? 'Querying ESA TAP…' : 'Query ESA Gaia DR3'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  gaiaCacheRef.current.clear();
                  setGaiaCacheCount(0);
                  setGaiaStars([]);
                  setGaiaStatus('idle');
                  setGaiaMessage('');
                }}
                title="Clear LRU sector cache"
                className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-slate-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {gaiaMessage && (
              <div
                className={`p-2.5 rounded-xl border text-[10px] leading-relaxed ${
                  gaiaStatus === 'live'
                    ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-200'
                    : gaiaStatus === 'timeout' || gaiaStatus === 'fallback'
                      ? 'bg-amber-500/12 border-amber-400/35 text-amber-200'
                      : 'bg-sky-500/12 border-sky-400/35 text-sky-200'
                }`}
              >
                {gaiaMessage}
              </div>
            )}

            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>LRU Cache: {gaiaCacheCount.toLocaleString()} stars</span>
              <span>
                {gaiaStars.length > 0
                  ? `${sixDCount} 6D · ${gaiaStars.length - sixDCount} 5D (no RV)`
                  : `Sync TAP cap: ${GAIA_SYNC_TAP_ROW_CAP.toLocaleString()} rows`}
              </span>
            </div>

            {gaiaStars.length > 0 && (
              <div className="rounded-xl border border-white/10 overflow-hidden divide-y divide-white/5 max-h-[260px] overflow-y-auto bg-white/[0.035]">
                {gaiaStars.slice(0, 60).map((s) => (
                  <div
                    key={s.sourceId}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-slate-100 truncate">{s.label}</div>
                      <div className="text-slate-400">
                        G {s.magG.toFixed(2)} · {s.distanceLy.toFixed(1)} ly · μ{' '}
                        {Math.hypot(s.pmRaMasYr, s.pmDecMasYr).toFixed(1)} mas/yr
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded font-mono text-[9px] border ${
                        s.hasRadialVelocity
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                          : 'bg-slate-700/40 border-white/15 text-slate-300'
                      }`}
                    >
                      {s.hasRadialVelocity ? '6D' : '5D'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <p className="text-[10px] text-slate-400 leading-relaxed">
              Uses ESA Gaia DR3 synchronous TAP (`parallax_over_error &gt; 10`, epoch J2016.0, 64-bit string{' '}
              <code>source_id</code>, 20s timeout with bundled catalog fallback). Multi-million star streaming
              requires offline HEALPix binary tiles.
            </p>
          </>
        )}

        {/* ═══ TAB 4: OPENSPACE-STYLE PROFILES ═══ */}
        {tab === 'profiles' && (
          <>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              One-click scenario presets modeled after{' '}
              <span className="text-slate-200">OpenSpace</span> (MIT License) `.profile` bundles —
              sets epoch, cosmic tier, focus target, and layer visibility together.
            </p>

            {horizonsStatus && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-sky-500/12 border border-sky-400/35 text-sky-200 text-[10px]">
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{horizonsStatus}</span>
              </div>
            )}

            <div className="space-y-2">
              {OBSERVATORY_PROFILES.map((profile) => {
                const isActive = activeProfileId === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => void handleActivateProfile(profile)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-400/16 border-sky-400/45 text-white'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{profile.name}</span>
                      <span className="font-mono text-[9px] text-slate-400 shrink-0">
                        {profile.openspaceRef}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-300/90 mt-1 leading-relaxed">
                      {profile.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[9px] font-mono text-slate-400">
                      <span className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10">
                        {profile.epochIso === 'live' ? 'Live UTC' : profile.epochIso.slice(0, 10)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 capitalize">
                        {profile.viewMode}
                      </span>
                      {profile.refreshJplHorizons && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                          JPL Horizons Live
                        </span>
                      )}
                    </div>
                    {profile.accuracyBadge && (
                      <p className="text-[9px] text-amber-200/85 mt-1.5 leading-snug">
                        {profile.accuracyBadge}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* ═══ TAB 5: MULTIPLAYER PLANETARIUM SYNC ═══ */}
        {tab === 'sync' && (
          <>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Planetarium Room Status</span>
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                    roomCode
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-slate-800 border-white/10 text-slate-400'
                  }`}
                >
                  {roomCode ? `Room ${roomCode}` : 'Not Connected'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                <span className="text-slate-400">Active Peers</span>
                <span className="font-mono text-right text-slate-100">{roomPeerCount}</span>
                <span className="text-slate-400">Role</span>
                <span className="font-mono text-right text-slate-100">
                  {roomCode ? (isRoomHost ? 'Host (Authoritative)' : 'Follower') : 'Solo'}
                </span>
                <span className="text-slate-400">Host Migration</span>
                <span className="font-mono text-right text-emerald-300">Automatic</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTogether();
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/45 text-sky-100 text-xs font-medium cursor-pointer"
            >
              <Users className="w-4 h-4" />
              <span>{roomCode ? 'Manage Active Room' : 'Create or Join Shared Room'}</span>
            </button>

            <div className="rounded-xl bg-white/[0.07] p-3 space-y-1.5 text-[10px]">
              <div className="font-semibold text-slate-200">Multiplayer Transport</div>
              <div className="font-mono text-sky-300 break-all">{wsOriginInfo.resolved}/ws/rooms</div>
              <p className="text-slate-400 leading-relaxed">
                {wsOriginInfo.configured
                  ? 'Configured via VITE_WS_ORIGIN WebSocket hub.'
                  : 'Uses the Express WebSocket hub when available, and automatically switches to Firebase Firestore real-time rooms on serverless deployments (such as Vercel).'}
              </p>
            </div>

            <p className="text-[10px] text-slate-400 leading-relaxed">
              Synced rooms broadcast authoritative epoch + playback speed (with velocity-aware clock
              extrapolation), shared camera view, and 3D laser sky-pointer coordinates. If the host
              disconnects, the earliest-joined peer is promoted automatically.
            </p>
          </>
        )}
      </div>
    </motion.aside>
  );
};
