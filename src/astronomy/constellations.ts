import * as THREE from 'three';

export interface ConstellationStar {
  name: string;
  /** Right Ascension in decimal hours (0..24) */
  raHours: number;
  /** Declination in decimal degrees (-90..+90) */
  decDeg: number;
  /** Apparent visual magnitude (lower = brighter) */
  mag: number;
  /** Spectral tint hex */
  color: string;
}

export interface ConstellationDef {
  id: string;
  name: string;
  latinSubtitle: string;
  accentColor: string;
  stars: ConstellationStar[];
  /** Pairs of indices into `stars` forming constellation stick lines */
  edges: Array<[number, number]>;
}

// IAU 1958 / J2000 Galactic coordinate conversion constants
const NGP_RA_RAD = THREE.MathUtils.degToRad(192.85948);
const NGP_DEC_RAD = THREE.MathUtils.degToRad(27.12825);
const NCP_LON_RAD = THREE.MathUtils.degToRad(122.93192);

/**
 * Converts J2000 Equatorial coordinates (Right Ascension in hours, Declination in degrees)
 * to Galactic coordinates (longitude l, latitude b in radians).
 */
export function equatorialToGalactic(raHours: number, decDeg: number): { lRad: number; bRad: number } {
  const ra = THREE.MathUtils.degToRad(raHours * 15);
  const dec = THREE.MathUtils.degToRad(decDeg);

  const sinB =
    Math.sin(dec) * Math.sin(NGP_DEC_RAD) +
    Math.cos(dec) * Math.cos(NGP_DEC_RAD) * Math.cos(ra - NGP_RA_RAD);
  const bRad = Math.asin(Math.max(-1, Math.min(1, sinB)));

  const y = Math.cos(dec) * Math.sin(ra - NGP_RA_RAD);
  const x =
    Math.sin(dec) * Math.cos(NGP_DEC_RAD) -
    Math.cos(dec) * Math.sin(NGP_DEC_RAD) * Math.cos(ra - NGP_RA_RAD);

  let lRad = NCP_LON_RAD - Math.atan2(y, x);
  const twoPi = Math.PI * 2;
  lRad = ((lRad % twoPi) + twoPi) % twoPi;

  return { lRad, bRad };
}

/**
 * Projects Equatorial J2000 coordinates onto a Galactic celestial sphere of given radius.
 * Aligns l = 0° (Galactic Center) along -X (matching the Sun's view toward Sgr A*) and +Y as Galactic North.
 */
export function equatorialToGalacticCartesian(
  raHours: number,
  decDeg: number,
  radius: number,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const { lRad, bRad } = equatorialToGalactic(raHours, decDeg);
  const cosB = Math.cos(bRad);
  // l = 0° -> -X (toward Galactic Center from Sun's +X position), increasing l clockwise around +Y
  out.set(
    -radius * cosB * Math.cos(lRad),
    radius * Math.sin(bRad),
    -radius * cosB * Math.sin(lRad)
  );
  return out;
}

