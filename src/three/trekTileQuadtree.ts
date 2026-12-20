/**
 * Pure multi-resolution NASA Trek WMTS surface tile quadtree scheduler.
 * Features:
 * - Subdivision & merge hysteresis (prevents tile thrashing at altitude thresholds)
 * - Camera-dot frustum prioritization
 * - Bounded LRU VRAM cache eviction (desktop & mobile safe)
 * - Pure JS with zero DOM/Three.js dependencies for deterministic unit testing
 */

export type TrekLayerId = 'moon-lro' | 'mars-mola' | 'mars-viking' | 'ceres-dawn' | 'vesta-dawn';

export interface TrekTileKey {
  layerId: TrekLayerId;
  z: number;
  r: number;
  c: number;
}

export interface TrekTileNode {
  id: string;
  layerId: TrekLayerId;
  z: number;
  r: number;
  c: number;
  /** Unit normal on sphere pointing to the tile center. */
  centerX: number;
  centerY: number;
  centerZ: number;
  /** Screen-space angular coverage estimate (pixels). */
  projectedPx: number;
}

export interface TrekLruEntry {
  id: string;
  bytes: number;
  lastUsedTick: number;
}

export interface TrekQuadtreeConfig {
  minZoom: number;
  maxZoom: number;
  splitThresholdPx: number;
  mergeThresholdPx: number;
  maxVisibleTiles: number;
  maxVramBytes: number;
}

export const DEFAULT_TREK_QUADTREE_CONFIG: TrekQuadtreeConfig = {
  minZoom: 0,
  maxZoom: 5,
  splitThresholdPx: 280,
  mergeThresholdPx: 190,
  maxVisibleTiles: 32,
  maxVramBytes: 24 * 1024 * 1024, // 24 MB strict cap
};

export function makeTrekTileId(layerId: TrekLayerId, z: number, r: number, c: number): string {
  return `${layerId}:${z}:${r}:${c}`;
}

export function buildTrekProxyUrl(layerId: TrekLayerId, z: number, r: number, c: number): string {
  return `/api/trek/tile/${layerId}/${z}/${r}/${c}`;
}

/** Equirectangular WMTS (2:1 root grid: cols = 2^(z+1), rows = 2^z) center normal. */
export function trekTileCenterNormal(z: number, r: number, c: number): [number, number, number] {
  const rows = 1 << z;
  const cols = 1 << (z + 1);
  const u = (c + 0.5) / cols;
  const v = (r + 0.5) / rows;
  const lon = u * Math.PI * 2 - Math.PI;
  const lat = Math.PI * 0.5 - v * Math.PI;
  const cosLat = Math.cos(lat);
  return [cosLat * Math.cos(lon), Math.sin(lat), -cosLat * Math.sin(lon)];
}

/**
 * Selects the optimal visible Trek tile set using hysteresis (`splitThresholdPx` vs
 * `mergeThresholdPx` against `previouslySplitIds`), prioritized by camera facing dot product.
 */
export function selectVisibleTrekTiles(params: {
  layerId: TrekLayerId;
  cameraDirFromBody: [number, number, number];
  bodyPixelDiameter: number;
  previouslySplitIds: ReadonlySet<string>;
  config?: TrekQuadtreeConfig;
}): { tiles: TrekTileNode[]; nextSplitIds: Set<string> } {
  const cfg = params.config ?? DEFAULT_TREK_QUADTREE_CONFIG;
  const [cx, cy, cz] = params.cameraDirFromBody;
  const invLen = 1 / Math.max(1e-9, Math.hypot(cx, cy, cz));
  const dx = cx * invLen;
  const dy = cy * invLen;
  const dz = cz * invLen;

  const leaves: Array<{ node: TrekTileNode; score: number }> = [];
  const nextSplitIds = new Set<string>();

  const visit = (z: number, r: number, c: number) => {
    const id = makeTrekTileId(params.layerId, z, r, c);
    const [nx, ny, nz] = trekTileCenterNormal(z, r, c);
    const dot = nx * dx + ny * dy + nz * dz;

    // Cull back-hemisphere tiles generously so edge tiles remain covered
    const rows = 1 << z;
    const angularPad = Math.PI / Math.max(1, rows);
    if (z >= 1 && dot < -Math.sin(Math.min(Math.PI * 0.45, angularPad))) {
      return;
    }

    const tileArcFraction = 1 / Math.max(1, rows);
    const projectedPx = params.bodyPixelDiameter * tileArcFraction * Math.max(0.25, 0.5 + 0.5 * dot);
    const wasSplit = params.previouslySplitIds.has(id);
    const shouldSplit =
      z < cfg.maxZoom &&
      (wasSplit ? projectedPx > cfg.mergeThresholdPx : projectedPx > cfg.splitThresholdPx);

    if (shouldSplit) {
      nextSplitIds.add(id);
      const r2 = r << 1;
      const c2 = c << 1;
      visit(z + 1, r2, c2);
      visit(z + 1, r2, c2 + 1);
      visit(z + 1, r2 + 1, c2);
      visit(z + 1, r2 + 1, c2 + 1);
    } else {
      leaves.push({
        node: { id, layerId: params.layerId, z, r, c, centerX: nx, centerY: ny, centerZ: nz, projectedPx },
        score: dot + z * 0.05,
      });
    }
  };

  // Root equirectangular WMTS grid has 2 tiles horizontally (z = 0: r=0, c=0..1)
  visit(0, 0, 0);
  visit(0, 0, 1);

  leaves.sort((a, b) => b.score - a.score);
  return {
    tiles: leaves.slice(0, cfg.maxVisibleTiles).map((l) => l.node),
    nextSplitIds,
  };
}

/**
 * Pure LRU VRAM cache tracker enforcing a strict byte ceiling.
 * Returns evicted tile IDs so the renderer can promptly call `texture.dispose()`.
 */
export class TrekTileVramCache {
  private entries = new Map<string, TrekLruEntry>();
  private totalBytes = 0;
  private tick = 0;

  constructor(private readonly maxBytes: number) {}

  get sizeBytes(): number {
    return this.totalBytes;
  }

  get count(): number {
    return this.entries.size;
  }

  touch(id: string): void {
    const e = this.entries.get(id);
    if (e) e.lastUsedTick = ++this.tick;
  }

  insert(id: string, bytes: number, protectedIds?: ReadonlySet<string>): string[] {
    const existing = this.entries.get(id);
    if (existing) {
      this.totalBytes -= existing.bytes;
      existing.bytes = bytes;
      existing.lastUsedTick = ++this.tick;
      this.totalBytes += bytes;
    } else {
      this.entries.set(id, { id, bytes, lastUsedTick: ++this.tick });
      this.totalBytes += bytes;
    }

    const evicted: string[] = [];
    while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
      let oldestId: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.entries) {
        if (protectedIds?.has(k)) continue;
        if (v.lastUsedTick < oldestTick) {
          oldestTick = v.lastUsedTick;
          oldestId = k;
        }
      }
      if (!oldestId) break;
      const victim = this.entries.get(oldestId)!;
      this.totalBytes -= victim.bytes;
      this.entries.delete(oldestId);
      evicted.push(oldestId);
    }
    return evicted;
  }
}
