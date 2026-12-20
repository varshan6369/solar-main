import type { DeepSpaceStage, GraphicsTheme, ViewMode } from '../three/solarTypes';

export const VALID_VIEW_MODES: ReadonlySet<string> = new Set<string>([
  'solar',
  'neighborhood',
  'milkyway',
  'localgroup',
  'virgo',
  'supercluster',
  'cosmicweb',
  'universe',
  'pulsar',
  'neutron-star',
  'stephenson-218',
  'ton618',
]);

export const THEME_CYCLE: readonly GraphicsTheme[] = ['vibrant', 'natural', 'spectral'];

export const STAGE_LABELS: Record<ViewMode, { short: string; full: string }> = {
  solar: { short: 'Solar System', full: 'SOLAR SYSTEM' },
  neighborhood: { short: 'Neighborhood', full: 'STELLAR NEIGHBORHOOD' },
  milkyway: { short: 'Milky Way', full: 'MILKY WAY GALAXY' },
  localgroup: { short: 'Local Group', full: 'LOCAL GROUP · 10 MLY' },
  virgo: { short: 'Virgo', full: 'VIRGO SUPERCLUSTER · 110 MLY' },
  supercluster: { short: 'Laniakea', full: 'LANIAKEA SUPERCLUSTER · 520 MLY' },
  cosmicweb: { short: 'Cosmic Web', full: 'COSMIC WEB · 2.5 GLY' },
  universe: { short: 'Universe', full: 'OBSERVABLE UNIVERSE · 90.4 GLY CMB' },
  pulsar: { short: 'Crab Pulsar', full: 'CRAB PULSAR · PSR B0531+21' },
  'neutron-star': { short: 'Neutron Star', full: 'NEUTRON STAR · SCORPIUS X-1' },
  'stephenson-218': { short: 'Stephenson 2-18', full: 'STEPHENSON 2-18 · RSGC2 SUPERGIANT' },
  ton618: { short: 'TON 618', full: 'TON 618 · HYPERLUMINOUS QUASAR' },
};

export function isDeepSpaceStage(mode: ViewMode): mode is DeepSpaceStage {
  return (
    mode === 'pulsar' ||
    mode === 'neutron-star' ||
    mode === 'stephenson-218' ||
    mode === 'ton618'
  );
}