export const MAJOR_CONSTELLATIONS: ConstellationDef[] = [
  {
    id: 'orion',
    name: 'Orion',
    latinSubtitle: 'The Hunter',
    accentColor: '#7DD3FC',
    stars: [
      { name: 'Betelgeuse', raHours: 5.919, decDeg: 7.407, mag: 0.42, color: '#FF9E6D' },
      { name: 'Bellatrix', raHours: 5.419, decDeg: 6.35, mag: 1.64, color: '#B8D4FF' },
      { name: 'Meissa', raHours: 5.585, decDeg: 9.934, mag: 3.33, color: '#C6DCFF' },
      { name: 'Mintaka', raHours: 5.533, decDeg: -0.299, mag: 2.23, color: '#B4D1FF' },
      { name: 'Alnilam', raHours: 5.604, decDeg: -1.202, mag: 1.69, color: '#C0D8FF' },
      { name: 'Alnitak', raHours: 5.679, decDeg: -1.943, mag: 1.77, color: '#B8D3FF' },
      { name: 'Saiph', raHours: 5.796, decDeg: -9.67, mag: 2.09, color: '#BFD8FF' },
      { name: 'Rigel', raHours: 5.242, decDeg: -8.202, mag: 0.13, color: '#A5C7FF' },
    ],
    edges: [
      [2, 0],
      [2, 1],
      [0, 1],
      [0, 5],
      [1, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [3, 7],
      [6, 7],
    ],
  },
  {
    id: 'ursa-major',
    name: 'Ursa Major',
    latinSubtitle: 'The Great Bear',
    accentColor: '#93C5FD',
    stars: [
      { name: 'Dubhe', raHours: 11.062, decDeg: 61.751, mag: 1.79, color: '#FFD4A3' },
      { name: 'Merak', raHours: 11.031, decDeg: 56.382, mag: 2.37, color: '#E8F0FF' },
      { name: 'Phecda', raHours: 11.897, decDeg: 53.695, mag: 2.44, color: '#E2ECFF' },
      { name: 'Megrez', raHours: 12.257, decDeg: 57.033, mag: 3.31, color: '#E8F0FF' },
      { name: 'Alioth', raHours: 12.9, decDeg: 55.96, mag: 1.77, color: '#DCE8FF' },
      { name: 'Mizar', raHours: 13.399, decDeg: 54.925, mag: 2.27, color: '#E5EEFF' },
      { name: 'Alkaid', raHours: 13.792, decDeg: 49.313, mag: 1.86, color: '#B8D4FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [3, 4],
      [4, 5],
      [5, 6],
    ],
  },
  {
    id: 'cassiopeia',
    name: 'Cassiopeia',
    latinSubtitle: 'The Queen',
    accentColor: '#A5B4FC',
    stars: [
      { name: 'Caph', raHours: 0.153, decDeg: 59.15, mag: 2.27, color: '#FFF0D6' },
      { name: 'Schedar', raHours: 0.675, decDeg: 56.537, mag: 2.23, color: '#FFCC91' },
      { name: 'Navi', raHours: 0.945, decDeg: 60.717, mag: 2.47, color: '#BCD6FF' },
      { name: 'Ruchbah', raHours: 1.43, decDeg: 60.235, mag: 2.68, color: '#E2ECFF' },
      { name: 'Segin', raHours: 1.907, decDeg: 63.67, mag: 3.37, color: '#BFD8FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ],
  },
  {
    id: 'cygnus',
    name: 'Cygnus',
    latinSubtitle: 'Northern Cross',
    accentColor: '#67E8F9',
    stars: [
      { name: 'Deneb', raHours: 20.69, decDeg: 45.28, mag: 1.25, color: '#E6F0FF' },
      { name: 'Sadr', raHours: 20.37, decDeg: 40.257, mag: 2.2, color: '#FFF3D9' },
      { name: 'Albireo', raHours: 19.512, decDeg: 27.96, mag: 3.08, color: '#FFD29E' },
      { name: 'Gienah', raHours: 20.77, decDeg: 33.97, mag: 2.46, color: '#FFCF96' },
      { name: 'Delta Cyg', raHours: 19.75, decDeg: 45.131, mag: 2.87, color: '#D8E7FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [3, 1],
      [1, 4],
    ],
  },
  {
    id: 'scorpius',
    name: 'Scorpius',
    latinSubtitle: 'The Scorpion',
    accentColor: '#FCA5A5',
    stars: [
      { name: 'Graffias', raHours: 16.091, decDeg: -19.805, mag: 2.62, color: '#BCD6FF' },
      { name: 'Dschubba', raHours: 16.006, decDeg: -22.622, mag: 2.32, color: '#B4D0FF' },
      { name: 'Pi Sco', raHours: 15.981, decDeg: -26.114, mag: 2.89, color: '#B8D4FF' },
      { name: 'Antares', raHours: 16.49, decDeg: -26.432, mag: 0.96, color: '#FF7D59' },
      { name: 'Epsilon Sco', raHours: 16.836, decDeg: -34.293, mag: 2.29, color: '#FFBE85' },
      { name: 'Zeta Sco', raHours: 16.91, decDeg: -42.362, mag: 3.62, color: '#FFD4A3' },
      { name: 'Sargas', raHours: 17.622, decDeg: -42.998, mag: 1.87, color: '#FFF0D4' },
      { name: 'Shaula', raHours: 17.56, decDeg: -37.104, mag: 1.63, color: '#B8D4FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [1, 3],
      [3, 4],
      [4, 5],
      [5, 6],
      [6, 7],
    ],
  },
  {
    id: 'sagittarius',
    name: 'Sagittarius',
    latinSubtitle: 'The Teapot',
    accentColor: '#FCD34D',
    stars: [
      { name: 'Kaus Borealis', raHours: 18.466, decDeg: -25.422, mag: 2.81, color: '#FFC98F' },
      { name: 'Kaus Media', raHours: 18.35, decDeg: -29.828, mag: 2.7, color: '#FFBA7A' },
      { name: 'Kaus Australis', raHours: 18.403, decDeg: -34.385, mag: 1.85, color: '#CFE0FF' },
      { name: 'Alnasl', raHours: 18.097, decDeg: -30.424, mag: 2.99, color: '#FFC98F' },
      { name: 'Ascella', raHours: 19.043, decDeg: -29.88, mag: 2.6, color: '#E2ECFF' },
      { name: 'Nunki', raHours: 18.921, decDeg: -26.297, mag: 2.05, color: '#BDD7FF' },
      { name: 'Phi Sgr', raHours: 18.761, decDeg: -26.991, mag: 3.17, color: '#C8DFFF' },
    ],
    edges: [
      [3, 1],
      [3, 2],
      [1, 0],
      [1, 2],
      [0, 6],
      [6, 1],
      [2, 4],
      [4, 5],
      [5, 6],
      [0, 5],
    ],
  },
  {
    id: 'leo',
    name: 'Leo',
    latinSubtitle: 'The Lion',
    accentColor: '#FDE68A',
    stars: [
      { name: 'Regulus', raHours: 10.14, decDeg: 11.967, mag: 1.35, color: '#BED7FF' },
      { name: 'Eta Leo', raHours: 10.122, decDeg: 16.763, mag: 3.52, color: '#E6F0FF' },
      { name: 'Algieba', raHours: 10.333, decDeg: 19.841, mag: 2.08, color: '#FFC88A' },
      { name: 'Adhafera', raHours: 10.278, decDeg: 23.417, mag: 3.44, color: '#FFF0D6' },
      { name: 'Rasalas', raHours: 9.879, decDeg: 26.007, mag: 3.88, color: '#FFC485' },
      { name: 'Zosma', raHours: 11.235, decDeg: 20.524, mag: 2.56, color: '#E8F1FF' },
      { name: 'Chertan', raHours: 11.237, decDeg: 15.43, mag: 3.33, color: '#E5EEFF' },
      { name: 'Denebola', raHours: 11.818, decDeg: 14.572, mag: 2.14, color: '#DCE8FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [2, 5],
      [5, 7],
      [7, 6],
      [6, 0],
      [5, 6],
    ],
  },
  {
    id: 'taurus',
    name: 'Taurus',
    latinSubtitle: 'The Bull',
    accentColor: '#FDBA74',
    stars: [
      { name: 'Aldebaran', raHours: 4.599, decDeg: 16.509, mag: 0.85, color: '#FF9D64' },
      { name: 'Theta Tau', raHours: 4.477, decDeg: 15.871, mag: 3.4, color: '#FFF1D9' },
      { name: 'Gamma Tau', raHours: 4.33, decDeg: 15.628, mag: 3.65, color: '#FFD29E' },
      { name: 'Ain', raHours: 4.477, decDeg: 19.18, mag: 3.53, color: '#FFD09A' },
      { name: 'Elnath', raHours: 5.438, decDeg: 28.607, mag: 1.65, color: '#C2DBFF' },
      { name: 'Zeta Tau', raHours: 5.627, decDeg: 21.143, mag: 3.0, color: '#BFD8FF' },
      { name: 'Alcyone', raHours: 3.791, decDeg: 24.105, mag: 2.87, color: '#AED0FF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [0, 5],
      [3, 6],
    ],
  },
  {
    id: 'crux',
    name: 'Crux',
    latinSubtitle: 'Southern Cross',
    accentColor: '#7DD3FC',
    stars: [
      { name: 'Acrux', raHours: 12.443, decDeg: -63.099, mag: 0.77, color: '#AECFFF' },
      { name: 'Gacrux', raHours: 12.519, decDeg: -57.113, mag: 1.63, color: '#FF9A68' },
      { name: 'Mimosa', raHours: 12.795, decDeg: -59.689, mag: 1.25, color: '#AECFFF' },
      { name: 'Imai', raHours: 12.252, decDeg: -58.749, mag: 2.8, color: '#B8D4FF' },
    ],
    edges: [
      [0, 1],
      [2, 3],
    ],
  },
  {
    id: 'lyra',
    name: 'Lyra',
    latinSubtitle: 'Solar Apex Region',
    accentColor: '#99F6E4',
    stars: [
      { name: 'Vega', raHours: 18.616, decDeg: 38.784, mag: 0.03, color: '#D6E7FF' },
      { name: 'Epsilon Lyr', raHours: 18.739, decDeg: 39.67, mag: 4.6, color: '#E2EEFF' },
      { name: 'Zeta Lyr', raHours: 18.746, decDeg: 37.605, mag: 4.36, color: '#E8F2FF' },
      { name: 'Sheliak', raHours: 18.835, decDeg: 33.363, mag: 3.52, color: '#C8DFFF' },
      { name: 'Sulafat', raHours: 18.982, decDeg: 32.69, mag: 3.24, color: '#C2DBFF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 0],
      [2, 3],
      [3, 4],
      [4, 2],
    ],
  },
  {
    id: 'aquila',
    name: 'Aquila',
    latinSubtitle: 'The Eagle',
    accentColor: '#93C5FD',
    stars: [
      { name: 'Altair', raHours: 19.846, decDeg: 8.868, mag: 0.77, color: '#EBF2FF' },
      { name: 'Tarazed', raHours: 19.771, decDeg: 10.613, mag: 2.72, color: '#FFC485' },
      { name: 'Alshain', raHours: 19.922, decDeg: 6.407, mag: 3.71, color: '#FFE7BD' },
      { name: 'Zeta Aql', raHours: 19.09, decDeg: 13.864, mag: 2.99, color: '#DDE9FF' },
      { name: 'Theta Aql', raHours: 20.188, decDeg: -0.821, mag: 3.23, color: '#C8DFFF' },
      { name: 'Lambda Aql', raHours: 19.104, decDeg: -4.883, mag: 3.44, color: '#BDD7FF' },
    ],
    edges: [
      [1, 0],
      [0, 2],
      [1, 3],
      [2, 4],
      [0, 4],
      [4, 5],
    ],
  },
  {
    id: 'canis-major',
    name: 'Canis Major',
    latinSubtitle: 'The Great Dog',
    accentColor: '#BAE6FD',
    stars: [
      { name: 'Sirius', raHours: 6.752, decDeg: -16.716, mag: -1.46, color: '#DCEBFF' },
      { name: 'Mirzam', raHours: 6.378, decDeg: -17.956, mag: 1.98, color: '#B4D1FF' },
      { name: 'Muliphein', raHours: 7.063, decDeg: -15.633, mag: 4.12, color: '#C2DBFF' },
      { name: 'Wezen', raHours: 7.14, decDeg: -26.393, mag: 1.84, color: '#FFF0D1' },
      { name: 'Adhara', raHours: 6.977, decDeg: -28.972, mag: 1.5, color: '#B0CDFF' },
      { name: 'Aludra', raHours: 7.402, decDeg: -29.303, mag: 2.45, color: '#BCD6FF' },
    ],
    edges: [
      [1, 0],
      [0, 2],
      [0, 3],
      [3, 4],
      [3, 5],
    ],
  },
  {
    id: 'pegasus',
    name: 'Pegasus',
    latinSubtitle: 'The Winged Horse',
    accentColor: '#93C5FD',
    stars: [
      { name: 'Markab', raHours: 23.079, decDeg: 15.205, mag: 2.48, color: '#C8DFFF' },
      { name: 'Scheat', raHours: 23.063, decDeg: 28.083, mag: 2.42, color: '#FFA46B' },
      { name: 'Algenib', raHours: 0.22, decDeg: 15.184, mag: 2.84, color: '#B4D1FF' },
      { name: 'Alpheratz', raHours: 0.14, decDeg: 29.091, mag: 2.06, color: '#C6DCFF' },
      { name: 'Enif', raHours: 21.736, decDeg: 9.875, mag: 2.39, color: '#FFC080' },
      { name: 'Homam', raHours: 22.691, decDeg: 10.831, mag: 3.41, color: '#CFE0FF' },
      { name: 'Matar', raHours: 22.717, decDeg: 30.221, mag: 2.94, color: '#FFE4B8' },
    ],
    edges: [
      [0, 1],
      [1, 3],
      [3, 2],
      [2, 0],
      [0, 5],
      [5, 4],
      [1, 6],
    ],
  },
  {
    id: 'andromeda',
    name: 'Andromeda',
    latinSubtitle: 'The Chained Princess',
    accentColor: '#C4B5FD',
    stars: [
      { name: 'Alpheratz', raHours: 0.14, decDeg: 29.091, mag: 2.06, color: '#C6DCFF' },
      { name: 'Delta And', raHours: 0.655, decDeg: 30.861, mag: 3.27, color: '#FFC080' },
      { name: 'Mirach', raHours: 1.162, decDeg: 35.62, mag: 2.05, color: '#FF9E6B' },
      { name: 'Almach', raHours: 2.065, decDeg: 42.33, mag: 2.1, color: '#FFB878' },
      { name: 'Mu And', raHours: 0.946, decDeg: 38.499, mag: 3.87, color: '#E2ECFF' },
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [2, 4],
    ],
  },
  {
    id: 'perseus',
    name: 'Perseus',
    latinSubtitle: 'The Hero',
    accentColor: '#7DD3FC',
    stars: [
      { name: 'Mirfak', raHours: 3.405, decDeg: 49.861, mag: 1.79, color: '#FFF2D6' },
      { name: 'Algol', raHours: 3.136, decDeg: 40.956, mag: 2.12, color: '#BED7FF' },
      { name: 'Delta Per', raHours: 3.715, decDeg: 47.788, mag: 3.01, color: '#B8D4FF' },
      { name: 'Epsilon Per', raHours: 3.964, decDeg: 40.01, mag: 2.89, color: '#B4D0FF' },
      { name: 'Zeta Per', raHours: 3.902, decDeg: 31.884, mag: 2.85, color: '#BCD6FF' },
      { name: 'Gamma Per', raHours: 3.079, decDeg: 53.506, mag: 2.93, color: '#FFF0D4' },
    ],
    edges: [
      [5, 0],
      [0, 2],
      [2, 3],
      [3, 4],
      [0, 1],
    ],
  },
  {
    id: 'capricornus',
    name: 'Capricornus',
    latinSubtitle: 'The Sea Goat',
    accentColor: '#A5B4FC',
    stars: [
      { name: 'Algedi', raHours: 20.301, decDeg: -12.545, mag: 3.57, color: '#FFE4B8' },
      { name: 'Dabih', raHours: 20.35, decDeg: -14.781, mag: 3.08, color: '#FFD29E' },
      { name: 'Nashira', raHours: 21.668, decDeg: -16.662, mag: 3.68, color: '#E2ECFF' },
      { name: 'Deneb Algedi', raHours: 21.784, decDeg: -16.127, mag: 2.87, color: '#DCE8FF' },
      { name: 'Omega Cap', raHours: 20.864, decDeg: -26.919, mag: 4.12, color: '#FF9F6D' },
      { name: 'Zeta Cap', raHours: 21.445, decDeg: -22.411, mag: 3.74, color: '#FFE7BD' },
    ],
    edges: [
      [0, 1],
      [1, 4],
      [4, 5],
      [5, 2],
      [2, 3],
      [3, 0],
    ],
  },
];
