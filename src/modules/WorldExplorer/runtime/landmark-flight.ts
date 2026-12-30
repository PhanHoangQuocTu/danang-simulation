import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { KeyboardInputState, PlayerRuntimeState } from '@/engine/core/type';
import { bridgeDeckSnap, type BridgeDeckSurface } from '@/engine/gis/bridge';
import type { TerrainProvider } from '@/engine/terrain/type';
import {
  CORRIDOR_LANDMARKS,
  easeInOutCubic,
  flyDurationMs,
  interpolateYaw,
  landmarkWorldPosition,
  type FlyTarget,
} from '../landmarks';

/**
 * Generates a soft circular sprite texture shared by depth-tested landmark
 * markers and particle systems so THREE.Points never render as hard squares.
 */
export function createRoundSpriteTexture(scope: ResourceScope): THREE.CanvasTexture {
  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = 64;
  spriteCanvas.height = 64;
  const spriteCtx = spriteCanvas.getContext('2d');
  if (spriteCtx && typeof spriteCtx.createRadialGradient === 'function') {
    const grad = spriteCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    spriteCtx.fillStyle = grad;
    spriteCtx.fillRect(0, 0, 64, 64);
  }
  return scope.own(new THREE.CanvasTexture(spriteCanvas));
}

export interface LandmarkFlightOptions {
  readonly scene: THREE.Scene;
  readonly scope: ResourceScope;
  readonly terrain: TerrainProvider;
  readonly spriteTexture: THREE.Texture;
  readonly bridgeDeckSurfaces: readonly BridgeDeckSurface[];
  readonly surfaceHeightAt: (x: number, z: number) => number | null;
  readonly onFlightEnd?: (cancelled: boolean) => void;
}

export interface LandmarkFlightController {
  isFlying(): boolean;
  cancel(): void;
  setLandmarksVisible(visible: boolean): void;
  setSelectedLandmark(landmarkId: string | null): void;
  /**
   * Resolves deck snapping and starts an eased or instant teleport.
   * Returns the resolved FlyTarget so callers can align camera/vehicles.
   */
  startFlight(
    rawTarget: FlyTarget,
    instant: boolean,
    state: PlayerRuntimeState,
    nowMs: number
  ): { readonly target: FlyTarget; readonly appliedInstant: boolean };
  /** Advances an active flight; cancels if deliberate user input occurs. */
  step(
    nowMs: number,
    state: PlayerRuntimeState,
    keyboard: KeyboardInputState,
    joystickActive: boolean,
    jumpAction: boolean,
    blocked: boolean
  ): boolean;
}

/**
 * Owns 3D landmark markers, the selected-landmark ring, and eased landmark
 * fly-to transitions.
 */
