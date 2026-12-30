import type * as THREE from 'three';
import type { WorldDefinition } from '@/world-core/contracts/world';
import { DANANG_CORE_ASSET_SPECS } from './assets';
import { bachDangEntryCameraYaw, bachDangSpawnWorld } from './bach-dang';
import { syntheticTerrainProvider } from './zones/synthetic-terrain';

/**
 * Single public facade & composition root for the Da Nang world.
 *
 * UI shells (`src/modules/WorldExplorer/`) must import Da Nang types and
 * capabilities exclusively through `@/worlds/danang`, never by reaching into
 * internal submodules (`@/worlds/danang/*`).
 */
export function createDaNangWorldDefinition(): WorldDefinition<THREE.Scene> {
  const bachDangSpawn = bachDangSpawnWorld();
  return {
    id: 'danang',
    version: '1.0.0',
    defaultSpawnId: 'bach-dang-promenade',
    spawns: [
      {
        id: 'bach-dang-promenade',
        labelKey: 'spawnBachDang',
        position: [bachDangSpawn.x, 0, bachDangSpawn.z],
        cameraYawRad: bachDangEntryCameraYaw(),
        cameraPitchRad: 0.16,
        cameraDistanceMeters: 10.5,
      },
      {
        id: 'synthetic-origin',
        labelKey: 'spawnSyntheticOrigin',
        position: syntheticTerrainProvider.spawnPosition,
        cameraYawRad: 0,
      },
    ],
    zones: [],
    createTerrainProvider: () => syntheticTerrainProvider,
    registerAssets(registry) {
      for (const spec of DANANG_CORE_ASSET_SPECS) {
        registry.register(spec);
      }
    },
  };
}

export {
  applyAssetManifestOverrides,
  DANANG_ASSET_MANIFEST_URL,
  fetchDaNangAssetManifest,
  type AssetManifestOverride,
  type DaNangAssetManifest,
  type ManifestApplyResult,
} from './asset-manifest';
export {
  buildDaNangLandmarkMounts,
  mountDaNangUpgradedAssets,
  type AssetMountPhase,
  type AssetMountStatus,
  type DaNangAssetMountHandle,
  type LandmarkAssetMount,
} from './asset-mounts';
export { createDaNangAssetRegistry, DANANG_CORE_ASSET_SPECS } from './assets';
export {
  bachDangEntryCameraYaw,
  bachDangGroundLiftMeters,
  bachDangSpawnWorld,
  HAN_RIVER_WATER,
} from './bach-dang';
export {
  getRealDataLoadState,
  loadDanangRealData,
  setRealDataLoadState,
  type DanangGisData,
  type DanangRealData,
  type RealDataLoadState,
} from './data-assets';
export { danangSourceRegistry } from './data-sources';
export {
  DANANG_LANDMARKS,
  DANANG_LANDMARKS_METADATA,
  type DaNangLandmark,
  type LandmarkCategory,
} from './data/danang-landmarks';
export { dragonShowPhaseAt, parseShowOverride, type DragonShowPhase } from './dragon-show';
export { parseEnvironmentOverrides } from './environment/overrides';
export { createEnvironmentSystem } from './environment/simulation';
export { bridgeNightColorHex, nightFactorFromAltitude } from './environment/sky-mapping';
export { calculateDaNangSolarData, getDaNangClockData } from './environment/solar';
export { DANANG_GEO_REFERENCE } from './georeference';
export type { GisLayerResult } from './gis-layer';
export { resolveGisMode, type GisMode } from './gis-mode';
export { buildRideables, type RideableVehicle } from './rideables';
export { createDaNangScene } from './scene';
export { createDaNangSurfaceResolver, isDaNangOffRoad, sampleDaNangSurfaceHeight } from './surfaces';
export { createDaNangCityPipeline, type DaNangCityPipelineHandle } from './systems';
export { resolveTerrainMode, type TerrainMode } from './terrain-mode';
export { INITIAL_INTERACTABLE_FIXTURES } from './zones/fixtures';
export { syntheticTerrainProvider } from './zones/synthetic-terrain';
