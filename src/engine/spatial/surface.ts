import type { TerrainProvider } from '../terrain/type';

export type SurfaceKind = 'terrain' | 'corridor' | 'bridge-deck' | 'tunnel-floor' | 'platform' | 'water';

export interface SurfaceQuery {
  readonly x: number;
  readonly z: number;
  readonly currentY: number;
  readonly actorRadiusMeters: number;
}

export interface SurfaceLayerHit {
  readonly elevationMeters: number;
  readonly kind: SurfaceKind;
  /**
   * - `override`: replaces the running surface elevation (e.g. tunnel floor below DEM or flattened road corridor).
   * - `raise`: raises the running surface only when higher than the current resolved elevation (e.g. bridge deck).
   */
  readonly mode: 'override' | 'raise';
}

export interface SurfaceLayer {
  readonly id: string;
  /** Lower priority evaluates first; higher priority can override lower priority layers. */
  readonly priority: number;
  readonly kind: SurfaceKind;
  sample(query: SurfaceQuery, baseTerrainY: number | null): SurfaceLayerHit | null;
}

export type ResolvedSurface =
  | {
      readonly status: 'ok';
      readonly elevationMeters: number;
      readonly terrainElevationMeters: number | null;
      readonly kind: SurfaceKind;
      readonly layerId: string;
    }
  | {
      readonly status: 'outside-coverage' | 'no-data' | 'invalid-input';
      readonly elevationMeters: null;
      readonly terrainElevationMeters: null;
      readonly kind: null;
      readonly layerId: null;
      readonly reason: string;
    };

interface RegisteredLayer {
  readonly layer: SurfaceLayer;
  readonly order: number;
}

/**
 * Composes one authoritative base `TerrainProvider` with prioritized structural
 * surface layers (road corridors, underpasses, bridge decks, platforms) so
 * callers no longer hard-code ad-hoc elevation if/else chains.
 */
export class SurfaceResolver {
  private readonly layers = new Map<string, RegisteredLayer>();
  private ordered: RegisteredLayer[] = [];
  private nextOrder = 0;

  constructor(private readonly terrain: TerrainProvider) {}

  registerLayer(layer: SurfaceLayer): void {
    const id = layer.id.trim();
    if (!id) throw new Error('SurfaceLayer id must be non-empty');
    if (!Number.isFinite(layer.priority)) {
      throw new Error(`SurfaceLayer "${id}" priority must be finite`);
    }
    if (this.layers.has(id)) {
      throw new Error(`Duplicate SurfaceLayer id: ${id}`);
    }
    this.layers.set(id, { layer, order: this.nextOrder++ });
    this.rebuildOrder();
  }

  unregisterLayer(id: string): boolean {
    const removed = this.layers.delete(id);
    if (removed) this.rebuildOrder();
    return removed;
  }

  listLayerIds(): string[] {
    return this.ordered.map((entry) => entry.layer.id);
  }

  resolve(query: SurfaceQuery): ResolvedSurface {
    if (
      !Number.isFinite(query.x) ||
      !Number.isFinite(query.z) ||
      !Number.isFinite(query.currentY) ||
      !Number.isFinite(query.actorRadiusMeters) ||
      query.actorRadiusMeters < 0
    ) {
      return {
        status: 'invalid-input',
        elevationMeters: null,
        terrainElevationMeters: null,
        kind: null,
        layerId: null,
        reason: 'SurfaceQuery coordinates and actorRadiusMeters must be finite (radius >= 0)',
      };
    }

    const base = this.terrain.sampleSupportSurface(query.x, query.z, query.currentY, query.actorRadiusMeters);
    const baseTerrainY = base.status === 'ok' ? base.terrainElevationMeters : null;

    let elevation: number | null = base.status === 'ok' ? base.elevationMeters : null;
    let kind: SurfaceKind | null = base.status === 'ok' ? 'terrain' : null;
    let layerId: string | null = base.status === 'ok' ? this.terrain.metadata.datasetId : null;

    for (const entry of this.ordered) {
      const hit = entry.layer.sample(query, baseTerrainY);
      if (!hit || !Number.isFinite(hit.elevationMeters)) continue;

      if (hit.mode === 'override') {
        elevation = hit.elevationMeters;
        kind = hit.kind;
        layerId = entry.layer.id;
      } else if (hit.mode === 'raise' && (elevation === null || hit.elevationMeters > elevation)) {
        elevation = hit.elevationMeters;
        kind = hit.kind;
        layerId = entry.layer.id;
      }
    }

    if (elevation === null || kind === null || layerId === null) {
      return {
        status: base.status === 'ok' ? 'no-data' : base.status,
        elevationMeters: null,
        terrainElevationMeters: null,
        kind: null,
        layerId: null,
        reason: base.status === 'ok' ? 'No surface resolved' : base.reason,
      };
    }

    return {
      status: 'ok',
      elevationMeters: elevation,
      terrainElevationMeters: baseTerrainY,
      kind,
      layerId,
    };
  }

  private rebuildOrder(): void {
    this.ordered = Array.from(this.layers.values()).sort((a, b) => {
      if (a.layer.priority !== b.layer.priority) {
        return a.layer.priority - b.layer.priority;
      }
      return a.order - b.order;
    });
  }
}
