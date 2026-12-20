export interface ProvenanceRecord {
  id: string;
  label: string;
  modelSource?: string;
  textureSource?: string;
  missionOrCatalog: string;
  license: string;
  url?: string;
}

/**
 * Unified scientific provenance & license metadata shown cleanly inside
 * object inspectors and the Credits modal (unboxed text attribution).
 */
export const BODY_PROVENANCE: Record<string, ProvenanceRecord> = {
  sun: {
    id: 'sun',
    label: 'Sun',
    textureSource: 'Solar System Scope 2K SDO Mosaic',
    missionOrCatalog: 'NASA Solar Dynamics Observatory',
    license: 'CC BY 4.0',
  },
  mercury: {
    id: 'mercury',
    label: 'Mercury',
    textureSource: 'MESSENGER Global Mosaic & Relief',
    missionOrCatalog: 'NASA / JHUAPL / USGS Astrogeology',
    license: 'Public Domain / CC BY 4.0',
  },
  venus: {
    id: 'venus',
    label: 'Venus',
    textureSource: 'Magellan Radar + Cloud Albedo',
    missionOrCatalog: 'NASA JPL / Solar System Scope',
    license: 'Public Domain / CC BY 4.0',
  },
  earth: {
    id: 'earth',
    label: 'Earth',
    textureSource: 'Blue Marble Next Gen + Night Lights + Clouds',
    missionOrCatalog: 'NASA Earth Observatory / DSCOVR EPIC',
    license: 'Public Domain / CC BY 4.0',
  },
  moon: {
    id: 'moon',
    label: 'Moon',
    textureSource: 'LRO WAC Global Albedo & LOLA Bump',
    missionOrCatalog: 'NASA GSFC / ASU / USGS',
    license: 'Public Domain',
  },
  mars: {
    id: 'mars',
    label: 'Mars',
    textureSource: 'Viking / MRO Color Mosaic + MOLA Relief',
    missionOrCatalog: 'NASA JPL / USGS Astrogeology',
    license: 'Public Domain / CC BY 4.0',
  },
  phobos: {
    id: 'phobos',
    label: 'Phobos',
    modelSource: 'NASA Mars Express / Viking 3D GLB',
    missionOrCatalog: 'NASA 3D Resources / PDS Small Bodies',
    license: 'Public Domain (NASA)',
  },
  deimos: {
    id: 'deimos',
    label: 'Deimos',
    modelSource: 'NASA Viking Thomas Shape Model GLB',
    missionOrCatalog: 'NASA 3D Resources / PDS Small Bodies',
    license: 'Public Domain (NASA)',
  },
  jupiter: {
    id: 'jupiter',
    label: 'Jupiter',
    textureSource: 'Cassini / Hubble Global Cloud Mosaic',
    missionOrCatalog: 'NASA JPL / Solar System Scope',
    license: 'CC BY 4.0',
  },
  io: {
    id: 'io',
    label: 'Io',
    textureSource: 'Galileo / Voyager Global Mosaic',
    missionOrCatalog: 'USGS Astrogeology / NASA',
    license: 'Public Domain',
  },
  europa: {
    id: 'europa',
    label: 'Europa',
    textureSource: 'Galileo SSI Global Mosaic',
    missionOrCatalog: 'USGS Astrogeology / NASA',
    license: 'Public Domain',
  },
  ganymede: {
    id: 'ganymede',
    label: 'Ganymede',
    textureSource: 'Galileo / Voyager Global Mosaic',
    missionOrCatalog: 'USGS Astrogeology / NASA',
    license: 'Public Domain',
  },
  callisto: {
    id: 'callisto',
    label: 'Callisto',
    textureSource: 'Galileo / Voyager Global Mosaic',
    missionOrCatalog: 'USGS Astrogeology / NASA',
    license: 'Public Domain',
  },
  saturn: {
    id: 'saturn',
    label: 'Saturn',
    textureSource: 'Cassini ISS 2K Global Mosaic & Ring Profile',
    missionOrCatalog: 'NASA JPL-Caltech / Solar System Scope',
    license: 'CC BY 4.0',
  },
  titan: {
    id: 'titan',
    label: 'Titan',
    textureSource: 'Atmospheric Haze Map (Cassini-calibrated)',
    missionOrCatalog: 'NASA / ESA / Solar System Scope',
    license: 'CC BY 4.0',
  },
  enceladus: {
    id: 'enceladus',
    label: 'Enceladus',
    textureSource: 'haumea.jpg analog — Fictional artist surface texture (Solar System Scope)',
    missionOrCatalog: 'Solar System Scope / Cassini reference',
    license: 'CC BY 4.0',
  },
  uranus: {
    id: 'uranus',
    label: 'Uranus',
    textureSource: 'Voyager 2 / HST 2K Mosaic & Ring Profile',
    missionOrCatalog: 'NASA / Solar System Scope',
    license: 'CC BY 4.0',
  },
  titania: {
    id: 'titania',
    label: 'Titania',
    textureSource: 'ceres.jpg analog — Fictional artist surface texture (Solar System Scope)',
    missionOrCatalog: 'NASA Dawn / Solar System Scope',
    license: 'CC BY 4.0',
  },
  neptune: {
    id: 'neptune',
    label: 'Neptune',
    textureSource: 'Voyager 2 2K Cloud Band Mosaic',
    missionOrCatalog: 'NASA JPL / Solar System Scope',
    license: 'CC BY 4.0',
  },
  triton: {
    id: 'triton',
    label: 'Triton',
    textureSource: 'eris.jpg analog — Fictional artist surface texture (Solar System Scope)',
    missionOrCatalog: 'Solar System Scope / Voyager 2 reference',
    license: 'CC BY 4.0',
  },
  comet: {
    id: 'comet',
    label: 'Comet / 67P Shape',
    modelSource: 'Procedural PBR reconstruction (Helios Asset Builder · ESA Rosetta ref)',
    missionOrCatalog: 'ESA Rosetta / PDS Small Bodies Node (orbital & shape reference)',
    license: 'Procedural (Ref: ESA / NASA PDS)',
  },
  iss: {
    id: 'iss',
    label: 'International Space Station',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA · Illustrative orbit ring (live Horizons in Live Feeds)',
    license: 'Public Domain (NASA)',
  },
  jwst: {
    id: 'jwst',
    label: 'James Webb Space Telescope',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA / ESA / CSA · Illustrative L2 halo (live Horizons in Live Feeds)',
    license: 'Public Domain (NASA)',
  },
  juno: {
    id: 'juno',
    label: 'Juno Orbiter',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA JPL · Illustrative polar orbit (live Horizons in Live Feeds)',
    license: 'Public Domain (NASA)',
  },
  hubble: {
    id: 'hubble',
    label: 'Hubble Space Telescope',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA / ESA · Illustrative LEO ring (live Horizons in Live Feeds)',
    license: 'Public Domain (NASA)',
  },
  parker: {
    id: 'parker',
    label: 'Parker Solar Probe',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA / JHUAPL · Illustrative inner ellipse (live Horizons in Live Feeds)',
    license: 'Public Domain (NASA)',
  },
  cassini: {
    id: 'cassini',
    label: 'Cassini–Huygens',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA / ESA / ASI · Historical illustrative Saturn orbit',
    license: 'Public Domain (NASA)',
  },
  voyager1: {
    id: 'voyager1',
    label: 'Voyager 1',
    modelSource: 'NASA 3D Resources GLB',
    missionOrCatalog: 'NASA JPL · Epoch-driven asymptotic escape (~3.57 AU/yr)',
    license: 'Public Domain (NASA)',
  },
  'sagittarius-a': {
    id: 'sagittarius-a',
    label: 'Sagittarius A*',
    modelSource: 'Relativistic Raymarched Kerr/Schwarzschild Shader',
    missionOrCatalog: 'Event Horizon Telescope (2022) / Inigo Quilez SDF',
    license: 'Open GLSL',
  },
  ton618: {
    id: 'ton618',
    label: 'TON 618',
    modelSource: 'Relativistic Raymarched Quasar Core & Doppler Disk',
    missionOrCatalog: 'SDSS · Single-epoch virial estimate (factor-of-several uncertainty)',
    license: 'Open GLSL',
  },
  pulsar: {
    id: 'pulsar',
    label: 'Crab Pulsar & M1 Remnant',
    modelSource: 'Chandra X-Ray 3D Crab Nebula Shell (volumetric vs intensity-relief disclosed)',
    missionOrCatalog: 'NASA / CXC / SAO · Lin et al. (2023) DOI 10.3847/1538-4357/acdc98',
    license: 'Public Domain (NASA/CXC)',
  },
  'neutron-star': {
    id: 'neutron-star',
    label: 'Neutron Star / Cas A',
    modelSource: 'Chandra X-Ray 3D Remnant Shell (volumetric MHD vs intensity-relief)',
    missionOrCatalog: 'NASA / CXC / SAO / Smithsonian 3D (Sal Orlando, INAF)',
    license: 'Public Domain (NASA/CXC)',
  },
  'stephenson-218': {
    id: 'stephenson-218',
    label: 'Stephenson 2-18',
    modelSource: 'ALMA-Informed Convective Red Hypergiant Shader',
    missionOrCatalog: 'Siebert et al. · DOI 10.48550/arXiv.2609.31362 (model spectrum-fit estimate)',
    license: 'Open GLSL',
  },
};

export function getProvenanceForBody(id: string | null | undefined): ProvenanceRecord | null {
  if (!id) return null;
  return BODY_PROVENANCE[id] ?? null;
}
