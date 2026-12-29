import * as THREE from 'three';
import type { GisBuilding, GisPoint, GisRoad } from './type';

/**
 * GIS geometry builders (Phase 17).
 *
 * Everything here is generic Three.js geometry from normalized features;
 * no Da Nang content. Elevation comes from the caller-supplied sampler
 * (the active terrain provider), so roads and buildings drape on whatever
 * terrain is active — never on a duplicated elevation formula.
 *
 * Anti-z-fighting policy (documented, not tuned per feature):
 * - road ribbons sit `ROAD_LIFT_METERS` (0.08 m) above sampled terrain;
 * - junction discs sit `JUNCTION_LIFT_METERS` (0.09 m) above terrain, so
 *   they never fight the ribbons they cover;
 * - footprint-only buildings sit `FOOTPRINT_LIFT_METERS` (0.05 m) above
 *   their foundation; extruded buildings start at the foundation itself.
 * Foundation policy: a building's base Y is the MINIMUM sampled
 * elevation under its footprint (outer vertices + centroid), so the
 * extrusion never floats above the lowest corner and never sinks below
 * the terrain on a slope — the walls cover the height difference.
 */
export const ROAD_LIFT_METERS = 0.08;
export const JUNCTION_LIFT_METERS = 0.09;
export const FOOTPRINT_LIFT_METERS = 0.05;
/** Long centreline segments are subdivided so draping follows the terrain. */
export const MAX_RIBBON_SEGMENT_METERS = 10;

export type ElevationSampler = (x: number, z: number) => number | null;

function subdivide(points: readonly GisPoint[]): GisPoint[] {
  const out: GisPoint[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / MAX_RIBBON_SEGMENT_METERS));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

/**
 * One road centreline as a flat ribbon strip, draped on the terrain.
 * Returns null when any sampled elevation is missing (the road is
 * skipped, never draped at an invented height). The ribbon has no end
 * caps; junction discs close the joints (see `buildJunctionDiscs`).
 */
export function buildRoadRibbon(road: GisRoad, sampleElevation: ElevationSampler): THREE.BufferGeometry | null {
  const points = subdivide(road.points);
  const halfWidth = road.widthMeters / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let distance = 0;
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    if (i > 0) {
      distance += Math.hypot(point.x - points[i - 1]!.x, point.z - points[i - 1]!.z);
    }
    const prev = points[Math.max(0, i - 1)]!;
    const next = points[Math.min(points.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz);
    if (length === 0) return null;
    const nx = -dz / length;
    const nz = dx / length;
    const elevation = sampleElevation(point.x, point.z);
    if (elevation === null) return null;
    const y = elevation + ROAD_LIFT_METERS;
    positions.push(point.x + nx * halfWidth, y, point.z + nz * halfWidth);
    positions.push(point.x - nx * halfWidth, y, point.z - nz * halfWidth);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, distance, 1, distance);
    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** Flat discs covering coincident-endpoint junctions, draped on terrain. */
export function buildJunctionDiscs(
  junctions: readonly { readonly x: number; readonly z: number; readonly radiusMeters: number }[],
  sampleElevation: ElevationSampler
): THREE.BufferGeometry | null {
  const geometries: THREE.BufferGeometry[] = [];
  for (const junction of junctions) {
    const elevation = sampleElevation(junction.x, junction.z);
    if (elevation === null) continue;
    const disc = new THREE.CircleGeometry(junction.radiusMeters, 20);
    disc.rotateX(-Math.PI / 2);
    disc.translate(junction.x, elevation + JUNCTION_LIFT_METERS, junction.z);
    geometries.push(disc);
  }
  if (geometries.length === 0) return null;
  const merged = mergeGeometries(geometries);
  for (const geometry of geometries) geometry.dispose();
  return merged;
}

/** Minimum sampled elevation under a footprint (vertices + centroid). */
export function sampleFoundationElevation(building: GisBuilding, sampleElevation: ElevationSampler): number | null {
  let min: number | null = null;
  const consider = (x: number, z: number): boolean => {
    const value = sampleElevation(x, z);
    if (value === null) return false;
    min = min === null ? value : Math.min(min, value);
    return true;
  };
  for (const point of building.outer) {
    if (!consider(point.x, point.z)) return null;
  }
  let cx = 0;
  let cz = 0;
  for (const point of building.outer) {
    cx += point.x;
    cz += point.z;
  }
  const count = building.outer.length;
  if (!consider(cx / count, cz / count)) return null;
  return min;
}

function toShape(ring: readonly GisPoint[]): THREE.Shape {
  // Shape space is XY; after rotateX(-PI/2) shape Y maps to world -Z,
  // so shape Y must be -worldZ for the footprint to land correctly.
  const shape = new THREE.Shape();
  shape.moveTo(ring[0]!.x, -ring[0]!.z);
  for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i]!.x, -ring[i]!.z);
  return shape;
}

