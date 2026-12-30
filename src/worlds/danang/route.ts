import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import { mergeGeometries, paintGeometry } from '@/engine/gis/geometry';
import type { StaticCollider } from '@/engine/character/colliders';
import { appendBachDangNorthLandmarks, appendStaticPedestrian, appendTropicalPalm } from '@/world-assets';

/**
 * Han Bridge -> Bach Dang -> Dragon Bridge drivable route
 * (2026-12-30 owner task: "duong di den kha la te, khong the di
 * chuyen"). The detailed Bach Dang segment only covered z -1090..-730;
 * north of it the player rode raw DSM terrain (30 m cells mixing road,
 * trees and roofs) with generic draped ribbons, so the ~900 m to the
 * Han Bridge west approach was wavy, grass-poked and effectively
 * untraversable.
 *
 * Fix: one route corridor along the real OSM centrelines (Bach Dang
 * ways 693416739/408161672/35950861/693558195, Han west approach
 * 696348478, Dragon west 694830396) with a designed elevation profile:
 * Han deck 11.18 m -> approach ramp -> Bach Dang level 5.1 m ->
 * Nguyen Van Linh nga 6 junction -> raised Dragon deck 15.18 m. Terrain mesh,
 * character grounding and traffic all sample this profile inside the
 * corridor, so surface, feet and wheels agree and slope is bounded.
 * Cross streets are the real OSM junctions along Bach Dang.
 */

export interface RouteWaypoint {
  readonly x: number;
  readonly z: number;
  /** Designed surface elevation (m) at this waypoint. */
  readonly y: number;
  readonly label: string;
}

export const ROUTE_LEVEL_Y = 5.1;
export const ROUTE_HALF_WIDTH_METERS = 25;
export const ROUTE_BLEND_METERS = 18;

/** North (Han Bridge) to south/east (Dragon Bridge), OSM centrelines. */
export const ROUTE_WAYPOINTS: readonly RouteWaypoint[] = [
  { x: 2500, z: -1945, y: 11.18, label: 'han-bridge-west-deck' },
  { x: 2422.8, z: -1935.8, y: 10.2, label: 'han-approach-west-end' },
  { x: 2380, z: -1930, y: 7.9, label: 'han-approach-ramp' },
  { x: 2359.1, z: -1927.4, y: 6.6, label: 'le-duan-west' },
  { x: 2400, z: -1924, y: 5.3, label: 'le-duan-bach-dang-junction' },
  { x: 2443.2, z: -1919.7, y: ROUTE_LEVEL_Y, label: 'bach-dang-north' },
  { x: 2455.2, z: -1858.5, y: ROUTE_LEVEL_Y, label: 'bach-dang-phan-dinh-phung' },
  { x: 2449.7, z: -1746.5, y: ROUTE_LEVEL_Y, label: 'bach-dang-hung-vuong' },
  { x: 2437, z: -1573.2, y: ROUTE_LEVEL_Y, label: 'bach-dang-pham-phu-thu' },
  { x: 2428.8, z: -1430.9, y: ROUTE_LEVEL_Y, label: 'bach-dang-tran-quoc-toan' },
  { x: 2416.3, z: -1350.8, y: ROUTE_LEVEL_Y, label: 'bach-dang-curve' },
  { x: 2391.7, z: -1285.7, y: ROUTE_LEVEL_Y, label: 'bach-dang-thai-phien' },
  { x: 2348, z: -1161.8, y: ROUTE_LEVEL_Y, label: 'bach-dang-le-hong-phong' },
  { x: 2346.8, z: -1099.2, y: ROUTE_LEVEL_Y, label: 'bach-dang-segment-north' },
  { x: 2345.5, z: -1034.7, y: ROUTE_LEVEL_Y, label: 'bach-dang-spawn' },
  { x: 2345.3, z: -803.8, y: ROUTE_LEVEL_Y, label: 'bach-dang-underpass' },
  { x: 2339.6, z: -766.8, y: ROUTE_LEVEL_Y, label: 'bach-dang-south' },
  { x: 2359, z: -745, y: ROUTE_LEVEL_Y, label: 'nguyen-van-linh-junction' },
  // Raised Dragon Bridge (deck 15.18 m, owner 2026-12-30): long
  // gentle approach ramp east of the nga 6 junction.
  { x: 2430, z: -747, y: 9.5, label: 'dragon-approach-ramp' },
  { x: 2520, z: -750, y: 13, label: 'dragon-approach-ramp-high' },
  { x: 2620, z: -752, y: 15.18, label: 'dragon-bridge-deck' },
  { x: 3050, z: -752, y: 15.18, label: 'dragon-bridge-east' },
];

