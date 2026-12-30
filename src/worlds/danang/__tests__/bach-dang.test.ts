import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { resolveStaticColliders } from '@/engine/character/colliders';
import { decodeGisBuildings, decodeGisRoads } from '@/engine/gis/decode';
import { GridDemProvider } from '@/world-core/terrain/grid';
import {
  BACH_DANG_BUSINESS_SIGNS,
  BACH_DANG_FLOWER_BED,
  BACH_DANG_LEVEL_Y,
  bachDangFlattenedElevation,
  BACH_DANG_SIGN_LINES,
  BACH_DANG_SPAWN,
  HAN_RIVER_WATER,
  bachDangCentreline,
  bachDangEntryCameraYaw,
  bachDangGroundLiftMeters,
  bachDangSpawnWorld,
  buildBachDangSegment,
  estimateSegmentBuildingHeightMeters,
  selectBachDangFrontage,
  selectEastBankWaterfront,
  selectNamedBachDangHotels,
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
    // it must point south-east toward the dragon head (dx>0, dz>0),
    // rotated far enough south that the head clears the weather panel.
    const yaw = bachDangEntryCameraYaw();
    expect(-Math.sin(yaw)).toBeGreaterThan(0.55);
    expect(-Math.cos(yaw)).toBeGreaterThan(0.65);
    expect(-Math.cos(yaw)).toBeLessThan(0.85);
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
    expect(segment!.namedSigns).toContain('GREEN PLAZA');
    expect(segment!.businessSigns.map((sign) => sign.osmId)).toContain(302770813);
    expect(segment!.shopfronts).toBeGreaterThan(5);
    expect(segment!.cafeTerraces).toBeGreaterThan(5);
    expect(segment!.parkedMotorbikes).toBeGreaterThan(10);
    expect(segment!.tourBoats).toBe(3);
    expect(segment!.navigationBuoys).toBeGreaterThanOrEqual(5);
    expect(segment!.lightArches).toBeGreaterThanOrEqual(6);
    expect(segment!.flowers).toBeGreaterThan(100);
    // Frozen road vehicles removed 2026-12-29: traffic now drives
    // (traffic-scene.ts); the segment itself places none.
    expect(segment!.vehicles).toBe(0);
    expect(segment!.eastBankBuildings).toBe(eastBank.length);
    expect(eastBank.length).toBeGreaterThan(60);
    expect(segment!.drawCalls).toBeLessThan(48);
    expect(segment!.triangles).toBeLessThan(200_000);
    // Night layer: lit windows, glowing ground signage, lamp-head
    // glow and emissive sign boards are all runtime-driven.
    expect(segment!.nightMaterials.windowGlow).not.toBeNull();
    expect(segment!.nightMaterials.shopGlow).not.toBeNull();
    expect(segment!.nightMaterials.lampGlow).not.toBeNull();
    expect(segment!.nightMaterials.signGlow.length).toBeGreaterThan(0);
    expect(BACH_DANG_SIGN_LINES[0]).toBe('ĐƯỜNG BẠCH ĐẰNG');
    scope.dispose();
  });
});

describe('Bach Dang businesses + river (fidelity v3)', () => {
  it('signs named businesses only on real OSM footprints, HAIAN absent', () => {
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const byId = new Map(buildings.map((building) => [building.osmId, building]));
    for (const sign of BACH_DANG_BUSINESS_SIGNS) {
      expect(byId.has(sign.osmId), `${sign.signText} footprint`).toBe(true);
      expect(sign.basis).toContain('OSM footprint');
    }
    expect(BACH_DANG_BUSINESS_SIGNS.map((sign) => sign.signText)).toEqual([
      'GREEN PLAZA',
      'VTV8',
      'LUXURY HOTEL',
      'HILTON DA NANG',
      'COURTYARD BY MARRIOTT',
    ]);
    // HAIAN Riverfront is not in the dataset: never placed.
    expect(buildings.some((building) => building.name?.includes('HAIAN'))).toBe(false);
    const hotels = selectNamedBachDangHotels(buildings);
    expect(hotels.map((building) => building.osmId).sort()).toEqual(
      BACH_DANG_BUSINESS_SIGNS.map((sign) => sign.osmId).sort()
    );
    // Hilton / Courtyard carry known OSM heights (GIS-07 stays exact).
    expect(byId.get(655921406)!.heightMeters).not.toBeNull();
    expect(byId.get(754677605)!.heightMeters).not.toBeNull();
  });

  it('uses a lighter sky-reflective water colour, not dark green land', () => {
    const hex = HAN_RIVER_WATER.baseColorHex;
    const r = (hex >> 16) & 0xff;
    const g = (hex >> 8) & 0xff;
    const b = hex & 0xff;
    // Blue channel close to green (sky reflection), overall light.
    expect(b).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(140);
    expect(HAN_RIVER_WATER.levelMeters).toBeCloseTo(0.18, 9);
  });
});

