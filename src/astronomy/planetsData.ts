export type PlanetId =
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune';

export type MoonId =
  | 'moon'
  | 'phobos'
  | 'deimos'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'callisto'
  | 'enceladus'
  | 'titan'
  | 'titania'
  | 'triton';

export type SpacecraftId = 'iss' | 'hubble' | 'jwst' | 'parker' | 'juno' | 'cassini' | 'voyager1';

export type RegionId =
  | 'asteroid-belt'
  | 'kuiper-belt'
  | 'sagittarius-a'
  | 'solar-galactic'
  | 'ton618';

export type CometId = 'comet';

export type ExoticBodyId = 'pulsar' | 'neutron-star' | 'stephenson-218';

export type CelestialBodyId =
  | 'sun'
  | PlanetId
  | MoonId
  | SpacecraftId
  | RegionId
  | CometId
  | ExoticBodyId;

export interface OrbitalElementsJ2000 {
  a: number;
  aDot: number;
  e: number;
  eDot: number;
  i: number;
  iDot: number;
  L: number;
  LDot: number;
  varpi: number;
  varpiDot: number;
  Omega: number;
  OmegaDot: number;
  b?: number;
  c?: number;
  s?: number;
  f?: number;
}

export interface MoonSpec {
  id: MoonId;
  parentId: PlanetId;
  name: string;
  classification: string;
  diameterKm: number;
  distanceFromParentKm: number;
  radiusRatio: number;
  orbitRadiusMult: number;
  orbitalPeriodDays: number;
  inclinationDeg: number;
  tidalHeatingGW?: number;
  color: string;
  summary: string;
  highlights: string[];
}

export interface SpacecraftSpec {
  id: SpacecraftId;
  name: string;
  operator: string;
  classification: string;
  parentId: PlanetId | 'sun';
  diameterMeters: number;
  distanceLabel: string;
  orbitalPeriodLabel: string;
  velocityKmS: number;
  accentColor: string;
  summary: string;
  highlights: string[];
}

export interface RegionSpec {
  id: RegionId;
  name: string;
  classification: string;
  sizeLabel: string;
  distanceLabel: string;
  periodLabel: string;
  accentColor: string;
  summary: string;
  highlights: string[];
}

export interface CometSpec {
  id: CometId;
  name: string;
  classification: string;
  speculative?: boolean;
  disclosureLabel?: string;
  nucleusDiameterKm: number;
  perihelionAU: number;
  aphelionAU: number;
  orbitalPeriodDays: number;
  orbitalPeriodYears: number;
  eccentricity: number;
  inclinationDeg: number;
  accentColor: string;
  sceneRadius: number;
  summary: string;
  highlights: string[];
  elements: OrbitalElementsJ2000;
}

export interface CelestialBodyData {
  id: 'sun' | PlanetId;
  name: string;
  classification: string;
  diameterKm: number;
  earthRadii: number;
  distanceAU: number;
  distanceMillionKm: number;
  orbitalPeriodDays: number;
  orbitalPeriodYears: number;
  rotationPeriodHours: number;
  axialTiltDeg: number;
  eccentricity: number;
  inclinationDeg: number;
  moonsCount: number;
  meanTempC: number;
  gravityMs2: number;
  massEarth: number;
  bondAlbedo: number;
  accentColor: string;
  summary: string;
  highlights: string[];
  sceneRadius: number;
  moons: MoonSpec[];
  elements?: OrbitalElementsJ2000;
}

