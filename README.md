# Helios — 3D Universe Observatory & Spacecraft Explorer

An interactive Three.js / WebGL2 astrophysical observatory spanning **8 cosmic scale tiers**—from the Solar System and clickable 56,000+ star sky catalog to the Solar Neighborhood, Milky Way, Local Group, Virgo & Laniakea Superclusters, Cosmic Web, and Observable Universe—plus exotic remnants (**Crab Pulsar**, **Scorpius X-1**, **Stephenson 2-18**), the **TON 618** quasar, live **NASA exoplanet & Solar System surface landings**, and **real NASA 3D `.glb` spacecraft**.

## Features

- **Real Ephemerides & Physics**: `astronomy-engine` (VSOP87/ELP) and JPL Table 2 orbital elements, Solar System barycenter offset, N-body perturbation indicators, dual-cone umbra/penumbra lunar eclipse shading with NASA presets, and orbital mechanics Hohmann/Lambert transfer math.
- **Live NASA / JPL / ESA Integrations**:
  - **JPL Horizons Fleet Telemetry**: Live epoch vectors for ISS, Hubble, JWST, Juno, Parker Solar Probe, and Voyager 1, plus Cassini's historical 2017-09-15 Grand Finale epoch.
  - **NASA Open APIs**: APOD, Near-Earth Objects (NeoWs), DSCOVR EPIC, NASA Image & Video Library, and NASA Exoplanet Archive TAP queries.
  - **ESA Gaia DR3 & NASA Trek WMTS Proxies**: Parameter-validated Gaia cone queries (with 64-bit string `source_id` preservation and `parallax_over_error > 10` quality cut) and allowlisted NASA Trek visual/shaded-relief WMTS tile proxying.
- **56,000+ Clickable Sky Stars**: Spatial picking with astrometry cards and epoch proper-motion propagation, alongside verified local catalog stars (`HYG` / `Gaia` / `Hipparcos`).
- **Real NASA 3D Models & Direct 1:1 Flight Sim**: Cached NASA `.glb` models for player fleet, Solar System probes, and multiplayer teammate ships; direct 1:1 PC-game cursor steering with click/`L` 360° Pointer Lock and outer-edge pan fallback.
- **Collaborative Rooms & Cloud Bookmarks**: Dual-transport multiplayer rooms—using **Firebase Firestore** automatically on serverless hosts like Vercel (or Node WebSockets via `/ws/rooms` / `VITE_WS_ORIGIN`)—with anonymous Guest or Google sign-in, 1-second buffered 3D ship interpolation, idle quota protection, optional casual room passcodes, host presenter sync, laser sky-pointer, and Firebase-persisted custom tours & shareable `?tour=` links.
- **Deep-Space & Relativistic Stages**: Milky Way barred spiral, Crab Pulsar (ATNF `33.3924123 ms` spin, 2023 VLBI `~6,200 ly`, `~30°` tilt), Scorpius X-1, Stephenson 2-18 (`~1,840 R☉` revised SED with disputed cluster membership noted), TON 618 raymarched Kerr black hole, and 3D Spacetime Metric Matrix viewer.

## Tech Stack

- **UI**: React 19, TypeScript, Tailwind CSS 4, Lucide icons, Firebase Firestore & Auth
- **3D Engine**: Three.js (`0.187+`) with `GLTFLoader`, `DRACOLoader`, `KTX2Loader`, `OrbitControls`, and custom GLSL shaders
- **Server & Serverless**: Unified proxy core (`server/apiCore.ts`), hardened Express + `ws` room server (`server.ts`, `server/wsRooms.ts`), Vercel catch-all (`api/[...path].ts`), and serverless Firestore room transport (`src/realtime/firestoreRooms.ts`)
- **Build & Test**: npm (`package-lock.json`), Vite 8, `tsx`, Node `node:test` full-stack suite

## Serverless Multiplayer (Vercel + Firebase Firestore)

