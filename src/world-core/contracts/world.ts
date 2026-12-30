import type { WorldEventBus } from '@/engine/core/events';
import type { SimulationSystem, SystemPipeline } from '@/engine/core/pipeline';
import type { ResourceScope } from '@/engine/core/resources';
import type { SurfaceResolver } from '@/engine/spatial/surface';
import type { TerrainProvider } from '@/engine/terrain/type';
import type { AssetSwapRegistry } from './asset';

export interface WorldEvents extends Record<string, unknown> {
  'zone:mounted': { readonly zoneId: string };
  'zone:unmounted': { readonly zoneId: string };
  'world:ready': { readonly worldId: string };
  'world:disposed': { readonly worldId: string };
}

export interface WorldZoneBounds {
  readonly minXMeters: number;
  readonly maxXMeters: number;
  readonly minZMeters: number;
  readonly maxZMeters: number;
}

export interface WorldZoneMetadata {
  readonly id: string;
  readonly version: string;
  readonly labelKey: string;
  readonly bounds: WorldZoneBounds;
  /** True when placements/geometry are tied to verified geographic coordinates. */
  readonly isGeographic: boolean;
}

/**
 * Dependency injection context passed to every `ZoneModule` on mount.
 * `TScene` stays generic so `src/world-core/` remains 100% Three.js-free.
 */
export interface ZoneRegistrationContext<TScene = unknown> {
  readonly scene: TScene;
  readonly scope: ResourceScope;
  readonly terrain: TerrainProvider;
  readonly surfaces: SurfaceResolver;
  readonly pipeline: SystemPipeline;
  readonly assets: AssetSwapRegistry;
  readonly events: WorldEventBus<WorldEvents>;
}

export interface ZoneHandle {
  readonly id: string;
  dispose(): void;
}

/**
 * Self-contained geographic or functional area (e.g. Bach Dang promenade,
 * Dragon Bridge, Han River Bridge, Nga 6 underpass, East Bank).
 */
export interface ZoneModule<TScene = unknown> {
  readonly metadata: WorldZoneMetadata;
  mount(context: ZoneRegistrationContext<TScene>): ZoneHandle | Promise<ZoneHandle>;
}

export interface WorldSpawnPoint {
  readonly id: string;
  readonly labelKey: string;
  readonly position: readonly [number, number, number];
  readonly cameraYawRad: number;
  readonly cameraPitchRad?: number;
  readonly cameraDistanceMeters?: number;
}

/**
 * Composition root contract for any city/world.
 * `WorldExplorer` should depend only on this contract rather than reaching into
 * city-specific internal modules.
 */
export interface WorldDefinition<TScene = unknown> {
  readonly id: string;
  readonly version: string;
  readonly defaultSpawnId: string;
  readonly spawns: readonly WorldSpawnPoint[];
  readonly zones: readonly ZoneModule<TScene>[];
  createTerrainProvider(): TerrainProvider;
  registerAssets?(registry: AssetSwapRegistry): void;
  createSystems?(context: ZoneRegistrationContext<TScene>): readonly SimulationSystem[];
}
