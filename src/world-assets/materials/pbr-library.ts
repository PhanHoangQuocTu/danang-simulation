import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import { generateWaterNormalMapBytes } from '@/engine/renderer/water';

export interface PbrSurfaceMaps {
  readonly bumpMap: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
}

export interface DaNangPbrMaterialCatalog {
  readonly waterNormalMap: THREE.DataTexture;
  readonly asphalt: PbrSurfaceMaps;
  readonly concrete: PbrSurfaceMaps;
  readonly brushedMetal: PbrSurfaceMaps;
  readonly facade: PbrSurfaceMaps;
  readonly softReflectionMap: THREE.DataTexture;
}

/** Deterministic PRNG (Mulberry32) so procedural PBR maps never flicker across reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGrayscaleDataTexture(
  scope: ResourceScope,
  size: number,
  bytes: Uint8Array,
  repeatX: number,
  repeatY: number
): THREE.DataTexture {
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return scope.own(texture);
}

/**
 * Generates seamless tileable asphalt micro-aggregate bump & roughness bytes.
 */
export function generateAsphaltPbrBytes(size = 128): { readonly bump: Uint8Array; readonly roughness: Uint8Array } {
  const bump = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const rand = mulberry32(1082022);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const grain = rand();
      const coarse = Math.sin(twoPi * u * 3 + twoPi * v * 2) * 0.5 + 0.5;
      // Subtle longitudinal wheel-track polish along v.
      const trackPolish = Math.sin(twoPi * u * 2) * 0.5 + 0.5;
      const bVal = Math.round(Math.min(255, Math.max(0, 95 + grain * 120 + coarse * 30)));
      const rVal = Math.round(Math.min(255, Math.max(0, 178 + grain * 42 - trackPolish * 24)));
      const i = (y * size + x) * 4;
      bump[i] = bump[i + 1] = bump[i + 2] = bVal;
      bump[i + 3] = 255;
      roughness[i] = roughness[i + 1] = roughness[i + 2] = rVal;
      roughness[i + 3] = 255;
    }
  }
  return { bump, roughness };
}

/**
 * Generates seamless architectural concrete formwork & aggregate maps.
 */
export function generateConcretePbrBytes(size = 128): { readonly bump: Uint8Array; readonly roughness: Uint8Array } {
  const bump = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const rand = mulberry32(160544);
  const panelStep = Math.max(16, Math.floor(size / 4));
  for (let y = 0; y < size; y++) {
    const seamY = y % panelStep === 0 || y % panelStep === 1;
    for (let x = 0; x < size; x++) {
      const seamX = x % (panelStep * 2) === 0;
      const speck = rand();
      const seamDrop = seamY || seamX ? -55 : 0;
      const bVal = Math.round(Math.min(255, Math.max(0, 148 + (speck - 0.5) * 60 + seamDrop)));
      const rVal = Math.round(Math.min(255, Math.max(0, 196 + (speck - 0.5) * 38 + (seamY ? 20 : 0))));
      const i = (y * size + x) * 4;
      bump[i] = bump[i + 1] = bump[i + 2] = bVal;
      bump[i + 3] = 255;
      roughness[i] = roughness[i + 1] = roughness[i + 2] = rVal;
      roughness[i + 3] = 255;
    }
  }
  return { bump, roughness };
}

/**
 * Generates brushed painted-steel maps for bridge arches, pylons, and railings.
 */
export function generateBrushedMetalPbrBytes(size = 128): {
  readonly bump: Uint8Array;
  readonly roughness: Uint8Array;
} {
  const bump = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const rand = mulberry32(666375);
  const rowBias = new Float32Array(size);
  for (let y = 0; y < size; y++) rowBias[y] = (rand() - 0.5) * 38;
  for (let y = 0; y < size; y++) {
    const streak = rowBias[y]!;
    for (let x = 0; x < size; x++) {
      const fine = (rand() - 0.5) * 18;
      const bVal = Math.round(Math.min(255, Math.max(0, 128 + streak + fine)));
      // Painted steel: semi-gloss roughness around 0.34–0.48.
      const rVal = Math.round(Math.min(255, Math.max(0, 96 + streak * 0.45 + fine)));
      const i = (y * size + x) * 4;
      bump[i] = bump[i + 1] = bump[i + 2] = bVal;
      bump[i + 3] = 255;
      roughness[i] = roughness[i + 1] = roughness[i + 2] = rVal;
      roughness[i + 3] = 255;
    }
  }
  return { bump, roughness };
}

/**
 * Generates architectural glass/wall facade bump & roughness grids so city
 * buildings reflect sunlight and skyline ambiance on window panes instead of
 * shading like matte clay boxes.
 */
