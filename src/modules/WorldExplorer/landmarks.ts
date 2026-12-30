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
/** Explorer landmark: dataset entry or hand-built scene place (nga 6 / underpass). */
export interface ExplorerLandmark extends DaNangLandmark {
  readonly aliases?: readonly string[];
  /** Hand-built viewpoint (world metres); bypasses geo projection. */
  readonly viewpoint?: { readonly x: number; readonly z: number; readonly cameraYaw: number };
}

/**
 * Hand-built places that exist in the scene but not as named OSM
 * landmarks (playtest 2026-12-30: searching nga6/ham found nothing).
 * Coordinates are the representative geo point near the built geometry;
 * the viewpoint is the safe standing spot used for teleport.
 */
export const EXTRA_LANDMARKS: readonly ExplorerLandmark[] = [
  {
    id: 'nga-6-cau-rong',
    nameVi: 'Ngã 6 chân cầu Rồng',
    nameEn: 'Dragon Bridge six-way junction',
    category: 'bridge',
    latitudeDeg: 16.0612,
    longitudeDeg: 108.2236,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['nga6', 'nga 6', 'nga sau', 'six way', 'junction'],
    viewpoint: { x: 2318, z: -718, cameraYaw: 2.35 },
  },
  {
    id: 'ham-bach-dang',
    nameVi: 'Hầm chui Bạch Đằng',
    nameEn: 'Bach Dang pedestrian underpass',
    category: 'bridge',
    latitudeDeg: 16.0618,
    longitudeDeg: 108.2243,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['ham', 'underpass', 'tunnel', 'ham cau rong', 'ham di bo'],
    viewpoint: { x: 2362, z: -798, cameraYaw: Math.PI },
  },
  // Playtest 2026-12-30: APEC / Tinh Yeu / Marina / Ca Chep searches
  // found nothing although all four are built in the scene. Geo points
  // below are back-converted from the hand-placed scene positions
  // (bach-dang.ts APEC shell at (2286, -668) with a 24 m collider;
  // east-bank.ts Love Bridge arc (2895,-980)->(2835,-1010), statue
  // (2898, -945), Marina ship (2865, -900)) about the 16.0544/108.2022
  // anchor — approximate, like the geometry itself. Viewpoints stand
  // on the promenade/bank clear of colliders and water, facing the
  // landmark (cameraYaw -PI/2 faces east, +PI/2 faces west).
  {
    id: 'cong-vien-apec',
    nameVi: 'Công viên APEC',
    nameEn: 'APEC Park',
    category: 'park',
    latitudeDeg: 16.060441,
    longitudeDeg: 108.223569,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['apec', 'cong vien apec', 'apec park', 'vuon apec'],
    // West of the shell pavilion, outside its 24 m collider, facing east.
    viewpoint: { x: 2248, z: -668, cameraYaw: -Math.PI / 2 },
  },
  {
    id: 'cau-tinh-yeu',
    nameVi: 'Cầu Tình Yêu',
    nameEn: 'Love Bridge',
    category: 'bridge',
    latitudeDeg: 16.063444,
    longitudeDeg: 108.228981,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['tinh yeu', 'cau tinh yeu', 'love bridge', 'love'],
    // East-bank promenade at the pier entrance, facing west along it.
    viewpoint: { x: 2904, z: -980, cameraYaw: Math.PI / 2 },
  },
  {
    id: 'tuong-ca-chep-hoa-rong',
    nameVi: 'Tượng Cá chép hóa rồng',
    nameEn: 'Carp-Dragon Statue',
    category: 'park',
    latitudeDeg: 16.062946,
    longitudeDeg: 108.22929,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['ca chep', 'ca chep hoa rong', 'tuong ca chep', 'carp', 'carp dragon'],
    // Promenade west of the statue, facing east at it.
    viewpoint: { x: 2884, z: -945, cameraYaw: -Math.PI / 2 },
  },
  {
    id: 'tau-marina',
    nameVi: 'Tàu Marina',
    nameEn: 'Marina Restaurant Ship',
    category: 'park',
    latitudeDeg: 16.062539,
    longitudeDeg: 108.228981,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['marina', 'tau marina', 'marina ship', 'tau nha hang'],
    // East-bank promenade by the gangway, facing west at the ship.
    viewpoint: { x: 2894, z: -900, cameraYaw: Math.PI / 2 },
  },
];

export const ALL_LANDMARKS: readonly ExplorerLandmark[] = [...DANANG_LANDMARKS, ...EXTRA_LANDMARKS];

