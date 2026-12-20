import { ECLIPSE_PRESETS } from './eclipseMath';
import { PR5_SMALL_BODIES } from './missionsPr5';
import type { CelestialBodyId } from './planetsData';

export type TimelineEventCategory = 'eclipse' | 'mission' | 'comet' | 'reference';

export interface AstronomicalTimelineEvent {
  id: string;
  label: string;
  shortLabel: string;
  dateLabel: string;
  epochJd: number;
  focusBodyId: CelestialBodyId;
  category: TimelineEventCategory;
  summary: string;
  recommendedSpeedDaysPerSec: number;
}

/**
 * Computes the next perihelion Julian Date for 67P/Churyumov-Gerasimenko on or after
 * `afterJd`, derived directly from the simulation's own J2000 elements.
 */
export function compute67pPerihelionJd(afterJd: number): number {
  const spec = PR5_SMALL_BODIES['67p'];
  const periodDays = spec.orbitalPeriodYears * 365.25;
  const nDegPerDay = 360 / periodDays;
  const dDays = afterJd - 2451545.0;
  const currentM = (((spec.meanAnomalyEpochDeg + nDegPerDay * dDays) % 360) + 360) % 360;
  const degToNextPeri = currentM === 0 ? 0 : 360 - currentM;
  return afterJd + degToNextPeri / nDegPerDay;
}

function formatJdUtcDate(jd: number): string {
  const unixMs = (jd - 2440587.5) * 86400_000;
  const d = new Date(unixMs);
  return d.toISOString().slice(0, 10);
}

const REFERENCE_67P_PERI_JD = compute67pPerihelionJd(2461041.5); // on/after 2026-01-01

/**
 * Chronologically ordered curated astronomical events derived from Helios's
 * verified eclipse catalog and PR5 mission/small-body epochs.
 */
const RAW_EVENT_TIMELINE_ITEMS: AstronomicalTimelineEvent[] = [
  {
    id: 'solar-2024-04-08',
    label: 'Great North American Solar Eclipse',
    shortLabel: 'Solar Eclipse',
    dateLabel: 'Apr 2024',
    epochJd: ECLIPSE_PRESETS.find((e) => e.id === 'solar-2024-04-08')?.epochJd ?? 2460409.262,
    focusBodyId: 'earth',
    category: 'eclipse',
    summary: 'Total solar eclipse crossing Mexico, the United States, and Canada.',
    recommendedSpeedDaysPerSec: 1 / 1440,
  },
  {
    id: 'lunar-2026-03-03',
    label: 'Total Lunar Eclipse',
    shortLabel: 'Lunar Eclipse',
    dateLabel: 'Mar 2026',
    epochJd: ECLIPSE_PRESETS.find((e) => e.id === 'lunar-2026-03-03')?.epochJd ?? 2461102.981,
    focusBodyId: 'moon',
    category: 'eclipse',
    summary: 'Blood Moon totality visible across the Pacific, Americas, and East Asia.',
    recommendedSpeedDaysPerSec: 1 / 1440,
  },
  {
    id: 'solar-2026-08-12',
    label: 'Total Solar Eclipse',
    shortLabel: 'Solar Eclipse',
    dateLabel: 'Aug 2026',
    epochJd: ECLIPSE_PRESETS.find((e) => e.id === 'solar-2026-08-12')?.epochJd ?? 2461265.241,
    focusBodyId: 'earth',
    category: 'eclipse',
    summary: 'Totality path across Greenland, Iceland, and northern Spain.',
    recommendedSpeedDaysPerSec: 1 / 1440,
  },
  {
    id: 'europa-clipper-ega-2026',
    label: 'Europa Clipper Earth Gravity Assist',
    shortLabel: 'Clipper EGA',
    dateLabel: 'Dec 2026',
    epochJd: 2461377.5,
    focusBodyId: 'earth',
    category: 'mission',
    summary: 'Post-Earth flyby cruise slingshot sending Europa Clipper toward Jupiter.',
    recommendedSpeedDaysPerSec: 7,
  },
  {
    id: 'solar-2027-08-02',
    label: 'Long Totality Solar Eclipse',
    shortLabel: 'Solar Eclipse',
    dateLabel: 'Aug 2027',
    epochJd: ECLIPSE_PRESETS.find((e) => e.id === 'solar-2027-08-02')?.epochJd ?? 2461619.921,
    focusBodyId: 'earth',
    category: 'eclipse',
    summary: 'Over 6 minutes of totality passing across Gibraltar, Egypt, and Arabia.',
    recommendedSpeedDaysPerSec: 1 / 1440,
  },
  {
    id: 'comet-67p-perihelion',
    label: '67P/Churyumov–Gerasimenko Perihelion',
    shortLabel: '67P Perihelion',
    dateLabel: formatJdUtcDate(REFERENCE_67P_PERI_JD).slice(0, 7),
    epochJd: REFERENCE_67P_PERI_JD,
    focusBodyId: 'comet',
    category: 'comet',
    summary: 'Model perihelion passage derived from Helios J2000 elements for 67P.',
    recommendedSpeedDaysPerSec: 3,
  },
  {
    id: 'europa-clipper-joi-2030',
    label: 'Europa Clipper Jupiter Arrival',
    shortLabel: 'Clipper Arrival',
    dateLabel: 'Apr 11, 2030',
    epochJd: 2462602.5,
    focusBodyId: 'europa',
    category: 'mission',
    summary: 'Arrives Jupiter April 11, 2030 to begin its planned tour of 49 Europa flybys.',
    recommendedSpeedDaysPerSec: 1,
  },
];

export const EVENT_TIMELINE_ITEMS: readonly AstronomicalTimelineEvent[] =
  RAW_EVENT_TIMELINE_ITEMS.slice().sort((a, b) => a.epochJd - b.epochJd);
