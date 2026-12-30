import * as THREE from 'three';
import type { ResourceScope } from '../core/resources';

export interface WaterVisualLighting {
  readonly nightFactor: number;
  readonly duskFactor: number;
  readonly wetness: number;
  readonly reflectionTintHex?: number;
}

export interface PbrWaterOptions {
  readonly normalMap: THREE.Texture;
  readonly albedoMap?: THREE.Texture;
  readonly dayColorHex?: number;
  readonly sunsetColorHex?: number;
  readonly nightColorHex?: number;
  readonly repeatX?: number;
  readonly repeatY?: number;
}

export interface PbrWaterHandle {
  readonly material: THREE.MeshStandardMaterial;
  update(dtSeconds: number, lighting: WaterVisualLighting): void;
  dispose(): void;
}

/**
 * Generates deterministic, seamlessly tileable tangent-space water wave normal
 * map RGBA bytes (multi-octave directional river swells + capillary ripples).
 * Pure function — unit-testable in Node without DOM or WebGL.
 */
export function generateWaterNormalMapBytes(size = 128): Uint8Array {
  const bytes = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;
  const heightAt = (u: number, v: number): number => {
    const a = twoPi * u;
    const b = twoPi * v;
    return (
      Math.sin(a * 2 + b * 3) * 0.36 +
      Math.cos(a * 5 - b * 2) * 0.24 +
      Math.sin(a * 7 + b * 9) * 0.16 +
      Math.cos(a * 11 + b * 6) * 0.11 +
      Math.sin(a * 17 - b * 13) * 0.08 +
      Math.cos(a * 3 + b * 19) * 0.05
    );
  };

  const eps = 1 / size;
  const strength = 1.1;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dhdx = (heightAt(u + eps, v) - heightAt(u - eps, v)) / (2 * eps);
      const dhdy = (heightAt(u, v + eps) - heightAt(u, v - eps)) / (2 * eps);
      const nx = -dhdx * (strength / size) * 14;
      const ny = -dhdy * (strength / size) * 14;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const index = (y * size + x) * 4;
      bytes[index] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      bytes[index + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      bytes[index + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      bytes[index + 3] = 255;
    }
  }
  return bytes;
}

/**
 * Pure water surface PBR roughness & drift speed response to weather/night.
 */
export function computeWaterPbrParams(lighting: WaterVisualLighting): {
  readonly roughness: number;
  readonly metalness: number;
  readonly envMapIntensity: number;
  readonly normalScale: number;
  readonly driftSpeed: number;
} {
  const night = Math.min(1, Math.max(0, lighting.nightFactor));
  const dusk = Math.min(1, Math.max(0, lighting.duskFactor));
  const wetness = Math.min(1, Math.max(0, lighting.wetness));
  return {
    roughness: 0.22 + wetness * 0.08 + night * 0.1,
    metalness: 0.24 - night * 0.12 + dusk * 0.04,
    envMapIntensity: 1.25 - night * 0.95,
    normalScale: Math.max(0.12, 0.24 - night * 0.1 + wetness * 0.14),
    driftSpeed: 0.01 + wetness * 0.012,
  };
}

/**
 * Creates a physically based reflective water material driven by a seamless
 * tangent-space normal map and scene IBL environment reflections.
 */
export function createPbrWaterMaterial(scope: ResourceScope, options: PbrWaterOptions): PbrWaterHandle {
  const dayColor = new THREE.Color(options.dayColorHex ?? 0x2c6e78);
  const sunsetColor = new THREE.Color(options.sunsetColorHex ?? 0x2c4b5c);
  const nightColor = new THREE.Color(options.nightColorHex ?? 0x0b1c29);
  const tintColor = new THREE.Color();
  const normalScaleVec = new THREE.Vector2(0.45, 0.45);

  const normalMap = options.normalMap;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;
  normalMap.repeat.set(options.repeatX ?? 24, options.repeatY ?? 48);

  if (options.albedoMap) {
    options.albedoMap.wrapS = THREE.RepeatWrapping;
    options.albedoMap.wrapT = THREE.RepeatWrapping;
    options.albedoMap.repeat.set((options.repeatX ?? 24) * 0.65, (options.repeatY ?? 48) * 0.65);
  }

  const material = scope.own(
    new THREE.MeshStandardMaterial({
      color: dayColor.clone(),
      map: options.albedoMap ?? null,
      normalMap,
      normalScale: normalScaleVec,
      roughness: 0.16,
      metalness: 0.36,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.96,
    })
  );

  let elapsed = 0;

  return {
    material,
    update(dtSeconds: number, lighting: WaterVisualLighting) {
      const safeDt = Number.isFinite(dtSeconds) ? Math.min(0.1, Math.max(0, dtSeconds)) : 0;
      const params = computeWaterPbrParams(lighting);
      elapsed += safeDt * params.driftSpeed;
      normalMap.offset.set(elapsed % 1, (elapsed * 0.58) % 1);
      if (options.albedoMap) {
        options.albedoMap.offset.set((elapsed * 0.42) % 1, (elapsed * 0.24) % 1);
      }

      const duskBlend = Math.min(1, Math.max(0, lighting.duskFactor * (1 - lighting.nightFactor)));
      const nightBlend = Math.min(1, Math.max(0, lighting.nightFactor));
      const wetness = Math.min(1, Math.max(0, lighting.wetness));

      material.color
        .copy(dayColor)
        .lerp(sunsetColor, duskBlend * 0.65)
        .lerp(nightColor, nightBlend);
      if (lighting.reflectionTintHex !== undefined && nightBlend > 0.05) {
        tintColor.setHex(lighting.reflectionTintHex);
        material.color.lerp(tintColor, nightBlend * 0.14);
      }
      material.color.multiplyScalar(1 - wetness * 0.2);
      material.roughness = params.roughness;
      material.metalness = params.metalness;
      material.envMapIntensity = params.envMapIntensity;
      normalScaleVec.set(params.normalScale, params.normalScale);
    },
    dispose() {
      // Material and textures are owned by ResourceScope.
    },
  };
}
