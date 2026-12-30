import { AssetSwapRegistry, type AssetSpec } from '@/world-core/contracts/asset';

/**
 * Canonical asset specs for Da Nang's primary landmarks and corridor features.
 * Each entry starts with its current procedural factory and can be swapped to
 * a surveyed `.glb` asset via `registry.overrideVisual(id, { kind: 'gltf', ... })`
 * without touching placement, collider, or simulation logic.
 */
export const DANANG_CORE_ASSET_SPECS: readonly AssetSpec[] = [
  {
    id: 'danang.bridge.dragon',
    version: 1,
    category: 'bridge',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.bridge.dragon' },
    colliderProfile: 'segment',
    lodDistancesMeters: [250, 900, 3000],
  },
  {
    id: 'danang.bridge.han',
    version: 1,
    category: 'bridge',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.bridge.han-swing' },
    colliderProfile: 'segment',
    lodDistancesMeters: [250, 900, 3000],
  },
  {
    id: 'danang.zone.bach-dang-promenade',
    version: 1,
    category: 'landmark',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.zone.bach-dang' },
    colliderProfile: 'segment',
  },
  {
    id: 'danang.landmark.apec-dome',
    version: 1,
    category: 'landmark',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.landmark.apec-dome' },
    colliderProfile: 'cylinder',
    lodDistancesMeters: [150, 600],
  },
  {
    id: 'danang.landmark.love-bridge',
    version: 1,
    category: 'landmark',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.landmark.love-bridge' },
    colliderProfile: 'segment',
    lodDistancesMeters: [150, 600],
  },
  {
    id: 'danang.landmark.marina-ship',
    version: 1,
    category: 'landmark',
    sourceId: 'osm-danang-roads-buildings',
    visual: { kind: 'procedural', factoryId: 'procedural.landmark.marina-ship' },
    colliderProfile: 'box',
    lodDistancesMeters: [200, 800],
  },
] as const;

export function createDaNangAssetRegistry(): AssetSwapRegistry {
  const registry = new AssetSwapRegistry();
  for (const spec of DANANG_CORE_ASSET_SPECS) {
    registry.register(spec);
  }
  return registry;
}
