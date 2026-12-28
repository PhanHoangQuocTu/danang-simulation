import * as THREE from 'three';
import { MAX_RIBBON_SEGMENT_METERS, ROAD_LIFT_METERS, type ElevationSampler } from './geometry';
import type { GisPoint, GisRoad } from './type';

/**
 * Bridge geometry for GIS roads carrying a real OSM `bridge` tag.
 *
 * Honesty contract: the bridge flag, name and (via the Da Nang overlay
 * asset) `layer` / `bridge:structure` come from OpenStreetMap. Deck
 * clearance, pier spacing, tower/arch heights and every other vertical
 * dimension below are VISUAL ESTIMATES chosen so a bridge reads as a
 * bridge over water or land — OSM carries no deck elevation for these
 * ways and nothing here is a surveyed height. The estimates are named
 * constants, recorded in diagnostics/docs, never presented as data.
 *
 * Deck profile: both ends meet the terrain (so the deck joins the
 * draped road network), then the deck ramps up to
 * `maxTerrainAlongRun + clearance` and stays level across the middle.
 * Clearance scales with run length (long river crossings sit higher
 * than a short overpass) plus a per-`layer` allowance for stacked
 * ramps. All geometry is vertex-coloured and merged by the caller, so
 * every bridge in the coverage window costs a fixed number of draw
 * calls regardless of count.
 */

/** Stylised structure families, from OSM `bridge:structure` values. */
export type BridgeStructureKind = 'arch' | 'cable-stayed' | 'suspension';

/** Visual-estimate deck clearance above the highest terrain on the run. */
export function bridgeClearanceMeters(lengthMeters: number, layer: number): number {
  let clearance: number;
  if (lengthMeters >= 400) clearance = 12;
  else if (lengthMeters >= 150) clearance = 8;
  else if (lengthMeters >= 60) clearance = 6;
  else clearance = 4.5;
  // Stacked ramps (OSM layer >= 2) clear the road below them.
  return clearance + Math.max(0, layer - 1) * 5;
}

/** Deck fascia depth below the driving surface (visual estimate). */
export const DECK_SKIRT_METERS = 1.4;
/** Parapet height above the deck (visual estimate). */
export const PARAPET_HEIGHT_METERS = 0.9;
/** Target pier spacing along the deck (visual estimate). */
export const PIER_SPACING_METERS = 55;

export interface BridgeProfilePoint {
  readonly x: number;
  readonly z: number;
  /** Terrain elevation under this point (sampled, never invented). */
  readonly terrainY: number;
  /** Deck driving-surface elevation (visual-estimate profile). */
  readonly deckY: number;
  /** Arc length from the run start, metres. */
  readonly distance: number;
}

export interface BridgeProfile {
  readonly points: readonly BridgeProfilePoint[];
  readonly lengthMeters: number;
  readonly clearanceMeters: number;
  readonly maxDeckY: number;
}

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

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * Deck elevation profile for one bridge run, or null when any terrain
 * sample is missing (the bridge is skipped, never floated at an
 * invented height — same policy as road ribbons).
 */
