import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import {
  createDaNangPbrMaterialCatalog,
  generateAsphaltPbrBytes,
  generateBrushedMetalPbrBytes,
  generateConcretePbrBytes,
  generateFacadePbrBytes,
  generateSoftReflectionBytes,
} from '../pbr-library';

describe('Centralized Da Nang PBR material library', () => {
  it('produces deterministic procedural surface maps across repeated calls', () => {
    expect(generateAsphaltPbrBytes(16).roughness).toEqual(generateAsphaltPbrBytes(16).roughness);
    expect(generateConcretePbrBytes(16).bump).toEqual(generateConcretePbrBytes(16).bump);
    expect(generateBrushedMetalPbrBytes(16).roughness).toEqual(generateBrushedMetalPbrBytes(16).roughness);
    expect(generateFacadePbrBytes(16).roughness).toEqual(generateFacadePbrBytes(16).roughness);
  });

  it('feathers the bridge water reflection alpha smoothly toward zero at texture edges', () => {
    const size = 32;
    const bytes = generateSoftReflectionBytes(size);
    const alphaAt = (x: number, y: number) => bytes[(y * size + x) * 4 + 3]!;

    const centerAlpha = alphaAt(size / 2, size / 2);
    const cornerAlpha = alphaAt(0, 0);
    const topEdgeAlpha = alphaAt(size / 2, 0);

    expect(centerAlpha).toBeGreaterThan(140);
    expect(cornerAlpha).toBeLessThan(12);
    expect(topEdgeAlpha).toBeLessThan(centerAlpha * 0.2);
  });

  it('creates a shared PBR catalog and disposes all GPU textures cleanly via ResourceScope', () => {
    const scope = new ResourceScope();
    const catalog = createDaNangPbrMaterialCatalog(scope, 16);

    expect(catalog.waterNormalMap.image.width).toBe(16);
    expect(catalog.asphalt.bumpMap.image.width).toBe(16);
    expect(catalog.concrete.roughnessMap.image.width).toBe(16);
    expect(catalog.brushedMetal.roughnessMap.image.width).toBe(16);
    expect(catalog.facade.roughnessMap.image.width).toBe(16);
    expect(catalog.softReflectionMap.image.width).toBe(16);

    expect(() => scope.dispose()).not.toThrow();
  });
});
