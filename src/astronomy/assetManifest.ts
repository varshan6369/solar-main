export type AssetKind = 'model' | 'texture' | 'reference';
export type AssetLoaderType = 'gltf' | 'stl' | 'texture' | 'reference-only';

export interface AssetManifestEntry {
  id: string;
  targetId: string;
  targetName: string;
  name: string;
  kind: AssetKind;
  loader: AssetLoaderType;
  /** Public runtime path served by Vite/Vercel (e.g. /assets/models/vela_remnant.glb), or null for reference-only entries */
  runtimePath: string | null;
  /** Exact repository file path for manual placement (e.g. /public/assets/models/vela_remnant.glb) */
  localPath: string | null;
  /** Optional 8K upgrade runtime path (e.g. /assets/textures/8k_sun.jpg) */
  optional8kRuntimePath?: string;
  /** Optional 8K upgrade repository path */
  optional8kLocalPath?: string;
  /** Verified external download or attribution page URL */
  sourceUrl: string;
  author: string;
  license: string;
  creditLine: string;
  manualDownload: boolean;
  optional?: boolean;
  notes: string;
}

/**
 * Verified CC0 / CC BY / public-domain asset manifest for Lucifer-solar (Helios).
 * All assets are lazy-loaded from /public/assets/... and gracefully fall back
 * to physics-driven procedural shaders when absent.
 */
