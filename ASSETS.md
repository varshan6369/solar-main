# Helios — Real-Mission & Open Astrophysics Asset Pipeline

Helios loads external planetary textures, normal maps, compressed `.ktx2` / Draco `.glb` spacecraft models, and catalog star data from `public/` whenever present, falling back seamlessly to bundled textures and procedural models when optional high-res packs are not installed.

> **No AI-generated planetary textures**: All maps listed below come exclusively from NASA, USGS Astrogeology, Solar System Scope (CC BY 4.0), and the HYG Astronomical Database.

---

## 1. Planetary Textures (`public/textures/`)

### Recommended Primary Pack — Solar System Scope (CC BY 4.0)
- **Source**: <https://www.solarsystemscope.com/textures/>
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Resolution Targets**:
  - **4K (`4096×2048`)** for Earth & Moon
  - **2K (`2048×1024`)** for Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, and ring strips

| Body | Map Type | Target Filename (`public/textures/`) | Source Pack File / Notes |
| --- | --- | --- | --- |
| **Mercury** | Albedo | `mercury.jpg` (or `.ktx2`) | `2k_mercury.jpg` |
| Mercury | Normal Map | `mercury_normal.ktx2` / `mercury_normal.jpg` | Derived from USGS MESSENGER DEM (preferred over `mercurybump.jpg`) |
| **Venus** | Albedo | `venusmap.jpg` (or `.ktx2`) | `2k_venus_surface.jpg` |
| Venus | Cloud / Atmosphere | `venus_atmosphere.jpg` (or `.ktx2`) | `2k_venus_atmosphere.jpg` |
| Venus | Normal Map | `venus_normal.ktx2` / `venus_normal.jpg` | Derived from Magellan SAR topography (preferred over `venusbump.jpg`) |
| **Earth** | Day Albedo | `earth_daymap.jpg` (or `.ktx2`) | `8k_earth_daymap.jpg` → resized to `4096×2048` |
| Earth | Night Lights | `earth_nightmap.jpg` (or `.ktx2`) | `8k_earth_nightmap.jpg` → resized to `4096×2048` (dark-side masked) |
| Earth | Normal Map | `earth_normalmap.jpg` (or `.ktx2`) | `8k_earth_normal_map.tif` → resized to `4096×2048` |
| Earth | Specular / Ocean Mask | `earth_specularmap.jpg` (or `.ktx2`) | `8k_earth_specular_map.tif` → resized to `4096×2048` |
| Earth | Cloud Layer | `earth_atmosphere.jpg` (or `.ktx2`) | `8k_earth_clouds.jpg` → resized to `4096×2048` |
| **Moon** | Albedo | `moon.jpg` (or `.ktx2`) | `8k_moon.jpg` → resized to `4096×2048` |
| Moon | Normal Map | `moon_normal.ktx2` / `moon_normal.jpg` | Derived from LRO LOLA DEM (preferred over `moonbump.jpg`) |
| **Mars** | Albedo | `marsmap.jpg` (or `.ktx2`) | `2k_mars.jpg` or `8k_mars.jpg` → `2048×1024` |
| Mars | Normal Map | `mars_normal.ktx2` / `mars_normal.jpg` | `mars_normal.jpg` from MOLA DEM (preferred over `marsbump.jpg`) |
| **Jupiter** | Albedo | `jupiter.jpg` (or `.ktx2`) | `2k_jupiter.jpg` |
| **Saturn** | Albedo | `saturnmap.jpg` (or `.ktx2`) | `2k_saturn.jpg` |
| Saturn | Ring Alpha / Color Strip | `saturn_ring.png` (or `.ktx2`) | `2k_saturn_ring_alpha.png` (1D radial strip or normalized 2D ring) |
| **Uranus** | Albedo | `uranus.jpg` (or `.ktx2`) | `2k_uranus.jpg` |
| Uranus | Ring Alpha / Color Strip | `uranus_ring.png` (or `.ktx2`) | `uranus_ring.png` (normalized to radial strip at runtime) |
| **Neptune** | Albedo | `neptune.jpg` (or `.ktx2`) | `2k_neptune.jpg` |