export const MOONS_BY_ID: Record<MoonId, MoonSpec> = {
  moon: {
    id: 'moon',
    parentId: 'earth',
    name: 'Moon (Luna)',
    classification: 'Terrestrial Natural Satellite',
    diameterKm: 3474,
    distanceFromParentKm: 384_400,
    radiusRatio: 0.27,
    orbitRadiusMult: 2.35,
    orbitalPeriodDays: 27.32,
    inclinationDeg: 5.14,
    tidalHeatingGW: 2.1,
    color: '#CBD5E1',
    summary:
      'Earth’s tidally locked companion, driving ocean tides and stabilizing Earth’s 23.44° axial obliquity.',
    highlights: [
      'Receding from Earth by ~3.8 cm every year due to tidal angular momentum transfer.',
      'Near-side basaltic maria formed from ancient impact-triggered flood volcanism.',
    ],
  },
  phobos: {
    id: 'phobos',
    parentId: 'mars',
    name: 'Phobos',
    classification: 'Martian Inner Moon',
    diameterKm: 22.5,
    distanceFromParentKm: 9_376,
    radiusRatio: 0.14,
    orbitRadiusMult: 1.75,
    orbitalPeriodDays: 0.32,
    inclinationDeg: 1.1,
    color: '#A8A29E',
    summary:
      'Orbits Mars faster than Mars rotates, rising in the west and setting in the east twice each Martian day.',
    highlights: [
      'Orbits only 6,000 km above the Martian surface—closest moon to its host planet.',
      'Dominated by the 9 km Stickney crater across its irregular carbonaceous surface.',
    ],
  },
  deimos: {
    id: 'deimos',
    parentId: 'mars',
    name: 'Deimos',
    classification: 'Martian Outer Moon',
    diameterKm: 12.4,
    distanceFromParentKm: 23_463,
    radiusRatio: 0.11,
    orbitRadiusMult: 2.35,
    orbitalPeriodDays: 1.26,
    inclinationDeg: 1.8,
    color: '#78716C',
    summary:
      'The smaller, smoother outer moon of Mars, blanketed by a thick regolith layer that softens smaller craters.',
    highlights: [
      'Completes one orbit in 30.3 hours, gradually spiraling outward away from Mars.',
      'Low surface gravity (~0.003 m/s²) means escape velocity is only ~20 km/h.',
    ],
  },
  io: {
    id: 'io',
    parentId: 'jupiter',
    name: 'Io',
    classification: 'Galilean Volcanic Moon',
    diameterKm: 3643,
    distanceFromParentKm: 421_700,
    radiusRatio: 0.11,
    orbitRadiusMult: 1.65,
    orbitalPeriodDays: 1.77,
    inclinationDeg: 0.05,
    tidalHeatingGW: 100_000,
    color: '#FACC15',
    summary:
      'The most geologically active world in the Solar System, flexed by Laplace tidal resonance with Europa and Ganymede.',
    highlights: [
      'Over 400 active silicate and sulfur volcanoes reshape its crust continuously.',
      'Tidal heating dissipates ~100 trillion watts within Io’s rocky interior.',
    ],
  },
  europa: {
    id: 'europa',
    parentId: 'jupiter',
    name: 'Europa',
    classification: 'Galilean Ocean Moon',
    diameterKm: 3121,
    distanceFromParentKm: 671_034,
    radiusRatio: 0.095,
    orbitRadiusMult: 2.05,
    orbitalPeriodDays: 3.55,
    inclinationDeg: 0.47,
    tidalHeatingGW: 8_200,
    color: '#E2E8F0',
    summary:
      'Beneath a fractured water-ice shell lies a global salty subsurface ocean holding roughly twice the liquid water of Earth’s oceans.',
    highlights: [
      'One of the smoothest solid surfaces in the Solar System due to active ice tectonics.',
      'Primary astrobiology target explored by NASA’s Europa Clipper mission.',
    ],
  },
  ganymede: {
    id: 'ganymede',
    parentId: 'jupiter',
    name: 'Ganymede',
    classification: 'Galilean Moon',
    diameterKm: 5268,
    distanceFromParentKm: 1_070_412,
    radiusRatio: 0.14,
    orbitRadiusMult: 2.55,
    orbitalPeriodDays: 7.15,
    inclinationDeg: 0.2,
    tidalHeatingGW: 480,
    color: '#94A3B8',
    summary:
      'The largest moon in the Solar System—larger than Mercury—and the only known satellite generating its own intrinsic magnetosphere.',
    highlights: [
      'Locks into a 1:2:4 orbital resonance with Europa and Io.',
      'Contains a layered iron-rich core, silicate mantle, and deep subterranean ocean.',
    ],
  },
  callisto: {
    id: 'callisto',
    parentId: 'jupiter',
    name: 'Callisto',
    classification: 'Galilean Moon',
    diameterKm: 4820,
    distanceFromParentKm: 1_882_709,
    radiusRatio: 0.125,
    orbitRadiusMult: 3.15,
    orbitalPeriodDays: 16.69,
    inclinationDeg: 0.19,
    color: '#64748B',
    summary:
      'An ancient, heavily cratered ice-rock world outside Jupiter’s primary radiation belts.',
    highlights: [
      'Hosts the 3,800 km wide Valhalla multi-ring impact basin.',
      'Preserves one of the oldest unmodified surface records in the Solar System.',
    ],
  },
  enceladus: {
    id: 'enceladus',
    parentId: 'saturn',
    name: 'Enceladus',
    classification: 'Saturnian Cryovolcanic Moon',
    diameterKm: 504,
    distanceFromParentKm: 237_948,
    radiusRatio: 0.08,
    orbitRadiusMult: 2.55,
    orbitalPeriodDays: 1.37,
    inclinationDeg: 0.02,
    tidalHeatingGW: 15.8,
    color: '#F8FAFC',
    summary:
      'A brilliant icy moon venting towering water-vapor plumes from south polar fractures, replenishing Saturn’s diffuse E ring.',
    highlights: [
      'Reflects nearly 100% of incident sunlight, making it one of the brightest bodies known.',
      'Cassini detected molecular hydrogen and organic compounds in its subsurface ocean plumes.',
    ],
  },
  titan: {
    id: 'titan',
    parentId: 'saturn',
    name: 'Titan',
    classification: 'Saturnian Moon',
    diameterKm: 5149,
    distanceFromParentKm: 1_221_870,
    radiusRatio: 0.16,
    orbitRadiusMult: 3.35,
    orbitalPeriodDays: 15.95,
    inclinationDeg: 0.35,
    tidalHeatingGW: 340,
    color: '#F59E0B',
    summary:
      'The only moon with a dense nitrogen-methane atmosphere and active surface hydrology of liquid methane and ethane seas.',
    highlights: [
      'Surface atmospheric pressure is 1.45× Earth’s despite being smaller than Mars.',
      'Kraken Mare spans over 400,000 km² across Titan’s northern polar basin.',
    ],
  },
  titania: {
    id: 'titania',
    parentId: 'uranus',
    name: 'Titania',
    classification: 'Uranian Major Moon',
    diameterKm: 1577,
    distanceFromParentKm: 435_910,
    radiusRatio: 0.11,
    orbitRadiusMult: 2.35,
    orbitalPeriodDays: 8.71,
    inclinationDeg: 0.34,
    color: '#BAE6FD',
    summary:
      'The largest moon of Uranus, scarred by the 1,500 km Messina Chasmata fault canyon.',
    highlights: [
      'Orbits inside Uranus’s 97.77°-tilted equatorial plane.',
      'Composed of nearly equal parts water ice and rocky silicate material.',
    ],
  },
  triton: {
    id: 'triton',
    parentId: 'neptune',
    name: 'Triton',
    classification: 'Retrograde Kuiper-Captured Moon',
    diameterKm: 2706,
    distanceFromParentKm: 354_759,
    radiusRatio: 0.13,
    orbitRadiusMult: 2.35,
    orbitalPeriodDays: -5.88,
    inclinationDeg: 156.8,
    tidalHeatingGW: 120,
    color: '#DBEAFE',
    summary:
      'Neptune’s largest moon orbits backwards relative to Neptune’s spin, pointing to early gravitational capture from the Kuiper Belt.',
    highlights: [
      'Active nitrogen-ice geysers erupt up to 8 km into its tenuous atmosphere.',
      'Distinctive "cantaloupe terrain" covers much of its western hemisphere.',
    ],
  },
};

