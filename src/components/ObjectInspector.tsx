import React from 'react';
import { motion } from 'motion/react';
import { INSPECTOR_RIGHT_MOTION } from '../utils/panelMotion';
import { AlertTriangle, ExternalLink, Navigation, X } from 'lucide-react';
import { formatLookbackTime, PC_TO_LY } from '../astronomy/coords';
import { STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import {
  formatEffectiveTemp,
  getStellarPhysics,
} from '../astronomy/stellarPhysicsConfig';
import { getAssetsForTarget } from '../astronomy/assetManifest';
import { NeighborhoodControlsState } from '../three/stellarModels';
import { TelescopeMediaStrip } from './TelescopeMediaStrip';

interface ObjectInspectorProps {
  stellarId: string;
  selectedLocalBodyId: string | null;
  unitMode: 'ly' | 'pc';
  binaryExaggerated: boolean;
  controls: NeighborhoodControlsState;
  onChangeControls: (patch: Partial<NeighborhoodControlsState>) => void;
  onOpenCredits?: () => void;
  onSelectLocalBody: (localBodyId: string | null) => void;
  onFlyTo: () => void;
  onClose: () => void;
}

export const ObjectInspector: React.FC<ObjectInspectorProps> = ({
  stellarId,
  selectedLocalBodyId,
  unitMode,
  binaryExaggerated,
  controls,
  onChangeControls,
  onOpenCredits,
  onSelectLocalBody,
  onFlyTo,
  onClose,
}) => {
  const entry = STELLAR_CATALOG_BY_ID[stellarId];
  if (!entry) return null;
  const phys = getStellarPhysics(stellarId);
  const targetAssets = getAssetsForTarget(stellarId);
  const isTrueRatio =
    controls.scaleMode === 'true-ratio' ||
    (controls.scaleMode === 'auto' && stellarId !== 'sol');

  const formatDistWithUnc = () => {
    if (entry.distanceLy === 0) return `0.00 ${unitMode} (Origin)`;
    if (unitMode === 'pc') {
      const uncP = (entry.distanceUncertaintyPlusLy / PC_TO_LY).toFixed(
        entry.distancePc < 10 ? 3 : 1
      );
      const uncM = (entry.distanceUncertaintyMinusLy / PC_TO_LY).toFixed(
        entry.distancePc < 10 ? 3 : 1
      );
      const val =
        entry.distancePc < 10
          ? entry.distancePc.toFixed(3)
          : Math.round(entry.distancePc).toLocaleString('en-US');
      return uncP === uncM ? `${val} ± ${uncP} pc` : `${val} +${uncP}/−${uncM} pc`;
    }
    const uncP =
      entry.distanceUncertaintyPlusLy < 1
        ? entry.distanceUncertaintyPlusLy.toFixed(4)
        : Math.round(entry.distanceUncertaintyPlusLy).toLocaleString('en-US');
    const uncM =
      entry.distanceUncertaintyMinusLy < 1
        ? entry.distanceUncertaintyMinusLy.toFixed(4)
        : Math.round(entry.distanceUncertaintyMinusLy).toLocaleString('en-US');
    const val =
      entry.distanceLy < 100
        ? entry.distanceLy.toFixed(2)
        : Math.round(entry.distanceLy).toLocaleString('en-US');
    return uncP === uncM ? `${val} ± ${uncP} ly` : `${val} +${uncP}/−${uncM} ly`;
  };

  return (
    <motion.aside
      {...INSPECTOR_RIGHT_MOTION}
      aria-label={`Object telemetry for ${entry.name}`}
      data-testid="neighborhood-object-inspector"
      className="fixed top-[72px] right-3 sm:right-4 z-20 w-[340px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-260px)] flex flex-col rounded-2xl glass-panel-elevated overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-white/[0.08] bg-white/[0.03]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: entry.accentColor }}
            />
            <h2 className="font-display text-sm font-semibold text-slate-100 truncate">
              {entry.name}
            </h2>
          </div>
          <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
            {entry.spectralClass}
            {entry.secondaryName ? ` · ${entry.secondaryName}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="inspector-flyto-btn"
            onClick={onFlyTo}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30 text-[11px] font-medium whitespace-nowrap"
          >
            <Navigation className="w-3 h-3" aria-hidden="true" />
            <span>Fly To</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            data-testid="inspector-close-btn"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto helios-scroll p-4 space-y-3.5 text-xs">
        {/* Notices & Scientific Caveats */}
        {entry.isContestedDistance && (
          <div
            data-testid="contested-distance-banner"
            className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 space-y-1"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Contested Distance</span>
            </div>
            {entry.distanceNote && (
              <p className="text-[11px] text-amber-100/90 leading-relaxed">{entry.distanceNote}</p>
            )}
          </div>
        )}

        {entry.falseColorLabel && stellarId !== 'wise-0855' && (
          <div className="px-2.5 py-1.5 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/10 text-[11px] font-mono text-fuchsia-200">
            {entry.falseColorLabel}
          </div>
        )}

        {/* WISE 0855-0714 Dual Mode Switcher */}
        {stellarId === 'wise-0855' && (
          <div
            data-testid="wise-dual-mode-panel"
            className="p-2.5 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/10 space-y-2"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-fuchsia-200 font-semibold">
              {controls.wiseViewMode === 'infrared'
                ? 'Active: Infrared false-color (JWST view)'
                : 'Active: Visible (no thermal emission)'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeControls({ wiseViewMode: 'infrared' })}
                className={`px-2 py-1 rounded border text-[10px] font-mono transition-colors ${
                  controls.wiseViewMode === 'infrared'
                    ? 'bg-fuchsia-500/30 border-fuchsia-300 text-white'
                    : 'bg-[#070B14] border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                Infrared (JWST)
              </button>
              <button
                type="button"
                onClick={() => onChangeControls({ wiseViewMode: 'visible' })}
                className={`px-2 py-1 rounded border text-[10px] font-mono transition-colors ${
                  controls.wiseViewMode === 'visible'
                    ? 'bg-slate-700 border-slate-300 text-white'
                    : 'bg-[#070B14] border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                Visible
              </button>
            </div>
            <p className="text-[10px] text-fuchsia-100/80 leading-relaxed">
              At 276 ± 9 K (water-ice clouds), WISE 0855 emits zero visible thermal light. Visible mode shows a near-black plum sphere (never blackbody-shaded).
            </p>
          </div>
        )}

        {/* Pulsar Real-Period Slow Motion Control */}
        {phys?.spinPeriodMs && (
          <div
            data-testid="pulsar-slowmo-panel"
            className="p-2.5 rounded-lg border border-sky-500/40 bg-sky-500/10 space-y-1.5"
          >
            <div className="flex items-center justify-between text-[10px] font-mono text-sky-200">
              <span className="uppercase tracking-wider font-semibold">
                ×{controls.pulsarSlowdown} slow motion
              </span>
              <span className="tabular-nums text-sky-100">
                P = {phys.spinPeriodMs} ms ({(1000 / phys.spinPeriodMs).toFixed(1)} Hz)
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={160}
              step={5}
              value={controls.pulsarSlowdown}
              onChange={(e) => onChangeControls({ pulsarSlowdown: Number(e.target.value) })}
              className="w-full celestial-slider"
              aria-label="Pulsar slow motion factor"
            />
            <p className="text-[10px] text-sky-100/80">
              Visual rotation: {((phys.spinPeriodMs / 1000) * controls.pulsarSlowdown).toFixed(2)} s/rev
              {phys.jetSpeedC ? ` · Relativistic jets ~${phys.jetSpeedC}c` : ' · Radio-quiet gamma beams only'}
            </p>
          </div>
        )}

        {/* Measured Shader Physics & Active Scale Mode Summary */}
        {phys && (
          <div className="p-2.5 rounded-lg border-none bg-white/[0.08] space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>SHADER PHYSICS</span>
              <span className="text-sky-300">
                {isTrueRatio ? 'True Ratios' : 'Compressed Scale'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
              <div>
                <span className="text-slate-400 block">T_eff</span>
                <span className="text-slate-100">{formatEffectiveTemp(phys)}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Radius</span>
                <span className="text-slate-100">{phys.radiusDisplay}</span>
              </div>
            </div>
            <p className="text-[10px] text-slate-300 leading-relaxed">{phys.behaviorNote}</p>
            {targetAssets.length > 0 && (
              <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-mono">
                <span className="text-slate-400 truncate">
                  {targetAssets.filter((a) => a.manualDownload).length > 0
                    ? `${targetAssets.filter((a) => a.manualDownload).length} local asset hook(s) ready`
                    : `${targetAssets.length} observational reference(s)`}
                </span>
                {onOpenCredits && (
                  <button
                    type="button"
                    onClick={onOpenCredits}
                    className="text-emerald-300 hover:text-emerald-200 underline shrink-0"
                  >
                    Credits
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {(entry.companion || entry.proximaPlanets || entry.trappistPlanets) && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-teal-500/35 bg-teal-500/10 text-[10px] font-mono">
            <span className="text-teal-200 uppercase tracking-wider">
              Local Cluster Navigation
            </span>
            <button
              type="button"
              data-testid="inspector-focus-primary-btn"
              onClick={() => onSelectLocalBody(null)}
              className={`px-2 py-0.5 rounded border transition-colors ${
                selectedLocalBodyId === null
                  ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-[#070B14] text-slate-300 hover:text-white'
              }`}
            >
              Primary: {entry.name}
            </button>
          </div>
        )}

        {entry.companion && (
          <button
            type="button"
            data-testid={`local-body-btn-${entry.companion.id}`}
            onClick={() => onSelectLocalBody(entry.companion!.id)}
            className={`w-full text-left p-2.5 rounded-lg border transition-colors space-y-1 ${
              selectedLocalBodyId === entry.companion.id
                ? 'border-sky-400 bg-sky-500/15'
                : 'border-sky-500/30 bg-[#0B1220] hover:border-sky-400/60'
            }`}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-sky-200 flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: entry.companion.colorHex }}
                />
                Binary: {entry.companion.name}
              </span>
              <span className="font-mono text-[10px] text-amber-300">
                {selectedLocalBodyId === entry.companion.id
                  ? 'Focused'
                  : binaryExaggerated
                    ? 'Exaggerated sep'
                    : 'Compact sep'}
              </span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 tabular-nums">
              {entry.companion.spectralClass} · {entry.companion.tempK.toLocaleString('en-US')} K ·{' '}
              {entry.companion.massSolar} M☉ · P = {entry.companion.orbitalPeriodYears} yr · True sep{' '}
              {entry.companion.trueAngularSepArcsec}
            </p>
          </button>
        )}

        {entry.proximaPlanets && (
          <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300">
                Exoplanet Orbit Rings (3 Worlds)
              </span>
              <span className="text-[10px] font-mono text-slate-400">1 in HZ (b)</span>
            </div>
            <div className="space-y-1">
              {entry.proximaPlanets.map((pp) => {
                const active = selectedLocalBodyId === pp.id;
                return (
                  <button
                    key={pp.id}
                    type="button"
                    data-testid={`local-body-btn-${pp.id}`}
                    onClick={() => onSelectLocalBody(pp.id)}
                    className={`w-full flex items-center justify-between text-[11px] font-mono tabular-nums px-2 py-1 rounded border transition-colors ${
                      active
                        ? 'border-sky-400 bg-sky-500/20 text-white'
                        : 'border-transparent hover:border-slate-700 hover:bg-slate-800/60 text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: pp.colorHex }}
                      />
                      {pp.name}
                      {pp.inHabitableZone && (
                        <span className="px-1 rounded bg-teal-500/20 text-teal-300 text-[9px]">
                          HZ
                        </span>
                      )}
                    </span>
                    <span className="text-slate-400">
                      {pp.periodDays.toFixed(1)} d · {pp.massEarth}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Astrometry & Kinematics Telemetry Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">ICRS RA (J2000)</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.raDisplay}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">ICRS Dec (J2000)</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.decDisplay}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Distance</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {formatDistWithUnc()}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Lookback Time</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-sky-300">
              {formatLookbackTime(entry.lookbackYears)}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Effective Temp</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.tempK.toLocaleString('en-US')} K
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Mass / Radius</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.massSolar} M☉ ·{' '}
              {entry.radiusKm ? `${entry.radiusKm} km` : `${entry.radiusSolar} R☉`}
            </div>
          </div>
        </div>

        {entry.properMotion && (
          <div className="p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">Proper Motion</div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-teal-300">
                {entry.properMotion.totalArcsecYr.toFixed(3)}″/yr
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-mono uppercase text-slate-400">Transverse vₜ</div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
                {entry.properMotion.transverseVelKmS.toFixed(1)} km/s
              </div>
            </div>
          </div>
        )}

        {/* Unique Signature & Navigation Role */}
        <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300">
            Physical Signature
          </div>
          <div className="text-xs font-semibold text-slate-100">{entry.signatureTitle}</div>
          <p className="text-[11px] text-slate-300 leading-relaxed">{entry.signatureDescription}</p>
          <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span className="font-mono text-slate-300">Role:</span> {entry.navigationRole}
          </p>
        </div>

        {/* TRAPPIST-1 Transiting System Table */}
        {entry.trappistPlanets && (
          <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300">
                7 Transiting Worlds (b–h)
              </span>
              <span className="text-[10px] font-mono text-slate-400">3 in HZ (e, f, g)</span>
            </div>
            <div className="space-y-1">
              {entry.trappistPlanets.map((tp) => {
                const memberId = `trappist-1${tp.letter}`;
                const active = selectedLocalBodyId === memberId;
                return (
                  <button
                    key={tp.letter}
                    type="button"
                    data-testid={`local-body-btn-${memberId}`}
                    onClick={() => onSelectLocalBody(memberId)}
                    className={`w-full flex items-center justify-between text-[11px] font-mono tabular-nums px-2 py-1 rounded border transition-colors ${
                      active
                        ? 'border-sky-400 bg-sky-500/20 text-white'
                        : 'border-transparent hover:border-slate-700 hover:bg-slate-800/60 text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: tp.colorHex }}
                      />
                      TRAPPIST-1{tp.letter}
                      {tp.inHabitableZone && (
                        <span className="px-1 rounded bg-teal-500/20 text-teal-300 text-[9px]">
                          HZ
                        </span>
                      )}
                    </span>
                    <span className="text-slate-400">
                      {tp.periodDays.toFixed(2)} d · {tp.radiusEarth.toFixed(2)} R⊕
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Real Telescope Observations & Videos */}
        <TelescopeMediaStrip
          query={
            entry.id === 'sol'
              ? 'Solar Dynamics Observatory sun'
              : `${entry.name.split('(')[0].trim()} star Hubble`
          }
          label="Telescope Observations"
          includeVideo
          limit={3}
        />

        {/* Authoritative Source Citation */}
        <div className="p-2.5 rounded-xl bg-white/[0.08] flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase text-white/65">Source Citation</div>
            <div className="text-[11px] font-medium text-sky-200 mt-0.5">{entry.sourceName}</div>
            <p className="text-[10px] text-white/70 mt-0.5 leading-relaxed">{entry.sourceDetails}</p>
          </div>
          <a
            href={entry.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full glass-control text-[10px] font-mono text-white/90 hover:text-white shrink-0"
          >
            <span>Ref</span>
            <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </motion.aside>
  );
};
