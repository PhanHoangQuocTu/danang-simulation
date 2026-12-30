import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import { bridgeDeckProfile, DRAGON_BRIDGE_SPEC, HAN_BRIDGE_SPEC } from '@/engine/gis/bridge';
import type { GisRoad } from '@/engine/gis/type';
import { bachDangCentreline, bachDangFlattenedElevation, HAN_RIVER_WATER } from './bach-dang';
import { BACH_DANG_TUNNEL } from './nga6';
import { bachDangWalkingStreet, opposingLightAt, trafficLightAt } from './traffic-lights';
import { hanSwingStateAt } from './han-bridge';
import {
  routeLength,
  sampleRoute,
  stepTraffic,
  TRAFFIC_CRUISE_MS,
  type TrafficRoute,
  type TrafficVehicle,
  type TrafficKind as TrafficVehicleKind,
} from './traffic-model';

/**
 * Moving ambient traffic (2026-12-29 owner request: vehicles must
 * operate normally, not stand frozen). Routes follow real OSM
 * centrelines: Bach Dang one-way northbound, Dragon Bridge both
 * directions on its deck profile, Han River Bridge both directions,
 * Tran Hung Dao east bank southbound. Vehicles are instanced
 * (bodies per kind + one wheel set + head/tail light sets), follow
 * with a speed-scaled gap (traffic-model.ts), wheels rotate with
 * distance travelled, motorbikes lean slightly. Parked vehicles in
 * the segment (motorbike rows) stay parked and separate.
 *
 * Honesty: vehicle shapes/colours/counts are stylised ambient life,
 * speeds are plausible urban ranges, routes/lanes follow the OSM
 * centrelines with documented lane offsets. Loop wrap at route ends
 * can pop at the segment edges (360 m segment); routes are long
 * enough that this is at the frame edge from the entry viewpoint.
 */
export interface TrafficSystem {
  readonly group: THREE.Group;
  readonly vehicleCount: number;
  readonly countsByKind: Readonly<Record<TrafficVehicleKind, number>>;
  readonly routeIds: readonly string[];
  readonly drawCalls: number;
  /** Advance traffic; nightFactor 0..1 drives head/tail light glow. */
  update(
    dt: number,
    nightFactor: number,
    dragonBridgeClosed?: boolean,
    env?: {
      fractionalHours: number;
      dayOfWeek: number;
      lightOverride?: 'red' | 'green' | null;
      swingOverride?: string | null;
      swingFraction?: number | null;
    }
  ): void;
  /** Current vehicle world positions (rider collision / QA). */
  positions(): readonly { x: number; z: number; radius: number }[];
}

type ElevationSampler = (x: number, z: number) => number | null;

