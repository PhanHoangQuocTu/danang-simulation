import * as THREE from 'three';
import type { WorldAssetManager } from '@/engine/assets/loader';

export { createSyntheticRockCatalog } from './catalog/synthetic-rock';
export {
  createDaNangPbrMaterialCatalog,
  generateAsphaltPbrBytes,
  generateBrushedMetalPbrBytes,
  generateConcretePbrBytes,
  generateFacadePbrBytes,
  generateSoftReflectionBytes,
  type DaNangPbrMaterialCatalog,
  type PbrSurfaceMaps,
} from './materials/pbr-library';
export {
  appendBachDangNorthLandmarks,
  appendStaticPedestrian,
  appendTropicalPalm,
  COASTAL_CLOTHING_PALETTE,
  createStylizedPedestrianParts,
  type PropRgb,
  type StylizedPedestrianParts,
} from './props/promenade-props';

/**
 * Registers baseline shared procedural placeholder factories in a
 * `WorldAssetManager` so any `AssetSpec` with a procedural fallback can be
 * instantiated cleanly even before a surveyed `.glb` exists.
 */
export function registerDefaultPlaceholderFactories(manager: WorldAssetManager): void {
  manager.registerProceduralFactory('procedural.placeholder.box', (params) => {
    const width = typeof params?.width === 'number' ? params.width : 2;
    const height = typeof params?.height === 'number' ? params.height : 2;
    const depth = typeof params?.depth === 'number' ? params.depth : 2;
    const color = typeof params?.color === 'number' ? params.color : 0x94a3b8;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = height / 2;
    return {
      object3D: mesh,
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  });
}
