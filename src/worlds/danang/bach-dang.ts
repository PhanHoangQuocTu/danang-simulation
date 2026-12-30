import * as THREE from 'three';
import type { StaticCollider } from '@/engine/character/colliders';
import type { ResourceScope } from '@/engine/core/resources';
import { geoToWorld } from '@/engine/geospatial/core';
import { buildBuildingGeometry, mergeGeometries, paintGeometry, type ElevationSampler } from '@/engine/gis/geometry';
import type { GisBuilding, GisPoint, GisRoad } from '@/engine/gis/type';
import { DANANG_GEO_REFERENCE } from './georeference';
import { routeCorridorFactor, routeFlattenedElevation } from './route';
import { BACH_DANG_TUNNEL } from './nga6';

/**
 * Bach Dang entry segment (2026-12-28, project-owner decision).
 *
 * The scene did not read as Da Nang from the airport-anchor spawn, so
 * the default entry moved to one small, detailed place: the Bach Dang
 * promenade at the foot of Dragon Bridge, facing the Han River and
 * the bridge arch. The detailed segment is ~360 m of Bach Dang street
 * (world z -1090..-730, from north of the Le Hong Phong junction to
 * the Nguyen Van Linh / Dragon Bridge junction), built on the real
 * OSM centreline and building footprints already in the GIS asset.
 *
 * What is REAL (OpenStreetMap, ODbL): the Bach Dang centreline
 * (ways 693416427 / 693416739 / 693416738), road width class, the
 * building footprints and names on the west frontage, the bridge and
 * river position, and the DEM elevations everything drapes on.
 *
 * What is PROCEDURAL / VISUAL ESTIMATE (documented, never surveyed):
 * - the spawn point: centreline at world (2345.6, -880) offset 16 m
 *   east onto the promenade => lat 16.0623512, lon 108.2242708;
 * - promenade width, kerb, railing, embankment and lane-marking
 *   layout; tree / lamp / bench / bin positions (regular spacing
 *   along the promenade, not surveyed furniture);
 * - street-sign and building-sign placement (sign text is the real
 *   street / OSM building name);
 * - frontage building heights where OSM has none: a deterministic
 *   estimate from kind + footprint (see
 *   `estimateSegmentBuildingHeightMeters`). This segment is the ONE
 *   deliberate exception to the Phase 17 "unknown height stays flat"
 *   rule, made for recognisability at the entry point and labelled
 *   in the HUD diagnostics; everywhere else unknown heights remain
 *   flat footprints;
 * - the Han River water surface level/colour (DEM river cells are
 *   0 m; the plane sits at 0.18 m so it reads as water over them).
 *
 * Fidelity v4 (2026-12-29, owner-reported defects): static XZ
 * colliders for the railing, furniture, trees, vehicles and
 * frontage walls (the character previously walked through
 * everything; the DEM provider has no colliders), a steep stone
 * embankment wall meeting the water instead of a wide tan/green
 * slope, and muted flower-bed soil. Collision scope is this
 * segment only; generic GIS buildings elsewhere remain pass-through
 * and the boardwalk stays visual behind the railing line.
 *
 * Fidelity v3 (2026-12-29, owner feedback: river must read as
 * water, correct colours/objects/businesses, Dragon Bridge still
 * wrong): sky-reflective animated river surface with tour boats and
 * navigation buoys, ground-floor shopfronts/awnings/cafe terraces/
 * parked motorbikes along the west frontage, named-hotel signs ONLY
 * on real OSM footprints (Green Plaza / VTV8 / Luxury Hotel in the
 * segment; Hilton Da Nang + Courtyard extended north along Bach
 * Dang to their real footprints). HAIAN Riverfront is NOT in the
 * GIS dataset, so it is deliberately not placed. Generic cafe /
 * eatery styling carries no invented brand names.
 *
 * Fidelity overhaul (2026-12-28, project-owner feedback "không giống
 * phần nào cả" + reference photos of Bach Dang / Dragon Bridge /
 * Han River Bridge): reddish-brown BRICK promenade paving (procedural
 * canvas texture), flower beds along the railing, mature tree row
 * framing the first view, decorative light arches over the walkway,
 * a curved wooden boardwalk over the water, the white APEC-park
 * shell pavilion (stylised), stylised traffic, greenish-brown murky
 * river water, the east-bank Tran Hung Dao waterfront extruded in
 * the view corridor (same documented height-estimate exception,
 * counted in GIS-07), and hazy mountain-silhouette backdrops
 * (Son Tra / Ba Na / Marble Mountains directions, labelled stylised
 * — they are outside the DEM window). Photo sources consulted by the
 * parent agent: crystalbay.com / reatimes.vn / dulichvietnam.com.vn
 * (promenade), hasu-lab.jp / sovaba.travel / gplace.com (Dragon
 * Bridge), trangantravel / novotel-danang / sunworld (Han Bridge).
 */

/** Spawn on the Bach Dang promenade, derived from the OSM centreline. */
export const BACH_DANG_SPAWN = {
  latitudeDeg: 16.0623512,
  longitudeDeg: 108.2242708,
  /** OSM way whose centreline the spawn offsets from. */
  sourceOsmWayId: 693416739,
  /** Metres east of the centreline (promenade, between road and river). */
  promenadeOffsetMeters: 16,
} as const;

/**
 * Initial view target: toward the head at the east end (world
 * ~x2790, z-365), rotated further south-east than v2 so the head sits
 * inside the frame clear of the right-hand weather panel instead
 * of behind it (verified in the v3 first-frame screenshot).
 */
export const DRAGON_BRIDGE_VIEW_TARGET = { latitudeDeg: 16.0577, longitudeDeg: 108.2283 } as const;

/** Segment extent in world metres (z south-positive; -1090 is the north end). */
export const BACH_DANG_SEGMENT = {
  minZMeters: -1090,
  maxZMeters: -730,
  roadName: 'Đường Bạch Đằng',
} as const;

/** Bilingual street-sign text (real street name; no locale switch needed). */
export const BACH_DANG_SIGN_LINES = ['ĐƯỜNG BẠCH ĐẰNG', 'Bach Dang Street'] as const;

/**
 * Han River water surface (fidelity v3): lighter sky-reflective
 * blue-green-brown so it reads as water day and dusk, not dark
 * green land. The DEM water-cell colour in terrain-mesh.ts uses the
 * same base hex so plane and terrain cells agree at the shoreline.
 */
export const HAN_RIVER_WATER = {
  baseColorHex: 0x74a39a,
  levelMeters: 0.18,
  specularHex: 0xd6ecec,
  shininess: 110,
} as const;

/**
 * Presentation-surface lift inside the detailed segment: ribbons
 * float 0.18 m over the DEM (see buildBachDangSegment), so the
 * character support surface rises by the same amount or the feet
 * sink into the brick paving. Zero outside the segment footprint.
 */
/**
 * Han River channel corridor in world metres. The 30 m DEM grid
 * interpolates the ~5 m bank down to 0 m river cells over a whole
 * cell, so without carving, a wide green/tan terrain slope pokes
 * through the water plane along both banks (owner-reported v4).
 * Terrain-mesh vertices inside this corridor below bank height are
 * depressed under the water plane; the stone embankment wall and
 * the east-bank frontage hide the corridor edges. Edges extend
 * under the promenade / east-bank frontage on purpose: with 30 m
 * vertices, a corridor starting at the railing still leaves the
 * bank-to-river triangle slope above the water plane for ~10 m
 * (verified in the v4 screenshot iteration).
 */
export const HAN_RIVER_CORRIDOR = {
  minXMeters: 2335,
  maxXMeters: 2905,
  // Extended north 2026-12-29 to cover Han River Bridge (z ~ -1965):
  // the old -1400 limit left the DSM bank slope uncarved there and
  // grass terrain poked through the east approach deck.
  minZMeters: -2150,
  maxZMeters: -420,
  bankHeightMeters: 7,
} as const;

/**
 * Han Bridge approach deck corridor (world metres, OSM run ends
 * west (2423,-1936) to east (2913,-2002)): DSM vertices within
 * `halfWidthMeters` of the centreline are capped below the deck so
 * bank/building DSM noise cannot poke through the approach deck
 * east of the river corridor (x > 2905) or beside the ramps.
 */
export const HAN_BRIDGE_DECK_CORRIDOR = {
  axMeters: 2400,
  azMeters: -1933,
  bxMeters: 2960,
  bzMeters: -2008,
  halfWidthMeters: 13,
  blendMeters: 22,
  maxHeightMeters: 4.6,
} as const;

/**
 * Flattened segment corridor (2026-12-29 owner reports: wavy road,
 * floating trees). The DEM here is a DSM: 30 m cells mix road,
 * promenade, trees and buildings, so draped surfaces undulated like
 * waves and prop bases hung above dips. Inside the corridor the
 * presentation surface is one level elevation (visual level near the
 * segment median; spawn DEM 4.93 m, road DSM up to ~6.8 m), blended
 * back to raw DEM over 35 m at the edges. DEM outside is untouched.
 */
/** Dragon Bridge deck corridor: cap DSM under the raised deck/nga6 so
 * grass strips and median z-fighting cannot cover the carriageway. */
export const DRAGON_BRIDGE_DECK_CORRIDOR = {
  axMeters: 2260,
  azMeters: -688,
  bxMeters: 3100,
  bzMeters: -682,
  halfWidthMeters: 26,
  blendMeters: 34,
  maxHeightMeters: 6.5,
} as const;
export const NGA6_ROAD_CORRIDOR = {
  axMeters: 2180,
  azMeters: -760,
  bxMeters: 2400,
  bzMeters: -720,
  halfWidthMeters: 42,
  blendMeters: 30,
  maxHeightMeters: 6.2,
} as const;

export const BACH_DANG_LEVEL_Y = 5.1;
export const BACH_DANG_FLAT_CORRIDOR = {
  minXMeters: 2248,
  maxXMeters: 2382,
  minZMeters: -1105,
  maxZMeters: -665,
  blendMeters: 35,
} as const;
/** Flower-bed strip offsets from centreline (flowers stay inside). */
export const BACH_DANG_FLOWER_BED = { minOffsetMeters: 21.3, maxOffsetMeters: 22.8 } as const;

function flatBlendFactor(x: number, z: number): number {
  const c = BACH_DANG_FLAT_CORRIDOR;
  const dx = Math.max(c.minXMeters - x, 0, x - c.maxXMeters);
  const dz = Math.max(c.minZMeters - z, 0, z - c.maxZMeters);
  const outside = Math.hypot(dx, dz);
  if (outside <= 0) return 1;
  if (outside >= c.blendMeters) return 0;
  const t = 1 - outside / c.blendMeters;
  return t * t * (3 - 2 * t);
}

/** Elevation with the segment corridor flattened to BACH_DANG_LEVEL_Y. */
export function bachDangFlattenedElevation(x: number, z: number, terrainY: number): number {
  // 3-lane underpass bore: carve terrain below the deepest (side)
  // lane floor so grass/DSM never pokes through the tunnel floors.
  const t = BACH_DANG_TUNNEL;
  if (Math.abs(x - t.centreX) <= t.halfWidthMeters + 3 && z >= t.northZ - 4 && z <= t.southZ + 4) {
    return Math.min(terrainY, t.sideBottomY - 0.7);
  }
  const factor = flatBlendFactor(x, z);
  const segment = terrainY + (BACH_DANG_LEVEL_Y - terrainY) * factor;
  // Han -> Bach Dang -> Dragon route corridor (2026-12-30): the full
  // traversable route follows its designed profile, not raw DSM.
  if (routeCorridorFactor(x, z) > factor) return routeFlattenedElevation(x, z, segment);
  return segment;
}

/**
 * Support lift above raw terrain so feet/wheels/props rest on the
 * flattened presentation surface (level + 0.18 m paving) inside the
 * corridor instead of bobbing with DSM noise.
 */
export function bachDangGroundLiftMeters(x: number, z: number, terrainY?: number): number {
  if (terrainY !== undefined && (flatBlendFactor(x, z) > 0 || routeCorridorFactor(x, z) > 0)) {
    return bachDangFlattenedElevation(x, z, terrainY) + 0.18 - terrainY;
  }
  const inside =
    x >= 2255 && x <= 2375 && z >= BACH_DANG_SEGMENT.minZMeters - 12 && z <= BACH_DANG_SEGMENT.maxZMeters + 55;
  return inside ? 0.18 : 0;
}