export const SPACECRAFT_BY_ID: Record<SpacecraftId, SpacecraftSpec> = {
  iss: {
    id: 'iss',
    name: 'ISS',
    operator: 'NASA / Roscosmos / ESA / JAXA / CSA',
    classification: 'Low-Earth-Orbit Space Station',
    parentId: 'earth',
    diameterMeters: 109,
    distanceLabel: '408 km altitude (LEO)',
    orbitalPeriodLabel: '92.9 minutes',
    velocityKmS: 7.66,
    accentColor: '#38BDF8',
    summary:
      'A modular orbital research laboratory circling Earth 15.5 times per day at 51.6° inclination.',
    highlights: [
      'Pressurized habitable volume spans ~916 m³ across solar-powered truss arrays.',
      'Continuously crewed in low Earth orbit since November 2000.',
    ],
  },
  jwst: {
    id: 'jwst',
    name: 'James Webb (JWST)',
    operator: 'NASA / ESA / CSA',
    classification: 'Infrared Space Observatory (Sun-Earth L2)',
    parentId: 'earth',
    diameterMeters: 21.2,
    distanceLabel: '1.50M km outward (Sun–Earth L2)',
    orbitalPeriodLabel: '365.25 days (L2 halo)',
    velocityKmS: 30.1,
    accentColor: '#FACC15',
    summary:
      'Positioned at the Sun-Earth L2 Lagrange point, shielded from solar heat by a 5-layer Kapton sunshield to image the early universe.',
    highlights: [
      '6.5-meter segmented gold-coated beryllium primary mirror.',
      'Co-orbits the Sun with Earth while staying aligned beyond Earth’s nightside.',
    ],
  },
  juno: {
    id: 'juno',
    name: 'Juno',
    operator: 'NASA JPL',
    classification: 'Jovian Polar Orbiter',
    parentId: 'jupiter',
    diameterMeters: 20,
    distanceLabel: '4,200 – 8,100,000 km (polar)',
    orbitalPeriodLabel: '33 days (perijove)',
    velocityKmS: 57.9,
    accentColor: '#FB923C',
    summary:
      'Powered by three massive solar wings, Juno dives over Jupiter’s poles to map its deep magnetic field, auroras, and interior structure.',
    highlights: [
      'First solar-powered spacecraft operating as far out as 5.2 AU.',
      'Reaches ~58 km/s during close polar perijove passes.',
    ],
  },
  hubble: {
    id: 'hubble',
    name: 'Hubble Telescope',
    operator: 'NASA / ESA',
    classification: 'Optical / UV Space Observatory (LEO)',
    parentId: 'earth',
    diameterMeters: 13.2,
    distanceLabel: '535 km altitude',
    orbitalPeriodLabel: '95.4 min',
    velocityKmS: 7.59,
    accentColor: '#38BDF8',
    summary:
      'Orbiting above Earth’s atmosphere since 1990, Hubble’s 2.4 m mirror has captured over 1.6 million observations from planetary storms to the Hubble Ultra Deep Field.',
    highlights: [
      'Pinned down the expansion rate of the universe and supermassive black holes.',
      'Serviced five times by Space Shuttle crews in low Earth orbit.',
    ],
  },
  parker: {
    id: 'parker',
    name: 'Parker Solar Probe',
    operator: 'NASA / JHUAPL',
    classification: 'Heliophysics Inner-Corona Probe',
    parentId: 'sun',
    diameterMeters: 3.0,
    distanceLabel: '0.046 AU perihelion (~6.9M km)',
    orbitalPeriodLabel: '88 days (resonant)',
    velocityKmS: 191.0,
    accentColor: '#F59E0B',
    summary:
      'Shielded by an 11.4 cm carbon-composite heat shield, Parker dips directly through the Sun’s corona as the fastest human-made object in history.',
    highlights: [
      'First spacecraft to cross the Alfvén critical surface and touch the solar corona.',
      'Reaches ~692,000 km/h (~192 km/s) at closest solar perihelion.',
    ],
  },
  cassini: {
    id: 'cassini',
    name: 'Cassini–Huygens',
    operator: 'NASA / ESA / ASI',
    classification: 'Saturn System Orbiter (1997–2017)',
    parentId: 'saturn',
    diameterMeters: 6.7,
    distanceLabel: 'Saturn polar ring-grazing orbit',
    orbitalPeriodLabel: '6.5 days (Grand Finale)',
    velocityKmS: 34.0,
    accentColor: '#EAB308',
    summary:
      'Orbited Saturn for 13 years, discovering Enceladus’s subsurface hydrothermal plumes, mapping Titan’s methane seas, and deploying the ESA Huygens lander.',
    highlights: [
      'Executed 22 Grand Finale dives inside the gap between Saturn and its D ring.',
      'Collected the high-resolution mosaics powering modern Saturn maps.',
    ],
  },
  voyager1: {
    id: 'voyager1',
    name: 'Voyager 1',
    operator: 'NASA JPL',
    classification: 'Interstellar Probe (Heliopause)',
    parentId: 'sun',
    diameterMeters: 3.7,
    distanceLabel: '~166 AU at 2025 (+3.57 AU/yr; visual range 10–749 AU)',
    orbitalPeriodLabel: 'Hyperbolic escape',
    velocityKmS: 16.9,
    accentColor: '#A78BFA',
    summary:
      'Launched in 1977, Voyager 1 is humanity’s farthest spacecraft—operating in interstellar space beyond the Sun’s heliopause.',
    highlights: [
      'Carries the Golden Record audio-visual time capsule.',
      'One-way radio signal travel time to Earth exceeds 22 hours.',
    ],
  },
};

