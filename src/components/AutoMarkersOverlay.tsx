import React, { useEffect, useRef } from 'react';
import {
  computeAutoMarkerState,
  computeLightTimeSeconds,
  formatLightTime,
  formatPrecisionDistance,
} from '../astronomy/floatingOrigin';
import { CELESTIAL_BODIES, PLANET_ORDER } from '../astronomy/planetsData';

export type ScaleMode = 'true-1to1' | 'comparison';
export type MarkerMode = 'auto' | 'always' | 'off';
export type MarsLayerMode = 'mars-viking' | 'mars-mola';

export interface AutoMarkerFrameUpdate {
  id: string;
  visible: boolean;
  screenX: number;
  screenY: number;
  radiusM: number;
  distanceM: number;
  fovDeg: number;
  isSelected: boolean;
}

export interface AutoMarkersDomController {
  applyFrame: (
    updates: ReadonlyArray<AutoMarkerFrameUpdate>,
    viewportHeightPx: number,
    markerMode: MarkerMode
  ) => void;
  hideAll: () => void;
}

interface AutoMarkerDescriptor {
  id: string;
  label: string;
  color: string;
}

const SOLAR_MARKERS: ReadonlyArray<AutoMarkerDescriptor> = [
  { id: 'sun', label: 'Sun', color: '#fbbf24' },
  ...PLANET_ORDER.map((id) => ({
    id,
    label: CELESTIAL_BODIES[id].name,
    color: CELESTIAL_BODIES[id].accentColor ?? '#7dd3fc',
  })),
];

interface MarkerDomRefs {
  button: HTMLButtonElement | null;
  svg: SVGSVGElement | null;
  ring: SVGCircleElement | null;
  dot: SVGCircleElement | null;
  distance: HTMLSpanElement | null;
  color: string;
}

interface AutoMarkersOverlayProps {
  controllerRef: React.MutableRefObject<AutoMarkersDomController | null>;
  markerMode: MarkerMode;
  onSelectMarker?: (id: string) => void;
}

/**
 * Zero-re-render optical reticle overlay pre-mounting Sun + 8 major planet markers.
 * Direct DOM transforms (`translate3d`) and text mutations run inside the animation loop
 * via `controllerRef` so camera motion produces zero React reconciliation overhead.
 */
export const AutoMarkersOverlay: React.FC<AutoMarkersOverlayProps> = ({
  controllerRef,
  markerMode,
  onSelectMarker,
}) => {
  const domMapRef = useRef<Map<string, MarkerDomRefs>>(new Map());

  const getSlot = (id: string, color?: string): MarkerDomRefs => {
    let slot = domMapRef.current.get(id);
    if (!slot) {
      slot = {
        button: null,
        svg: null,
        ring: null,
        dot: null,
        distance: null,
        color: color ?? '#7dd3fc',
      };
      domMapRef.current.set(id, slot);
    } else if (color) {
      slot.color = color;
    }
    return slot;
  };

  useEffect(() => {
    const hideAll = () => {
      for (const slot of domMapRef.current.values()) {
        if (slot.button) {
          slot.button.style.opacity = '0';
          slot.button.style.pointerEvents = 'none';
        }
      }
    };

    const controller: AutoMarkersDomController = {
      hideAll,
      applyFrame: (updates, viewportHeightPx, activeMode) => {
        if (activeMode === 'off') {
          hideAll();
          return;
        }
        for (const u of updates) {
          const slot = domMapRef.current.get(u.id);
          if (!slot?.button) continue;
          if (!u.visible || !Number.isFinite(u.screenX) || !Number.isFinite(u.screenY)) {
            slot.button.style.opacity = '0';
            slot.button.style.pointerEvents = 'none';
            continue;
          }
          const auto = computeAutoMarkerState(u.radiusM, u.distanceM, viewportHeightPx, u.fovDeg);
          const opacity =
            activeMode === 'always'
              ? u.isSelected
                ? 1
                : 0.82
              : u.isSelected
                ? Math.max(0.88, auto.markerOpacity)
                : auto.markerOpacity;
          if (opacity <= 0.03) {
            slot.button.style.opacity = '0';
            slot.button.style.pointerEvents = 'none';
            continue;
          }

          const ringSize = Math.max(14, Math.min(28, Math.round(auto.pixelDiameter + 10)));
          slot.button.style.transform = `translate3d(${u.screenX.toFixed(1)}px, ${u.screenY.toFixed(1)}px, 0) translate(-50%, -50%)`;
          slot.button.style.opacity = opacity.toFixed(3);
          slot.button.style.pointerEvents = 'auto';

          if (slot.svg) {
            const sizePx = `${ringSize}px`;
            if (slot.svg.style.width !== sizePx) {
              slot.svg.style.width = sizePx;
              slot.svg.style.height = sizePx;
            }
          }
          if (slot.ring) {
            slot.ring.setAttribute('stroke-width', u.isSelected ? '1.35' : '0.9');
            slot.ring.setAttribute('stroke-opacity', u.isSelected ? '0.95' : '0.72');
          }
          if (slot.dot) {
            slot.dot.setAttribute('fill', u.isSelected ? '#ffffff' : slot.color);
          }
          if (slot.distance) {
            slot.distance.textContent = `${formatPrecisionDistance(u.distanceM)} · ${formatLightTime(
              computeLightTimeSeconds(u.distanceM)
            )}`;
          }
        }
      },
    };

    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [controllerRef]);

  if (markerMode === 'off') return null;

  return (
    <div
      data-testid="auto-markers-overlay"
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden select-none"
      aria-label="Optical body markers"
    >
      {SOLAR_MARKERS.map((m) => (
        <button
          key={m.id}
          type="button"
          ref={(el) => {
            getSlot(m.id, m.color).button = el;
          }}
          onClick={() => onSelectMarker?.(m.id)}
          style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform, opacity' }}
          className="absolute top-0 left-0 group cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/80"
          aria-label={`Focus ${m.label}`}
        >
          <svg
            ref={(el) => {
              getSlot(m.id).svg = el;
            }}
            viewBox="0 0 24 24"
            style={{ width: '16px', height: '16px' }}
            className="block shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
            aria-hidden="true"
          >
            <circle
              ref={(el) => {
                getSlot(m.id).ring = el;
              }}
              cx="12"
              cy="12"
              r="7.5"
              fill="none"
              stroke={m.color}
              strokeWidth="0.9"
              strokeOpacity="0.72"
            />
            <line x1="12" y1="1.5" x2="12" y2="5" stroke={m.color} strokeWidth="0.9" />
            <line x1="12" y1="19" x2="12" y2="22.5" stroke={m.color} strokeWidth="0.9" />
            <line x1="1.5" y1="12" x2="5" y2="12" stroke={m.color} strokeWidth="0.9" />
            <line x1="19" y1="12" x2="22.5" y2="12" stroke={m.color} strokeWidth="0.9" />
            <circle
              ref={(el) => {
                getSlot(m.id).dot = el;
              }}
              cx="12"
              cy="12"
              r="1.4"
              fill={m.color}
            />
          </svg>

          <span className="absolute left-full top-1/2 -translate-y-1/2 ml-1.5 whitespace-nowrap flex flex-col items-start text-left leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
            <span className="font-mono text-[10px] font-medium tracking-wide text-slate-100 group-hover:text-sky-200 transition-colors">
              {m.label}
            </span>
            <span
              ref={(el) => {
                getSlot(m.id).distance = el;
              }}
              className="font-mono text-[9px] tabular-nums text-slate-300/85"
            />
          </span>
        </button>
      ))}
    </div>
  );
};
