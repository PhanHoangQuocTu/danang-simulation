import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import { geoToWorld } from '@/engine/geospatial/core';
import { buildBuildingGeometry, mergeGeometries, paintGeometry, type ElevationSampler } from '@/engine/gis/geometry';
import type { GisBuilding, GisPoint, GisRoad } from '@/engine/gis/type';
import { DANANG_GEO_REFERENCE } from './georeference';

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

/** Dragon Bridge representative point (landmark catalogue, OSM way 694831926). */
export const DRAGON_BRIDGE_VIEW_TARGET = { latitudeDeg: 16.0611682, longitudeDeg: 108.2278968 } as const;

/** Segment extent in world metres (z south-positive; -1090 is the north end). */
export const BACH_DANG_SEGMENT = {
  minZMeters: -1090,
  maxZMeters: -730,
  roadName: 'Đường Bạch Đằng',
} as const;

/** Bilingual street-sign text (real street name; no locale switch needed). */
export const BACH_DANG_SIGN_LINES = ['ĐƯỜNG BẠCH ĐẰNG', 'Bach Dang Street'] as const;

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
      floors = 7 + (hash % 6);
      break;
    case 'apartments':
    case 'residential':
      floors = 4 + (hash % 4);
      break;
    case 'house':
    case 'detached':
    case 'terrace':
      floors = 3 + (hash % 2);
      break;
    default:
      floors = area > 900 ? 5 + (hash % 4) : 3 + (hash % 3);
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
      cz >= BACH_DANG_SEGMENT.minZMeters - 15 &&
      cz <= BACH_DANG_SEGMENT.maxZMeters + 15 &&
      cx >= 2235 &&
      cx < 2342 &&
      maxX > 2260
    );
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
  readonly frontageBuildings: number;
  /** Frontage buildings extruded at the documented visual-estimate height. */
  readonly estimatedHeightBuildings: number;
  readonly namedSigns: readonly string[];
  readonly segmentLengthMeters: number;
}

