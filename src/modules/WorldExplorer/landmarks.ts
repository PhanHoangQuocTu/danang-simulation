import { geoToWorld } from '@/engine/geospatial/core';
import type { TerrainBoundary, TerrainCoverage } from '@/engine/terrain/type';
import { DANANG_GEO_REFERENCE } from '@/worlds/danang/georeference';
import {
  DANANG_LANDMARKS,
  DANANG_LANDMARKS_METADATA,
  type DaNangLandmark,
} from '@/worlds/danang/data/danang-landmarks';

/**
 * Pure landmark logic: search filtering, geographic-to-world projection
 * and fly-to target resolution. No React, no Three.js — unit-testable.
 */

/** Lowercase + strip Vietnamese diacritics so "cau rong" matches "Cầu Rồng". */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Filter landmarks by a free-text query against the Vietnamese and English
 * names, diacritic- and case-insensitive. An empty query returns every
 * landmark (the panel's initial list). Results keep dataset order, which
 * puts in-coverage landmarks before the famous outside-coverage ones.
 */
export function filterLandmarks(
  query: string,
  landmarks: readonly DaNangLandmark[] = DANANG_LANDMARKS
): DaNangLandmark[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [...landmarks];
  return landmarks.filter(
    (landmark) =>
      normalizeSearchText(landmark.nameVi).includes(needle) || normalizeSearchText(landmark.nameEn).includes(needle)
  );
}

/** True when the landmark's representative point lies in the DEM/GIS coverage bbox. */
export function isInsideCoverage(landmark: DaNangLandmark): boolean {
  const { coverageBbox } = DANANG_LANDMARKS_METADATA;
  return (
    landmark.longitudeDeg >= coverageBbox.minLongitudeDeg &&
    landmark.longitudeDeg <= coverageBbox.maxLongitudeDeg &&
    landmark.latitudeDeg >= coverageBbox.minLatitudeDeg &&
    landmark.latitudeDeg <= coverageBbox.maxLatitudeDeg
  );
}

/**
 * World position (meters, +X East / -Z North about the Da Nang anchor)
 * through the existing WGS84 projection — the same math the GIS coverage
 * asset was built with. Height is the 0 m reference assumption, matching
 * DANANG_GEO_REFERENCE; ground height comes from the terrain provider.
 */
export function landmarkWorldPosition(landmark: DaNangLandmark): { x: number; z: number } {
  const world = geoToWorld(
    {
      latitudeDeg: landmark.latitudeDeg,
      longitudeDeg: landmark.longitudeDeg,
      ellipsoidalHeightMeters: 0,
    },
    DANANG_GEO_REFERENCE.reference
  );
  return { x: world.x, z: world.z };
}

export interface FlyTarget {
  /** Viewpoint the character travels to (world meters). */
  readonly x: number;
  readonly z: number;
  /** Camera yaw (radians) that looks from the viewpoint toward the landmark. */
  readonly cameraYaw: number;
  /** True when the viewpoint had to be clamped into the playable area. */
  readonly clamped: boolean;
  /** Distance from the viewpoint to the landmark itself, in meters. */
  readonly distanceToLandmarkMeters: number;
}

/**
 * Resolve where to stand to look at a landmark: offset from the landmark
 * toward the world origin (the georeference anchor / synthetic spawn),
 * then clamped into the terrain coverage and the playable boundary
 * (circle for synthetic, rectangle for the DEM coverage window).
 * In the synthetic world (180 m across, not geographic) and for landmarks
 * outside the DEM coverage this clamp is what keeps the character on
 * real terrain; `clamped` lets the HUD say honestly that the viewpoint
 * is the closest reachable spot, not the landmark itself.
 */
export function resolveFlyTarget(
  landmark: DaNangLandmark,
  coverage: TerrainCoverage,
  boundary: TerrainBoundary,
  viewDistanceMeters = 55
): FlyTarget {
  const point = landmarkWorldPosition(landmark);
  const length = Math.hypot(point.x, point.z);
  const towardOrigin = length > 1 ? { x: -point.x / length, z: -point.z / length } : { x: 0, z: 1 };
  let x = point.x + towardOrigin.x * viewDistanceMeters;
  let z = point.z + towardOrigin.z * viewDistanceMeters;
  let clamped = false;
  const inset = 2;
  const clampedX = Math.min(Math.max(x, coverage.minXMeters + inset), coverage.maxXMeters - inset);
  const clampedZ = Math.min(Math.max(z, coverage.minZMeters + inset), coverage.maxZMeters - inset);
  if (clampedX !== x || clampedZ !== z) clamped = true;
  x = clampedX;
  z = clampedZ;
  if (boundary.kind === 'circle') {
    const radius = Math.hypot(x, z);
    if (radius > boundary.radiusMeters) {
      const scale = boundary.radiusMeters / radius;
      x *= scale;
      z *= scale;
      clamped = true;
    }
  } else {
    const boundedX = Math.min(Math.max(x, boundary.minXMeters), boundary.maxXMeters);
    const boundedZ = Math.min(Math.max(z, boundary.minZMeters), boundary.maxZMeters);
    if (boundedX !== x || boundedZ !== z) clamped = true;
    x = boundedX;
    z = boundedZ;
  }
  // Camera sits behind the character, opposite the landmark: the camera
  // offset direction is (viewpoint - landmark), and the runtime places the
  // camera at lookAt + (sin yaw, cos yaw) * distance.
  const offsetX = x - point.x;
  const offsetZ = z - point.z;
  const cameraYaw = Math.atan2(offsetX, offsetZ);
  return {
    x,
    z,
    cameraYaw,
    clamped,
    distanceToLandmarkMeters: Math.hypot(offsetX, offsetZ),
  };
}

/** Flight duration scales with distance, bounded so short hops stay snappy. */
export function flyDurationMs(distanceMeters: number): number {
  return Math.min(4200, Math.max(650, distanceMeters * 1.6));
}

/** Ease-in-out cubic for the fly-to interpolation. */
export function easeInOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - (-2 * clamped + 2) ** 3 / 2;
}

/** Shortest-arc yaw interpolation so the camera never spins the long way. */
export function interpolateYaw(fromYaw: number, toYaw: number, t: number): number {
  let delta = (toYaw - fromYaw) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return fromYaw + delta * t;
}