/**
 * Landmarks with real built/dressed geometry in the scene. Everything
 * else in coverage is generic GIS massing (playtest: Cho Con, T2,
 * 29-3 park and cathedral read as blank), so the tour only stops at
 * built places and the panel badges the rest honestly.
 */
export const BUILT_LANDMARK_IDS: ReadonlySet<string> = new Set([
  'cau-rong',
  'cau-song-han',
  'cau-tran-thi-ly',
  'song-han',
  'bai-bien-my-khe',
  'nga-6-cau-rong',
  'ham-bach-dang',
  'cong-vien-apec',
  'cau-tinh-yeu',
  'tuong-ca-chep-hoa-rong',
  'tau-marina',
]);

export function isBuiltLandmark(landmark: DaNangLandmark): boolean {
  return BUILT_LANDMARK_IDS.has(landmark.id);
}

/** Out-of-coverage landmarks must not teleport to empty grass. */
export function canTeleportToLandmark(landmark: DaNangLandmark): boolean {
  return isInsideCoverage(landmark);
}

export function landmarkDistanceMeters(
  landmark: DaNangLandmark,
  from: { x: number; z: number } | null | undefined
): number | null {
  if (!from) return null;
  // Hand-built places: distance to the safe viewpoint the player
  // would actually land on, not the approximate geo point.
  const viewpoint = (landmark as ExplorerLandmark).viewpoint;
  const point = viewpoint ?? landmarkWorldPosition(landmark);
  return Math.hypot(point.x - from.x, point.z - from.z);
}

/**
 * Sort by distance from the player, nearest first (playtest
 * 2026-12-30: the list was in dataset order, so nearby places were
 * buried). Without a position the input order is kept. Stable for
 * equal distances; the input array is not mutated.
 */
