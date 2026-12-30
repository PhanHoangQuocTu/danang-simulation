import { describe, expect, it } from 'vitest';
import type { ElevationSample, TerrainProvider } from '@/engine/terrain/type';
import { SurfaceResolver } from '../surface';

function createStubTerrain(elevationAt: (x: number, z: number) => ElevationSample): TerrainProvider {
  return {
    metadata: {
      datasetId: 'stub-dem-v1',
      sourceId: 'stub-source',
      version: '1.0.0',
      checksumSha256: null,
      crs: 'synthetic-local-meters',
      verticalDatum: 'SYNTHETIC_LOCAL',
      unit: 'meters',
      coverage: { minXMeters: -100, maxXMeters: 100, minZMeters: -100, maxZMeters: 100 },
      widthCells: null,
      heightCells: null,
      resolutionMeters: null,
      noData: null,
      captureDate: null,
      sourceAccuracyMeters: null,
      license: 'MIT',
      attribution: 'Test',
      processingHistory: [],
      purpose: 'test-only',
      isGeographic: false,
    },
    coverage: { minXMeters: -100, maxXMeters: 100, minZMeters: -100, maxZMeters: 100 },
    boundary: { kind: 'circle', radiusMeters: 100 },
    boundaryRadiusMeters: 100,
    spawnPosition: [0, 5, 0],
    isDisposed: false,
    sampleElevation: elevationAt,
    sampleSupportSurface: elevationAt,
    resolveHorizontalCollisions: (x, z) => ({ x, z }),
    dispose: () => undefined,
  };
}

describe('SurfaceResolver', () => {
  it('returns base terrain surface when no structural layer matches', () => {
    const terrain = createStubTerrain(() => ({ status: 'ok', elevationMeters: 5.2, terrainElevationMeters: 5.2 }));
    const resolver = new SurfaceResolver(terrain);

    const result = resolver.resolve({ x: 10, z: 20, currentY: 5.2, actorRadiusMeters: 0.4 });
    expect(result).toEqual({
      status: 'ok',
      elevationMeters: 5.2,
      terrainElevationMeters: 5.2,
      kind: 'terrain',
      layerId: 'stub-dem-v1',
    });
  });

  it('applies override layers (corridor/tunnel below DEM) and raise layers (bridge deck) by priority', () => {
    const terrain = createStubTerrain(() => ({ status: 'ok', elevationMeters: 5.0, terrainElevationMeters: 5.0 }));
    const resolver = new SurfaceResolver(terrain);

    // Flattened corridor at 5.1 m
    resolver.registerLayer({
      id: 'corridor-bach-dang',
      priority: 10,
      kind: 'corridor',
      sample: () => ({ elevationMeters: 5.1, kind: 'corridor', mode: 'override' }),
    });

    // Underpass floor dipping below terrain at x in [0, 10]
    resolver.registerLayer({
      id: 'tunnel-underpass',
      priority: 20,
      kind: 'tunnel-floor',
      sample: (query) =>
        query.x >= 0 && query.x <= 10 && query.currentY < 6
          ? { elevationMeters: 1.5, kind: 'tunnel-floor', mode: 'override' }
          : null,
    });

    // Raised bridge deck above the tunnel when actor is already up near deck level
    resolver.registerLayer({
      id: 'bridge-deck',
      priority: 30,
      kind: 'bridge-deck',
      sample: (query) =>
        query.x >= 0 && query.x <= 10 && query.currentY >= 7
          ? { elevationMeters: 9.5, kind: 'bridge-deck', mode: 'raise' }
          : null,
    });

    const inTunnel = resolver.resolve({ x: 5, z: 0, currentY: 2.0, actorRadiusMeters: 0.4 });
    expect(inTunnel).toEqual({
      status: 'ok',
      elevationMeters: 1.5,
      terrainElevationMeters: 5.0,
      kind: 'tunnel-floor',
      layerId: 'tunnel-underpass',
    });

    const onBridge = resolver.resolve({ x: 5, z: 0, currentY: 9.2, actorRadiusMeters: 0.4 });
    expect(onBridge).toEqual({
      status: 'ok',
      elevationMeters: 9.5,
      terrainElevationMeters: 5.0,
      kind: 'bridge-deck',
      layerId: 'bridge-deck',
    });

    const onCorridor = resolver.resolve({ x: 30, z: 0, currentY: 5.1, actorRadiusMeters: 0.4 });
    expect(onCorridor.status === 'ok' && onCorridor.layerId).toBe('corridor-bach-dang');
  });

  it('never fabricates zero outside coverage or on invalid input', () => {
    const terrain = createStubTerrain(() => ({
      status: 'outside-coverage',
      elevationMeters: null,
      terrainElevationMeters: null,
      reason: 'Out of bounds',
    }));
    const resolver = new SurfaceResolver(terrain);

    const outside = resolver.resolve({ x: 500, z: 500, currentY: 0, actorRadiusMeters: 0.4 });
    expect(outside.status).toBe('outside-coverage');
    expect(outside.elevationMeters).toBeNull();

    const invalid = resolver.resolve({ x: Number.NaN, z: 0, currentY: 0, actorRadiusMeters: 0.4 });
    expect(invalid.status).toBe('invalid-input');
  });

  it('supports layer unregistration and rejects duplicate layer ids', () => {
    const terrain = createStubTerrain(() => ({ status: 'ok', elevationMeters: 1, terrainElevationMeters: 1 }));
    const resolver = new SurfaceResolver(terrain);
    const layer = {
      id: 'platform-a',
      priority: 5,
      kind: 'platform' as const,
      sample: () => ({ elevationMeters: 3, kind: 'platform' as const, mode: 'raise' as const }),
    };

    resolver.registerLayer(layer);
    expect(() => resolver.registerLayer(layer)).toThrow();
    expect(resolver.listLayerIds()).toEqual(['platform-a']);
    expect(resolver.unregisterLayer('platform-a')).toBe(true);
    expect(resolver.listLayerIds()).toEqual([]);
  });
});