type Rgb = readonly [number, number, number];

/**
 * Building colours are a deterministic visual treatment, NOT data: OSM
 * carries no `building:colour` / `roof:colour` / usable `roof:shape`
 * in the coverage window (checked 2026-12-28, see danang-bridges.ts).
 * Wall tone varies by a hash of the OSM id so neighbouring blocks read
 * as separate buildings; roof tone follows the building kind; window
 * bands are procedural stripes on extruded walls. Nothing here claims
 * a real facade.
 */
const WALL_PALETTE: readonly Rgb[] = [
  [0.82, 0.78, 0.72],
  [0.76, 0.74, 0.7],
  [0.85, 0.8, 0.74],
  [0.72, 0.74, 0.76],
  [0.8, 0.73, 0.66],
  [0.74, 0.77, 0.74],
];
const WINDOW_COLOR: Rgb = [0.42, 0.52, 0.62];

function roofColor(building: GisBuilding): Rgb {
  switch (building.kind) {
    case 'cathedral':
    case 'church':
    case 'temple':
    case 'shrine':
      return [0.62, 0.36, 0.26];
    case 'hospital':
      return [0.55, 0.65, 0.72];
    case 'hotel':
    case 'office':
    case 'commercial':
      return [0.32, 0.36, 0.42];
    case 'industrial':
    case 'hangar':
      return [0.45, 0.48, 0.5];
    default:
      return [0.42, 0.38, 0.36];
  }
}

function footprintColor(building: GisBuilding): Rgb {
  const roof = roofColor(building);
  // Footprints read as pale roof plans, distinct from roads/terrain.
  return [roof[0] + 0.28, roof[1] + 0.28, roof[2] + 0.28];
}

function wallColor(building: GisBuilding): Rgb {
  return WALL_PALETTE[Math.abs(building.osmId) % WALL_PALETTE.length]!;
}

/** Fill a geometry with one vertex colour (for merged vertex-colour layers). */
export function paintGeometry(geometry: THREE.BufferGeometry, color: Rgb): THREE.BufferGeometry {
  const count = geometry.attributes.position!.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color[0];
    colors[i * 3 + 1] = color[1];
    colors[i * 3 + 2] = color[2];
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

class WallBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  quad(ax: number, az: number, bx: number, bz: number, yBottom: number, yTop: number, color: Rgb): void {
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz);
    if (length === 0 || yTop <= yBottom) return;
    // Outward normal for a CCW outer ring (world x east, z south,
    // ring CCW seen from above with north up): south edge runs east
    // and its outward normal points south (+z).
    const nx = -dz / length;
    const nz = dx / length;
    // Baked directional shading so facades separate even under flat light.
    const shade = 0.82 + 0.18 * Math.max(0, nx * 0.6 + nz * -0.8);
    const c: Rgb = [color[0] * shade, color[1] * shade, color[2] * shade];
    const vertices: [number, number, number][] = [
      [ax, yBottom, az],
      [bx, yBottom, bz],
      [bx, yTop, bz],
      [ax, yBottom, az],
      [bx, yTop, bz],
      [ax, yTop, az],
    ];
    for (const [x, y, z] of vertices) {
      this.positions.push(x, y, z);
      this.normals.push(nx, 0, nz);
      this.colors.push(c[0], c[1], c[2]);
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const uv = new Float32Array((this.positions.length / 3) * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
  }
}

/** Parapet band height at the roof edge (visual detail, inside height). */
export const PARAPET_BAND_METERS = 0.45;
/** Procedural window bands: one band per this many metres of wall. */
export const WINDOW_BAND_FLOOR_METERS = 3;
/** Cap on window bands per wall so tall towers stay cheap. */
export const MAX_WINDOW_BANDS = 10;

/**
 * One building as geometry.
 * - Known/estimated height: walls with procedural window bands, a
 *   parapet band and a flat roof cap in a kind-based roof colour, from
 *   foundation (+ minHeight) to foundation + height. Roof shape tags
 *   do not exist in this coverage window, so no pitched roof is
 *   invented (documented in danang-bridges.ts).
 * - Unknown height: footprint-only flat geometry at foundation + lift,
 *   coloured as a pale roof plan. NEVER extruded at an invented height.
 * Returns null when any foundation sample is missing.
 */
/** Caller-supplied facade colours for a recognisable named building. */
export interface BuildingFacadeStyle {
  readonly wallColor?: Rgb;
  readonly windowColor?: Rgb;
  readonly roofColor?: Rgb;
}

export function buildBuildingGeometry(
  building: GisBuilding,
  sampleElevation: ElevationSampler,
  style: BuildingFacadeStyle = {}
): { geometry: THREE.BufferGeometry; baseY: number; topY: number; extruded: boolean } | null {
  const foundation = sampleFoundationElevation(building, sampleElevation);
  if (foundation === null) return null;
  const shape = toShape(building.outer);
  for (const hole of building.holes) {
    const holePath = new THREE.Path();
    holePath.moveTo(hole[0]!.x, -hole[0]!.z);
    for (let i = 1; i < hole.length; i++) holePath.lineTo(hole[i]!.x, -hole[i]!.z);
    shape.holes.push(holePath);
  }
  if (building.heightMeters === null) {
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, foundation + FOOTPRINT_LIFT_METERS, 0);
    paintGeometry(geometry, footprintColor(building));
    return { geometry, baseY: foundation, topY: foundation, extruded: false };
  }
  const baseY = foundation + (building.minHeightMeters ?? 0);
  const topY = foundation + building.heightMeters;
  const wallTopY = Math.max(baseY, topY - PARAPET_BAND_METERS);
  const wall = style.wallColor ?? wallColor(building);
  const roof = style.roofColor ?? roofColor(building);
  const windowBand = style.windowColor ?? WINDOW_COLOR;
  const builder = new WallBuilder();
  const wallHeight = wallTopY - baseY;
  const bands = Math.max(1, Math.min(MAX_WINDOW_BANDS, Math.round(wallHeight / WINDOW_BAND_FLOOR_METERS)));
  const bandHeight = wallHeight / bands;
  const rings = [building.outer, ...building.holes];
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!;
      const b = ring[i]!;
      const edgeLength = Math.hypot(b.x - a.x, b.z - a.z);
      if (edgeLength < 2 || wallHeight < 2.2) {
        builder.quad(a.x, a.z, b.x, b.z, baseY, wallTopY, wall);
      } else {
        for (let band = 0; band < bands; band++) {
          const y0 = baseY + band * bandHeight;
          const y1 = y0 + bandHeight;
          const winBottom = y0 + bandHeight * 0.4;
          const winTop = y0 + bandHeight * 0.74;
          builder.quad(a.x, a.z, b.x, b.z, y0, winBottom, wall);
          builder.quad(a.x, a.z, b.x, b.z, winBottom, winTop, windowBand);
          builder.quad(a.x, a.z, b.x, b.z, winTop, y1, wall);
        }
      }
      // Parapet band in roof colour at the top edge.
      builder.quad(a.x, a.z, b.x, b.z, wallTopY, topY, roof);
    }
  }
  const walls = builder.build();
  const cap = new THREE.ShapeGeometry(shape);
  cap.rotateX(-Math.PI / 2);
  cap.translate(0, topY, 0);
  paintGeometry(cap, roof);
  const geometry = mergeGeometries([walls, cap]);
  walls.dispose();
  cap.dispose();
  return { geometry, baseY, topY, extruded: true };
}