### High-Resolution USGS Astrogeology Mosaics (Optional Upgrades)
- **Source Portal**: <https://astrogeology.usgs.gov/search>
- **MESSENGER Mercury MDIS Global Mosaic + MLA DEM**:
  `https://astrogeology.usgs.gov/search/map/mercury_messenger_mdis_global_mosaic_665m`
- **Lunar Reconnaissance Orbiter (LRO) WAC Global Mosaic + LOLA DEM**:
  `https://astrogeology.usgs.gov/search/map/moon_lro_wac_global_mosaic_100m`
- **Mars Viking / MGS MOLA Colorized & Elevation Mosaics**:
  `https://astrogeology.usgs.gov/search/map/mars_viking_mdim21_global_mosaic`

---

## 2. Spacecraft & Small-Body 3D Models (`public/models/`)

| Asset | Target Filename | Source URL (NASA 3D Resources / Public Domain) | Size Budget |
| --- | --- | --- | --- |
| **International Space Station** | `public/models/iss.glb` | <https://science.nasa.gov/3d-resources/international-space-station/> (`github.com/nasa/NASA-3D-Resources`) | `< 500 KB` |
| **James Webb Space Telescope** | `public/models/jwst.glb` | <https://science.nasa.gov/3d-resources/james-webb-space-telescope/> | `< 500 KB` |
| **Juno Orbiter** | `public/models/juno.glb` | <https://science.nasa.gov/3d-resources/juno/> | `< 500 KB` |
| **Voyager 1** | `public/models/voyager1.glb` | <https://science.nasa.gov/3d-resources/voyager/> | `< 500 KB` |
| **Phobos** (bundled) | `public/models/phobos.glb` | NASA / MRO photogrammetric shape model | Target `< 300 KB` after Draco + Simplify |
| **Deimos** (bundled) | `public/models/deimos.glb` | NASA / Viking photogrammetric shape model | Target `< 300 KB` after Draco + Simplify |
| **Asteroid Pack** (bundled) | `public/models/asteroidPack.glb` | Small-body asteroid mesh pack | Draco + KTX2 compatible |

---

## 3. Astronomical Star Catalog (`public/data/hyg_bright.json`)

- **Source**: HYG Database (`hygdata_v3.csv` / AstroNexus) — <https://github.com/astronexus/HYG-Database>
- **Target Path**: `public/data/hyg_bright.json`
- **Format**: JSON array of bright stars (`mag <= 6.0`, up to 5,000 entries):
  ```json
  [
    { "raHours": 6.752477, "decDeg": -16.716116, "mag": -1.46, "ci": 0.00 }
  ]
  ```
- **Fallback**: Until `hyg_bright.json` is placed in `public/data/`, Helios automatically seeds 42 exact J2000 bright navigation stars (Sirius, Canopus, Rigil Kentaurus, Arcturus, Vega, Capella, Rigel, Procyon, Betelgeuse, Polaris, etc.) transformed to J2000 Ecliptic coordinates alongside the 56,000-star galactic distribution.

---

## 4. Optimization & Compression Pipeline (`@gltf-transform/cli` + KTX-Software)

`src/three/repoAssets.ts` initializes both `DRACOLoader` (`/draco/`) and `KTX2Loader` (`/basis/`), and automatically probes `.ktx2` companions before falling back to `.jpg` / `.png`.

Install optimization tools globally or with `npx`:

```bash
npm install -g @gltf-transform/cli
```

### A. Resize & Transcode Planetary Textures to KTX2 (UASTC for Normals, ETC1S for Albedo)

```bash
# 4K Earth & Moon
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 \
  public/textures/earth_daymap.ktx2 raw/8k_earth_daymap.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 --assign_oetf linear \
  public/textures/earth_normalmap.ktx2 raw/8k_earth_normal_map.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 \
  public/textures/moon.ktx2 raw/8k_moon.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 --assign_oetf linear \
  public/textures/moon_normal.ktx2 raw/moon_lro_normal.png

# 2K Rocky & Gas Giant Maps
for name in mercury venusmap marsmap jupiter saturnmap uranus neptune; do
  toktx --t2 --encode etc1s --qlevel 192 --genmipmap --resize 2048x1024 \
    "public/textures/${name}.ktx2" "raw/${name}.png"
done

for nrm in mercury_normal venus_normal mars_normal; do
  toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 2048x1024 --assign_oetf linear \
    "public/textures/${nrm}.ktx2" "raw/${nrm}.png"
done
```

