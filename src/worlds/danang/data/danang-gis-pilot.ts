/**
 * Da Nang real-GIS coverage asset (OpenStreetMap ODbL-1.0, 7.2 km x 7.2 km ENU).
 *
 * Raw delta-encoded road & building tuples live in `public/data/danang/gis-pilot.json`
 * rather than a ~9,880-line TypeScript source file. This module retains the
 * dataset metadata, checkpoints, and typed accessor for tests and fallback loads.
 */
import type { GisPilotAsset } from '@/engine/gis/decode';
import gisPilotPayload from '../../../../public/data/danang/gis-pilot.json';

export const DANANG_GIS_PILOT_METADATA = {
  datasetId: 'osm-vector-danang-coverage-v2',
  sourceId: 'osm-vector',
  version: '2',
  checksumSha256: '141c53b83233d7bc6bf901c25a0b31137d78f68a8edf6972b639e328b0b46d3c',
  crs: 'EPSG:4326',
  captureDate: '2026-12-28',
  license: 'ODbL-1.0',
  attribution: '© OpenStreetMap contributors',
  bbox: [108.1881833409, 16.0354161947, 108.2554805927, 16.1004868576] as const,
  roadsKept: 3849,
  buildingsKept: 5847,
  rejectedCount: 8,
} as const;

export const DANANG_GIS_PILOT_CHECKPOINTS = [
  { label: 'anchor', lon: 108.2022, lat: 16.0544, worldX: -0.0, worldZ: -0.0 },
  { label: 'coverage NW', lon: 108.1881787876, lat: 16.1004868576, worldX: -1499.999481, worldZ: -5099.998211 },
  { label: 'coverage SE', lon: 108.2554632903, lat: 16.0354161947, worldX: 5699.997415, worldZ: 2099.999042 },
  { label: 'node 420248139', lon: 108.2072405, lat: 16.0622024, worldX: 539.339593, worldZ: -863.414595 },
] as const;

export const danangGisPilotAsset: GisPilotAsset = gisPilotPayload as unknown as GisPilotAsset;
