import React, { useState } from 'react';
import { ChevronLeft, Compass, Minus, Plus } from 'lucide-react';
import { CameraMode, CameraPresetKind, MilkyWayZoomKind, ViewMode } from '../three/SolarSystemCanvas';

interface ViewportHandlesProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  flySpeed: number;
  azimuthDeg: number;
  elevationDeg: number;
  cameraDistanceUnits: number;
  onSelectPreset: (preset: CameraPresetKind) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onMilkyWayZoom?: (kind: MilkyWayZoomKind) => void;
}

const ViewportHandlesInner: React.FC<ViewportHandlesProps> = ({
  viewMode,
  cameraMode,
  flySpeed,
  azimuthDeg,
  elevationDeg,
  cameraDistanceUnits,
  onSelectPreset,
  onZoomIn,
  onZoomOut,
  onMilkyWayZoom,
}) => {
  const [minimized, setMinimized] = useState(false);
  const isGalaxy = viewMode === 'milkyway';
  const distanceKly = cameraDistanceUnits * 0.5;
  const az = Math.round(((azimuthDeg % 360) + 360) % 360);
  const el = Math.round(elevationDeg);

  if (minimized) {
    return (
      <button
        type="button"
        data-testid="viewport-handles"
        onClick={() => setMinimized(false)}
        title="Expand camera gimbal and zoom controls"
        aria-label="Expand camera gimbal"
        className="pointer-events-auto hidden lg:flex items-center justify-center fixed bottom-[188px] left-4 z-20 w-10 h-10 rounded-2xl glass-panel text-sky-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <div
          className="transition-transform duration-150"
          style={{ transform: `rotate(${-azimuthDeg}deg)` }}
        >
          <Compass className="w-4 h-4" aria-hidden="true" />
        </div>
      </button>
    );
  }

  return (
    <div
      aria-label="Camera orientation and zoom handles"
      data-testid="viewport-handles"
      className="pointer-events-auto hidden lg:flex flex-col gap-2 fixed bottom-[188px] left-4 z-20 p-2.5 w-[132px] rounded-2xl glass-panel text-slate-200"
    >
      {/* Compact Gimbal Compass + Minimize */}
      <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <div
            aria-hidden="true"
            className="w-7 h-7 rounded-full bg-white/[0.12] flex items-center justify-center shrink-0"
          >
            <div
              className="transition-transform duration-150"
              style={{ transform: `rotate(${-azimuthDeg}deg)` }}
            >
              <Compass className="w-3.5 h-3.5 text-sky-400" />
            </div>
          </div>
          <div className="font-mono text-[10px] leading-tight tabular-nums">
            <div className="text-sky-300">Az {az}°</div>
            <div className="text-slate-400">El {el}°</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(true)}
          title="Minimize gimbal"
          aria-label="Minimize camera gimbal"
          className="p-0.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Angle Presets */}
      <div className="grid grid-cols-2 gap-1">
        {(
          [
            { id: 'ecliptic-top', testId: 'handle-top', label: 'Top' },
            { id: 'ecliptic-edge', testId: 'handle-edge', label: 'Edge' },
            { id: 'north-pole', testId: 'handle-pole', label: 'North' },
            { id: 'apex', testId: 'handle-apex', label: '3/4' },
          ] as const
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            data-testid={btn.testId}
            onClick={() => onSelectPreset(btn.id)}
            className="px-1.5 py-1 rounded-[8px] text-[10px] font-medium glass-control text-slate-300 hover:text-white cursor-pointer"
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* Zoom / Flight Throttle */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="handle-zoom-in"
          onClick={
            isGalaxy && cameraMode === 'orbit' && onMilkyWayZoom
              ? () => onMilkyWayZoom('in')
              : onZoomIn
          }
          title={cameraMode === 'free' ? 'Increase flight speed' : 'Zoom in'}
          aria-label={cameraMode === 'free' ? 'Increase flight speed' : 'Zoom in'}
          className="flex-1 h-7 inline-flex items-center justify-center rounded-[8px] glass-control text-slate-200 hover:text-sky-200 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid="handle-zoom-out"
          onClick={
            isGalaxy && cameraMode === 'orbit' && onMilkyWayZoom
              ? () => onMilkyWayZoom('out')
              : onZoomOut
          }
          title={cameraMode === 'free' ? 'Decrease flight speed' : 'Zoom out'}
          aria-label={cameraMode === 'free' ? 'Decrease flight speed' : 'Zoom out'}
          className="flex-1 h-7 inline-flex items-center justify-center rounded-[8px] glass-control text-slate-200 hover:text-amber-200 cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {isGalaxy && (
        <div
          data-testid="mw-distance-readout"
          className="pt-1 border-t border-white/[0.08] font-mono text-[10px] text-sky-300 tabular-nums text-center"
        >
          {distanceKly >= 100
            ? `${Math.round(distanceKly).toLocaleString()}k ly`
            : `${distanceKly.toFixed(1)}k ly`}
        </div>
      )}

      {cameraMode === 'free' && (
        <div className="pt-1 border-t border-white/[0.08] font-mono text-[10px] text-amber-300 tabular-nums text-center">
          {flySpeed.toFixed(0)} u/s
        </div>
      )}
    </div>
  );
};

export const ViewportHandles = React.memo(ViewportHandlesInner);
