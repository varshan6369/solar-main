import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  Globe,
  MapPin,
  Pause,
  Play,
  Sun,
  Video,
} from 'lucide-react';
import { classifyExoplanet, ExoplanetRecord } from '../astronomy/exoplanets';
import type { SurfaceCameraMode } from '../three/ExoplanetViewport';
import { TelescopeMediaStrip } from './TelescopeMediaStrip';

interface ExoplanetHudProps {
  planet: ExoplanetRecord;
  mode: 'orbit' | 'surface';
  starElevationDeg: number;
  surfaceCameraMode: SurfaceCameraMode;
  animationsPlaying: boolean;
  inRoom: boolean;
  onChangeMode: (next: 'orbit' | 'surface') => void;
  onChangeStarElevation: (deg: number) => void;
  onChangeSurfaceCameraMode: (next: SurfaceCameraMode) => void;
  onToggleAnimations: () => void;
  onReturnUniverse: () => void;
  onPinWaypoint?: () => void;
}

export const ExoplanetHud: React.FC<ExoplanetHudProps> = ({
  planet,
  mode,
  starElevationDeg,
  surfaceCameraMode,
  animationsPlaying,
  inRoom,
  onChangeMode,
  onChangeStarElevation,
  onChangeSurfaceCameraMode,
  onToggleAnimations,
  onReturnUniverse,
  onPinWaypoint,
}) => {
  const [dossierOpen, setDossierOpen] = useState(false);
  const phys = classifyExoplanet(planet);

  return (
    <>
      {/* Top-left compact title & dossier toggle */}
      <div className="fixed top-[66px] left-3 sm:left-5 z-20 max-w-[min(340px,calc(100vw-24px))]">
        <div className="rounded-2xl border border-white/12 bg-[#090e1a]/88 px-4 py-3 text-slate-100 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <span>{mode === 'surface' ? (phys.canLandSolid ? 'Surface View' : 'Upper Cloud Deck') : 'Orbital View'}</span>
                <span aria-hidden="true">·</span>
                <span>{phys.biomeLabel}</span>
              </div>
              <h1 className="font-display text-lg font-semibold tracking-tight text-white truncate mt-0.5">
                {planet.name}
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Host {planet.hostStar} ({planet.spectralType}) · {planet.distanceLy.toLocaleString('en-US')} ly
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDossierOpen((v) => !v)}
              aria-expanded={dossierOpen}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title={dossierOpen ? 'Hide planet dossier' : 'Show planet dossier'}
            >
              {dossierOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {!phys.canLandSolid && mode === 'surface' && (
            <p className="mt-2 text-[11px] text-amber-200/90 leading-relaxed">
              No solid crust exists on this {phys.biomeLabel.toLowerCase()}. Skimming the upper atmospheric cloud deck.
            </p>
          )}

          {dossierOpen && (
            <div className="mt-3 pt-3 border-t border-white/10 space-y-3 max-h-[55vh] overflow-y-auto helios-scroll pr-0.5">
              <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                <div>
                  <div className="text-slate-400">Radius</div>
                  <div className="font-mono text-white tabular-nums">{planet.radiusEarth.toFixed(2)} R⊕</div>
                </div>
                <div>
                  <div className="text-slate-400">Mass</div>
                  <div className="font-mono text-white tabular-nums">{planet.massEarth.toFixed(2)} M⊕</div>
                </div>
                <div>
                  <div className="text-slate-400">Surface Gravity</div>
                  <div className="font-mono text-white tabular-nums">{phys.surfaceGravityG.toFixed(2)} g</div>
                </div>
                <div>
                  <div className="text-slate-400">Escape Velocity</div>
                  <div className="font-mono text-white tabular-nums">{phys.escapeVelocityKmS.toFixed(1)} km/s</div>
                </div>
                <div>
                  <div className="text-slate-400">Equilibrium Temp</div>
                  <div className="font-mono text-white tabular-nums">
                    {planet.eqTempK} K ({phys.tempCelsius > 0 ? `+${phys.tempCelsius}` : phys.tempCelsius} °C)
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Orbital Period</div>
                  <div className="font-mono text-white tabular-nums">{planet.orbitalPeriodDays.toFixed(2)} d</div>
                </div>
                <div>
                  <div className="text-slate-400">Star Temp</div>
                  <div className="font-mono text-white tabular-nums flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-block w-2 h-2 rounded-full"
                      style={{ background: phys.starColorHex }}
                    />
                    {planet.starTempK.toLocaleString('en-US')} K
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Apparent Star Size</div>
                  <div className="font-mono text-white tabular-nums">{phys.apparentStarDeg.toFixed(2)}°</div>
                </div>
              </div>

              <div className="text-[11px] text-slate-400 leading-relaxed border-t border-white/10 pt-2">
                Discovered {planet.discoveryYear} via {planet.discoveryMethod} ({planet.discoveryFacility}).
                {phys.tidallyLocked ? ' Likely tidally locked to its host star.' : ''}
              </div>

              <TelescopeMediaStrip
                query={`${planet.name} exoplanet`}
                label={planet.name}
                limit={3}
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom centered compact control dock (zero viewport center occlusion) */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[min(860px,calc(100vw-24px))]">
        <div className="rounded-2xl border border-white/12 bg-[#090e1a]/90 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 text-xs shadow-2xl">
          <button
            type="button"
            onClick={onReturnUniverse}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Universe</span>
          </button>

          <div className="h-4 w-px bg-white/10 hidden sm:block" aria-hidden="true" />

          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.04] border border-white/10">
            <button
              type="button"
              onClick={() => onChangeMode('orbit')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                mode === 'orbit'
                  ? 'bg-sky-400/25 text-sky-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Orbit</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('surface')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                mode === 'surface'
                  ? 'bg-sky-400/25 text-sky-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{phys.canLandSolid ? 'Surface' : 'Cloud Deck'}</span>
            </button>
          </div>

          {mode === 'surface' && phys.canLandSolid && (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.04] border border-white/10">
              {(
                [
                  { id: 'orbit', label: 'Wide', icon: Globe },
                  { id: 'rover', label: 'Rover', icon: Video },
                  { id: 'walk', label: 'Eye', icon: Eye },
                ] as const
              ).map((cam) => {
                const Icon = cam.icon;
                const active = surfaceCameraMode === cam.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onChangeSurfaceCameraMode(cam.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-amber-400/22 text-amber-100'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" aria-hidden="true" />
                    <span>{cam.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'surface' && (
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 whitespace-nowrap shrink-0">
              <Sun className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span className="hidden md:inline">Star</span>
              <input
                type="range"
                min={-6}
                max={78}
                step={1}
                value={starElevationDeg}
                onChange={(e) => onChangeStarElevation(Number(e.target.value))}
                className="celestial-slider w-20 sm:w-24"
              />
              <span className="font-mono text-[11px] text-slate-400 tabular-nums w-7 text-right">
                {starElevationDeg}°
              </span>
            </label>
          )}

          <button
            type="button"
            onClick={onToggleAnimations}
            title={animationsPlaying ? 'Pause surface motion' : 'Resume surface motion'}
            className="inline-flex items-center justify-center p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 hover:text-white cursor-pointer transition-colors"
            aria-label={animationsPlaying ? 'Pause surface motion' : 'Resume surface motion'}
          >
            {animationsPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono text-slate-400 tabular-nums border-l border-white/10 pl-3">
            <span>{phys.surfaceGravityG.toFixed(2)} g</span>
            <span aria-hidden="true">·</span>
            <span>{planet.eqTempK} K</span>
            <span aria-hidden="true">·</span>
            <span className="text-sky-300">ESI {phys.earthSimilarityIndex.toFixed(2)}</span>
          </div>

          {inRoom && onPinWaypoint && (
            <button
              type="button"
              onClick={onPinWaypoint}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Pin View</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
};