export function bridgeDeckProfile(
  road: GisRoad,
  layer: number,
  sampleElevation: ElevationSampler
): BridgeProfile | null {
  const points = subdivide(road.points);
  const terrain: number[] = [];
  const distances: number[] = [0];
  for (let i = 0; i < points.length; i++) {
    const elevation = sampleElevation(points[i]!.x, points[i]!.z);
    if (elevation === null) return null;
    terrain.push(elevation);
    if (i > 0) {
      distances.push(distances[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
    }
  }
  const length = distances[distances.length - 1]!;
  if (length === 0) return null;
  const clearance = bridgeClearanceMeters(length, layer);
  const targetY = Math.max(...terrain) + clearance;
  const rampMeters = Math.min(length * 0.35, 180);
  const startY = terrain[0]! + ROAD_LIFT_METERS;
  const endY = terrain[terrain.length - 1]! + ROAD_LIFT_METERS;
  const profilePoints: BridgeProfilePoint[] = points.map((point, i) => {
    const d = distances[i]!;
    const rampIn = smoothstep(d / rampMeters);
    const rampOut = smoothstep((length - d) / rampMeters);
    const raised = Math.min(startY + (targetY - startY) * rampIn, endY + (targetY - endY) * rampOut, targetY);
    // Never below the draped-road surface: on a bank higher than the
    // target the deck simply follows the terrain like a normal road.
    const deckY = Math.max(terrain[i]! + ROAD_LIFT_METERS, raised);
    return { x: point.x, z: point.z, terrainY: terrain[i]!, deckY, distance: d };
  });
  return {
    points: profilePoints,
    lengthMeters: length,
    clearanceMeters: clearance,
    maxDeckY: Math.max(...profilePoints.map((p) => p.deckY)),
  };
}

/** Interpolate the profile at an arc-length distance. */
export function profileAt(profile: BridgeProfile, distance: number): BridgeProfilePoint {
  const points = profile.points;
  const d = Math.min(Math.max(distance, 0), profile.lengthMeters);
  let i = 1;
  while (i < points.length - 1 && points[i]!.distance < d) i++;
  const a = points[i - 1]!;
  const b = points[i]!;
  const span = b.distance - a.distance;
  const t = span === 0 ? 0 : (d - a.distance) / span;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    terrainY: a.terrainY + (b.terrainY - a.terrainY) * t,
    deckY: a.deckY + (b.deckY - a.deckY) * t,
    distance: d,
  };
}

/** Unit direction (dx, dz) of the centreline at an arc-length distance. */
function directionAt(profile: BridgeProfile, distance: number): { dx: number; dz: number } {
  const a = profileAt(profile, Math.max(0, distance - 5));
  const b = profileAt(profile, Math.min(profile.lengthMeters, distance + 5));
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length === 0) return { dx: 1, dz: 0 };
  return { dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
}

type Rgb = readonly [number, number, number];

const DECK_COLOR: Rgb = [0.25, 0.28, 0.34];
const CONCRETE_COLOR: Rgb = [0.62, 0.65, 0.69];
const PARAPET_COLOR: Rgb = [0.76, 0.79, 0.83];
const PIER_COLOR: Rgb = [0.55, 0.58, 0.62];
const STEEL_COLOR: Rgb = [0.72, 0.75, 0.78];

class GeometryBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: Rgb): void {
    // Two triangles a-b-c, a-c-d with a flat normal.
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const normal = new THREE.Vector3().crossVectors(ab, ac);
    if (normal.lengthSq() === 0) return;
    normal.normalize();
    for (const vertex of [a, b, c, a, c, d]) {
      this.positions.push(vertex.x, vertex.y, vertex.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colors.push(color[0], color[1], color[2]);
    }
  }

  /** Axis-aligned-in-plan box: centre, plan direction, sizes, y range. */
  box(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    alongMeters: number,
    acrossMeters: number,
    yBottom: number,
    yTop: number,
    color: Rgb
  ): void {
    const nx = -dz;
    const nz = dx;
    const corner = (along: number, across: number, y: number) =>
      new THREE.Vector3(cx + dx * along + nx * across, y, cz + dz * along + nz * across);
    const ha = alongMeters / 2;
    const hc = acrossMeters / 2;
    const b0 = corner(-ha, -hc, yBottom);
    const b1 = corner(ha, -hc, yBottom);
    const b2 = corner(ha, hc, yBottom);
    const b3 = corner(-ha, hc, yBottom);
    const t0 = corner(-ha, -hc, yTop);
    const t1 = corner(ha, -hc, yTop);
    const t2 = corner(ha, hc, yTop);
    const t3 = corner(-ha, hc, yTop);
    this.quad(b0, b1, t1, t0, color);
    this.quad(b1, b2, t2, t1, color);
    this.quad(b2, b3, t3, t2, color);
    this.quad(b3, b0, t0, t3, color);
    this.quad(t0, t1, t2, t3, color);
  }

  /** Square-section beam between two 3D points (cables, arch segments). */
  beam(from: THREE.Vector3, to: THREE.Vector3, thickness: number, color: Rgb): void {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (length === 0) return;
    axis.normalize();
    const helper = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3()
      .crossVectors(axis, helper)
      .normalize()
      .multiplyScalar(thickness / 2);
    const up = new THREE.Vector3()
      .crossVectors(side, axis)
      .normalize()
      .multiplyScalar(thickness / 2);
    const corner = (base: THREE.Vector3, s: number, u: number) =>
      new THREE.Vector3().copy(base).addScaledVector(side, s).addScaledVector(up, u);
    const a0 = corner(from, -1, -1);
    const a1 = corner(from, 1, -1);
    const a2 = corner(from, 1, 1);
    const a3 = corner(from, -1, 1);
    const b0 = corner(to, -1, -1);
    const b1 = corner(to, 1, -1);
    const b2 = corner(to, 1, 1);
    const b3 = corner(to, -1, 1);
    this.quad(a0, a1, b1, b0, color);
    this.quad(a1, a2, b2, b1, color);
    this.quad(a2, a3, b3, b2, color);
    this.quad(a3, a0, b0, b3, color);
  }