/** Real OSM cross streets meeting Bach Dang between the bridges. */
export const ROUTE_CROSS_STREETS: readonly { name: string; x: number; z: number }[] = [
  { name: 'Đường Lê Duẩn', x: 2428, z: -1932 },
  { name: 'Đường Phan Đình Phùng', x: 2446, z: -1758 },
  { name: 'Đường Hùng Vương', x: 2437, z: -1573 },
  { name: 'Đường Phạm Phú Thứ', x: 2429, z: -1431 },
  { name: 'Đường Trần Quốc Toản', x: 2392, z: -1286 },
  { name: 'Đường Thái Phiên', x: 2348, z: -1162 },
  { name: 'Đường Lê Hồng Phong', x: 2346, z: -1035 },
  { name: 'Đường Nguyễn Văn Linh', x: 2359, z: -745 },
];

export interface RouteSample {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly distance: number;
  /** Unit direction of travel (Han -> Dragon). */
  readonly dx: number;
  readonly dz: number;
}

function segmentLengths(): number[] {
  const lengths: number[] = [];
  for (let i = 1; i < ROUTE_WAYPOINTS.length; i++) {
    const a = ROUTE_WAYPOINTS[i - 1]!;
    const b = ROUTE_WAYPOINTS[i]!;
    lengths.push(Math.hypot(b.x - a.x, b.z - a.z));
  }
  return lengths;
}

export function routeLengthMeters(): number {
  return segmentLengths().reduce((sum, length) => sum + length, 0);
}

/** Resample the route centreline every `stepMeters` (default 10 m QA). */
export function sampleRoute(stepMeters = 10): RouteSample[] {
  const samples: RouteSample[] = [];
  let distance = 0;
  for (let i = 1; i < ROUTE_WAYPOINTS.length; i++) {
    const a = ROUTE_WAYPOINTS[i - 1]!;
    const b = ROUTE_WAYPOINTS[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / stepMeters));
    for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
      const t = step / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (samples.length > 0) {
        const prev = samples[samples.length - 1]!;
        distance += Math.hypot(x - prev.x, z - prev.z);
      }
      samples.push({
        x,
        z,
        y: a.y + (b.y - a.y) * t,
        distance,
        dx: (b.x - a.x) / length,
        dz: (b.z - a.z) / length,
      });
    }
  }
  return samples;
}

/** Closest route point: distance to centreline + profile elevation. */
export function routeProfileAt(x: number, z: number): { distanceMeters: number; y: number } {
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestY = ROUTE_LEVEL_Y;
  for (let i = 1; i < ROUTE_WAYPOINTS.length; i++) {
    const a = ROUTE_WAYPOINTS[i - 1]!;
    const b = ROUTE_WAYPOINTS[i]!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lengthSq = abx * abx + abz * abz;
    const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * abx + (z - a.z) * abz) / lengthSq));
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestY = a.y + (b.y - a.y) * t;
    }
  }
  return { distanceMeters: bestDistance, y: bestY };
}

/** 1 inside the corridor, smoothstep to 0 across the blend band. */
export function routeCorridorFactor(x: number, z: number): number {
  const { distanceMeters } = routeProfileAt(x, z);
  if (distanceMeters <= ROUTE_HALF_WIDTH_METERS) return 1;
  if (distanceMeters >= ROUTE_HALF_WIDTH_METERS + ROUTE_BLEND_METERS) return 0;
  const t = 1 - (distanceMeters - ROUTE_HALF_WIDTH_METERS) / ROUTE_BLEND_METERS;
  return t * t * (3 - 2 * t);
}

/** Terrain/ground elevation with the route corridor applied. */
export function routeFlattenedElevation(x: number, z: number, terrainY: number): number {
  const factor = routeCorridorFactor(x, z);
  if (factor === 0) return terrainY;
  const { y } = routeProfileAt(x, z);
  return terrainY + (y - terrainY) * factor;
}

/**
 * T1/T4 route QA: max |slope| between consecutive centreline samples.
 * A traversable urban route stays under ~8% (bridge approach ramps).
 */
