import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { decodeGisBuildings, decodeGisRoads } from '@/engine/gis/decode';
import { GridDemProvider } from '@/world-core/terrain/grid';
import {
  BACH_DANG_SIGN_LINES,
  BACH_DANG_SPAWN,
  bachDangCentreline,
  bachDangEntryCameraYaw,
  bachDangSpawnWorld,
  buildBachDangSegment,
  estimateSegmentBuildingHeightMeters,
  selectBachDangFrontage,
  selectEastBankWaterfront,
} from '../bach-dang';
import { danangDemPilotGridInput } from '../data/danang-dem-pilot';
import { danangGisPilotAsset } from '../data/danang-gis-pilot';

describe('Bach Dang entry segment (2026-12-28)', () => {
  it('spawns on the promenade east of the OSM centreline, facing Dragon Bridge', () => {
    const spawn = bachDangSpawnWorld();
    // Centreline at z=-880 is x=2345.6 (OSM way 693416739); the spawn
    // sits 16 m east of it on the promenade, not in the road or river.
    expect(spawn.x).toBeCloseTo(2361.6, 0);
    expect(spawn.z).toBeCloseTo(-880, 0);
    expect(BACH_DANG_SPAWN.sourceOsmWayId).toBe(693416739);
    // View direction is the negation of the camera offset direction;
    // it must point east-southeast toward the bridge (dx>0, dz>0).
    const yaw = bachDangEntryCameraYaw();
    expect(-Math.sin(yaw)).toBeGreaterThan(0.88);
    expect(-Math.cos(yaw)).toBeGreaterThan(0.3);
    expect(-Math.cos(yaw)).toBeLessThan(0.48);
  });

  it('uses the spawn override in the DEM provider with sampled elevation', () => {
    const spawn = bachDangSpawnWorld();
    const provider = new GridDemProvider({ ...danangDemPilotGridInput(), spawnMeters: spawn });
    expect(provider.spawnPosition[0]).toBeCloseTo(spawn.x, 6);
    expect(provider.spawnPosition[2]).toBeCloseTo(spawn.z, 6);
    const sample = provider.sampleElevation(spawn.x, spawn.z);
    expect(sample.status).toBe('ok');
    expect(provider.spawnPosition[1]).toBe(sample.elevationMeters);
    // Promenade elevation is above the river cells (0 m), below the
    // DSM building bleed west of the street.
    expect(provider.spawnPosition[1]).toBeGreaterThan(1);
    expect(provider.spawnPosition[1]).toBeLessThan(8);
    provider.dispose();
  });

  it('extracts a ~360 m Bach Dang centreline from the real GIS asset', () => {
    const roads = decodeGisRoads(danangGisPilotAsset);
    const samples = bachDangCentreline(roads);
    expect(samples.length).toBeGreaterThan(30);
    const length = samples[samples.length - 1]!.distance;
    expect(length).toBeGreaterThan(330);
    expect(length).toBeLessThan(390);
    // South end at the bridge junction, north end past Le Hong Phong.
    expect(samples[0]!.z).toBeGreaterThan(-760);
    expect(samples[samples.length - 1]!.z).toBeLessThan(-1070);
  });

  it('selects the west frontage incl. named OSM buildings, with documented height estimates', () => {
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const frontage = selectBachDangFrontage(buildings);
    const names = frontage.map((building) => building.name).filter((name) => name !== null);
    expect(names).toContain('Khách sạn Green Plaza');
    expect(names).toContain('VTV8');
    expect(frontage.length).toBeGreaterThanOrEqual(6);
    for (const building of frontage) {
      const height = estimateSegmentBuildingHeightMeters(building);
      expect(height % 3).toBe(0);
      expect(height).toBeGreaterThanOrEqual(9);
      expect(height).toBeLessThanOrEqual(57);
      expect(estimateSegmentBuildingHeightMeters(building)).toBe(height);
    }
  });

  it('builds the detailed segment merged/instanced with signs and furniture', () => {
    const roads = decodeGisRoads(danangGisPilotAsset);
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const frontage = selectBachDangFrontage(buildings);
    const eastBank = selectEastBankWaterfront(buildings);
    const scope = new ResourceScope();
    const segment = buildBachDangSegment(scope, roads, frontage, eastBank, () => 3);
    expect(segment).not.toBeNull();
    expect(segment!.trees).toBeGreaterThanOrEqual(14);
    expect(segment!.lamps).toBeGreaterThanOrEqual(8);
    expect(segment!.benches).toBeGreaterThanOrEqual(5);
    expect(segment!.bins).toBeGreaterThanOrEqual(4);
    expect(segment!.frontageBuildings).toBe(frontage.length);
    expect(segment!.estimatedHeightBuildings).toBeGreaterThan(0);
    expect(segment!.namedSigns).toContain('Khách sạn Green Plaza');
    expect(segment!.lightArches).toBeGreaterThanOrEqual(6);
    expect(segment!.flowers).toBeGreaterThan(100);
    expect(segment!.vehicles).toBeGreaterThanOrEqual(10);
    expect(segment!.eastBankBuildings).toBe(eastBank.length);
    expect(eastBank.length).toBeGreaterThan(60);
    expect(segment!.drawCalls).toBeLessThan(40);
    expect(segment!.triangles).toBeLessThan(160_000);
    expect(BACH_DANG_SIGN_LINES[0]).toBe('ĐƯỜNG BẠCH ĐẰNG');
    scope.dispose();
  });
});
