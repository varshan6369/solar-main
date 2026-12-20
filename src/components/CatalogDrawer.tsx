import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { COLLAPSED_CHIP_MOTION, LEFT_DRAWER_MOTION } from '../utils/panelMotion';
import { ChevronLeft, ChevronRight, Compass, Search, X } from 'lucide-react';
import { parseDecInput, parseRaInput, pcToLy } from '../astronomy/coords';
import { STELLAR_CATALOG, StellarCategory } from '../astronomy/stellarCatalog';

interface CatalogDrawerProps {
  selectedStellarId: string | null;
  unitMode: 'ly' | 'pc';
  onSelectStellarId: (id: string) => void;
  onJumpCoordinates: (raHours: number, decDeg: number, distanceLy: number, label: string) => void;
}

type CategoryFilter = 'all' | StellarCategory;

const FILTER_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All (13)' },
  { id: 'star', label: 'Stars' },
  { id: 'dwarf', label: 'Dwarfs' },
  { id: 'neutron', label: 'Neutron' },
];

export const CatalogDrawer: React.FC<CatalogDrawerProps> = ({
  selectedStellarId,
  unitMode,
  onSelectStellarId,
  onJumpCoordinates,
}) => {
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 1024
  );
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [showCoordJump, setShowCoordJump] = useState(false);
  const [raInput, setRaInput] = useState('14h 29m 42.95s');
  const [decInput, setDecInput] = useState('-62° 40′ 46″');
  const [distInput, setDistInput] = useState('4.25');
  const [jumpError, setJumpError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedStellarId && typeof window !== 'undefined' && window.innerWidth < 768) {
      setCollapsed(true);
    }
  }, [selectedStellarId]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STELLAR_CATALOG.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        (entry.secondaryName && entry.secondaryName.toLowerCase().includes(q)) ||
        entry.spectralClass.toLowerCase().includes(q) ||
        entry.signatureTitle.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && filteredEntries.length > 0) {
      e.preventDefault();
      onSelectStellarId(filteredEntries[0].id);
    }
  };

  const handleCoordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ra = parseRaInput(raInput);
    const dec = parseDecInput(decInput);
    const rawDist = Number(distInput.trim());
    if (ra === null) {
      setJumpError('Invalid RA (use 0–24h or HHh MMm SSs)');
      return;
    }
    if (dec === null) {
      setJumpError('Invalid Dec (use -90..+90° or ±DD° MM′ SS″)');
      return;
    }
    if (!Number.isFinite(rawDist) || rawDist < 0 || rawDist > 2000) {
      setJumpError(`Distance must be 0–2000 ${unitMode}`);
      return;
    }
    setJumpError(null);
    const distLy = unitMode === 'pc' ? pcToLy(rawDist) : rawDist;
    onJumpCoordinates(ra, dec, distLy, `ICRS ${raInput.trim()} · ${rawDist}${unitMode}`);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setCollapsed(true);
    }
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {collapsed ? (
        <motion.div
          key="catalog-collapsed-chip"
          {...COLLAPSED_CHIP_MOTION}
          className="fixed top-[72px] left-4 z-20"
        >
          <button
            type="button"
            data-testid="catalog-expand-btn"
            onClick={() => setCollapsed(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-panel text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap cursor-pointer"
          >
            <span>Catalog (13)</span>
            <ChevronRight className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          </button>
        </motion.div>
      ) : (
        <motion.aside
          key="catalog-drawer-panel"
          {...LEFT_DRAWER_MOTION}
          aria-label="Stellar Neighborhood Catalog"
          data-testid="neighborhood-catalog-drawer"
          className="fixed top-[72px] left-3 sm:left-4 z-20 w-[268px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-264px)] min-h-[180px] flex flex-col rounded-2xl glass-panel overflow-hidden"
        >
      {/* Single-Line Clean Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/[0.08]">
        <div className="min-w-0">
          <h2 className="font-display text-[13px] font-semibold tracking-tight text-white truncate">
            Nearby Stars
          </h2>
          <p className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
            13 systems · ICRS J2000
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="coord-jump-toggle-btn"
            onClick={() => setShowCoordJump((v) => !v)}
            title="Jump to custom ICRS J2000 coordinates"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              showCoordJump
                ? 'bg-teal-500/22 text-teal-200 border border-teal-400/45'
                : 'bg-white/[0.05] text-slate-300 border border-white/10 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <Compass className="w-3 h-3" aria-hidden="true" />
            <span>RA/Dec</span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse catalog"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Optional ICRS Coordinate Jump Form */}
      {showCoordJump && (
        <form
          onSubmit={handleCoordSubmit}
          data-testid="coord-jump-form"
          className="px-3.5 py-2.5 border-b border-white/[0.08] bg-black/[0.12] space-y-2"
        >
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-teal-200">
            <span>Coordinate Jump (ICRS J2000)</span>
            <button
              type="button"
              onClick={() => setShowCoordJump(false)}
              className="text-white/60 hover:text-white cursor-pointer"
              aria-label="Close coordinate jump"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="block">
              <span className="text-[10px] font-mono text-white/75">RA (h / HMS)</span>
              <input
                type="text"
                value={raInput}
                onChange={(e) => setRaInput(e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1 rounded-full bg-white/[0.11] border-none text-[11px] font-mono text-white focus:outline-none focus:bg-white/[0.18]"
              />
            </label>
            <label className="block">
              <span className="text-[10px] font-mono text-white/75">Dec (° / DMS)</span>
              <input
                type="text"
                value={decInput}
                onChange={(e) => setDecInput(e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1 rounded-full bg-white/[0.11] border-none text-[11px] font-mono text-white focus:outline-none focus:bg-white/[0.18]"
              />
            </label>
          </div>
          <div className="flex items-end gap-1.5">
            <label className="flex-1 block">
              <span className="text-[10px] font-mono text-white/75">
                Distance ({unitMode})
              </span>
              <input
                type="text"
                value={distInput}
                onChange={(e) => setDistInput(e.target.value)}
                className="mt-0.5 w-full px-2.5 py-1 rounded-full bg-white/[0.11] border-none text-[11px] font-mono text-white tabular-nums focus:outline-none focus:bg-white/[0.18]"
              />
            </label>
            <button
              type="submit"
              data-testid="coord-jump-submit-btn"
              className="px-3 py-1 rounded-full glass-control-active text-[11px] font-medium whitespace-nowrap cursor-pointer"
            >
              Jump
            </button>
          </div>
          {jumpError && <p className="text-[10px] text-rose-200 font-mono">{jumpError}</p>}
        </form>
      )}

      {/* Search + Segmented Filter Tabs */}
      <div className="px-3 py-2 border-b border-white/[0.08] space-y-1.5">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-white/55 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            data-testid="catalog-search-input"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search star or class…"
            className="w-full pl-8 pr-7 py-1.5 rounded-full bg-white/[0.11] border-none text-xs text-white placeholder:text-white/50 focus:outline-none focus:bg-white/[0.18]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-lg bg-white/[0.04]">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`px-1.5 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                category === tab.id
                  ? 'bg-sky-400/22 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.id === 'all' ? 'All' : tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Catalog List */}
      <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-slate-800/70">
        {filteredEntries.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-400">
            No catalog entries match "{query}".
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const isSel = selectedStellarId === entry.id;
            const distText =
              entry.distanceLy === 0
                ? '0.00'
                : unitMode === 'pc'
                  ? entry.distancePc < 10
                    ? entry.distancePc.toFixed(2)
                    : Math.round(entry.distancePc).toLocaleString('en-US')
                  : entry.distanceLy < 100
                    ? entry.distanceLy.toFixed(2)
                    : Math.round(entry.distanceLy).toLocaleString('en-US');

            return (
              <button
                key={entry.id}
                type="button"
                data-testid={`catalog-item-${entry.id}`}
                onClick={() => onSelectStellarId(entry.id)}
                className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                  isSel
                    ? 'bg-sky-500/15 text-white'
                    : 'hover:bg-[#0B1220] text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                    style={{ backgroundColor: entry.accentColor }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">
                      {entry.name}
                      {entry.bodyCount === 2 && (
                        <span className="ml-1 text-[10px] font-mono text-slate-400">2×</span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {entry.spectralClass}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-mono tabular-nums text-slate-200">
                    {distText} {unitMode}
                  </div>
                  {entry.isContestedDistance && (
                    <div className="text-[10px] font-mono text-amber-300">± contested</div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};
