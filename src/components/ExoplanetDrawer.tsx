import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { RIGHT_DRAWER_MOTION } from '../utils/panelMotion';
import { ArrowDownToLine, Globe, RefreshCw, Search, X } from 'lucide-react';
import {
  classifyExoplanet,
  ExoplanetFilter,
  ExoplanetRecord,
  fetchExoplanets,
} from '../astronomy/exoplanets';

interface ExoplanetDrawerProps {
  open: boolean;
  activePlanetName: string | null;
  onClose: () => void;
  onVisitPlanet: (planet: ExoplanetRecord, mode: 'orbit' | 'surface') => void;
}

const FILTER_TABS: ReadonlyArray<{ id: ExoplanetFilter; label: string }> = [
  { id: 'all', label: 'Featured' },
  { id: 'habitable', label: 'Habitable' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'lava', label: 'Lava' },
  { id: 'ice', label: 'Ice' },
  { id: 'gas', label: 'Gas Giants' },
  { id: 'nearest', label: 'Nearest' },
];

export const ExoplanetDrawer: React.FC<ExoplanetDrawerProps> = ({
  open,
  activePlanetName,
  onClose,
  onVisitPlanet,
}) => {
  const [filter, setFilter] = useState<ExoplanetFilter>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [planets, setPlanets] = useState<ExoplanetRecord[]>([]);
  const [source, setSource] = useState<'live' | 'fallback' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 280);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchExoplanets(filter, debouncedQuery, 24, ctrl.signal)
      .then((res) => {
        setPlanets(res.planets);
        setSource(res.source);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load exoplanet archive.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [open, filter, debouncedQuery, reloadNonce]);

  if (!open) return null;

  return (
    <motion.aside
      {...RIGHT_DRAWER_MOTION}
      aria-label="NASA Exoplanet Archive"
      className="fixed top-[66px] right-3 sm:right-5 bottom-4 w-[min(410px,calc(100vw-24px))] z-30 flex flex-col rounded-2xl border border-white/12 bg-[#090e1a]/92 text-slate-100 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Exoplanet Archive
          </h2>
          <p className="text-[11px] font-mono mt-0.5 flex items-center gap-2">
            {source === 'live' ? (
              <span className="text-emerald-300">● Live · NASA Caltech TAP</span>
            ) : source === 'fallback' ? (
              <>
                <span className="text-amber-300">▲ Reference Archive · Offline</span>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="text-sky-300 hover:text-sky-200 underline cursor-pointer"
                >
                  Retry
                </button>
              </>
            ) : (
              <span className="text-slate-400">NASA confirmed planetary systems</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Exoplanet Archive"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search & Filter Controls */}
      <div className="px-4 py-3 space-y-2.5 border-b border-white/10">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search TRAPPIST-1, Kepler, TOI, Proxima..."
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 helios-scroll">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-400/20 text-sky-200 border border-sky-400/45'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results List */}
      <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
        {loading && (
          <div className="p-4 space-y-3">
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className="h-20 rounded-xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="p-6 text-center space-y-3">
            <p className="text-xs text-rose-300">{error}</p>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loading && !error && planets.length === 0 && (
          <div className="p-8 text-center text-xs text-slate-400">
            No confirmed exoplanets matched that filter and search query.
          </div>
        )}

        {!loading &&
          !error &&
          planets.map((p) => {
            const phys = classifyExoplanet(p);
            const isActive = activePlanetName === p.name;
            return (
              <div
                key={p.name}
                className={`px-4 py-3.5 transition-colors ${
                  isActive ? 'bg-sky-400/[0.09]' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                        style={{ background: phys.terrainSecondaryHex }}
                      />
                      <h3 className="font-display text-sm font-semibold text-white truncate">
                        {p.name}
                      </h3>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>{phys.biomeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{p.distanceLy.toLocaleString('en-US')} ly</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{p.eqTempK} K</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.discoveryYear}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-semibold text-sky-300 tabular-nums">
                      ESI {phys.earthSimilarityIndex.toFixed(2)}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {phys.surfaceGravityG.toFixed(2)} g
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onVisitPlanet(p, 'orbit')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Visit Orbit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onVisitPlanet(p, 'surface')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium bg-sky-400/18 hover:bg-sky-400/28 border border-sky-400/45 text-sky-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{phys.canLandSolid ? 'Land on Surface' : 'Cloud Deck'}</span>
                  </button>
                </div>
              </div>
            );
          })}
      </div>
    </motion.aside>
  );
};
