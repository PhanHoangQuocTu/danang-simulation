import { describe, expect, it } from 'vitest';
import type { ElevationSample, TerrainProvider } from '@/engine/terrain/type';
import { BACH_DANG_TUNNEL, tunnelGroundYAt } from '../nga6';
import type { GisLayerResult } from '../gis-layer';
import { createDaNangSurfaceResolver, isDaNangOffRoad, sampleDaNangSurfaceHeight } from '../surfaces';

function createMockGeoTerrain(elevationAt: (x: number, z: number) => ElevationSample): TerrainProvider {
  return {
    metadata: {
      datasetId: 'mock-danang-dem',
      sourceId: 'mock-source',
      version: '1.0.0',
      checksumSha256: null,
      crs: 'EPSG:4326',
      verticalDatum: 'ORTHOMETRIC_EGM2008',
      unit: 'meters',
      coverage: { minXMeters: -4000, maxXMeters: 4000, minZMeters: -4000, maxZMeters: 4000 },
      widthCells: 100,
      heightCells: 100,
      resolutionMeters: 30,
      noData: null,
      captureDate: null,
      sourceAccuracyMeters: null,
      license: 'MIT',
      attribution: 'Test',
      processingHistory: [],
      purpose: 'test-only',
      isGeographic: true,
    },
    coverage: { minXMeters: -4000, maxXMeters: 4000, minZMeters: -4000, maxZMeters: 4000 },
    boundary: { kind: 'rect', minXMeters: -4000, maxXMeters: 4000, minZMeters: -4000, maxZMeters: 4000 },
    boundaryRadiusMeters: 4000,
    spawnPosition: [0, 5, 0],
    isDisposed: false,
    sampleElevation: elevationAt,
    sampleSupportSurface: elevationAt,
    resolveHorizontalCollisions: (x, z) => ({ x, z }),
    dispose: () => undefined,
  };
}

describe('Da Nang SurfaceResolver', () => {
  it('resolves the 3-lane Bach Dang tunnel floor even when below terrain elevation', () => {
    const terrain = createMockGeoTerrain(() => ({ status: 'ok', elevationMeters: 5.1, terrainElevationMeters: 5.1 }));
    const resolver = createDaNangSurfaceResolver({
      terrain,
      gisLayer: null,
      getHanSwingAngleRad: () => 0,
    });

    const tx = BACH_DANG_TUNNEL.centreX;
    const tz = (BACH_DANG_TUNNEL.northZ + BACH_DANG_TUNNEL.southZ) / 2;
    const resolved = resolver.resolve({ x: tx, z: tz, currentY: 2, actorRadiusMeters: 0.4 });

    expect(resolved.status).toBe('ok');
    if (resolved.status === 'ok') {
      expect(resolved.kind).toBe('tunnel-floor');
      expect(resolved.layerId).toBe('danang:bach-dang-tunnel');
      expect(resolved.elevationMeters).toBeCloseTo(tunnelGroundYAt(tz, tx), 5);
    }
    expect(isDaNangOffRoad(resolver, terrain, tx, tz)).toBe(false);
  });

  it('raises to the rotated Han swing deck and east bank deck when active', () => {
    const terrain = createMockGeoTerrain(() => ({ status: 'ok', elevationMeters: 0.2, terrainElevationMeters: 0.2 }));
    const mockGis = {
      bridgeDeckSurfaces: [],
      bridgeNight: {
        dragonMaterial: null,
        hanMaterial: null,
        dragonReflection: null,
        hanReflection: null,
        dragonHead: null,
        hanSwing: null,
        hanSwingBaseRotationY: 0,
        hanSwingPivot: { x: 2600, z: -1500, deckY: 16.5 },
        hanBarriers: [],
      },
      eastBank: {
        groundYAt: (x: number, z: number) => (x > 2890 && z < -400 && z > -600 ? 4.8 : null),
      },
    } as unknown as GisLayerResult;

    let swingAngle = Math.PI / 2;
    const resolver = createDaNangSurfaceResolver({
      terrain,
      gisLayer: mockGis,
      getHanSwingAngleRad: () => swingAngle,
    });

    const onSwing = resolver.resolve({ x: 2600, z: -1500, currentY: 16.5, actorRadiusMeters: 0.4 });
    expect(onSwing.status === 'ok' && onSwing.kind).toBe('bridge-deck');
    expect(sampleDaNangSurfaceHeight(resolver, 2600, -1500)).toBe(16.5);

    const onEastBank = resolver.resolve({ x: 2900, z: -500, currentY: 4.8, actorRadiusMeters: 0.4 });
    expect(onEastBank.status === 'ok' && onEastBank.layerId).toBe('danang:east-bank');
    expect(onEastBank.status === 'ok' && onEastBank.elevationMeters).toBe(4.8);

    // Off-road far from all corridors/decks resolves as raw terrain.
    swingAngle = 0;
    expect(isDaNangOffRoad(resolver, terrain, -2000, -2000)).toBe(true);
  });

  it('returns null outside terrain coverage without inventing elevation', () => {
    const terrain = createMockGeoTerrain(() => ({
      status: 'outside-coverage',
      elevationMeters: null,
      terrainElevationMeters: null,
      reason: 'outside',
    }));
    const resolver = createDaNangSurfaceResolver({
      terrain,
      gisLayer: null,
      getHanSwingAngleRad: () => 0,
    });

    expect(sampleDaNangSurfaceHeight(resolver, 99999, 99999)).toBeNull();
    expect(isDaNangOffRoad(resolver, terrain, 99999, 99999)).toBe(true);
  });
});
