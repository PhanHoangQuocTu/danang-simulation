import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh } from 'three';
import { ResourceScope } from '@/engine/core/resources';
import { InteractableRegistry } from '@/engine/interactions/registry';
import { createDaNangScene, resolveSkyDomeRadiusMeters } from '@/worlds/danang/scene';
import { createEnvironmentSystem } from '@/worlds/danang/environment/simulation';
import { danangDemPilotGridInput } from '@/worlds/danang/data/danang-dem-pilot';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { createPlayerState, createWorldRuntime, getActiveTerrainProvider, type WorldBindings } from '../runtime/world';
import { bachDangEntryCameraYaw } from '@/worlds/danang/bach-dang';

const renderer = vi.hoisted(() => ({
  render: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  captureOverview: vi.fn(),
  getDiagnostics: () => ({ calls: 12, triangles: 100, geometries: 20, textures: 2, pixelRatio: 1 }),
}));
vi.mock('@/engine/renderer/webgl', () => ({ createWebGlRenderer: () => renderer }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function canvasContext() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    fillStyle: '',
  } as unknown as CanvasRenderingContext2D);
}

describe('Phase 16 DEM scene and runtime', () => {
  it('builds the DEM scene from the real pilot grid without synthetic colliders', () => {
    canvasContext();
    const scope = new ResourceScope();
    const registry = new InteractableRegistry();
    const provider = new GridDemProvider(danangDemPilotGridInput());
    const world = createDaNangScene(registry, scope, provider);
    // Synthetic fixtures/props omitted in the real world (QA rendered
    // 2026-12-28, P2-2).
    expect(registry.getAll()).toHaveLength(0);
    expect(world.instancedGrass.count).toBe(0);
    expect(world.lanternLights).toHaveLength(0);
    expect(world.characterRig.root.name).toBe('PlayerRoot');
    // No synthetic trees, platforms or manifest rocks in a DEM world:
    // the DEM provider has terrain-only collision, so visual-only
    // colliders the character would fall through are omitted.
    expect(world.treeCrownGroups).toHaveLength(0);
    const rocks: Mesh[] = [];
    world.scene.traverse((object) => {
      if (object.name.startsWith('rock-') && object instanceof Mesh) rocks.push(object);
    });
    expect(rocks).toHaveLength(0);
    // The terrain mesh spans the 7.2 km coverage window at real elevations.
    const terrain = world.scene.children.find(
      (child) => child instanceof Mesh && child.geometry.attributes.position.count === 240 * 240
    );
    expect(terrain).toBeDefined();
    // The fog is far thinner than the synthetic world's, or the 7.2 km
    // terrain would be fully fogged a few hundred metres out.
    expect((world.scene.fog as { density: number }).density).toBeCloseTo(0.00025, 6);
    // Sky dome encloses the coverage window instead of cutting the
    // scene as a disc (QA rendered 2026-12-28, P1-1).
    expect(resolveSkyDomeRadiusMeters(true)).toBe(6000);
    expect(resolveSkyDomeRadiusMeters(false)).toBe(225);
    const sky = world.skyDomeMesh.geometry as { parameters: { radius: number } };
    expect(sky.parameters.radius).toBe(6000);
    // The environment system must keep the DEM base fog density, not
    // re-impose the synthetic one (same QA pass).
    const environment = createEnvironmentSystem(world);
    const state = createPlayerState(provider);
    // Entry spawn faces Dragon Bridge across the Han River
    // (Bach Dang promenade, 2026-12-28), wider initial camera.
    expect(state.cameraYaw).toBeCloseTo(bachDangEntryCameraYaw(), 6);
    expect(state.cameraDistance).toBe(10.5);
    environment.update(
      1,
      0,
      state,
      {
        daylightFactor: 1,
        twilightFactor: 0,
        sunDirection: { x: 0, y: 1, z: 0 },
        phase: 'DAY',
        altitudeDeg: 60,
      } as never,
      null
    );
    expect((world.scene.fog as { density: number }).density).toBeLessThan(0.001);
    scope.dispose();
  });

  it('runs the DEM runtime, grounds the character, and disposes the DEM provider', () => {
    canvasContext();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {
          /* Tests drive nothing here; the runtime only needs the class. */
        }
        disconnect() {
          /* No native observer is allocated in jsdom. */
        }
      }
    );
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      top: 0,
      bottom: 600,
      left: 0,
      right: 800,
      toJSON() {
        return {};
      },
    });
    const bindings: WorldBindings = {
      canvas,
      mapCanvas: document.createElement('canvas'),
      marker: document.createElement('div'),
      cone: document.createElement('div'),
      edge: document.createElement('span'),
      command: vi.fn(),
      device: vi.fn(),
      status: vi.fn(),
      snapshot: vi.fn(),
    };
    const runtime = createWorldRuntime(bindings, { terrainMode: 'dem-pilot', demGrid: danangDemPilotGridInput() });
    const active = getActiveTerrainProvider();
    expect(active.metadata.isGeographic).toBe(true);
    expect(active.metadata.datasetId).toBe('copernicus-dem-glo30-danang-coverage-v2');
    const provider = active;
    const dispose = vi.spyOn(provider, 'dispose');
    runtime.reset();
    runtime.dispose();
    runtime.dispose();
    // The runtime-owned DEM provider is disposed exactly once; the
    // synthetic singleton is never disposed by a runtime.
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(getActiveTerrainProvider().metadata.isGeographic).toBe(false);
  });

  it('keeps the synthetic provider when the runtime gets no terrain options (hook resolves the entry default)', () => {
    canvasContext();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {
          /* Tests drive nothing here; the runtime only needs the class. */
        }
        disconnect() {
          /* No native observer is allocated in jsdom. */
        }
      }
    );
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      top: 0,
      bottom: 600,
      left: 0,
      right: 800,
      toJSON() {
        return {};
      },
    });
    const bindings: WorldBindings = {
      canvas,
      mapCanvas: document.createElement('canvas'),
      marker: document.createElement('div'),
      cone: document.createElement('div'),
      edge: document.createElement('span'),
      command: vi.fn(),
      device: vi.fn(),
      status: vi.fn(),
      snapshot: vi.fn(),
    };
    const runtime = createWorldRuntime(bindings);
    expect(getActiveTerrainProvider().metadata.isGeographic).toBe(false);
    runtime.dispose();
  });
});
