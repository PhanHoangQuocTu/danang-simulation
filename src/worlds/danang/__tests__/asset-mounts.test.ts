import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WorldAssetManager, type GltfAssetTransport } from '@/engine/assets/loader';
import { mountDaNangUpgradedAssets } from '../asset-mounts';
import { syntheticTerrainProvider } from '../zones/synthetic-terrain';

describe('mountDaNangUpgradedAssets', () => {
  it('mounts upgraded glTF models at their anchor, hides procedural placeholder, and restores on dispose', async () => {
    const scene = new THREE.Scene();
    const proceduralPlaceholder = new THREE.Group();
    scene.add(proceduralPlaceholder);

    const transport: GltfAssetTransport = {
      load: vi.fn(async () => {
        const model = new THREE.Group();
        model.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial()));
        return model;
      }),
      dispose: vi.fn(),
    };
    const assetManager = new WorldAssetManager({ gltfTransport: transport });

    const handle = mountDaNangUpgradedAssets({
      scene,
      terrain: syntheticTerrainProvider,
      gisLayer: null,
      assetManager,
      mounts: [
        {
          assetId: 'danang.landmark.apec-dome',
          position: [2272, 5.1, -652],
          rotationYRad: 0.25,
          proceduralNode: proceduralPlaceholder,
        },
      ],
      manifest: {
        version: 1,
        worldId: 'danang',
        overrides: [
          {
            assetId: 'danang.landmark.apec-dome',
            uri: '/assets/danang/models/apec-dome.glb',
            draco: true,
            offsetMeters: [1, 0.5, -2],
            rotationYRad: 0.1,
            provenance: 'Surveyed CAD model (MIT)',
          },
        ],
      },
    });

    await handle.ready;

    expect(proceduralPlaceholder.visible).toBe(false);
    expect(scene.children).toHaveLength(2);
    const mounted = scene.children[1]!;
    expect(mounted.position.toArray()).toEqual([2273, 5.6, -654]);
    expect(mounted.rotation.y).toBeCloseTo(0.35, 5);
    expect(handle.getStatuses()).toEqual([
      {
        assetId: 'danang.landmark.apec-dome',
        phase: 'gltf-loaded',
        uri: '/assets/danang/models/apec-dome.glb',
        provenance: 'Surveyed CAD model (MIT)',
        reason: null,
      },
    ]);

    handle.dispose();
    expect(scene.children).toHaveLength(1);
    expect(proceduralPlaceholder.visible).toBe(true);
    assetManager.dispose();
  });

  it('keeps procedural placeholder visible and reports honest fallback status when glTF fails', async () => {
    const scene = new THREE.Scene();
    const proceduralPlaceholder = new THREE.Group();
    scene.add(proceduralPlaceholder);

    const transport: GltfAssetTransport = {
      load: vi.fn(async () => {
        throw new Error('404 Not Found');
      }),
      dispose: vi.fn(),
    };
    const assetManager = new WorldAssetManager({ gltfTransport: transport });

    const handle = mountDaNangUpgradedAssets({
      scene,
      terrain: syntheticTerrainProvider,
      gisLayer: null,
      assetManager,
      mounts: [
        {
          assetId: 'danang.bridge.dragon',
          position: [2790, 0.18, -365],
          rotationYRad: 0,
          proceduralNode: proceduralPlaceholder,
        },
      ],
      manifest: {
        version: 1,
        worldId: 'danang',
        overrides: [
          {
            assetId: 'danang.bridge.dragon',
            uri: '/assets/danang/models/missing.glb',
            provenance: 'Pending model',
          },
        ],
      },
    });

    await handle.ready;

    expect(proceduralPlaceholder.visible).toBe(true);
    expect(scene.children).toHaveLength(1);
    expect(handle.getStatuses()[0]).toMatchObject({
      assetId: 'danang.bridge.dragon',
      phase: 'fallback',
      uri: '/assets/danang/models/missing.glb',
      reason: '404 Not Found',
    });

    handle.dispose();
    assetManager.dispose();
  });

  it('cancels mounting cleanly when disposed before an async glTF load settles', async () => {
    const scene = new THREE.Scene();
    let resolveLoad!: (root: THREE.Object3D) => void;
    const transport: GltfAssetTransport = {
      load: vi.fn(
        () =>
          new Promise<THREE.Object3D>((resolve) => {
            resolveLoad = resolve;
          })
      ),
      dispose: vi.fn(),
    };
    const assetManager = new WorldAssetManager({ gltfTransport: transport });

    const handle = mountDaNangUpgradedAssets({
      scene,
      terrain: syntheticTerrainProvider,
      gisLayer: null,
      assetManager,
      mounts: [{ assetId: 'danang.landmark.marina-ship', position: [2865, 0.18, -900], rotationYRad: 0 }],
      manifest: {
        version: 1,
        worldId: 'danang',
        overrides: [
          {
            assetId: 'danang.landmark.marina-ship',
            uri: '/assets/danang/models/marina.glb',
            provenance: 'Test',
          },
        ],
      },
    });

    handle.dispose();
    resolveLoad(new THREE.Group());
    await handle.ready;

    expect(scene.children).toHaveLength(0);
    assetManager.dispose();
  });
});
