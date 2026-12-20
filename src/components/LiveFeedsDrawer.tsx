import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { RIGHT_DRAWER_MOTION } from '../utils/panelMotion';
import {
  Globe,
  Image as ImageIcon,
  Navigation,
  Orbit,
  Radio,
  RefreshCw,
  Satellite,
  Search,
  Sun,
  Moon,
  X,
} from 'lucide-react';
import type { CelestialBodyId, SpacecraftId } from '../astronomy/planetsData';
import type { SbdbBodyRecord } from '../astronomy/sbdbCatalog';
import {
  EclipsePrediction,
  searchNextLunarEclipse,
  searchNextSolarEclipse,
} from '../astronomy/ephemeris';

import { TelescopeMediaStrip } from './TelescopeMediaStrip';

type FeedTab = 'neos' | 'sbdb' | 'missions' | 'telescope' | 'apod' | 'epic' | 'eclipses';

interface NeoItem {
  id: string;
  name: string;
  hazardous: boolean;
  diameterMinM: number;
  diameterMaxM: number;
  missLunar: number;
  missKm: number;
  velocityKmS: number;
  approachTime: string;
}

interface HorizonsMissionItem {
  id: string;
  name: string;
  source: 'live' | 'offline';
  reference?: string;
  distanceAU?: number;
  distanceKm?: number;
  speedKmS?: number;
  epochUtc?: string;
}

interface ApodItem {
  date: string;
  title: string;
  explanation: string;
  mediaType: string;
  imageUrl: string | null;
  copyright: string;
}

interface EpicItem {
  date: string;
  caption: string;
  imageUrl: string | null;
  lat: number;
  lon: number;
}

interface LiveFeedsDrawerProps {
  open: boolean;
  simJd: number;
  onClose: () => void;
  onFocusSpacecraft: (id: SpacecraftId) => void;
  onFocusBody: (id: CelestialBodyId) => void;
  onJumpToJd: (jd: number) => void;
}

const VALID_CRAFT_IDS = new Set<string>(['iss', 'hubble', 'jwst', 'parker', 'juno', 'cassini', 'voyager1']);

