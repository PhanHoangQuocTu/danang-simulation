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
 * landmark (the panel's initial list). The default set is the
 * corridor phase only; pass ALL_LANDMARKS explicitly for the full
 * dataset (deep-link resolution still sees every landmark).
 */
/** Explorer landmark: dataset entry or hand-built scene place (nga 6 / underpass). */
export interface ExplorerLandmark extends DaNangLandmark {
  readonly aliases?: readonly string[];
  /**
   * Hand-built viewpoint (world metres); bypasses geo projection.
   * `groundYMeters` is the presentation-surface height at the viewpoint
   * when the DEM sample there is not the walkable surface (east-bank
   * quay slab over 0 m river cells, flattened promenade level). The
   * runtime must land the character at this height instead of the raw
   * terrain sample; see FlyTarget.groundYMeters.
   */
  readonly viewpoint?: {
    readonly x: number;
    readonly z: number;
    readonly cameraYaw: number;
    readonly groundYMeters?: number;
  };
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
    // On the quay slab (east-bank.ts EAST_BANK_QUAY x2886..2916,
    // y 4.9): the DEM sample here is a 0 m river cell, so the
    // groundY override is what keeps the character on the deck.
    viewpoint: { x: 2910, z: -980, cameraYaw: Math.PI / 2, groundYMeters: 4.9 },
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
    // Quay slab east of the statue (x2884 was west of the slab edge
    // 2886, over water), facing west at it; groundY = slab top.
    viewpoint: { x: 2908, z: -945, cameraYaw: Math.PI / 2, groundYMeters: 4.9 },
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
    viewpoint: { x: 2908, z: -900, cameraYaw: Math.PI / 2, groundYMeters: 4.9 },
  },
  // Corridor phase (2026-12-30): the Bach Dang promenade entry and
  // the signed west-frontage buildings. Footprint centroids / OSM ids
  // are the real GIS-pilot buildings (bach-dang.ts
  // BACH_DANG_BUSINESS_SIGNS): Green Plaza centroid (2305,-1017),
  // VTV8 (2311,-810), Hilton (2367,-2013), Courtyard (2355,-1969).
  // Hilton/Courtyard stand NORTH of Han River Bridge (50/58 Bach
  // Dang), so their viewpoints are at their real z, not in the
  // detailed segment. Viewpoints stand on the promenade east of the
  // frontage facing west (cameraYaw +PI/2); groundY is the flattened
  // promenade level 5.1 m (+0.18 m paving inside the segment).
  {
    id: 'pho-di-bo-bach-dang',
    nameVi: 'Phố đi bộ Bạch Đằng',
    nameEn: 'Bach Dang Walking Street',
    category: 'park',
    latitudeDeg: 16.062358,
    longitudeDeg: 108.224265,
    osmType: 'node',
    osmId: 0,
    source: 'nominatim',
    aliases: ['pho di bo', 'bach dang', 'walking street', 'promenade', 'bo song'],
    // Spawn promenade east of the road centreline, facing east
    // across the Han River toward Dragon Bridge.
    viewpoint: { x: 2361, z: -880, cameraYaw: -Math.PI / 2, groundYMeters: 5.28 },
  },
  {
    id: 'green-plaza',
    nameVi: 'Khách sạn Green Plaza',
    nameEn: 'Green Plaza Hotel',
    category: 'mall',
    latitudeDeg: 16.063597,
    longitudeDeg: 108.223742,
    osmType: 'way',
    osmId: 302770813,
    source: 'osm-api-pilot',
    aliases: ['green plaza', 'khach san green plaza'],
    viewpoint: { x: 2355, z: -1017, cameraYaw: Math.PI / 2, groundYMeters: 5.28 },
  },
  {
    id: 'vtv8',
    nameVi: 'Đài Truyền hình VTV8',
    nameEn: 'VTV8 Television Station',
    category: 'museum',
    latitudeDeg: 16.061725,
    longitudeDeg: 108.223798,
    osmType: 'way',
    osmId: 302904473,
    source: 'osm-api-pilot',
    aliases: ['vtv8', 'vtv 8', 'dai truyen hinh'],
    viewpoint: { x: 2355, z: -810, cameraYaw: Math.PI / 2, groundYMeters: 5.28 },
  },
  {
    id: 'courtyard-by-marriott',
    nameVi: 'Courtyard by Marriott Đà Nẵng',
    nameEn: 'Courtyard by Marriott Da Nang Han River',
    category: 'mall',
    latitudeDeg: 16.072207,
    longitudeDeg: 108.224209,
    osmType: 'way',
    osmId: 754677605,
    source: 'osm-api-pilot',
    aliases: ['courtyard', 'marriott', 'courtyard marriott'],
    viewpoint: { x: 2440, z: -1969, cameraYaw: Math.PI / 2, groundYMeters: 5.1 },
  },
  {
    id: 'hilton-da-nang',
    nameVi: 'Hilton Đà Nẵng',
    nameEn: 'Hilton Da Nang',
    category: 'mall',
    latitudeDeg: 16.072605,
    longitudeDeg: 108.224321,
    osmType: 'way',
    osmId: 655921406,
    source: 'osm-api-pilot',
    aliases: ['hilton', 'hilton da nang'],
    viewpoint: { x: 2440, z: -2012, cameraYaw: Math.PI / 2, groundYMeters: 5.1 },
  },
];

