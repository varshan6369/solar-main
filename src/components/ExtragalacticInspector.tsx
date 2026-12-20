import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { INSPECTOR_RIGHT_MOTION } from '../utils/panelMotion';
import { Crosshair, X } from 'lucide-react';
import { EXTRAGALACTIC_BY_ID } from '../astronomy/extragalacticCatalog';
import { queryPairwiseRelation, UNIVERSE_NODES_BY_ID } from '../astronomy/universeNodeGraph';
import { TelescopeMediaStrip } from './TelescopeMediaStrip';

interface ExtragalacticInspectorProps {
  selectedId: string | null;
  onClose: () => void;
  onFocus: (id: string) => void;
  onEnterInnerTier?: () => void;
}

const TIER_TITLES: Record<string, string> = {
  localgroup: 'Local Group · Tier 4',
  virgo: 'Virgo Supercluster · Tier 5',
  supercluster: 'Laniakea Supercluster · Tier 6',
  cosmicweb: 'Cosmic Web · Tier 7',
  universe: 'Observable Universe · Tier 8',
};

const QUICK_ANCHORS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'sol', label: 'Sol (Origin)' },
  { id: 'mw', label: 'Milky Way (Sgr A*)' },
  { id: 'm31', label: 'Andromeda (M31)' },
  { id: 'virgo', label: 'Virgo Cluster (M87)' },
  { id: 'norma', label: 'Great Attractor (Norma)' },
  { id: 'shapley', label: 'Shapley Supercluster' },
];

function fmtCoord(ly: number): string {
  const abs = Math.abs(ly);
  if (abs < 1e3) return `${ly.toFixed(1)} ly`;
  if (abs < 1e6) return `${(ly / 1e3).toFixed(1)} kly`;
  if (abs < 1e9) return `${(ly / 1e6).toFixed(2)} Mly`;
  return `${(ly / 1e9).toFixed(3)} Gly`;
}