/**
 * Crisp outline segments for footprint-only buildings, so unknown
 * heights read as deliberate roof plans instead of terrain stains.
 * One merged LineSegments geometry for the whole layer.
 */
export function buildFootprintOutlines(
  buildings: readonly { readonly building: GisBuilding; readonly baseY: number }[]
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  for (const { building, baseY } of buildings) {
    const y = baseY + FOOTPRINT_LIFT_METERS + 0.02;
    for (const ring of [building.outer, ...building.holes]) {
      for (let i = 1; i < ring.length; i++) {
        positions.push(ring[i - 1]!.x, y, ring[i - 1]!.z, ring[i]!.x, y, ring[i]!.z);
      }
    }
  }
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

/**
 * Concatenate non-indexed geometries into one geometry, for
 * one-draw-call layers. Position/normal/uv/color are carried; a
 * missing color attribute becomes white so vertex-colour materials
 * can share the merge with unpainted geometry. Indexed inputs are
 * converted first; sources are NOT disposed here.
 */
export function mergeGeometries(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const converted = geometries.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));
  let vertexCount = 0;
  for (const geometry of converted) vertexCount += geometry.attributes.position!.count;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3).fill(1);
  let offset = 0;
  for (const geometry of converted) {
    const count = geometry.attributes.position!.count;
    positions.set(geometry.attributes.position!.array as Float32Array, offset * 3);
    const normalAttr = geometry.attributes.normal;
    if (normalAttr) normals.set(normalAttr.array as Float32Array, offset * 3);
    const uvAttr = geometry.attributes.uv;
    if (uvAttr) uvs.set(uvAttr.array as Float32Array, offset * 2);
    const colorAttr = geometry.attributes.color;
    if (colorAttr) colors.set(colorAttr.array as Float32Array, offset * 3);
    offset += count;
  }
  // Dispose only the temporary non-indexed copies, never the inputs.
  for (let i = 0; i < converted.length; i++) {
    if (converted[i] !== geometries[i]) converted[i]!.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}