When deployed to Vercel (where `/api/health` reports `wsAvailable: false` and `VITE_WS_ORIGIN` is unset), **Shared Session** routes multiplayer automatically through Firebase Firestore:

- **Sign-In Options**: **Join as Guest** (Firebase Anonymous Auth) is the primary frictionless path on serverless hosts, with **Sign in with Google** always available as a fallback.
- **Presence & Quota Protection**: Explorer presence uses a `10 s` heartbeat, a `30 s` stale peer cutoff, tab visibility recovery (`visibilitychange`), and best-effort `pagehide` cleanup. Idle ships skip redundant position/orientation writes (`0.05` world units / `0.015 rad` thresholds) and send only heartbeats to conserve Spark-tier write quotas.
- **Smooth Remote Ships**: Remote peer spacecraft buffer incoming pose snapshots and interpolate `1 s` behind (`lerp` position + `slerp` forward heading), snapping on cosmic-tier or exoplanet changes and capping extrapolation at `1.5 s`.
- **Visible Error Alerts**: Sync failures (`permission-denied`, `resource-exhausted`, `unavailable`) surface at most one alert banner per `10 s` with a **Retry** action.
- **Optional Casual Passcodes**: Hosts may enter an optional room passcode at creation time. The salted SHA-256 hash is stored in a write-only `/rooms/{roomCode}/lock/config` subdocument checked by `firestore.rules` (casual privacy only—not strong cryptographic security).
- **Rules & Console Requirements**: Enable **Anonymous** (and optionally **Google**) under Firebase Authentication → Sign-in method, add your Vercel domain under Authorized domains, and deploy `firestore.rules` to your Firestore database (`ai-studio-helios3dsolarsys-ea7fe6f3-3cd3-49ac-bfa1-6688ef4a3b90`).

## Getting Started

```bash
# Install dependencies (uses committed package-lock.json)
npm ci

# Start development server on port 3000
npm run dev

# Build and run production Node server (serves dist/ + /api + /ws/rooms)
npm run build
npm start

# Type-check & lint Firestore rules
npm run lint
npx eslint firestore.rules

# Run astronomy, API core, and multiplayer unit tests
npm test
```

## Controls & Keyboard Shortcuts

| Input | Action |
| --- | --- |
| `Left-drag` / `Right-drag` / `Scroll` | Orbit, pan, and zoom (`Orbit Cam`) or look around + thrust speed (`Free Fly`) |
| `W A S D` / `Q E` / `Shift` | Move camera in 3D space (`Shift` boosts speed, `Alt` precision trim in Free Fly) |
| `Space` | Play / Pause ephemeris simulation |
| `F` | Toggle `Orbit Cam` / `Free Fly` 6-DOF camera |
| `M` | Switch between `Solar System` and `Milky Way` |
| `X` | Toggle Volumetric `3D Spacetime Matrix Viewer` |
| `G` | Toggle Solar System `Gravity Well` |
| `V` | Toggle velocity, gravity & N-body perturbation vectors |
| `C` | Toggle 3D constellations (Milky Way view) |
| `H` | Collapse / Expand bottom navigation dock |
| `Esc` | Return to active stage overview |

## Data, Textures & Credits

- **Orbital Ephemerides**: NASA / JPL Solar System Dynamics — *"Approximate Positions of the Planets"* Table 2 (`3000 BC – 3000 AD`, Standish).
- **Planetary & Lunar Textures**: [Solar System Scope](https://www.solarsystemscope.com/textures/) (licensed under **CC BY 4.0**) and [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/search) (MESSENGER, LRO, Viking/MOLA public domain datasets).
- **Spacecraft & Small-Body 3D Models**: [NASA 3D Resources](https://science.nasa.gov/3d-resources/) (public domain).
- **Star Catalog**: [HYG Star Database](https://github.com/astronexus/HYG-Database) bright stars alongside J2000 navigation anchor stars.

See [`ASSETS.md`](./ASSETS.md) for optional 4K/2K texture, KTX2, Draco GLB, and star-catalog upgrade instructions.