describe('Bach Dang collision + riverbank (fidelity v4)', () => {
  it('registers colliders, keeps spawn free and blocks the railing line east', () => {
    const roads = decodeGisRoads(danangGisPilotAsset);
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const scope = new ResourceScope();
    const segment = buildBachDangSegment(
      scope,
      roads,
      selectBachDangFrontage(buildings),
      selectEastBankWaterfront(buildings),
      () => 3
    );
    expect(segment).not.toBeNull();
    // Railing segments + trees/lamps/benches/arches/vehicles/walls.
    expect(segment!.colliders.length).toBeGreaterThan(150);
    const spawn = bachDangSpawnWorld();
    const atSpawn = resolveStaticColliders(spawn.x, spawn.z, 0.38, segment!.colliders);
    expect(Math.hypot(atSpawn.x - spawn.x, atSpawn.z - spawn.z)).toBeLessThan(0.01);
    // Walking east from spawn into the river is stopped at the railing
    // (centreline x~2345.6 + 23.1 m offset at z=-880).
    let x = spawn.x;
    for (let step = 0; step < 60; step++) {
      x = resolveStaticColliders(x + 0.25, spawn.z, 0.38, segment!.colliders).x;
    }
    expect(x).toBeLessThan(2372);
    expect(x).toBeGreaterThan(spawn.x);
    scope.dispose();
  });

  it('flattens the corridor: level road/promenade, blended edges, DEM untouched outside', () => {
    const spawn = bachDangSpawnWorld();
    // Wavy DSM inputs inside the corridor all map to the level.
    for (const terrainY of [3.2, 4.93, 6.8, 9.5]) {
      expect(bachDangFlattenedElevation(spawn.x, spawn.z, terrainY)).toBeCloseTo(BACH_DANG_LEVEL_Y, 9);
      expect(bachDangFlattenedElevation(2345, -1000, terrainY)).toBeCloseTo(BACH_DANG_LEVEL_Y, 9);
    }
    // Ground height variance along the promenade is zero in-corridor.
    const heights = [-1050, -950, -880, -820, -680].map((z) =>
      bachDangFlattenedElevation(spawn.x, z, 4 + (Math.abs(z) % 7))
    );
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.05);
    // Support surface = level + paving regardless of DSM noise.
    expect(6.8 + bachDangGroundLiftMeters(spawn.x, spawn.z, 6.8)).toBeCloseTo(BACH_DANG_LEVEL_Y + 0.18, 9);
    // Outside the corridor + blend, DEM passes through untouched.
    expect(bachDangFlattenedElevation(2000, -880, 6.8)).toBe(6.8);
    expect(bachDangFlattenedElevation(spawn.x, -400, 6.8)).toBe(6.8);
    // Flower offsets stay inside the bed strip.
    expect(BACH_DANG_FLOWER_BED.minOffsetMeters).toBeLessThan(21.5);
    expect(BACH_DANG_FLOWER_BED.maxOffsetMeters).toBeGreaterThan(22.6);
  });

  it('lifts the support surface over the brick ribbon only inside the segment', () => {
    const spawn = bachDangSpawnWorld();
    expect(bachDangGroundLiftMeters(spawn.x, spawn.z)).toBeCloseTo(0.18, 9);
    expect(bachDangGroundLiftMeters(0, 0)).toBe(0);
    expect(bachDangGroundLiftMeters(spawn.x + 500, spawn.z)).toBe(0);
  });
});

describe('west corridor fixes (owner QA)', () => {
  it('APEC park grounds, open entrance, people, big signs, small palms', () => {
    const roads = decodeGisRoads(danangGisPilotAsset);
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const scope = new ResourceScope();
    try {
      const segment = buildBachDangSegment(
        scope,
        roads,
        selectBachDangFrontage(buildings),
        selectEastBankWaterfront(buildings),
        () => 3
      );
      expect(segment).not.toBeNull();
      expect(segment!.people).toBeGreaterThanOrEqual(20);
      expect(segment!.cafeTerraces).toBeGreaterThanOrEqual(12);
      expect(segment!.triangles).toBeLessThan(200_000);
      expect(segment!.drawCalls).toBeLessThan(48);
      const names = new Map<string, number>();
      const signWidths: number[] = [];
      let palmFrondRadius = 0;
      segment!.group.traverse((object) => {
        names.set(object.name, (names.get(object.name) ?? 0) + 1);
        const geometry = (object as { geometry?: { parameters?: { width?: number; radius?: number } } }).geometry;
        if (/^bach-dang-sign-\d+$/.test(object.name)) signWidths.push(geometry?.parameters?.width ?? 0);
        if (object.name === 'bach-dang-palm-fronds') palmFrondRadius = geometry?.parameters?.radius ?? 0;
      });
      expect(names.get('apec-park-grounds')).toBe(1);
      expect(names.get('apec-park-entrance-sign')).toBe(1);
      expect(names.get('bach-dang-people')).toBe(1);
      // Business signs are large boards, palms are small-canopied.
      expect(signWidths.length).toBeGreaterThanOrEqual(3);
      for (const width of signWidths) expect(width).toBeGreaterThanOrEqual(15);
      expect(palmFrondRadius).toBeLessThan(2.2);
      // East APEC entrance approach is walkable (no sealing collider):
      // walking west through the arch into the shell mouth is not
      // pushed back east of the arch line.
      let pos = { x: 2312, z: -652 };
      for (let step = 0; step < 40; step++) {
        pos = resolveStaticColliders(pos.x - 0.4, pos.z, 0.38, segment!.colliders);
      }
      expect(pos.x).toBeLessThan(2300);
      // No furniture collider stands in the underpass lanes/plazas
      // except the tunnel structure itself (checked via people/cafe
      // placement exclusion): spawn promenade stays free.
      const spawn = bachDangSpawnWorld();
      const resolved = resolveStaticColliders(spawn.x, spawn.z, 0.38, segment!.colliders);
      expect(Math.hypot(resolved.x - spawn.x, resolved.z - spawn.z)).toBeLessThan(0.6);
    } finally {
      scope.dispose();
    }
  });
});