export function routeMaxSlope(stepMeters = 10): number {
  const samples = sampleRoute(stepMeters);
  let max = 0;
  for (let i = 1; i < samples.length; i++) {
    const run = samples[i]!.distance - samples[i - 1]!.distance;
    if (run > 0) max = Math.max(max, Math.abs(samples[i]!.y - samples[i - 1]!.y) / run);
  }
  return max;
}

type Rgb = readonly [number, number, number];
const ASPHALT: Rgb = [0.07, 0.08, 0.1];
const PROMENADE: Rgb = [0.4, 0.22, 0.15];
const SIDEWALK: Rgb = [0.45, 0.3, 0.23];
const URBAN: Rgb = [0.32, 0.31, 0.28];
const KERB: Rgb = [0.78, 0.79, 0.8];
const MARKING: Rgb = [0.92, 0.93, 0.94];
const EMBANKMENT: Rgb = [0.34, 0.36, 0.35];
const RAILING: Rgb = [0.24, 0.34, 0.32];

/**
 * Visual completion for the Bach Dang stretch north of the detailed
 * segment (z < -1090 up to the Han junction) plus junction patches:
 * asphalt + lane dashes/arrows, west sidewalk, brick-tone promenade,
 * kerbs, embankment, railing with colliders, zebra crossings at the
 * real cross streets. South of z -1090 the detailed segment builder
 * already draws richer surfaces, so this builder stops there to
 * avoid double-drawn ribbons.
 */
