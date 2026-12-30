import * as THREE from 'three';
import type { SimulationSystem } from '@/engine/core/pipeline';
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
  readonly rideables: readonly RideableVehicle[];
  readonly getLightingState: () => NightLightingState;
}

/**
 * Synchronizes dusk/night emissive lights, bridge LED color cycling, river
 * reflection tints, rain-wet darkening, and parked/ridden vehicle headlights.
 */
export function createNightLightingSystem(options: NightLightingSystemOptions): SimulationSystem {
  const nightWaterColor = new THREE.Color(0x1d3a44);
  const reflectionTintColor = new THREE.Color();

  return {
    id: 'danang:night-lighting',
    priority: 60,
    update(_dt: number, timestampMs: number) {
      const { nightFactor, duskFactor, wetness } = options.getLightingState();

      // Rain wet darkening: terrain + water darken and shine.
      options.terrainMat.color.setScalar(1 - wetness * 0.38);

      const segmentNight = options.gisLayer?.bachDang?.nightMaterials;
      if (segmentNight?.water) {
        reflectionTintColor.setHex(bridgeNightColorHex(timestampMs / 1000 + 9, 0));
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
        // +9 s phase starts the cycle in blue/green rather than gold.
        const elapsed = timestampMs / 1000 + 9;
        if (bridgeNight.dragonMaterial) {
          bridgeNight.dragonMaterial.emissive.setHex(bridgeNightColorHex(elapsed, 0));
          bridgeNight.dragonMaterial.emissiveIntensity = duskFactor * 0.5;
        }
        if (bridgeNight.hanMaterial) {
          bridgeNight.hanMaterial.emissive.setHex(bridgeNightColorHex(elapsed, 17));
          bridgeNight.hanMaterial.emissiveIntensity = duskFactor * 0.42;
        }
        if (bridgeNight.dragonReflection) {
          bridgeNight.dragonReflection.color.setHex(bridgeNightColorHex(elapsed, 0));
          bridgeNight.dragonReflection.opacity = nightFactor * 0.42;
        }
        if (bridgeNight.hanReflection) {
          bridgeNight.hanReflection.color.setHex(bridgeNightColorHex(elapsed, 17));
          bridgeNight.hanReflection.opacity = nightFactor * 0.36;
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
