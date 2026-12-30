import * as THREE from 'three';
import type { SimulationSystem } from '@/engine/core/pipeline';
import type { PbrWaterHandle } from '@/engine/renderer/water';
import { bridgeNightColorHex } from '../environment/sky-mapping';
import type { GisLayerResult } from '../gis-layer';
import type { RideableVehicle } from '../rideables';

export interface NightLightingState {
  readonly nightFactor: number;
  readonly duskFactor: number;
  readonly wetness: number;
}

export interface NightLightingSystemOptions {
  readonly terrainMat: THREE.MeshStandardMaterial;
  readonly gisLayer: GisLayerResult | null;
  readonly pbrWater?: PbrWaterHandle | null;
  readonly rideables: readonly RideableVehicle[];
  readonly getLightingState: () => NightLightingState;
}

/**
 * Synchronizes dusk/night emissive lights, bridge LED color cycling, PBR water
 * normal-map animation & reflections, rain-wet darkening, and vehicle lights.
 */
export function createNightLightingSystem(options: NightLightingSystemOptions): SimulationSystem {
  const nightWaterColor = new THREE.Color(0x1d3a44);
  const reflectionTintColor = new THREE.Color();
  const dragonDuskGold = new THREE.Color(0xf5b921);
  const dragonLedColor = new THREE.Color();
  const hanLedColor = new THREE.Color();

  return {
    id: 'danang:night-lighting',
    priority: 60,
    update(dt: number, timestampMs: number) {
      const { nightFactor, duskFactor, wetness } = options.getLightingState();

      // Rain wet darkening: terrain + water darken and shine.
      options.terrainMat.color.setScalar(1 - wetness * 0.38);

      // Start Dragon LED cycle on warm gold (offset 0) so initial frames
      // never tint the golden dragon neon green before night falls.
      const elapsed = timestampMs / 1000;
      const dragonColorHex = bridgeNightColorHex(elapsed, 0);
      const hanColorHex = bridgeNightColorHex(elapsed, 17);

      if (options.pbrWater) {
        options.pbrWater.update(dt, {
          nightFactor,
          duskFactor,
          wetness,
          reflectionTintHex: dragonColorHex,
        });
      }

      const segmentNight = options.gisLayer?.bachDang?.nightMaterials;
      if (!options.pbrWater && segmentNight?.water) {
        reflectionTintColor.setHex(dragonColorHex);
        segmentNight.water.color
          .setHex(0xcfe0d8)
          .lerp(nightWaterColor, nightFactor)
          .lerp(reflectionTintColor, nightFactor * 0.16)
          .multiplyScalar(1 - wetness * 0.25);
      }
      if (segmentNight?.lampHead) segmentNight.lampHead.emissiveIntensity = 0.15 + duskFactor * 3;
      if (segmentNight?.lampGlow) segmentNight.lampGlow.opacity = duskFactor * 0.38;
      if (segmentNight?.archStrip) segmentNight.archStrip.emissiveIntensity = 0.35 + duskFactor * 1.3;
      if (segmentNight?.windowGlow) segmentNight.windowGlow.color.setScalar(0.5 + duskFactor * 0.85);
      if (segmentNight?.shopGlow) segmentNight.shopGlow.color.setScalar(0.6 + duskFactor * 0.75);
      if (segmentNight) {
        for (const sign of segmentNight.signGlow) sign.emissiveIntensity = duskFactor * 1.5;
      }

      const eastBank = options.gisLayer?.eastBank;
      if (eastBank) {
        eastBank.heartMaterial.emissiveIntensity = 0.25 + duskFactor * 2.6;
        eastBank.shipWindowMaterial.emissiveIntensity = 0.15 + duskFactor * 2.2;
      }

      const bridgeNight = options.gisLayer?.bridgeNight;
      if (bridgeNight) {
        // Keep Dragon Bridge metallic gold during late afternoon/sunset and
        // smoothly transition into its multi-color LED wash only after dark
        // (`nightFactor`), avoiding green tinting while the sky is still bright.
        if (bridgeNight.dragonMaterial) {
          dragonLedColor.setHex(dragonColorHex);
          bridgeNight.dragonMaterial.emissive.copy(dragonDuskGold).lerp(dragonLedColor, nightFactor);
          bridgeNight.dragonMaterial.emissiveIntensity = nightFactor * 0.5 + duskFactor * (1 - nightFactor) * 0.12;
        }
        if (bridgeNight.hanMaterial) {
          hanLedColor.setHex(hanColorHex);
          bridgeNight.hanMaterial.emissive.copy(hanLedColor);
          bridgeNight.hanMaterial.emissiveIntensity = nightFactor * 0.42;
        }
        if (bridgeNight.dragonReflection) {
          bridgeNight.dragonReflection.color.setHex(dragonColorHex);
          bridgeNight.dragonReflection.opacity = nightFactor * 0.28;
        }
        if (bridgeNight.hanReflection) {
          bridgeNight.hanReflection.color.setHex(hanColorHex);
          bridgeNight.hanReflection.opacity = nightFactor * 0.24;
        }
      }

      for (const rideable of options.rideables) {
        rideable.headlightMaterial.emissiveIntensity = 0.1 + duskFactor * 2.2;
      }
    },
    dispose() {
      // Materials are owned by the scene ResourceScope.
    },
  };
}
