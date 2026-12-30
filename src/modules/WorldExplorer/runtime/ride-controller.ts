import * as THREE from 'three';
import { resolveStaticColliders, type StaticCollider } from '@/engine/character/colliders';
import { applySeatedRiderPose } from '@/engine/character/humanoid';
import { cameraFeel, dampYaw } from '@/engine/controls/camera-feel';
import type { HumanoidRig, JoystickInput, KeyboardInputState, PlayerRuntimeState } from '@/engine/core/type';
import type { TerrainProvider } from '@/engine/terrain/type';
import { stepVehicle, VEHICLE_SPECS, type VehicleKind, type VehicleState } from '@/engine/vehicles/physics';
import { bachDangGroundLiftMeters, type RideableVehicle } from '@/worlds/danang';
import type { FlyTarget } from '../landmarks';

export interface TrafficObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface VehicleRideControllerOptions {
  readonly rideables: readonly RideableVehicle[];
  readonly colliders: readonly StaticCollider[];
  readonly terrain: TerrainProvider;
  readonly surfaceHeightAt: (x: number, z: number) => number | null;
  readonly isOffRoad: (x: number, z: number) => boolean;
  readonly getTrafficPositions: () => readonly TrafficObstacle[];
}

export interface VehicleRideSnapshot {
  readonly riding: VehicleKind | null;
  readonly near: VehicleKind | null;
  readonly speedKmh: number;
}

export type VehicleInteractResult =
  | { readonly status: 'vehicle'; readonly kind: VehicleKind; readonly riding: boolean }
  | { readonly status: 'rejected'; readonly reason: 'ineligible' }
  | null;

export interface VehicleRideController {
  isRiding(): boolean;
  getRidingMotion(): { readonly speedMs: number; readonly headingRad: number } | null;
  getSnapshot(state: PlayerRuntimeState): VehicleRideSnapshot;
  dismount(state: PlayerRuntimeState): RideableVehicle | null;
  findNearest(state: PlayerRuntimeState): RideableVehicle | null;
  tryInteract(state: PlayerRuntimeState, ensureMinCameraDistance: (minDistance: number) => void): VehicleInteractResult;
  followTeleport(follower: RideableVehicle | null, target: FlyTarget): void;
  resetAll(state: PlayerRuntimeState): void;
  step(
    dt: number,
    state: PlayerRuntimeState,
    keyboard: KeyboardInputState,
    joystick: JoystickInput,
    actions: { readonly sprint: boolean; readonly jump: boolean }
  ): void;
  applyRiderPose(characterRig: HumanoidRig, state: PlayerRuntimeState): void;
}

/**
 * Owns drivable bicycle/motorbike state, mount/dismount transitions, substepped
 * sliding collision against static props and ambient traffic, and seated pose.
 */
