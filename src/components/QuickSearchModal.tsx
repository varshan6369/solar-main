import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Compass, Globe, Rocket, Search, Sparkles, Star, X, Zap } from 'lucide-react';
import {
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  MOONS_BY_ID,
  PLANET_ORDER,
  SPACECRAFT_BY_ID,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import { EXTRAGALACTIC_CATALOG } from '../astronomy/extragalacticCatalog';
import { UNIVERSE_TIERS } from '../three/playerSpaceship';
import type { ViewMode } from '../three/solarTypes';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';
import { MODAL_BACKDROP_MOTION, MODAL_PANEL_MOTION } from '../utils/panelMotion';

export interface CommandPaletteAction {
  id: string;
  label: string;
  sub: string;
  shortcut?: string;
  keywords?: string;
  accent?: string;
  run: () => void;
}

export interface SearchJumpResult {
  key: string;
  label: string;
  sub: string;
  category:
    | 'Action'
    | 'Tier'
    | 'Planet'
    | 'Moon'
    | 'Spacecraft'
    | 'Comet'
    | 'Star'
    | 'Exotic'
    | 'Galaxy';
  accent: string;
  shortcut?: string;
  action?: () => void;
  tier?: ViewMode;
  bodyId?: CelestialBodyId;
  stellarId?: string;
  extragalacticId?: string;
  searchBlob: string;
}

interface QuickSearchModalProps {
  open: boolean;
  actions?: CommandPaletteAction[];
  onClose: () => void;
  onJumpTier: (tier: ViewMode) => void;
  onSelectBody: (id: CelestialBodyId, tier: ViewMode) => void;
  onSelectStar: (id: string) => void;
  onSelectExtragalactic: (id: string, tier: ViewMode) => void;
}

function fuzzyScore(query: string, label: string, blob: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const l = label.toLowerCase();
  if (l === q) return 1000;
  if (l.startsWith(q)) return 600 - l.length;
  const idx = l.indexOf(q);
  if (idx >= 0) return 400 - idx * 4;
  if (blob.includes(q)) return 220;

  // Subsequence fuzzy match
  let qi = 0;
  let streak = 0;
  let bestStreak = 0;
  for (let i = 0; i < l.length && qi < q.length; i++) {
    if (l[i] === q[qi]) {
      qi++;
      streak++;
      if (streak > bestStreak) bestStreak = streak;
    } else {
      streak = 0;
    }
  }
  if (qi === q.length) return 80 + bestStreak * 15 - (l.length - q.length);
  return 0;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  actions = [],
  onClose,
  onJumpTier,
  onSelectBody,
  onSelectStar,
  onSelectExtragalactic,
}) => {
  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'actions' | 'objects'>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const catalog = useMemo<SearchJumpResult[]>(() => {
    const items: SearchJumpResult[] = [];

    for (const act of actions) {
      items.push({
        key: `action:${act.id}`,
        label: act.label,
        sub: act.sub,
        category: 'Action',
        accent: act.accent ?? '#38bdf8',
        shortcut: act.shortcut,
        action: act.run,
        searchBlob: `${act.label} ${act.sub} ${act.keywords ?? ''} ${act.shortcut ?? ''} action command`.toLowerCase(),
      });
    }

    for (const t of UNIVERSE_TIERS) {
      items.push({
        key: `tier:${t.id}`,
        label: `${t.index}. ${t.name}`,
        sub: `Scale Tier ${t.index}/8 · ${t.span}`,
        category: 'Tier',
        accent: '#38bdf8',
        tier: t.id,
        searchBlob: `${t.name} tier ${t.index} ${t.span} ${t.id}`.toLowerCase(),
      });
    }

    items.push({
      key: 'body:sun',
      label: CELESTIAL_BODIES.sun.name,
      sub: CELESTIAL_BODIES.sun.classification,
      category: 'Star',
      accent: CELESTIAL_BODIES.sun.accentColor,
      bodyId: 'sun',
      tier: 'solar',
      searchBlob: 'sun sol star solar system g2v'.toLowerCase(),
    });

    for (const id of PLANET_ORDER) {
      const b = CELESTIAL_BODIES[id];
      if (!b) continue;
      items.push({
        key: `body:${id}`,
        label: b.name,
        sub: b.classification,
        category: 'Planet',
        accent: b.accentColor,
        bodyId: id,
        tier: 'solar',
        searchBlob: `${b.name} ${b.classification} planet solar`.toLowerCase(),
      });
    }

    for (const m of Object.values(MOONS_BY_ID)) {
      const parent = CELESTIAL_BODIES[m.parentId]?.name ?? m.parentId;
      items.push({
        key: `moon:${m.id}`,
        label: m.name,
        sub: `${m.classification} · ${parent}`,
        category: 'Moon',
        accent: m.color,
        bodyId: m.id,
        tier: 'solar',
        searchBlob: `${m.name} ${m.classification} ${parent} moon`.toLowerCase(),
      });
    }

    for (const id of SPACECRAFT_ORDER) {
      const s = SPACECRAFT_BY_ID[id];
      if (!s) continue;
      items.push({
        key: `sc:${id}`,
        label: s.name,
        sub: s.classification,
        category: 'Spacecraft',
        accent: s.accentColor,
        bodyId: id,
        tier: 'solar',
        searchBlob: `${s.name} ${s.classification} probe spacecraft nasa`.toLowerCase(),
      });
    }

    for (const id of COMET_ORDER) {
      const c = COMETS_BY_ID[id];
      if (!c) continue;
      items.push({
        key: `comet:${id}`,
        label: c.name,
        sub: c.classification,
        category: 'Comet',
        accent: c.accentColor,
        bodyId: id,
        tier: 'solar',
        searchBlob: `${c.name} ${c.classification} comet`.toLowerCase(),
      });
    }

    for (const st of STELLAR_CATALOG) {
      items.push({
        key: `star:${st.id}`,
        label: st.name,
        sub: `${st.spectralClass} · ${st.distanceLy.toFixed(1)} ly · Neighborhood`,
        category: 'Star',
        accent: st.accentColor,
        stellarId: st.id,
        tier: 'neighborhood',
        searchBlob: `${st.name} ${st.spectralClass} star neighborhood`.toLowerCase(),
      });
    }

    for (const id of EXOTIC_ORDER) {
      const ex = EXOTIC_BODIES_BY_ID[id];
      if (!ex) continue;
      items.push({
        key: `exotic:${id}`,
        label: ex.name,
        sub: ex.classification,
        category: 'Exotic',
        accent: ex.accentColor,
        bodyId: id,
        tier: id as ViewMode,
        searchBlob: `${ex.name} ${ex.classification} exotic pulsar black hole supergiant`.toLowerCase(),
      });
    }

    items.push({
      key: 'exotic:ton618',
      label: 'TON 618 (Hyperluminous Quasar)',
      sub: 'Ultramassive Black Hole · ~66B M☉ est.',
      category: 'Exotic',
      accent: '#f43f5e',
      bodyId: 'ton618',
      tier: 'ton618',
      searchBlob: 'ton 618 quasar black hole ultramassive'.toLowerCase(),
    });

    for (const eg of EXTRAGALACTIC_CATALOG) {
      items.push({
        key: `eg:${eg.id}`,
        label: eg.name,
        sub: `${eg.classification} · ${eg.distanceLabel}`,
        category: 'Galaxy',
        accent: eg.accentHex,
        extragalacticId: eg.id,
        tier: eg.tier,
        searchBlob: `${eg.name} ${eg.shortLabel} ${eg.classification} ${eg.tier} galaxy cluster`.toLowerCase(),
      });
    }

    return items;
  }, [actions]);

  const results = useMemo(() => {
    const filtered = catalog.filter((item) => {
      if (filterTab === 'actions') return item.category === 'Action';
      if (filterTab === 'objects') return item.category !== 'Action';
      return true;
    });
    if (!query.trim()) return filtered.slice(0, 16);
    return filtered
      .map((item) => ({ item, score: fuzzyScore(query, item.label, item.searchBlob) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 18)
      .map((entry) => entry.item);
  }, [catalog, filterTab, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filterTab, open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setFilterTab('all');
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    const offEsc = registerEscapeHandler('quick-search-modal', ESCAPE_PRIORITY.MODAL, () => {
      onClose();
      return true;
    });
    return () => {
      offEsc();
      prev?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  const selectItem = (item: SearchJumpResult) => {
    onClose();
    if (item.action) {
      item.action();
    } else if (item.category === 'Tier' && item.tier) {
      onJumpTier(item.tier);
    } else if (item.stellarId) {
      onSelectStar(item.stellarId);
    } else if (item.extragalacticId && item.tier) {
      onSelectExtragalactic(item.extragalacticId, item.tier);
    } else if (item.bodyId && item.tier) {
      onSelectBody(item.bodyId, item.tier);
    }
  };

  if (!open) return null;

  return (
    <motion.div
      {...MODAL_BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette and universal jump search"
      data-testid="command-palette-modal"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/35 backdrop-blur-md"
      onClick={onClose}
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        className="w-full max-w-xl rounded-2xl glass-panel-elevated border border-white/15 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((i) => Math.min(results.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter' && results[activeIndex]) {
            e.preventDefault();
            selectItem(results[activeIndex]);
          }
        }}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
          <Search className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Run a command or jump to any planet, star, galaxy, or tier…"
            aria-label="Search commands and universe objects"
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {actions.length > 0 && (
          <div className="flex items-center gap-1 px-3 py-2 border-b border-white/[0.07] bg-white/[0.015]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'actions', label: 'Actions' },
                { id: 'objects', label: 'Objects' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`palette-tab-${tab.id}`}
                onClick={() => setFilterTab(tab.id)}
                aria-pressed={filterTab === tab.id}
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  filterTab === tab.id
                    ? 'bg-sky-400/20 text-sky-100'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <div className="max-h-[54vh] overflow-y-auto helios-scroll p-1.5">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              No matching commands or objects for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => {
              const active = idx === activeIndex;
              const Icon =
                item.category === 'Action'
                  ? Zap
                  : item.category === 'Tier'
                    ? Compass
                    : item.category === 'Spacecraft'
                      ? Rocket
                      : item.category === 'Star'
                        ? Star
                        : item.category === 'Exotic' || item.category === 'Galaxy'
                          ? Sparkles
                          : Globe;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`palette-item-${item.key}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => selectItem(item)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    active ? 'bg-sky-400/20 text-white' : 'text-slate-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: item.accent }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{item.label}</div>
                      <div className="text-[11px] text-slate-400 truncate">{item.sub}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.shortcut && (
                      <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/10 text-slate-300">
                        {item.shortcut}
                      </kbd>
                    )}
                    <span className="font-mono text-[10px] text-slate-400">
                      {item.category}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-white/10 bg-white/[0.02] font-mono text-[10px] text-slate-400">
          <span>↑↓ navigate · Enter run · Esc close</span>
          <span>Ctrl+K / /</span>
        </div>
      </motion.div>
    </motion.div>
  );
};