type Rgb = readonly [number, number, number];
const ASPHALT: Rgb = [0.16, 0.17, 0.2];
const MARKING_WHITE: Rgb = [0.92, 0.93, 0.94];
const MARKING_YELLOW: Rgb = [0.95, 0.75, 0.2];
const PROMENADE_PAVE: Rgb = [0.72, 0.68, 0.61];
const PAVE_JOINT: Rgb = [0.52, 0.49, 0.44];
const SIDEWALK: Rgb = [0.62, 0.6, 0.56];
const KERB: Rgb = [0.78, 0.79, 0.8];
const URBAN_GROUND: Rgb = [0.58, 0.56, 0.52];
const EMBANKMENT: Rgb = [0.5, 0.52, 0.54];
const RAILING: Rgb = [0.32, 0.36, 0.4];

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
  const indices: number[] = [];
  for (const sample of samples) {
    for (const offset of [offsetA, offsetB]) {
      const point = offsetPoint(sample, offset);
      const elevation = sampleElevation(point.x, point.z);
      if (elevation === null) return null;
      positions.push(point.x, elevation + lift, point.z);
      normals.push(0, 1, 0);
    }
  }
  for (let i = 1; i < samples.length; i++) {
    const base = (i - 1) * 2;
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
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
      const size = index === 0 ? 118 : 84;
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
  sampleElevation: ElevationSampler
): BachDangSegmentResult | null {
  const samples = bachDangCentreline(roads);
  if (samples.length < 4) return null;
  const segmentLength = samples[samples.length - 1]!.distance;
  const group = new THREE.Group();
  group.name = 'bach-dang-segment';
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
    const maxX = 2382;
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
  pushRibbon(7, 23.5, 0.18, PROMENADE_PAVE);
  pushRibbon(-10.5, -7, 0.18, SIDEWALK);
  pushRibbon(6.7, 7.15, 0.3, KERB);
  pushRibbon(-7.15, -6.7, 0.3, KERB);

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
  // Promenade expansion joints every 6 m + a longitudinal joint.
  pushRibbon(15.2, 15.35, 0.2, PAVE_JOINT);
  for (let d = 6; d < segmentLength - 4; d += 6) {
    const sample = sampleAtDistance(samples, d);
    const a = offsetPoint(sample, 7.2);
    const b = offsetPoint(sample, 23.3);
    const along = { x: sample.dx * 0.07, z: sample.dz * 0.07 };
    quads.quad(
      { x: a.x - along.x, y: groundY(a.x, a.z, 0.2), z: a.z - along.z },
      { x: b.x - along.x, y: groundY(b.x, b.z, 0.2), z: b.z - along.z },
      { x: b.x + along.x, y: groundY(b.x, b.z, 0.2), z: b.z + along.z },
      { x: a.x + along.x, y: groundY(a.x, a.z, 0.2), z: a.z + along.z },
      PAVE_JOINT
    );
  }
  // Embankment slope from the promenade edge down to the water: a
  // presentation surface over the DEM bank cells (which slope as
  // green DSM), flattened from the promenade edge to water level so
  // the bank reads as built riverfront.
  for (let i = 1; i < samples.length; i++) {
    const a = offsetPoint(samples[i - 1]!, 23.5);
    const b = offsetPoint(samples[i]!, 23.5);
    const aToe = offsetPoint(samples[i - 1]!, 41);
    const bToe = offsetPoint(samples[i]!, 41);
    quads.quad(
      { x: a.x, y: groundY(a.x, a.z, 0.18), z: a.z },
      { x: b.x, y: groundY(b.x, b.z, 0.18), z: b.z },
      { x: bToe.x, y: 0.05, z: bToe.z },
      { x: aToe.x, y: 0.05, z: aToe.z },
      EMBANKMENT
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
  surfaces.push(...quads.geometries);
  {
    const merged = mergeGeometries(surfaces);
    for (const geometry of surfaces) geometry.dispose();
    addMesh(merged, surfaceMaterial, 'bach-dang-surfaces');
  }

  // Han River water: one specular, slightly transparent plane over
  // the DEM 0 m river cells, from the embankment to the east bank.
  {
    const water = new THREE.PlaneGeometry(900, 1150, 1, 1);
    water.rotateX(-Math.PI / 2);
    water.translate(2812, 0.18, -850);
    const waterMaterial = scope.own(
      new THREE.MeshStandardMaterial({
        color: 0x1b7fae,
        roughness: 0.22,
        metalness: 0.05,
        transparent: true,
        opacity: 0.93,
      })
    );
    addMesh(water, waterMaterial, 'han-river-water');
  }

  // Frontage buildings: real OSM footprints extruded with the shared
  // building style; unknown heights use the documented segment
  // estimate. Named buildings get a sign facing the street/river.
  let estimatedHeightBuildings = 0;
  const namedSigns: string[] = [];
  {
    const geometries: THREE.BufferGeometry[] = [];
    for (const building of frontage) {
      const estimated = building.heightMeters === null;
      const effective: GisBuilding = estimated
        ? { ...building, heightMeters: estimateSegmentBuildingHeightMeters(building), heightProvenance: 'estimated' }
        : building;
      const built = buildBuildingGeometry(effective, sampleElevation);
      if (built === null) continue;
      if (estimated) estimatedHeightBuildings++;
      geometries.push(built.geometry);
      if (building.name !== null) {
        namedSigns.push(building.name);
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        for (const point of building.outer) {
          if (point.x > maxX) maxX = point.x;
          if (point.z < minZ) minZ = point.z;
          if (point.z > maxZ) maxZ = point.z;
        }
        const width = Math.min(20, Math.max(6, (maxZ - minZ) * 0.7));
        const sign = new THREE.PlaneGeometry(width, 1.7);
        sign.rotateY(Math.PI / 2);
        sign.translate(maxX + 0.35, built.baseY + (built.topY - built.baseY) * 0.78, (minZ + maxZ) / 2);
        const texture = scope.own(signTexture([building.name.toUpperCase()], '#12324a', '#f5d67b'));
        const material = scope.own(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 }));
        addMesh(sign, material, `bach-dang-sign-${building.osmId}`);
      }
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
  const canopyMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x2f7a3d, roughness: 0.85 }));
  const treeSpots = placements(18, 26, 11);
  const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.24, 3.4, 7);
  trunkGeometry.translate(0, 1.7, 0);
  addInstanced(
    trunkGeometry,
    trunkMaterial,
    treeSpots,
    'bach-dang-tree-trunks',
    () => 0,
    (i) => 0.9 + (i % 4) * 0.12
  );
  const canopyGeometry = new THREE.IcosahedronGeometry(2.7, 1);
  canopyGeometry.scale(1, 0.82, 1);
  canopyGeometry.translate(0, 5.1, 0);
  const trees = addInstanced(
    canopyGeometry,
    canopyMaterial,
    treeSpots,
    'bach-dang-tree-canopies',
    (spot) => Math.atan2(spot.dx, spot.dz),
    (i) => 0.9 + (i % 4) * 0.12
  );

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
  const lampHeadGeometry = new THREE.BoxGeometry(0.7, 0.08, 0.22);
  lampHeadGeometry.translate(-2.15, 6.16, 0);
  const lampHeadMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xf5c542, emissiveIntensity: 0.35, roughness: 0.3 })
  );
  addInstanced(lampHeadGeometry, lampHeadMaterial, lampSpots, 'bach-dang-lamp-heads');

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
  const benches = addInstanced(benchGeometry, benchMaterial, placements(36, 58, 19.5), 'bach-dang-benches');

  const binGeometry = new THREE.CylinderGeometry(0.3, 0.26, 0.75, 10);
  binGeometry.translate(0, 0.38, 0);
  paintGeometry(binGeometry, [0.2, 0.42, 0.3]);
  const bins = addInstanced(binGeometry, benchMaterial, placements(45, 70, 13.5), 'bach-dang-bins');

  // Street-name signs: blue board, white bilingual text, on the
  // promenade near spawn (facing the arriving visitor) and further
  // north (facing southbound walkers).
  {
    const texture = scope.own(signTexture(BACH_DANG_SIGN_LINES, '#0b4ea2', '#ffffff'));
    const boardMaterial = scope.own(
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55, side: THREE.DoubleSide })
    );
    const poleBuilder = new QuadBuilder();
    const signSpots: { sample: CentrelineSample; facingNorth: boolean }[] = [
      { sample: sampleAtDistance(samples, 105), facingNorth: true },
      { sample: sampleAtDistance(samples, 245), facingNorth: false },
    ];
    for (const { sample, facingNorth } of signSpots) {
      const point = offsetPoint(sample, 9.5);
      const y = groundY(point.x, point.z, 0.18);
      poleBuilder.box(point.x, point.z, 1, 0, 0.09, 0.09, y, y + 3.1, RAILING);
      const board = new THREE.PlaneGeometry(2.6, 0.82);
      board.rotateY(facingNorth ? Math.PI : 0);
      board.translate(point.x, y + 2.75, point.z);
      addMesh(board, boardMaterial, 'bach-dang-street-sign', true);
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
    frontageBuildings: frontage.length,
    estimatedHeightBuildings,
    namedSigns,
    segmentLengthMeters: Math.round(segmentLength),
  };
}