export const REGIONS_BY_ID: Record<RegionId, RegionSpec> = {
  'asteroid-belt': {
    id: 'asteroid-belt',
    name: 'Main Asteroid Belt',
    classification: 'Circumstellar Debris Torus',
    sizeLabel: '2.15 – 3.30 AU wide',
    distanceLabel: '2.70 AU mean (Mars–Jupiter)',
    periodLabel: '3.2 – 6.0 Earth yr',
    accentColor: '#94A3B8',
    summary:
      'A dense torus of primordial silicate and carbonaceous asteroids sculpted by Jupiter’s Kirkwood orbital resonances between Mars and Jupiter.',
    highlights: [
      'Home to dwarf planet Ceres (~939 km), Vesta, Pallas, and Hygiea.',
      'Total mass is roughly 3% that of Earth’s Moon, spread across millions of bodies.',
    ],
  },
  'kuiper-belt': {
    id: 'kuiper-belt',
    name: 'Kuiper Belt',
    classification: 'Trans-Neptunian Icy Belt',
    sizeLabel: '30 – 50 AU radial span',
    distanceLabel: '38.0 AU mean',
    periodLabel: '165 – 350+ Earth yr',
    accentColor: '#60A5FA',
    summary:
      'A vast outer disc of frozen volatiles (methane, ammonia, water ice) extending beyond Neptune’s orbit, including Pluto, Eris, Haumea, and Makemake.',
    highlights: [
      'Primary source of short-period comets entering the inner Solar System.',
      'Preserves unaltered planetesimals from the Solar System’s formation 4.6 billion years ago.',
    ],
  },
  'sagittarius-a': {
    id: 'sagittarius-a',
    name: 'Sagittarius A*',
    classification: 'Supermassive Black Hole (Galactic Core)',
    sizeLabel: '~4.3 million M☉',
    distanceLabel: '26,670 ly from Sun',
    periodLabel: 'Galactic Center Anchor',
    accentColor: '#F59E0B',
    summary:
      'The gravitational anchor at the heart of the Milky Way’s central stellar bar, imaged by the Event Horizon Telescope.',
    highlights: [
      'Sits 26,670 light-years (8.178 kpc) from our Solar System.',
      'Our entire Solar System orbits this center at ~230 km/s (~828,000 km/h).',
    ],
  },
  'solar-galactic': {
    id: 'solar-galactic',
    name: 'Solar System (Orion Spur)',
    classification: 'Local Galactic Trajectory',
    sizeLabel: '~100 AU Heliosphere',
    distanceLabel: '26,670 ly from Sgr A*',
    periodLabel: '~225–230 Myr Galactic Yr',
    accentColor: '#38BDF8',
    summary:
      'Nestled along the inner edge of the Orion–Cygnus Spur, our Solar System races around the Milky Way at 230 km/s with its ecliptic tilted 60.2° to the galactic plane.',
    highlights: [
      'Moves toward the Solar Apex in Hercules (near Vega), causing planets to trace helical paths through space.',
      'Oscillates ±200 ly across the galactic midplane roughly every 64 million years.',
    ],
  },
  ton618: {
    id: 'ton618',
    name: 'TON 618',
    classification: 'Hyperluminous Quasar · Ultramassive Black Hole',
    sizeLabel: 'Single-epoch virial estimate (factor-of-several uncertainty)',
    distanceLabel: '10.4B ly (z = 2.219 · Canes Venatici)',
    periodLabel: '1.4 × 10⁴¹ W (~140 Trillion Suns)',
    accentColor: '#F43F5E',
    summary:
      'One of the most massive black hole candidates known—its ~66 billion M☉ figure is a single-epoch virial estimate (factor-of-several uncertainty, Shemmer et al. 2004)—powering a hyperluminous Lyman-alpha quasar.',
    highlights: [
      'Estimated event horizon diameter spans ~2,600 AU (~390B km) assuming the ~66B M☉ single-epoch virial estimate (factor-of-several uncertainty).',
      'Relativistic Doppler beaming brightens the approaching blue-white plasma limb over the redshifted receding side.',
      'General-relativistic spacetime curvature bends far-side disk light into glowing Einstein arches above and below the shadow.',
    ],
  },
};

