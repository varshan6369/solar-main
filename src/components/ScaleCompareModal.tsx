import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeftRight, Compass, X } from 'lucide-react';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  MOONS_BY_ID,
} from '../astronomy/planetsData';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';
import { MODAL_BACKDROP_MOTION, MODAL_PANEL_MOTION } from '../utils/panelMotion';

interface ComparableBody {
  id: CelestialBodyId;
  name: string;
  classification: string;
  diameterKm: number;
  color: string;
}

const COMPARABLE_BODIES: ComparableBody[] = (() => {
  const list: ComparableBody[] = [
    {
      id: 'sun',
      name: CELESTIAL_BODIES.sun.name,
      classification: CELESTIAL_BODIES.sun.classification,
      diameterKm: CELESTIAL_BODIES.sun.diameterKm,
      color: CELESTIAL_BODIES.sun.accentColor,
    },
  ];

  for (const id of BODY_ORDER) {
    if (id === 'sun') continue;
    const b = CELESTIAL_BODIES[id];
    if (!b || !Number.isFinite(b.diameterKm)) continue;
    list.push({
      id,
      name: b.name,
      classification: b.classification,
      diameterKm: b.diameterKm,
      color: b.accentColor,
    });
  }

  for (const m of Object.values(MOONS_BY_ID)) {
    if (!Number.isFinite(m.diameterKm)) continue;
    list.push({
      id: m.id,
      name: m.name,
      classification: m.classification,
      diameterKm: m.diameterKm,
      color: m.color,
    });
  }

  return list.sort((a, b) => b.diameterKm - a.diameterKm);
})();

