/**
 * Da Nang real-DEM coverage asset (Copernicus DEM GLO-30, 7.2 km x 7.2 km ENU).
 *
 * Raw payload lives in `public/data/danang/dem-pilot.json` so browsers fetch it
 * as a static asset rather than parsing ~4,100 lines of embedded TypeScript.
 * This module owns its provenance metadata, checksums, checkpoints and decoder.
 */
import type { GridDemInput } from '@/world-core/terrain/grid';
import demPilotPayload from '../../../../public/data/danang/dem-pilot.json';

export interface DemPilotStaticPayload {
  readonly width: number;
  readonly height: number;
  readonly cellSizeMeters: number;
  readonly originXMeters: number;
  readonly originZMeters: number;
  readonly noData: number;
  readonly base64: string;
}

export const DANANG_DEM_PILOT_METADATA = {
  datasetId: 'copernicus-dem-glo30-danang-coverage-v2',
  sourceId: 'copernicus-dsm',
  version: '2',
  checksumSha256: 'f4f95dc5677eaaca9a967230a676bb8a39025ab79d28b89e225a7e822acbdde6',
  crs: 'EPSG:4326',
  verticalDatum: 'ORTHOMETRIC_EGM2008',
  unit: 'meters',
  coverage: { minXMeters: -1500, maxXMeters: 5700, minZMeters: -5100, maxZMeters: 2100 },
  widthCells: 240,
  heightCells: 240,
  resolutionMeters: 30,
  noData: -32767,
  captureDate: '2015-12-31',
  sourceAccuracyMeters: 4,
  license:
    'Copernicus DEM licence: free use including commercial use, with attribution. Raw-data redistribution is not claimed.',
  attribution:
    '© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
  processingHistory: [
    'Re-downloaded Copernicus_DSM_COG_10_N16_00_E108_00_DEM.tif from the public AWS S3 bucket copernicus-dem-30m (anonymous, 2026-12-28); SHA-256 f4f95dc5677eaaca9a967230a676bb8a39025ab79d28b89e225a7e822acbdde6 matches the Phase 16 tile exactly',
    'Cropped a 240x240-cell 7.2 km x 7.2 km window (world x -1500..5700 m, z -5100..2100 m about the anchor) and resampled it onto a regular 30 m ENU grid using WGS84 geodetic-ECEF-ENU math (same constants as src/engine/geospatial/core.ts); bilinear resampling from RasterPixelIsArea source cells',
    'No geoid conversion applied: elevations remain orthometric EGM2008 heights and world Y equals orthometric height. Absolute WGS84-ellipsoid alignment is NOT VERIFIED; no offset was invented. Capture date 2015-12-31 is the end of the TanDEM-X acquisition window (2011-2015); the dataset is a multi-year composite, not a single-date capture.',
  ],
  purpose: 'production',
  isGeographic: true,
} as const;

/** Geographic bounds of the coverage grid (WGS84, from the ENU reprojection). */
export const DANANG_DEM_PILOT_GEO_BOUNDS = {
  westLon: 108.1881833409,
  eastLon: 108.2554805927,
  northLat: 16.1004868576,
  southLat: 16.0354161947,
  centreLat: 16.0544,
  centreLon: 108.2022,
} as const;

/** Coverage statistics measured from the resampled grid. */
export const DANANG_DEM_PILOT_STATS = {
  minMeters: 0.0,
  maxMeters: 25.39260482788086,
  meanMeters: 5.203735828399658,
  medianMeters: 5.975189208984375,
  stdMeters: 4.193965435028076,
  noDataCells: 0,
} as const;

export const DANANG_DEM_PILOT_CHECKPOINTS = [
  { row: 0, col: 0, lat: 16.1003513161, lon: 108.1883190092, elevationMeters: 0.0 },
  { row: 0, col: 239, lat: 16.1003451601, lon: 108.2553403447, elevationMeters: 5.869866 },
  { row: 239, col: 0, lat: 16.0355579109, lon: 108.1883234981, elevationMeters: 12.345355 },
  { row: 239, col: 239, lat: 16.0355517809, lon: 108.2553231598, elevationMeters: 0.0 },
  { row: 120, col: 120, lat: 16.0678186531, lon: 108.2219666851, elevationMeters: 6.758991 },
  { row: 70, col: 190, lat: 16.0813710364, lon: 108.241595842, elevationMeters: 6.040109 },
  { row: 170, col: 50, lat: 16.0542644487, lon: 108.2023401798, elevationMeters: 6.298515 },
] as const;

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decode base64 to a little-endian Float32Array without Node-only APIs. */
export function decodeBase64ToFloat32(base64: string): Float32Array {
  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const lookup = new Map<string, number>();
  for (let index = 0; index < BASE64_ALPHABET.length; index++) lookup.set(BASE64_ALPHABET[index]!, index);
  const bytes: number[] = [];
  for (let index = 0; index < cleaned.length; index += 4) {
    const chunk = cleaned.slice(index, index + 4);
    if (chunk.length < 4) throw new Error('Invalid base64 length in DEM coverage asset');
    let padding = 0;
    if (chunk.endsWith('==')) padding = 2;
    else if (chunk.endsWith('=')) padding = 1;
    const values = [...chunk.slice(0, 4 - padding)].map((char) => lookup.get(char));
    if (values.some((value) => value === undefined)) throw new Error('Invalid base64 character in DEM coverage asset');
    const triple = ((values[0] ?? 0) << 18) | ((values[1] ?? 0) << 12) | ((values[2] ?? 0) << 6) | (values[3] ?? 0);
    bytes.push((triple >> 16) & 0xff, (triple >> 8) & 0xff, triple & 0xff);
  }
  let padding = 0;
  if (cleaned.endsWith('==')) padding = 2;
  else if (cleaned.endsWith('=')) padding = 1;
  const byteLength = bytes.length - padding;
  const buffer = new Uint8Array(bytes.slice(0, byteLength)).buffer;
  if (buffer.byteLength % 4 !== 0) throw new Error('DEM coverage asset byte length is not a multiple of 4');
  return new Float32Array(buffer);
}

/** Build a validated `GridDemInput` from an externalized static DEM payload. */
export function buildDanangDemGridInput(payload: DemPilotStaticPayload): GridDemInput {
  const elevations = decodeBase64ToFloat32(payload.base64);
  return {
    metadata: DANANG_DEM_PILOT_METADATA,
    width: payload.width,
    height: payload.height,
    cellSizeMeters: payload.cellSizeMeters,
    originXMeters: payload.originXMeters,
    originZMeters: payload.originZMeters,
    elevations: [...elevations],
    noData: payload.noData,
    interpolation: 'bilinear',
  };
}

/** Build the validated GridDemInput for the Da Nang DEM coverage window. */
export function danangDemPilotGridInput(): GridDemInput {
  return buildDanangDemGridInput(demPilotPayload as DemPilotStaticPayload);
}
