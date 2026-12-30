import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '@/engine/core/const';
import type { PlayerRuntimeState } from '@/engine/core/type';
import type { ElevationSample, TerrainProvider } from '@/engine/terrain/type';
import { createCameraFollowRig } from '../camera-rig';

function createStubTerrain(elevation: number): TerrainProvider {
  const sample: ElevationSample = { status: 'ok', elevationMeters: elevation, terrainElevationMeters: elevation };
  return {
    metadata: {
      datasetId: 'stub',
      sourceId: 'stub',
      version: '1',
      checksumSha256: null,
      crs: 'synthetic-local-meters',
      verticalDatum: 'SYNTHETIC_LOCAL',
      unit: 'meters',
      coverage: { minXMeters: -100, maxXMeters: 100, minZMeters: -100, maxZMeters: 100 },
      widthCells: null,
      heightCells: null,
      resolutionMeters: null,
      noData: null,
      captureDate: null,
      sourceAccuracyMeters: null,
      license: 'MIT',
      attribution: 'Test',
      processingHistory: [],
      purpose: 'test-only',
      isGeographic: false,
    },
    coverage: { minXMeters: -100, maxXMeters: 100, minZMeters: -100, maxZMeters: 100 },
    boundary: { kind: 'circle', radiusMeters: 100 },
    boundaryRadiusMeters: 100,
    spawnPosition: [0, elevation, 0],
    isDisposed: false,
    sampleElevation: () => sample,
    sampleSupportSurface: () => sample,
    resolveHorizontalCollisions: (x, z) => ({ x, z }),
    dispose: () => undefined,
  };
}

function createState(y: number): PlayerRuntimeState {
  return {
    position: new THREE.Vector3(0, y, 0),
    velocity: new THREE.Vector3(),
    horizontalSpeed: 0,
    rotationY: Math.PI,
    isGrounded: true,
    surfaceHeight: y,
    animationState: 'IDLE',
    landingTimer: 0,
    cameraYaw: 0,
    cameraPitch: -0.6, // deliberately pitched down to test floor clamp
    cameraDistance: 8,
    isPointerLocked: false,
    perf: {
      fps: 60,
      avgFrameTimeMs: 16,
      p95FrameTimeMs: 16,
      drawCalls: 0,
      triangles: 0,
      geometriesCount: 0,
      texturesCount: 0,
      jsHeapUsedMb: null,
      pixelRatioActive: 1,
      adaptiveQualityTier: 'ultra',
    },
  };
}

describe('CameraFollowRig', () => {
  it('clamps camera position above terrain, walkable surface, and water floor', () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    const terrain = createStubTerrain(2);
    const state = createState(2);

    const rig = createCameraFollowRig({
      camera,
      terrain,
      surfaceHeightAt: () => 5,
      waterFloorMeters: 6.2,
    });

    rig.snapNextFrame();
    rig.update({
      dt: 0.016,
      nowMs: 1000,
      state,
      targetDistance: 8,
      riding: null,
      isOffRoad: false,
      forceSnap: false,
    });

    expect(camera.position.y).toBeGreaterThanOrEqual(Math.max(5 + GAME_CONFIG.camera.groundClearance, 6.2));
  });

  it('snaps immediately on resetToSpawn without lagging behind', () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    const terrain = createStubTerrain(0);
    const state = createState(0);
    state.cameraPitch = 0.2;
    state.position.set(50, 0, 50);

    const rig = createCameraFollowRig({
      camera,
      terrain,
      surfaceHeightAt: () => 0,
      waterFloorMeters: null,
    });

    rig.resetToSpawn(state, [0, 0, 0]);
    state.position.set(0, 0, 0);
    rig.update({
      dt: 0.016,
      nowMs: 1016,
      state,
      targetDistance: 8,
      riding: null,
      isOffRoad: false,
      forceSnap: false,
    });

    expect(Math.hypot(camera.position.x, camera.position.z)).toBeLessThan(12);
  });
});