/**
 * Named businesses signed in the scene. Basis for every entry: the
 * sign sits on the building's REAL OpenStreetMap footprint in the
 * GIS dataset (never a fake placement). Hilton Da Nang (50 Bach
 * Dang) and Courtyard by Marriott (58 Bach Dang) stand north of the
 * detailed segment; their selection extends north along Bach Dang
 * to their real footprints. HAIAN Riverfront (182 Bach Dang) is
 * absent from the dataset and is therefore NOT placed.
 */
export interface BachDangBusinessSign {
  readonly osmId: number;
  readonly signText: string;
  readonly basis: string;
  readonly rooftop: boolean;
}
export const BACH_DANG_BUSINESS_SIGNS: readonly BachDangBusinessSign[] = [
  {
    osmId: 302770813,
    signText: 'GREEN PLAZA',
    basis: 'OSM footprint in segment (green facade + rooftop sign in reference photos)',
    rooftop: true,
  },
  { osmId: 302904473, signText: 'VTV8', basis: 'OSM footprint in segment', rooftop: false },
  { osmId: 694820615, signText: 'LUXURY HOTEL', basis: 'OSM footprint north of segment', rooftop: false },
  {
    osmId: 655921406,
    signText: 'HILTON DA NANG',
    basis: 'OSM footprint north along Bach Dang (50 Bach Dang)',
    rooftop: false,
  },
  {
    osmId: 754677605,
    signText: 'COURTYARD BY MARRIOTT',
    basis: 'OSM footprint north along Bach Dang (58 Bach Dang); OSM name "Courtyard Danang Han River"',
    rooftop: false,
  },
];

/**
 * Named Bach Dang hotels north of the detailed segment, selected by
 * OSM id so they extrude + sign at their real footprints instead of
 * the generic GIS pass (gis-layer excludes them there; GIS-07
 * counts stay honest because their OSM heights are known).
 */
export function selectNamedBachDangHotels(buildings: readonly GisBuilding[]): GisBuilding[] {
  const ids = new Set(BACH_DANG_BUSINESS_SIGNS.map((sign) => sign.osmId));
  return buildings.filter((building) => ids.has(building.osmId));
}

function toWorld(latitudeDeg: number, longitudeDeg: number): { x: number; z: number } {
  const world = geoToWorld({ latitudeDeg, longitudeDeg, ellipsoidalHeightMeters: 0 }, DANANG_GEO_REFERENCE.reference);
  return { x: world.x, z: world.z };
}

/** Spawn in world metres (x east, z south-positive). */
export function bachDangSpawnWorld(): { x: number; z: number } {
  return toWorld(BACH_DANG_SPAWN.latitudeDeg, BACH_DANG_SPAWN.longitudeDeg);
}

/**
 * Initial camera yaw for the geographic entry: the camera sits behind
 * the character, who faces the Dragon Bridge arch across the river.
 * Camera position is spawn + (sin yaw, cos yaw) * distance and the
 * view direction is the negation, hence atan2(-dx, -dz).
 */
export function bachDangEntryCameraYaw(): number {
  const spawn = bachDangSpawnWorld();
  const bridge = toWorld(DRAGON_BRIDGE_VIEW_TARGET.latitudeDeg, DRAGON_BRIDGE_VIEW_TARGET.longitudeDeg);
  return Math.atan2(-(bridge.x - spawn.x), -(bridge.z - spawn.z));
}

/**
 * Deterministic VISUAL-ESTIMATE height for a segment frontage building
 * whose OSM height is unknown. Floors derive from kind and footprint
 * area with a stable per-building variation from the OSM id, at the
 * same 3.0 m/level assumption the GIS layer uses for level counts.
 * Only ever applied inside the Bach Dang segment (see file header).
 */
export function estimateSegmentBuildingHeightMeters(building: GisBuilding): number {
  const hash = Math.abs(building.osmId * 2654435761) % 1000;
  const area = Math.abs(building.areaM2);
  let floors: number;
  switch (building.kind) {
    case 'hotel':
    case 'office':
    case 'commercial':
      floors = 11 + (hash % 8);
      break;
    case 'apartments':
    case 'residential':
      floors = 5 + (hash % 5);
      break;
    case 'house':
    case 'detached':
    case 'terrace':
      floors = 3 + (hash % 3);
      break;
    case 'church':
    case 'cathedral':
    case 'temple':
    case 'shrine':
      floors = 5;
      break;
    default:
      if (area > 900) floors = 9 + (hash % 6);
      else if (area > 350) floors = 6 + (hash % 5);
      else floors = 4 + (hash % 4);
      break;
  }
  return floors * 3;
}

/**
 * West-frontage buildings of the segment: footprint centroid west of
 * the Bach Dang centreline, close enough to form the street wall, and
 * inside the segment z range. These are extruded by the segment
 * builder (with the documented height estimate when OSM has none)
 * instead of the generic GIS building pass.
 */
export function selectBachDangFrontage(buildings: readonly GisBuilding[]): GisBuilding[] {
  return buildings.filter((building) => {
    let cx = 0;
    let cz = 0;
    let maxX = Number.NEGATIVE_INFINITY;
    for (const point of building.outer) {
      cx += point.x;
      cz += point.z;
      if (point.x > maxX) maxX = point.x;
    }
    cx /= building.outer.length;
    cz /= building.outer.length;
    return (
      cz >= BACH_DANG_SEGMENT.minZMeters - 160 &&
      cz <= BACH_DANG_SEGMENT.maxZMeters + 130 &&
      cx >= 2170 &&
      cx < 2342 &&
      maxX > 2240
    );
  });
}

/**
 * East-bank (Tran Hung Dao) waterfront buildings in the entry view
 * corridor: real OSM footprints across the Han River from spawn,
 * extruded by the segment builder under the same documented
 * height-estimate exception as the west frontage, so the far bank
 * reads as the dense hotel waterfront in the reference photos
 * instead of flat footprints on green. Counted in GIS-07.
 */
export function selectEastBankWaterfront(buildings: readonly GisBuilding[]): GisBuilding[] {
  return buildings.filter((building) => {
    let cx = 0;
    let cz = 0;
    for (const point of building.outer) {
      cx += point.x;
      cz += point.z;
    }
    cx /= building.outer.length;
    cz /= building.outer.length;
    return cx >= 2870 && cx <= 3420 && cz >= -1780 && cz <= -40 && Math.abs(building.areaM2) >= 95;
  });
}

export interface BachDangSegmentResult {
  readonly group: THREE.Group;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly trees: number;
  readonly lamps: number;
  readonly benches: number;
  readonly bins: number;
  /** Decorative light arches over the promenade (walking-street signature). */
  readonly lightArches: number;
  /** Instanced flower dots in the railing flower beds. */
  readonly flowers: number;
  /** Stylised traffic vehicles on Bach Dang. */
  readonly vehicles: number;
  readonly frontageBuildings: number;
  /** East-bank waterfront buildings extruded in the view corridor. */
  readonly eastBankBuildings: number;
  /**
   * Frontage + east-bank buildings extruded at the documented
   * visual-estimate height (the GIS-07 exception count).
   */
  readonly estimatedHeightBuildings: number;
  readonly namedSigns: readonly string[];
  /** Named business signs placed, each on its real OSM footprint. */
  readonly businessSigns: readonly BachDangBusinessSign[];
  /** Ground-floor shopfronts (glass + awning + sign board) on the west frontage. */
  readonly shopfronts: number;
  /** Cafe terrace sets (table + chairs + umbrella) on the west sidewalk. */
  readonly cafeTerraces: number;
  /** Parked motorbikes in rows along the west sidewalk. */
  readonly parkedMotorbikes: number;
  /** Stylised NPC people on the promenade / in APEC park. */
  readonly people: number;
  /** Stylised tour boats floating at water level. */
  readonly tourBoats: number;
  /** Red/green navigation buoys in the channel. */
  readonly navigationBuoys: number;
  readonly segmentLengthMeters: number;
  /** Static XZ colliders for everything placed in the segment. */
  readonly colliders: readonly StaticCollider[];
  /** Materials the runtime drives at night (water darkening, lamps). */
  readonly nightMaterials: {
    readonly water: THREE.MeshPhongMaterial | null;
    readonly lampHead: THREE.MeshStandardMaterial | null;
    readonly archStrip: THREE.MeshStandardMaterial | null;
    /** Additive halo at lamp heads only (opacity driven at dusk). */
    readonly lampGlow: THREE.MeshBasicMaterial | null;
    /** Lit-window quads; runtime scales colour with dusk factor. */
    readonly windowGlow: THREE.MeshBasicMaterial | null;
    /** Ground-floor sign boards / canopy strips (colour-scaled). */
    readonly shopGlow: THREE.MeshBasicMaterial | null;
    /** Named building + street sign boards (emissive-driven). */
    readonly signGlow: readonly THREE.MeshStandardMaterial[];
  };
}

type Rgb = readonly [number, number, number];
const ASPHALT: Rgb = [0.16, 0.17, 0.2];
const MARKING_WHITE: Rgb = [0.92, 0.93, 0.94];
const MARKING_YELLOW: Rgb = [0.95, 0.75, 0.2];
const PAVE_JOINT: Rgb = [0.45, 0.26, 0.19];
const SIDEWALK: Rgb = [0.6, 0.42, 0.34];
const KERB: Rgb = [0.78, 0.79, 0.8];
const URBAN_GROUND: Rgb = [0.52, 0.5, 0.46];
const EMBANKMENT: Rgb = [0.34, 0.36, 0.35];
const RAILING: Rgb = [0.24, 0.34, 0.32];
const FLOWER_BED_GREEN: Rgb = [0.3, 0.23, 0.15];
const HEDGE_GREEN: Rgb = [0.13, 0.25, 0.13];
const BOARDWALK_WOOD: Rgb = [0.34, 0.23, 0.14];
const BOARDWALK_WOOD_DARK: Rgb = [0.26, 0.17, 0.1];

interface CentrelineSample {
  readonly x: number;
  readonly z: number;
  /** Unit direction along the street (south -> north). */
  readonly dx: number;
  readonly dz: number;
  readonly distance: number;
}

/** Bach Dang centreline samples every ~8 m across the segment, south to north. */
export function bachDangCentreline(roads: readonly GisRoad[]): CentrelineSample[] {
  const points: GisPoint[] = [];
  for (const road of roads) {
    if (road.name !== BACH_DANG_SEGMENT.roadName || road.bridge) continue;
    for (const point of road.points) {
      if (point.z >= BACH_DANG_SEGMENT.minZMeters - 20 && point.z <= BACH_DANG_SEGMENT.maxZMeters + 20) {
        points.push(point);
      }
    }
  }
  points.sort((a, b) => b.z - a.z);
  const unique: GisPoint[] = [];
  for (const point of points) {
    const last = unique[unique.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.z - last.z) > 1) unique.push(point);
  }
  if (unique.length < 2) return [];
  const samples: CentrelineSample[] = [];
  let distance = 0;
  for (let i = 1; i < unique.length; i++) {
    const a = unique[i - 1]!;
    const b = unique[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / 8));
    for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
      const t = step / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (samples.length > 0) {
        const prev = samples[samples.length - 1]!;
        distance += Math.hypot(x - prev.x, z - prev.z);
      }
      samples.push({ x, z, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, distance });
    }
  }
  return samples;
}

/** Point offset east (positive) / west (negative) of a centreline sample. */
function offsetPoint(sample: CentrelineSample, offsetMeters: number): { x: number; z: number } {
  // Direction runs south -> north; the east normal is (-dz, dx).
  return { x: sample.x - sample.dz * offsetMeters, z: sample.z + sample.dx * offsetMeters };
}

function sampleAtDistance(samples: readonly CentrelineSample[], distance: number): CentrelineSample {
  let best = samples[0]!;
  for (const sample of samples) {
    if (Math.abs(sample.distance - distance) < Math.abs(best.distance - distance)) best = sample;
  }
  return best;
}

