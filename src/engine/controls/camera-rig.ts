import * as THREE from 'three';
import { GAME_CONFIG } from '../core/const';
import type { PlayerRuntimeState } from '../core/type';
import type { TerrainProvider } from '../terrain/type';
import { cameraFeel, dampFactor } from './camera-feel';

export interface CameraFollowRigOptions {
  readonly camera: THREE.PerspectiveCamera;
  readonly terrain: TerrainProvider;
  readonly surfaceHeightAt: (x: number, z: number) => number | null;
  /** Optional minimum camera height above a water plane (e.g. river surface + clearance). */
  readonly waterFloorMeters: number | null;
}

export interface CameraRigUpdateInput {
  readonly dt: number;
  readonly nowMs: number;
  readonly state: PlayerRuntimeState;
  readonly targetDistance: number;
  readonly riding: { readonly speedMs: number; readonly headingRad: number } | null;
  readonly isOffRoad: boolean;
  readonly forceSnap: boolean;
}

export interface CameraFollowRig {
  snapNextFrame(): void;
  setLookAt(x: number, y: number, z: number): void;
  resetToSpawn(state: PlayerRuntimeState, spawnPosition: readonly [number, number, number]): void;
  update(input: CameraRigUpdateInput): void;
}

/**
 * Third-person follow camera with speed-reactive FOV/distance/look-ahead,
 * subtle off-road rumble, instant snap support, and guaranteed floor clamp
 * above terrain, walkable structures, and water.
 */
export function createCameraFollowRig(options: CameraFollowRigOptions): CameraFollowRig {
  const { camera, terrain, surfaceHeightAt, waterFloorMeters } = options;
  const lookAt = new THREE.Vector3(
    terrain.spawnPosition[0],
    terrain.spawnPosition[1] + GAME_CONFIG.camera.lookAtHeightOffset,
    terrain.spawnPosition[2]
  );
  const desired = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  let pendingSnap = false;

  return {
    snapNextFrame() {
      pendingSnap = true;
    },
    setLookAt(x, y, z) {
      lookAt.set(x, y, z);
    },
    resetToSpawn(state, spawnPosition) {
      lookAt.set(spawnPosition[0], spawnPosition[1] + GAME_CONFIG.camera.lookAtHeightOffset, spawnPosition[2]);
      camera.position.set(
        spawnPosition[0] + Math.sin(state.cameraYaw) * state.cameraDistance,
        spawnPosition[1] + 3,
        spawnPosition[2] + Math.cos(state.cameraYaw) * state.cameraDistance
      );
      pendingSnap = true;
    },
    update({ dt, nowMs, state, targetDistance, riding, isOffRoad, forceSnap }) {
      const feel = cameraFeel(state.horizontalSpeed, riding !== null);
      state.cameraDistance = THREE.MathUtils.damp(
        state.cameraDistance,
        targetDistance * feel.distanceScale,
        GAME_CONFIG.camera.zoomSmoothing,
        dt
      );
      if (Math.abs(camera.fov - feel.fovDeg) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, feel.fovDeg, 3.5, dt);
        camera.updateProjectionMatrix();
      }

      desired.copy(state.position);
      if (riding && feel.lookAheadMeters > 0) {
        desired.x += Math.sin(riding.headingRad) * feel.lookAheadMeters;
        desired.z += Math.cos(riding.headingRad) * feel.lookAheadMeters;
      }
      desired.y += GAME_CONFIG.camera.lookAtHeightOffset;

      const smoothing = dampFactor(feel.followLambda, dt);
      const snap = forceSnap || pendingSnap;
      if (snap) {
        lookAt.copy(desired);
      } else {
        lookAt.lerp(desired, smoothing);
      }

      const horizontal = state.cameraDistance * Math.cos(state.cameraPitch);
      cameraPosition.set(
        lookAt.x + Math.sin(state.cameraYaw) * horizontal,
        lookAt.y + state.cameraDistance * Math.sin(state.cameraPitch),
        lookAt.z + Math.cos(state.cameraYaw) * horizontal
      );
      if (snap) {
        camera.position.copy(cameraPosition);
        pendingSnap = false;
      } else {
        camera.position.lerp(cameraPosition, smoothing);
      }

      if (riding && Math.abs(riding.speedMs) > 3 && isOffRoad) {
        camera.position.y += Math.sin(nowMs * 0.09) * 0.045;
      }

      // Floor clamp runs LAST (after lerp + off-road bob) so camera stays
      // above raw terrain, walkable decks/tunnels, and water.
      const sample = terrain.sampleElevation(camera.position.x, camera.position.z);
      let floor = Number.NEGATIVE_INFINITY;
      if (sample.status === 'ok' && sample.elevationMeters !== null) {
        floor = Math.max(floor, sample.elevationMeters + GAME_CONFIG.camera.groundClearance);
      }
      const surface = surfaceHeightAt(camera.position.x, camera.position.z);
      if (surface !== null) floor = Math.max(floor, surface + GAME_CONFIG.camera.groundClearance);
      if (waterFloorMeters !== null) floor = Math.max(floor, waterFloorMeters);
      if (Number.isFinite(floor)) camera.position.y = Math.max(camera.position.y, floor);

      camera.lookAt(lookAt);
    },
  };
}