### B. Simplify & Compress Phobos / Deimos (`< 300 KB`) and Spacecraft (`< 500 KB`)

```bash
# Small rocky moons (< 300 KB)
gltf-transform simplify raw/phobos.glb /tmp/phobos_simp.glb --ratio 0.22 --error 0.002
gltf-transform resize /tmp/phobos_simp.glb /tmp/phobos_res.glb --width 1024 --height 1024
gltf-transform ktx2 /tmp/phobos_res.glb /tmp/phobos_ktx.glb --slots "{baseColorTexture,normalTexture}"
gltf-transform draco /tmp/phobos_ktx.glb public/models/phobos.glb --method edgebreaker

gltf-transform simplify raw/deimos.glb /tmp/deimos_simp.glb --ratio 0.25 --error 0.002
gltf-transform resize /tmp/deimos_simp.glb /tmp/deimos_res.glb --width 1024 --height 1024
gltf-transform ktx2 /tmp/deimos_res.glb /tmp/deimos_ktx.glb --slots "{baseColorTexture,normalTexture}"
gltf-transform draco /tmp/deimos_ktx.glb public/models/deimos.glb --method edgebreaker

# NASA Spacecraft GLBs (< 500 KB each)
for craft in iss jwst juno voyager1; do
  gltf-transform simplify "raw/${craft}.glb" "/tmp/${craft}_simp.glb" --ratio 0.35 --error 0.0015
  gltf-transform resize "/tmp/${craft}_simp.glb" "/tmp/${craft}_res.glb" --width 1024 --height 1024
  gltf-transform ktx2 "/tmp/${craft}_res.glb" "/tmp/${craft}_ktx.glb"
  gltf-transform draco "/tmp/${craft}_ktx.glb" "public/models/${craft}.glb" --method edgebreaker
done
```

---

## 5. PR 4 & PR 5 Verified Assets, Shaders, Citations & Disclosures

Synced verbatim with `src/astronomy/creditsRegistry.ts` and the in-app Credits modal.