export const CELESTIAL_BODIES: Record<'sun' | PlanetId, CelestialBodyData> = {
  sun: {
    id: 'sun',
    name: 'Sun',
    classification: 'G2V Yellow Dwarf Star',
    diameterKm: 1392700,
    earthRadii: 109.2,
    distanceAU: 0,
    distanceMillionKm: 0,
    orbitalPeriodDays: 0,
    orbitalPeriodYears: 0,
    rotationPeriodHours: 609.12,
    axialTiltDeg: 7.25,
    eccentricity: 0,
    inclinationDeg: 0,
    moonsCount: 0,
    meanTempC: 5505,
    gravityMs2: 274.0,
    massEarth: 332_946,
    bondAlbedo: 0.0,
    accentColor: '#F59E0B',
    summary:
      'The gravitational and radiative anchor of the Solar System, containing 99.86% of its total mass and fusing roughly 600 million metric tons of hydrogen into helium every second.',
    highlights: [
      'Photosphere temperature averages 5,505 °C while the outer corona exceeds 1,000,000 °C.',
      'Orbits the Milky Way center at ~230 km/s, completing one Galactic Year every ~225 million years.',
      'Light takes 8 minutes 20 seconds to travel 1.00 AU from the Sun to Earth.',
    ],
    sceneRadius: 4.95,
    moons: [],
  },
  mercury: {
    id: 'mercury',
    name: 'Mercury',
    classification: 'Terrestrial Planet',
    diameterKm: 4879,
    earthRadii: 0.383,
    distanceAU: 0.387,
    distanceMillionKm: 57.9,
    orbitalPeriodDays: 87.97,
    orbitalPeriodYears: 0.241,
    rotationPeriodHours: 1407.6,
    axialTiltDeg: 0.03,
    eccentricity: 0.2056,
    inclinationDeg: 7.0,
    moonsCount: 0,
    meanTempC: 167,
    gravityMs2: 3.7,
    massEarth: 0.0553,
    bondAlbedo: 0.088,
    accentColor: '#94A3B8',
    summary:
      'The smallest and innermost planet, locked in a 3:2 spin-orbit resonance along the most eccentric and inclined orbit of all eight major planets.',
    highlights: [
      'Orbits the Sun at an average speed of 47.36 km/s, fastest of any planet.',
      'Extreme diurnal thermal swings range from -180 °C at night to 430 °C at perihelion noon.',
      'Possesses an oversized iron core spanning roughly 85% of the planetary radius.',
    ],
    sceneRadius: 0.52,
    moons: [],
    elements: {
      a: 0.38709843,
      aDot: 0.0,
      e: 0.20563661,
      eDot: 0.00002123,
      i: 7.00559432,
      iDot: -0.00590158,
      L: 252.25166724,
      LDot: 149472.67486623,
      varpi: 77.45771895,
      varpiDot: 0.15940013,
      Omega: 48.33961819,
      OmegaDot: -0.12214182,
    },
  },
  venus: {
    id: 'venus',
    name: 'Venus',
    classification: 'Terrestrial Planet',
    diameterKm: 12104,
    earthRadii: 0.949,
    distanceAU: 0.723,
    distanceMillionKm: 108.2,
    orbitalPeriodDays: 224.7,
    orbitalPeriodYears: 0.615,
    rotationPeriodHours: -5832.5,
    axialTiltDeg: 177.36,
    eccentricity: 0.0068,
    inclinationDeg: 3.39,
    moonsCount: 0,
    meanTempC: 464,
    gravityMs2: 8.87,
    massEarth: 0.815,
    bondAlbedo: 0.77,
    accentColor: '#FBBF24',
    summary:
      'Shrouded beneath dense sulfuric acid clouds and a runaway CO2 greenhouse atmosphere, Venus rotates slowly backwards on the most circular orbit in the Solar System.',
    highlights: [
      'Surface atmospheric pressure is 92 times Earth’s, equivalent to 900 meters underwater.',
      'A sidereal day (243 Earth days) lasts longer than a Venusian year (224.7 Earth days).',
      'Upper cloud decks super-rotate around the globe in just 4 Earth days.',
    ],
    sceneRadius: 0.84,
    moons: [],
    elements: {
      a: 0.72332102,
      aDot: -0.00000026,
      e: 0.00676399,
      eDot: -0.00005107,
      i: 3.39777545,
      iDot: 0.00043494,
      L: 181.9797085,
      LDot: 58517.8156026,
      varpi: 131.76755713,
      varpiDot: 0.05679648,
      Omega: 76.67261496,
      OmegaDot: -0.27274174,
    },
  },
  earth: {
    id: 'earth',
    name: 'Earth',
    classification: 'Terrestrial Planet',
    diameterKm: 12742,
    earthRadii: 1.0,
    distanceAU: 1.0,
    distanceMillionKm: 149.6,
    orbitalPeriodDays: 365.25,
    orbitalPeriodYears: 1.0,
    rotationPeriodHours: 23.93,
    axialTiltDeg: 23.44,
    eccentricity: 0.0167,
    inclinationDeg: 0.0,
    moonsCount: 1,
    meanTempC: 15,
    gravityMs2: 9.81,
    massEarth: 1.0,
    bondAlbedo: 0.306,
    accentColor: '#38BDF8',
    summary:
      'Our home ocean world and the reference standard for Astronomical Units (1.00 AU), stabilized by a large Moon and shielded by a dipolar magnetosphere.',
    highlights: [
      '71% of the crust is covered by liquid water oceans supporting plate tectonics.',
      'A 23.44° axial obliquity drives seasonal insolation cycles across hemispheres.',
      'Orbited by the ISS in low Earth orbit and JWST outward at the Sun–Earth L2 point.',
    ],
    sceneRadius: 0.92,
    moons: [MOONS_BY_ID.moon],
    elements: {
      a: 1.00000018,
      aDot: -0.00000003,
      e: 0.01673163,
      eDot: -0.00003661,
      i: -0.00054346,
      iDot: -0.01337178,
      L: 100.46691572,
      LDot: 35999.37306329,
      varpi: 102.93005885,
      varpiDot: 0.3179526,
      Omega: -5.11260389,
      OmegaDot: -0.24123856,
    },
  },
  mars: {
    id: 'mars',
    name: 'Mars',
    classification: 'Terrestrial Planet',
    diameterKm: 6779,
    earthRadii: 0.532,
    distanceAU: 1.524,
    distanceMillionKm: 227.9,
    orbitalPeriodDays: 686.98,
    orbitalPeriodYears: 1.881,
    rotationPeriodHours: 24.62,
    axialTiltDeg: 25.19,
    eccentricity: 0.0934,
    inclinationDeg: 1.85,
    moonsCount: 2,
    meanTempC: -65,
    gravityMs2: 3.72,
    massEarth: 0.107,
    bondAlbedo: 0.25,
    accentColor: '#F97316',
    summary:
      'A cold desert world colored by iron-oxide regolith, hosting the Solar System’s tallest shield volcano (Olympus Mons) and deepest canyon system (Valles Marineris).',
    highlights: [
      'A Martian sol lasts 24 hours 39 minutes, remarkably close to an Earth day.',
      'High orbital eccentricity (0.093) causes a 42.6 million km difference between perihelion and aphelion.',
      'Orbited by two small captured-asteroid moons: Phobos and Deimos.',
    ],
    sceneRadius: 0.66,
    moons: [MOONS_BY_ID.phobos, MOONS_BY_ID.deimos],
    elements: {
      a: 1.52371243,
      aDot: 0.00000097,
      e: 0.09336511,
      eDot: 0.00009149,
      i: 1.85181869,
      iDot: -0.00724757,
      L: -4.56813164,
      LDot: 19140.29934243,
      varpi: -23.91744784,
      varpiDot: 0.45223625,
      Omega: 49.71320984,
      OmegaDot: -0.26852431,
    },
  },
  jupiter: {
    id: 'jupiter',
    name: 'Jupiter',
    classification: 'Gas Giant',
    diameterKm: 139820,
    earthRadii: 10.97,
    distanceAU: 5.204,
    distanceMillionKm: 778.5,
    orbitalPeriodDays: 4332.59,
    orbitalPeriodYears: 11.862,
    rotationPeriodHours: 9.93,
    axialTiltDeg: 3.13,
    eccentricity: 0.0489,
    inclinationDeg: 1.3,
    moonsCount: 95,
    meanTempC: -110,
    gravityMs2: 24.79,
    massEarth: 317.83,
    bondAlbedo: 0.503,
    accentColor: '#FB923C',
    summary:
      'The most massive planet in the Solar System—more than twice as massive as all other planets combined—sculpting the Main Asteroid Belt through orbital resonances.',
    highlights: [
      'Spins faster than any other planet, completing a rotation in just 9 hours 55 minutes.',
      'The Great Red Spot is a persistent anticyclonic storm wider than Earth.',
      'Four Galilean moons (Io, Europa, Ganymede, Callisto) and NASA’s Juno orbiter circle its cloud tops.',
    ],
    sceneRadius: 2.5,
    moons: [MOONS_BY_ID.io, MOONS_BY_ID.europa, MOONS_BY_ID.ganymede, MOONS_BY_ID.callisto],
    elements: {
      a: 5.20248019,
      aDot: -0.00002864,
      e: 0.0485359,
      eDot: 0.00018026,
      i: 1.29861416,
      iDot: -0.00322699,
      L: 34.33479152,
      LDot: 3034.90371757,
      varpi: 14.27495244,
      varpiDot: 0.18199196,
      Omega: 100.29282654,
      OmegaDot: 0.13024619,
      b: -0.00012452,
      c: 0.0606406,
      s: -0.35635438,
      f: 38.35125,
    },
  },
  saturn: {
    id: 'saturn',
    name: 'Saturn',
    classification: 'Gas Giant',
    diameterKm: 116460,
    earthRadii: 9.14,
    distanceAU: 9.582,
    distanceMillionKm: 1433.5,
    orbitalPeriodDays: 10759.22,
    orbitalPeriodYears: 29.457,
    rotationPeriodHours: 10.7,
    axialTiltDeg: 26.73,
    eccentricity: 0.0565,
    inclinationDeg: 2.49,
    moonsCount: 274, // IAU/MPC confirmed count as of March 2025
    meanTempC: -140,
    gravityMs2: 10.44,
    massEarth: 95.16,
    bondAlbedo: 0.342,
    accentColor: '#EAB308',
    summary:
      'Adorned by an expansive water-ice ring system spanning 282,000 km across yet averaging only tens of meters thick, Saturn has the lowest bulk density of any planet.',
    highlights: [
      'Mean density of 0.687 g/cm³ is lower than liquid water.',
      'A 26.73° axial tilt varies the apparent opening angle of its rings over a 29.5-year orbit.',
      'Titan, its largest moon, hosts a thick nitrogen atmosphere and liquid methane seas.',
    ],
    sceneRadius: 2.1,
    moons: [MOONS_BY_ID.enceladus, MOONS_BY_ID.titan],
    elements: {
      a: 9.54149883,
      aDot: -0.00003065,
      e: 0.05550825,
      eDot: -0.00032044,
      i: 2.49424102,
      iDot: 0.00451969,
      L: 50.07571329,
      LDot: 1222.11494724,
      varpi: 92.86136063,
      varpiDot: 0.54179478,
      Omega: 113.63998702,
      OmegaDot: -0.25015002,
      b: 0.00025899,
      c: -0.13434469,
      s: 0.87320147,
      f: 38.35125,
    },
  },
  uranus: {
    id: 'uranus',
    name: 'Uranus',
    classification: 'Ice Giant',
    diameterKm: 50724,
    earthRadii: 3.98,
    distanceAU: 19.201,
    distanceMillionKm: 2872.5,
    orbitalPeriodDays: 30688.5,
    orbitalPeriodYears: 84.021,
    rotationPeriodHours: -17.24,
    axialTiltDeg: 97.77,
    eccentricity: 0.0457,
    inclinationDeg: 0.77,
    moonsCount: 28,
    meanTempC: -195,
    gravityMs2: 8.69,
    massEarth: 14.54,
    bondAlbedo: 0.3,
    accentColor: '#22D3EE',
    summary:
      'An ice giant tipped nearly onto its side at 97.77°, causing its faint rings and poles to roll almost horizontally along its 84-year path around the Sun.',
    highlights: [
      'Extreme axial tilt produces 42-year-long polar summers and winters.',
      'Upper methane clouds absorb red wavelengths, lending its tranquil cyan-aquamarine hue.',
      'Reaches the coldest planetary atmospheric temperature recorded in the Solar System (-224 °C).',
    ],
    sceneRadius: 1.42,
    moons: [MOONS_BY_ID.titania],
    elements: {
      a: 19.18797948,
      aDot: -0.00020455,
      e: 0.0468574,
      eDot: -0.0000155,
      i: 0.77298127,
      iDot: -0.00180155,
      L: 314.20276625,
      LDot: 428.49512595,
      varpi: 172.43404441,
      varpiDot: 0.09266985,
      Omega: 73.96250215,
      OmegaDot: 0.05739699,
      b: 0.00058331,
      c: -0.97731848,
      s: 0.17689245,
      f: 7.67025,
    },
  },
  neptune: {
    id: 'neptune',
    name: 'Neptune',
    classification: 'Ice Giant',
    diameterKm: 49244,
    earthRadii: 3.86,
    distanceAU: 30.047,
    distanceMillionKm: 4495.1,
    orbitalPeriodDays: 60182,
    orbitalPeriodYears: 164.79,
    rotationPeriodHours: 16.11,
    axialTiltDeg: 28.32,
    eccentricity: 0.0113,
    inclinationDeg: 1.77,
    moonsCount: 16,
    meanTempC: -200,
    gravityMs2: 11.15,
    massEarth: 17.15,
    bondAlbedo: 0.29,
    accentColor: '#60A5FA',
    summary:
      'The outermost major planet, driven by internal heat that fuels supersonic equatorial winds exceeding 2,100 km/h across deep cobalt-blue cloud bands.',
    highlights: [
      'First planet discovered through mathematical prediction (1846) rather than empirical sky survey.',
      'Completed its first full orbit since discovery in July 2011.',
      'Largest moon Triton orbits backwards (retrograde), indicating capture from the Kuiper Belt.',
    ],
    sceneRadius: 1.38,
    moons: [MOONS_BY_ID.triton],
    elements: {
      a: 30.06952752,
      aDot: 0.00006447,
      e: 0.00895439,
      eDot: 0.00000818,
      i: 1.7700552,
      iDot: 0.000224,
      L: 304.22289287,
      LDot: 218.46515314,
      varpi: 46.68158724,
      varpiDot: 0.01009938,
      Omega: 131.78635853,
      OmegaDot: -0.00606302,
      b: -0.00041348,
      c: 0.68346318,
      s: -0.10162547,
      f: 7.67025,
    },
  },
};