export function createLandmarkFlightController(options: LandmarkFlightOptions): LandmarkFlightController {
  const { scene, scope, terrain, spriteTexture, bridgeDeckSurfaces, surfaceHeightAt, onFlightEnd } = options;

  const landmarkPositions = new Map<string, { x: number; y: number; z: number }>();
  for (const landmark of CORRIDOR_LANDMARKS) {
    const point = landmark.viewpoint ?? landmarkWorldPosition(landmark);
    const sample = terrain.sampleElevation(point.x, point.z);
    if (sample.status === 'ok' && sample.elevationMeters !== null) {
      landmarkPositions.set(landmark.id, { x: point.x, y: sample.elevationMeters, z: point.z });
    }
  }

  const markerGeometry = scope.own(new THREE.BufferGeometry());
  markerGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      Array.from(landmarkPositions.values()).flatMap((point) => [point.x, point.y + 26, point.z]),
      3
    )
  );
  const markerMaterial = scope.own(
    new THREE.PointsMaterial({
      map: spriteTexture,
      alphaTest: 0.05,
      color: 0x38bdf8,
      size: 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthTest: true,
    })
  );
  const landmarkMarkers = new THREE.Points(markerGeometry, markerMaterial);
  landmarkMarkers.frustumCulled = false;
  scene.add(landmarkMarkers);

  const selectedRingGeometry = scope.own(new THREE.RingGeometry(4.2, 5.4, 40));
  const selectedRingMaterial = scope.own(
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  );
  const selectedRing = new THREE.Mesh(selectedRingGeometry, selectedRingMaterial);
  selectedRing.rotation.x = -Math.PI / 2;
  selectedRing.visible = false;
  scene.add(selectedRing);

  let flight: {
    fromX: number;
    fromZ: number;
    fromYaw: number;
    target: FlyTarget;
    startedAt: number;
    durationMs: number;
  } | null = null;

  return {
    isFlying: () => flight !== null,
    cancel() {
      flight = null;
    },
    setLandmarksVisible(visible) {
      landmarkMarkers.visible = visible;
      if (!visible) selectedRing.visible = false;
    },
    setSelectedLandmark(landmarkId) {
      const point = landmarkId ? landmarkPositions.get(landmarkId) : undefined;
      if (!point) {
        selectedRing.visible = false;
        return;
      }
      selectedRing.position.set(point.x, point.y + 0.35, point.z);
      selectedRing.visible = landmarkMarkers.visible;
    },
    startFlight(rawTarget, instant, state, nowMs) {
      let target = rawTarget;
      if (rawTarget.snapToBridgeDeck && bridgeDeckSurfaces.length > 0) {
        const snapped = bridgeDeckSnap(bridgeDeckSurfaces, rawTarget.x, rawTarget.z - 14);
        if (snapped) target = { ...rawTarget, x: snapped.x, z: snapped.z };
      }
      state.cameraPitch = target.cameraPitchRadians;
      if (instant) {
        flight = null;
        state.position.x = target.x;
        state.position.z = target.z;
        const rawSurface = surfaceHeightAt(target.x, target.z);
        const surface =
          target.groundYMeters !== undefined
            ? Math.max(rawSurface ?? target.groundYMeters, target.groundYMeters)
            : rawSurface;
        if (surface !== null) {
          state.position.y = surface;
          state.surfaceHeight = surface;
        }
        state.velocity.set(0, 0, 0);
        state.horizontalSpeed = 0;
        state.isGrounded = true;
        state.cameraYaw = target.cameraYaw;
        state.cameraDistance = target.cameraDistanceMeters;
        state.rotationY = target.cameraYaw + Math.PI;
        return { target, appliedInstant: true };
      }
      const distance = Math.hypot(target.x - state.position.x, target.z - state.position.z);
      flight = {
        fromX: state.position.x,
        fromZ: state.position.z,
        fromYaw: state.cameraYaw,
        target,
        startedAt: nowMs,
        durationMs: flyDurationMs(distance),
      };
      return { target, appliedInstant: false };
    },
    step(nowMs, state, keyboard, joystickActive, jumpAction, blocked) {
      if (!flight) return false;
      const userInput =
        keyboard.forward ||
        keyboard.backward ||
        keyboard.left ||
        keyboard.right ||
        keyboard.jump ||
        joystickActive ||
        jumpAction;
      if (userInput || blocked) {
        flight = null;
        onFlightEnd?.(true);
        return false;
      }
      const progress = Math.min(1, (nowMs - flight.startedAt) / flight.durationMs);
      const eased = easeInOutCubic(progress);
      state.position.x = flight.fromX + (flight.target.x - flight.fromX) * eased;
      state.position.z = flight.fromZ + (flight.target.z - flight.fromZ) * eased;
      const surface = surfaceHeightAt(state.position.x, state.position.z);
      const landed =
        progress >= 1 && flight.target.groundYMeters !== undefined
          ? Math.max(surface ?? flight.target.groundYMeters, flight.target.groundYMeters)
          : surface;
      if (landed !== null) {
        state.position.y = landed;
        state.surfaceHeight = landed;
      }
      state.velocity.set(0, 0, 0);
      state.horizontalSpeed = 0;
      state.isGrounded = true;
      state.cameraYaw = interpolateYaw(flight.fromYaw, flight.target.cameraYaw, eased);
      state.rotationY = state.cameraYaw + Math.PI;
      if (progress >= 1) {
        flight = null;
        onFlightEnd?.(false);
        return false;
      }
      return true;
    },
  };
}
