import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { INSPECTOR_RIGHT_MOTION } from '../utils/panelMotion';
import {
  ArrowLeft,
  Compass,
  Moon,
  Mountain,
  Navigation,
  RefreshCw,
  Satellite,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { TelescopeMediaStrip } from './TelescopeMediaStrip';
import {
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  isCometId,
  isExoticBodyId,
  isMoonId,
  isPlanetOrSun,
  isRegionId,
  isSpacecraftId,
  MOONS_BY_ID,
  REGIONS_BY_ID,
  SPACECRAFT_BY_ID,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { getProvenanceForBody } from '../astronomy/provenanceCatalog';
import {
  BodyAstrophysicsTelemetry,
  computeCometTailActivity,
  computeCometTailMillionKm,
  computeRadiationPressureUPa,
  computeSolarIrradianceWm2,
  HeliocentricState,
  SolarBarycenterTelemetry,
} from '../astronomy/ephemeris';
import { ExoticOrbitalTelemetry, GalacticState } from '../astronomy/galactic';
import { DeepSpaceStage } from '../three/SolarSystemCanvas';
import {
  getMissionProvenanceLabel,
  propagateMissionState,
  refreshMissionEphemeris,
  subscribeMissionEphemeris,
} from '../astronomy/missionEphemeris';
import { ECLIPSE_PRESETS, EclipsePreset } from '../astronomy/eclipseMath';
import { getSolarSurfacePreset } from '../astronomy/solarSurfacePresets';
import type { ExoplanetRecord } from '../astronomy/exoplanets';

function formatLightTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  if (sec < 90) return `${sec.toFixed(1)} s`;
  if (sec < 5400) return `${(sec / 60).toFixed(1)} min`;
  return `${(sec / 3600).toFixed(2)} hr`;
}

interface PlanetInspectorProps {
  bodyId: CelestialBodyId;
  simJd?: number;
  liveState?: HeliocentricState;
  bodyPhysics?: BodyAstrophysicsTelemetry;
  barycenterOffset?: SolarBarycenterTelemetry;
  galacticState?: GalacticState;
  exoticStates?: Record<string, ExoticOrbitalTelemetry>;
  onSelectBody: (id: CelestialBodyId) => void;
  onFlyToBody: (id: CelestialBodyId) => void;
  onTriggerDestinationWarp?: (stage: DeepSpaceStage) => void;
  onLandSolarBody?: (preset: ExoplanetRecord) => void;
  onJumpToEclipse?: (preset: EclipsePreset) => void;
  onClose: () => void;
}

const PlanetInspectorInner: React.FC<PlanetInspectorProps> = ({
  bodyId,
  simJd = 2460676.5,
  liveState,
  bodyPhysics,
  barycenterOffset,
  galacticState,
  exoticStates,
  onSelectBody,
  onFlyToBody,
  onTriggerDestinationWarp,
  onLandSolarBody,
  onJumpToEclipse,
  onClose,
}) => {
  const [, setEphemRev] = useState(0);
  const [refreshingCraft, setRefreshingCraft] = useState(false);

  useEffect(() => {
    return subscribeMissionEphemeris(() => setEphemRev((r) => r + 1));
  }, []);

  const surfacePreset = getSolarSurfacePreset(bodyId);

  // 1. MOON INSPECTOR
  if (isMoonId(bodyId)) {
    const moon = MOONS_BY_ID[bodyId];
    const parent = CELESTIAL_BODIES[moon.parentId];
    return (
      <motion.aside
        {...INSPECTOR_RIGHT_MOTION}
        aria-label={`${moon.name} lunar details`}
        data-testid="planet-inspector"
        className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: moon.color }}
              />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                {moon.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {moon.classification} · Orbits {parent.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close moon details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-white/[0.11]">
          <div className="p-3.5 border-r border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Diameter</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {moon.diameterKm.toLocaleString('en-US')}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km</span>
            </div>
          </div>
          <div className="p-3.5 border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Distance from {parent.name}</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {moon.distanceFromParentKm.toLocaleString('en-US')}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km</span>
            </div>
          </div>
          <div className="p-3.5 border-r border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Orbital Period</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {Math.abs(moon.orbitalPeriodDays).toFixed(2)}
              <span className="text-[11px] font-normal text-slate-400 ml-1">days</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              {moon.orbitalPeriodDays < 0 ? 'Retrograde orbit' : 'Prograde orbit'}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-slate-400">Inclination</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {moon.inclinationDeg.toFixed(2)}°
            </div>
          </div>
        </div>

        {moon.tidalHeatingGW !== undefined && (
          <div className="px-4 py-2.5 border-b border-white/[0.11] flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-400">Tidal Heating Power</span>
            <span
              data-testid="moon-tidal-heating"
              className="font-mono font-semibold text-amber-300 tabular-nums"
            >
              {moon.tidalHeatingGW.toLocaleString('en-US')} GW
            </span>
          </div>
        )}

        <div className="px-4 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-300">{moon.summary}</p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
            {moon.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>

          {moon.id === 'moon' && onJumpToEclipse && (
            <div className="pt-2 border-t border-white/[0.11]/80 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <Moon className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>Eclipse Epochs (NASA/JPL)</span>
              </div>
              <div className="grid grid-cols-1 gap-1">
                {ECLIPSE_PRESETS.slice(0, 2).map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => onJumpToEclipse(ep)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-white/[0.11] hover:border-amber-400/40 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-200">{ep.label}</span>
                      <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                        {ep.dateLabel.slice(0, 10)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {surfacePreset && onLandSolarBody && (
            <button
              type="button"
              data-testid={`land-surface-${moon.id}`}
              onClick={() => onLandSolarBody(surfacePreset)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-teal-500/18 text-teal-200 hover:bg-teal-500/28 border border-teal-400/40 transition-colors cursor-pointer"
            >
              <Mountain className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Land on {moon.name} Surface</span>
            </button>
          )}

          <div className="pt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectBody(moon.parentId)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to {parent.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onFlyToBody(moon.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fly Closer</span>
            </button>
          </div>
        </div>
      </motion.aside>
    );
  }

  // 2. SPACECRAFT / ARTIFICIAL SATELLITE INSPECTOR
  if (isSpacecraftId(bodyId)) {
    const craft = SPACECRAFT_BY_ID[bodyId];
    const parentName = craft.parentId === 'sun' ? 'Sun (Interstellar)' : CELESTIAL_BODIES[craft.parentId].name;
    return (
      <motion.aside
        {...INSPECTOR_RIGHT_MOTION}
        aria-label={`${craft.name} spacecraft details`}
        data-testid="planet-inspector"
        className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
          <div>
            <div className="flex items-center gap-2">
              <Satellite className="w-4 h-4 shrink-0" style={{ color: craft.accentColor }} aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                {craft.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {craft.classification} · {craft.operator}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close spacecraft details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-white/[0.11]">
          <div className="p-3.5 border-r border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Span / Size</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {craft.diameterMeters}
              <span className="text-[11px] font-normal text-slate-400 ml-1">m</span>
            </div>
          </div>
          <div className="p-3.5 border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Orbit / Distance</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">
              {craft.distanceLabel}
            </div>
          </div>
          <div className="p-3.5 border-r border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Orbital Period</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">
              {craft.orbitalPeriodLabel}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-slate-400">Speed</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {craft.velocityKmS.toFixed(2)}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km/s</span>
            </div>
          </div>
        </div>

        {(() => {
          const liveEphem = propagateMissionState(bodyId, simJd);
          const provenance = getMissionProvenanceLabel(liveEphem);
          return (
            <div className="px-4 py-3 border-b border-white/[0.11] bg-white/[0.035] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] text-sky-300 tracking-wide">
                  {provenance}
                </span>
                <button
                  type="button"
                  disabled={refreshingCraft}
                  onClick={() => {
                    setRefreshingCraft(true);
                    void refreshMissionEphemeris(bodyId, true).finally(() => {
                      setRefreshingCraft(false);
                    });
                  }}
                  aria-label={`Refresh ${craft.name} JPL Horizons vector`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-mono text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${refreshingCraft ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{refreshingCraft ? 'Syncing' : 'Refresh'}</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">{liveEphem.reference === 'Geocentric' ? 'Range' : 'Solar Dist'}</div>
                  <div className="text-slate-100">
                    {liveEphem.reference === 'Geocentric'
                      ? `${Math.round(liveEphem.distanceKm).toLocaleString('en-US')} km`
                      : `${liveEphem.distanceAU.toFixed(liveEphem.distanceAU >= 10 ? 1 : 3)} AU`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Speed</div>
                  <div className="text-slate-100">{liveEphem.speedKmS.toFixed(2)} km/s</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Light-Time</div>
                  <div className="text-slate-100">{formatLightTime(liveEphem.lightTimeSec)}</div>
                </div>
              </div>
              {liveEphem.validityNote && (
                <div className="text-[10.5px] text-amber-300/90 leading-snug">
                  {liveEphem.validityNote}
                </div>
              )}
              <div className="text-[10px] font-mono text-slate-500 truncate">
                Epoch: {liveEphem.epochUtc}
              </div>
            </div>
          );
        })()}

        <div className="px-4 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-300">{craft.summary}</p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
            {craft.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>

          <div className="pt-1 flex items-center gap-2">
            {craft.parentId !== 'sun' ? (
              <button
                type="button"
                onClick={() => onSelectBody(craft.parentId)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to {parentName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Overview</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onFlyToBody(craft.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fly Closer</span>
            </button>
          </div>
        </div>
      </motion.aside>
    );
  }

  // 3. BELT / GALACTIC REGION / QUASAR INSPECTOR
  if (isRegionId(bodyId)) {
    const region = REGIONS_BY_ID[bodyId];
    const isSolarGal = bodyId === 'solar-galactic';
    const isTon618 = bodyId === 'ton618';
    return (
      <motion.aside
        {...INSPECTOR_RIGHT_MOTION}
        aria-label={`${region.name} details`}
        data-testid="planet-inspector"
        className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: region.accentColor }} aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                {region.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">{region.classification}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close region details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-white/[0.11]">
          <div className="p-3.5 border-r border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">{isTon618 ? 'Mass & Shadow' : 'Span / Mass'}</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">{region.sizeLabel}</div>
          </div>
          <div className="p-3.5 border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">{isTon618 ? 'Comoving Distance' : 'Distance'}</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">{region.distanceLabel}</div>
          </div>
          <div className="p-3.5 border-r border-white/[0.11]">
            <div className="text-[11px] text-slate-400">{isTon618 ? 'Bolometric Output' : 'Orbital Period'}</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">{region.periodLabel}</div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] text-slate-400">
              {isTon618 ? 'Relativistic Jets' : isSolarGal ? 'Galactic Velocity' : 'Structure'}
            </div>
            <div className={`mt-1 font-mono text-xs font-semibold tabular-nums ${isTon618 ? 'text-rose-300' : 'text-sky-300'}`}>
              {isTon618
                ? '~0.99 c (MHD)'
                : isSolarGal && galacticState
                  ? `${galacticState.velocityKmS} km/s`
                  : 'Ring / Disk'}
            </div>
          </div>
        </div>

        {isTon618 && (
          <div className="px-4 py-3 border-b border-white/[0.11] grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-[11px] text-slate-400">Redshift</div>
              <div className="mt-0.5 font-mono text-rose-300 tabular-nums">z = 2.219</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Kerr Spin</div>
              <div className="mt-0.5 font-mono text-amber-300 tabular-nums">a ≈ 0.99</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Shadow</div>
              <div className="mt-0.5 font-mono text-slate-200 tabular-nums">~2,600 AU</div>
            </div>
          </div>
        )}

        {isSolarGal && galacticState && (
          <div className="px-4 py-3 border-b border-white/[0.11] grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-[11px] text-slate-400">Gal. Phase</div>
              <div className="mt-0.5 font-mono text-amber-300 tabular-nums">
                {galacticState.orbitalPhaseDeg.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Gal. X (ly)</div>
              <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
                {Math.round(galacticState.xLy).toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Gal. Z (ly)</div>
              <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
                {Math.round(galacticState.zLy).toLocaleString()}
              </div>
            </div>
          </div>
        )}

        <div className="px-4 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-300">{region.summary}</p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
            {region.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>

          <div className="pt-1 flex items-center gap-2">
            {isTon618 && onTriggerDestinationWarp ? (
              <button
                type="button"
                onClick={() => onTriggerDestinationWarp('ton618')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-400/45 transition-colors"
              >
                <Zap className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                <span>Visit TON 618</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Overview</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onFlyToBody(region.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fly Here</span>
            </button>
          </div>
        </div>
      </motion.aside>
    );
  }

  // 4. COMET INSPECTOR
  if (isCometId(bodyId)) {
    const comet = COMETS_BY_ID[bodyId];
    const distAU = liveState ? liveState.distanceAU : 1.05;
    const activity = computeCometTailActivity(distAU);
    const tailMkm = computeCometTailMillionKm(activity);
    const activityPct = Math.round(activity * 100);

    return (
      <motion.aside
        {...INSPECTOR_RIGHT_MOTION}
        aria-label={`${comet.name} comet telemetry`}
        data-testid="planet-inspector"
        className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: comet.accentColor }}
              />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                {comet.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">{comet.classification}</p>
            {comet.speculative && comet.disclosureLabel && (
              <p className="mt-1 inline-block text-[10px] font-mono text-amber-200/90 bg-amber-500/10 border border-amber-500/30 rounded px-1.5 py-0.5">
                {comet.disclosureLabel}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comet details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-white/[0.11]">
          <div className="p-3.5 border-r border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Nucleus Diameter</div>
            <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
              {comet.nucleusDiameterKm}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">Icy bilobed core</div>
          </div>

          <div className="p-3.5 border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Distance from Sun</div>
            <div
              data-testid="comet-distance-au"
              className="mt-1 font-mono text-base font-semibold text-white tabular-nums"
            >
              {distAU.toFixed(3)}
              <span className="text-[11px] font-normal text-slate-400 ml-1">AU</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {liveState ? `${liveState.distanceMillionKm.toFixed(1)}M km` : '—'}
            </div>
          </div>

          <div className="p-3.5 border-r border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Orbital Velocity</div>
            <div className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
              {liveState ? liveState.orbitalVelocityKmS.toFixed(2) : '—'}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km/s</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              Period {comet.orbitalPeriodYears.toFixed(2)} yr
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[11px] text-slate-400">Dynamic Tail Span</div>
            <div
              data-testid="comet-tail-span"
              className="mt-1 font-mono text-base font-semibold text-sky-300 tabular-nums"
            >
              {tailMkm.toFixed(1)}
              <span className="text-[11px] font-normal text-slate-400 ml-1">M km</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-amber-300/90 tabular-nums">
              Outgassing {activityPct}%
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-b border-white/[0.11] grid grid-cols-3 gap-2 text-xs">
          <div>
            <div className="text-[11px] text-slate-400">Eccentricity</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              {comet.eccentricity.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Perihelion / Aphelion</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              {comet.perihelionAU.toFixed(2)}–{comet.aphelionAU.toFixed(1)} AU
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Inclination</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              {comet.inclinationDeg.toFixed(1)}°
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 border-b border-white/[0.11] grid grid-cols-2 gap-3 text-xs">
          <div>
            <div className="text-[11px] text-slate-400">Solar Irradiance</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              {(() => {
                const irr = bodyPhysics?.solarIrradianceWm2 ?? computeSolarIrradianceWm2(distAU);
                return irr >= 100
                  ? `${Math.round(irr).toLocaleString('en-US')} W/m²`
                  : `${irr.toFixed(2)} W/m²`;
              })()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Radiation Pressure</div>
            <div className="mt-0.5 font-mono text-sky-300 tabular-nums">
              {(() => {
                const press =
                  bodyPhysics?.radiationPressureUPa ?? computeRadiationPressureUPa(distAU, 0.04);
                return press >= 0.1 ? `${press.toFixed(2)} µPa` : `${press.toFixed(4)} µPa`;
              })()}
            </div>
          </div>
        </div>

        <div className="px-4 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-300">{comet.summary}</p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
            {comet.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>

          <div className="pt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>System Overview</span>
            </button>
            <button
              type="button"
              onClick={() => onFlyToBody(comet.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fly Here</span>
            </button>
          </div>
        </div>
      </motion.aside>
    );
  }

  // 4.5 EXOTIC OBJECTS INSPECTOR (Pulsar, Neutron Star, Stephenson 2-18)
  if (isExoticBodyId(bodyId)) {
    const spec = EXOTIC_BODIES_BY_ID[bodyId];
    const exState = exoticStates?.[bodyId];
    const compDist = exState ? exState.companionDistanceAU : spec.companionOrbit.semiMajorAxisAU;

    return (
      <motion.aside
        {...INSPECTOR_RIGHT_MOTION}
        aria-label={`${spec.name} astrophysics telemetry`}
        data-testid="planet-inspector"
        className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
      >
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: spec.accentColor }}
              />
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                {spec.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {spec.designation} · {spec.classification}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${spec.name} details`}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {spec.isContestedDistance && spec.contestedNote && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg border border-amber-400/35 bg-amber-500/10 text-[11px] text-amber-200 leading-relaxed">
            {spec.contestedNote}
          </div>
        )}

        <div className="grid grid-cols-2 border-b border-white/[0.11]">
          <div className="p-3.5 border-r border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Mass &amp; Span</div>
            <div className="mt-1 font-mono text-xs font-semibold text-white">{spec.sizeLabel}</div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {spec.distanceFromEarthLy.toLocaleString('en-US')} ly from Earth
            </div>
          </div>

          <div className="p-3.5 border-b border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Galactocentric Radius</div>
            <div
              data-testid="exotic-gal-radius"
              className="mt-1 font-mono text-base font-semibold text-white tabular-nums"
            >
              {exState
                ? Math.round(exState.galacticRadiusLy).toLocaleString('en-US')
                : spec.galactocentricDistanceLy.toLocaleString('en-US')}
              <span className="text-[11px] font-normal text-slate-400 ml-1">ly</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              e = {spec.galacticOrbit.eccentricity.toFixed(3)} · i = {spec.galacticOrbit.inclinationDeg}°
            </div>
          </div>

          <div className="p-3.5 border-r border-white/[0.11]">
            <div className="text-[11px] text-slate-400">Galactic Velocity</div>
            <div
              data-testid="exotic-gal-velocity"
              className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums"
            >
              {exState ? exState.galacticVelocityKmS.toFixed(1) : '—'}
              <span className="text-[11px] font-normal text-slate-400 ml-1">km/s</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              P = {spec.galacticOrbit.galacticPeriodMyr} Myr
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[11px] text-slate-400">Physics Regime</div>
            <div className="mt-1 font-mono text-xs font-semibold text-amber-300">
              {spec.spinOrTempLabel}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-sky-300">
              {spec.gravityOrLuminosityLabel}
            </div>
          </div>
        </div>

        {/* Precise J2000 Sky Location & Relativistic Thresholds */}
        <div className="px-4 py-2.5 border-b border-white/[0.11] grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <div className="text-[11px] text-slate-400">J2000 (RA · Dec)</div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-200 tabular-nums">
              {spec.j2000CoordsLabel}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Galactic (l · b)</div>
            <div className="mt-0.5 font-mono text-[11px] text-cyan-300 tabular-nums">
              {spec.galacticCoordsLabel}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Schwarzschild r_s</div>
            <div className="mt-0.5 font-mono text-[11px] text-fuchsia-300 tabular-nums">
              {spec.schwarzschildRadiusKm.toFixed(2)} km
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Escape Speed</div>
            <div className="mt-0.5 font-mono text-[11px] text-amber-300 tabular-nums">
              {spec.escapeVelocityLabel}
            </div>
          </div>
        </div>

        {/* Local Keplerian Binary Companion Telemetry (only shown when observationally confirmed) */}
        {spec.hasConfirmedCompanion ? (
        <div className="px-4 py-3 border-b border-white/[0.11]">
          <div className="text-[11px] font-medium text-cyan-300 mb-1.5">
            Local Keplerian Companion · {spec.companionOrbit.name}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-[11px] text-slate-400">Separation</div>
              <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
                {compDist < 1 ? compDist.toFixed(4) : compDist.toFixed(2)} AU
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Vis-Viva Speed</div>
              <div
                data-testid="exotic-comp-velocity"
                className="mt-0.5 font-mono text-emerald-300 tabular-nums"
              >
                {exState ? `${exState.companionVelocityKmS.toFixed(1)} km/s` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">True Anomaly</div>
              <div className="mt-0.5 font-mono text-amber-300 tabular-nums">
                {exState ? `${exState.companionTrueAnomalyDeg.toFixed(1)}°` : '—'}
              </div>
            </div>
          </div>
        </div>
        ) : (
        <div className="px-4 py-2.5 border-b border-white/[0.11] text-[11px] text-slate-400">
          Isolated object — no observationally confirmed binary or planetary companion.
        </div>
        )}

        <div className="px-4 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-300">{spec.summary}</p>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
            {spec.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>

          <div className="pt-1 flex items-center gap-2">
            {onTriggerDestinationWarp && (
              <button
                type="button"
                data-testid={`inspector-visit-${spec.id}-btn`}
                onClick={() => onTriggerDestinationWarp(spec.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30 border border-cyan-400/45 transition-colors"
              >
                <Zap className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                <span>Visit {spec.name}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onFlyToBody(spec.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fly Closer</span>
            </button>
          </div>
        </div>
      </motion.aside>
    );
  }

  // 5. SUN OR PLANET INSPECTOR
  if (!isPlanetOrSun(bodyId)) return null;
  const body = CELESTIAL_BODIES[bodyId];
  const isSun = bodyId === 'sun';

  const distanceAU = liveState ? liveState.distanceAU.toFixed(3) : body.distanceAU.toFixed(3);
  const distanceMillionKm = liveState
    ? liveState.distanceMillionKm.toFixed(1)
    : body.distanceMillionKm.toFixed(1);

  // Instantaneous solar gravitational pull g = GM_sun / r^2 (~5.93 mm/s^2 at 1 AU)
  const rAuVal = liveState ? liveState.distanceAU : body.distanceAU;
  const solarPullMmS2 = !isSun && rAuVal > 0 ? 5.93 / (rAuVal * rAuVal) : null;

  const orbitingSpacecraft = SPACECRAFT_ORDER.map((sId) => SPACECRAFT_BY_ID[sId]).filter(
    (s) => s.parentId === bodyId
  );

  return (
    <motion.aside
      {...INSPECTOR_RIGHT_MOTION}
      aria-label={`${body.name} planetary details`}
      data-testid="planet-inspector"
      className="fixed top-[72px] left-3 right-3 sm:left-auto sm:right-5 z-20 sm:w-[356px] max-h-[34vh] sm:max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll rounded-2xl glass-panel-elevated text-slate-100"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/[0.11]">
        <div>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: body.accentColor }}
            />
            <h2 className="font-display text-xl font-semibold tracking-tight text-white">
              {body.name}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">{body.classification}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close planet details"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Primary Requested Metrics */}
      <div className="grid grid-cols-2 border-b border-white/[0.11]">
        <div className="p-3.5 border-r border-b border-white/[0.11]">
          <div className="text-[11px] text-slate-400">Size (Diameter)</div>
          <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
            {body.diameterKm.toLocaleString('en-US')}
            <span className="text-[11px] font-normal text-slate-400 ml-1">km</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            {body.earthRadii.toFixed(2)}× Earth
          </div>
        </div>

        <div className="p-3.5 border-b border-white/[0.11]">
          <div className="text-[11px] text-slate-400">Distance from Sun</div>
          <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
            {isSun ? '0.000' : distanceAU}
            <span className="text-[11px] font-normal text-slate-400 ml-1">AU</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            {isSun ? 'Heliocentric Center' : `${distanceMillionKm}M km`}
          </div>
        </div>

        <div className="p-3.5 border-r border-white/[0.11]">
          <div className="text-[11px] text-slate-400">Orbital Period</div>
          <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
            {isSun ? '225M' : body.orbitalPeriodDays.toLocaleString('en-US')}
            <span className="text-[11px] font-normal text-slate-400 ml-1">
              {isSun ? 'yr' : 'days'}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            {isSun ? 'Galactic orbit' : `${body.orbitalPeriodYears.toFixed(2)} Earth yr`}
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] text-slate-400">
            {isSun ? 'Surface Gravity' : 'Orbital Velocity'}
          </div>
          <div className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
            {isSun
              ? body.gravityMs2.toFixed(1)
              : liveState
                ? liveState.orbitalVelocityKmS.toFixed(2)
                : '—'}
            <span className="text-[11px] font-normal text-slate-400 ml-1">
              {isSun ? 'm/s²' : 'km/s'}
            </span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-amber-300/90 tabular-nums">
            {isSun
              ? `${body.meanTempC.toLocaleString()} °C photosphere`
              : solarPullMmS2 !== null
                ? `Solar g: ${solarPullMmS2 >= 1 ? solarPullMmS2.toFixed(2) : solarPullMmS2.toFixed(3)} mm/s²`
                : `Tilt ${body.axialTiltDeg}°`}
          </div>
        </div>
      </div>

      {/* Live Ephemeris Coordinates & Physical Details */}
      <div className="px-4 py-3 border-b border-white/[0.11] grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-[11px] text-slate-400">Ecliptic Lon.</div>
          <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
            {isSun ? 'Origin' : liveState ? `${liveState.eclipticLongitudeDeg.toFixed(1)}°` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Eccentricity</div>
          <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
            {body.eccentricity.toFixed(4)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Known Moons (2025)</div>
          <div className="mt-0.5 font-mono text-slate-200 tabular-nums">{body.moonsCount}</div>
        </div>
      </div>

      {/* Astrophysics & General Relativity Telemetry */}
      {isSun && barycenterOffset && (
        <div
          data-testid="sun-barycenter-readout"
          className="px-4 py-2.5 border-b border-white/[0.11] flex items-center justify-between gap-2 text-xs"
        >
          <div>
            <div className="text-[11px] text-slate-400">Solar Barycenter Offset · wobble exaggerated</div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
              {Math.round(barycenterOffset.offsetKm).toLocaleString('en-US')} km from SSB
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
            {barycenterOffset.offsetSolarRadii.toFixed(2)} R☉
          </div>
        </div>
      )}

      {!isSun && (
        <div
          data-testid="planet-astrophysics-grid"
          className="px-4 py-3 border-b border-white/[0.11] grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs"
        >
          <div>
            <div className="text-[11px] text-slate-400">Solar Irradiance</div>
            <div className="mt-0.5 font-mono text-slate-200 tabular-nums">
              {bodyPhysics
                ? `${
                    bodyPhysics.solarIrradianceWm2 >= 100
                      ? Math.round(bodyPhysics.solarIrradianceWm2).toLocaleString('en-US')
                      : bodyPhysics.solarIrradianceWm2.toFixed(2)
                  } W/m²`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Radiation Pressure</div>
            <div className="mt-0.5 font-mono text-sky-300 tabular-nums">
              {bodyPhysics
                ? `${
                    bodyPhysics.radiationPressureUPa >= 0.1
                      ? bodyPhysics.radiationPressureUPa.toFixed(2)
                      : bodyPhysics.radiationPressureUPa.toFixed(4)
                  } µPa`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">N-Body Perturbation</div>
            <div className="mt-0.5 font-mono text-emerald-300 tabular-nums">
              {bodyPhysics ? `${bodyPhysics.nBodyPerturbationMmS2.toExponential(2)} mm/s²` : '—'}
            </div>
            {bodyPhysics && (
              <div className="font-mono text-[10px] text-slate-400">
                vs {CELESTIAL_BODIES[bodyPhysics.dominantPerturber].name}
              </div>
            )}
          </div>
          <div>
            <div className="text-[11px] text-slate-400">GR Perihelion Advance</div>
            <div className="mt-0.5 font-mono text-fuchsia-300 tabular-nums">
              {bodyPhysics ? `${bodyPhysics.grPrecessionArcsecCentury.toFixed(2)}″/cy` : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Visit Child Moons & Artificial Satellites */}
      {(body.moons.length > 0 || orbitingSpacecraft.length > 0) && (
        <div className="px-4 py-3 border-b border-white/[0.11]">
          <div className="text-[11px] font-medium text-slate-400 mb-2">
            Visit System Moons &amp; Satellites
          </div>
          <div className="flex flex-wrap gap-1.5">
            {body.moons.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`visit-moon-${m.id}`}
                onClick={() => onFlyToBody(m.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#131C30] text-slate-200 hover:bg-sky-500/20 hover:text-white border border-slate-700 hover:border-sky-400/50 transition-colors"
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: m.color }}
                />
                <span>{m.name}</span>
              </button>
            ))}
            {orbitingSpacecraft.map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`visit-craft-${s.id}`}
                onClick={() => onFlyToBody(s.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#131C30] text-sky-200 hover:bg-sky-500/20 hover:text-white border border-sky-500/40 transition-colors"
              >
                <Satellite className="w-3 h-3" aria-hidden="true" />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scientific Summary & Key Notes */}
      <div className="px-4 py-3.5 space-y-2.5">
        <p className="text-xs leading-relaxed text-slate-300">{body.summary}</p>
        <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-400 list-disc pl-4">
          {body.highlights.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>

        <TelescopeMediaStrip
          query={
            body.id === 'sun'
              ? 'Solar Dynamics Observatory sun'
              : body.id === 'earth'
                ? 'Earth from space NASA'
                : `${body.name} planet NASA`
          }
          label="NASA Mission Archive"
          includeVideo
          limit={3}
        />

        {(() => {
          const prov = getProvenanceForBody(body.id);
          if (!prov) return null;
          return (
            <div className="pt-2.5 border-t border-white/[0.11]/80 text-[10px] text-slate-500 leading-relaxed">
              <span className="text-slate-400">{prov.modelSource || prov.textureSource}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{prov.missionOrCatalog}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono">{prov.license}</span>
            </div>
          );
        })()}

        {body.id === 'earth' && onJumpToEclipse && (
          <div className="pt-2.5 border-t border-white/[0.11]/80 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
              <Moon className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span>Eclipse Presets (Umbra / Penumbra)</span>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {ECLIPSE_PRESETS.map((ep) => (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => onJumpToEclipse(ep)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-white/[0.11] hover:border-amber-400/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-200">{ep.label}</span>
                    <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                      {ep.dateLabel.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">{ep.summary}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {surfacePreset && onLandSolarBody && (
          <button
            type="button"
            data-testid={`land-surface-${body.id}`}
            onClick={() => onLandSolarBody(surfacePreset)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-teal-500/18 text-teal-200 hover:bg-teal-500/28 border border-teal-400/40 transition-colors cursor-pointer"
          >
            <Mountain className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Land on {body.name} Surface</span>
          </button>
        )}

        <div className="pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>System Overview</span>
          </button>
          <button
            type="button"
            onClick={() => onFlyToBody(body.id)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 border border-sky-400/40 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Fly Here</span>
          </button>
        </div>
      </div>
    </motion.aside>
  );
};

export const PlanetInspector = React.memo(PlanetInspectorInner);