export function createVehicleRideController(options: VehicleRideControllerOptions): VehicleRideController {
  const { rideables, colliders, terrain, surfaceHeightAt, isOffRoad, getTrafficPositions } = options;

  let riding: { vehicle: RideableVehicle; physics: VehicleState; wheelSpin: number } | null = null;
  let impactCooldownSeconds = 0;

  const nearRideable = (state: PlayerRuntimeState): RideableVehicle | null => {
    let best: RideableVehicle | null = null;
    let bestDistance = 6.5;
    for (const rideable of rideables) {
      if (Math.abs(rideable.group.position.y - state.position.y) > 3) continue;
      const distance = Math.hypot(
        rideable.group.position.x - state.position.x,
        rideable.group.position.z - state.position.z
      );
      if (distance < bestDistance) {
        best = rideable;
        bestDistance = distance;
      }
    }
    return best;
  };

  const dismount = (state: PlayerRuntimeState): RideableVehicle | null => {
    if (!riding) return null;
    const { vehicle } = riding;
    vehicle.setParked(true);
    riding = null;
    const heading = vehicle.group.rotation.y;
    state.position.x = vehicle.group.position.x + Math.cos(heading) * 0.9;
    state.position.z = vehicle.group.position.z - Math.sin(heading) * 0.9;
    const surface = surfaceHeightAt(state.position.x, state.position.z);
    if (surface !== null) {
      state.position.y = surface;
      state.surfaceHeight = surface;
    }
    state.velocity.set(0, 0, 0);
    state.horizontalSpeed = 0;
    state.isGrounded = true;
    return vehicle;
  };

  return {
    isRiding: () => riding !== null,
    getRidingMotion: () => (riding ? { speedMs: riding.physics.speedMs, headingRad: riding.physics.headingRad } : null),
    getSnapshot(state) {
      return {
        riding: riding?.vehicle.kind ?? null,
        near: riding ? null : (nearRideable(state)?.kind ?? null),
        speedKmh: riding ? riding.physics.speedMs * 3.6 : 0,
      };
    },
    dismount,
    findNearest: nearRideable,
    tryInteract(state, ensureMinCameraDistance) {
      if (riding) {
        if (Math.abs(riding.physics.speedMs) > 2) {
          return { status: 'rejected', reason: 'ineligible' };
        }
        const kind = riding.vehicle.kind;
        dismount(state);
        return { status: 'vehicle', kind, riding: false };
      }
      const near = nearRideable(state);
      if (!near) return null;
      near.setParked(false);
      riding = {
        vehicle: near,
        physics: { speedMs: 0, headingRad: near.group.rotation.y, leanRad: 0, steerRad: 0 },
        wheelSpin: 0,
      };
      state.position.x = near.group.position.x;
      state.position.z = near.group.position.z;
      state.position.y = near.group.position.y;
      state.rotationY = near.group.rotation.y;
      ensureMinCameraDistance(8);
      return { status: 'vehicle', kind: near.kind, riding: true };
    },
    followTeleport(follower, target) {
      if (!follower) return;
      const sideX = Math.cos(target.cameraYaw);
      const sideZ = -Math.sin(target.cameraYaw);
      const vx = target.x + sideX * 2.4;
      const vz = target.z + sideZ * 2.4;
      const followerSurface = surfaceHeightAt(vx, vz);
      const vy =
        followerSurface === null && target.groundYMeters === undefined
          ? follower.group.position.y
          : Math.max(followerSurface ?? Number.NEGATIVE_INFINITY, target.groundYMeters ?? Number.NEGATIVE_INFINITY);
      follower.group.position.set(vx, vy, vz);
      follower.group.rotation.set(0, target.cameraYaw + Math.PI, 0);
      follower.setParked(true);
    },
    resetAll(state) {
      riding = null;
      impactCooldownSeconds = 0;
      for (const rideable of rideables) {
        const sample = terrain.sampleElevation(rideable.home.x, rideable.home.z);
        const y =
          (sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : state.position.y) +
          bachDangGroundLiftMeters(
            rideable.home.x,
            rideable.home.z,
            sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : undefined
          );
        rideable.group.position.set(rideable.home.x, y, rideable.home.z);
        rideable.group.rotation.set(0, rideable.home.headingRad, 0);
        rideable.setParked(true);
      }
    },
    step(dt, state, keyboard, joystick, actions) {
      if (!riding) return;
      const joyThrottle = joystick.active ? Math.max(0, joystick.y) : 0;
      const joyBrake = joystick.active ? Math.max(0, -joystick.y) : 0;
      const throttle = keyboard.forward || actions.sprint ? 1 : joyThrottle;
      const brakeInput = joyBrake;
      const handbrake = keyboard.jump || actions.jump;
      const steer = (keyboard.left ? 1 : 0) + (keyboard.right ? -1 : 0) - (joystick.active ? joystick.x : 0);
      const reverse = keyboard.backward || joyBrake > 0.55;
      const spec = VEHICLE_SPECS[riding.vehicle.kind];

      riding.physics = stepVehicle(
        riding.physics,
        {
          throttle,
          brake: keyboard.backward && riding.physics.speedMs > 0.4 ? 1 : brakeInput,
          steer: THREE.MathUtils.clamp(steer, -1, 1),
          reverse: reverse && riding.physics.speedMs <= 0.4,
          handbrake,
          surfaceFactor: isOffRoad(state.position.x, state.position.z) ? 0.45 : 1,
        },
        spec,
        dt
      );

      const physics = riding.physics;
      const dirX = Math.sin(physics.headingRad);
      const dirZ = Math.cos(physics.headingRad);
      let nextX = state.position.x;
      let nextZ = state.position.z;
      impactCooldownSeconds = Math.max(0, impactCooldownSeconds - dt);

      const travel = Math.abs(physics.speedMs) * dt;
      const substeps = Math.max(1, Math.ceil(travel / 0.35));
      for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
        const fromX = nextX;
        const fromZ = nextZ;
        nextX += (dirX * physics.speedMs * dt) / substeps;
        nextZ += (dirZ * physics.speedMs * dt) / substeps;
        if (colliders.length > 0) {
          const resolved = resolveStaticColliders(nextX, nextZ, 0.55, colliders);
          const pushX = resolved.x - nextX;
          const pushZ = resolved.z - nextZ;
          const push = Math.hypot(pushX, pushZ);
          if (push > 0.005) {
            const intoWall = Math.abs((pushX / push) * dirX + (pushZ / push) * dirZ);
            if (impactCooldownSeconds <= 0) {
              physics.speedMs *= Math.max(0, 1 - intoWall * 0.85 * Math.min(1, push / 0.18));
              if (Math.abs(physics.speedMs) < 0.4) physics.speedMs = 0;
              impactCooldownSeconds = 0.5;
            }
          }
          nextX = resolved.x;
          nextZ = resolved.z;
        }
        const aheadSurface = surfaceHeightAt(nextX, nextZ);
        if (aheadSurface !== null && aheadSurface - state.position.y > 0.55) {
          nextX = fromX;
          nextZ = fromZ;
          physics.speedMs *= 0.4;
          break;
        }
      }

      for (const other of getTrafficPositions()) {
        const relX = other.x - nextX;
        const relZ = other.z - nextZ;
        const ahead = relX * dirX + relZ * dirZ;
        const lateral = Math.abs(relX * dirZ - relZ * dirX);
        if (ahead > 0 && ahead < other.radius + 2.2 && lateral < 1.3) {
          physics.speedMs = Math.min(physics.speedMs, 1.2);
          break;
        }
      }

      state.position.x = nextX;
      state.position.z = nextZ;
      const surface = surfaceHeightAt(nextX, nextZ);
      if (surface !== null) {
        state.position.y = surface;
        state.surfaceHeight = surface;
      }
      state.velocity.set(dirX * physics.speedMs, 0, dirZ * physics.speedMs);
      state.horizontalSpeed = Math.abs(physics.speedMs);
      state.isGrounded = true;
      state.animationState = Math.abs(physics.speedMs) > 0.3 ? 'RUN' : 'IDLE';
      state.rotationY = physics.headingRad;

      const feel = cameraFeel(physics.speedMs, true, steer);
      state.cameraYaw = dampYaw(state.cameraYaw, physics.headingRad + Math.PI, feel.yawAlignLambda, dt);
      riding.wheelSpin =
        (riding.wheelSpin + (physics.speedMs * dt) / (riding.vehicle.kind === 'bicycle' ? 0.34 : 0.31)) % (Math.PI * 2);
      riding.vehicle.setWheelSpin(riding.wheelSpin);
      riding.vehicle.group.position.set(state.position.x, state.position.y, state.position.z);
      riding.vehicle.group.rotation.set(0, physics.headingRad, -physics.leanRad, 'YXZ');
    },
    applyRiderPose(characterRig, state) {
      if (!riding) return;
      applySeatedRiderPose(characterRig, riding.vehicle.kind, riding.wheelSpin * 0.55);
      const heading = riding.physics.headingRad;
      characterRig.root.position.set(
        state.position.x + Math.sin(heading) * riding.vehicle.seatForwardMeters,
        state.position.y + riding.vehicle.seatHeightMeters - 0.85,
        state.position.z + Math.cos(heading) * riding.vehicle.seatForwardMeters
      );
      characterRig.root.rotation.set(0, state.rotationY, -riding.physics.leanRad, 'YXZ');
    },
  };
}