const KIND_LENGTH: Record<TrafficVehicleKind, number> = { motorbike: 2.0, car: 4.4, bus: 10.5, truck: 7.5 };
const KIND_RADIUS: Record<TrafficVehicleKind, number> = { motorbike: 0.7, car: 1.6, bus: 3.4, truck: 2.6 };
const PALETTE = [0xf5f5f5, 0xc62828, 0x1565c0, 0x37474f, 0xf9a825, 0x6a1b9a, 0x00838f, 0xef6c00, 0x2e7d32, 0x90a4ae];

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: THREE.ColorRepresentation
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  geometry.translate(x, y, z);
  const c = new THREE.Color(color);
  const count = geometry.attributes.position!.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function mergeBoxes(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Minimal merge for non-indexed box soup with position/normal/color.
  const nonIndexed = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  let total = 0;
  for (const part of nonIndexed) total += part.attributes.position!.count;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  let offset = 0;
  for (const part of nonIndexed) {
    position.set(part.attributes.position!.array as Float32Array, offset * 3);
    normal.set(part.attributes.normal!.array as Float32Array, offset * 3);
    color.set(part.attributes.color!.array as Float32Array, offset * 3);
    offset += part.attributes.position!.count;
    part.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return geometry;
}

/** Vehicle body along +X (front +X), ground at y=0. White body takes instance colour. */
function bodyGeometry(kind: TrafficVehicleKind): THREE.BufferGeometry {
  const white = 0xffffff;
  const glass = 0x2c3e50;
  const dark = 0x1a1a1c;
  switch (kind) {
    case 'motorbike':
      return mergeBoxes([
        box(1.7, 0.32, 0.34, 0, 0.55, 0, white),
        box(0.55, 0.5, 0.3, 0.55, 0.85, 0, white),
        box(0.7, 0.16, 0.36, -0.35, 0.82, 0, dark),
        // Rider torso + helmet (stylised, dark jacket).
        box(0.34, 0.62, 0.4, -0.15, 1.2, 0, 0x37474f),
        box(0.3, 0.3, 0.3, -0.08, 1.68, 0, 0xf9a825),
        // Front fork + leg shield so wheels attach to the body.
        box(0.12, 0.75, 0.12, 0.68, 0.55, 0, dark),
        box(0.12, 0.6, 0.12, -0.68, 0.5, 0, dark),
      ]);
    case 'car':
      // Glasshouse with roof panel + A/B/C pillars over the glass so
      // windows read as windows, not a solid dark block.
      return mergeBoxes([
        box(4.4, 0.62, 1.8, 0, 0.55, 0, white),
        box(2.3, 0.58, 1.64, -0.2, 1.12, 0, glass),
        box(2.44, 0.1, 1.72, -0.2, 1.45, 0, white),
        box(0.14, 0.6, 1.68, 0.92, 1.12, 0, white),
        box(0.14, 0.6, 1.68, -0.2, 1.12, 0, white),
        box(0.14, 0.6, 1.68, -1.32, 1.12, 0, white),
        box(4.46, 0.18, 1.84, 0, 0.3, 0, dark),
      ]);
    case 'bus': {
      // Window band with white mullions + skirt stripe + door outline.
      const parts = [
        box(10.5, 2.7, 2.5, 0, 1.75, 0, white),
        box(10.54, 0.9, 2.54, 0, 2.2, 0, glass),
        box(10.54, 0.34, 2.54, 0, 0.62, 0, 0x1565c0),
      ];
      for (let i = 0; i < 7; i++) parts.push(box(0.16, 0.94, 2.58, -4.5 + i * 1.5, 2.2, 0, white));
      return mergeBoxes(parts);
    }
    case 'truck':
      return mergeBoxes([
        box(1.9, 1.9, 2.3, 2.6, 1.45, 0, white),
        box(0.2, 0.8, 2.1, 3.5, 1.9, 0, glass),
        box(1.7, 0.75, 2.34, 2.55, 1.95, 0, glass),
        box(5.2, 2.4, 2.45, -0.9, 1.7, 0, 0xeceff1),
        box(5.24, 0.3, 2.49, -0.9, 0.62, 0, 0x90a4ae),
      ]);
  }
}

const WHEEL_OFFSETS: Record<TrafficVehicleKind, readonly (readonly [number, number])[]> = {
  motorbike: [
    [0.72, 0],
    [-0.72, 0],
  ],
  car: [
    [1.45, 0.82],
    [1.45, -0.82],
    [-1.45, 0.82],
    [-1.45, -0.82],
  ],
  bus: [
    [3.6, 1.1],
    [3.6, -1.1],
    [-3.6, 1.1],
    [-3.6, -1.1],
  ],
  truck: [
    [2.6, 1.05],
    [2.6, -1.05],
    [-2.2, 1.05],
    [-2.2, -1.05],
  ],
};
const WHEEL_RADIUS: Record<TrafficVehicleKind, number> = { motorbike: 0.31, car: 0.33, bus: 0.46, truck: 0.46 };

function bridgeRoute(
  id: string,
  roads: readonly GisRoad[],
  name: string,
  sampleElevation: ElevationSampler,
  targetDeckY?: number
): TrafficRoute | null {
  const runs = roads.filter((road) => road.bridge && road.name === name);
  if (runs.length === 0) return null;
  // Dragon Bridge has two parallel carriageway runs: merging their
  // points sorted by x made the route weave across the median and
  // sidewalks (cars clipping the dragon, owner QA 2026-12-30). Use
  // the longest single run (the south/eastbound carriageway, same
  // run the structure sits on); westbound traffic is lane-offset
  // across the median onto the north carriageway. Han River Bridge
  // is three collinear segments, so merging sorted by x is correct.
  const runLengthOf = (road: GisRoad) =>
    road.points.reduce(
      (sum, point, index) =>
        index === 0 ? sum : sum + Math.hypot(point.x - road.points[index - 1]!.x, point.z - road.points[index - 1]!.z),
      0
    );
  const sourceRuns = name === 'Cầu Rồng' ? [[...runs].sort((a, b) => runLengthOf(b) - runLengthOf(a))[0]!] : runs;
  const points = sourceRuns
    .flatMap((road) => road.points)
    .sort((a, b) => a.x - b.x)
    .filter(
      (point, index, all) => index === 0 || Math.hypot(point.x - all[index - 1]!.x, point.z - all[index - 1]!.z) > 6
    );
  if (points.length < 2) return null;
  const syntheticRoad: GisRoad = { ...runs[0]!, points };
  const profile = bridgeDeckProfile(
    syntheticRoad,
    1,
    (x, z) => sampleElevation(x, z) ?? 0,
    targetDeckY !== undefined
      ? {
          targetDeckYMeters: targetDeckY,
          flatDeck: true,
          // Dragon Bridge west end stays elevated over Bach Dang.
          startDeckYMeters: name === 'Cầu Rồng' ? 11.68 : undefined,
        }
      : {}
  );
  if (profile === null) return null;
  return {
    id,
    loop: true,
    points: profile.points.map((point) => ({ x: point.x, z: point.z, y: point.deckY + 0.06 })),
  };
}

export function buildTrafficSystem(
  scope: ResourceScope,
  roads: readonly GisRoad[],
  sampleElevation: ElevationSampler
): TrafficSystem | null {
  const routes: TrafficRoute[] = [];
  const centreline = bachDangCentreline(roads);
  if (centreline.length >= 2) {
    routes.push({
      id: 'bach-dang-northbound',
      loop: true,
      points: centreline.map((sample) => ({
        x: sample.x,
        z: sample.z,
        y: bachDangFlattenedElevation(sample.x, sample.z, sampleElevation(sample.x, sample.z) ?? 4.9) + 0.24,
      })),
    });
  }
  const dragon = bridgeRoute(
    'dragon-bridge-eastbound',
    roads,
    'Cầu Rồng',
    sampleElevation,
    HAN_RIVER_WATER.levelMeters + DRAGON_BRIDGE_SPEC.deckHeightAboveWaterMeters
  );
  if (dragon) {
    routes.push(dragon);
    routes.push({ id: 'dragon-bridge-westbound', loop: true, points: [...dragon.points].reverse() });
  }
  const han = bridgeRoute(
    'han-bridge-eastbound',
    roads,
    'Cầu Sông Hàn',
    sampleElevation,
    HAN_RIVER_WATER.levelMeters + 11
  );
  if (han) {
    routes.push(han);
    routes.push({ id: 'han-bridge-westbound', loop: true, points: [...han.points].reverse() });
  }
  // East bank Tran Hung Dao: collect points in the riverfront band,
  // sort north->south for the southbound carriageway.
  const eastPoints = roads
    .filter((road) => road.name === 'Đường Trần Hưng Đạo' && !road.bridge)
    .flatMap((road) => road.points)
    .filter((point) => point.x > 2820 && point.x < 3050 && point.z > -1500 && point.z < -150)
    .sort((a, b) => a.z - b.z)
    .filter(
      (point, index, all) => index === 0 || Math.hypot(point.x - all[index - 1]!.x, point.z - all[index - 1]!.z) > 10
    );
  if (eastPoints.length >= 4) {
    routes.push({
      id: 'tran-hung-dao-southbound',
      loop: true,
      points: eastPoints.map((point) => ({
        x: point.x,
        z: point.z,
        y: (sampleElevation(point.x, point.z) ?? 4.5) + 0.24,
      })),
    });
  }
  if (routes.length === 0) return null;
  const routesById = new Map(routes.map((route) => [route.id, route]));
  // Open (non-closing) length of a route. Routes are marked loop so
  // follow-gap maths wraps, but the closing segment (end back to
  // start) must never be driven: it sent eastbound cars back west
  // through the median / southbound down the one-way street.
  // Vehicles wrap to the start instead (pop at the far edge).
  const openLength = (route: TrafficRoute): number => {
    let total = 0;
    for (let i = 1; i < route.points.length; i++) {
      total += Math.hypot(route.points[i]!.x - route.points[i - 1]!.x, route.points[i]!.z - route.points[i - 1]!.z);
    }
    return total;
  };
  const openLengths = new Map(routes.map((route) => [route.id, openLength(route)]));

  // Deterministic spawn plan (no Math.random: reproducible QA frames).
  let vehicles: TrafficVehicle[] = [];
  let sequence = 0;
  const spawn = (
    routeId: string,
    kind: TrafficVehicleKind,
    laneOffsetMeters: number,
    distanceMeters: number,
    direction: 1 | -1
  ) => {
    const range = TRAFFIC_CRUISE_MS[kind];
    const cruise = range.min + (((sequence * 37) % 100) / 100) * (range.max - range.min);
    vehicles.push({
      id: `traffic-${sequence}`,
      kind,
      routeId,
      laneOffsetMeters,
      distanceMeters,
      speedMs: cruise * 0.85,
      cruiseSpeedMs: cruise,
      lengthMeters: KIND_LENGTH[kind],
    });
    void direction;
    sequence++;
  };
  // Bach Dang one-way northbound: 3 lanes (motorbike-heavy, Vietnam).
  if (routesById.has('bach-dang-northbound')) {
    const lanes: readonly (readonly [number, TrafficVehicleKind, number])[] = [
      [-3.6, 'motorbike', 7],
      [0.2, 'car', 5],
      [3.8, 'motorbike', 6],
    ];
    for (const [lane, kind, count] of lanes) {
      for (let i = 0; i < count; i++) spawn('bach-dang-northbound', kind, lane, 18 + i * (340 / count) + lane * 3, 1);
    }
    spawn('bach-dang-northbound', 'bus', 0.2, 150, 1);
    spawn('bach-dang-northbound', 'truck', 0.2, 300, 1);
  }
  // Bridges both directions (right-hand traffic lane offsets,
  // positive = right of travel). Dragon: the route centreline is
  // the south carriageway, so eastbound sits +1.8 m right (its
  // right lane, clear of the outer sidewalk at +4.2 m) and
  // westbound +16.2 m right = across the 6 m median onto the north
  // carriageway's right lane. The old +4.5 m put eastbound cars on
  // the pink sidewalk and westbound cars in the median/dragon.
  // Han is one 12.9 m carriageway: +2.3 m right each way.
  for (const [base, perDirection, eastOffset, westOffset] of [
    ['dragon-bridge', 6, 1.8, 16.2],
    ['han-bridge', 4, 2.3, 2.3],
  ] as const) {
    for (const suffix of ['eastbound', 'westbound'] as const) {
      const laneOffset = suffix === 'eastbound' ? eastOffset : westOffset;
      const routeId = `${base}-${suffix}`;
      if (!routesById.has(routeId)) continue;
      for (let i = 0; i < perDirection; i++) {
        const kind: TrafficVehicleKind = i % 3 === 0 ? 'motorbike' : 'car';
        spawn(routeId, kind, laneOffset, 40 + i * 95 + (suffix === 'eastbound' ? 0 : 47), 1);
      }
      // No bus on the narrow 12.9 m Han deck spawn plan mid-span;
      // Dragon Bridge keeps its bus.
      if (base === 'dragon-bridge') spawn(routeId, 'bus', laneOffset, 320 + (suffix === 'eastbound' ? 0 : 160), 1);
    }
  }
  if (routesById.has('tran-hung-dao-southbound')) {
    for (let i = 0; i < 6; i++) {
      spawn('tran-hung-dao-southbound', i % 2 === 0 ? 'motorbike' : 'car', i % 2 === 0 ? -3 : 0.5, 30 + i * 150, 1);
    }
  }

  const group = new THREE.Group();
  group.name = 'danang-traffic';
  const bodyMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 })
  );
  const kinds: TrafficVehicleKind[] = ['motorbike', 'car', 'bus', 'truck'];
  const bodyMeshes = new Map<TrafficVehicleKind, THREE.InstancedMesh>();
  const kindIndex = new Map<string, number>();
  let drawCalls = 0;
  for (const kind of kinds) {
    const count = vehicles.filter((vehicle) => vehicle.kind === kind).length;
    if (count === 0) continue;
    const geometry = scope.own(bodyGeometry(kind));
    const mesh = scope.own(new THREE.InstancedMesh(geometry, bodyMaterial, count));
    mesh.castShadow = true;
    mesh.name = `traffic-${kind}`;
    mesh.frustumCulled = false;
    let index = 0;
    vehicles.forEach((vehicle, vehicleIndex) => {
      if (vehicle.kind !== kind) return;
      kindIndex.set(vehicle.id, index);
      mesh.setColorAt(index, new THREE.Color(PALETTE[vehicleIndex % PALETTE.length]));
      index++;
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    bodyMeshes.set(kind, mesh);
    group.add(mesh);
    drawCalls++;
  }
  const wheelCount = vehicles.reduce((sum, vehicle) => sum + WHEEL_OFFSETS[vehicle.kind].length, 0);
  const wheelGeometry = scope.own(new THREE.CylinderGeometry(1, 1, 0.22, 12));
  wheelGeometry.rotateX(Math.PI / 2);
  const wheelMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9 }));
  const wheels = scope.own(new THREE.InstancedMesh(wheelGeometry, wheelMaterial, Math.max(1, wheelCount)));
  wheels.frustumCulled = false;
  wheels.name = 'traffic-wheels';
  group.add(wheels);
  drawCalls++;

  const headGeometry = scope.own(new THREE.BoxGeometry(0.14, 0.18, 0.34));
  const headMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.15, roughness: 0.3 })
  );
  const headlights = scope.own(new THREE.InstancedMesh(headGeometry, headMaterial, Math.max(1, vehicles.length * 2)));
  headlights.frustumCulled = false;
  headlights.name = 'traffic-headlights';
  group.add(headlights);
  drawCalls++;
  const tailMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xdc2626, emissiveIntensity: 0.2, roughness: 0.3 })
  );
  const taillights = scope.own(new THREE.InstancedMesh(headGeometry, tailMaterial, Math.max(1, vehicles.length * 2)));
  // Hubcaps riding each wheel + night headlight cones.
  const hubGeometry = scope.own(new THREE.CylinderGeometry(0.45, 0.45, 0.26, 12));
  hubGeometry.rotateX(Math.PI / 2);
  const hubMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0xb8bec6, roughness: 0.35, metalness: 0.7 }));
  const hubs = scope.own(new THREE.InstancedMesh(hubGeometry, hubMaterial, Math.max(1, wheelCount)));
  hubs.frustumCulled = false;
  hubs.name = 'traffic-hubcaps';
  group.add(hubs);
  drawCalls++;
  const coneGeometry = scope.own(new THREE.ConeGeometry(0.85, 5.5, 14, 1, true));
  coneGeometry.rotateZ(Math.PI / 2);
  coneGeometry.translate(2.75, 0, 0);
  const coneMaterial = scope.own(
    new THREE.MeshBasicMaterial({
      color: 0xffe9a8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const headCones = scope.own(new THREE.InstancedMesh(coneGeometry, coneMaterial, Math.max(1, vehicles.length)));
  headCones.frustumCulled = false;
  headCones.name = 'traffic-headlight-cones';
  group.add(headCones);
  drawCalls++;
  taillights.frustumCulled = false;
  taillights.name = 'traffic-taillights';
  group.add(taillights);
  drawCalls++;

  const dummy = new THREE.Object3D();
  const wheelSpin = new Map<string, number>();
  const currentPositions: { x: number; z: number; radius: number }[] = vehicles.map(() => ({ x: 0, z: 0, radius: 1 }));

  const place = () => {
    let wheelIndex = 0;
    vehicles.forEach((vehicle, vehicleIndex) => {
      const route = routesById.get(vehicle.routeId)!;
      const sample = sampleRoute(route, vehicle.distanceMeters, vehicle.laneOffsetMeters);
      const dirX = Math.sin(sample.headingRad);
      const dirZ = Math.cos(sample.headingRad);
      const rightX = -dirZ;
      const rightZ = dirX;
      const x = sample.x;
      const z = sample.z;
      const heading = sample.headingRad;
      currentPositions[vehicleIndex] = { x, z, radius: KIND_RADIUS[vehicle.kind] };
      const lean = vehicle.kind === 'motorbike' ? Math.sin(vehicle.distanceMeters * 0.01) * 0.04 : 0;
      dummy.position.set(x, sample.y, z);
      dummy.rotation.set(0, heading - Math.PI / 2, lean, 'YXZ');
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const mesh = bodyMeshes.get(vehicle.kind)!;
      mesh.setMatrixAt(kindIndex.get(vehicle.id)!, dummy.matrix);
      // Twin head/tail lamps attached at the body ends (a single
      // centred bar floated across the grille), plus a night cone.
      const half = vehicle.lengthMeters / 2;
      const lampSpread = { motorbike: 0, car: 0.62, bus: 0.85, truck: 0.85 }[vehicle.kind];
      dummy.rotation.set(0, heading - Math.PI / 2, 0, 'YXZ');
      for (const side of [-1, 1]) {
        dummy.position.set(
          x + dirX * (half + 0.02) + rightX * side * lampSpread,
          sample.y + 0.62,
          z + dirZ * (half + 0.02) + rightZ * side * lampSpread
        );
        dummy.updateMatrix();
        headlights.setMatrixAt(vehicleIndex * 2 + (side + 1) / 2, dummy.matrix);
        dummy.position.set(
          x - dirX * (half + 0.02) + rightX * side * lampSpread,
          sample.y + 0.68,
          z - dirZ * (half + 0.02) + rightZ * side * lampSpread
        );
        dummy.updateMatrix();
        taillights.setMatrixAt(vehicleIndex * 2 + (side + 1) / 2, dummy.matrix);
      }
      dummy.position.set(x + dirX * half, sample.y + 0.62, z + dirZ * half);
      dummy.updateMatrix();
      headCones.setMatrixAt(vehicleIndex, dummy.matrix);
      // Wheels: local +X forward, spin about local Z axle.
      const spin = wheelSpin.get(vehicle.id) ?? 0;
      for (const [localX, localZ] of WHEEL_OFFSETS[vehicle.kind]) {
        const wx = x + dirX * localX + rightX * localZ;
        const wz = z + dirZ * localX + rightZ * localZ;
        dummy.position.set(wx, sample.y + WHEEL_RADIUS[vehicle.kind], wz);
        dummy.rotation.set(0, heading - Math.PI / 2, -spin, 'YZX');
        const r = WHEEL_RADIUS[vehicle.kind];
        dummy.scale.set(r, r, vehicle.kind === 'motorbike' ? 0.5 : 1);
        dummy.updateMatrix();
        wheels.setMatrixAt(wheelIndex, dummy.matrix);
        hubs.setMatrixAt(wheelIndex, dummy.matrix);
        wheelIndex++;
      }
      dummy.scale.set(1, 1, 1);
    });
    for (const mesh of bodyMeshes.values()) mesh.instanceMatrix.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true;
    hubs.instanceMatrix.needsUpdate = true;
    headlights.instanceMatrix.needsUpdate = true;
    taillights.instanceMatrix.needsUpdate = true;
    headCones.instanceMatrix.needsUpdate = true;
  };
  place();

  // ---- Bach Dang x Nguyen Van Linh junction (west foot of Dragon
  // Bridge, at-grade; grade separation only proposed for 2028):
  // asphalt patch, zebra crossings, stop lines, lane-direction
  // arrows, traffic-light poles with countdown. Bach Dang traffic
  // stops at the red stop line via traffic-model stop lines.
  const junctionSample = centreline.reduce(
    (best, sample) => (Math.abs(sample.z + 752) < Math.abs(best.z + 752) ? sample : best),
    centreline[0] ?? { x: 2346, z: -752, dx: 0, dz: -1, distance: 0 }
  );
  const junction = { x: junctionSample.x, z: junctionSample.z, distance: junctionSample.distance };
  const groundAt = (x: number, z: number) => bachDangFlattenedElevation(x, z, sampleElevation(x, z) ?? 4.9) + 0.26;
  const junctionY = groundAt(junction.x, junction.z);
  const markingMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 }));
  const asphaltMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.95 }));
  const poleMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x3f454d, roughness: 0.6, metalness: 0.4 }));
  const flat = (w: number, d: number, x: number, z: number, mat: THREE.Material, y = junctionY + 0.03) => {
    // Never paint junction asphalt/zebra/stop lines inside the
    // 3-lane Bach Dang underpass bore (owner QA reject 2026-12-30:
    // zebra stripes appeared in the middle of the tunnel).
    const t = BACH_DANG_TUNNEL;
    const inBore =
      x + w / 2 > t.centreX - t.halfWidthMeters - 1 &&
      x - w / 2 < t.centreX + t.halfWidthMeters + 1 &&
      z + d / 2 > t.northZ &&
      z - d / 2 < t.southZ;
    if (inBore) {
      if (w <= 20) return null;
      // Large asphalt patch: clip to west of the bore.
      const westEdge = t.centreX - t.halfWidthMeters - 1;
      const clippedW = westEdge - (x - w / 2);
      if (clippedW <= 0) return null;
      const clippedX = x - w / 2 + clippedW / 2;
      const m = new THREE.Mesh(scope.own(new THREE.BoxGeometry(clippedW, 0.04, d)), mat);
      m.position.set(clippedX, y, z);
      m.receiveShadow = true;
      group.add(m);
      return m;
    }
    const m = new THREE.Mesh(scope.own(new THREE.BoxGeometry(w, 0.04, d)), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  flat(76, 36, junction.x + 4, junction.z, asphaltMat, junctionY);
  // Zebra crossings on all four sides.
  for (let i = -4; i <= 4; i++) {
    flat(0.7, 3.4, junction.x + i * 1.7, junction.z + 15.5, markingMat); // south (Bach Dang approach)
    flat(0.7, 3.4, junction.x + i * 1.7, junction.z - 15.5, markingMat); // north
    flat(3.4, 0.7, junction.x - 17.5, junction.z + i * 1.7, markingMat); // west (Nguyen Van Linh)
    flat(3.4, 0.7, junction.x + 24.5, junction.z + i * 1.7, markingMat); // east (bridge approach)
  }
  // Stop lines.
  flat(11, 0.55, junction.x, junction.z + 18.5, markingMat);
  flat(11, 0.55, junction.x, junction.z - 18.5, markingMat);
  flat(0.55, 9, junction.x - 20.5, junction.z + 4.5, markingMat);
  flat(0.55, 9, junction.x + 27.5, junction.z - 4.5, markingMat);
  // Lane-direction arrows: Bach Dang one-way northbound (heading
  // -Z), Nguyen Van Linh two-way (eastbound south half, westbound
  // north half), plus arrows sampled along every traffic route so
  // two-way bridge lanes read clearly.
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(-0.45, -1.6);
  arrowShape.lineTo(0.45, -1.6);
  arrowShape.lineTo(0.45, 0.4);
  arrowShape.lineTo(1.15, 0.4);
  arrowShape.lineTo(0, 1.9);
  arrowShape.lineTo(-1.15, 0.4);
  arrowShape.lineTo(-0.45, 0.4);
  arrowShape.closePath();
  const arrowGeo = scope.own(new THREE.ShapeGeometry(arrowShape));
  arrowGeo.rotateX(-Math.PI / 2);
  const addArrow = (x: number, z: number, headingRad: number, y: number) => {
    const m = new THREE.Mesh(arrowGeo, markingMat);
    m.position.set(x, y + 0.04, z);
    m.rotation.y = headingRad + Math.PI;
    group.add(m);
  };
  for (const laneX of [-3.6, 0.2, 3.8]) {
    for (const dz of [34, 64, 120, 190]) {
      addArrow(junction.x + laneX, junction.z + dz, Math.PI, groundAt(junction.x + laneX, junction.z + dz));
    }
  }
  for (const dx of [-34, -58]) addArrow(junction.x + dx, junction.z + 4.5, Math.PI / 2, junctionY);
  for (const dx of [44, 70]) addArrow(junction.x + dx, junction.z - 4.5, -Math.PI / 2, junctionY);
  for (const route of routes) {
    if (route.id === 'bach-dang-northbound') continue;
    const length = openLengths.get(route.id) ?? routeLength(route);
    let arrowOffset = 1.8;
    if (route.id.startsWith('han-bridge')) arrowOffset = 2.3;
    else if (route.id.endsWith('westbound')) arrowOffset = 16.2;
    for (let d = 60; d < length - 30; d += 110) {
      const sample = sampleRoute(route, d, arrowOffset);
      addArrow(sample.x, sample.z, sample.headingRad, sample.y + 0.05);
    }
  }
  // Traffic-light poles at four corners; NS and EW signal groups.
  interface SignalHead {
    readonly lamps: Record<'red' | 'yellow' | 'green', THREE.MeshStandardMaterial>;
    readonly countdown: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; last: number };
  }
  const signalHeads: { ns: SignalHead[]; ew: SignalHead[] } = { ns: [], ew: [] };
  const buildSignal = (x: number, z: number, facingRad: number, groupKey: 'ns' | 'ew') => {
    const pole = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.09, 0.11, 5.6, 8)), poleMat);
    pole.position.set(x, junctionY + 2.8, z);
    pole.castShadow = true;
    group.add(pole);
    const head = new THREE.Mesh(scope.own(new THREE.BoxGeometry(0.42, 1.15, 0.3)), poleMat);
    head.position.set(x, junctionY + 5.1, z);
    head.rotation.y = facingRad;
    group.add(head);
    const lamps = {} as SignalHead['lamps'];
    const lampColors = { red: 0xef4444, yellow: 0xfacc15, green: 0x22c55e } as const;
    (Object.keys(lampColors) as (keyof typeof lampColors)[]).forEach((key, index) => {
      const mat = scope.own(
        new THREE.MeshStandardMaterial({
          color: 0x1f2937,
          emissive: lampColors[key],
          emissiveIntensity: 0.05,
          roughness: 0.4,
        })
      );
      lamps[key] = mat;
      const lamp = new THREE.Mesh(scope.own(new THREE.SphereGeometry(0.14, 12, 10)), mat);
      lamp.position.set(
        x + Math.sin(facingRad) * 0.18,
        junctionY + 5.48 - index * 0.38,
        z + Math.cos(facingRad) * 0.18
      );
      group.add(lamp);
    });
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const texture = scope.own(new THREE.CanvasTexture(canvas));
    const display = new THREE.Mesh(
      scope.own(new THREE.PlaneGeometry(0.55, 0.55)),
      scope.own(new THREE.MeshBasicMaterial({ map: texture }))
    );
    display.position.set(x + Math.sin(facingRad) * 0.2, junctionY + 4.25, z + Math.cos(facingRad) * 0.2);
    display.rotation.y = facingRad;
    group.add(display);
    signalHeads[groupKey].push({ lamps, countdown: { canvas, texture, last: -1 } });
  };
  buildSignal(junction.x - 8.5, junction.z + 19.5, Math.PI, 'ns');
  buildSignal(junction.x + 8.5, junction.z - 19.5, 0, 'ns');
  buildSignal(junction.x - 21.5, junction.z - 8, Math.PI / 2, 'ew');
  buildSignal(junction.x + 28.5, junction.z + 8, -Math.PI / 2, 'ew');
  // Walking-street sign at the junction.
  {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0b4ea2';
      ctx.fillRect(0, 0, 640, 160);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 52px sans-serif';
      ctx.fillText('PHỐ ĐI BỘ BẠCH ĐẰNG', 320, 66);
      ctx.font = 'bold 40px sans-serif';
      ctx.fillText('15:00 - 24:00', 320, 126);
    }
    const sign = new THREE.Mesh(
      scope.own(new THREE.PlaneGeometry(6.4, 1.6)),
      scope.own(new THREE.MeshStandardMaterial({ map: scope.own(new THREE.CanvasTexture(canvas)), roughness: 0.6 }))
    );
    sign.position.set(junction.x + 10.5, junctionY + 3.4, junction.z + 20);
    sign.rotation.y = Math.PI;
    group.add(sign);
    const post = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8)), poleMat);
    post.position.set(junction.x + 10.5, junctionY + 1.7, junction.z + 20.1);
    group.add(post);
  }
  let signalElapsed = 8;

  const countsByKind = {
    motorbike: vehicles.filter((v) => v.kind === 'motorbike').length,
    car: vehicles.filter((v) => v.kind === 'car').length,
    bus: vehicles.filter((v) => v.kind === 'bus').length,
    truck: vehicles.filter((v) => v.kind === 'truck').length,
  };

  return {
    group,
    vehicleCount: vehicles.length,
    countsByKind,
    routeIds: routes.map((route) => route.id),
    drawCalls,
    update(dt, nightFactor, dragonBridgeClosed, env) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      const clamped = Math.min(dt, 0.1);
      signalElapsed += clamped;
      let nsLight = trafficLightAt(signalElapsed);
      if (env?.lightOverride === 'red') nsLight = { phase: 'red', countdownSeconds: 20, mustStop: true };
      if (env?.lightOverride === 'green') nsLight = { phase: 'green', countdownSeconds: 20, mustStop: false };
      const ewLight = env?.lightOverride ? opposingLightAt(signalElapsed + 28) : opposingLightAt(signalElapsed);
      for (const [heads, state] of [
        [signalHeads.ns, nsLight],
        [signalHeads.ew, ewLight],
      ] as const) {
        for (const head of heads) {
          head.lamps.red.emissiveIntensity = state.phase === 'red' ? 2.6 : 0.05;
          head.lamps.yellow.emissiveIntensity = state.phase === 'yellow' ? 2.6 : 0.05;
          head.lamps.green.emissiveIntensity = state.phase === 'green' ? 2.6 : 0.05;
          if (head.countdown.last !== state.countdownSeconds) {
            head.countdown.last = state.countdownSeconds;
            const ctx = head.countdown.canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#111827';
              ctx.fillRect(0, 0, 96, 96);
              ctx.fillStyle = { red: '#ef4444', yellow: '#facc15', green: '#22c55e' }[state.phase];
              ctx.font = 'bold 58px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(String(state.countdownSeconds), 48, 68);
              head.countdown.texture.needsUpdate = true;
            }
          }
        }
      }
      const walking = env ? bachDangWalkingStreet(env.dayOfWeek, env.fractionalHours) : null;
      // Han Bridge swing: barriers close 22:45 weekend / 00:45
      // weekday; traffic queues at the barrier stop lines at both
      // swing-span ends, and holds while the span is misaligned.
      const swing = env
        ? hanSwingStateAt(env.dayOfWeek, env.fractionalHours, env.swingOverride ?? null, env.swingFraction ?? null)
        : null;
      const hanEastbound = routesById.get('han-bridge-eastbound');
      const hanRouteLength = hanEastbound ? (openLengths.get(hanEastbound.id) ?? 0) : 0;
      // OSM approach split west:east = 153:219 m of the fixed length.
      const hanWestApproach = hanRouteLength > 0 ? (hanRouteLength - HAN_BRIDGE_SPEC.swingSpanMeters) * (153 / 372) : 0;
      // Wrap at the open end of each route before stepping, so no
      // vehicle ever drives the loop-closing segment backwards.
      vehicles = vehicles.map((vehicle) => {
        const open = openLengths.get(vehicle.routeId) ?? 0;
        if (open > 40 && vehicle.distanceMeters >= open - 6) {
          return { ...vehicle, distanceMeters: Math.max(4, vehicle.distanceMeters - open + 12) };
        }
        return vehicle;
      });
      const before = vehicles;
      vehicles = stepTraffic(vehicles, routesById, clamped, [
        {
          routeId: 'bach-dang-northbound',
          distanceMeters: Math.max(6, junction.distance - 19),
          active: nsLight.mustStop,
        },
        {
          routeId: 'han-bridge-eastbound',
          distanceMeters: Math.max(6, hanWestApproach - 4),
          active: swing?.barriersClosed ?? false,
        },
        {
          routeId: 'han-bridge-westbound',
          distanceMeters: Math.max(6, hanRouteLength - hanWestApproach - HAN_BRIDGE_SPEC.swingSpanMeters - 4),
          active: swing?.barriersClosed ?? false,
        },
      ]);
      if (swing?.spanMisaligned) {
        vehicles = vehicles.map((vehicle, index) =>
          vehicle.routeId.startsWith('han-bridge')
            ? { ...vehicle, distanceMeters: before[index]!.distanceMeters, speedMs: 0 }
            : vehicle
        );
      }
      if (walking?.closedToTraffic) {
        // Fri-Sun 15:00-24:00 walking street: Bach Dang segment
        // closed to traffic; vehicles hold (documented simplification).
        vehicles = vehicles.map((vehicle, index) =>
          vehicle.routeId === 'bach-dang-northbound'
            ? { ...vehicle, distanceMeters: before[index]!.distanceMeters, speedMs: 0 }
            : vehicle
        );
      }
      if (dragonBridgeClosed) {
        // Fire/water show: Dragon Bridge closed to traffic; vehicles
        // on it hold position (documented simplification of the
        // 20:45-21:30 closure clearing the deck).
        vehicles = vehicles.map((vehicle, index) =>
          vehicle.routeId.startsWith('dragon-bridge')
            ? { ...vehicle, distanceMeters: before[index]!.distanceMeters, speedMs: 0 }
            : vehicle
        );
      }
      for (const vehicle of vehicles) {
        const spin = (wheelSpin.get(vehicle.id) ?? 0) + (vehicle.speedMs * clamped) / WHEEL_RADIUS[vehicle.kind];
        wheelSpin.set(vehicle.id, spin % (Math.PI * 2));
      }
      headMaterial.emissiveIntensity = 0.15 + nightFactor * 2.6;
      tailMaterial.emissiveIntensity = 0.2 + nightFactor * 2.0;
      coneMaterial.opacity = nightFactor * 0.16;
      place();
    },
    positions() {
      return currentPositions;
    },
  };
}
