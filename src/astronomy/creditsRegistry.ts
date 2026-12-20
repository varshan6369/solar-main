/**
 * Single Unified Credits & Attribution Registry for Helios.
 * Consumed directly by CreditsModal.tsx, provenanceCatalog.ts, assetManifest.ts,
 * and mirrored verbatim in ASSETS.md.
 */

export type CreditCategory =
  | 'texture'
  | 'dem'
  | 'model'
  | 'hdri-ibl'
  | 'shader'
  | 'catalog'
  | 'science-paper';

export interface UnifiedCreditEntry {
  id: string;
  category: CreditCategory;
  title: string;
  source: string;
  author: string;
  license: string;
  url: string;
  doi?: string;
  details: string;
  disclosure?: string;
  copyrightNotice?: string;
}

export const UNIFIED_CREDITS_REGISTRY: readonly UnifiedCreditEntry[] = [
  // ── Planetary Textures & Fictional Surface Disclosures ──
  {
    id: 'sss-textures',
    category: 'texture',
    title: 'Planetary & Lunar Surface Textures (2K / Optional 8K)',
    source: 'Solar System Scope (CC BY 4.0)',
    author: 'Solar System Scope / INOVE',
    license: 'CC BY 4.0',
    url: 'https://www.solarsystemscope.com/textures/',
    details:
      'Equirectangular planetary albedos, Earth day/night/cloud/normal/specular maps, and planetary ring profiles. Wikimedia mirror: https://commons.wikimedia.org/wiki/Category:Solar_System_Scope.',
    disclosure:
      'Ceres (used on Titania analog), Haumea (Enceladus analog), Makemake, and Eris (Triton analog) maps carry: Fictional artist surface texture (Solar System Scope).',
  },
  {
    id: 'sss-fictional-dwarfs',
    category: 'texture',
    title: 'Dwarf Planet Artistic Textures (Ceres, Haumea, Makemake, Eris)',
    source: 'Solar System Scope (CC BY 4.0)',
    author: 'Solar System Scope / INOVE',
    license: 'CC BY 4.0',
    url: 'https://www.solarsystemscope.com/textures/',
    details:
      'Bundled texture files ceres.jpg, haumea.jpg, makemake.jpg, and eris.jpg are artistically synthesized global maps, not direct spacecraft photomosaics.',
    disclosure: 'Fictional artist surface texture (Solar System Scope).',
  },
  // ── Real Elevation DEMs ──
  {
    id: 'usgs-mars-mola',
    category: 'dem',
    title: 'Mars MOLA 463m & MOLA-HRSC 200m Blended DEM',
    source: 'NASA / USGS Astrogeology / PDS',
    author: 'NASA GSFC / MOLA Science Team / USGS Astrogeology',
    license: 'Public Domain (NASA/USGS)',
    url: 'https://astrogeology.usgs.gov/search/map/mars_mgs_mola_dem_463m',
    details:
      'Mars Global Surveyor MOLA topography (−8.2 km to +21.2 km; Olympus Mons, Tharsis, Valles Marineris, Hellas, Borealis dichotomy) downsampled to 2K RG8 packed 16-bit height relief (mars_mola_2k_rg8.png, ~10.4 km/px global macro relief). Blended with procedural cm–m regolith micro-detail in Surface Landing Mode.',
  },
  {
    id: 'pds-moon-lola',
    category: 'dem',
    title: 'Moon LRO LOLA Global Elevation Relief',
    source: 'NASA / USGS Astrogeology / PDS Geosciences',
    author: 'NASA GSFC / LRO LOLA Team / USGS',
    license: 'Public Domain (NASA/PDS)',
    url: 'https://pds-geosciences.wustl.edu/missions/lro/lola.htm',
    details:
      'Lunar Reconnaissance Orbiter Laser Altimeter elevation (−9.12 km to +10.78 km; South Pole–Aitken Basin, Tycho, Copernicus, Mare Imbrium) packed as 2K RG8 16-bit height map (moon_lola_2k_rg8.png, ~5.3 km/px global macro relief). Blended with procedural cm–m regolith micro-detail in Surface Landing Mode.',
  },
  {
    id: 'topography-atlas-space',
    category: 'dem',
    title: 'Topography Atlas of Space (DEM Conversion Guide)',
    source: 'Eleanor Lutz (Open Reference)',
    author: 'Eleanor Lutz',
    license: 'Open Source / Reference',
    url: 'https://github.com/eleanorlutz/topography_atlas_of_space',
    details: 'Planetary elevation normalization and spherical relief conversion methodology reference.',
  },
  {
    id: 'nasa-trek-wmts',
    category: 'dem',
    title: 'Planetary WMTS Tile Mosaics & Shaded Relief',
    source: 'NASA Solar System Treks (Public Domain)',
    author: 'NASA JPL / Trek Team',
    license: 'Public Domain (NASA)',
    url: 'https://trek.nasa.gov/',
    details:
      'Live OGC equirectangular WMTS visual imagery and color shaded-relief mosaics for Moon (LRO WAC/LOLA), Mars (Viking/MOLA), Mercury (MESSENGER MDIS), Ceres (Dawn), and Vesta (Dawn).',
  },
  // ── Deep-Space HDRI / IBL ──
  {
    id: 'svs-deep-star-maps',
    category: 'hdri-ibl',
    title: 'Deep Star Maps 2020 (1K Half-Float EXR Space IBL)',
    source: 'NASA/GSFC SVS · ESA/Gaia/DPAC',
    author: 'Ernie Wright (NASA/GSFC SVS) · ESA/Gaia/DPAC',
    license: 'Public Domain (NASA/GSFC SVS)',
    url: 'https://svs.gsfc.nasa.gov/4851/',
    details:
      'Equirectangular galactic-plane starfield EXR replacing white studio RoomEnvironment for physically grounded deep-space specular reflections on Kapton gold foil and spacecraft hulls. Paired with a 0.03–0.08 ambient fill labeled "Visualization fill light — not physical illumination".',
  },
  {
    id: 'polyhaven-night-optin',
    category: 'hdri-ibl',
    title: 'Poly Haven CC0 Terrestrial Night Skies (Opt-in Only)',
    source: 'Poly Haven (CC0 1.0 — OFF by default)',
    author: 'Poly Haven Contributors',
    license: 'CC0 1.0',
    url: 'https://polyhaven.com/hdris/night',
    details:
      'Terrestrial ground-based night HDRIs contain horizon airglow and atmospheric scatter, so they are strictly disabled by default and offered solely as an opt-in labeled preset inside Earth-analog Exoplanet Surface viewings.',
  },
  // ── Shaders & MIT Notices ──
  {
    id: 'dimev-atmosphere-shader',
    category: 'shader',
    title: 'Dual-Mesh Rayleigh + Mie + Ozone Atmosphere Shader',
    source: 'Dimev/atmosphere-shader (MIT License)',
    author: 'Dimas "Dimev" / "Skythedragon" Leenman',
    license: 'MIT',
    url: 'https://github.com/Dimev/atmosphere-shader',
    details:
      'Analytical optical-depth Rayleigh, Mie Henyey-Greenstein, and Chappuis ozone absorption scattering equations adapted for Helios planetary atmosphere shells.',
    copyrightNotice: 'MIT License — Copyright (c) 2019 Dimas "Dimev", "Skythedragon" Leenman',
  },
  {
    id: 'wwwtyro-glsl-atmosphere',
    category: 'shader',
    title: 'GLSL Rayleigh/Mie Atmospheric Scattering Reference',
    source: 'wwwtyro/glsl-atmosphere (Unlicense / Public Domain)',
    author: 'Rye Terrell (wwwtyro)',
    license: 'Unlicense (Public Domain)',
    url: 'https://github.com/wwwtyro/glsl-atmosphere',
    details:
      'Compact planetary Rayleigh & Mie ray-marcher used for Mars butterscotch dust sky dome and Earth-analog atmosphere tiers (16/8, 8/4, 4/2).',
    copyrightNotice: 'This is free and unencumbered software released into the public domain (wwwtyro/glsl-atmosphere).',
  },
  // ── 3D Spacecraft, Small Bodies & Human Artistic Credits ──
  {
    id: 'nasa-3d-resources',
    category: 'model',
    title: 'Spacecraft & Moon 3D Models',
    source: 'NASA 3D Resources (Public Domain)',
    author: 'NASA / JPL-Caltech / GSFC',
    license: 'Public Domain (NASA)',
    url: 'https://github.com/nasa/NASA-3D-Resources',
    details:
      'External mission & moon GLBs: ISS, JWST, Juno, Hubble, Parker Solar Probe, Cassini, Voyager 1, Phobos, Deimos, and 101955 Bennu (JPL Radar). Note: bundled Europa Clipper, Perseverance, 67P, and Itokawa GLBs are compact procedural PBR reconstructions (Helios Asset Builder) inspired by NASA/ESA/JAXA design references.',
  },
  {
    id: 'europa-clipper-model',
    category: 'model',
    title: 'Europa Clipper Procedural PBR Reconstruction & Cruise Ephemeris',
    source: 'Procedural PBR reconstruction (Helios Asset Builder) · NASA/JPL Reference',
    author: 'Helios Asset Builder (trajectory/design ref: NASA / JPL-Caltech)',
    license: 'Procedural (Ref: NASA Public Domain)',
    url: 'https://science.nasa.gov/missions/europa-clipper/europa-clipper-resources/europa-clipper-downloadable-3d-model/',
    details:
      'Compact 28 KB procedural PBR reconstruction (not the full NASA 3D Resources mesh). Post–December 3, 2026 Earth gravity assist heliocentric cruise state ("In cruise · Arrives Jupiter April 11, 2030") plus dashed "Planned 2030+ tour (49 Europa flybys)".',
  },
  {
    id: 'perseverance-model',
    category: 'model',
    title: 'Mars 2020 Perseverance Rover Procedural PBR Reconstruction (Jezero Pin)',
    source: 'Procedural PBR reconstruction (Helios Asset Builder) · NASA/JPL Reference',
    author: 'Helios Asset Builder (landing/design ref: NASA / JPL-Caltech)',
    license: 'Procedural (Ref: NASA Public Domain)',
    url: 'https://science.nasa.gov/3d-resources/',
    details:
      'Compact 31 KB procedural PBR reconstruction (not the full NASA 3D Resources mesh). Pinned at Octavia E. Butler Landing Site (18.4447° N, 77.4508° E) with an optional planned crater-delta traverse overlay.',
  },
  {
    id: 'comet-67p-rosetta',
    category: 'model',
    title: 'Comet 67P/Churyumov–Gerasimenko Procedural Shape Reconstruction',
    source: 'Procedural PBR reconstruction (Helios Asset Builder) · ESA Rosetta Reference',
    author: 'Helios Asset Builder (orbital/shape ref: ESA Rosetta / NASA PDS)',
    license: 'Procedural (Ref: ESA / NASA Public Domain)',
    url: 'https://github.com/nasa/NASA-3D-Resources',
    details:
      'Compact 100 KB procedural bilobed contact-binary mesh (Helios Asset Builder, replacing 132M-facet CNES archival scan). J2000 elements: a=3.463 AU, e=0.641, i=7.04°, 6.44 yr, 12.4h spin, 52° obliquity.',
  },
  {
    id: 'itokawa-model',
    category: 'model',
    title: '25143 Itokawa Asteroid Procedural Shape Reconstruction',
    source: 'Procedural PBR reconstruction (Helios Asset Builder) · JAXA Hayabusa Reference',
    author: 'Helios Asset Builder (orbital/shape ref: JAXA Hayabusa / NASA PDS)',
    license: 'Procedural (Ref: NASA/PDS)',
    url: 'https://science.nasa.gov/3d-resources/',
    details:
      'Compact 77 KB procedural Apollo-class rubble-pile asteroid mesh (Helios Asset Builder; a=1.324 AU, e=0.280, i=1.62°, 12.132h rotation, −89° retrograde axial tilt).',
  },
  {
    id: 'chandra-intensity-relief-vs-volumetric',
    category: 'model',
    title: 'Chandra X-Ray 3D Supernova Remnants (Intensity-Relief vs Volumetric)',
    source: 'NASA/CXC/SAO · Smithsonian Voyager',
    author: 'Sal Orlando (INAF) · NASA/CXC/SAO',
    license: 'CC0 1.0 / Public Domain',
    url: 'https://chandra.harvard.edu/photo/2025/3dmodels/more.html',
    details:
      'Distinguishes physically simulated 3D volumetric MHD remnant shells (Vela, Cas A — Sal Orlando, INAF) from 2D intensity-relief projections.',
  },
  {
    id: 'spitzer-milkyway-roadmap',
    category: 'texture',
    title: 'Milky Way Barred-Spiral Galactic Map (ssc2008-10a)',
    source: 'NASA / JPL-Caltech / Spitzer Science Center',
    author: 'Robert Hurt (SSC-Caltech)',
    license: 'Public Domain (NASA/JPL-Caltech)',
    url: 'https://www.spitzer.caltech.edu/image/ssc2008-10a-the-milky-way-galaxy',
    details:
      'Unannotated face-on Milky Way barred-spiral artist concept (cropped to center galaxy disk, bottom caption removed) blended onto the warped 3D galactic disk shader.',
  },
  {
    id: 'human-visualization-credits',
    category: 'catalog',
    title: 'Astrophysical Visualization & Science Communication Credits',
    source: 'Community & Observatory Contributors',
    author: 'Bonne & Krawczyk (Tactile Universe) · Sal Orlando · Crawford & Hustak · MacRobert / Sinnott / Fienberg',
    license: 'Attribution',
    url: 'https://www.eso.org/public/',
    details:
      'Credits foundational scientific visualization work referenced by Helios: Bonne & Krawczyk (Tactile Universe), Sal Orlando (INAF / Vela MHD), Crawford & Hustak (STScI), and Alan MacRobert / Roger Sinnott / Richard Tresch Fienberg (Sky & Telescope).',
  },
  // ── Catalogs & Ephemerides ──
  {
    id: 'astronomy-engine',
    category: 'catalog',
    title: 'astronomy-engine (VSOP87 / ELP Orbital & Eclipse Solver)',
    source: 'cosinekitty/astronomy (MIT License)',
    author: 'Don Cross',
    license: 'MIT',
    url: 'https://github.com/cosinekitty/astronomy',
    details:
      'High-precision VSOP87 / ELP planetary & lunar ephemerides plus solar and lunar eclipse timing predictions.',
  },
  {
    id: 'jpl-horizons-table2',
    category: 'catalog',
    title: 'Orbital Ephemerides (3000 BC – 3000 AD)',
    source: 'NASA / JPL Solar System Dynamics — Table 2',
    author: 'E. M. Standish (JPL)',
    license: 'Public Domain (NASA/JPL)',
    url: 'https://ssd.jpl.nasa.gov/planets/approx_pos.html',
    details: 'Consistent Standish JPL Table 2a/2b Keplerian elements and secular rates with Newton–Raphson solver.',
  },
  {
    id: 'nasa-open-apis-horizons',
    category: 'catalog',
    title: 'NASA Open APIs & JPL Horizons Live Feeds',
    source: 'NASA / JPL Horizons · NeoWs · APOD · DSCOVR EPIC',
    author: 'NASA / JPL-Caltech',
    license: 'Public Domain (NASA)',
    url: 'https://ssd.jpl.nasa.gov/horizons/',
    details:
      'Live Near-Earth Objects (NeoWs), Astronomy Picture of the Day (APOD), DSCOVR EPIC Earth imagery, and live mission state vectors.',
  },
  {
    id: 'hyg-gaia-simbad',
    category: 'catalog',
    title: 'J2000 Astrometry, Stellar Neighborhood & Exoplanet Catalogues',
    source: 'Hipparcos · HYG v4 (Codeberg) · ESA Gaia DR3 · CDS SIMBAD · NASA Exoplanet Archive · ATNF',
    author: 'David Nash / AstroNexus / ESA / CDS / Caltech / CSIRO',
    license: 'CC BY-SA 4.0 (HYG ShareAlike) · Public Domain (Hipparcos/Gaia/SIMBAD)',
    url: 'https://codeberg.org/astronexus/hyg',
    details:
      'Real J2000 right ascension, declination, visual magnitude, B-V spectral colors, trigonometric parallaxes, TRAPPIST-1 periods, and ATNF pulsar spin parameters. Note: HYG v4.x (~119k+ stars; legacy GitHub mirror archived Feb 2025) is licensed CC BY-SA 4.0 ShareAlike — any derived star data bundle retains CC BY-SA 4.0 attribution and ShareAlike terms.',
  },
  {
    id: 'openspace-mit',
    category: 'catalog',
    title: 'Observatory Scenario Architecture & GlobeBrowsing Concepts',
    source: 'OpenSpace Project (MIT License)',
    author: 'OpenSpace Consortium (2014–2026)',
    license: 'MIT',
    url: 'https://github.com/OpenSpace/OpenSpace',
    details: 'Scenario profile structure and planetary WMTS layer patterns adapted under MIT license.',
  },
  {
    id: 'illustris-tng-millennium',
    category: 'catalog',
    title: 'IllustrisTNG & Millennium Cosmological Simulation References',
    source: 'TNG Collaboration / MPA Garching',
    author: 'IllustrisTNG Collaboration',
    license: 'Public Visualization Reference',
    url: 'https://www.tng-project.org/',
    details:
      'Large-scale dark-matter filament morphology and WHIM/AGN thermal shock-heating color physics informing cosmic web tiers.',
  },
  // ── Peer-Reviewed DOIs ──
  {
    id: 'cosmicflows-4',
    category: 'science-paper',
    title: 'Cosmicflows-4: 3D Supergalactic Distances & Local Volume Groups',
    source: 'ApJ 944, 94 · Tully et al. (2023)',
    author: 'R. Brent Tully et al. (2023)',
    license: 'Public Scientific Catalog',
    url: 'https://edd.ifa.hawaii.edu/',
    details:
      '3D Supergalactic distances and Local Volume groups (Virgo M87, Centaurus A, M81, M101, Ursa Major, Leo I/II, Canes Venatici).',
  },
  {
    id: 'doi-lin-2023-crab',
    category: 'science-paper',
    title: 'Crab Pulsar VLBI Distance & Proper Motion — Lin et al. (2023)',
    source: 'ApJ · DOI 10.3847/1538-4357/acdc98',
    author: 'Lin et al. (2023)',
    license: 'Peer-Reviewed Citation',
    url: 'https://doi.org/10.3847/1538-4357/acdc98',
    doi: '10.3847/1538-4357/acdc98',
    details: 'VLBI parallax 0.53 ± 0.06 mas (~6,200 (+720 / −590) ly; 1.90 +0.22/−0.18 kpc) for PSR B0531+21 (Crab Pulsar, 33.3924123 ms ATNF).',
  },
  {
    id: 'doi-siebert-st218',
    category: 'science-paper',
    title: 'Stephenson 2-18 Revised Luminosity & Radius — Siebert et al.',
    source: 'arXiv · DOI 10.48550/arXiv.2609.31362',
    author: 'Siebert et al.',
    license: 'Preprint Citation',
    url: 'https://doi.org/10.48550/arXiv.2609.31362',
    doi: '10.48550/arXiv.2609.31362',
    details:
      'Molecular circumstellar environment & SED modeling (spectrum-fit estimate, not direct interferometric diameter) yields 321,000 ± 115,000 L☉ at ~3,200 K, implying ~1,840 (+310 / −360) R☉ (~1,480–2,150 R☉).',
  },
  {
    id: 'doi-shemmer-ton618',
    category: 'science-paper',
    title: 'TON 618 Single-Epoch Virial Mass Estimate — Shemmer et al. (2004)',
    source: 'SDSS / ApJ',
    author: 'Shemmer et al. (2004)',
    license: 'Peer-Reviewed Citation',
    url: 'https://ui.adsabs.harvard.edu/',
    details: 'Single-epoch virial estimate (factor-of-several uncertainty) yielding nominal ~66 billion M☉.',
  },
] as const;

export function getCreditById(id: string): UnifiedCreditEntry | undefined {
  return UNIFIED_CREDITS_REGISTRY.find((c) => c.id === id);
}