export function sortLandmarksByDistance<T extends DaNangLandmark>(
  landmarks: readonly T[],
  from: { x: number; z: number } | null | undefined
): T[] {
  if (!from) return [...landmarks];
  return landmarks
    .map((landmark, index) => ({
      landmark,
      index,
      distance: landmarkDistanceMeters(landmark, from) ?? Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .map((entry) => entry.landmark);
}

export function filterLandmarks(
  query: string,
  landmarks: readonly ExplorerLandmark[] = ALL_LANDMARKS
): ExplorerLandmark[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [...landmarks];
  return landmarks.filter(
    (landmark) =>
      normalizeSearchText(landmark.nameVi).includes(needle) ||
      normalizeSearchText(landmark.nameEn).includes(needle) ||
      (landmark.aliases ?? []).some((alias) => normalizeSearchText(alias).includes(needle))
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
  /** Presentation framing: camera distance behind the character (meters). */
  readonly cameraDistanceMeters: number;
  /** Presentation framing: camera pitch (radians, positive looks down). */
  readonly cameraPitchRadians: number;
  /** Bridge landmark: runtime snaps the viewpoint onto the deck sidewalk. */
  readonly snapToBridgeDeck?: boolean;
}

/**
 * Presentation framing per landmark category (QA rendered 2026-12-28):
 * a flat 55 m viewpoint put bridges/beaches at water level with the
 * landmark small in frame, and the airport viewpoint faced away from
 * its terminals. Viewpoint distance/direction and camera distance/pitch
 * are presentation choices only — the landmark position itself is the
 * real OSM representative point and is never moved.
 */
export interface LandmarkFraming {
  readonly viewDistanceMeters: number;
  readonly cameraDistanceMeters: number;
  readonly cameraPitchRadians: number;
  /**
   * 'toward-origin' stands between the anchor and the landmark looking
   * outward (inland viewpoint for a beach, west bank for a bridge);
   * 'away-from-origin' stands beyond the landmark looking back — used
   * for the airport, whose terminals sit north-east of the airfield
   * representative point, toward the anchor.
   */
  readonly offsetDirection: 'toward-origin' | 'away-from-origin' | 'perpendicular-south';
}

const FRAMING_BY_CATEGORY: Record<DaNangLandmark['category'], LandmarkFraming> = {
  airport: {
    viewDistanceMeters: 110,
    cameraDistanceMeters: 10,
    cameraPitchRadians: 0.32,
    offsetDirection: 'away-from-origin',
  },
  beach: {
    viewDistanceMeters: 80,
    cameraDistanceMeters: 11,
    cameraPitchRadians: 0.34,
    offsetDirection: 'toward-origin',
  },
  bridge: {
    // Owner report 2026-12-29: teleporting to a bridge must land ON
    // the deck sidewalk (offset south of the centreline point),
    // facing along the bridge — never in/under the river.
    viewDistanceMeters: 14,
    cameraDistanceMeters: 18,
    cameraPitchRadians: 0.18,
    offsetDirection: 'perpendicular-south',
  },
  cinema: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
  hospital: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
  lake: {
    viewDistanceMeters: 110,
    cameraDistanceMeters: 14,
    cameraPitchRadians: 0.4,
    offsetDirection: 'toward-origin',
  },
  mall: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
  market: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
  mountain: {
    viewDistanceMeters: 260,
    cameraDistanceMeters: 18,
    cameraPitchRadians: 0.45,
    offsetDirection: 'toward-origin',
  },
  museum: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
  park: {
    viewDistanceMeters: 130,
    cameraDistanceMeters: 14,
    cameraPitchRadians: 0.4,
    offsetDirection: 'toward-origin',
  },
  peninsula: {
    viewDistanceMeters: 260,
    cameraDistanceMeters: 18,
    cameraPitchRadians: 0.45,
    offsetDirection: 'toward-origin',
  },
  river: {
    // Stand on the west-bank promenade looking across the river,
    // not mid-river (owner report 2026-12-29).
    viewDistanceMeters: 320,
    cameraDistanceMeters: 11,
    cameraPitchRadians: 0.3,
    offsetDirection: 'toward-origin',
  },
  stadium: {
    viewDistanceMeters: 180,
    cameraDistanceMeters: 16,
    cameraPitchRadians: 0.42,
    offsetDirection: 'toward-origin',
  },
  station: {
    viewDistanceMeters: 110,
    cameraDistanceMeters: 14,
    cameraPitchRadians: 0.38,
    offsetDirection: 'toward-origin',
  },
  university: {
    viewDistanceMeters: 110,
    cameraDistanceMeters: 14,
    cameraPitchRadians: 0.38,
    offsetDirection: 'toward-origin',
  },
  worship: {
    viewDistanceMeters: 95,
    cameraDistanceMeters: 12.5,
    cameraPitchRadians: 0.36,
    offsetDirection: 'toward-origin',
  },
};

/** Presentation framing for a landmark's category. */
export function landmarkFraming(landmark: DaNangLandmark): LandmarkFraming {
  return FRAMING_BY_CATEGORY[landmark.category];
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
  viewDistanceOverrideMeters?: number
): FlyTarget {
  const framing = landmarkFraming(landmark);
  const extra = landmark as ExplorerLandmark;
  if (extra.viewpoint) {
    return {
      x: extra.viewpoint.x,
      z: extra.viewpoint.z,
      cameraYaw: extra.viewpoint.cameraYaw,
      clamped: false,
      distanceToLandmarkMeters: 0,
      cameraDistanceMeters: 16,
      cameraPitchRadians: 0.22,
      snapToBridgeDeck: false,
    };
  }
  const viewDistanceMeters = viewDistanceOverrideMeters ?? framing.viewDistanceMeters;
  const point = landmarkWorldPosition(landmark);
  const length = Math.hypot(point.x, point.z);
  const towardOrigin = length > 1 ? { x: -point.x / length, z: -point.z / length } : { x: 0, z: 1 };
  // Bridges/rivers run roughly east-west across the Han: a viewpoint on
  // the axis lands under the deck (rendered QA 2026-12-28), so offset
  // perpendicular to the axis on the south side for a side elevation.
  let offset = towardOrigin;
  if (framing.offsetDirection === 'away-from-origin') {
    offset = { x: -towardOrigin.x, z: -towardOrigin.z };
  } else if (framing.offsetDirection === 'perpendicular-south') {
    // Bridges run east-west: pure south offset lands on the south
    // sidewalk of the deck (grounding raises the character to deck
    // height via the bridge deck surfaces).
    offset = { x: 0, z: 1 };
  }
  let x = point.x + offset.x * viewDistanceMeters;
  let z = point.z + offset.z * viewDistanceMeters;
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
  // Bridges run east-west: stand on the south sidewalk facing east
  // along the deck toward the head/pylon (camera behind, west).
  const cameraYaw = landmark.category === 'bridge' && !clamped ? -Math.PI / 2 : Math.atan2(offsetX, offsetZ);
  return {
    x,
    z,
    cameraYaw,
    clamped,
    distanceToLandmarkMeters: Math.hypot(offsetX, offsetZ),
    cameraDistanceMeters: framing.cameraDistanceMeters,
    cameraPitchRadians: framing.cameraPitchRadians,
    snapToBridgeDeck: landmark.category === 'bridge' && !clamped,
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
