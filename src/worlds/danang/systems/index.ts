import type * as THREE from 'three';
import { SystemPipeline } from '@/engine/core/pipeline';
import type { ResourceScope } from '@/engine/core/resources';
import type { PbrWaterHandle } from '@/engine/renderer/water';
import type { DragonShowOverride, DragonShowPhase } from '../dragon-show';
import type { GisLayerResult } from '../gis-layer';
import type { RideableVehicle } from '../rideables';
import { createDragonShowSystem } from './dragon-show-system';
import { createHanSwingSystem, type HanSwingPlayerRef } from './han-swing-system';
import { createNightLightingSystem, type NightLightingState } from './night-lighting-system';
import { createTrafficSystem } from './traffic-system';

export interface DaNangCityPipelineOptions {
  readonly scene: THREE.Scene;
  readonly scope: ResourceScope;
  readonly spriteTexture: THREE.Texture;
  readonly terrainMat: THREE.MeshStandardMaterial;
  readonly gisLayer: GisLayerResult | null;
  readonly pbrWater?: PbrWaterHandle | null;
  readonly rideables: readonly RideableVehicle[];
  readonly player: HanSwingPlayerRef;
  readonly showOverride: DragonShowOverride | null;
  readonly getClock: () => { readonly dayOfWeek: number; readonly fractionalHours: number };
  readonly getLightingState: () => NightLightingState;
  readonly getUrlParams: () => URLSearchParams | null;
}

export interface DaNangCityPipelineHandle {
  readonly pipeline: SystemPipeline;
  getShowPhase(): DragonShowPhase;
  getHanSwingAngleRad(): number;
}

/**
 * Composes Da Nang's city-level per-frame simulation systems into one
 * deterministic `SystemPipeline` (dragon show -> traffic -> han swing -> night lighting).
 */
export function createDaNangCityPipeline(options: DaNangCityPipelineOptions): DaNangCityPipelineHandle {
  const pipeline = new SystemPipeline();

  const dragonShow = createDragonShowSystem({
    scene: options.scene,
    scope: options.scope,
    spriteTexture: options.spriteTexture,
    getDragonHead: () => options.gisLayer?.bridgeNight.dragonHead ?? null,
    getClock: options.getClock,
    showOverride: options.showOverride,
  });

  const traffic = createTrafficSystem({
    gisLayer: options.gisLayer,
    getDuskFactor: () => options.getLightingState().duskFactor,
    getShowPhase: () => dragonShow.getPhase(),
    getClock: options.getClock,
    getUrlParams: options.getUrlParams,
  });

  const hanSwing = createHanSwingSystem({
    gisLayer: options.gisLayer,
    player: options.player,
    getClock: options.getClock,
    getUrlParams: options.getUrlParams,
  });

  const nightLighting = createNightLightingSystem({
    terrainMat: options.terrainMat,
    gisLayer: options.gisLayer,
    pbrWater: options.pbrWater,
    rideables: options.rideables,
    getLightingState: options.getLightingState,
  });

  pipeline.register(dragonShow);
  pipeline.register(traffic);
  pipeline.register(hanSwing);
  pipeline.register(nightLighting);

  return {
    pipeline,
    getShowPhase: () => dragonShow.getPhase(),
    getHanSwingAngleRad: () => hanSwing.getAngleRad(),
  };
}

export { createDragonShowSystem, type DragonShowSystemHandle } from './dragon-show-system';
export { createHanSwingSystem, type HanSwingPlayerRef, type HanSwingSystemHandle } from './han-swing-system';
export { createNightLightingSystem, type NightLightingState } from './night-lighting-system';
export { createTrafficSystem } from './traffic-system';
