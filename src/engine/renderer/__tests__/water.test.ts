import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { computeWaterPbrParams, createPbrWaterMaterial, generateWaterNormalMapBytes } from '../water';

describe('PBR water normal map and material controller', () => {
  it('generates valid unit-length tangent-space normal map bytes with full alpha', () => {
    const size = 32;
    const bytes = generateWaterNormalMapBytes(size);
    expect(bytes).toHaveLength(size * size * 4);

    for (let i = 0; i < bytes.length; i += 4) {
      const nx = (bytes[i]! / 255) * 2 - 1;
      const ny = (bytes[i + 1]! / 255) * 2 - 1;
      const nz = (bytes[i + 2]! / 255) * 2 - 1;
      const len = Math.hypot(nx, ny, nz);
      expect(len).toBeCloseTo(1, 1);
      expect(nz).toBeGreaterThan(0);
      expect(bytes[i + 3]).toBe(255);
    }
  });

  it('increases wave agitation and roughness under rain wetness', () => {
    const calm = computeWaterPbrParams({ nightFactor: 0, duskFactor: 0, wetness: 0 });
    const storm = computeWaterPbrParams({ nightFactor: 0, duskFactor: 0.2, wetness: 1 });

    expect(storm.driftSpeed).toBeGreaterThan(calm.driftSpeed);
    expect(storm.normalScale).toBeGreaterThan(calm.normalScale);
    expect(storm.roughness).toBeGreaterThan(calm.roughness);
  });

  it('animates normal-map UV offset and darkens smoothly from day to night', () => {
    const scope = new ResourceScope();
    const normalMap = scope.own(new THREE.DataTexture(generateWaterNormalMapBytes(16), 16, 16, THREE.RGBAFormat));
    const water = createPbrWaterMaterial(scope, { normalMap });

    water.update(0.05, { nightFactor: 0, duskFactor: 0, wetness: 0 });
    const dayLum = water.material.color.r + water.material.color.g + water.material.color.b;
    const firstOffsetX = normalMap.offset.x;
    expect(firstOffsetX).toBeGreaterThan(0);

    water.update(0.05, { nightFactor: 1, duskFactor: 1, wetness: 0, reflectionTintHex: 0xffb340 });
    const nightLum = water.material.color.r + water.material.color.g + water.material.color.b;
    expect(normalMap.offset.x).toBeGreaterThan(firstOffsetX);
    expect(nightLum).toBeLessThan(dayLum);

    scope.dispose();
  });
});