export function buildRouteCompletion(scope: ResourceScope): {
  group: THREE.Group;
  colliders: readonly StaticCollider[];
  triangles: number;
} {
  const group = new THREE.Group();
  group.name = 'han-bach-dang-dragon-route';
  const colliders: StaticCollider[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  // North stretch samples (Han junction -> segment north edge).
  const samples = sampleRoute(8).filter((sample) => sample.z <= -1085 && sample.z >= -1945 && sample.x > 2330);
  // East normal of travel direction (Han->Dragon runs south, so the
  // river/promenade side is the left/east side: normal (dz, -dx)
  // points east when heading south).
  const offset = (sample: RouteSample, meters: number) => ({
    x: sample.x + sample.dz * meters,
    z: sample.z - sample.dx * meters,
  });
  const ribbon = (offsetA: number, offsetB: number, lift: number, color: Rgb) => {
    if (samples.length < 2) return;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (const sample of samples) {
      for (const off of [offsetA, offsetB]) {
        const point = offset(sample, off);
        positions.push(point.x, sample.y + lift, point.z);
        normals.push(0, 1, 0);
      }
    }
    for (let i = 1; i < samples.length; i++) {
      const base = (i - 1) * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    geometries.push(paintGeometry(geometry, color));
  };
  const quad = (
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
    c: { x: number; y: number; z: number },
    d: { x: number; y: number; z: number },
    color: Rgb
  ) => {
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
    geometries.push(paintGeometry(geometry, color));
  };

  // Road 14 m (OSM width), promenade east, sidewalk west, kerbs.
  ribbon(-7, 7, 0.22, ASPHALT);
  ribbon(7, 23.5, 0.18, PROMENADE);
  ribbon(-10.5, -7, 0.18, SIDEWALK);
  ribbon(-26, -10.5, 0.12, URBAN);
  ribbon(6.7, 7.15, 0.3, KERB);
  ribbon(-7.15, -6.7, 0.3, KERB);
  ribbon(-6.55, -6.4, 0.25, MARKING);
  ribbon(6.4, 6.55, 0.25, MARKING);
  // Dashed lane dividers + direction arrows (one-way northbound:
  // arrows point against travel direction of this sample order).
  for (const laneOffset of [-2.33, 2.33]) {
    for (let i = 2; i < samples.length - 2; i += 2) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const pa = offset(a, laneOffset - 0.09);
      const pb = offset(a, laneOffset + 0.09);
      const pc = offset(b, laneOffset + 0.09);
      const pd = offset(b, laneOffset - 0.09);
      quad(
        { ...pa, y: a.y + 0.25 },
        { ...pb, y: a.y + 0.25 },
        { ...pc, y: b.y + 0.25 },
        { ...pd, y: b.y + 0.25 },
        MARKING
      );
    }
  }
  for (let i = 6; i < samples.length - 6; i += 12) {
    const s = samples[i]!;
    // Arrow pointing north (against Han->Dragon travel): tip at -d.
    const tip = { x: s.x - s.dx * 2.2, z: s.z - s.dz * 2.2 };
    const tail = { x: s.x + s.dx * 2.2, z: s.z + s.dz * 2.2 };
    const left = offset(s, -1.1);
    const right = offset(s, 1.1);
    quad(
      { x: tail.x + (left.x - s.x) * 0.25, y: s.y + 0.26, z: tail.z + (left.z - s.z) * 0.25 },
      { x: tail.x + (right.x - s.x) * 0.25, y: s.y + 0.26, z: tail.z + (right.z - s.z) * 0.25 },
      { ...tip, y: s.y + 0.26 },
      { ...tip, y: s.y + 0.26 },
      MARKING
    );
  }
  // Embankment + railing + collider along the promenade edge.
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    const aEdge = offset(a, 23.5);
    const bEdge = offset(b, 23.5);
    const aToe = offset(a, 31);
    const bToe = offset(b, 31);
    quad(
      { ...aEdge, y: a.y + 0.18 },
      { ...bEdge, y: b.y + 0.18 },
      { ...bToe, y: 0.05 },
      { ...aToe, y: 0.05 },
      EMBANKMENT
    );
    for (const railHeight of [0.55, 1.05]) {
      const aRail = offset(a, 23.1);
      const bRail = offset(b, 23.1);
      quad(
        { ...aRail, y: a.y + 0.18 + railHeight + 0.04 },
        { ...bRail, y: b.y + 0.18 + railHeight + 0.04 },
        { ...bRail, y: b.y + 0.18 + railHeight - 0.04 },
        { ...aRail, y: a.y + 0.18 + railHeight - 0.04 },
        RAILING
      );
    }
    const aCol = offset(a, 23.1);
    const bCol = offset(b, 23.1);
    colliders.push({ kind: 'segment', ax: aCol.x, az: aCol.z, bx: bCol.x, bz: bCol.z, radius: 0.16 });
  }
  // Zebra crossings at real cross streets on the north stretch.
  for (const cross of ROUTE_CROSS_STREETS) {
    if (cross.z > -1085 || cross.z < -1945) continue;
    const nearest = samples.reduce(
      (best, sample) =>
        Math.hypot(sample.x - cross.x, sample.z - cross.z) < Math.hypot(best.x - cross.x, best.z - cross.z)
          ? sample
          : best,
      samples[0]!
    );
    for (let off = -6; off <= 6; off += 1.6) {
      const a = offset(nearest, off);
      const b = offset(nearest, off + 0.8);
      const along = { x: nearest.dx * 1.7, z: nearest.dz * 1.7 };
      quad(
        { x: a.x - along.x, y: nearest.y + 0.26, z: a.z - along.z },
        { x: b.x - along.x, y: nearest.y + 0.26, z: b.z - along.z },
        { x: b.x + along.x, y: nearest.y + 0.26, z: b.z + along.z },
        { x: a.x + along.x, y: nearest.y + 0.26, z: a.z + along.z },
        MARKING
      );
    }
  }

  // Junction asphalt patches extending west along each cross street
  // (Le Duan/Tran Phu underpass area simplified as at-grade patch,
  // documented: real underpass is below the Han approach).
  for (const cross of ROUTE_CROSS_STREETS) {
    if (cross.z > -1085 || cross.z < -1945) continue;
    quad(
      { x: cross.x - 42, y: ROUTE_LEVEL_Y + 0.2, z: cross.z - 7 },
      { x: cross.x + 8, y: ROUTE_LEVEL_Y + 0.2, z: cross.z - 7 },
      { x: cross.x + 8, y: ROUTE_LEVEL_Y + 0.2, z: cross.z + 7 },
      { x: cross.x - 42, y: ROUTE_LEVEL_Y + 0.2, z: cross.z + 7 },
      ASPHALT
    );
  }

  // Promenade life & iconic north Bach Dang landmarks (centralized world-assets):
  // arching tropical palms, waterfront lamps, benches, cafe terraces, naturally
  // proportioned pedestrians, Cầu Chữ T, Chợ Hàn, and Thư viện Đà Nẵng (46 Bạch Đằng).
  {
    const boxAt = (x: number, y: number, z: number, w: number, h: number, d: number, color: Rgb, rotY = 0) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      geometry.rotateY(rotY);
      geometry.translate(x, y, z);
      geometries.push(paintGeometry(geometry, color));
    };
    const shirts: readonly Rgb[] = [
      [0.94, 0.96, 0.98],
      [0.23, 0.51, 0.96],
      [0.88, 0.48, 0.37],
      [0.24, 0.35, 0.5],
      [0.51, 0.7, 0.6],
    ];
    let lifeIndex = 0;
    for (let i = 8; i < samples.length - 8; i += 14) {
      const sample = samples[i]!;
      const palm = offset(sample, 19.4);
      appendTropicalPalm(geometries, palm.x, sample.y + 0.18, palm.z, lifeIndex);
      colliders.push({ kind: 'circle', x: palm.x, z: palm.z, radius: 0.45 });

      const bench = offset(sample, 17.6);
      boxAt(bench.x, sample.y + 0.62, bench.z, 0.55, 0.12, 1.9, [0.45, 0.3, 0.18]);
      boxAt(bench.x - 0.3, sample.y + 0.9, bench.z, 0.1, 0.5, 1.9, [0.45, 0.3, 0.18]);
      colliders.push({ kind: 'segment', ax: bench.x, az: bench.z - 0.8, bx: bench.x, bz: bench.z + 0.8, radius: 0.38 });

      // Waterfront streetlamp along the promenade edge
      const lamp = offset(sample, 21.8);
      const pole = new THREE.CylinderGeometry(0.08, 0.11, 5.4, 6);
      pole.translate(lamp.x, sample.y + 2.88, lamp.z);
      geometries.push(paintGeometry(pole, [0.24, 0.32, 0.36]));
      boxAt(lamp.x - 0.5, sample.y + 5.65, lamp.z, 1.1, 0.16, 0.32, [0.96, 0.9, 0.7]);

      if (lifeIndex % 2 === 0) {
        const cafe = offset(samples[Math.min(samples.length - 1, i + 6)]!, 15.8);
        const cafeY = samples[Math.min(samples.length - 1, i + 6)]!.y + 0.18;
        boxAt(cafe.x, cafeY + 0.72, cafe.z, 1.15, 0.09, 1.15, [0.94, 0.94, 0.92]);
        boxAt(cafe.x, cafeY + 0.36, cafe.z, 0.12, 0.72, 0.12, [0.25, 0.28, 0.32]);
        for (const [cx, cz] of [
          [-1.05, 0],
          [1.05, 0],
          [0, -1.05],
          [0, 1.05],
        ] as const) {
          boxAt(cafe.x + cx, cafeY + 0.48, cafe.z + cz, 0.52, 0.1, 0.52, [0.25, 0.28, 0.32]);
        }
        const umbrella = new THREE.ConeGeometry(1.8, 0.62, 10);
        umbrella.translate(cafe.x, cafeY + 2.6, cafe.z);
        geometries.push(paintGeometry(umbrella, shirts[lifeIndex % shirts.length]!));
        colliders.push({ kind: 'circle', x: cafe.x, z: cafe.z, radius: 1.35 });
        appendStaticPedestrian(
          geometries,
          cafe.x + 1.6,
          cafeY,
          cafe.z + 0.7,
          Math.PI,
          shirts[(lifeIndex + 1) % shirts.length]!
        );
        colliders.push({ kind: 'circle', x: cafe.x + 1.6, z: cafe.z + 0.7, radius: 0.34 });
      }
      const walker = offset(sample, 13.9);
      appendStaticPedestrian(geometries, walker.x, sample.y + 0.18, walker.z, 0, shirts[lifeIndex % shirts.length]!);
      colliders.push({ kind: 'circle', x: walker.x, z: walker.z, radius: 0.34 });
      const watcher = offset(sample, 21.2);
      appendStaticPedestrian(
        geometries,
        watcher.x,
        sample.y + 0.18,
        watcher.z,
        Math.PI / 2,
        shirts[(lifeIndex + 2) % shirts.length]!
      );
      colliders.push({ kind: 'circle', x: watcher.x, z: watcher.z, radius: 0.34 });
      lifeIndex++;
    }

    // Real-world north Bach Dang architectural landmarks (Cầu Chữ T, Chợ Hàn, Thư viện Đà Nẵng).
    appendBachDangNorthLandmarks(geometries, ROUTE_LEVEL_Y);
  }

  let triangles = 0;
  if (geometries.length > 0) {
    const merged = scope.own(mergeGeometries(geometries));
    for (const geometry of geometries) geometry.dispose();
    triangles = (merged.index?.count ?? merged.attributes.position!.count) / 3;
    const material = scope.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = 'route-north-surfaces';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, colliders, triangles };
}