function formatRatio(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M×`;
  if (val >= 10_000) return `${Math.round(val).toLocaleString('en-US')}×`;
  if (val >= 100) return `${val.toFixed(0)}×`;
  if (val >= 10) return `${val.toFixed(1)}×`;
  return `${val.toFixed(2)}×`;
}

function formatDiameter(km: number): string {
  if (km >= 1000) return `${Math.round(km).toLocaleString('en-US')} km`;
  return `${km.toFixed(1)} km`;
}

interface ScaleCompareModalProps {
  open: boolean;
  initialLeftId?: CelestialBodyId | null;
  onClose: () => void;
  onFocusBody: (id: CelestialBodyId) => void;
}

export const ScaleCompareModal: React.FC<ScaleCompareModalProps> = ({
  open,
  initialLeftId,
  onClose,
  onFocusBody,
}) => {
  const [leftId, setLeftId] = useState<CelestialBodyId>('earth');
  const [rightId, setRightId] = useState<CelestialBodyId>('jupiter');
  const [scaleMode, setScaleMode] = useState<'relative' | 'equal'>('relative');

  useEffect(() => {
    if (!open) return;
    if (initialLeftId && COMPARABLE_BODIES.some((b) => b.id === initialLeftId)) {
      setLeftId(initialLeftId);
      setRightId(initialLeftId === 'earth' ? 'jupiter' : 'earth');
    }
    return registerEscapeHandler('scale-compare-modal', ESCAPE_PRIORITY.MODAL, () => {
      onClose();
      return true;
    });
  }, [open, initialLeftId, onClose]);

  const leftBody = useMemo(
    () => COMPARABLE_BODIES.find((b) => b.id === leftId) ?? COMPARABLE_BODIES[0],
    [leftId]
  );
  const rightBody = useMemo(
    () => COMPARABLE_BODIES.find((b) => b.id === rightId) ?? COMPARABLE_BODIES[1],
    [rightId]
  );

  if (!open) return null;

  const maxDia = Math.max(leftBody.diameterKm, rightBody.diameterKm, 1);
  const maxPx = 180;
  const leftPx =
    scaleMode === 'equal'
      ? maxPx * 0.72
      : Math.max(4, (leftBody.diameterKm / maxDia) * maxPx);
  const rightPx =
    scaleMode === 'equal'
      ? maxPx * 0.72
      : Math.max(4, (rightBody.diameterKm / maxDia) * maxPx);

  const larger = leftBody.diameterKm >= rightBody.diameterKm ? leftBody : rightBody;
  const smaller = leftBody.diameterKm >= rightBody.diameterKm ? rightBody : leftBody;
  const diameterRatio = larger.diameterKm / Math.max(smaller.diameterKm, 0.001);
  const surfaceAreaRatio = diameterRatio * diameterRatio;
  const volumeRatio = diameterRatio * diameterRatio * diameterRatio;
  const earthCount = larger.diameterKm / Math.max(smaller.diameterKm, 0.001);

  return (
    <motion.div
      {...MODAL_BACKDROP_MOTION}
      role="dialog"
      aria-modal="true"
      aria-label="Compare celestial body scales"
      data-testid="scale-compare-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 backdrop-blur-md"
      onClick={onClose}
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
        className="w-full max-w-2xl rounded-2xl glass-panel-elevated border border-white/15 overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Scale Compare
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mean equatorial diameters from Helios solar catalog
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Visual scale mode"
              className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-white/[0.06] border border-white/10"
            >
              <button
                type="button"
                onClick={() => setScaleMode('relative')}
                aria-pressed={scaleMode === 'relative'}
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  scaleMode === 'relative'
                    ? 'bg-sky-400/25 text-sky-100'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                True Ratio
              </button>
              <button
                type="button"
                onClick={() => setScaleMode('equal')}
                aria-pressed={scaleMode === 'equal'}
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  scaleMode === 'equal'
                    ? 'bg-sky-400/25 text-sky-100'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Equal Size
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scale compare"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Selectors */}
        <div className="px-5 pt-4 flex items-end gap-3">
          <label className="flex-1 min-w-0 space-y-1">
            <span className="text-[11px] font-medium text-slate-400 block">First body</span>
            <select
              value={leftId}
              onChange={(e) => setLeftId(e.target.value as CelestialBodyId)}
              aria-label="First body to compare"
              className="w-full h-9 px-3 rounded-[10px] bg-slate-900/90 border border-white/12 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              {COMPARABLE_BODIES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({formatDiameter(b.diameterKm)})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => {
              setLeftId(rightId);
              setRightId(leftId);
            }}
            aria-label="Swap compared bodies"
            title="Swap bodies"
            className="h-9 w-9 shrink-0 rounded-[10px] glass-control inline-flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <label className="flex-1 min-w-0 space-y-1">
            <span className="text-[11px] font-medium text-slate-400 block">Second body</span>
            <select
              value={rightId}
              onChange={(e) => setRightId(e.target.value as CelestialBodyId)}
              aria-label="Second body to compare"
              className="w-full h-9 px-3 rounded-[10px] bg-slate-900/90 border border-white/12 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              {COMPARABLE_BODIES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({formatDiameter(b.diameterKm)})
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Visual Disk Comparison */}
        <div className="px-5 py-6">
          <div className="h-[220px] rounded-xl bg-[#04070f] border border-white/[0.08] flex items-center justify-around gap-4 px-4">
            {[
              { body: leftBody, px: leftPx, key: 'left' },
              { body: rightBody, px: rightPx, key: 'right' },
            ].map(({ body, px, key }) => (
              <div key={key} className="flex-1 flex flex-col items-center justify-center gap-3 min-w-0">
                <div className="h-[180px] flex items-center justify-center">
                  <svg
                    width={Math.max(12, px)}
                    height={Math.max(12, px)}
                    viewBox="0 0 100 100"
                    role="img"
                    aria-label={`${body.name} scaled circle`}
                    className="overflow-visible"
                  >
                    <defs>
                      <radialGradient id={`sc-grad-${key}`} cx="35%" cy="32%" r="68%">
                        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
                        <stop offset="45%" stopColor={body.color} stopOpacity="0.92" />
                        <stop offset="100%" stopColor="#050811" stopOpacity="0.98" />
                      </radialGradient>
                    </defs>
                    <circle
                      cx="50"
                      cy="50"
                      r="48"
                      fill={`url(#sc-grad-${key})`}
                      stroke={body.color}
                      strokeOpacity="0.55"
                      strokeWidth="1.2"
                    />
                  </svg>
                </div>
                <div className="text-center min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{body.name}</div>
                  <div className="font-mono tabular-nums text-[11px] text-slate-400">
                    {formatDiameter(body.diameterKm)}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {scaleMode === 'relative' && (leftPx <= 5 || rightPx <= 5) && (
            <p className="text-[11px] text-slate-400 mt-2 text-center">
              Smaller body clamped to a 4px dot for visibility; switch to Equal Size to inspect both.
            </p>
          )}
        </div>

        {/* Quantitative Ratios */}
        <div className="px-5 pb-5 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
          <div>
            <div className="text-[11px] text-slate-400">Diameter ratio</div>
            <div className="font-mono tabular-nums text-lg font-semibold text-sky-300 mt-0.5">
              {formatRatio(diameterRatio)}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {larger.name} vs {smaller.name}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Surface area</div>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-100 mt-0.5">
              {formatRatio(surfaceAreaRatio)}
            </div>
            <div className="text-[11px] text-slate-400">Approximate sphere</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Volume ratio</div>
            <div className="font-mono tabular-nums text-lg font-semibold text-amber-300 mt-0.5">
              {formatRatio(volumeRatio)}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {earthCount >= 1.5
                ? `~${formatRatio(earthCount)} wide across`
                : 'Nearly equal width'}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="px-5 py-3.5 bg-white/[0.02] border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onFocusBody(leftBody.id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] glass-control text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Visit {leftBody.name}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onFocusBody(rightBody.id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] glass-control text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Visit {rightBody.name}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-[10px] glass-control-active text-xs font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
