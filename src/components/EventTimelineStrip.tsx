import React, { useEffect } from 'react';
import { CalendarClock, X } from 'lucide-react';
import {
  AstronomicalTimelineEvent,
  EVENT_TIMELINE_ITEMS,
} from '../astronomy/eventTimeline';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface EventTimelineStripProps {
  open: boolean;
  currentJulianDate: number;
  onSelectEvent: (event: AstronomicalTimelineEvent) => void;
  onClose: () => void;
}

export const EventTimelineStrip: React.FC<EventTimelineStripProps> = ({
  open,
  currentJulianDate,
  onSelectEvent,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    return registerEscapeHandler('event-timeline-strip', ESCAPE_PRIORITY.POPOVER, () => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="event-timeline-strip"
      role="region"
      aria-label="Astronomical event timeline"
      className="relative z-20 pointer-events-auto max-w-[min(94vw,940px)] glass-panel-elevated rounded-2xl px-3 py-1.5 flex items-center gap-2"
    >
      <div className="hidden sm:flex items-center gap-1.5 pr-2 border-r border-white/10 text-[11px] font-medium text-slate-300 shrink-0 whitespace-nowrap">
        <CalendarClock className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
        <span>Events</span>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto helios-scroll min-w-0 py-0.5">
        {EVENT_TIMELINE_ITEMS.map((ev) => {
          const isNear = Math.abs(currentJulianDate - ev.epochJd) < 2.0;
          return (
            <button
              key={ev.id}
              type="button"
              data-testid={`timeline-event-${ev.id}`}
              onClick={() => onSelectEvent(ev)}
              title={`${ev.label} — ${ev.summary}`}
              aria-pressed={isNear}
              className={`shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                isNear
                  ? 'glass-control-active text-white'
                  : 'glass-control text-slate-200 hover:text-white'
              }`}
            >
              <span className="text-[11px] font-medium">{ev.shortLabel}</span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-[10px] text-slate-400">
                {ev.dateLabel}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close event timeline"
        className="shrink-0 p-1.5 rounded-[9px] text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