export const ALL_LANDMARKS: readonly ExplorerLandmark[] = [...DANANG_LANDMARKS, ...EXTRA_LANDMARKS];

/**
 * Corridor phase scope (2026-12-30): only the Han River corridor —
 * Han River Bridge to Dragon Bridge along Bach Dang, plus the
 * east-bank waterfront — is built/dressed. Landmark list, search,
 * tour and minimap expose ONLY these entries; everything else (My
 * Khe, Tran Thi Ly, markets, airport, …) is hidden until its phase,
 * and deep-links to it show a notice instead of teleporting.
 * Order is geographic, north to south then east bank.
 */
export const CORRIDOR_LANDMARK_IDS: readonly string[] = [
  'hilton-da-nang',
  'courtyard-by-marriott',
  'cau-song-han',
  'song-han',
  'green-plaza',
  'pho-di-bo-bach-dang',
  'vtv8',
  'ham-bach-dang',
  'nga-6-cau-rong',
  'cau-rong',
  'cong-vien-apec',
  'tau-marina',
  'tuong-ca-chep-hoa-rong',
  'cau-tinh-yeu',
];

export const CORRIDOR_LANDMARK_ID_SET: ReadonlySet<string> = new Set(CORRIDOR_LANDMARK_IDS);

/** Corridor entries resolved against the full dataset, in corridor order. */
export const CORRIDOR_LANDMARKS: readonly ExplorerLandmark[] = CORRIDOR_LANDMARK_IDS.flatMap((id) => {
  const landmark = ALL_LANDMARKS.find((entry) => entry.id === id);
  return landmark ? [landmark] : [];
});

export function isCorridorLandmark(landmark: DaNangLandmark): boolean {
  return CORRIDOR_LANDMARK_ID_SET.has(landmark.id);
}

/**
 * Corridor bounds in world metres (west frontage to east-bank quay,
 * Hilton/Han Bridge north to APEC/Dragon Bridge south). The minimap
 * clamps its labels into this box and never labels anything outside.
 */
export const CORRIDOR_BOUNDS = {
  minXMeters: 2200,
  maxXMeters: 2950,
  minZMeters: -2100,
  maxZMeters: -600,
} as const;

export function clampToCorridorBounds(point: { x: number; z: number }): { x: number; z: number } {
  return {
    x: Math.min(Math.max(point.x, CORRIDOR_BOUNDS.minXMeters), CORRIDOR_BOUNDS.maxXMeters),
    z: Math.min(Math.max(point.z, CORRIDOR_BOUNDS.minZMeters), CORRIDOR_BOUNDS.maxZMeters),
  };
}

export interface CorridorMinimapLabel {
  readonly id: string;
  readonly nameVi: string;
  readonly nameEn: string;
  /** Normalized viewport position, 0..1 (only labels inside are returned). */
  readonly u: number;
  readonly v: number;
}

