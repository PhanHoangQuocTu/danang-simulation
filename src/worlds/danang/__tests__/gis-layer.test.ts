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
    // 26 known + 156 estimated heights, plus 151 Bach Dang frontage /
    // east-bank view-corridor buildings extruded at the documented
    // visual-estimate height (the one exception to the flat
    // unknown-height rule, fidelity overhaul 2026-12-28).
    expect(layer.extrudedBuildings).toBe(333);
    expect(layer.footprintBuildings).toBe(5514); // other unknown heights stay flat
    expect(layer.bachDang).not.toBeNull();
    // 15 segment frontage + Hilton / Courtyard extended north (v3).
    expect(layer.bachDang!.frontageBuildings).toBe(17);
    expect(layer.bachDang!.eastBankBuildings).toBe(139);
    expect(layer.bachDang!.estimatedHeightBuildings).toBe(151);
    expect(layer.bachDang!.lightArches).toBeGreaterThanOrEqual(6);
    expect(layer.bachDang!.flowers).toBeGreaterThan(100);
    expect(layer.bachDang!.namedSigns).toContain('GREEN PLAZA');
    expect(layer.bachDang!.namedSigns).toContain('HILTON DA NANG');
    expect(layer.bachDang!.trees).toBeGreaterThanOrEqual(14);
    expect(layer.bachDang!.drawCalls).toBeLessThan(48);
    // 24 kept runs carry a real OSM bridge tag and are built as bridges.
    expect(layer.bridgeRuns).toBe(24);
    expect(layer.bridgePiers).toBeGreaterThan(0);
    expect(layer.iconicBridges).toEqual(['Cầu Rồng', 'Cầu Trần Thị Lý', 'Cầu Sông Hàn', 'Cầu Thuận Phước']);
    // GIS groups + traffic + east bank + nga6 junction + reflections +
    // Han swing assembly + 4 barrier arms (rebuild 2026-12-29)
    expect(layer.group.children).toHaveLength(22);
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
    // Generic-layer budget (segment counted separately): bridge
    // fidelity structures roughly offset the slimmer piers.
    expect(totalTriangles).toBeLessThan(272_000);
    expect(layer.bachDang!.triangles).toBeLessThan(95_000); // corridor park/frontage/people dressing
    const names = layer.group.children.map((child) => child.name);
    expect(names).toEqual([
      'gis-roads',
      'gis-junctions',
      'gis-bridges',
      'gis-bridge-structure-generic',
      'gis-bridge-structure-dragon',
      'gis-bridge-structure-generic',
      'gis-bridge-structure-han',
      'night-reflection-Cầu Rồng',
      'night-reflection-Cầu Sông Hàn',
      'gis-buildings',
      'gis-footprints',
      'gis-footprint-outlines',
      'bach-dang-segment',
      'han-bach-dang-dragon-route',
      'danang-traffic',
      'east-bank-landmarks',
      'nga6-dragon-junction',
      'han-bridge-swing-span',
      'han-bridge-barrier-arm',
      'han-bridge-barrier-arm',
      'han-bridge-barrier-arm',
      'han-bridge-barrier-arm',
    ]);
    // Swing assembly pivots on the movable-run midpoint at deck
    // elevation, barriers at both ends, deck surfaces at spec width.
    expect(layer.bridgeNight.hanSwing).not.toBeNull();
    expect(layer.bridgeNight.hanSwing!.children[0]!.name).toBe('han-bridge-swing-assembly');
    expect(layer.bridgeNight.hanSwingPivot!.deckY).toBeCloseTo(11.18, 5);
    expect(layer.bridgeNight.hanBarriers).toHaveLength(4);
    const hanSurfaces = layer.bridgeDeckSurfaces.filter((surface) => surface.halfWidthMeters === 12.9 / 2);
    expect(hanSurfaces).toHaveLength(3);
    terrain.dispose();
    scope.dispose();
  });
});