/** Draped ribbon between two centreline offsets, vertex-coloured. */
function ribbonGeometry(
  samples: readonly CentrelineSample[],
  offsetA: number,
  offsetB: number,
  lift: number,
  color: Rgb,
  sampleElevation: ElevationSampler
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const sample of samples) {
    for (const offset of [offsetA, offsetB]) {
      const point = offsetPoint(sample, offset);
      const elevation = sampleElevation(point.x, point.z);
      if (elevation === null) return null;
      positions.push(point.x, elevation + lift, point.z);
      normals.push(0, 1, 0);
      // World-scale UVs (1 unit = 1 m) so the brick texture tiles at
      // a consistent size along and across the ribbon.
      uvs.push(offset, sample.distance);
    }
  }
  for (let i = 1; i < samples.length; i++) {
    const base = (i - 1) * 2;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return paintGeometry(geometry, color);
}

/** Flat quad strip (markings, joints, crosswalk stripes) as merged geometry. */
class QuadBuilder {
  readonly geometries: THREE.BufferGeometry[] = [];

  quad(
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
    c: { x: number; y: number; z: number },
    d: { x: number; y: number; z: number },
    color: Rgb
  ): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z],
        3
      )
    );
    const ab = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const ac = new THREE.Vector3(c.x - a.x, c.y - a.y, c.z - a.z);
    const normal = new THREE.Vector3().crossVectors(ab, ac).normalize();
    const normals = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      normals[i * 3] = normal.x;
      normals[i * 3 + 1] = normal.y;
      normals[i * 3 + 2] = normal.z;
    }
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    this.geometries.push(paintGeometry(geometry, color));
  }

  /** Axis-aligned-in-plan box between yBottom and yTop. */
  box(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    along: number,
    across: number,
    yBottom: number,
    yTop: number,
    color: Rgb
  ): void {
    const geometry = new THREE.BoxGeometry(along, yTop - yBottom, across);
    const matrix = new THREE.Matrix4().makeRotationY(Math.atan2(-dz, dx)).setPosition(cx, (yBottom + yTop) / 2, cz);
    geometry.applyMatrix4(matrix);
    this.geometries.push(paintGeometry(geometry, color));
  }
}

function signTexture(lines: readonly string[], background: string, foreground: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = lines.length > 1 ? 320 : 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = foreground;
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
    ctx.fillStyle = foreground;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, index) => {
      const base = index === 0 ? 132 : 88;
      const size = Math.min(base, Math.floor(880 / Math.max(4, line.length * 0.62)));
      ctx.font = `700 ${size}px Arial, sans-serif`;
      const y = lines.length > 1 ? canvas.height * (index === 0 ? 0.34 : 0.72) : canvas.height / 2;
      ctx.fillText(line, canvas.width / 2, y, canvas.width - 90);
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Procedural reddish-brown brick paving (photo feature: the Bach
 * Dang promenade is brick, not grey concrete). One canvas tile of
 * running-bond bricks with mortar joints and per-brick tone jitter;
 * repeats at world scale via ribbon UVs.
 */
function brickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#9a8474';
    ctx.fillRect(0, 0, 256, 256);
    const brickW = 64;
    const brickH = 32;
    for (let row = 0; row < 256 / brickH; row++) {
      const shift = row % 2 === 0 ? 0 : brickW / 2;
      for (let col = -1; col < 256 / brickW + 1; col++) {
        const jitter = ((row * 37 + col * 17) % 13) / 13;
        const r = Math.round(132 + jitter * 26);
        const g = Math.round(90 + jitter * 20);
        const b = Math.round(72 + jitter * 14);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(col * brickW + shift + 2, row * brickH + 2, brickW - 4, brickH - 4);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Murky greenish-brown Han River surface streaks (photo colour). */
function riverTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5f857c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i++) {
      const y = (i * 53) % 256;
      const x = (i * 97) % 256;
      const len = 24 + ((i * 29) % 70);
      const streakPalette = ['rgba(214,232,228,0.34)', 'rgba(110,138,120,0.34)', 'rgba(76,108,106,0.38)'];
      ctx.strokeStyle = streakPalette[i % 3]!;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + ((i % 5) - 2));
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(64, 84);
  texture.anisotropy = 8;
  return texture;
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index?.count ?? geometry.attributes.position!.count) / 3;
}

/**
 * Build the detailed Bach Dang segment on top of the generic GIS
 * layer. Returns null when the Bach Dang centreline is absent from
 * the dataset (the generic layer then stands alone and diagnostics
 * report the missing segment instead of faking it).
 */
