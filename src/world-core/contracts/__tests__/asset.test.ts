import { describe, expect, it } from 'vitest';
import { AssetSwapRegistry, type AssetSpec } from '../asset';

const dragonBridgeSpec: AssetSpec = {
  id: 'danang.bridge.dragon',
  version: 1,
  category: 'bridge',
  sourceId: 'osm-danang-bridges',
  visual: {
    kind: 'procedural',
    factoryId: 'procedural.dragon-bridge',
    params: { spanMeters: 666 },
  },
  colliderProfile: 'segment',
  lodDistancesMeters: [150, 600, 2000],
};

describe('AssetSwapRegistry', () => {
  it('registers valid procedural asset specs and filters by category', () => {
    const registry = new AssetSwapRegistry();
    registry.register(dragonBridgeSpec);

    expect(registry.require('danang.bridge.dragon').visual.kind).toBe('procedural');
    expect(registry.listByCategory('bridge')).toHaveLength(1);
    expect(registry.listByCategory('vehicle')).toHaveLength(0);
  });

  it('swaps a procedural visual to a glTF asset while preserving procedural fallback and collider metadata', () => {
    const registry = new AssetSwapRegistry();
    registry.register(dragonBridgeSpec);

    const upgraded = registry.overrideVisual('danang.bridge.dragon', {
      kind: 'gltf',
      uri: '/assets/danang/bridges/dragon-bridge.glb',
      draco: true,
      ktx2: true,
      scale: 1,
    });

    expect(upgraded.visual).toEqual({
      kind: 'gltf',
      uri: '/assets/danang/bridges/dragon-bridge.glb',
      draco: true,
      ktx2: true,
      scale: 1,
    });
    expect(upgraded.fallbackVisual).toEqual(dragonBridgeSpec.visual);
    expect(upgraded.colliderProfile).toBe('segment');

    expect(registry.clearVisualOverride('danang.bridge.dragon')).toBe(true);
    expect(registry.require('danang.bridge.dragon').visual.kind).toBe('procedural');
  });

  it('rejects malformed glTF URIs, non-increasing LOD distances, duplicates, and unknown overrides', () => {
    const registry = new AssetSwapRegistry();
    registry.register(dragonBridgeSpec);

    expect(() => registry.register(dragonBridgeSpec)).toThrow();
    expect(() =>
      registry.overrideVisual('danang.bridge.dragon', {
        kind: 'gltf',
        uri: '/assets/danang/bridges/dragon-bridge.obj',
      })
    ).toThrow();
    expect(() =>
      registry.register({
        ...dragonBridgeSpec,
        id: 'danang.bad-lod',
        lodDistancesMeters: [500, 200],
      })
    ).toThrow();
    expect(() =>
      registry.overrideVisual('danang.unknown', {
        kind: 'procedural',
        factoryId: 'procedural.box',
      })
    ).toThrow();
  });
});
