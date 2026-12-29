import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { VehicleKind } from '@/engine/vehicles/physics';
import { bachDangSpawnWorld } from './bach-dang';

/**
 * Drivable bicycle + motorbike parked by the Bach Dang spawn
 * (2026-12-29 owner request). Stylised low-poly builds facing north
 * along the promenade; the runtime owns mounting/physics, this
 * module owns the meshes and wheel spin. The bicycle sits at a
 * simple rack, the motorbike beside it — both clear of the railing
 * collider and the spawn point so the first frame shows them.
 */
export interface RideableVehicle {
  readonly kind: VehicleKind;
  readonly group: THREE.Group;
  readonly wheels: readonly THREE.Mesh[];
  readonly headlightMaterial: THREE.MeshStandardMaterial;
  /** Parked position (mount proximity + reset). */
  readonly home: { x: number; z: number; headingRad: number };
  setWheelSpin(radians: number): void;
}

function part(
  scope: ResourceScope,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotationZ = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(scope.own(geometry), material);
  mesh.position.set(x, y, z);
  mesh.rotation.z = rotationZ;
  mesh.castShadow = true;
  return mesh;
}

function wheel(scope: ResourceScope, radius: number, tube: number, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.TorusGeometry(radius, tube, 8, 20);
  const mesh = new THREE.Mesh(scope.own(geometry), material);
  mesh.castShadow = true;
  return mesh;
}

/** Build both rideables; groundY samples terrain+lift at a point. */
export function buildRideables(
  scope: ResourceScope,
  groundY: (x: number, z: number) => number
): readonly RideableVehicle[] {
  const spawn = bachDangSpawnWorld();
  const frameMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.4, metalness: 0.5 }));
  const tyreMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92 }));
  const darkMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.7 }));
  const chromeMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.8 }));
  const bodyMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.35, metalness: 0.3 }));
  const seatMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.85 }));
  const headlightMat = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 0.1, roughness: 0.3 })
  );

  // Forward is local +Z so group.rotation.y = headingRad directly.
  const buildBicycle = (): RideableVehicle => {
    const group = new THREE.Group();
    group.name = 'rideable-bicycle';
    const wheels: THREE.Mesh[] = [];
    for (const z of [0.55, -0.55]) {
      const w = wheel(scope, 0.34, 0.035, tyreMat);
      w.position.set(0, 0.34, z);
      group.add(w);
      wheels.push(w);
    }
    // Diamond frame tubes (thin cylinders rotated in the YZ plane).
    const tube = (length: number, y: number, z: number, angle: number) =>
      part(scope, new THREE.CylinderGeometry(0.028, 0.028, length, 6), frameMat, 0, y, z, angle);
    const tubes = [
      tube(0.62, 0.62, 0.02, 1.25), // down tube
      tube(0.58, 0.88, -0.02, Math.PI / 2 - 0.06), // top tube
      tube(0.55, 0.62, -0.28, 0.32), // seat tube
      tube(0.5, 0.55, -0.45, 0.5), // seat stay
      tube(0.62, 0.6, 0.42, 0.28), // fork
    ];
    for (const mesh of tubes) {
      mesh.rotation.x = mesh.rotation.z;
      mesh.rotation.z = 0;
      group.add(mesh);
    }
    group.add(part(scope, new THREE.BoxGeometry(0.24, 0.07, 0.3), seatMat, 0, 0.98, -0.32));
    const bar = part(scope, new THREE.CylinderGeometry(0.025, 0.025, 0.52, 6), chromeMat, 0, 1.04, 0.5);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
    // Rack the bicycle leans on.
    for (const x of [-0.45, 0.45]) {
      group.add(part(scope, new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), chromeMat, x, 0.38, -0.1));
    }
    const rackBar = part(scope, new THREE.CylinderGeometry(0.03, 0.03, 0.95, 6), chromeMat, 0, 0.75, -0.1);
    rackBar.rotation.z = Math.PI / 2;
    group.add(rackBar);
    const home = { x: spawn.x - 2.2, z: spawn.z + 3.2, headingRad: Math.PI };
    group.position.set(home.x, groundY(home.x, home.z), home.z);
    group.rotation.y = home.headingRad;
    return {
      kind: 'bicycle',
      group,
      wheels,
      headlightMaterial: headlightMat,
      home,
      setWheelSpin(radians) {
        for (const w of wheels) w.rotation.x = radians;
      },
    };
  };

  const buildMotorbike = (): RideableVehicle => {
    const group = new THREE.Group();
    group.name = 'rideable-motorbike';
    const wheels: THREE.Mesh[] = [];
    for (const z of [0.72, -0.72]) {
      const w = wheel(scope, 0.31, 0.075, tyreMat);
      w.position.set(0, 0.31, z);
      group.add(w);
      wheels.push(w);
      const hub = part(scope, new THREE.CylinderGeometry(0.16, 0.16, 0.07, 12), chromeMat, 0, 0.31, z);
      hub.rotation.z = Math.PI / 2;
      group.add(hub);
    }
    group.add(part(scope, new THREE.BoxGeometry(0.42, 0.42, 1.15), bodyMat, 0, 0.58, -0.05));
    group.add(part(scope, new THREE.BoxGeometry(0.46, 0.62, 0.5), bodyMat, 0, 0.78, 0.55, -0.18));
    group.add(part(scope, new THREE.BoxGeometry(0.4, 0.16, 0.85), seatMat, 0, 0.92, -0.42));
    group.add(part(scope, new THREE.BoxGeometry(0.34, 0.3, 0.34), darkMat, 0, 0.42, 0.05));
    const bar = part(scope, new THREE.CylinderGeometry(0.03, 0.03, 0.62, 6), chromeMat, 0, 1.14, 0.52);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
    for (const x of [-0.34, 0.34]) {
      group.add(part(scope, new THREE.BoxGeometry(0.16, 0.1, 0.04), darkMat, x, 1.32, 0.5));
    }
    group.add(part(scope, new THREE.BoxGeometry(0.3, 0.22, 0.08), headlightMat, 0, 0.92, 0.82));
    const home = { x: spawn.x - 2.8, z: spawn.z + 8.6, headingRad: Math.PI };
    group.position.set(home.x, groundY(home.x, home.z), home.z);
    group.rotation.y = home.headingRad;
    return {
      kind: 'motorbike',
      group,
      wheels,
      headlightMaterial: headlightMat,
      home,
      setWheelSpin(radians) {
        for (const w of wheels) w.rotation.x = radians;
      },
    };
  };

  return [buildBicycle(), buildMotorbike()];
}