export const STELLAR_ASSET_MANIFEST: readonly AssetManifestEntry[] = [
  // ── 3D MODELS ─────────────────────────────────────────────────────────────
  {
    id: 'vela-remnant-glb',
    targetId: 'vela-pulsar',
    targetName: 'Vela Pulsar',
    name: 'Vela Supernova Remnant 3D Model (Chandra)',
    kind: 'model',
    loader: 'gltf',
    runtimePath: '/assets/models/vela_remnant.glb',
    localPath: '/public/assets/models/vela_remnant.glb',
    sourceUrl: 'https://www.si.edu/object/3d/vela%3A414a42d3-7445-46c8-a57d-9418738ea167',
    author: 'S. Orlando (INAF) / Smithsonian Voyager',
    license: 'CC0 1.0',
    creditLine: 'Vela Remnant 3D data: NASA/CXC/SAO, S. Orlando (INAF), Smithsonian Voyager (CC0)',
    manualDownload: true,
    notes:
      'Download low-res GLB from Smithsonian Voyager. Light-year-scale ejecta + blast wave + jets shell centered around the procedural ~12 km neutron star.',
  },
  {
    id: 'vela-chandra-stl',
    targetId: 'vela-pulsar',
    targetName: 'Vela Pulsar',
    name: 'Chandra Vela Ejecta / Blastwave STL',
    kind: 'model',
    loader: 'stl',
    runtimePath: '/assets/models/vela_chandra.stl',
    localPath: '/public/assets/models/vela_chandra.stl',
    sourceUrl: 'https://chandra.harvard.edu/deadstar/vela.html',
    author: 'NASA/CXC/SAO + S. Orlando (INAF)',
    license: 'Public Domain (NASA/CXC)',
    creditLine: 'Chandra Vela STL: NASA/CXC/SAO + S. Orlando (INAF)',
    manualDownload: true,
    optional: true,
    notes: 'Optional source STL of the Vela ejecta and blast wave.',
  },
  {
    id: 'chandra-optional-extras',
    targetId: 'overview',
    targetName: 'Optional Remnants',
    name: 'Chandra 3D Models Archive (Cas A, G292.0+1.8, Cygnus Loop, BP Tau)',
    kind: 'reference',
    loader: 'reference-only',
    runtimePath: null,
    localPath: null,
    sourceUrl: 'https://chandra.harvard.edu/photo/2025/3dmodels/more.html',
    author: 'NASA/CXC/SAO',
    license: 'Public Domain (NASA/CXC)',
    creditLine: 'Optional real-data 3D models: NASA/CXC/SAO 3D Archive',
    manualDownload: false,
    optional: true,
    notes: 'Optional extra GLB/OBJ/STL models from real Chandra observational data.',
  },
  {
    id: 'trappist1-sketchfab-glb',
    targetId: 'trappist-1',
    targetName: 'TRAPPIST-1',
    name: 'The Planetary System of TRAPPIST-1 (GLB)',
    kind: 'model',
    loader: 'gltf',
    runtimePath: '/assets/models/trappist1_system.glb',
    localPath: '/public/assets/models/trappist1_system.glb',
    sourceUrl:
      'https://sketchfab.com/3d-models/the-planetary-system-of-trappist-1-86d44268492045c7ae1b0fde81b2344a',
    author: 'Ignazio Pillitteri',
    license: 'CC BY 4.0',
    creditLine: 'TRAPPIST-1 3D system: Ignazio Pillitteri via Sketchfab (CC BY 4.0)',
    manualDownload: true,
    optional: true,
    notes:
      'Requires Sketchfab login. Scaled orbits and artistic planetary surfaces; falls back to live 7-planet orbital simulation.',
  },
  {
    id: 'betelgeuse-sketchfab-glb',
    targetId: 'betelgeuse',
    targetName: 'Betelgeuse',
    name: 'Betelgeuse 3D Model (Artistic GLB)',
    kind: 'model',
    loader: 'gltf',
    runtimePath: '/assets/models/betelgeuse_artistic.glb',
    localPath: '/public/assets/models/betelgeuse_artistic.glb',
    sourceUrl: 'https://sketchfab.com/3d-models/betelgeuse-368003817caf4673b2e0ab2eff94d073',
    author: 'ajkling',
    license: 'CC BY 4.0',
    creditLine: 'Betelgeuse artistic 3D model: ajkling via Sketchfab (CC BY 4.0)',
    manualDownload: true,
    optional: true,
    notes:
      'Requires Sketchfab login. Optional artistic mesh layered when present; default uses ALMA-informed 2–3 giant-cell boiling shader.',
  },
  {
    id: 'vela-pulsar-stylized-glb',
    targetId: 'vela-pulsar',
    targetName: 'Vela Pulsar',
    name: 'Vela Pulsar Stylized Fallback (GLB)',
    kind: 'model',
    loader: 'gltf',
    runtimePath: '/assets/models/vela_pulsar_stylized.glb',
    localPath: '/public/assets/models/vela_pulsar_stylized.glb',
    sourceUrl: 'https://sketchfab.com/3d-models/vela-pulsar-8134a8506f904b158e8ecc121b634d97',
    author: 'Rudy On',
    license: 'CC BY 4.0',
    creditLine: 'Vela Pulsar stylized 3D model: Rudy On via Sketchfab (CC BY 4.0)',
    manualDownload: true,
    optional: true,
    notes:
      'Requires Sketchfab login. Used only if vela_remnant.glb is absent; otherwise falls back to procedural Chandra-inspired PWN.',
  },

  // ── OBSERVATIONAL TEXTURES ────────────────────────────────────────────────
  {
    id: 'sol-sdo-texture',
    targetId: 'sol',
    targetName: 'Sol (Sun)',
    name: 'Solar Photosphere 2K / 8K (NASA SDO-based)',
    kind: 'texture',
    loader: 'texture',
    runtimePath: '/assets/textures/2k_sun.jpg',
    localPath: '/public/assets/textures/2k_sun.jpg',
    optional8kRuntimePath: '/assets/textures/8k_sun.jpg',
    optional8kLocalPath: '/public/assets/textures/8k_sun.jpg',
    sourceUrl: 'https://www.solarsystemscope.com/textures/',
    author: 'Solar System Scope / INOVE (NASA SDO data)',
    license: 'CC BY 4.0',
    creditLine: 'Sun texture: Solar System Scope / INOVE, based on NASA SDO imagery (CC BY 4.0)',
    manualDownload: true,
    notes: 'Default 2K texture; optional 8K texture loads on demand when 8K mode is toggled.',
  },
  {
    id: 'luhman16b-doppler-map',
    targetId: 'luhman-16',
    targetName: 'Luhman 16B',
    name: 'Luhman 16B VLT Doppler Surface Weather Map',
    kind: 'texture',
    loader: 'texture',
    runtimePath: '/assets/textures/luhman16b_map.jpg',
    localPath: '/public/assets/textures/luhman16b_map.jpg',
    sourceUrl: 'https://crossfield.ku.edu/luhman16.shtml',
    author: 'I. Crossfield (MPIA) — VLT/CRIRES',
    license: 'Scientific Public Release / Attribution',
    creditLine: 'Luhman 16B Doppler weather map: I. Crossfield / MPIA (VLT/CRIRES)',
    manualDownload: true,
    notes:
      'First brown-dwarf weather map (Mercator projection). Wrapped on sphere and recolored dull magenta/ochre where bright regions represent deep cloud gaps.',
  },
  {
    id: 'luhman16b-eso-release',
    targetId: 'luhman-16',
    targetName: 'Luhman 16B',
    name: 'Luhman 16B ESO Doppler Map Release (eso1404)',
    kind: 'reference',
    loader: 'reference-only',
    runtimePath: null,
    localPath: null,
    sourceUrl: 'https://www.eso.org/public/news/eso1404/',
    author: 'ESO / I. Crossfield',
    license: 'CC BY 4.0',
    creditLine: 'ESO release eso1404: ESO / I. Crossfield (CC BY 4.0)',
    manualDownload: false,
    notes: 'CC BY 4.0 ESO distribution of the Luhman 16B surface weather map.',
  },
  {
    id: 'geminga-pwn-chandra',
    targetId: 'geminga',
    targetName: 'Geminga',
    name: 'Geminga Pulsar Wind Nebula (Chandra X-ray)',
    kind: 'texture',
    loader: 'texture',
    runtimePath: '/assets/textures/geminga_pwn.jpg',
    localPath: '/public/assets/textures/geminga_pwn.jpg',
    sourceUrl: 'https://chandra.si.edu/photo/2017/geminga/',
    author: 'NASA/CXC/Penn State/B. Posselt et al.',
    license: 'Public Domain (NASA/CXC)',
    creditLine: 'Geminga PWN X-ray texture: NASA/CXC (Chandra, 2017)',
    manualDownload: true,
    notes:
      'Rendered as additive billboard sprites representing the 2 lateral tails + 1 axial tail around the radio-quiet gamma pulsar.',
  },

  // ── OBSERVATIONAL & COLOR REFERENCES (NOT WRAPPED LITERALLY) ─────────────
  {
    id: 'betelgeuse-alma-2017',
    targetId: 'betelgeuse',
    targetName: 'Betelgeuse',
    name: 'Betelgeuse Resolved ALMA Surface Image (potw1726a)',
    kind: 'reference',
    loader: 'reference-only',
    runtimePath: null,
    localPath: null,
    sourceUrl: 'https://www.eso.org/public/images/potw1726a/',
    author: 'ALMA (ESO/NAOJ/NRAO)',
    license: 'CC BY 4.0',
    creditLine: 'Betelgeuse ALMA reference (potw1726a): ALMA (ESO/NAOJ/NRAO) (CC BY 4.0)',
    manualDownload: false,
    notes: 'Color/morphology reference driving the procedural 2–3 giant convection-cell shader (not literally wrapped).',
  },
  {
    id: 'betelgeuse-alma-2026',
    targetId: 'betelgeuse',
    targetName: 'Betelgeuse',
    name: 'Betelgeuse Resolved ALMA Image (potw2634a)',
    kind: 'reference',
    loader: 'reference-only',
    runtimePath: null,
    localPath: null,
    sourceUrl: 'https://www.eso.org/public/images/potw2634a/',
    author: 'ALMA (ESO/NAOJ/NRAO)',
    license: 'CC BY 4.0',
    creditLine: 'Betelgeuse ALMA reference (potw2634a): ALMA (ESO/NAOJ/NRAO) (CC BY 4.0)',
    manualDownload: false,
    notes: 'Asymmetric convective plume and dust-envelope reference (not literally wrapped).',
  },
  {
    id: 'wise0855-nasa-reference',
    targetId: 'wise-0855',
    targetName: 'WISE 0855-0714',
    name: 'WISE 0855 Water-Ice Clouds Reference (NASA/JPL)',
    kind: 'reference',
    loader: 'reference-only',
    runtimePath: null,
    localPath: null,
    sourceUrl:
      'https://science.nasa.gov/universe/exoplanets/astronomers-find-water-clouds-in-cold-jupiter-like-object/',
    author: 'NASA / JPL-Caltech',
    license: 'Public Domain (NASA)',
    creditLine: 'WISE 0855 cloud-band color reference: NASA / JPL-Caltech',
    manualDownload: false,
    notes: 'Color reference only for the JWST false-color infrared and visible near-black plum dual modes.',
  },
];

export const MANUAL_DOWNLOAD_CHECKLIST: readonly AssetManifestEntry[] =
  STELLAR_ASSET_MANIFEST.filter((item) => item.manualDownload);

export function getAssetsForTarget(targetId: string): AssetManifestEntry[] {
  return STELLAR_ASSET_MANIFEST.filter((item) => item.targetId === targetId);
}
