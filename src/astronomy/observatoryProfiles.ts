/**
 * Curated OpenSpace-Inspired Observatory Profiles (MIT-Attributed)
 *
 * Modeled after OpenSpace's `.profile` scenario architecture
 * (OpenSpace Project, MIT License, Copyright 2014–2026:
 *  https://github.com/OpenSpace/OpenSpace/tree/master/data/profiles).
 *
 * Each profile bundles an epoch (UTC ISO or live clock), cosmic tier,
 * focus target, layer visibility toggles, playback speed, and optional
 * live JPL Horizons refresh trigger or scientific-honesty alignment note.
 */

import { CelestialBodyId } from './planetsData';

export type ProfileCategory = 'core' | 'eclipse' | 'missions' | 'sky' | 'spaceweather';

export interface ObservatoryProfile {
  id: string;
  name: string;
  openspaceRef: string;
  category: ProfileCategory;
  summary: string;
  /** UTC ISO-8601 timestamp, or 'live' to sync with the current real-world clock */
  epochIso: string | 'live';
  viewMode: 'solar' | 'neighborhood' | 'milkyway';
  focusBodyId: CelestialBodyId | null;
  speedDaysPerSec: number;
  paused: boolean;
  layers: {
    showOrbits: boolean;
    showBelts: boolean;
    showLabels: boolean;
    showVectors: boolean;
    showConstellations: boolean;
    showSolarFlares: boolean;
    showGravityWell: boolean;
  };
  /** When true, triggers live JPL Horizons state-vector refresh on activation */
  refreshJplHorizons?: boolean;
  /** Explicit honesty badge/note (e.g. illustrative alignment vs exact ground track) */
  accuracyBadge?: string;
}

