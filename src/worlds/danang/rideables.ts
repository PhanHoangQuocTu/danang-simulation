import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { VehicleKind } from '@/engine/vehicles/physics';
import { bachDangSpawnWorld } from './bach-dang';

/**
 * Drivable bicycle + underbone/scooter motorbike parked by the Bach
 * Dang spawn. Forward is local +Z so group.rotation.y = headingRad.
 * Models are built from tubes/panels at real proportions (bicycle
 * wheelbase 1.1 m, scooter 1.45 m) with rotating wheels and, on the
 * bicycle, rotating cranks/pedals driven by wheel spin.
 */
export interface RideableVehicle {
  readonly kind: VehicleKind;
  readonly group: THREE.Group;
  readonly wheels: readonly THREE.Mesh[];
  readonly headlightMaterial: THREE.MeshStandardMaterial;
  readonly home: { x: number; z: number; headingRad: number };
  /** Saddle/seat top height above ground, for the seated rider pose. */
  readonly seatHeightMeters: number;
  /** Seat centre offset along local +Z from group origin. */
  readonly seatForwardMeters: number;
  setWheelSpin(radians: number): void;
  setParked(parked: boolean): void;
}

type Mat = THREE.MeshStandardMaterial;

function mesh(
  scope: ResourceScope,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0
): THREE.Mesh {
  const m = new THREE.Mesh(scope.own(geometry), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Tube between two points (frame tubes, fork, stays, exhaust). */
function tube(
  scope: ResourceScope,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const length = from.distanceTo(to);
  const m = mesh(scope, new THREE.CylinderGeometry(radius, radius, length, 8), material);
  m.position.copy(from).lerp(to, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
  return m;
}

function box(
  scope: ResourceScope,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotX = 0
): THREE.Mesh {
  const m = mesh(scope, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  m.rotation.x = rotX;
  return m;
}

/** Wheel group: tyre torus + rim + hub + thin spokes; spins about X. */
function buildWheel(
  scope: ResourceScope,
  radius: number,
  tyreTube: number,
  tyreMat: Mat,
  metalMat: Mat,
  spokeCount: number
): THREE.Group {
  const wheel = new THREE.Group();
  const tyre = mesh(scope, new THREE.TorusGeometry(radius - tyreTube, tyreTube, 10, 28), tyreMat);
  tyre.rotation.y = Math.PI / 2;
  wheel.add(tyre);
  const rim = mesh(scope, new THREE.TorusGeometry(radius - tyreTube * 1.7, 0.012, 6, 28), metalMat);
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);
  const hub = mesh(scope, new THREE.CylinderGeometry(0.035, 0.035, 0.09, 10), metalMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI;
    const spoke = mesh(scope, new THREE.CylinderGeometry(0.004, 0.004, (radius - tyreTube * 1.7) * 2, 4), metalMat);
    spoke.rotation.x = angle;
    wheel.add(spoke);
  }
  return wheel;
}

export function buildRideables(
  scope: ResourceScope,
  groundY: (x: number, z: number) => number
): readonly RideableVehicle[] {
  const spawn = bachDangSpawnWorld();
  const frameMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.35, metalness: 0.55 }));
  const tyreMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.95 }));
  const darkMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x232326, roughness: 0.75 }));
  const chromeMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xd4dbe2, roughness: 0.22, metalness: 0.85 }));
  const bodyMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.3, metalness: 0.35 }));
  const bodyDarkMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.4, metalness: 0.3 }));
  const seatMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9 }));
  const plateMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }));
  const tailMat = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xdc2626, emissiveIntensity: 0.35, roughness: 0.35 })
  );
  const headlightMat = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.1, roughness: 0.25 })
  );

  const buildBicycle = (): RideableVehicle => {
    const group = new THREE.Group();
    group.name = 'rideable-bicycle';
    const wheelR = 0.35;
    const front = buildWheel(scope, wheelR, 0.032, tyreMat, chromeMat, 8);
    front.position.set(0, wheelR, 0.56);
    const rear = buildWheel(scope, wheelR, 0.032, tyreMat, chromeMat, 8);
    rear.position.set(0, wheelR, -0.54);
    group.add(front, rear);
    // Diamond frame: head tube, down/top/seat tubes, stays, fork.
    const headTop: [number, number, number] = [0, 0.94, 0.44];
    const headBottom: [number, number, number] = [0, 0.8, 0.49];
    const bottomBracket: [number, number, number] = [0, 0.3, -0.08];
    const seatTop: [number, number, number] = [0, 0.92, -0.3];
    group.add(tube(scope, headTop, headBottom, 0.032, frameMat));
    group.add(tube(scope, headBottom, bottomBracket, 0.03, frameMat));
    group.add(tube(scope, headTop, seatTop, 0.028, frameMat));
    group.add(tube(scope, seatTop, bottomBracket, 0.028, frameMat));
    for (const side of [1, -1] as const) {
      group.add(tube(scope, [side * 0.035, 0.9, -0.31], [side * 0.035, wheelR, -0.54], 0.014, frameMat));
      group.add(tube(scope, [side * 0.035, 0.3, -0.08], [side * 0.035, wheelR, -0.54], 0.014, frameMat));
      group.add(tube(scope, [side * 0.04, 0.82, 0.48], [side * 0.04, wheelR, 0.56], 0.016, frameMat));
    }
    // Seat post + saddle, stem + flat handlebar with grips.
    group.add(tube(scope, seatTop, [0, 1.0, -0.33], 0.02, chromeMat));
    group.add(box(scope, 0.17, 0.055, 0.29, seatMat, 0, 1.03, -0.35, -0.06));
    group.add(tube(scope, headTop, [0, 1.05, 0.4], 0.022, chromeMat));
    const bar = mesh(scope, new THREE.CylinderGeometry(0.016, 0.016, 0.56, 8), chromeMat, 0, 1.06, 0.39);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
    for (const side of [1, -1] as const) {
      const grip = mesh(scope, new THREE.CylinderGeometry(0.026, 0.026, 0.13, 8), darkMat, side * 0.24, 1.06, 0.39);
      grip.rotation.z = Math.PI / 2;
      group.add(grip);
      const lever = box(scope, 0.02, 0.02, 0.13, chromeMat, side * 0.19, 1.02, 0.45, 0.5);
      group.add(lever);
    }
    // Cranks + chainring + pedals (rotates with riding).
    const crank = new THREE.Group();
    crank.position.set(0, 0.3, -0.08);
    const ring = mesh(scope, new THREE.TorusGeometry(0.105, 0.014, 6, 20), chromeMat, 0.045, 0, 0);
    ring.rotation.y = Math.PI / 2;
    crank.add(ring);
    for (const side of [1, -1] as const) {
      const arm = box(scope, 0.025, 0.19, 0.035, chromeMat, side * 0.075, side * 0.085, 0);
      crank.add(arm);
      const pedal = box(scope, 0.11, 0.025, 0.09, darkMat, side * 0.13, side * 0.175, 0);
      crank.add(pedal);
    }
    group.add(crank);
    // Chain runs (thin dark tubes ring -> rear hub).
    group.add(tube(scope, [0.045, 0.4, -0.1], [0.045, 0.38, -0.52], 0.008, darkMat));
    group.add(tube(scope, [0.045, 0.21, -0.1], [0.045, 0.32, -0.52], 0.008, darkMat));
    // Mudguards: partial torus arcs over both wheels.
    for (const z of [0.56, -0.54]) {
      const guard = mesh(
        scope,
        new THREE.TorusGeometry(wheelR + 0.035, 0.016, 6, 18, Math.PI * 0.85),
        frameMat,
        0,
        wheelR,
        z
      );
      guard.rotation.y = Math.PI / 2;
      guard.scale.z = 2.2;
      group.add(guard);
    }
    // Rear rack + kickstand (visible when parked).
    group.add(box(scope, 0.3, 0.025, 0.34, chromeMat, 0, 0.76, -0.52));
    const kickstand = tube(scope, [-0.05, 0.3, -0.14], [-0.3, 0.01, -0.3], 0.014, chromeMat);
    group.add(kickstand);
    // Beside spawn, inside mount radius: prompt visible immediately.
    const home = { x: spawn.x - 1.9, z: spawn.z + 2.3, headingRad: Math.PI };
    group.position.set(home.x, groundY(home.x, home.z), home.z);
    group.rotation.y = home.headingRad;
    return {
      kind: 'bicycle',
      group,
      wheels: [],
      headlightMaterial: headlightMat,
      home,
      seatHeightMeters: 1.06,
      seatForwardMeters: -0.35,
      setWheelSpin(radians) {
        front.rotation.x = radians;
        rear.rotation.x = radians;
        crank.rotation.x = radians * 0.55;
      },
      setParked(parked) {
        kickstand.visible = parked;
      },
    };
  };

  const buildMotorbike = (): RideableVehicle => {
    const group = new THREE.Group();
    group.name = 'rideable-motorbike';
    const wheelR = 0.31;
    const front = buildWheel(scope, wheelR, 0.07, tyreMat, chromeMat, 5);
    front.position.set(0, wheelR, 0.74);
    const rear = buildWheel(scope, wheelR, 0.075, tyreMat, chromeMat, 5);
    rear.position.set(0, wheelR, -0.72);
    group.add(front, rear);
    // Front disc brake.
    const disc = mesh(scope, new THREE.CylinderGeometry(0.11, 0.11, 0.02, 16), chromeMat, 0.055, wheelR, 0.74);
    disc.rotation.z = Math.PI / 2;
    group.add(disc);
    // Step-through underbone/scooter body.
    group.add(box(scope, 0.4, 0.5, 0.34, bodyMat, 0, 0.72, 0.62, -0.22)); // leg shield
    group.add(box(scope, 0.44, 0.34, 0.3, bodyMat, 0, 1.0, 0.52, -0.3)); // front fairing
    group.add(box(scope, 0.3, 0.2, 0.07, headlightMat, 0, 1.02, 0.7, -0.3)); // headlight
    group.add(box(scope, 0.42, 0.09, 0.62, darkMat, 0, 0.34, 0.12)); // floorboard
    group.add(box(scope, 0.36, 0.3, 0.55, bodyDarkMat, 0, 0.5, 0.28, -0.15)); // centre tunnel
    group.add(box(scope, 0.44, 0.42, 0.95, bodyMat, 0, 0.62, -0.48, 0.05)); // rear body
    group.add(box(scope, 0.4, 0.15, 1.0, seatMat, 0, 0.9, -0.42, 0.03)); // long seat
    group.add(box(scope, 0.34, 0.1, 0.3, darkMat, 0, 0.86, -1.02)); // rear rack
    group.add(box(scope, 0.26, 0.13, 0.06, tailMat, 0, 0.74, -1.0)); // taillight
    group.add(box(scope, 0.3, 0.2, 0.03, plateMat, 0, 0.52, -1.03, 0.25)); // licence plate
    // Engine block + exhaust with muffler on the right.
    group.add(box(scope, 0.34, 0.3, 0.44, darkMat, 0, 0.34, -0.28));
    group.add(tube(scope, [0.14, 0.3, -0.05], [0.2, 0.34, -0.62], 0.035, chromeMat));
    const muffler = mesh(scope, new THREE.CylinderGeometry(0.075, 0.085, 0.42, 12), chromeMat, 0.21, 0.38, -0.8);
    muffler.rotation.x = Math.PI / 2 - 0.08;
    group.add(muffler);
    // Front/rear fenders.
    for (const [z, arc] of [
      [0.74, 0.95],
      [-0.72, 1.05],
    ] as const) {
      const fender = mesh(
        scope,
        new THREE.TorusGeometry(wheelR + 0.045, 0.028, 6, 16, Math.PI * arc),
        bodyMat,
        0,
        wheelR,
        z
      );
      fender.rotation.y = Math.PI / 2;
      fender.scale.z = 3.4;
      group.add(fender);
    }
    // Fork, handlebar, grips, mirrors on stalks.
    for (const side of [1, -1] as const) {
      group.add(tube(scope, [side * 0.07, 1.02, 0.5], [side * 0.07, wheelR, 0.74], 0.028, chromeMat));
      group.add(tube(scope, [side * 0.05, 0.55, -0.45], [side * 0.05, wheelR, -0.72], 0.03, darkMat));
    }
    const bar = mesh(scope, new THREE.CylinderGeometry(0.022, 0.022, 0.64, 8), chromeMat, 0, 1.16, 0.46);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
    for (const side of [1, -1] as const) {
      const grip = mesh(scope, new THREE.CylinderGeometry(0.032, 0.032, 0.14, 8), darkMat, side * 0.27, 1.16, 0.46);
      grip.rotation.z = Math.PI / 2;
      group.add(grip);
      group.add(tube(scope, [side * 0.2, 1.16, 0.46], [side * 0.34, 1.38, 0.42], 0.012, darkMat));
      group.add(box(scope, 0.17, 0.11, 0.03, darkMat, side * 0.36, 1.42, 0.42));
      group.add(box(scope, 0.15, 0.09, 0.012, chromeMat, side * 0.36, 1.42, 0.4));
    }
    // Side stand when parked.
    const stand = tube(scope, [-0.1, 0.32, -0.2], [-0.38, 0.01, -0.34], 0.018, darkMat);
    group.add(stand);
    const home = { x: spawn.x + 2.1, z: spawn.z + 2.6, headingRad: Math.PI };
    group.position.set(home.x, groundY(home.x, home.z), home.z);
    group.rotation.y = home.headingRad;
    return {
      kind: 'motorbike',
      group,
      wheels: [],
      headlightMaterial: headlightMat,
      home,
      seatHeightMeters: 0.98,
      seatForwardMeters: -0.35,
      setWheelSpin(radians) {
        front.rotation.x = radians;
        rear.rotation.x = radians;
      },
      setParked(parked) {
        stand.visible = parked;
      },
    };
  };

  return [buildBicycle(), buildMotorbike()];
}