/**
 * Project corridor landmarks to minimap viewport coordinates.
 * `center` is the map centre (player when following), `halfSpanMeters`
 * half the visible span. Landmark points are clamped into the
 * corridor bounds first; labels outside the viewport are dropped so
 * the compact map never shows off-corridor or off-screen names.
 */
export function corridorMinimapLabels(
  center: { x: number; z: number },
  halfSpanMeters: number,
  landmarks: readonly ExplorerLandmark[] = CORRIDOR_LANDMARKS
): CorridorMinimapLabel[] {
  if (!Number.isFinite(halfSpanMeters) || halfSpanMeters <= 0) return [];
  const labels: CorridorMinimapLabel[] = [];
  for (const landmark of landmarks) {
    if (!isCorridorLandmark(landmark)) continue;
    const point = clampToCorridorBounds(landmark.viewpoint ?? landmarkWorldPosition(landmark));
    const u = 0.5 + (point.x - center.x) / (2 * halfSpanMeters);
    const v = 0.5 + (point.z - center.z) / (2 * halfSpanMeters);
    if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) continue;
    labels.push({ id: landmark.id, nameVi: landmark.nameVi, nameEn: landmark.nameEn, u, v });
  }
  return labels;
}

/**
 * Landmarks with real built/dressed geometry in the scene. In the
 * corridor phase that is exactly the corridor set: My Khe and Tran
 * Thi Ly were removed here (their phases are hidden), so the tour
 * and panel never present them as built.
 */
export const BUILT_LANDMARK_IDS: ReadonlySet<string> = CORRIDOR_LANDMARK_ID_SET;

export function isBuiltLandmark(landmark: DaNangLandmark): boolean {
  return BUILT_LANDMARK_IDS.has(landmark.id);
}

/** Out-of-coverage landmarks must not teleport to empty grass. */
export function canTeleportToLandmark(landmark: DaNangLandmark): boolean {
  // Corridor phase: outside-corridor landmarks never teleport, even
  // when inside DEM coverage (My Khe, Tran Thi Ly, markets, …).
  return isCorridorLandmark(landmark) && isInsideCoverage(landmark);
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
  landmarks: readonly ExplorerLandmark[] = CORRIDOR_LANDMARKS
): ExplorerLandmark[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [...landmarks];
  // Rank: name-prefix, then name-contains, then alias-only — so
  // "cau rong" selects Dragon Bridge, not "Nga 6 chan cau Rong" or
  // the underpass alias "ham cau rong".
  const tiers: ExplorerLandmark[][] = [[], [], []];
  for (const landmark of landmarks) {
    const names = [normalizeSearchText(landmark.nameVi), normalizeSearchText(landmark.nameEn)];
    if (names.some((name) => name.startsWith(needle))) tiers[0]!.push(landmark);
    else if (names.some((name) => name.includes(needle))) tiers[1]!.push(landmark);
    else if ((landmark.aliases ?? []).some((alias) => normalizeSearchText(alias).includes(needle)))
      tiers[2]!.push(landmark);
  }
  return tiers.flat();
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
  /**
   * Presentation-surface height at the viewpoint (metres) when the raw
   * DEM sample is not walkable there (east-bank quay slab over 0 m
   * river cells). Runtime landing/grounding must prefer this over the
   * terrain sample at (x, z).
   */
  readonly groundYMeters?: number;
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
    // Synthetic world (180 m, not geographic): a corridor viewpoint at
    // x~2400 would land off-terrain, so clamp into coverage/boundary
    // and report it, exactly like the geo-projected path below.
    let x = extra.viewpoint.x;
    let z = extra.viewpoint.z;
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
    return {
      x,
      z,
      cameraYaw: extra.viewpoint.cameraYaw,
      clamped,
      distanceToLandmarkMeters: clamped ? Math.hypot(extra.viewpoint.x - x, extra.viewpoint.z - z) : 0,
      cameraDistanceMeters: 16,
      cameraPitchRadians: 0.22,
      snapToBridgeDeck: false,
      groundYMeters: clamped ? undefined : extra.viewpoint.groundYMeters,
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