export const LiveFeedsDrawer: React.FC<LiveFeedsDrawerProps> = ({
  open,
  simJd,
  onClose,
  onFocusSpacecraft,
  onFocusBody,
  onJumpToJd,
}) => {
  const [tab, setTab] = useState<FeedTab>('neos');
  const [telescopePreset, setTelescopePreset] = useState<string>('James Webb Space Telescope');
  const [telescopeVideosOnly, setTelescopeVideosOnly] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);

  const [neosSource, setNeosSource] = useState<'idle' | 'live' | 'offline'>('idle');
  const [neosMsg, setNeosMsg] = useState<string | null>(null);
  const [neos, setNeos] = useState<NeoItem[]>([]);

  const [sbdbSource, setSbdbSource] = useState<'idle' | 'live' | 'offline'>('idle');
  const [sbdbQuery, setSbdbQuery] = useState('');
  const [sbdbMsg, setSbdbMsg] = useState<string | null>(null);
  const [sbdbBodies, setSbdbBodies] = useState<SbdbBodyRecord[]>([]);
  const [sbdbSearchResult, setSbdbSearchResult] = useState<SbdbBodyRecord | null>(null);
  const [sbdbSearching, setSbdbSearching] = useState(false);
  const [sbdbVectors, setSbdbVectors] = useState<
    Record<
      string,
      {
        loading?: boolean;
        source?: string;
        xAU?: number;
        yAU?: number;
        zAU?: number;
        speedKmS?: number;
        error?: string;
      }
    >
  >({});

  const [missionsSource, setMissionsSource] = useState<'idle' | 'live' | 'offline'>('idle');
  const [missions, setMissions] = useState<HorizonsMissionItem[]>([]);

  const [apodSource, setApodSource] = useState<'idle' | 'live' | 'offline'>('idle');
  const [apodMsg, setApodMsg] = useState<string | null>(null);
  const [apod, setApod] = useState<ApodItem | null>(null);
  const [apodImgBroken, setApodImgBroken] = useState(false);

  const [epicSource, setEpicSource] = useState<'idle' | 'live' | 'offline'>('idle');
  const [epicMsg, setEpicMsg] = useState<string | null>(null);
  const [epic, setEpic] = useState<EpicItem | null>(null);
  const [epicImgBroken, setEpicImgBroken] = useState(false);

  const [solarEclipse, setSolarEclipse] = useState<EclipsePrediction | null>(null);
  const [lunarEclipse, setLunarEclipse] = useState<EclipsePrediction | null>(null);
  const simJdRef = React.useRef(simJd);
  simJdRef.current = simJd;

  const loadTab = useCallback(async (target: FeedTab, forceRefresh = false) => {
    if (target === 'eclipses') {
      setSolarEclipse(searchNextSolarEclipse(simJdRef.current));
      setLunarEclipse(searchNextLunarEclipse(simJdRef.current));
      return;
    }

    const q = forceRefresh ? '?refresh=1' : '';
    setLoading(true);
    try {
      if (target === 'neos') {
        const res = await fetch(`/api/nasa/neos${q}`);
        if (!res.ok) throw new Error('status');
        const json = await res.json();
        setNeosSource(json.source === 'live' ? 'live' : 'offline');
        setNeosMsg(json.message ?? null);
        setNeos(Array.isArray(json.neos) ? json.neos : []);
      } else if (target === 'sbdb') {
        const res = await fetch(`/api/jpl/sbdb?preset=notable${forceRefresh ? '&refresh=1' : ''}`);
        if (!res.ok) throw new Error('status');
        const json = await res.json();
        setSbdbSource(json.source === 'live' ? 'live' : 'offline');
        setSbdbMsg(json.message ?? null);
        setSbdbBodies(Array.isArray(json.bodies) ? json.bodies : []);
      } else if (target === 'missions') {
        const res = await fetch(`/api/jpl/horizons?mission=all${forceRefresh ? '&refresh=1' : ''}`);
        if (!res.ok) throw new Error('status');
        const json = await res.json();
        setMissionsSource(json.source === 'live' ? 'live' : 'offline');
        const list = json.missions && typeof json.missions === 'object'
          ? (Object.values(json.missions) as HorizonsMissionItem[])
          : [];
        setMissions(list);
      } else if (target === 'apod') {
        setApodImgBroken(false);
        const res = await fetch(`/api/nasa/apod${q}`);
        if (!res.ok) throw new Error('status');
        const json = await res.json();
        setApodSource(json.source === 'live' ? 'live' : 'offline');
        setApodMsg(json.message ?? null);
        setApod(json.apod ?? null);
      } else if (target === 'epic') {
        setEpicImgBroken(false);
        const res = await fetch(`/api/nasa/epic${q}`);
        if (!res.ok) throw new Error('status');
        const json = await res.json();
        setEpicSource(json.source === 'live' ? 'live' : 'offline');
        setEpicMsg(json.message ?? null);
        setEpic(json.epic ?? null);
      }
    } catch {
      if (target === 'neos') {
        setNeosSource('offline');
        setNeosMsg('Proxy unreachable; local astronomy-engine ephemeris remains active.');
      } else if (target === 'sbdb') {
        setSbdbSource('offline');
        setSbdbMsg('JPL SBDB proxy unavailable.');
      } else if (target === 'missions') {
        setMissionsSource('offline');
      } else if (target === 'apod') {
        setApodSource('offline');
        setApodMsg('Could not load APOD.');
      } else if (target === 'epic') {
        setEpicSource('offline');
        setEpicMsg('Could not load DSCOVR EPIC.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSearchSbdb = useCallback(async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setSbdbSearchResult(null);
      setSbdbMsg(null);
      return;
    }
    setSbdbSearching(true);
    setSbdbMsg(null);
    try {
      const res = await fetch(`/api/jpl/sbdb?sstr=${encodeURIComponent(trimmed)}`);
      if (!res.ok) throw new Error('status');
      const json = await res.json();
      setSbdbSource(json.source === 'live' ? 'live' : 'offline');
      setSbdbSearchResult(json.body ?? null);
      setSbdbMsg(json.message ?? (json.body ? null : `No JPL SBDB match for "${trimmed}".`));
    } catch {
      setSbdbMsg('Failed to query JPL SBDB.');
    } finally {
      setSbdbSearching(false);
    }
  }, []);

  const handleFetchSbdbVector = useCallback(async (horizonsKey: string, spkid: string) => {
    setSbdbVectors((prev) => ({ ...prev, [spkid]: { loading: true } }));
    try {
      const now = new Date();
      const start = now.toISOString().slice(0, 10);
      const stop = new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
      const res = await fetch(
        `/api/jpl/vectors?body=${encodeURIComponent(horizonsKey)}&center=helio&start=${start}&stop=${stop}&step=1d`
      );
      if (!res.ok) throw new Error('status');
      const json = await res.json();
      const s = Array.isArray(json.samples) ? json.samples[0] : null;
      if (s) {
        const speedKmS = (Math.hypot(s.vxAuDay, s.vyAuDay, s.vzAuDay) * 149_597_870.7) / 86_400;
        setSbdbVectors((prev) => ({
          ...prev,
          [spkid]: {
            loading: false,
            source: json.source,
            xAU: s.xAU,
            yAU: s.yAU,
            zAU: s.zAU,
            speedKmS,
          },
        }));
      } else {
        setSbdbVectors((prev) => ({
          ...prev,
          [spkid]: { loading: false, source: json.source, error: 'Horizons offline' },
        }));
      }
    } catch {
      setSbdbVectors((prev) => ({
        ...prev,
        [spkid]: { loading: false, error: 'Vector lookup failed' },
      }));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (tab === 'neos' && neosSource === 'idle') void loadTab('neos');
    else if (tab === 'sbdb' && sbdbSource === 'idle') void loadTab('sbdb');
    else if (tab === 'missions' && missionsSource === 'idle') void loadTab('missions');
    else if (tab === 'apod' && apodSource === 'idle') void loadTab('apod');
    else if (tab === 'epic' && epicSource === 'idle') void loadTab('epic');
    else if (tab === 'eclipses' && !solarEclipse && !lunarEclipse) {
      setSolarEclipse(searchNextSolarEclipse(simJdRef.current));
      setLunarEclipse(searchNextLunarEclipse(simJdRef.current));
    }
  }, [open, tab, neosSource, sbdbSource, missionsSource, apodSource, epicSource, solarEclipse, lunarEclipse, loadTab]);

  if (!open) return null;

  const activeTabSource =
    tab === 'neos'
      ? neosSource
      : tab === 'sbdb'
        ? sbdbSource
        : tab === 'missions'
          ? missionsSource
          : tab === 'apod'
            ? apodSource
            : epicSource;

  const activeStatus =
    tab === 'eclipses'
      ? { label: '● Local Ephemeris · astronomy-engine', cls: 'text-sky-300' }
      : tab === 'telescope'
        ? { label: '● Live · NASA Image & Video Library', cls: 'text-emerald-300' }
        : loading
          ? { label: '◌ Syncing Telemetry…', cls: 'text-slate-300' }
          : activeTabSource === 'live'
            ? { label: '● Live Telemetry · NASA / JPL', cls: 'text-emerald-300' }
            : { label: '▲ Reference Catalog · Upstream Fallback', cls: 'text-amber-300' };

  return (
    <motion.aside
      {...RIGHT_DRAWER_MOTION}
      data-testid="live-feeds-drawer"
      aria-label="Live NASA and JPL feeds"
      className="fixed top-[68px] right-3 sm:right-5 bottom-[104px] z-30 w-[min(410px,calc(100vw-24px))] flex flex-col glass-panel-elevated rounded-2xl overflow-hidden text-slate-100"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-white/[0.08]">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Live Observatory Feeds
          </h2>
          <p className={`mt-0.5 text-[11px] font-mono ${activeStatus.cls}`}>
            {activeStatus.label}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {tab !== 'eclipses' && (
            <button
              type="button"
              onClick={() => void loadTab(tab, true)}
              disabled={loading}
              aria-label="Refresh feed"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live feeds"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Interactive segmented filter tabs */}
      <div className="flex items-center gap-1 px-3 py-2 border-b border-white/[0.08] bg-white/[0.025] overflow-x-auto">
        {(
          [
            { id: 'neos', label: 'NEOs' },
            { id: 'sbdb', label: 'Small Bodies' },
            { id: 'missions', label: 'Missions' },
            { id: 'telescope', label: 'Telescope' },
            { id: 'eclipses', label: 'Eclipses' },
            { id: 'apod', label: 'APOD' },
            { id: 'epic', label: 'EPIC Earth' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-800 text-sky-200'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-xs">
        {loading && (
          <div className="space-y-2.5 py-2">
            <div className="h-12 rounded-lg bg-slate-800/50 animate-pulse" />
            <div className="h-12 rounded-lg bg-slate-800/40 animate-pulse" />
            <div className="h-12 rounded-lg bg-slate-800/30 animate-pulse" />
          </div>
        )}

        {/* TAB 1: Near-Earth Objects */}
        {!loading && tab === 'neos' && (
          <>
            {neosMsg && (
              <p className="text-[11px] text-amber-300/90 leading-relaxed pb-2 border-b border-slate-800">
                {neosMsg}
              </p>
            )}
            {neos.length === 0 ? (
              <div className="py-8 text-center text-slate-400 space-y-1.5">
                <Radio className="w-5 h-5 mx-auto text-slate-500" aria-hidden="true" />
                <p>No live close-approach entries available right now.</p>
                <p className="text-[11px] text-slate-500">
                  Local VSOP87 planetary positions remain active via astronomy-engine.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {neos.map((n) => (
                  <div key={n.id} className="py-2.5 first:pt-0 space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-white truncate">{n.name}</span>
                      <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                        {n.missLunar.toFixed(2)} LD
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>{n.diameterMinM}–{n.diameterMaxM} m</span>
                      <span aria-hidden="true">·</span>
                      <span>{n.velocityKmS.toFixed(1)} km/s</span>
                      <span aria-hidden="true">·</span>
                      <span>{(n.missKm / 1_000_000).toFixed(2)}M km</span>
                      {n.hazardous && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300">Potentially hazardous</span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* TAB 1b: JPL Small-Body Database (Asteroids & Comets + Live Horizons Vectors) */}
        {!loading && tab === 'sbdb' && (
          <div className="space-y-3" data-testid="sbdb-tab-content">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearchSbdb(sbdbQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="sbdb-search-input"
                  value={sbdbQuery}
                  onChange={(e) => setSbdbQuery(e.target.value)}
                  placeholder="Lookup asteroid or comet (e.g. Apophis, Bennu, 1P)"
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-white/15 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
                />
              </div>
              <button
                type="submit"
                disabled={sbdbSearching}
                data-testid="sbdb-search-btn"
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[11px] font-medium text-sky-200 cursor-pointer disabled:opacity-50"
              >
                {sbdbSearching ? '…' : 'Lookup'}
              </button>
              {sbdbSearchResult && (
                <button
                  type="button"
                  onClick={() => {
                    setSbdbQuery('');
                    setSbdbSearchResult(null);
                    setSbdbMsg(null);
                  }}
                  className="px-2 py-1.5 rounded-lg border border-white/10 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </form>

            {sbdbMsg && (
              <p className="text-[11px] text-amber-300/90 leading-relaxed pb-1.5 border-b border-slate-800">
                {sbdbMsg}
              </p>
            )}

            <div className="divide-y divide-slate-800/80">
              {(sbdbSearchResult ? [sbdbSearchResult] : sbdbBodies).map((b) => {
                const vec = sbdbVectors[b.spkid];
                return (
                  <div key={b.spkid} className="py-2.5 first:pt-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">{b.fullName}</div>
                        <div className="text-[10.5px] font-mono text-slate-400">
                          {b.orbitClass}
                          {b.physical.spectralType ? ` · Type ${b.physical.spectralType}` : ''}
                          {b.pha ? ' · PHA' : b.neo ? ' · NEO' : ''}
                        </div>
                      </div>
                      {b.physical.diameterKm !== null && (
                        <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                          Ø {b.physical.diameterKm >= 10
                            ? `${b.physical.diameterKm.toFixed(1)} km`
                            : `${Math.round(b.physical.diameterKm * 1000)} m`}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-x-2 gap-y-1 text-[10.5px] font-mono tabular-nums text-slate-300/90">
                      <span>a {b.elements.aAu !== null ? `${b.elements.aAu.toFixed(3)} AU` : '—'}</span>
                      <span>e {b.elements.e !== null ? b.elements.e.toFixed(3) : '—'}</span>
                      <span>i {b.elements.iDeg !== null ? `${b.elements.iDeg.toFixed(2)}°` : '—'}</span>
                      <span>H {b.physical.absMagH !== null ? b.physical.absMagH.toFixed(1) : '—'}</span>
                      <span>Alb {b.physical.albedo !== null ? b.physical.albedo.toFixed(2) : '—'}</span>
                      <span>MOID {b.moidAu !== null ? `${b.moidAu.toFixed(4)} AU` : '—'}</span>
                    </div>

                    {b.nextCloseApproach && (
                      <div className="text-[10.5px] font-mono tabular-nums text-amber-200/90">
                        Close approach: {b.nextCloseApproach.dateUtc} · {b.nextCloseApproach.distAu.toFixed(5)} AU
                        {b.nextCloseApproach.vRelKmS !== null
                          ? ` (${b.nextCloseApproach.vRelKmS.toFixed(1)} km/s)`
                          : ''}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] font-mono text-slate-500">
                        {b.source === 'sbdb-live' ? 'JPL SBDB Live' : 'JPL Reference Catalog'}
                      </span>
                      {b.horizonsKey && (
                        <button
                          type="button"
                          onClick={() => void handleFetchSbdbVector(b.horizonsKey!, b.spkid)}
                          disabled={Boolean(vec?.loading)}
                          data-testid={`sbdb-vector-btn-${b.horizonsKey}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-mono text-cyan-200 bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/35 cursor-pointer disabled:opacity-50"
                        >
                          <Orbit className="w-3 h-3" aria-hidden="true" />
                          <span>{vec?.loading ? 'Syncing…' : 'Horizons Vector'}</span>
                        </button>
                      )}
                    </div>

                    {vec && !vec.loading && (
                      <div className="rounded-lg bg-slate-900/75 border border-cyan-400/20 px-2.5 py-1.5 text-[10.5px] font-mono tabular-nums text-cyan-100">
                        {vec.error ? (
                          <span className="text-amber-300">{vec.error}</span>
                        ) : (
                          <span>
                            Helio (AU): {vec.xAU?.toFixed(4)}, {vec.yAU?.toFixed(4)}, {vec.zAU?.toFixed(4)} ·{' '}
                            {vec.speedKmS?.toFixed(2)} km/s
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: Live JPL Horizons Missions */}
        {!loading && tab === 'missions' && (
          <div className="divide-y divide-slate-800/80">
            {(missions.length > 0
              ? missions
              : [
                  { id: 'voyager1', name: 'Voyager 1', source: 'offline' as const },
                  { id: 'jwst', name: 'James Webb Space Telescope', source: 'offline' as const },
                  { id: 'parker', name: 'Parker Solar Probe', source: 'offline' as const },
                  { id: 'juno', name: 'Juno Orbiter', source: 'offline' as const },
                  { id: 'hubble', name: 'Hubble Space Telescope', source: 'offline' as const },
                  { id: 'iss', name: 'International Space Station', source: 'offline' as const },
                ]
            ).map((m) => (
              <div key={m.id} className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">{m.name}</div>
                  {m.source === 'live' && typeof m.distanceAU === 'number' ? (
                    <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                      {m.reference === 'Geocentric' && typeof m.distanceKm === 'number'
                        ? `${Math.round(m.distanceKm).toLocaleString('en-US')} km`
                        : `${m.distanceAU.toFixed(4)} AU`}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{m.speedKmS?.toFixed(2)} km/s</span>
                    </div>
                  ) : (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Local orbital model · JPL Horizons cached
                    </div>
                  )}
                </div>
                {VALID_CRAFT_IDS.has(m.id) && (
                  <button
                    type="button"
                    onClick={() => onFocusSpacecraft(m.id as SpacecraftId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 shrink-0 cursor-pointer transition-colors"
                  >
                    <Satellite className="w-3 h-3" aria-hidden="true" />
                    <span>Focus</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: Solar & Lunar Eclipse Predictor (astronomy-engine) */}
        {!loading && tab === 'eclipses' && (
          <div className="space-y-4">
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Computed locally from the active simulation clock via <span className="font-mono text-slate-200">astronomy-engine</span>. Step forward to inspect each Earth–Moon–Sun syzygy alignment.
            </p>

            {/* Next Global Solar Eclipse */}
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium text-white">
                  <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Next Solar Eclipse</span>
                </span>
                {solarEclipse && (
                  <span className="text-[11px] font-mono text-amber-300 capitalize">
                    {solarEclipse.kind}
                  </span>
                )}
              </div>
              {solarEclipse ? (
                <>
                  <div className="font-mono tabular-nums text-sm font-semibold text-white">
                    {solarEclipse.peakUtcLabel}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400">
                    {solarEclipse.obscuration !== undefined
                      ? `Obscuration ${(solarEclipse.obscuration * 100).toFixed(1)}%`
                      : 'Global peak alignment'}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToJd(solarEclipse.peakJd);
                        onFocusBody('earth');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-medium bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 border border-amber-400/40 cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" aria-hidden="true" />
                      <span>Jump to Peak</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSolarEclipse(searchNextSolarEclipse(solarEclipse.peakJd))}
                      className="px-2.5 py-1.5 rounded-md text-[11px] text-slate-300 hover:text-white border border-slate-700 hover:border-slate-500 cursor-pointer"
                    >
                      Find Following
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-500">Out of ephemeris search range.</p>
              )}
            </div>

            {/* Next Lunar Eclipse */}
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-medium text-white">
                  <Moon className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                  <span>Next Lunar Eclipse</span>
                </span>
                {lunarEclipse && (
                  <span className="text-[11px] font-mono text-sky-300 capitalize">
                    {lunarEclipse.kind}
                  </span>
                )}
              </div>
              {lunarEclipse ? (
                <>
                  <div className="font-mono tabular-nums text-sm font-semibold text-white">
                    {lunarEclipse.peakUtcLabel}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400">
                    {lunarEclipse.magnitude !== undefined && (
                      <span>Obscuration {(lunarEclipse.magnitude * 100).toFixed(1)}%</span>
                    )}
                    {lunarEclipse.durationMin !== undefined && (
                      <span>
                        {lunarEclipse.magnitude !== undefined ? ' · ' : ''}
                        ~{lunarEclipse.durationMin} min phase
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToJd(lunarEclipse.peakJd);
                        onFocusBody('moon');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" aria-hidden="true" />
                      <span>Jump to Peak</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLunarEclipse(searchNextLunarEclipse(lunarEclipse.peakJd))}
                      className="px-2.5 py-1.5 rounded-md text-[11px] text-slate-300 hover:text-white border border-slate-700 hover:border-slate-500 cursor-pointer"
                    >
                      Find Following
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-500">Out of ephemeris search range.</p>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: NASA APOD */}
        {!loading && tab === 'apod' && (
          apod ? (
            <div className="space-y-3">
              {apod.imageUrl && !apodImgBroken ? (
                <img
                  src={apod.imageUrl}
                  alt={apod.title}
                  referrerPolicy="no-referrer"
                  onError={() => setApodImgBroken(true)}
                  className="w-full aspect-video object-cover rounded-lg border border-slate-800 bg-black"
                />
              ) : (
                <div className="w-full aspect-video rounded-lg border border-slate-800 bg-gradient-to-br from-slate-900 to-black flex flex-col items-center justify-center gap-2 text-slate-400 px-4 text-center">
                  <ImageIcon className="w-5 h-5 text-slate-500" aria-hidden="true" />
                  <span className="text-[11px]">{apod.title}</span>
                </div>
              )}
              <div>
                <h3 className="font-display text-sm font-semibold text-white text-balance">
                  {apod.title}
                </h3>
                <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                  {apod.date} · {apod.copyright}
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-300">
                {apod.explanation}
              </p>
            </div>
          ) : (
            <div className="py-8 text-center text-slate-400 space-y-1.5">
              <ImageIcon className="w-5 h-5 mx-auto text-slate-500" aria-hidden="true" />
              <p>{apodMsg || 'NASA APOD currently unavailable.'}</p>
            </div>
          )
        )}

        {/* TAB 5: DSCOVR EPIC Earth */}
        {!loading && tab === 'epic' && (
          epic ? (
            <div className="space-y-3">
              {epic.imageUrl && !epicImgBroken ? (
                <img
                  src={epic.imageUrl}
                  alt={epic.caption}
                  referrerPolicy="no-referrer"
                  onError={() => setEpicImgBroken(true)}
                  className="w-full aspect-square object-contain rounded-lg border border-slate-800 bg-black"
                />
              ) : (
                <div className="w-full aspect-square rounded-lg border border-slate-800 bg-gradient-to-br from-slate-900 to-black flex flex-col items-center justify-center gap-2 text-slate-400 px-4 text-center">
                  <Globe className="w-6 h-6 text-sky-400/70" aria-hidden="true" />
                  <span className="text-[11px]">DSCOVR EPIC Full-Disc Earth</span>
                </div>
              )}
              <div>
                <div className="font-mono tabular-nums text-[11px] text-sky-300">
                  {epic.date} UTC · Lat {epic.lat}° · Lon {epic.lon}°
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                  {epic.caption}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onFocusBody('earth')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-medium bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 border border-sky-400/35 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Focus 3D Earth</span>
              </button>
            </div>
          ) : (
            <div className="py-8 text-center text-slate-400 space-y-1.5">
              <Globe className="w-5 h-5 mx-auto text-slate-500" aria-hidden="true" />
              <p>{epicMsg || 'DSCOVR EPIC archive currently unavailable.'}</p>
            </div>
          )
        )}
        {/* TAB 6: Live NASA / JWST / Hubble / Chandra Telescope Archive & Videos */}
        {!loading && tab === 'telescope' && (
          <div className="space-y-3">
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Live public-domain observations and MP4 mission footage directly from NASA&apos;s Image &amp; Video Library (JWST, Hubble, Chandra, SDO).
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'JWST', q: 'James Webb Space Telescope', vid: false },
                { label: 'Hubble Deep', q: 'Hubble galaxy cluster', vid: false },
                { label: 'Chandra X-Ray', q: 'Chandra nebula black hole', vid: false },
                { label: 'Solar SDO', q: 'Solar Dynamics Observatory flare', vid: false },
                { label: 'Videos', q: 'James Webb Hubble nebula', vid: true },
              ].map((chip) => {
                const isActive =
                  telescopePreset === chip.q && telescopeVideosOnly === chip.vid;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setTelescopePreset(chip.q);
                      setTelescopeVideosOnly(chip.vid);
                    }}
                    className={`px-2 py-1 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-white/[0.03] text-slate-400 border-white/10 hover:text-slate-100'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            <TelescopeMediaStrip
              query={telescopePreset}
              label={telescopeVideosOnly ? 'Official NASA Videos (MP4)' : telescopePreset}
              mediaMode={telescopeVideosOnly ? 'video' : 'image'}
              limit={9}
            />
          </div>
        )}
      </div>
    </motion.aside>
  );
};