  build(): THREE.BufferGeometry | null {
    if (this.positions.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const uv = new Float32Array((this.positions.length / 3) * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
  }
}

/**
 * Deck slab for one bridge run: driving surface, side fascia skirts
 * and parapet rails on both edges, all vertex-coloured.
 */
export function buildBridgeDeckGeometry(road: GisRoad, profile: BridgeProfile): THREE.BufferGeometry | null {
  const builder = new GeometryBuilder();
  const half = road.widthMeters / 2;
  const parapetInset = 0.35;
  const points = profile.points;
  const edge = (index: number, side: 1 | -1, inset: number, yOffset: number): THREE.Vector3 => {
    const point = points[index]!;
    const prev = points[Math.max(0, index - 1)]!;
    const next = points[Math.min(points.length - 1, index + 1)]!;
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz) || 1;
    const nx = (-dz / length) * side;
    const nz = (dx / length) * side;
    const offset = half - inset;
    return new THREE.Vector3(point.x + nx * offset, point.deckY + yOffset, point.z + nz * offset);
  };
  for (let i = 1; i < points.length; i++) {
    const a = i - 1;
    const b = i;
    // Driving surface.
    builder.quad(edge(a, 1, 0, 0), edge(a, -1, 0, 0), edge(b, -1, 0, 0), edge(b, 1, 0, 0), DECK_COLOR);
    for (const side of [1, -1] as const) {
      // Fascia skirt below the deck edge.
      builder.quad(
        edge(a, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, 0),
        edge(a, side, 0, 0),
        CONCRETE_COLOR
      );
      // Parapet: outer face, top, inner face.
      builder.quad(
        edge(a, side, 0, 0),
        edge(b, side, 0, 0),
        edge(b, side, 0, PARAPET_HEIGHT_METERS),
        edge(a, side, 0, PARAPET_HEIGHT_METERS),
        PARAPET_COLOR
      );
      builder.quad(
        edge(a, side, 0, PARAPET_HEIGHT_METERS),
        edge(b, side, 0, PARAPET_HEIGHT_METERS),
        edge(b, side, parapetInset, PARAPET_HEIGHT_METERS),
        edge(a, side, parapetInset, PARAPET_HEIGHT_METERS),
        PARAPET_COLOR
      );
      builder.quad(
        edge(b, side, parapetInset, 0),
        edge(a, side, parapetInset, 0),
        edge(a, side, parapetInset, PARAPET_HEIGHT_METERS),
        edge(b, side, parapetInset, PARAPET_HEIGHT_METERS),
        PARAPET_COLOR
      );
    }
  }
  return builder.build();
}

/**
 * Piers under one bridge run: a column plus crossbeam wherever the
 * deck stands clear of the terrain. Returns the geometry and count.
 */
export function buildBridgePiers(
  road: GisRoad,
  profile: BridgeProfile
): { geometry: THREE.BufferGeometry | null; piers: number } {
  const builder = new GeometryBuilder();
  let piers = 0;
  const across = Math.min(road.widthMeters * 0.55, 7);
  for (let d = PIER_SPACING_METERS / 2; d < profile.lengthMeters - 25; d += PIER_SPACING_METERS) {
    const point = profileAt(profile, d);
    if (point.deckY - DECK_SKIRT_METERS - point.terrainY < 3.5) continue;
    const { dx, dz } = directionAt(profile, d);
    builder.box(
      point.x,
      point.z,
      dx,
      dz,
      2.2,
      across,
      point.terrainY - 1.5,
      point.deckY - DECK_SKIRT_METERS,
      PIER_COLOR
    );
    builder.box(
      point.x,
      point.z,
      dx,
      dz,
      3,
      Math.min(road.widthMeters * 0.85, 11),
      point.deckY - DECK_SKIRT_METERS - 1,
      point.deckY - DECK_SKIRT_METERS,
      CONCRETE_COLOR
    );
    piers++;
  }
  return { geometry: builder.build(), piers };
}

function deckEdgePoint(profile: BridgeProfile, distance: number, sideOffset: number, yOffset: number): THREE.Vector3 {
  const point = profileAt(profile, distance);
  const { dx, dz } = directionAt(profile, distance);
  return new THREE.Vector3(point.x - dz * sideOffset, point.deckY + yOffset, point.z + dx * sideOffset);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Stylised recognisable structure for an iconic bridge, placed on its
 * longest run. The family comes from the real OSM `bridge:structure`
 * tag; every dimension is a visual estimate (see file header).
 * `accent` is the structure colour (e.g. Dragon Bridge gold).
 */
export function buildBridgeStructure(
  kind: BridgeStructureKind,
  road: GisRoad,
  profile: BridgeProfile,
  accent: Rgb
): THREE.BufferGeometry | null {
  const builder = new GeometryBuilder();
  const length = profile.lengthMeters;
  const half = road.widthMeters / 2;
  if (kind === 'arch') {
    const spanStart = length * 0.19;
    const spanEnd = length * 0.81;
    const peak = clamp(length * 0.055, 18, 42);
    const segments = 28;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const d = spanStart + (spanEnd - spanStart) * t;
      const rise = peak * (1 - (2 * t - 1) ** 2);
      const point = deckEdgePoint(profile, d, 0, rise);
      if (prev !== null) builder.beam(prev, point, 1.7, accent);
      prev = point;
      // Hangers from the arch down to both deck edges.
      if (i > 0 && i < segments && rise > 3) {
        for (const side of [1, -1] as const) {
          builder.beam(point, deckEdgePoint(profile, d, side * (half - 0.4), 0), 0.18, STEEL_COLOR);
        }
      }
    }
  } else if (kind === 'cable-stayed') {
    const towerDistance = length / 2;
    const towerHeight = clamp(length * 0.09, 30, 70);
    const base = profileAt(profile, towerDistance);
    const { dx, dz } = directionAt(profile, towerDistance);
    builder.box(base.x, base.z, dx, dz, 3, 3, base.deckY - DECK_SKIRT_METERS, base.deckY + towerHeight, accent);
    const top = new THREE.Vector3(base.x, base.deckY + towerHeight, base.z);
    const reach = length * 0.42;
    for (let offset = 45; offset <= reach; offset += 45) {
      for (const dir of [1, -1] as const) {
        for (const side of [1, -1] as const) {
          builder.beam(
            top,
            deckEdgePoint(profile, towerDistance + dir * offset, side * (half - 0.4), 0),
            0.16,
            STEEL_COLOR
          );
        }
      }
    }
  } else {
    // Suspension: two towers, main cables at both edges, hangers.
    const towerHeight = clamp(length * 0.035, 35, 60);
    const towerDistances = [length * 0.32, length * 0.68];
    for (const towerDistance of towerDistances) {
      const base = profileAt(profile, towerDistance);
      const { dx, dz } = directionAt(profile, towerDistance);
      for (const side of [1, -1] as const) {
        const leg = deckEdgePoint(profile, towerDistance, side * (half - 0.6), 0);
        builder.box(leg.x, leg.z, dx, dz, 2.6, 2.6, base.terrainY - 1.5, base.deckY + towerHeight, accent);
      }
      builder.box(
        base.x,
        base.z,
        dx,
        dz,
        2.2,
        road.widthMeters,
        base.deckY + towerHeight - 2,
        base.deckY + towerHeight,
        accent
      );
    }
    const cableY = (d: number): number => {
      const [t1, t2] = towerDistances as [number, number];
      const deckY = profileAt(profile, d).deckY;
      if (d < t1) return deckY + towerHeight * (d / t1) ** 1.5;
      if (d > t2) return deckY + towerHeight * ((length - d) / (length - t2)) ** 1.5;
      const t = (d - t1) / (t2 - t1);
      return deckY + 6 + (towerHeight - 6) * (2 * t - 1) ** 2;
    };
    for (const side of [1, -1] as const) {
      const segments = 48;
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= segments; i++) {
        const d = (length * i) / segments;
        const point = deckEdgePoint(profile, d, side * (half - 0.6), 0);
        point.y = cableY(d);
        if (prev !== null) builder.beam(prev, point, 0.35, STEEL_COLOR);
        prev = point;
        if (i > 0 && i < segments && cableY(d) - profileAt(profile, d).deckY > 3) {
          builder.beam(point, deckEdgePoint(profile, d, side * (half - 0.4), 0), 0.14, STEEL_COLOR);
        }
      }
    }
  }
  return builder.build();
}
