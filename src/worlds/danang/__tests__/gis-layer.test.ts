import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { danangDemPilotGridInput } from '@/worlds/danang/data/danang-dem-pilot';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { buildGisLayer } from '../gis-layer';
import { danangGisPilotAsset } from '@/worlds/danang/data/danang-gis-pilot';
import { DANANG_BRIDGE_LAYERS, DANANG_ICONIC_BRIDGES } from '@/worlds/danang/data/danang-bridges';

// Lazy-load architecture (2026-12-28): production passes loader data;
// tests assemble the same shape from static imports.
const gisData = {
  asset: danangGisPilotAsset,
  bridgeLayers: DANANG_BRIDGE_LAYERS,
  iconicBridges: DANANG_ICONIC_BRIDGES,
};

describe('Phase 17 GIS layer', () => {
  it('builds the coverage layer on DEM terrain with no skipped features', () => {
    const scope = new ResourceScope();
    const terrain = new GridDemProvider(danangDemPilotGridInput());
    const layer = buildGisLayer(scope, terrain, gisData);
    expect(layer.normalized.stats.roadRuns).toBe(3849);
    expect(layer.normalized.stats.buildings).toBe(5847);
    expect(layer.normalized.stats.junctions).toBeGreaterThan(0);
    expect(layer.skippedRoads).toBe(0);
    expect(layer.skippedBuildings).toBe(0);
    expect(layer.normalized.rejected).toHaveLength(0);
    expect(layer.extrudedBuildings).toBe(182); // 26 known + 156 estimated heights
    expect(layer.footprintBuildings).toBe(5665); // unknown heights stay flat
    // 24 kept runs carry a real OSM bridge tag and are built as bridges.
    expect(layer.bridgeRuns).toBe(24);
    expect(layer.bridgePiers).toBeGreaterThan(0);
    expect(layer.iconicBridges).toEqual(['Cầu Rồng', 'Cầu Trần Thị Lý', 'Cầu Sông Hàn', 'Cầu Thuận Phước']);
    expect(layer.group.children).toHaveLength(7);
    expect(layer.roadTriangles).toBeGreaterThan(0);
    expect(layer.buildingTriangles).toBeGreaterThan(0);
    expect(layer.junctionTriangles).toBeGreaterThan(0);
    expect(layer.footprintTriangles).toBeGreaterThan(0);
    expect(layer.bridgeTriangles).toBeGreaterThan(0);
    expect(layer.bridgeStructureTriangles).toBeGreaterThan(0);
    const totalTriangles =
      layer.roadTriangles +
      layer.junctionTriangles +
      layer.bridgeTriangles +
      layer.bridgeStructureTriangles +
      layer.buildingTriangles +
      layer.footprintTriangles;
    // Readability pass budget: at most ~1.5x the 181,482-triangle baseline.
    expect(totalTriangles).toBeLessThan(272_000);
    const names = layer.group.children.map((child) => child.name);
    expect(names).toEqual([
      'gis-roads',
      'gis-junctions',
      'gis-bridges',
      'gis-bridge-structures',
      'gis-buildings',
      'gis-footprints',
      'gis-footprint-outlines',
    ]);
    terrain.dispose();
    scope.dispose();
  });
});
