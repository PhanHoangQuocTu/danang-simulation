import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import { bridgeDeckProfile, DRAGON_BRIDGE_SPEC } from '@/engine/gis/bridge';
import type { GisRoad } from '@/engine/gis/type';
import { bachDangCentreline, bachDangFlattenedElevation, HAN_RIVER_WATER } from './bach-dang';
import {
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
  update(dt: number, nightFactor: number, dragonBridgeClosed?: boolean): void;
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
      ]);
    case 'car':
      return mergeBoxes([box(4.4, 0.62, 1.8, 0, 0.55, 0, white), box(2.3, 0.58, 1.64, -0.2, 1.12, 0, glass)]);
    case 'bus':
      return mergeBoxes([box(10.5, 2.7, 2.5, 0, 1.75, 0, white), box(10.54, 0.9, 2.54, 0, 2.2, 0, glass)]);
    case 'truck':
      return mergeBoxes([
        box(1.9, 1.9, 2.3, 2.6, 1.45, 0, white),
        box(0.2, 0.8, 2.1, 3.5, 1.9, 0, glass),
        box(5.2, 2.4, 2.45, -0.9, 1.7, 0, 0xeceff1),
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
  const points = runs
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
    targetDeckY !== undefined ? { targetDeckYMeters: targetDeckY } : {}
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
    HAN_RIVER_WATER.levelMeters + DRAGON_BRIDGE_SPEC.navigationClearanceMeters
  );
  if (dragon) {
    routes.push(dragon);
    routes.push({ id: 'dragon-bridge-westbound', loop: true, points: [...dragon.points].reverse() });
  }
  const han = bridgeRoute('han-bridge-eastbound', roads, 'Cầu Sông Hàn', sampleElevation);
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
  // Bridges both directions (right-hand traffic lane offsets).
  for (const [base, perDirection] of [
    ['dragon-bridge', 6],
    ['han-bridge', 4],
  ] as const) {
    for (const suffix of ['eastbound', 'westbound'] as const) {
      const routeId = `${base}-${suffix}`;
      if (!routesById.has(routeId)) continue;
      for (let i = 0; i < perDirection; i++) {
        const kind: TrafficVehicleKind = i % 3 === 0 ? 'motorbike' : 'car';
        spawn(routeId, kind, 4.5, 40 + i * 95 + (suffix === 'eastbound' ? 0 : 47), 1);
      }
      spawn(routeId, 'bus', 4.5, 320 + (suffix === 'eastbound' ? 0 : 160), 1);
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

  const headGeometry = scope.own(new THREE.BoxGeometry(0.12, 0.16, 1.1));
  const headMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.15, roughness: 0.3 })
  );
  const headlights = scope.own(new THREE.InstancedMesh(headGeometry, headMaterial, Math.max(1, vehicles.length)));
  headlights.frustumCulled = false;
  headlights.name = 'traffic-headlights';
  group.add(headlights);
  drawCalls++;
  const tailMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xdc2626, emissiveIntensity: 0.2, roughness: 0.3 })
  );
  const taillights = scope.own(new THREE.InstancedMesh(headGeometry, tailMaterial, Math.max(1, vehicles.length)));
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
      // Head/tail lights at body ends.
      const half = vehicle.lengthMeters / 2;
      dummy.rotation.set(0, heading - Math.PI / 2, 0, 'YXZ');
      dummy.position.set(x + dirX * half, sample.y + 0.62, z + dirZ * half);
      dummy.updateMatrix();
      headlights.setMatrixAt(vehicleIndex, dummy.matrix);
      dummy.position.set(x - dirX * half, sample.y + 0.68, z - dirZ * half);
      dummy.updateMatrix();
      taillights.setMatrixAt(vehicleIndex, dummy.matrix);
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
        wheels.setMatrixAt(wheelIndex++, dummy.matrix);
      }
      dummy.scale.set(1, 1, 1);
    });
    for (const mesh of bodyMeshes.values()) mesh.instanceMatrix.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true;
    headlights.instanceMatrix.needsUpdate = true;
    taillights.instanceMatrix.needsUpdate = true;
  };
  place();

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
    update(dt, nightFactor, dragonBridgeClosed = false) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      const clamped = Math.min(dt, 0.1);
      const before = vehicles;
      vehicles = stepTraffic(vehicles, routesById, clamped);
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
      place();
    },
    positions() {
      return currentPositions;
    },
  };
}