export const OBSERVATORY_PROFILES: ReadonlyArray<ObservatoryProfile> = [
  {
    id: 'default',
    name: 'Solar System Default',
    openspaceRef: 'default.profile',
    category: 'core',
    summary: 'Real-time UTC planetary positions with balanced orbits, labels, and asteroid belts.',
    epochIso: 'live',
    viewMode: 'solar',
    focusBodyId: null,
    speedDaysPerSec: 1,
    paused: false,
    layers: {
      showOrbits: true,
      showBelts: true,
      showLabels: true,
      showVectors: false,
      showConstellations: false,
      showSolarFlares: true,
      showGravityWell: false,
    },
  },
  {
    id: 'eclipse-2026',
    name: 'Total Solar Eclipse (Aug 2026)',
    openspaceRef: 'eclipse.profile',
    category: 'eclipse',
    summary: 'Greatest eclipse epoch on 2026-08-12 17:47 UTC (Greenland, Iceland, Spain). Focuses Earth–Moon–Sun alignment.',
    epochIso: '2026-08-12T17:47:06Z',
    viewMode: 'solar',
    focusBodyId: 'earth',
    speedDaysPerSec: 0.01,
    paused: true,
    layers: {
      showOrbits: true,
      showBelts: false,
      showLabels: true,
      showVectors: true,
      showConstellations: false,
      showSolarFlares: true,
      showGravityWell: false,
    },
    accuracyBadge: 'Illustrative 3D alignment (compressed scene distances; umbra shadow cone evaluated via angular radii)',
  },
  {
    id: 'eclipse-2024',
    name: 'Great American Eclipse (Apr 2024)',
    openspaceRef: 'eclipse.profile',
    category: 'eclipse',
    summary: 'Historical totality peak on 2024-04-08 18:17 UTC across Mexico, United States, and Canada.',
    epochIso: '2024-04-08T18:17:21Z',
    viewMode: 'solar',
    focusBodyId: 'earth',
    speedDaysPerSec: 0.01,
    paused: true,
    layers: {
      showOrbits: true,
      showBelts: false,
      showLabels: true,
      showVectors: true,
      showConstellations: false,
      showSolarFlares: true,
      showGravityWell: false,
    },
    accuracyBadge: 'Illustrative 3D alignment (compressed scene distances; umbra shadow cone evaluated via angular radii)',
  },
  {
    id: 'missions-live',
    name: 'Deep-Space Fleet (JPL Horizons)',
    openspaceRef: 'missions/voyager.profile',
    category: 'missions',
    summary: 'Refreshes live JPL Horizons state vectors for Voyager 1, Parker, Juno, JWST, and Cassini (pinned to 2017 finale).',
    epochIso: 'live',
    viewMode: 'solar',
    focusBodyId: 'voyager1',
    speedDaysPerSec: 5,
    paused: false,
    refreshJplHorizons: true,
    layers: {
      showOrbits: true,
      showBelts: true,
      showLabels: true,
      showVectors: true,
      showConstellations: false,
      showSolarFlares: false,
      showGravityWell: false,
    },
    accuracyBadge: 'Live JPL Horizons vectors where reachable; cached epoch fallback otherwise',
  },
  {
    id: 'cassini-finale',
    name: 'Cassini Grand Finale (Sep 2017)',
    openspaceRef: 'missions/cassini.profile',
    category: 'missions',
    summary: 'Historical Saturn epoch shortly before Cassini’s final plunge on 2017-09-15 UTC.',
    epochIso: '2017-09-14T18:00:00Z',
    viewMode: 'solar',
    focusBodyId: 'saturn',
    speedDaysPerSec: 0.25,
    paused: false,
    refreshJplHorizons: true,
    layers: {
      showOrbits: true,
      showBelts: false,
      showLabels: true,
      showVectors: false,
      showConstellations: false,
      showSolarFlares: false,
      showGravityWell: false,
    },
  },
  {
    id: 'nightsky-local',
    name: 'Local Stellar Neighborhood',
    openspaceRef: 'nightsky.profile',
    category: 'sky',
    summary: '3D astrometric map of nearby stars within ~40 ly (Alpha Centauri, Barnard, Sirius, TRAPPIST-1, Vega).',
    epochIso: 'live',
    viewMode: 'neighborhood',
    focusBodyId: null,
    speedDaysPerSec: 1,
    paused: false,
    layers: {
      showOrbits: false,
      showBelts: false,
      showLabels: true,
      showVectors: false,
      showConstellations: true,
      showSolarFlares: false,
      showGravityWell: false,
    },
  },
  {
    id: 'milkyway-constellations',
    name: 'Milky Way & Constellations',
    openspaceRef: 'nightsky.profile',
    category: 'sky',
    summary: 'Galactocentric overview with J2000 constellation lines, Orion Spur anchor, and galactic bearings.',
    epochIso: 'live',
    viewMode: 'milkyway',
    focusBodyId: null,
    speedDaysPerSec: 1,
    paused: false,
    layers: {
      showOrbits: true,
      showBelts: false,
      showLabels: true,
      showVectors: false,
      showConstellations: true,
      showSolarFlares: false,
      showGravityWell: false,
    },
  },
  {
    id: 'spaceweather-sun',
    name: 'Space Weather & Inner Heliosphere',
    openspaceRef: 'spaceweather/default.profile',
    category: 'spaceweather',
    summary: 'Focuses solar corona activity, flares, and Parker Solar Probe’s inner heliosphere environment.',
    epochIso: 'live',
    viewMode: 'solar',
    focusBodyId: 'sun',
    speedDaysPerSec: 0.5,
    paused: false,
    refreshJplHorizons: true,
    layers: {
      showOrbits: true,
      showBelts: false,
      showLabels: true,
      showVectors: true,
      showConstellations: false,
      showSolarFlares: true,
      showGravityWell: true,
    },
  },
];

export function resolveProfileEpochDate(profile: ObservatoryProfile, now = new Date()): Date {
  if (profile.epochIso === 'live') return now;
  const parsed = new Date(profile.epochIso);
  return Number.isNaN(parsed.getTime()) ? now : parsed;
}
