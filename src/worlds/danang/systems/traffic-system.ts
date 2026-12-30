import type { SimulationSystem } from '@/engine/core/pipeline';
import type { DragonShowPhase } from '../dragon-show';
import type { GisLayerResult } from '../gis-layer';
import { parseSwingFraction } from '../han-bridge';

export interface TrafficSystemOptions {
  readonly gisLayer: GisLayerResult | null;
  readonly getDuskFactor: () => number;
  readonly getShowPhase: () => DragonShowPhase;
  readonly getClock: () => { readonly dayOfWeek: number; readonly fractionalHours: number };
  readonly getUrlParams: () => URLSearchParams | null;
}

/**
 * Steps ambient OSM-corridor traffic, syncing bridge closures with the Dragon
 * Bridge show schedule and Han Bridge swing schedule.
 */
export function createTrafficSystem(options: TrafficSystemOptions): SimulationSystem {
  return {
    id: 'danang:traffic',
    priority: 45,
    update(dt: number) {
      const traffic = options.gisLayer?.traffic;
      if (!traffic) return;
      const clock = options.getClock();
      const params = options.getUrlParams();
      traffic.update(dt, options.getDuskFactor(), options.getShowPhase() !== 'none', {
        fractionalHours: clock.fractionalHours,
        dayOfWeek: clock.dayOfWeek,
        lightOverride: (params?.get('light') as 'red' | 'green' | null) ?? null,
        swingOverride: params?.get('show') ?? null,
        swingFraction: params ? parseSwingFraction(params) : null,
      });
    },
    dispose() {
      // Traffic instanced meshes are owned by the scene ResourceScope.
    },
  };
}