export function generateFacadePbrBytes(size = 128): { readonly bump: Uint8Array; readonly roughness: Uint8Array } {
  const bump = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const cell = Math.max(8, Math.floor(size / 8));
  for (let y = 0; y < size; y++) {
    const cy = y % cell;
    const isWindowY = cy >= 2 && cy < cell - 2;
    for (let x = 0; x < size; x++) {
      const cx = x % cell;
      const isWindow = isWindowY && cx >= 2 && cx < cell - 2;
      // Glass panes are slightly recessed (lower bump) and glossy (low roughness).
      const bVal = isWindow ? 90 : 185;
      const rVal = isWindow ? 46 : 212;
      const i = (y * size + x) * 4;
      bump[i] = bump[i + 1] = bump[i + 2] = bVal;
      bump[i + 3] = 255;
      roughness[i] = roughness[i + 1] = roughness[i + 2] = rVal;
      roughness[i + 3] = 255;
    }
  }
  return { bump, roughness };
}

/**
 * Generates a soft-feathered horizontal water reflection shimmer texture
 * (fades smoothly to 0 alpha on all four edges so night bridge reflections
 * never appear as harsh solid rectangles on the river).
 */
export function generateSoftReflectionBytes(size = 128): Uint8Array {
  const bytes = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const dy = (v - 0.5) * 2; // -1..1 across river stretch
    const crossFade = Math.exp(-dy * dy * 6.8);
    // Horizontal ripple bands broken along the water surface.
    const rippleBand = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(v * twoPi * 13) * Math.cos(v * twoPi * 5 + 0.7));
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const dx = (u - 0.5) * 2; // -1..1 along bridge span
      const edgeFade = Math.exp(-dx * dx * 2.2) * Math.max(0, 1 - dx ** 6);
      const shimmer = 0.65 + 0.35 * Math.sin(u * twoPi * 22 + v * twoPi * 4);
      const alpha = Math.min(1, Math.max(0, crossFade * edgeFade * rippleBand * shimmer));
      const i = (y * size + x) * 4;
      bytes[i] = 255;
      bytes[i + 1] = 255;
      bytes[i + 2] = 255;
      bytes[i + 3] = Math.round(alpha * 255);
    }
  }
  return bytes;
}

/**
 * Creates the shared Da Nang PBR texture/material catalog owned by `scope`.
 * Every map is generated deterministically in-memory (0 network round-trips)
 * and reused across bridges, roads, quay walls, buildings, and river water.
 */
export function createDaNangPbrMaterialCatalog(scope: ResourceScope, size = 128): DaNangPbrMaterialCatalog {
  const waterNormalBytes = generateWaterNormalMapBytes(size);
  const waterNormalMap = new THREE.DataTexture(waterNormalBytes, size, size, THREE.RGBAFormat);
  waterNormalMap.wrapS = THREE.RepeatWrapping;
  waterNormalMap.wrapT = THREE.RepeatWrapping;
  waterNormalMap.magFilter = THREE.LinearFilter;
  waterNormalMap.minFilter = THREE.LinearMipmapLinearFilter;
  waterNormalMap.generateMipmaps = true;
  waterNormalMap.needsUpdate = true;
  scope.own(waterNormalMap);

  const asphaltBytes = generateAsphaltPbrBytes(size);
  const concreteBytes = generateConcretePbrBytes(size);
  const metalBytes = generateBrushedMetalPbrBytes(size);
  const facadeBytes = generateFacadePbrBytes(size);

  const softBytes = generateSoftReflectionBytes(size);
  const softReflectionMap = new THREE.DataTexture(softBytes, size, size, THREE.RGBAFormat);
  softReflectionMap.wrapS = THREE.ClampToEdgeWrapping;
  softReflectionMap.wrapT = THREE.ClampToEdgeWrapping;
  softReflectionMap.magFilter = THREE.LinearFilter;
  softReflectionMap.minFilter = THREE.LinearFilter;
  softReflectionMap.needsUpdate = true;
  scope.own(softReflectionMap);

  return {
    waterNormalMap,
    asphalt: {
      bumpMap: makeGrayscaleDataTexture(scope, size, asphaltBytes.bump, 18, 18),
      roughnessMap: makeGrayscaleDataTexture(scope, size, asphaltBytes.roughness, 18, 18),
    },
    concrete: {
      bumpMap: makeGrayscaleDataTexture(scope, size, concreteBytes.bump, 8, 8),
      roughnessMap: makeGrayscaleDataTexture(scope, size, concreteBytes.roughness, 8, 8),
    },
    brushedMetal: {
      bumpMap: makeGrayscaleDataTexture(scope, size, metalBytes.bump, 6, 6),
      roughnessMap: makeGrayscaleDataTexture(scope, size, metalBytes.roughness, 6, 6),
    },
    facade: {
      bumpMap: makeGrayscaleDataTexture(scope, size, facadeBytes.bump, 6, 6),
      roughnessMap: makeGrayscaleDataTexture(scope, size, facadeBytes.roughness, 6, 6),
    },
    softReflectionMap,
  };
}
