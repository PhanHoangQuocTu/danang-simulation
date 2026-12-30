import type { SimulationSystem } from '@/engine/core/pipeline';
import { HAN_BRIDGE_SPEC } from '@/engine/gis/bridge';
import type { GisLayerResult } from '../gis-layer';
import { hanSwingStateAt, parseSwingFraction } from '../han-bridge';

export interface HanSwingPlayerRef {
  readonly position: { x: number; y: number; z: number };
  rotationY: number;
  cameraYaw: number;
}

export interface HanSwingSystemOptions {
  readonly gisLayer: GisLayerResult | null;
  readonly player: HanSwingPlayerRef;
  readonly getClock: () => { readonly dayOfWeek: number; readonly fractionalHours: number };
  readonly getUrlParams: () => URLSearchParams | null;
}

export interface HanSwingSystemHandle extends SimulationSystem {
  getAngleRad(): number;
}

/**
 * Animates the Han River swing bridge rotating span and barrier arms, carrying
 * any player standing on the moving deck along with the assembly.
 */
export function createHanSwingSystem(options: HanSwingSystemOptions): HanSwingSystemHandle {
  let angleRad = 0;

  return {
    id: 'danang:han-swing',
    priority: 50,
    getAngleRad() {
      return angleRad;
    },
    update(dt: number) {
      const bridgeNight = options.gisLayer?.bridgeNight;
      if (!bridgeNight?.hanSwing) return;

      const clock = options.getClock();
      const params = options.getUrlParams();
      const swing = hanSwingStateAt(
        clock.dayOfWeek,
        clock.fractionalHours,
        params?.get('show') ?? null,
        params ? parseSwingFraction(params) : null
      );
      const delta = swing.angleRad - angleRad;
      const pivot = bridgeNight.hanSwingPivot;

      if (delta !== 0 && pivot) {
        const theta = bridgeNight.hanSwingBaseRotationY + angleRad;
        const dx = options.player.position.x - pivot.x;
        const dz = options.player.position.z - pivot.z;
        const localX = dx * Math.cos(theta) - dz * Math.sin(theta);
        const localZ = dx * Math.sin(theta) + dz * Math.cos(theta);
        if (
          Math.abs(localX) <= HAN_BRIDGE_SPEC.swingSpanMeters / 2 &&
          Math.abs(localZ) <= HAN_BRIDGE_SPEC.widthMeters / 2 &&
          Math.abs(options.player.position.y - pivot.deckY) < 3
        ) {
          options.player.position.x = pivot.x + dx * Math.cos(delta) + dz * Math.sin(delta);
          options.player.position.z = pivot.z - dx * Math.sin(delta) + dz * Math.cos(delta);
          options.player.rotationY += delta;
          options.player.cameraYaw += delta;
        }
      }

      angleRad = swing.angleRad;
      bridgeNight.hanSwing.rotation.y = bridgeNight.hanSwingBaseRotationY + swing.angleRad;

      const armLift = swing.barriersClosed ? 0 : 1.25;
      for (const arm of bridgeNight.hanBarriers) {
        arm.rotation.z += (armLift - arm.rotation.z) * Math.min(1, dt * 2.5);
      }
    },
    dispose() {
      angleRad = 0;
    },
  };
}
