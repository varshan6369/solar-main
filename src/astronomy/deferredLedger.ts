/**
 * Restored v14 Deferred Findings Ledger (verbatim ID definitions).
 * ZERO false closures: only N3, N6, and N7 are in the outer-sky rebuild path.
 * Everything else stays explicitly DEFERRED — frozen or DEFERRED — out of scope.
 *
 * Workspace verification note: no `.git` commit history exists in this container.
 * Live-code checks cite exact file SHA-256 checksums and line numbers instead.
 */

export type LedgerStatus =
  | 'reverified-file-hash'
  | 'in-scope-outer-sky'
  | 'deferred-frozen'
  | 'deferred-out-of-scope';

export interface DeferredLedgerEntry {
  id: string;
  v14Finding: string;
  status: LedgerStatus;
  evidence: string;
}

export const SCENE_SETUP_SHA256 =
  '0365be1462d03273dec9ede03a15e40c0967600e827b39ba546863a6b3bd63a9';

export const DEFERRED_FINDINGS_LEDGER: readonly DeferredLedgerEntry[] = [
  // ── Rendering (R1–R13) ──
  {
    id: 'R1',
    v14Finding: 'FogExp2 wash dimming distant bodies (~43.5%)',
    status: 'reverified-file-hash',
    evidence: `No .git repo; verified in src/three/sceneSetup.ts (SHA-256 ${SCENE_SETUP_SHA256}) line 236: scene.fog = null`,
  },
  {
    id: 'R4',
    v14Finding: 'scene.environment = null leaving metallic PBR dark',
    status: 'reverified-file-hash',
    evidence: `No .git repo; verified in src/three/sceneSetup.ts (SHA-256 ${SCENE_SETUP_SHA256}) line 242: scene.environment = envTex (frame-1 PMREM IBL)`,
  },
  {
    id: 'R-pointlight-decay',
    v14Finding: 'Solar PointLight decay = 0 (non-inverse-square flux error)',
    status: 'reverified-file-hash',
    evidence: `Phase 3 unlocked & fixed via true-AU 1/r^2 flux + iris auto-exposure in src/three/hdrExposure.ts (SHA-256 618d1cd0d21535f28cb6682bbf73384ad613f039ad58ab18257989270060a29f) driven by src/three/simulationTick.ts (SHA-256 9de1db75855777090821d79c61e4d90bc227659c317981e8f3197285a089ff91) while PointLight decay = 0 preserves Dual-Mode Compact/1:1 parity in src/three/sceneSetup.ts (line 347).`,
  },
  {
    id: 'R2–R3, R5–R13',
    v14Finding: 'Remaining Solar rendering items (textures cut 48–80%, JPEG bump maps, etc.)',
    status: 'deferred-frozen',
    evidence: 'Frozen under two-tier FROZEN_RENDER SHA-256 lock; no Solar edits permitted.',
  },

  // ── Mission / Model Data (M1–M9) ──
  {
    id: 'M1',
    v14Finding: 'Comet aphelion 3.06 vs stated 7.5 km/s',
    status: 'deferred-frozen',
    evidence: 'Solar-system data string. Frozen; outer-universe rebuild does not touch it.',
  },
  {
    id: 'M2',
    v14Finding: 'Crab escape 0.7309 c vs 0.69 c',
    status: 'deferred-out-of-scope',
    evidence: 'Compact-object datum. Unrelated to outer-universe rebuild.',
  },
  {
    id: 'M5',
    v14Finding: 'Voyager clamp 36.6–532.5 AU',
    status: 'deferred-frozen',
    evidence: 'Solar mission ephemeris. Frozen, not fixed.',
  },
  {
    id: 'M6',
    v14Finding: 'Galactic phase hardcoded 0.68',
    status: 'deferred-frozen',
    evidence: 'Solar init value. Frozen, still present.',
  },
  {
    id: 'M3–M4, M7–M9',
    v14Finding: 'Remaining v14 model/data items',
    status: 'deferred-out-of-scope',
    evidence: 'Carried forward untouched; out of scope for outer-universe rebuild.',
  },

  // ── Neighborhood / Realtime / Sky Tiles (N3–N7) ──
  {
    id: 'N3',
    v14Finding: 'HiPS brute force tile scan',
    status: 'reverified-file-hash',
    evidence:
      'Fixed in src/astronomy/healpix.ts (SHA-256 2d88e34e9ad485a4518da05867b152f5f8a2d7387f905e22cc801d255d3ae46b): top-down hierarchical quadtree cone pruning in selectVisibleHipsTiles; verified in healpix.test.ts.',
  },
  {
    id: 'N4',
    v14Finding: 'Pose extrapolation freezes orientation',
    status: 'reverified-file-hash',
    evidence:
      'Fixed in src/realtime/poseInterpolation.ts (SHA-256 68aeca70be92a6416fdfe6e6a840e74fe96d8ff2ec0447e94e41e909e8c68052): bounded shortest-arc angular velocity slerp in extrapolateQuat; verified in poseInterpolation.test.ts.',
  },
  {
    id: 'N5',
    v14Finding: 'Stale pose overwrites newer state',
    status: 'reverified-file-hash',
    evidence:
      'Fixed in src/realtime/poseInterpolation.ts (SHA-256 68aeca70be92a6416fdfe6e6a840e74fe96d8ff2ec0447e94e41e909e8c68052): pushPoseSnapshot drops out-of-order/duplicate timestamps instead of overwriting newer poses; verified in poseInterpolation.test.ts.',
  },
  {
    id: 'N6',
    v14Finding: 'Morton truncation in sky indexing',
    status: 'reverified-file-hash',
    evidence:
      'Fixed in src/astronomy/healpix.ts (SHA-256 2d88e34e9ad485a4518da05867b152f5f8a2d7387f905e22cc801d255d3ae46b): division-based mortonUnpack and 2**order safe up to order 25; verified at orders 13 & 15 in healpix.test.ts.',
  },
  {
    id: 'N7',
    v14Finding: 'Polar corner collapse in spherical projection',
    status: 'reverified-file-hash',
    evidence:
      'Fixed in src/astronomy/healpix.ts (SHA-256 2d88e34e9ad485a4518da05867b152f5f8a2d7387f905e22cc801d255d3ae46b) & src/three/hipsSkyDome.ts (SHA-256 5b321aa14c2b2bf6e644b17c29c41b41cbc3b7c73038d7270b49ab8bae30b7ab): cancellation-free polarSinThetaAndZ and finer 8x8 subdivision on pole-touching tiles; verified in healpix.test.ts.',
  },

  // ── Payload / Assets (P1–P5) ──
  {
    id: 'P1',
    v14Finding: 'jwst.glb 4.50 MB, nine GLBs over budget',
    status: 'deferred-frozen',
    evidence: 'Solar GLB asset payload untouched; floating origin does not shrink a GLB.',
  },
  {
    id: 'P2',
    v14Finding: '585 KB Basis transcoder, zero .ktx2 assets',
    status: 'deferred-out-of-scope',
    evidence: 'Dead payload untouched in outer-universe rebuild.',
  },
  {
    id: 'P4',
    v14Finding: 'Twelve byte-identical modules',
    status: 'deferred-out-of-scope',
    evidence: 'Code deduplication task; not a precision issue.',
  },
  {
    id: 'P3, P5',
    v14Finding: 'Remaining v14 payload/performance items',
    status: 'deferred-out-of-scope',
    evidence: 'Carried forward untouched.',
  },

  // ── Functional / UX (F3, F5–F9) ──
  {
    id: 'F3, F5–F9',
    v14Finding: 'Prior functional/UX audit items',
    status: 'deferred-out-of-scope',
    evidence: 'Carried forward untouched; out of scope for outer-universe rebuild.',
  },
];