export const ExtragalacticInspector: React.FC<ExtragalacticInspectorProps> = ({
  selectedId,
  onClose,
  onFocus,
  onEnterInnerTier,
}) => {
  const [anchorNodeId, setAnchorNodeId] = useState<string>('sol');

  const entry = selectedId ? EXTRAGALACTIC_BY_ID[selectedId] : undefined;
  const canonicalNode = entry?.nodeId ? UNIVERSE_NODES_BY_ID[entry.nodeId] : undefined;

  const pairwise = useMemo(() => {
    if (!canonicalNode) return null;
    return queryPairwiseRelation(anchorNodeId, canonicalNode.id);
  }, [anchorNodeId, canonicalNode]);

  if (!selectedId || !entry) return null;

  const isHomeNode =
    entry.id === 'lg-milky-way' ||
    entry.id === 'vg-local-group' ||
    entry.id === 'sc-local-group' ||
    entry.id === 'cw-laniakea-node' ||
    entry.id === 'uni-laniakea';

  return (
    <motion.aside
      {...INSPECTOR_RIGHT_MOTION}
      data-testid="extragalactic-inspector"
      className="fixed top-[72px] right-3 sm:right-5 z-30 w-[min(336px,calc(100vw-24px))] max-h-[calc(100vh-250px)] overflow-y-auto inspector-scroll bg-[#05060b] border border-white/[0.14] rounded-xl text-slate-100 pointer-events-auto"
    >
      {/* Accent hairline */}
      <div className="h-[2px] w-full" style={{ backgroundColor: entry.accentHex }} />

      <div className="p-4 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-400">
              {TIER_TITLES[entry.tier] ?? 'Deep Space'}
            </p>
            <h2 className="text-base font-semibold tracking-tight text-white leading-snug mt-0.5">
              {entry.name}
            </h2>
            <p className="text-[11px] font-mono text-slate-300 mt-0.5">
              {entry.classification}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Dual-Integral Metric Grid: Comoving (D_C) strictly separated from Lookback (t_L) */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-white/10 py-3 font-mono tabular-nums">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">
              Comoving (D_C · placement)
            </div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.distanceLabel}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">
              Lookback (t_L · light-travel)
            </div>
            <div className="text-xs text-violet-300 mt-0.5">{entry.lightTimeLabel}</div>
          </div>
          {canonicalNode?.luminosityDistanceGly !== undefined && (
            <div>
              <div className="text-[9px] uppercase tracking-wider text-slate-500">
                Luminosity D_L (flux, not placement)
              </div>
              <div className="text-xs text-slate-200 mt-0.5">
                {canonicalNode.luminosityDistanceGly < 1
                  ? `${(canonicalNode.luminosityDistanceGly * 1000).toFixed(1)} Mly`
                  : `${canonicalNode.luminosityDistanceGly.toLocaleString('en-US', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })} Gly`}
              </div>
            </div>
          )}
          {canonicalNode?.angularDiameterDistanceGly !== undefined && (
            <div>
              <div className="text-[9px] uppercase tracking-wider text-slate-500">
                Angular Diam. (D_A)
              </div>
              <div className="text-xs text-slate-200 mt-0.5">
                {canonicalNode.angularDiameterDistanceGly < 1
                  ? `${(canonicalNode.angularDiameterDistanceGly * 1000).toFixed(2)} Mly`
                  : `${canonicalNode.angularDiameterDistanceGly.toFixed(2)} Gly`}
              </div>
            </div>
          )}
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Span / Diameter</div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.diameterLabel}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Mass / Redshift</div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.massOrRedshift}</div>
          </div>
        </div>

        {/* Exact Float64 Node Coordinates & Interactive Pairwise Measurement */}
        {canonicalNode && (
          <div className="border-b border-white/10 pb-3 space-y-2 font-mono tabular-nums text-[10.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] uppercase tracking-wider text-slate-400">
                Measure From:
              </span>
              <select
                data-testid="pairwise-anchor-select"
                value={anchorNodeId}
                onChange={(e) => setAnchorNodeId(e.target.value)}
                className="bg-[#0d1018] border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] text-slate-100 outline-none focus:border-violet-400"
              >
                {QUICK_ANCHORS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            {pairwise && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 bg-white/[0.03] border border-white/[0.08] rounded-md p-2">
                <div>
                  <span className="text-slate-500 text-[9px] uppercase block">Separation</span>
                  <span className="text-white">{pairwise.distanceFormatted}</span>
                </div>
                <div>
                  <span className="text-slate-500 text-[9px] uppercase block">
                    {pairwise.usedCosmologicalLookback ? 'ΛCDM Lookback' : 'Light Time'}
                  </span>
                  <span className="text-violet-300">{pairwise.lightTravelFormatted}</span>
                </div>
                <div>
                  <span className="text-slate-500 text-[9px] uppercase block">Galactic (l, b)</span>
                  <span className="text-slate-300">
                    {pairwise.bearingGal.lDeg.toFixed(1)}°, {pairwise.bearingGal.bDeg >= 0 ? '+' : ''}
                    {pairwise.bearingGal.bDeg.toFixed(1)}°
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 text-[9px] uppercase block">ICRS (RA, Dec)</span>
                  <span className="text-slate-300">
                    {pairwise.bearingIcrs.raDeg.toFixed(1)}°, {pairwise.bearingIcrs.decDeg >= 0 ? '+' : ''}
                    {pairwise.bearingIcrs.decDeg.toFixed(1)}°
                  </span>
                </div>
                {pairwise.graphPath.length > 0 && (
                  <div className="col-span-2 pt-1 border-t border-white/[0.06] text-[9.5px] text-slate-400 truncate">
                    Path: {pairwise.graphPath.join(' → ')}
                  </div>
                )}
              </div>
            )}

            <div className="text-[9.5px] text-slate-400 leading-snug">
              Galactic XYZ: ({fmtCoord(canonicalNode.posGalLy.x)}, {fmtCoord(canonicalNode.posGalLy.y)}, {fmtCoord(canonicalNode.posGalLy.z)})
            </div>
            <div className="text-[9.5px] text-slate-400/90 leading-snug">
              Source: {canonicalNode.provenanceBadge}
            </div>
          </div>
        )}

        {/* Summary */}
        <p className="text-xs leading-relaxed text-slate-300">{entry.summary}</p>

        {/* Key highlights */}
        {entry.highlights.length > 0 && (
          <ul className="space-y-1.5 text-[11px] text-slate-400 border-t border-white/10 pt-2.5">
            {entry.highlights.map((h) => (
              <li key={h} className="flex items-start gap-2">
                <span
                  className="mt-1.5 w-1 h-1 rounded-full shrink-0"
                  style={{ backgroundColor: entry.accentHex }}
                />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Real Telescope Imagery & Mission Videos (NASA / Hubble / JWST / Chandra) */}
        <TelescopeMediaStrip
          query={
            entry.id.includes('andromeda') || entry.id.includes('m31')
              ? 'Andromeda galaxy Hubble'
              : entry.id.includes('triangulum') || entry.id.includes('m33')
                ? 'Triangulum galaxy M33 Hubble'
                : entry.id.includes('virgo') || entry.id.includes('m87')
                  ? 'M87 galaxy Hubble'
                  : entry.id.includes('centaurus')
                    ? 'Centaurus A galaxy'
                    : entry.id.includes('cmb') || entry.id.includes('horizon')
                      ? 'Planck cosmic microwave background'
                      : entry.id.includes('magellanic') || entry.id.includes('lmc')
                        ? 'Large Magellanic Cloud Hubble'
                        : entry.id.includes('smc')
                          ? 'Small Magellanic Cloud Hubble'
                          : entry.id.includes('web') || entry.id.includes('void') || entry.id.includes('wall')
                            ? 'cosmic web dark matter galaxy cluster'
                            : `${entry.name.split('(')[0].trim()} galaxy telescope`
          }
          label="Telescope Observations"
          includeVideo
          limit={3}
        />

        {/* Actions */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onFocus(entry.id)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-slate-300" />
            <span>Center View</span>
          </button>
          {isHomeNode && onEnterInnerTier && (
            <button
              type="button"
              onClick={onEnterInnerTier}
              className="flex-1 inline-flex items-center justify-center px-3 py-1.5 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-medium text-violet-100 transition-colors cursor-pointer"
            >
              Zoom Inside
            </button>
          )}
        </div>
      </div>
    </motion.aside>
  );
};
