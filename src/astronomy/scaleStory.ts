export interface ScaleStoryMilestone {
  id: string;
  uMin: number;
  uMax: number;
  title: string;
  scaleLabel: string;
  comparison: string;
  lightTime: string;
}

/**
 * Scale-of-the-Universe editorial storytelling milestones aligned with
 * `COSMIC_LADDER_SEGMENTS` across u in [0, 1].
 */
export const SCALE_STORY_MILESTONES: readonly ScaleStoryMilestone[] = [
  {
    id: 'earth-orbit',
    uMin: 0.0,
    uMax: 0.04,
    title: 'Low & Cislunar Earth Space',
    scaleLabel: '12,742 km – 384,400 km',
    comparison: 'The Moon sits 30 Earth diameters away — every other planet could fit side-by-side inside that gap.',
    lightTime: '1.28 light-seconds to Moon',
  },
  {
    id: 'inner-rocky',
    uMin: 0.04,
    uMax: 0.11,
    title: 'Inner Terrestrial System',
    scaleLabel: '0.39 – 1.52 AU',
    comparison: 'Four silicate worlds forged inside the solar frost line, swept by 400 km/s solar wind.',
    lightTime: '8.3 light-minutes Sun to Earth',
  },
  {
    id: 'asteroid-belt',
    uMin: 0.11,
    uMax: 0.155,
    title: 'Main Asteroid Belt',
    scaleLabel: '2.1 – 3.3 AU',
    comparison: 'Despite millions of rocky bodies like Ceres, Vesta, Eros, and Bennu, their combined mass is just 3% of the Moon.',
    lightTime: '22 light-minutes from Sun',
  },
  {
    id: 'gas-giants',
    uMin: 0.155,
    uMax: 0.20,
    title: 'Outer Giant Planets',
    scaleLabel: '5.2 – 30.1 AU',
    comparison: 'Jupiter and Saturn hold over 92% of all non-solar planetary mass, steering comets across the ecliptic.',
    lightTime: '4.1 light-hours to Neptune',
  },
  {
    id: 'heliosphere',
    uMin: 0.20,
    uMax: 0.245,
    title: 'Kuiper Belt & Heliopause',
    scaleLabel: '30 – 165 AU',
    comparison: 'Voyager 1 crossed the heliopause at 121 AU in 2012 — our farthest human-made probe in interstellar space.',
    lightTime: '23 light-hours to Voyager 1',
  },
  {
    id: 'oort-interstellar',
    uMin: 0.245,
    uMax: 0.29,
    title: 'Crossing to the Nearest Stars',
    scaleLabel: '1.5 – 6 light-years',
    comparison: 'Proxima Centauri is 268,770 AU away; at Voyager 1 speed, the crossing would take over 73,000 years.',
    lightTime: '4.24 light-years',
  },
  {
    id: 'local-neighborhood',
    uMin: 0.29,
    uMax: 0.35,
    title: 'Solar Stellar Neighborhood',
    scaleLabel: '6 – 45 light-years',
    comparison: 'Sirius, Epsilon Eridani, and the seven Earth-sized worlds of TRAPPIST-1 share our pocket of the Local Bubble.',
    lightTime: '8.6 – 40 light-years',
  },
  {
    id: 'orion-spur',
    uMin: 0.35,
    uMax: 0.40,
    title: 'Orion–Cygnus Local Spur',
    scaleLabel: '45 – 850 light-years',
    comparison: 'Supergiants like Betelgeuse and Rigel burn through their nuclear fuel hundreds of times faster than the Sun.',
    lightTime: '548 – 863 light-years',
  },
  {
    id: 'mw-inner',
    uMin: 0.40,
    uMax: 0.48,
    title: 'Entering the Galactic Disk',
    scaleLabel: '17 – 55 kly',
    comparison: 'The Sun orbits Sagittarius A* at 230 km/s, completing one galactic year roughly every 225 million years.',
    lightTime: '26,670 ly to Galactic Center',
  },
  {
    id: 'mw-full',
    uMin: 0.48,
    uMax: 0.57,
    title: 'Milky Way Barred Spiral',
    scaleLabel: '105,700 light-years across',
    comparison: 'Between 100 and 400 billion stars trace four logarithmic spiral arms around a 27-degree central stellar bar.',
    lightTime: '105 kyr end-to-end',
  },
  {
    id: 'mw-halo',
    uMin: 0.57,
    uMax: 0.65,
    title: 'Galactic Halo & Satellites',
    scaleLabel: '130 – 270 kly',
    comparison: 'Ancient globular clusters and the Magellanic Clouds orbit inside an invisible dark-matter halo.',
    lightTime: '163 – 200 kyr to Magellanic Clouds',
  },
  {
    id: 'local-group',
    uMin: 0.65,
    uMax: 0.78,
    title: 'The Local Group',
    scaleLabel: '3 – 10 million light-years',
    comparison: 'Andromeda (M31) approaches the Milky Way at 110 km/s — the two spirals are bound to merge in ~4.5 billion years.',
    lightTime: '2.54 Myr to Andromeda',
  },
  {
    id: 'laniakea',
    uMin: 0.78,
    uMax: 0.90,
    title: 'Laniakea Supercluster',
    scaleLabel: '520 million light-years',
    comparison: 'Over 100,000 galaxies flow along gravitational watersheds toward the Great Attractor and Shapley Concentration.',
    lightTime: '520 Myr across Laniakea',
  },
  {
    id: 'cosmic-web',
    uMin: 0.90,
    uMax: 0.965,
    title: 'Filaments & Cosmic Voids',
    scaleLabel: '1 – 15 billion light-years',
    comparison: 'Immense voids like Boötes span 330 Mly across, bordered by galaxy walls such as Sloan and Hercules–Corona Borealis.',
    lightTime: 'Billions of years of lookback',
  },
  {
    id: 'observable-universe',
    uMin: 0.965,
    uMax: 1.01,
    title: 'Observable Universe & CMB Horizon',
    scaleLabel: '90.44 Gly CMB · 93.0 Gly horizon',
    comparison: 'Flat ΛCDM places the z = 1089.8 CMB shell at 45.22 Gly comoving radius (13.79 Gyr lookback) inside the 46.5 Gly particle horizon.',
    lightTime: '13.79 Gyr lookback to CMB',
  },
];

export function getScaleStoryForLogU(u: number): ScaleStoryMilestone {
  const clamped = Math.max(0, Math.min(1, u));
  for (let i = 0; i < SCALE_STORY_MILESTONES.length; i++) {
    const m = SCALE_STORY_MILESTONES[i];
    if (clamped >= m.uMin && clamped < m.uMax) {
      return m;
    }
  }
  return SCALE_STORY_MILESTONES[SCALE_STORY_MILESTONES.length - 1];
}