export const BODY_ORDER: ('sun' | PlanetId)[] = [
  'sun',
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
];

export const PLANET_ORDER: PlanetId[] = [
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
];

export const COMETS_BY_ID: Record<CometId, CometSpec> = {
  comet: {
    id: 'comet',
    name: 'Comet Borealis (Fictional)',
    classification: 'Illustrative Periodic Comet · Illustrative — not observed',
    speculative: true,
    disclosureLabel: 'Illustrative — not observed',
    nucleusDiameterKm: 14,
    perihelionAU: 0.583,
    aphelionAU: 10.217,
    orbitalPeriodDays: 4583.85,
    orbitalPeriodYears: 12.55,
    eccentricity: 0.892,
    inclinationDeg: 19.5,
    accentColor: '#38BDF8',
    sceneRadius: 0.48,
    summary:
      'Illustrative — not observed. A fictional icy periodic comet on a steep, highly eccentric 12.5-year orbit diving inside Venus at perihelion before swinging back beyond Saturn, venting dual ion and dust tails as solar heating peaks.',
    highlights: [
      'Eccentricity e = 0.892 drives dramatic speed swings from ~3.1 km/s near aphelion to ~53.7 km/s at perihelion.',
      'Straight cyan plasma tail points directly anti-solar along the solar wind, while heavier golden dust curves behind orbital motion.',
      'Coma glow and tail span surge exponentially inside 3 AU as water ice and CO2 sublimate from the dark carbonaceous nucleus.',
    ],
    elements: {
      a: 5.4,
      aDot: 0,
      e: 0.892,
      eDot: 0,
      i: 19.5,
      iDot: 0,
      L: 221.985,
      LDot: 2868.549,
      varpi: 278.0,
      varpiDot: 0,
      Omega: 195.0,
      OmegaDot: 0,
    },
  },
};

export const COMET_ORDER: CometId[] = ['comet'];

export const SPACECRAFT_ORDER: SpacecraftId[] = ['iss', 'hubble', 'jwst', 'parker', 'juno', 'cassini', 'voyager1'];

export function isPlanetOrSun(id: CelestialBodyId): id is 'sun' | PlanetId {
  return id === 'sun' || (PLANET_ORDER as string[]).includes(id);
}