### Deep-Space IBL, Shaders & Atmospheric Scattering
- **NASA/GSFC SVS · ESA/Gaia/DPAC — Deep Star Maps 2020** (<https://svs.gsfc.nasa.gov/4851/>): Public Domain. Local runtime file: `public/textures/svs_milkyway_1k.exr` (`1024×512` IEEE half-float OpenEXR, ZIPS compressed, measured **407 KB**). Replaces white studio `RoomEnvironment`. Paired with `0.03–0.08` fill light disclosed as: `Visualization fill light — not physical illumination`.
- **Poly Haven CC0 Night Skies** (<https://polyhaven.com/hdris/night>): CC0 1.0. Terrestrial ground-based night skies contain horizon airglow/scatter and remain **OFF by default** (opt-in Earth-analog preset only).
- **Dimev/atmosphere-shader** (<https://github.com/Dimev/atmosphere-shader>): **MIT License** — `Copyright (c) 2019 Dimas "Dimev", "Skythedragon" Leenman`.
- **wwwtyro/glsl-atmosphere** (<https://github.com/wwwtyro/glsl-atmosphere>): Unlicense (Public Domain). Used for dual-mesh Rayleigh/Mie tiers (`16/8`, `8/4`, `4/2`) and Mars butterscotch dust sky dome (Moon remains sky-dome-free vacuum).

### Elevation DEMs (`public/textures/`) & Surface Disclosures
- **Mars MOLA 463m / MOLA-HRSC 200m Blended DEM** (<https://astrogeology.usgs.gov/search/map/mars_mgs_mola_dem_463m>, <https://astrogeology.usgs.gov/search/map/mars_mgs_mola_mex_hrsc_blended_dem_global_200m>): Public Domain (NASA / USGS Astrogeology / PDS). Local runtime file: `public/textures/mars_mola_2k_rg8.png` (`2048×1024` RG8 packed 16-bit, measured **2,516,724 bytes / 2.40 MB**).
- **Moon LRO LOLA Elevation Relief** (<https://pds-geosciences.wustl.edu/missions/lro/lola.htm>): Public Domain (NASA / PDS). Local runtime file: `public/textures/moon_lola_2k_rg8.png` (`2048×1024` RG8 packed 16-bit, measured **2,839,962 bytes / 2.71 MB**).
- **Topography Atlas of Space** (<https://github.com/eleanorlutz/topography_atlas_of_space>): Eleanor Lutz conversion guide reference.
- **Surface Landing Mode**: Macro 2K global DEM (`~10.4 km/px` Mars, `~5.3 km/px` Moon) blended with procedural centimeter-to-meter regolith detail normal & roughness.
- **Solar System Scope Dwarf Maps (`ceres.jpg`, `haumea.jpg`, `makemake.jpg`, `eris.jpg`)**: **Fictional artist surface texture (Solar System Scope)** (CC BY 4.0, <https://www.solarsystemscope.com/textures/>, mirror <https://commons.wikimedia.org/wiki/Category:Solar_System_Scope>).

### PR 5 Missions & Small-Body GLBs (`public/models/`, All `< 400 KB` — Procedural PBR Reconstructions)
- **Europa Clipper** (`public/models/europa_clipper.glb`, measured **28,220 bytes**, **Procedural PBR reconstruction — Helios Asset Builder**): design/mission ref <https://science.nasa.gov/missions/europa-clipper/europa-clipper-resources/europa-clipper-downloadable-3d-model/> — `"In cruise · Arrives Jupiter April 11, 2030"` (post–Dec 3, 2026 Earth gravity assist) + dashed `"Planned 2030+ tour (49 Europa flybys)"`.
- **Mars 2020 Perseverance Rover** (`public/models/perseverance.glb`, measured **31,236 bytes**, **Procedural PBR reconstruction — Helios Asset Builder**): design/landing ref <https://science.nasa.gov/3d-resources/> — `"Jezero Crater — Octavia E. Butler Landing Site"` (`18.4447° N, 77.4508° E`) + optional planned crater-delta traverse.
- **Comet 67P/Churyumov–Gerasimenko** (`public/models/67p.glb`, measured **100,028 bytes**, **Procedural PBR reconstruction — Helios Asset Builder**): orbital/shape ref <https://github.com/nasa/NASA-3D-Resources> (`a=3.463 AU, e=0.641, i=7.04°`, `6.44 yr`, `12.4h`, `52°`, replacing 132M-facet CNES scan).
- **25143 Itokawa** (`public/models/itokawa.glb`, measured **76,696 bytes**, **Procedural PBR reconstruction — Helios Asset Builder**): orbital/shape ref <https://science.nasa.gov/3d-resources/> (`a=1.324 AU, e=0.280, i=1.62°`, `12.132h`, retrograde `−89°`).

### Human Credits, Remnant Disclosures & Peer-Reviewed DOIs
- **Astrophysical Visualization Contributors**: Bonne & Krawczyk (Tactile Universe) · Sal Orlando (INAF / Vela MHD) · Crawford & Hustak (STScI) · Alan MacRobert / Roger Sinnott / Richard Tresch Fienberg (Sky & Telescope).
- **Chandra 3D Remnants**: Explicitly distinguishes **volumetric** 3D MHD simulations (Vela, Cas A) from **intensity-relief** projections.
- **Crab Pulsar (`PSR B0531+21`)**: *Lin et al. (2023)* — DOI `10.3847/1538-4357/acdc98` (`0.53 ± 0.06 mas`, `~6,200 (+720 / −590) ly`, `1.90 +0.22/−0.18 kpc`, `33.3924123 ms` ATNF).
- **Stephenson 2-18 (`RSGC2-18`)**: *Siebert et al.* — DOI `10.48550/arXiv.2609.31362` (`321,000 ± 115,000 L☉` at `~3,200 K`, implying `~1,840 (+310 / −360) R☉`; spectrum-fit estimate).
- **TON 618**: `Single-epoch virial estimate (factor-of-several uncertainty)` (Shemmer et al. 2004).
- **Comet Borealis (Fictional)**: `speculative: true` — `Illustrative — not observed`.

