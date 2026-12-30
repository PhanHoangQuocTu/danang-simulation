import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WorldAssetManager, type GltfAssetTransport } from '../loader';

describe('WorldAssetManager', () => {
  it('resolves procedural assets and invokes instance cleanup on dispose', async () => {
    const manager = new WorldAssetManager();
    const onInstanceDispose = vi.fn();
    manager.registerProceduralFactory('procedural.marker', (params) => {
      const group = new THREE.Group();
      group.userData.height = params?.height ?? 1;
      return { object3D: group, dispose: onInstanceDispose };
    });

    const parent = new THREE.Group();
    const instance = await manager.resolve({
      id: 'danang.marker.a',
      visual: { kind: 'procedural', factoryId: 'procedural.marker', params: { height: 12 } },
    });
    parent.add(instance.object3D);

    expect(instance.sourceKind).toBe('procedural');
    expect(instance.usedFallback).toBe(false);
    expect(instance.object3D.userData.height).toBe(12);
    expect(parent.children).toHaveLength(1);

    instance.dispose();
    expect(parent.children).toHaveLength(0);
    expect(onInstanceDispose).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('caches glTF prototypes, clones instances with scale, and disposes shared GPU resources once', async () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial();
    const geoDispose = vi.spyOn(geometry, 'dispose');
    const matDispose = vi.spyOn(material, 'dispose');
    const transportDispose = vi.fn();

    const load = vi.fn(async () => {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(geometry, material));
      return root;
    });
    const transport: GltfAssetTransport = { load, dispose: transportDispose };
    const manager = new WorldAssetManager({ gltfTransport: transport });

    const spec = {
      id: 'danang.bridge.dragon',
      visual: {
        kind: 'gltf' as const,
        uri: '/assets/danang/dragon-bridge.glb',
        draco: true,
        ktx2: true,
        scale: 2,
      },
    };

    const [first, second] = await Promise.all([manager.resolve(spec), manager.resolve(spec)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('/assets/danang/dragon-bridge.glb', { draco: true, ktx2: true });
    expect(manager.hasCachedGltf('/assets/danang/dragon-bridge.glb')).toBe(true);
    expect(first.object3D).not.toBe(second.object3D);
    expect(first.object3D.scale.x).toBe(2);
    expect((geometry as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeDefined();

    // Disposing an instance must NOT dispose the shared prototype resources.
    first.dispose();
    expect(geoDispose).not.toHaveBeenCalled();

    // Disposing the manager frees prototype resources and transport.
    manager.dispose();
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(transportDispose).toHaveBeenCalledTimes(1);
  });

  it('falls back to procedural visual when glTF transport fails', async () => {
    const onFallback = vi.fn();
    const transport: GltfAssetTransport = {
      load: vi.fn(async () => {
        throw new Error('404 Not Found');
      }),
      dispose: vi.fn(),
    };
    const manager = new WorldAssetManager({ gltfTransport: transport, onFallback });
    manager.registerProceduralFactory('procedural.bridge.dragon', () => ({ object3D: new THREE.Group() }));

    const instance = await manager.resolve({
      id: 'danang.bridge.dragon',
      visual: { kind: 'gltf', uri: '/assets/danang/missing.glb' },
      fallbackVisual: { kind: 'procedural', factoryId: 'procedural.bridge.dragon' },
    });

    expect(instance.sourceKind).toBe('procedural');
    expect(instance.usedFallback).toBe(true);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onFallback.mock.calls[0]?.[0]).toBe('danang.bridge.dragon');
    manager.dispose();
  });
});