export function isMoonId(id: CelestialBodyId): id is MoonId {
  return id in MOONS_BY_ID;
}

export function isSpacecraftId(id: CelestialBodyId): id is SpacecraftId {
  return id in SPACECRAFT_BY_ID;
}

export function isRegionId(id: CelestialBodyId): id is RegionId {
  return id in REGIONS_BY_ID;
}

export function isCometId(id: CelestialBodyId): id is CometId {
  return id in COMETS_BY_ID;
}

export interface GalacticOrbitParams {
  /** Semi-major axis around Sagittarius A* in light-years */
  semiMajorAxisLy: number;
  /** Galactocentric orbital eccentricity [0, 1) */
  eccentricity: number;
  /** Orbital inclination to galactic midplane in degrees */
  inclinationDeg: number;
  /** Longitude of ascending node in degrees */
  ascendingNodeDeg: number;
  /** Argument of pericenter in degrees */
  argPericenterDeg: number;
  /** Mean anomaly at epoch t=0 in degrees */
  meanAnomaly0Deg: number;
  /** Galactic orbital period in millions of years */
  galacticPeriodMyr: number;
}

export interface LocalCompanionOrbitParams {
  name: string;
  classification: string;
  /** Physical semi-major axis in AU */
  semiMajorAxisAU: number;
  /** Scene visual orbital radius (in local object scene units) */
  sceneSemiMajorAxis: number;
  /** Binary orbital eccentricity */
  eccentricity: number;
  /** Local orbital inclination in degrees */
  inclinationDeg: number;
  /** Longitude of ascending node in degrees */
  ascendingNodeDeg: number;
  /** Argument of periapsis in degrees */
  argPeriapsisDeg: number;
  /** Mean anomaly at J2000 in degrees */
  meanAnomaly0Deg: number;
  /** Orbital period in Earth days */
  orbitalPeriodDays: number;
  /** Combined system mass in solar masses for vis-viva velocity */
  totalMassSolar: number;
  /** Visual radius of companion mesh */
  sceneRadius: number;
  accentColor: string;
}

export interface ExoticBodySpec {
  id: ExoticBodyId;
  name: string;
  designation: string;
  classification: string;
  /** J2000 Right Ascension in decimal hours */
  raHours: number;
  /** J2000 Declination in decimal degrees */
  decDeg: number;
  /** J2000 formatted RA/Dec display */
  j2000CoordsLabel: string;
  /** Galactic longitude l and latitude b display */
  galacticCoordsLabel: string;
  massSolar: number;
  physicalRadiusKm: number;
  schwarzschildRadiusKm: number;
  sizeLabel: string;
  distanceFromEarthLy: number;
  galactocentricDistanceLy: number;
  spinOrTempLabel: string;
  gravityOrLuminosityLabel: string;
  escapeVelocityLabel: string;
  accentColor: string;
  secondaryColor: string;
  summary: string;
  highlights: string[];
  galacticOrbit: GalacticOrbitParams;
  /** True only when an actual binary companion is observationally confirmed (e.g. Sco X-1 / V818 Sco). */
  hasConfirmedCompanion: boolean;
  /** Optional contested cluster membership / distance flag shown as an amber banner in the inspector. */
  isContestedDistance?: boolean;
  contestedNote?: string;
  companionOrbit: LocalCompanionOrbitParams;
}

