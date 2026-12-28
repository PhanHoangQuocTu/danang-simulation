import { describe, expect, it } from 'vitest';
import { createGeoReference, geoToWorld } from '@/engine/geospatial/core';
import { decodeGisBuildings, decodeGisRoads, decodeDeltaPoints } from '../decode';
import { ROAD_WIDTH_DEFAULTS_M } from '../type';
import {
  DANANG_GIS_PILOT_CHECKPOINTS,
  DANANG_GIS_PILOT_METADATA,
  danangGisPilotAsset,
} from '@/worlds/danang/data/danang-gis-pilot';

describe('GIS coverage asset decode', () => {
  it('decodes 3,849 road runs and 5,847 buildings with the recorded provenance', () => {
    const roads = decodeGisRoads(danangGisPilotAsset);
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    expect(roads).toHaveLength(3849);
    expect(buildings).toHaveLength(5847);
    expect(DANANG_GIS_PILOT_METADATA.checksumSha256).toBe(
      '141c53b83233d7bc6bf901c25a0b31137d78f68a8edf6972b639e328b0b46d3c'
    );
    expect(DANANG_GIS_PILOT_METADATA.roadsKept).toBe(3849);
    expect(DANANG_GIS_PILOT_METADATA.buildingsKept).toBe(5847);
    const heightProvenance = { known: 0, estimated: 0, unknown: 0 };
    for (const building of buildings) heightProvenance[building.heightProvenance]++;
    expect(heightProvenance).toEqual({ known: 26, estimated: 156, unknown: 5665 });
    const widthProvenance = { source: 0, estimated: 0 };
    for (const road of roads) widthProvenance[road.widthProvenance]++;
    // Only 1 kept road carries an OSM `width` tag; the rest are estimated.
    expect(widthProvenance).toEqual({ source: 1, estimated: 3848 });
  });

  it('keeps every estimated road width equal to its class default', () => {
    for (const road of decodeGisRoads(danangGisPilotAsset)) {
      if (road.widthProvenance === 'estimated') {
        expect(road.widthMeters).toBe(ROAD_WIDTH_DEFAULTS_M[road.highway]);
      }
    }
  });

  it('reproduces the ingest checkpoints with the TS geodetic math', () => {
    // Same WGS84 math as core.ts, checked against the Python ingest:
    // the anchor maps to the origin and the other points within 1 mm.
    const reference = createGeoReference({ latitudeDeg: 16.0544, longitudeDeg: 108.2022, ellipsoidalHeightMeters: 0 });
    for (const checkpoint of DANANG_GIS_PILOT_CHECKPOINTS) {
      const world = geoToWorld(
        { latitudeDeg: checkpoint.lat, longitudeDeg: checkpoint.lon, ellipsoidalHeightMeters: 0 },
        reference
      );
      expect(world.x).toBeCloseTo(checkpoint.worldX, 3);
      expect(world.z).toBeCloseTo(checkpoint.worldZ, 3);
    }
  });

  it('keeps every decoded point inside the coverage clip with closed building rings', () => {
    for (const road of decodeGisRoads(danangGisPilotAsset)) {
      expect(road.points.length).toBeGreaterThanOrEqual(2);
      for (const point of road.points) {
        expect(point.x).toBeGreaterThanOrEqual(-1500);
        expect(point.x).toBeLessThanOrEqual(5700);
        expect(point.z).toBeGreaterThanOrEqual(-5100);
        expect(point.z).toBeLessThanOrEqual(2100);
      }
    }
    for (const building of decodeGisBuildings(danangGisPilotAsset)) {
      const first = building.outer[0]!;
      const last = building.outer[building.outer.length - 1]!;
      expect(first).toEqual(last);
      expect(building.areaM2).toBeGreaterThanOrEqual(4);
      for (const hole of building.holes) {
        expect(hole[0]).toEqual(hole[hole.length - 1]);
      }
    }
  });

  it('round-trips delta-encoded points exactly at decimetre precision', () => {
    const points = decodeDeltaPoints([15000, -15000, 10, -20, -5, 5]);
    expect(points).toEqual([
      { x: 1500, z: -1500 },
      { x: 1501, z: -1502 },
      { x: 1500.5, z: -1501.5 },
    ]);
    expect(() => decodeDeltaPoints([1, 2, 3])).toThrow('even length');
    expect(() => decodeDeltaPoints([1.5, 2])).toThrow('integers');
  });

  it('records the known heights and the levels-derived heights', () => {
    const buildings = decodeGisBuildings(danangGisPilotAsset);
    const known = buildings.filter((building) => building.heightProvenance === 'known');
    expect(known).toHaveLength(26);
    for (const building of known) {
      expect(building.heightMeters).toBeGreaterThan(0);
    }
    for (const building of buildings.filter((item) => item.heightProvenance === 'estimated')) {
      expect(building.heightMeters).toBeCloseTo((building.levels ?? 0) * 3, 9);
    }
    expect(buildings.filter((building) => building.heightMeters === null)).toHaveLength(5665);
  });
});