export function buildBachDangSegment(
  scope: ResourceScope,
  roads: readonly GisRoad[],
  frontage: readonly GisBuilding[],
  eastBank: readonly GisBuilding[],
  rawSampleElevation: ElevationSampler
): BachDangSegmentResult | null {
  // All segment surfaces/props/buildings sample the flattened
  // corridor elevation so road/promenade are level and nothing floats.
  const sampleElevation: ElevationSampler = (x, z) => {
    const raw = rawSampleElevation(x, z);
    return raw === null ? null : bachDangFlattenedElevation(x, z, raw);
  };
  const samples = bachDangCentreline(roads);
  if (samples.length < 4) return null;
  const segmentLength = samples[samples.length - 1]!.distance;
  const group = new THREE.Group();
  group.name = 'bach-dang-segment';
  const colliders: StaticCollider[] = [];
  let waterMaterialRef: THREE.MeshPhongMaterial | null = null;
  let lampHeadMaterialRef: THREE.MeshStandardMaterial | null = null;
  let archStripMaterialRef: THREE.MeshStandardMaterial | null = null;
  let lampGlowMaterialRef: THREE.MeshBasicMaterial | null = null;
  let windowGlowMaterialRef: THREE.MeshBasicMaterial | null = null;
  let shopGlowMaterialRef: THREE.MeshBasicMaterial | null = null;
  const signGlowMaterials: THREE.MeshStandardMaterial[] = [];
  const addCircleColliders = (spots: readonly { x: number; z: number }[], radius: number) => {
    for (const spot of spots) colliders.push({ kind: 'circle', x: spot.x, z: spot.z, radius });
  };
  let triangles = 0;
  let drawCalls = 0;
  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string, shadows = false) => {
    const owned = scope.own(geometry);
    triangles += triangleCount(owned);
    drawCalls++;
    const mesh = new THREE.Mesh(owned, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    group.add(mesh);
    return mesh;
  };

  const surfaceMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 })
  );
  const surfaces: THREE.BufferGeometry[] = [];
  const pushRibbon = (offsetA: number, offsetB: number, lift: number, color: Rgb) => {
    const geometry = ribbonGeometry(samples, offsetA, offsetB, lift, color, sampleElevation);
    if (geometry !== null) surfaces.push(geometry);
  };

  // Urban ground patch under the segment (kills the flat-green look at
  // spawn): a draped grid west of the promenade, under roads/footprints.
  {
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const minX = 2262;
    const maxX = 2354;
    const minZ = BACH_DANG_SEGMENT.minZMeters - 12;
    const maxZ = BACH_DANG_SEGMENT.maxZMeters + 55;
    const stepX = 6;
    const stepZ = 6;
    const cols = Math.floor((maxX - minX) / stepX) + 1;
    const rows = Math.floor((maxZ - minZ) / stepZ) + 1;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = minX + col * stepX;
        const z = minZ + row * stepZ;
        const elevation = sampleElevation(x, z);
        positions.push(x, (elevation ?? 0) + 0.1, z);
        normals.push(0, 1, 0);
      }
    }
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < cols - 1; col++) {
        const base = row * cols + col;
        indices.push(base, base + cols, base + 1, base + 1, base + cols, base + cols + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    surfaces.push(paintGeometry(geometry, URBAN_GROUND));
  }

  // Road (detailed asphalt over the generic ribbon), promenade on the
  // river side, narrow west sidewalk, kerbs. Lifts are higher than
  // the generic GIS policy: the 30 m terrain-mesh triangles poke
  // through draped ribbons on the convex DSM bank slope (rendered QA
  // 2026-12-28), so segment surfaces float ~0.2 m over sampled DEM.
  pushRibbon(-7, 7, 0.22, ASPHALT);
  pushRibbon(-10.5, -7, 0.18, SIDEWALK);
  pushRibbon(6.7, 7.15, 0.3, KERB);
  pushRibbon(-7.15, -6.7, 0.3, KERB);
  // Flower bed strip along the railing (photo feature) + hedge line.
  pushRibbon(21.3, 22.8, 0.24, FLOWER_BED_GREEN);
  pushRibbon(20.45, 20.65, 0.34, HEDGE_GREEN);
  // Pale concrete coping at the promenade water edge (shoreline
  // contrast so the bank/water boundary reads at a glance).
  pushRibbon(23.15, 23.55, 0.26, [0.86, 0.87, 0.84]);
  // Brick promenade as its own textured mesh (reddish-brown brick).
  {
    const brick = ribbonGeometry(samples, 7, 23.5, 0.18, [1, 1, 1], sampleElevation);
    if (brick !== null) {
      const texture = scope.own(brickTexture());
      const material = scope.own(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.94, metalness: 0.0 }));
      addMesh(brick, material, 'bach-dang-brick-promenade');
    }
  }

  const quads = new QuadBuilder();
  const groundY = (x: number, z: number, lift: number): number => (sampleElevation(x, z) ?? 0) + lift;
  // Lane markings: solid edge lines, dashed lane dividers (3 lanes,
  // one-way northbound per OSM), yellow centre-side line.
  pushRibbon(-6.55, -6.4, 0.25, MARKING_WHITE);
  pushRibbon(6.4, 6.55, 0.25, MARKING_WHITE);
  pushRibbon(-6.15, -6.0, 0.25, MARKING_YELLOW);
  for (const laneOffset of [-2.33, 2.33]) {
    for (let d = 4; d < segmentLength - 6; d += 9) {
      const a = sampleAtDistance(samples, d);
      const b = sampleAtDistance(samples, d + 3.5);
      const pa = offsetPoint(a, laneOffset - 0.09);
      const pb = offsetPoint(a, laneOffset + 0.09);
      const pc = offsetPoint(b, laneOffset + 0.09);
      const pd = offsetPoint(b, laneOffset - 0.09);
      quads.quad(
        { ...pa, y: groundY(pa.x, pa.z, 0.25) },
        { ...pb, y: groundY(pb.x, pb.z, 0.25) },
        { ...pc, y: groundY(pc.x, pc.z, 0.25) },
        { ...pd, y: groundY(pd.x, pd.z, 0.25) },
        MARKING_WHITE
      );
    }
  }
  // Crosswalk across Bach Dang just north of the bridge junction.
  {
    const centre = sampleAtDistance(samples, 22);
    for (let offset = -6; offset <= 6; offset += 1.6) {
      const a = offsetPoint(centre, offset);
      const b = offsetPoint(centre, offset + 0.8);
      const along = { x: centre.dx * 1.7, z: centre.dz * 1.7 };
      quads.quad(
        { x: a.x - along.x, y: groundY(a.x, a.z, 0.26), z: a.z - along.z },
        { x: b.x - along.x, y: groundY(b.x, b.z, 0.26), z: b.z - along.z },
        { x: b.x + along.x, y: groundY(b.x, b.z, 0.26), z: b.z + along.z },
        { x: a.x + along.x, y: groundY(a.x, a.z, 0.26), z: a.z + along.z },
        MARKING_WHITE
      );
    }
  }
  // Drainage / pattern-break line down the brick promenade.
  pushRibbon(15.2, 15.42, 0.2, PAVE_JOINT);
  // Steep stone embankment wall from the promenade edge down to the
  // water (owner-reported v4: the previous 17.5 m tan slope plus
  // bright green flower strip read as land below the river; the
  // real Bach Dang bank is railing -> stone embankment -> water).
  // Toe at offset 26.2 m, only ~2.7 m east of the promenade edge.
  for (let i = 1; i < samples.length; i++) {
    const a = offsetPoint(samples[i - 1]!, 23.5);
    const b = offsetPoint(samples[i]!, 23.5);
    const aToe = offsetPoint(samples[i - 1]!, 26.2);
    const bToe = offsetPoint(samples[i]!, 26.2);
    quads.quad(
      { x: a.x, y: groundY(a.x, a.z, 0.18), z: a.z },
      { x: b.x, y: groundY(b.x, b.z, 0.18), z: b.z },
      { x: bToe.x, y: 0.05, z: bToe.z },
      { x: aToe.x, y: 0.05, z: aToe.z },
      EMBANKMENT
    );
    // Pale waterline strip where the embankment meets the river.
    const aFoam = offsetPoint(samples[i - 1]!, 25.4);
    const bFoam = offsetPoint(samples[i]!, 25.4);
    quads.quad(
      { x: aFoam.x, y: 0.24, z: aFoam.z },
      { x: bFoam.x, y: 0.24, z: bFoam.z },
      { x: bToe.x, y: 0.2, z: bToe.z },
      { x: aToe.x, y: 0.2, z: aToe.z },
      [0.88, 0.92, 0.9]
    );
  }
  // Riverside railing: two horizontal rails following the centreline
  // as thin vertical strips (posts are instanced below).
  for (const railHeight of [0.55, 1.05]) {
    for (let i = 1; i < samples.length; i++) {
      const a = offsetPoint(samples[i - 1]!, 23.1);
      const b = offsetPoint(samples[i]!, 23.1);
      const ya = groundY(a.x, a.z, 0.18) + railHeight;
      const yb = groundY(b.x, b.z, 0.18) + railHeight;
      quads.quad(
        { x: a.x, y: ya + 0.04, z: a.z },
        { x: b.x, y: yb + 0.04, z: b.z },
        { x: b.x, y: yb - 0.04, z: b.z },
        { x: a.x, y: ya - 0.04, z: a.z },
        RAILING
      );
    }
  }
  // Railing collision line: the character cannot cross into the river.
  for (let i = 1; i < samples.length; i++) {
    const a = offsetPoint(samples[i - 1]!, 23.1);
    const b = offsetPoint(samples[i]!, 23.1);
    colliders.push({ kind: 'segment', ax: a.x, az: a.z, bx: b.x, bz: b.z, radius: 0.16 });
  }
  surfaces.push(...quads.geometries);
  {
    const merged = mergeGeometries(surfaces);
    for (const geometry of surfaces) geometry.dispose();
    addMesh(merged, surfaceMaterial, 'bach-dang-surfaces');
  }

  // Han River water: greenish-brown murky plane (photo colour, not
  // dark blue) with procedural current streaks, over the DEM 0 m
  // river cells from the embankment to the east bank and beyond.
  {
    const water = new THREE.PlaneGeometry(1100, 2400, 1, 1);
    water.rotateX(-Math.PI / 2);
    water.translate(2900, 0.18, -1050);
    const texture = scope.own(riverTexture());
    // Phong specular glint + light sky-reflective base: reads as
    // water under both midday sun and dusk twilight, unlike the
    // previous dark green-brown standard material (read as land).
    const waterMaterial = scope.own(
      new THREE.MeshPhongMaterial({
        map: texture,
        color: 0xcfe0d8,
        specular: HAN_RIVER_WATER.specularHex,
        shininess: HAN_RIVER_WATER.shininess,
        transparent: true,
        opacity: 0.96,
      })
    );
    waterMaterialRef = waterMaterial;
    const waterMesh = addMesh(water, waterMaterial, 'han-river-water');
    // Animated ripple: drift the streak texture on each render.
    // The texture is owned by the resource scope; the hook only
    // mutates its offset, so disposal stays exactly-once.
    waterMesh.onBeforeRender = () => {
      const t = performance.now() / 1000;
      texture.offset.set((t * 0.006) % 1, (t * 0.0025) % 1);
    };
  }

  // Stylised Han River tour boats (white hull, canopy, wake) at
  // water level + red/green navigation buoys marking the channel.
  // Positions are presentation placement on the real river, not
  // tracked vessels.
  let tourBoats = 0;
  {
    const boats = new QuadBuilder();
    const hullWhite: Rgb = [0.94, 0.95, 0.96];
    const hullStripe: Rgb = [0.1, 0.35, 0.62];
    const canopyBlue: Rgb = [0.12, 0.42, 0.66];
    const glassDark: Rgb = [0.14, 0.24, 0.34];
    const wakePale: Rgb = [0.9, 0.94, 0.93];
    const boatSpots: readonly (readonly [number, number, number])[] = [
      // x, z, heading (rad, 0 = north)
      [2640, -700, 0.12],
      [2810, -1010, -0.08],
      [2700, -1260, 0.05],
    ];
    for (const [bx, bz, heading] of boatSpots) {
      const dx = Math.sin(heading);
      const dz = -Math.cos(heading);
      const y = HAN_RIVER_WATER.levelMeters;
      boats.box(bx, bz, dx, dz, 26, 6.4, y - 0.7, y + 1.1, hullWhite);
      boats.box(bx, bz, dx, dz, 26.2, 6.6, y + 0.55, y + 1.05, hullStripe);
      boats.box(bx - dx * 1.5, bz - dz * 1.5, dx, dz, 19, 5.2, y + 1.1, y + 3.1, glassDark);
      boats.box(bx - dx * 1.5, bz - dz * 1.5, dx, dz, 20.5, 6.0, y + 3.1, y + 3.75, canopyBlue);
      boats.box(bx + dx * 11.5, bz + dz * 11.5, dx, dz, 4.5, 4.4, y - 0.4, y + 1.5, hullWhite);
      // Wake: pale V trailing astern on the water surface.
      const sternX = bx - dx * 13;
      const sternZ = bz - dz * 13;
      for (const side of [1, -1] as const) {
        boats.quad(
          { x: sternX, y: y + 0.05, z: sternZ },
          { x: sternX - dx * 34 - dz * side * 7, y: y + 0.05, z: sternZ - dz * 34 + dx * side * 7 },
          { x: sternX - dx * 34 - dz * side * 9.5, y: y + 0.05, z: sternZ - dz * 34 + dx * side * 9.5 },
          { x: sternX - dz * side * 2.6, y: y + 0.05, z: sternZ + dx * side * 2.6 },
          wakePale
        );
      }
      tourBoats++;
    }
    const merged = mergeGeometries(boats.geometries);
    for (const geometry of boats.geometries) geometry.dispose();
    addMesh(merged, surfaceMaterial, 'han-river-tour-boats');
  }
  let navigationBuoys = 0;
  {
    const buoyGeometry = new THREE.ConeGeometry(0.85, 2.1, 10);
    buoyGeometry.translate(0, 1.0, 0);
    const buoyMaterial = scope.own(new THREE.MeshStandardMaterial({ roughness: 0.55 }));
    const spots: { x: number; y: number; z: number; dx: number; dz: number }[] = [];
    for (let i = 0; i < 7; i++) {
      spots.push({ x: 2760 + (i % 2) * 130, y: HAN_RIVER_WATER.levelMeters - 0.25, z: -560 - i * 175, dx: 0, dz: -1 });
    }
    const owned = scope.own(buoyGeometry);
    const instanced = scope.own(new THREE.InstancedMesh(owned, buoyMaterial, spots.length));
    const dummyBuoy = new THREE.Object3D();
    spots.forEach((spot, index) => {
      dummyBuoy.position.set(spot.x, spot.y, spot.z);
      dummyBuoy.rotation.set(0, index * 0.8, 0);
      dummyBuoy.scale.set(1, 1, 1);
      dummyBuoy.updateMatrix();
      instanced.setMatrixAt(index, dummyBuoy.matrix);
      instanced.setColorAt(index, new THREE.Color(index % 2 === 0 ? 0xc62828 : 0x1e7d46));
    });
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor !== null) instanced.instanceColor.needsUpdate = true;
    instanced.name = 'han-river-navigation-buoys';
    triangles += triangleCount(owned) * spots.length;
    drawCalls++;
    group.add(instanced);
    navigationBuoys = spots.length;
  }

  // Curved wooden boardwalk jutting over the water south of spawn
  // (photo feature near the APEC park section): plank deck on posts,
  // following a shallow arc east of the railing line. Deck sits at
  // pier height just above the water (v4: at promenade height the
  // pale deck read as tan land below the river in owner screenshots).
  {
    const boardwalk = new QuadBuilder();
    const arcSamples = samples.filter((sample) => sample.z <= -850 && sample.z >= -924);
    for (let i = 1; i < arcSamples.length; i++) {
      const a = arcSamples[i - 1]!;
      const b = arcSamples[i]!;
      const bulge = (sample: CentrelineSample) => 23.5 + 11 * Math.sin(((-850 - sample.z) / 74) * Math.PI);
      const aIn = offsetPoint(a, 22.6);
      const bIn = offsetPoint(b, 22.6);
      const aOut = offsetPoint(a, bulge(a));
      const bOut = offsetPoint(b, bulge(b));
      const yA = HAN_RIVER_WATER.levelMeters + 0.85;
      const yB = HAN_RIVER_WATER.levelMeters + 0.85;
      boardwalk.quad(
        { x: aIn.x, y: yA, z: aIn.z },
        { x: aOut.x, y: yA - 0.25, z: aOut.z },
        { x: bOut.x, y: yB - 0.25, z: bOut.z },
        { x: bIn.x, y: yB, z: bIn.z },
        i % 2 === 0 ? BOARDWALK_WOOD : BOARDWALK_WOOD_DARK
      );
      if (i % 3 === 0) {
        boardwalk.box(aOut.x, aOut.z, 1, 0, 0.32, 0.32, -1.2, yA - 0.1, BOARDWALK_WOOD_DARK);
      }
    }
    if (boardwalk.geometries.length > 0) {
      const merged = mergeGeometries(boardwalk.geometries);
      for (const geometry of boardwalk.geometries) geometry.dispose();
      addMesh(merged, surfaceMaterial, 'bach-dang-boardwalk');
    }
  }

  // APEC park white shell/wave lattice pavilion (stylised), south of
  // the segment across Bach Dang near the Nguyen Van Linh junction.
  {
    const shell = new THREE.SphereGeometry(26, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    shell.scale(0.85, 0.55, 0.62);
    const shellY = groundY(2272, -652, 0);
    shell.translate(2272, shellY, -652);
    const shellMaterial = scope.own(
      new THREE.MeshStandardMaterial({
        color: 0xf4f6f8,
        roughness: 0.55,
        metalness: 0.1,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
      })
    );
    addMesh(shell, shellMaterial, 'apec-shell-pavilion', true);
    // Shell collider follows the ellipse with an open EAST entrance
    // gap (approach from Bach Dang / river side): the old r=20
    // circle sealed the whole dome including its entrance.
    {
      const rx = 22.6;
      const rz = 16.6;
      let prev: { x: number; z: number } | null = null;
      for (let ang = 0.45; ang <= Math.PI * 2 - 0.45 + 0.001; ang += 0.32) {
        const point = { x: 2272 + Math.cos(ang) * rx, z: -652 + Math.sin(ang) * rz };
        if (prev !== null) {
          colliders.push({ kind: 'segment', ax: prev.x, az: prev.z, bx: point.x, bz: point.z, radius: 0.35 });
        }
        prev = point;
      }
    }
    const lattice = new THREE.SphereGeometry(26.4, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
    lattice.scale(0.85, 0.55, 0.62);
    lattice.translate(2272, shellY, -652);
    const latticeMaterial = scope.own(
      new THREE.MeshBasicMaterial({ color: 0xd7dee6, wireframe: true, transparent: true, opacity: 0.55 })
    );
    addMesh(lattice, latticeMaterial, 'apec-shell-lattice');

    // APEC park grounds (owner QA: dome sat in a green void like an
    // igloo): paved/grass park disc, cross paths, entrance arch +
    // sign on the open east approach, trees/shrubs, sculptures, and
    // a railed river-facing terrace ring around the shell. All
    // merged into one vertex-coloured mesh (+1 sign plane).
    const park = new QuadBuilder();
    const parkGeometries: THREE.BufferGeometry[] = park.geometries;
    const disc = (rx: number, rz: number, y: number, color: Rgb) => {
      const geometry = new THREE.CircleGeometry(1, 44);
      geometry.rotateX(-Math.PI / 2);
      geometry.scale(rx, 1, rz);
      geometry.translate(2272, y, -652);
      parkGeometries.push(paintGeometry(geometry, color));
    };
    disc(41, 32, shellY + 0.04, [0.3, 0.5, 0.3]); // park lawn
    disc(34, 26.5, shellY + 0.08, [0.76, 0.72, 0.66]); // pale paving apron
    const terrace = new THREE.RingGeometry(0.9, 1, 44);
    terrace.rotateX(-Math.PI / 2);
    terrace.scale(28, 1, 22);
    terrace.translate(2272, shellY + 0.12, -652);
    parkGeometries.push(paintGeometry(terrace, [0.62, 0.42, 0.34])); // brick terrace ring
    // Paths: east entrance walk + north-south cross path.
    park.box(2294, -652, 1, 0, 44, 5.5, shellY + 0.1, shellY + 0.2, [0.84, 0.8, 0.72]);
    park.box(2262, -652, 0, 1, 56, 4.2, shellY + 0.1, shellY + 0.2, [0.84, 0.8, 0.72]);
    park.box(2272, -652, 1, 0, 30, 4.2, shellY + 0.1, shellY + 0.2, [0.8, 0.76, 0.68]);
    // Entrance arch on the east approach (open: no collider across).
    for (const side of [-1, 1] as const) {
      park.box(2302, -652 + side * 6.4, 1, 0, 1.1, 1.1, shellY, shellY + 6.4, [0.9, 0.91, 0.92]);
      park.box(2302, -652 + side * 6.4, 1, 0, 1.7, 1.7, shellY, shellY + 0.7, [0.55, 0.57, 0.6]);
      colliders.push({ kind: 'circle', x: 2302, z: -652 + side * 6.4, radius: 0.75 });
    }
    park.box(2302, -652, 0, 1, 14.6, 0.8, shellY + 5.5, shellY + 6.9, [0.9, 0.91, 0.92]);
    // Trees + shrubs around the lawn (clear of paths/entrance).
    const treeAngles = [0.7, 1.25, 1.85, 2.5, 3.1, 3.7, 4.3, 4.9, 5.5, 5.95];
    for (const ang of treeAngles) {
      const tx = 2272 + Math.cos(ang) * 36;
      const tz = -652 + Math.sin(ang) * 27.5;
      const trunk = new THREE.CylinderGeometry(0.16, 0.24, 3.4, 7);
      trunk.translate(tx, shellY + 1.7, tz);
      parkGeometries.push(paintGeometry(trunk, [0.36, 0.25, 0.2]));
      const canopy = new THREE.IcosahedronGeometry(2.15, 1);
      canopy.scale(1, 0.82, 1);
      canopy.translate(tx, shellY + 4.5, tz);
      parkGeometries.push(paintGeometry(canopy, [0.2, 0.48, 0.24]));
      colliders.push({ kind: 'circle', x: tx, z: tz, radius: 0.4 });
    }
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + 0.2;
      if (Math.abs(Math.cos(ang)) > 0.92) continue; // keep entrance/path mouths clear
      const shrub = new THREE.IcosahedronGeometry(0.72, 1);
      shrub.scale(1, 0.65, 1);
      shrub.translate(2272 + Math.cos(ang) * 30.5, shellY + 0.5, -652 + Math.sin(ang) * 23.5);
      parkGeometries.push(paintGeometry(shrub, [0.16, 0.42, 0.2]));
    }
    // Sculptures: bronze ring, stacked twist, sphere on column.
    const bronze: Rgb = [0.55, 0.38, 0.2];
    park.box(2246, -632, 1, 0, 2.2, 2.2, shellY, shellY + 0.9, [0.6, 0.61, 0.63]);
    const ringSculpture = new THREE.TorusGeometry(1.7, 0.34, 10, 28);
    ringSculpture.translate(2246, shellY + 2.9, -632);
    parkGeometries.push(paintGeometry(ringSculpture, bronze));
    park.box(2246, -672, 1, 0, 2.2, 2.2, shellY, shellY + 0.9, [0.6, 0.61, 0.63]);
    for (let i = 0; i < 4; i++) {
      park.box(
        2246,
        -672,
        Math.cos(i * 0.6),
        Math.sin(i * 0.6),
        1.7 - i * 0.22,
        0.55,
        shellY + 0.9 + i * 0.85,
        shellY + 1.75 + i * 0.85,
        bronze
      );
    }
    park.box(2296, -628, 1, 0, 1.6, 1.6, shellY, shellY + 2.6, [0.88, 0.89, 0.9]);
    const orb = new THREE.SphereGeometry(1.25, 18, 12);
    orb.translate(2296, shellY + 3.9, -628);
    parkGeometries.push(paintGeometry(orb, [0.25, 0.55, 0.62]));
    for (const [sx, sz] of [
      [2246, -632],
      [2246, -672],
      [2296, -628],
    ] as const) {
      colliders.push({ kind: 'circle', x: sx, z: sz, radius: 1.25 });
    }
    // Railing around the terrace ring, gap at the east entrance.
    let prevRail: { x: number; z: number } | null = null;
    for (let ang = 0.5; ang <= Math.PI * 2 - 0.5 + 0.001; ang += 0.3) {
      const point = { x: 2272 + Math.cos(ang) * 28.4, z: -652 + Math.sin(ang) * 22.4 };
      park.box(point.x, point.z, 1, 0, 0.11, 0.11, shellY + 0.12, shellY + 1.12, [0.24, 0.34, 0.32]);
      if (prevRail !== null) {
        const mx = (point.x + prevRail.x) / 2;
        const mz = (point.z + prevRail.z) / 2;
        const segLen = Math.hypot(point.x - prevRail.x, point.z - prevRail.z);
        for (const railH of [1.08, 0.6]) {
          park.box(
            mx,
            mz,
            point.x - prevRail.x,
            point.z - prevRail.z,
            segLen,
            0.09,
            shellY + railH - 0.045,
            shellY + railH + 0.045,
            [0.24, 0.34, 0.32]
          );
        }
      }
      prevRail = point;
    }
    const mergedPark = mergeGeometries(parkGeometries);
    for (const geometry of parkGeometries) geometry.dispose();
    addMesh(mergedPark, surfaceMaterial, 'apec-park-grounds', true);
    // Entrance sign facing the Bach Dang approach (east).
    const parkSignTexture = scope.own(signTexture(['CÔNG VIÊN APEC', 'APEC PARK'], '#0b4ea2', '#ffffff'));
    const parkSignMaterial = scope.own(
      new THREE.MeshStandardMaterial({
        map: parkSignTexture,
        roughness: 0.55,
        emissive: 0xffffff,
        emissiveMap: parkSignTexture,
        emissiveIntensity: 0,
      })
    );
    signGlowMaterials.push(parkSignMaterial);
    const parkSign = new THREE.PlaneGeometry(12.5, 1.35);
    parkSign.rotateY(Math.PI / 2);
    parkSign.translate(2302.45, shellY + 6.2, -652);
    addMesh(parkSign, parkSignMaterial, 'apec-park-entrance-sign', true);
  }

  // Hazy mountain-silhouette backdrop (stylised, outside the DEM
  // window): Son Tra to the north-east, Ba Na range to the west,
  // Marble Mountains to the south-east. Fog does the hazing.
  {
    const ridgeMaterial = scope.own(
      new THREE.MeshStandardMaterial({ color: 0x42635a, roughness: 1, metalness: 0, flatShading: true })
    );
    const ridges: readonly (readonly [number, number, number, number, number])[] = [
      // x, z, radius, height, squash
      [5600, -4600, 2600, 620, 0.55],
      [4300, -5200, 1800, 430, 0.6],
      [-4200, -1900, 3400, 780, 0.5],
      [-3600, 600, 2600, 560, 0.55],
      [4200, 3300, 1500, 340, 0.6],
    ];
    const geometries: THREE.BufferGeometry[] = [];
    for (const [x, z, radius, height, squash] of ridges) {
      const cone = new THREE.ConeGeometry(radius, height, 7, 1);
      cone.scale(1, 1, squash);
      cone.rotateY(x * 0.001);
      cone.translate(x, height / 2 - 30, z);
      geometries.push(cone);
    }
    const merged = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
    addMesh(merged, ridgeMaterial, 'mountain-backdrop');
  }

  // Frontage + named-hotel + east-bank buildings: real OSM
  // footprints extruded with the shared building style; unknown
  // heights use the documented segment estimate. Named businesses
  // sign ONLY on their real OSM footprint (BACH_DANG_BUSINESS_SIGNS);
  // facade colours follow reference photos (Green Plaza green,
  // glass blue-grey / white hotels). Ground floors on the west
  // frontage get generic shopfronts — glass band, coloured awning,
  // blank sign board, no invented brand names — plus hotel
  // entrance canopies for the named hotels.
  let estimatedHeightBuildings = 0;
  const businessSigns: BachDangBusinessSign[] = [];
  let shopfronts = 0;
  {
    const geometries: THREE.BufferGeometry[] = [];
    const shopfrontBuilder = new QuadBuilder();
    const windowBuilder = new QuadBuilder();
    const shopGlowBuilder = new QuadBuilder();
    const glassBand: Rgb = [0.55, 0.48, 0.34]; // warm shopfront glass, lit at dusk
    const awningPalette: readonly Rgb[] = [
      [0.72, 0.22, 0.18],
      [0.1, 0.45, 0.42],
      [0.92, 0.62, 0.14],
      [0.16, 0.36, 0.66],
      [0.45, 0.62, 0.24],
      [0.85, 0.45, 0.2],
    ];
    const facadeStyle = (building: GisBuilding) => {
      switch (building.osmId) {
        case 302770813: // Green Plaza: green upper facade (photo)
          return { wallColor: [0.18, 0.52, 0.34] as Rgb, windowColor: [0.78, 0.88, 0.8] as Rgb };
        case 655921406: // Hilton: glass blue-grey tower
          return { wallColor: [0.46, 0.58, 0.68] as Rgb, windowColor: [0.2, 0.34, 0.48] as Rgb };
        case 754677605: // Courtyard: pale glass / white
          return { wallColor: [0.72, 0.78, 0.82] as Rgb, windowColor: [0.3, 0.44, 0.58] as Rgb };
        case 302904473: // VTV8: white + blue glass
          return { wallColor: [0.9, 0.91, 0.92] as Rgb, windowColor: [0.22, 0.42, 0.62] as Rgb };
        case 694820615: // Luxury Hotel: white
          return { wallColor: [0.93, 0.92, 0.9] as Rgb, windowColor: [0.35, 0.48, 0.6] as Rgb };
        default:
          if (building.kind === 'hotel' || building.kind === 'office' || building.kind === 'commercial') {
            return Math.abs(building.osmId) % 2 === 0
              ? { wallColor: [0.55, 0.65, 0.72] as Rgb, windowColor: [0.24, 0.38, 0.52] as Rgb }
              : { wallColor: [0.92, 0.91, 0.89] as Rgb, windowColor: [0.38, 0.52, 0.64] as Rgb };
          }
          return {};
      }
    };
    for (const building of [...frontage, ...eastBank]) {
      const estimated = building.heightMeters === null;
      const effective: GisBuilding = estimated
        ? { ...building, heightMeters: estimateSegmentBuildingHeightMeters(building), heightProvenance: 'estimated' }
        : building;
      const built = buildBuildingGeometry(effective, sampleElevation, facadeStyle(building));
      if (built === null) continue;
      if (estimated) estimatedHeightBuildings++;
      geometries.push(built.geometry);
      // Lit windows at night (owner QA 2026-12-30: buildings were
      // dark slabs after dark). Deterministic lit/unlit grid on the
      // street/river-facing facade; the runtime scales the basic
      // material colour with the dusk factor, so day reads as dark
      // glass and night as warm occupied windows.
      {
        const inFront = frontage.includes(building);
        let fx = inFront ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
        let fMinZ = Number.POSITIVE_INFINITY;
        let fMaxZ = Number.NEGATIVE_INFINITY;
        for (const point of building.outer) {
          fx = inFront ? Math.max(fx, point.x) : Math.min(fx, point.x);
          fMinZ = Math.min(fMinZ, point.z);
          fMaxZ = Math.max(fMaxZ, point.z);
        }
        const faceX = fx + (inFront ? 0.07 : -0.07);
        const width = fMaxZ - fMinZ;
        const cols = Math.min(14, Math.max(2, Math.floor(width / 3.2)));
        const floors = Math.min(16, Math.max(1, Math.floor((built.topY - built.baseY - 4) / 3)));
        for (let floor = 0; floor < floors; floor++) {
          const wy = built.baseY + 4.6 + floor * 3;
          if (wy + 1.1 > built.topY - 0.6) break;
          for (let col = 0; col < cols; col++) {
            const wz = fMinZ + (width / cols) * (col + 0.5);
            const hash = Math.abs(building.osmId * 31 + floor * 17 + col * 7) % 10;
            const lit = hash < 4;
            const warm: Rgb = hash % 2 === 0 ? [1, 0.76, 0.42] : [1, 0.88, 0.62];
            const color: Rgb = lit ? warm : [0.16, 0.24, 0.34];
            windowBuilder.quad(
              { x: faceX, y: wy, z: wz - 0.75 },
              { x: faceX, y: wy, z: wz + 0.75 },
              { x: faceX, y: wy + 1.5, z: wz + 0.75 },
              { x: faceX, y: wy + 1.5, z: wz - 0.75 },
              color
            );
          }
        }
      }
      const inFrontage = frontage.includes(building);
      if (!inFrontage) continue;
      let maxX = Number.NEGATIVE_INFINITY;
      let minZ = Number.POSITIVE_INFINITY;
      let maxZ = Number.NEGATIVE_INFINITY;
      let cz = 0;
      for (const point of building.outer) {
        if (point.x > maxX) maxX = point.x;
        if (point.z < minZ) minZ = point.z;
        if (point.z > maxZ) maxZ = point.z;
        cz += point.z;
      }
      cz /= building.outer.length;
      // Frontage wall collision: footprint bounding-box walls
      // (approximation of the real polygon, documented in header).
      {
        let minX = Number.POSITIVE_INFINITY;
        for (const point of building.outer) if (point.x < minX) minX = point.x;
        const walls: readonly (readonly [number, number, number, number])[] = [
          [maxX, minZ, maxX, maxZ],
          [minX, minZ, minX, maxZ],
          [minX, minZ, maxX, minZ],
          [minX, maxZ, maxX, maxZ],
        ];
        for (const [ax, az, bx, bz] of walls) {
          colliders.push({ kind: 'segment', ax, az, bx, bz, radius: 0.25 });
        }
      }
      const facadeWidth = Math.max(4, (maxZ - minZ) * 0.86);
      const centreZ = (minZ + maxZ) / 2;
      // Street-level Y for shopfronts/canopies: DSM samples west of
      // the promenade bleed building height (9-11 m) and floated
      // awnings above the sidewalk in rendered QA, so take the
      // lowest of the facade/promenade samples, capped near the
      // promenade elevation at spawn (4.93 m + lift).
      const streetY = Math.min(groundY(maxX + 3, centreZ, 0.18), groundY(2362, centreZ, 0.18), 6.2);
      const sign = BACH_DANG_BUSINESS_SIGNS.find((entry) => entry.osmId === building.osmId);
      if (sign !== undefined) {
        businessSigns.push(sign);
        // Large, high-contrast board readable from the promenade
        // across the road (owner QA: Hilton/Courtyard/Green Plaza/
        // VTV8 signs were too small/pale). Dark backing board merged
        // into the shopfront geometry, white/gold lettering.
        const width = Math.min(36, Math.max(15, facadeWidth * 0.98));
        const signHeight = sign.rooftop ? 3.8 : 3.2;
        const signMesh = new THREE.PlaneGeometry(width, signHeight);
        signMesh.rotateY(Math.PI / 2);
        const signY = sign.rooftop ? built.topY - 2.6 : built.baseY + (built.topY - built.baseY) * 0.85;
        signMesh.translate(maxX + 0.62, signY, centreZ);
        shopfrontBuilder.box(
          maxX + 0.42,
          centreZ,
          0,
          1,
          0.3,
          width + 0.7,
          signY - signHeight / 2 - 0.3,
          signY + signHeight / 2 + 0.3,
          [0.05, 0.09, 0.14]
        );
        const texture = scope.own(
          signTexture(
            [sign.signText],
            sign.osmId === 302770813 ? '#063d22' : '#07182b',
            sign.osmId === 302904473 ? '#ffd94d' : '#ffffff'
          )
        );
        const material = scope.own(
          new THREE.MeshStandardMaterial({
            map: texture,
            roughness: 0.6,
            emissive: 0xffffff,
            emissiveMap: texture,
            emissiveIntensity: 0,
          })
        );
        signGlowMaterials.push(material);
        addMesh(signMesh, material, `bach-dang-sign-${building.osmId}`);
        // Hotel entrance canopy + warm light strip at street level.
        shopfrontBuilder.box(
          maxX + 1.9,
          centreZ,
          0,
          1,
          3.8,
          Math.min(14, facadeWidth * 0.55),
          streetY + 4.1,
          streetY + 4.55,
          [0.2, 0.24, 0.3]
        );
        shopGlowBuilder.box(
          maxX + 3.75,
          centreZ,
          0,
          1,
          0.18,
          Math.min(14, facadeWidth * 0.55),
          streetY + 3.85,
          streetY + 4.1,
          [1, 0.82, 0.45]
        );
        for (const side of [1, -1] as const) {
          shopfrontBuilder.box(
            maxX + 3.5,
            centreZ + side * Math.min(6.4, facadeWidth * 0.24),
            1,
            0,
            0.22,
            0.22,
            streetY,
            streetY + 4.1,
            [0.55, 0.57, 0.6]
          );
        }
      }
      // Generic ground-floor shopfront row inside the detailed
      // segment only (north hotels keep their entrance treatment):
      // glass band, sloped coloured awning, blank sign board.
      if (cz >= BACH_DANG_SEGMENT.minZMeters - 40 && cz <= BACH_DANG_SEGMENT.maxZMeters + 60) {
        const units = Math.max(1, Math.floor(facadeWidth / 7));
        for (let unit = 0; unit < units; unit++) {
          const unitCentreZ = centreZ - facadeWidth / 2 + (facadeWidth / units) * (unit + 0.5);
          const unitWidth = facadeWidth / units - 0.5;
          const awning = awningPalette[Math.abs(building.osmId + unit * 7) % awningPalette.length]!;
          // Glass band facing east (street / river).
          shopGlowBuilder.quad(
            { x: maxX + 0.18, y: streetY + 0.25, z: unitCentreZ - unitWidth / 2 },
            { x: maxX + 0.18, y: streetY + 0.25, z: unitCentreZ + unitWidth / 2 },
            { x: maxX + 0.18, y: streetY + 3.3, z: unitCentreZ + unitWidth / 2 },
            { x: maxX + 0.18, y: streetY + 3.3, z: unitCentreZ - unitWidth / 2 },
            glassBand
          );
          // Sloped awning projecting east over the sidewalk.
          shopfrontBuilder.quad(
            { x: maxX + 0.2, y: streetY + 3.55, z: unitCentreZ - unitWidth / 2 },
            { x: maxX + 0.2, y: streetY + 3.55, z: unitCentreZ + unitWidth / 2 },
            { x: maxX + 2.1, y: streetY + 3.0, z: unitCentreZ + unitWidth / 2 },
            { x: maxX + 2.1, y: streetY + 3.0, z: unitCentreZ - unitWidth / 2 },
            awning
          );
          // Blank sign board above the awning (no invented brands);
          // ground-level signage glows at dusk like the real street.
          shopGlowBuilder.box(maxX + 0.32, unitCentreZ, 0, 1, 0.24, unitWidth, streetY + 3.65, streetY + 4.45, [
            Math.min(1, awning[0] * 1.35 + 0.18),
            Math.min(1, awning[1] * 1.35 + 0.18),
            Math.min(1, awning[2] * 1.35 + 0.18),
          ]);
          shopfronts++;
        }
      }
    }
    if (shopfrontBuilder.geometries.length > 0) {
      const merged = mergeGeometries(shopfrontBuilder.geometries);
      for (const geometry of shopfrontBuilder.geometries) geometry.dispose();
      const material = scope.own(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 })
      );
      addMesh(merged, material, 'bach-dang-shopfronts');
    }
    if (windowBuilder.geometries.length > 0) {
      const merged = mergeGeometries(windowBuilder.geometries);
      for (const geometry of windowBuilder.geometries) geometry.dispose();
      const material = scope.own(
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })
      );
      material.color.setScalar(0.5);
      windowGlowMaterialRef = material;
      addMesh(merged, material, 'bach-dang-lit-windows');
    }
    if (shopGlowBuilder.geometries.length > 0) {
      const merged = mergeGeometries(shopGlowBuilder.geometries);
      for (const geometry of shopGlowBuilder.geometries) geometry.dispose();
      const material = scope.own(
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })
      );
      material.color.setScalar(0.6);
      shopGlowMaterialRef = material;
      addMesh(merged, material, 'bach-dang-shop-signage-glow');
    }
    if (geometries.length > 0) {
      const merged = mergeGeometries(geometries);
      for (const geometry of geometries) geometry.dispose();
      const material = scope.own(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 })
      );
      addMesh(merged, material, 'bach-dang-frontage', true);
    }
  }

  // Procedural furniture at regular spacing along the promenade
  // (visual-estimate placement, see header). All instanced.
  const placements = (spacing: number, phase: number, offset: number) => {
    const out: { x: number; y: number; z: number; dx: number; dz: number }[] = [];
    for (let d = phase; d < segmentLength - 8; d += spacing) {
      const sample = sampleAtDistance(samples, d);
      if (sample.z > -782) continue; // keep the bridge junction clear
      const point = offsetPoint(sample, offset);
      // Never in the underpass bore / portal plazas (owner QA:
      // bench/bike/flowers stood in the tunnel lanes).
      if (Math.abs(point.x - BACH_DANG_TUNNEL.centreX) < 17 && point.z > -816 && point.z < -676) continue;
      out.push({ x: point.x, y: groundY(point.x, point.z, 0.18), z: point.z, dx: sample.dx, dz: sample.dz });
    }
    return out;
  };
  const dummy = new THREE.Object3D();
  const addInstanced = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    spots: readonly { x: number; y: number; z: number; dx: number; dz: number }[],
    name: string,
    rotate: (spot: { dx: number; dz: number }) => number = () => 0,
    scale?: (index: number) => number
  ) => {
    const ownedGeometry = scope.own(geometry);
    const instanced = scope.own(new THREE.InstancedMesh(ownedGeometry, material, Math.max(1, spots.length)));
    instanced.count = spots.length;
    spots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, rotate(spot), 0);
      const s = scale ? scale(index) : 1;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instanced.setMatrixAt(index, dummy.matrix);
    });
    instanced.instanceMatrix.needsUpdate = true;
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    instanced.name = name;
    triangles += triangleCount(ownedGeometry) * spots.length;
    drawCalls++;
    group.add(instanced);
    return spots.length;
  };

  const trunkMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 }));
  const canopyMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.9, flatShading: true })
  );
  const canopyMaterialLight = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x43a047, roughness: 0.9, flatShading: true })
  );
  // Mature tree row between road and promenade (photo feature),
  // dense enough to frame the first view: explicit flanking trees
  // south and north of spawn plus the regular row.
  // Offset 12.4 m (was 10.6): canopy no longer overhangs the
  // carriageway lane / clips passing buses.
  const treeSpots = placements(14, 20, 12.4);
  for (const [z, offset] of [[-898, 18.6]] as const) {
    const sample = samples.reduce((best, candidate) =>
      Math.abs(candidate.z - z) < Math.abs(best.z - z) ? candidate : best
    );
    const point = offsetPoint(sample, offset);
    treeSpots.push({ x: point.x, y: groundY(point.x, point.z, 0.18), z: point.z, dx: sample.dx, dz: sample.dz });
  }
  addCircleColliders(treeSpots, 0.45);
  const trunkGeometry = new THREE.CylinderGeometry(0.22, 0.34, 4.6, 7);
  trunkGeometry.translate(0, 2.1, 0); // base sunk into planter, never floating
  addInstanced(
    trunkGeometry,
    trunkMaterial,
    treeSpots,
    'bach-dang-tree-trunks',
    () => 0,
    (i) => 0.85 + (i % 4) * 0.1
  );
  const canopyGeometry = new THREE.IcosahedronGeometry(3.05, 1);
  canopyGeometry.scale(1, 0.78, 1);
  canopyGeometry.translate(0, 6.1, 0);
  const trees = addInstanced(
    canopyGeometry,
    canopyMaterial,
    treeSpots,
    'bach-dang-tree-canopies',
    (spot) => Math.atan2(spot.dx, spot.dz),
    (i) => 0.85 + (i % 4) * 0.1
  );
  // Second, lighter canopy blob offset per tree for a fuller crown.
  const canopyTopGeometry = new THREE.IcosahedronGeometry(1.85, 1);
  canopyTopGeometry.scale(1, 0.8, 1);
  canopyTopGeometry.translate(1.0, 7.5, 0.55);
  addInstanced(
    canopyTopGeometry,
    canopyMaterialLight,
    treeSpots,
    'bach-dang-tree-canopy-tops',
    (spot) => Math.atan2(spot.dx, spot.dz) + 0.7,
    (i) => 0.85 + (i % 4) * 0.1
  );
  // Third canopy blob low on the river side for a fuller crown.
  const canopyLowGeometry = new THREE.IcosahedronGeometry(2.05, 1);
  canopyLowGeometry.scale(1, 0.75, 1);
  canopyLowGeometry.translate(-1.25, 5.7, -0.7);
  addInstanced(
    canopyLowGeometry,
    canopyMaterial,
    treeSpots,
    'bach-dang-tree-canopy-lows',
    (spot) => Math.atan2(spot.dx, spot.dz) + 1.9,
    (i) => 0.85 + (i % 4) * 0.1
  );
  // Palm trees along the railing (riverfront planting in photos).
  const palmSpots = placements(44, 66, 19.2);
  addCircleColliders(palmSpots, 0.35);
  const palmTrunkGeometry = new THREE.CylinderGeometry(0.13, 0.2, 5.4, 6);
  palmTrunkGeometry.translate(0, 2.55, 0); // base sunk into planter
  addInstanced(palmTrunkGeometry, trunkMaterial, palmSpots, 'bach-dang-palm-trunks');
  const palmFrondGeometry = new THREE.ConeGeometry(1.85, 1.15, 8);
  palmFrondGeometry.scale(1, 0.55, 1);
  palmFrondGeometry.translate(0, 5.75, 0);
  addInstanced(palmFrondGeometry, canopyMaterialLight, palmSpots, 'bach-dang-palm-fronds');
  // Planter boxes grounding every palm/tree (no floating trunks on
  // the paving): concrete rim + soil top, instanced with the spots.
  {
    const planterBuilder = new QuadBuilder();
    planterBuilder.box(0, 0, 1, 0, 1.35, 1.35, -0.08, 0.42, [0.62, 0.6, 0.56]);
    planterBuilder.box(0, 0, 1, 0, 1.12, 1.12, 0.42, 0.5, [0.3, 0.23, 0.15]);
    const planterGeometry = mergeGeometries(planterBuilder.geometries);
    for (const geometry of planterBuilder.geometries) geometry.dispose();
    const planterMaterial = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    addInstanced(planterGeometry, planterMaterial, [...palmSpots, ...treeSpots], 'bach-dang-planters');
  }

  // Flower dots in the railing beds: instanced small spheres with
  // per-instance colour (red / yellow / pink / white planting).
  let flowers = 0;
  {
    const spots: { x: number; y: number; z: number; dx: number; dz: number }[] = [];
    for (let d = 14; d < segmentLength - 12; d += 1.7) {
      const sample = sampleAtDistance(samples, d);
      if (sample.z > -782) continue;
      if (sample.z > -816) continue; // flower bed stops clear of the north portal plaza
      const offset = 21.5 + ((Math.round(d * 10) * 37) % 11) / 10;
      const point = offsetPoint(sample, offset);
      spots.push({ x: point.x, y: groundY(point.x, point.z, 0.36), z: point.z, dx: sample.dx, dz: sample.dz });
    }
    const flowerGeometry = scope.own(new THREE.IcosahedronGeometry(0.09, 0));
    const flowerMaterial = scope.own(new THREE.MeshStandardMaterial({ roughness: 0.8 }));
    const instanced = scope.own(new THREE.InstancedMesh(flowerGeometry, flowerMaterial, Math.max(1, spots.length)));
    instanced.count = spots.length;
    const palette = [
      new THREE.Color(0xd32f2f),
      new THREE.Color(0xf9a825),
      new THREE.Color(0xec407a),
      new THREE.Color(0xff7043),
    ];
    spots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, index * 1.7, 0);
      const s = 0.85 + (index % 3) * 0.25;
      dummy.scale.set(s, s * 0.8, s);
      dummy.updateMatrix();
      instanced.setMatrixAt(index, dummy.matrix);
      instanced.setColorAt(index, palette[index % palette.length]!);
    });
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor !== null) instanced.instanceColor.needsUpdate = true;
    instanced.name = 'bach-dang-flowers';
    // Green foliage base under every flower so they read as planting
    // in the bed, not loose coloured lumps on the paving.
    const foliageGeometry = scope.own(new THREE.IcosahedronGeometry(0.17, 0));
    const foliageMaterial = scope.own(
      new THREE.MeshStandardMaterial({ color: 0x2f6b2f, roughness: 0.95, flatShading: true })
    );
    const foliage = scope.own(new THREE.InstancedMesh(foliageGeometry, foliageMaterial, Math.max(1, spots.length)));
    foliage.count = spots.length;
    spots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y - 0.09, spot.z);
      dummy.rotation.set(0, index * 2.3, 0);
      dummy.scale.set(1.25, 0.55, 1.25);
      dummy.updateMatrix();
      foliage.setMatrixAt(index, dummy.matrix);
    });
    foliage.instanceMatrix.needsUpdate = true;
    foliage.name = 'bach-dang-flower-foliage';
    triangles += triangleCount(foliageGeometry) * spots.length;
    drawCalls++;
    group.add(foliage);
    triangles += triangleCount(flowerGeometry) * spots.length;
    drawCalls++;
    group.add(instanced);
    flowers = spots.length;
  }

  // Decorative light arches over the walkway (walking-street
  // signature): pale rectangular frames with an emissive strip that
  // reads lit at night.
  const archSpots = placements(38, 34, 15.5);
  const archBuilder = new QuadBuilder();
  const archFrame: Rgb = [0.88, 0.9, 0.92];
  archBuilder.box(-6.6, 0, 1, 0, 0.34, 0.34, 0, 5.6, archFrame);
  archBuilder.box(6.6, 0, 1, 0, 0.34, 0.34, 0, 5.6, archFrame);
  archBuilder.box(0, 0, 1, 0, 13.6, 0.4, 5.35, 5.85, archFrame);
  archBuilder.box(-6.6, 0, 1, 0, 0.5, 0.5, 0, 0.5, archFrame);
  archBuilder.box(6.6, 0, 1, 0, 0.5, 0.5, 0, 0.5, archFrame);
  const archGeometry = mergeGeometries(archBuilder.geometries);
  for (const geometry of archBuilder.geometries) geometry.dispose();
  const archMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 })
  );
  const lightArches = addInstanced(archGeometry, archMaterial, archSpots, 'bach-dang-light-arches');
  for (const spot of archSpots) {
    colliders.push({ kind: 'circle', x: spot.x - 6.6, z: spot.z, radius: 0.35 });
    colliders.push({ kind: 'circle', x: spot.x + 6.6, z: spot.z, radius: 0.35 });
  }
  const archStripGeometry = new THREE.BoxGeometry(13.2, 0.16, 0.46);
  archStripGeometry.translate(0, 5.28, 0);
  const archStripMaterial = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d6,
      emissive: 0xffb74d,
      emissiveIntensity: 0.85,
      roughness: 0.4,
    })
  );
  archStripMaterialRef = archStripMaterial;
  addInstanced(archStripGeometry, archStripMaterial, archSpots, 'bach-dang-light-arch-strips');

  // Moving traffic lives in traffic-scene.ts (2026-12-29): the
  // frozen instanced cars/buses that stood mid-carriageway were
  // removed so every vehicle on the road actually drives. Parked
  // motorbike rows on the sidewalk remain parked, separately.
  const vehicles = 0;

  const metalMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55 })
  );
  // Lamp: pole + arm reaching west over the promenade + head housing.
  const lampBuilder = new QuadBuilder();
  lampBuilder.box(0, 0, 0, 1, 0.14, 0.14, 0, 6.4, RAILING);
  lampBuilder.box(-1.1, 0, 1, 0, 2.3, 0.1, 6.28, 6.42, RAILING);
  lampBuilder.box(-2.15, 0, 1, 0, 0.85, 0.3, 6.18, 6.36, RAILING);
  const lampGeometry = mergeGeometries(lampBuilder.geometries);
  for (const geometry of lampBuilder.geometries) geometry.dispose();
  const lampSpots = placements(30, 40, 21.5);
  const lamps = addInstanced(lampGeometry, metalMaterial, lampSpots, 'bach-dang-lamps');
  addCircleColliders(lampSpots, 0.24);
  const lampHeadGeometry = new THREE.BoxGeometry(0.7, 0.08, 0.22);
  lampHeadGeometry.translate(-2.15, 6.16, 0);
  const lampHeadMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xf5c542, emissiveIntensity: 0.35, roughness: 0.3 })
  );
  lampHeadMaterialRef = lampHeadMaterial;
  addInstanced(lampHeadGeometry, lampHeadMaterial, lampSpots, 'bach-dang-lamp-heads');
  // Glow halo at the lamp HEAD only (not the pole/arm): additive
  // flattened sphere, opacity 0 by day, driven by the runtime.
  {
    const glowGeometry = new THREE.SphereGeometry(0.85, 12, 8);
    glowGeometry.scale(1.5, 0.45, 1);
    glowGeometry.translate(-2.15, 6.12, 0);
    const glowMaterial = scope.own(
      new THREE.MeshBasicMaterial({
        color: 0xffd9a0,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    lampGlowMaterialRef = glowMaterial;
    addInstanced(glowGeometry, glowMaterial, lampSpots, 'bach-dang-lamp-glow');
  }

  // Railing posts every 4 m along the water edge.
  const postGeometry = new THREE.BoxGeometry(0.09, 1.08, 0.09);
  postGeometry.translate(0, 0.54, 0);
  paintGeometry(postGeometry, RAILING);
  addInstanced(postGeometry, metalMaterial, placements(4, 6, 23.1), 'bach-dang-railing-posts');

  // Benches facing the river (east): seat, backrest, two legs.
  const benchBuilder = new QuadBuilder();
  const benchWood: Rgb = [0.45, 0.3, 0.18];
  benchBuilder.box(0, 0, 0, 1, 1.9, 0.55, 0.42, 0.5, benchWood);
  benchBuilder.box(-0.3, 0, 0, 1, 1.9, 0.09, 0.5, 0.95, benchWood);
  benchBuilder.box(0, -0.75, 0, 1, 0.09, 0.5, 0, 0.42, RAILING);
  benchBuilder.box(0, 0.75, 0, 1, 0.09, 0.5, 0, 0.42, RAILING);
  const benchGeometry = mergeGeometries(benchBuilder.geometries);
  for (const geometry of benchBuilder.geometries) geometry.dispose();
  const benchMaterial = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  const benchSpots = placements(36, 58, 19.5);
  const benches = addInstanced(benchGeometry, benchMaterial, benchSpots, 'bach-dang-benches');
  for (const spot of benchSpots) {
    // Bench length runs north-south (geometry rotated -90 degrees).
    colliders.push({
      kind: 'segment',
      ax: spot.x,
      az: spot.z - 0.8,
      bx: spot.x,
      bz: spot.z + 0.8,
      radius: 0.38,
    });
  }

  const binGeometry = new THREE.CylinderGeometry(0.3, 0.26, 0.75, 10);
  binGeometry.translate(0, 0.38, 0);
  paintGeometry(binGeometry, [0.2, 0.42, 0.3]);
  const binSpots = placements(45, 70, 13.5);
  const bins = addInstanced(binGeometry, benchMaterial, binSpots, 'bach-dang-bins');
  addCircleColliders(binSpots, 0.42);

  // Cafe terraces on the west sidewalk (generic eatery/cafe street
  // life, no brand names): instanced table+chairs sets with coloured
  // umbrellas, alternating with parked-motorbike rows.
  let cafeTerraces = 0;
  {
    const terraceBuilder = new QuadBuilder();
    const tableWhite: Rgb = [0.94, 0.94, 0.92];
    const chairDark: Rgb = [0.25, 0.28, 0.32];
    terraceBuilder.box(0, 0, 1, 0, 1.15, 1.15, 0.68, 0.76, tableWhite);
    terraceBuilder.box(0, 0, 1, 0, 0.12, 0.12, 0, 0.68, chairDark);
    for (const [cx, cz] of [
      [-1.05, 0],
      [1.05, 0],
      [0, -1.05],
      [0, 1.05],
    ] as const) {
      terraceBuilder.box(cx, cz, 1, 0, 0.52, 0.52, 0.44, 0.52, chairDark);
      terraceBuilder.box(cx, cz, 1, 0, 0.46, 0.46, 0, 0.44, chairDark);
    }
    terraceBuilder.box(0, 0, 1, 0, 0.09, 0.09, 0.76, 2.5, chairDark);
    const terraceGeometry = mergeGeometries(terraceBuilder.geometries);
    for (const geometry of terraceBuilder.geometries) geometry.dispose();
    const terraceMaterial = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
    const terraceSpots = [
      ...placements(21, 30, -8.9),
      // Promenade cafe sets facing the river (owner QA: tables/
      // chairs + people on the promenade itself, not only sidewalk).
      ...placements(47, 84, 16.9),
    ];
    cafeTerraces = addInstanced(terraceGeometry, terraceMaterial, terraceSpots, 'bach-dang-cafe-terraces');
    addCircleColliders(terraceSpots, 1.35);
    const umbrellaGeometry = new THREE.ConeGeometry(1.85, 0.65, 10);
    umbrellaGeometry.translate(0, 2.65, 0);
    const umbrellaMaterial = scope.own(new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }));
    const ownedUmbrella = scope.own(umbrellaGeometry);
    const umbrellas = scope.own(
      new THREE.InstancedMesh(ownedUmbrella, umbrellaMaterial, Math.max(1, terraceSpots.length))
    );
    umbrellas.count = terraceSpots.length;
    const umbrellaPalette = [0xc62828, 0x00838f, 0xf9a825, 0x2e7d32, 0xef6c00].map((hex) => new THREE.Color(hex));
    terraceSpots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, index * 1.3, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      umbrellas.setMatrixAt(index, dummy.matrix);
      umbrellas.setColorAt(index, umbrellaPalette[index % umbrellaPalette.length]!);
    });
    umbrellas.instanceMatrix.needsUpdate = true;
    if (umbrellas.instanceColor !== null) umbrellas.instanceColor.needsUpdate = true;
    umbrellas.castShadow = true;
    umbrellas.name = 'bach-dang-cafe-umbrellas';
    triangles += triangleCount(ownedUmbrella) * terraceSpots.length;
    drawCalls++;
    group.add(umbrellas);
  }
  // Parked motorbike rows along the west sidewalk (stylised,
  // instanced, per-instance colours): body, seat, two wheels.
  let parkedMotorbikes = 0;
  {
    const bikeBuilder = new QuadBuilder();
    const bikeBody: Rgb = [1, 1, 1];
    bikeBuilder.box(0, 0, 1, 0, 1.85, 0.42, 0.42, 0.78, bikeBody);
    bikeBuilder.box(-0.25, 0, 1, 0, 0.85, 0.4, 0.78, 0.92, [0.12, 0.12, 0.14]);
    bikeBuilder.box(0.72, 0, 1, 0, 0.5, 0.36, 0.72, 1.08, bikeBody);
    for (const wx of [-0.72, 0.78]) {
      bikeBuilder.box(wx, 0, 1, 0, 0.52, 0.16, 0, 0.52, [0.07, 0.07, 0.08]);
    }
    const bikeGeometry = scope.own(mergeGeometries(bikeBuilder.geometries));
    for (const geometry of bikeBuilder.geometries) geometry.dispose();
    const bikeMaterial = scope.own(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 })
    );
    const bikeSpots: { x: number; y: number; z: number; dx: number; dz: number }[] = [];
    for (let cluster = 0; cluster < 7; cluster++) {
      const base = 44 + cluster * 46;
      for (let bike = 0; bike < 6; bike++) {
        const sample = sampleAtDistance(samples, base + bike * 1.15);
        if (sample.z > -800) continue; // parked bikes clear of the portal plaza
        const point = offsetPoint(sample, -9.7);
        bikeSpots.push({ x: point.x, y: groundY(point.x, point.z, 0.18), z: point.z, dx: sample.dx, dz: sample.dz });
      }
    }
    const bikes = scope.own(new THREE.InstancedMesh(bikeGeometry, bikeMaterial, Math.max(1, bikeSpots.length)));
    bikes.count = bikeSpots.length;
    const bikePalette = [0xc62828, 0x1565c0, 0x212121, 0xf5f5f5, 0x00838f, 0xf9a825].map((hex) => new THREE.Color(hex));
    bikeSpots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      // Parked nose-east toward the street, slight per-bike jitter.
      dummy.rotation.set(0, Math.atan2(-spot.dz, spot.dx) + Math.PI / 2 + ((index % 5) - 2) * 0.05, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bikes.setMatrixAt(index, dummy.matrix);
      bikes.setColorAt(index, bikePalette[index % bikePalette.length]!);
    });
    bikes.instanceMatrix.needsUpdate = true;
    if (bikes.instanceColor !== null) bikes.instanceColor.needsUpdate = true;
    bikes.castShadow = true;
    bikes.name = 'bach-dang-parked-motorbikes';
    triangles += triangleCount(bikeGeometry) * bikeSpots.length;
    drawCalls++;
    group.add(bikes);
    parkedMotorbikes = bikeSpots.length;
    addCircleColliders(bikeSpots, 0.85);
  }

  // NPC people (owner QA: promenade was empty): stylised figures
  // strolling / watching the river / at promenade cafe sets / in
  // APEC park. One instanced merged geometry; per-instance colour
  // tints the white torso/cap. Facing is encoded in spot dx/dz.
  let people = 0;
  {
    const person = new QuadBuilder();
    const legColor: Rgb = [0.16, 0.18, 0.24];
    for (const side of [-1, 1] as const) {
      person.box(0, side * 0.12, 1, 0, 0.24, 0.17, 0, 0.84, legColor);
      person.box(0.02, side * 0.34, 1, 0, 0.17, 0.14, 0.84, 1.4, [1, 1, 1]); // arm
    }
    person.box(0, 0, 1, 0, 0.36, 0.54, 0.82, 1.44, [1, 1, 1]); // torso
    person.box(0, 0, 1, 0, 0.27, 0.27, 1.47, 1.74, [0.88, 0.64, 0.46]); // head
    person.box(0.03, 0, 1, 0, 0.34, 0.34, 1.72, 1.8, [1, 1, 1]); // cap
    const personGeometry = scope.own(mergeGeometries(person.geometries));
    for (const geometry of person.geometries) geometry.dispose();
    const personMaterial = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    type Spot = { x: number; y: number; z: number; dx: number; dz: number };
    const spots: Spot[] = [];
    // River-watchers facing east + walkers heading north, in pairs.
    placements(27, 46, 18.4).forEach((spot, i) => {
      spots.push({ ...spot, dx: 1, dz: 0 });
      if (i % 2 === 0) spots.push({ ...spot, x: spot.x - 0.9, z: spot.z + 1.1, dx: 1, dz: 0.25 });
    });
    placements(34, 62, 13.8).forEach((spot) => {
      spots.push({ ...spot });
    });
    // People at the promenade cafe sets.
    placements(47, 84, 16.9).forEach((spot) => {
      spots.push({ ...spot, x: spot.x + 1.5, z: spot.z + 0.8, dx: -1, dz: 0 });
      spots.push({ ...spot, x: spot.x - 1.5, z: spot.z - 0.8, dx: 1, dz: 0 });
    });
    // APEC park visitors near entrance path / sculptures / terrace.
    const parkY = groundY(2272, -652, 0.2);
    for (const [px, pz, fdx, fdz] of [
      [2298, -649, -1, 0],
      [2290, -655, -1, 0.3],
      [2284, -646, 1, 0],
      [2252, -634, 0, 1],
      [2252, -668, 0, -1],
      [2292, -631, 0, 1],
    ] as const) {
      spots.push({ x: px, y: parkY, z: pz, dx: fdx, dz: fdz });
    }
    const instanced = scope.own(new THREE.InstancedMesh(personGeometry, personMaterial, Math.max(1, spots.length)));
    instanced.count = spots.length;
    const palette = [0xc62828, 0x1565c0, 0xf9a825, 0x2e7d32, 0xec407a, 0x00838f, 0xf5f5f5, 0x6a1b9a].map(
      (hex) => new THREE.Color(hex)
    );
    spots.forEach((spot, index) => {
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, Math.atan2(-spot.dz, spot.dx), 0);
      const scale = 0.92 + (index % 4) * 0.05;
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      instanced.setMatrixAt(index, dummy.matrix);
      instanced.setColorAt(index, palette[index % palette.length]!);
    });
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor !== null) instanced.instanceColor.needsUpdate = true;
    instanced.castShadow = true;
    instanced.name = 'bach-dang-people';
    triangles += triangleCount(personGeometry) * spots.length;
    drawCalls++;
    group.add(instanced);
    people = spots.length;
    addCircleColliders(spots, 0.34);
  }

  // Street-name signs: blue board, white bilingual text, on the
  // promenade near spawn (facing the arriving visitor) and further
  // north (facing southbound walkers).
  {
    const texture = scope.own(signTexture(BACH_DANG_SIGN_LINES, '#0b4ea2', '#ffffff'));
    const boardMaterial = scope.own(
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.55,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: 0,
      })
    );
    signGlowMaterials.push(boardMaterial);
    const poleBuilder = new QuadBuilder();
    const signSpots: { sample: CentrelineSample; facingNorth: boolean }[] = [
      { sample: sampleAtDistance(samples, 105), facingNorth: true },
      { sample: sampleAtDistance(samples, 245), facingNorth: false },
    ];
    for (const { sample, facingNorth } of signSpots) {
      const point = offsetPoint(sample, 9.5);
      const y = groundY(point.x, point.z, 0.18);
      poleBuilder.box(point.x, point.z, 1, 0, 0.09, 0.09, y, y + 3.1, RAILING);
      colliders.push({ kind: 'circle', x: point.x, z: point.z, radius: 0.22 });
      for (const flip of [0, Math.PI]) {
        const board = new THREE.PlaneGeometry(2.6, 0.82);
        board.rotateY((facingNorth ? Math.PI : 0) + flip);
        board.translate(point.x, y + 2.75, point.z);
        addMesh(board, boardMaterial, 'bach-dang-street-sign', true);
      }
    }
    const poles = mergeGeometries(poleBuilder.geometries);
    for (const geometry of poleBuilder.geometries) geometry.dispose();
    addMesh(poles, metalMaterial, 'bach-dang-sign-poles', true);
  }

  return {
    group,
    triangles,
    drawCalls,
    trees,
    lamps,
    benches,
    bins,
    lightArches,
    flowers,
    vehicles,
    frontageBuildings: frontage.length,
    eastBankBuildings: eastBank.length,
    estimatedHeightBuildings,
    namedSigns: businessSigns.map((sign) => sign.signText),
    businessSigns,
    shopfronts,
    cafeTerraces,
    parkedMotorbikes,
    people,
    tourBoats,
    navigationBuoys,
    segmentLengthMeters: Math.round(segmentLength),
    colliders,
    nightMaterials: {
      water: waterMaterialRef,
      lampHead: lampHeadMaterialRef,
      archStrip: archStripMaterialRef,
      lampGlow: lampGlowMaterialRef,
      windowGlow: windowGlowMaterialRef,
      shopGlow: shopGlowMaterialRef,
      signGlow: signGlowMaterials,
    },
  };
}