export const EXOTIC_BODIES_BY_ID: Record<ExoticBodyId, ExoticBodySpec> = {
  pulsar: {
    id: 'pulsar',
    name: 'Crab Pulsar',
    designation: 'PSR B0531+21 (M1)',
    classification: 'Magnetized Millisecond Radio & Gamma Pulsar',
    raHours: 5.57554, // 05h 34m 31.95s
    decDeg: 22.0145, // +22° 00' 52.1"
    j2000CoordsLabel: '05h 34m 32s · +22° 01′',
    galacticCoordsLabel: 'l = 184.56° · b = −5.78°',
    massSolar: 1.9,
    physicalRadiusKm: 10.5,
    schwarzschildRadiusKm: 5.61,
    sizeLabel: '~21 km diameter (1.5–2.5 M☉ est.)',
    distanceFromEarthLy: 6_200,
    galactocentricDistanceLy: 32_830,
    spinOrTempLabel: '33.3924 ms spin (29.95 Hz · ATNF)',
    gravityOrLuminosityLabel: 'B ≈ 3.8 × 10¹² G',
    escapeVelocityLabel: '~0.73 c (~219,000 km/s)',
    accentColor: '#38BDF8',
    secondaryColor: '#A78BFA',
    summary:
      'An isolated, rapidly spinning magnetized neutron star born in the 1054 AD Crab Nebula supernova (no companion detected). Positioned in Taurus along the galactic anticenter (l = 184.6°), sweeping twin synchrotron beams ~29.95 times per second.',
    highlights: [
      '2023 VLBI parallax (0.53 ± 0.06 mas) places PSR B0531+21 at ~6,200 (+720 / −590) ly (1.90 +0.22/−0.18 kpc) outward from Earth (Lin et al. 2023, doi:10.3847/1538-4357/acdc98).',
      'ATNF reference spin period P = 33.3924123 ms; current mass estimates span 1.5–2.5 M☉.',
      'Magnetic axis tilted ~30° drives a relativistic pulsar wind nebula; isolated remnant with no confirmed binary companion.',
    ],
    galacticOrbit: {
      semiMajorAxisLy: 32_830,
      eccentricity: 0.085,
      inclinationDeg: 5.78,
      ascendingNodeDeg: 42,
      argPericenterDeg: 118,
      meanAnomaly0Deg: 145,
      galacticPeriodMyr: 274,
    },
    hasConfirmedCompanion: false,
    companionOrbit: {
      name: 'None (Isolated Pulsar)',
      classification: 'Unrendered Reference Orbit',
      semiMajorAxisAU: 0.018,
      sceneSemiMajorAxis: 13.5,
      eccentricity: 0.22,
      inclinationDeg: 14,
      ascendingNodeDeg: 28,
      argPeriapsisDeg: 52,
      meanAnomaly0Deg: 35,
      orbitalPeriodDays: 0.34,
      totalMassSolar: 1.95,
      sceneRadius: 0.85,
      accentColor: '#BAE6FD',
    },
  },
  'neutron-star': {
    id: 'neutron-star',
    name: 'Neutron Star',
    designation: 'Scorpius X-1 · Accreting Binary',
    classification: 'Degenerate Compact Remnant · X-Ray Binary',
    raHours: 16.33197, // 16h 19m 55.1s
    decDeg: -15.6403, // -15° 38' 25"
    j2000CoordsLabel: '16h 19m 55s · −15° 38′',
    galacticCoordsLabel: 'l = 359.09° · b = +23.78°',
    massSolar: 1.85,
    physicalRadiusKm: 11.2,
    schwarzschildRadiusKm: 5.46,
    sizeLabel: '22.4 km diameter (1.85 M☉)',
    distanceFromEarthLy: 9_000,
    galactocentricDistanceLy: 18_790,
    spinOrTempLabel: '680,000 K surface',
    gravityOrLuminosityLabel: 'g ≈ 1.9 × 10¹² m/s²',
    escapeVelocityLabel: '0.70 c (~209,000 km/s)',
    accentColor: '#22D3EE',
    secondaryColor: '#F472B6',
    summary:
      'An ultra-dense collapsed stellar core at Scorpius X-1 (9,000 ly toward the Galactic Bulge, +23.8° above the plane), warping local spacetime into a strong Einstein lensing ring while stripping plasma from a Roche-lobe donor.',
    highlights: [
      'Precise J2000 coordinates (16h 19m 55s, −15° 38′) place it 3,630 ly north of the galactic plane inward toward Sgr A*.',
      'Surface gravity bends light from behind its accretion disk into luminous upper and lower Einstein lensing arches.',
      'Roche-lobe donor companion orbits in an inclined e = 0.26 Keplerian binary, feeding a relativistic disk.',
    ],
    galacticOrbit: {
      semiMajorAxisLy: 18_790,
      eccentricity: 0.14,
      inclinationDeg: 23.78,
      ascendingNodeDeg: 196,
      argPericenterDeg: 64,
      meanAnomaly0Deg: 255,
      galacticPeriodMyr: 165,
    },
    hasConfirmedCompanion: true,
    companionOrbit: {
      name: 'V818 Sco Donor Star',
      classification: 'Roche-Lobe Sub-Giant Donor',
      semiMajorAxisAU: 0.032,
      sceneSemiMajorAxis: 16.5,
      eccentricity: 0.26,
      inclinationDeg: 11,
      ascendingNodeDeg: 75,
      argPeriapsisDeg: 110,
      meanAnomaly0Deg: 120,
      orbitalPeriodDays: 0.787,
      totalMassSolar: 2.35,
      sceneRadius: 1.35,
      accentColor: '#FB923C',
    },
  },
  'stephenson-218': {
    id: 'stephenson-218',
    name: 'Stephenson 2-18',
    designation: 'RSGC2-18 (St2-18)',
    classification: 'Extreme Red Supergiant · Cluster Membership Disputed',
    raHours: 18.65066, // 18h 39m 02.37s
    decDeg: -6.0373, // -06° 02' 14.3"
    j2000CoordsLabel: '18h 39m 02s · −06° 02′',
    galacticCoordsLabel: 'l = 26.20° · b = −0.04°',
    massSolar: 22.0,
    physicalRadiusKm: 1_280_000_000, // ~1,840 (+310 / -360) R_sun (~1,480-2,150 R_sun); Siebert et al. doi:10.48550/arXiv.2609.31362 (model spectrum-fit estimate)
    schwarzschildRadiusKm: 64.9,
    sizeLabel: '~1,840 (+310 / −360) R☉ (~1,480–2,150 R☉)',
    distanceFromEarthLy: 19_000,
    galactocentricDistanceLy: 12_840, // ~12,765 ly using strict R₀ = 26,670 ly, ~12,840 ly with rounded RSGC2 baseline (~0.6% R₀ convention delta)
    spinOrTempLabel: '~3,200 K photosphere',
    gravityOrLuminosityLabel: '321,000 ± 115,000 L☉',
    escapeVelocityLabel: '~67 km/s (photosphere)',
    accentColor: '#FB7185',
    secondaryColor: '#F59E0B',
    summary:
      'One of the largest candidate red supergiants known (direction of RSGC2 in Scutum–Centaurus). Siebert et al. (doi:10.48550/arXiv.2609.31362) report 321,000 ± 115,000 L☉ at ~3,200 K, implying ~1,840 (+310 / −360) R☉ (~1,480–2,150 R☉; model-dependent spectrum fit, cluster membership remains disputed).',
    highlights: [
      'J2000 position (18h 39m 02s, −06° 02′) lies along the line of sight to the RSGC2 cluster in Scutum–Centaurus.',
      'Revised circumstellar/SED modeling (Siebert et al., doi:10.48550/arXiv.2609.31362; spectrum-fit estimate, not direct interferometric radius) implies ~1,840 (+310 / −360) R☉ and 321,000 ± 115,000 L☉ (no confirmed companion).',
      'Multiple astrometric studies argue St2-18 may be a foreground/field supergiant rather than a true RSGC2 member.',
    ],
    galacticOrbit: {
      semiMajorAxisLy: 12_840,
      eccentricity: 0.06,
      inclinationDeg: 1.8,
      ascendingNodeDeg: 310,
      argPericenterDeg: 40,
      meanAnomaly0Deg: 35,
      galacticPeriodMyr: 118,
    },
    hasConfirmedCompanion: false,
    isContestedDistance: true,
    contestedNote:
      'Cluster membership & distance disputed: several studies classify Stephenson 2-18 as a field red supergiant rather than an RSGC2 member (~19,000 ly). Luminosity 321,000 ± 115,000 L☉ at ~3,200 K implies ~1,840 (+310 / −360) R☉ (Siebert et al., doi:10.48550/arXiv.2609.31362).',
    companionOrbit: {
      name: 'None (No Confirmed Companion)',
      classification: 'Unrendered Reference Orbit',
      semiMajorAxisAU: 28.5,
      sceneSemiMajorAxis: 19.5,
      eccentricity: 0.12,
      inclinationDeg: 8,
      ascendingNodeDeg: 140,
      argPeriapsisDeg: 25,
      meanAnomaly0Deg: 210,
      orbitalPeriodDays: 11_800,
      totalMassSolar: 22.05,
      sceneRadius: 1.05,
      accentColor: '#FBBF24',
    },
  },
};

export const EXOTIC_ORDER: ExoticBodyId[] = ['pulsar', 'neutron-star', 'stephenson-218'];

export function isExoticBodyId(id: CelestialBodyId): id is ExoticBodyId {
  return id in EXOTIC_BODIES_BY_ID;
}
