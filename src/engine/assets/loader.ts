import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { accelerateObjectTreeRaycast, disposeObjectTreeBvh } from './bvh';

export interface ProceduralVisualDescriptor {
  readonly kind: 'procedural';
  readonly factoryId: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}

export interface GltfVisualDescriptor {
  readonly kind: 'gltf';
  readonly uri: string;
  readonly draco?: boolean;
  readonly ktx2?: boolean;
  readonly scale?: number;
}

export type AssetVisualDescriptor = ProceduralVisualDescriptor | GltfVisualDescriptor;

/**
 * Structural subset of `AssetSpec` from `src/world-core/contracts/asset.ts`
 * so `src/engine/` never imports `src/world-core/`.
 */
export interface ResolvableAssetSpec {
  readonly id: string;
  readonly visual: AssetVisualDescriptor;
  readonly fallbackVisual?: ProceduralVisualDescriptor;
}

export interface LoadedAssetInstance {
  readonly assetId: string;
  readonly sourceKind: 'gltf' | 'procedural';
  readonly usedFallback: boolean;
  readonly object3D: THREE.Object3D;
  /** Removes this instance from its parent and frees instance-owned resources. */
  dispose(): void;
}

export interface ProceduralFactoryResult {
  readonly object3D: THREE.Object3D;
  dispose?(): void;
}

export type ProceduralAssetFactory = (
  params: Readonly<Record<string, string | number | boolean>> | undefined
) => ProceduralFactoryResult;

export interface GltfLoadOptions {
  readonly draco: boolean;
  readonly ktx2: boolean;
}

export interface GltfAssetTransport {
  load(uri: string, options: GltfLoadOptions): Promise<THREE.Object3D>;
  dispose(): void;
}

export interface WorldAssetManagerOptions {
  /** Base path for Draco WASM/JS decoders when `draco: true` on a glTF asset. */
  readonly dracoDecoderPath?: string;
  /** Base path for Basis/KTX2 transcoders when `ktx2: true` on a glTF asset. */
  readonly ktx2TranscoderPath?: string;
  /** Optional active WebGLRenderer used by `KTX2Loader.detectSupport()`. */
  readonly renderer?: THREE.WebGLRenderer;
  /** Build `MeshBVH` acceleration structures on loaded glTF prototypes (default true). */
  readonly accelerateRaycast?: boolean;
  /** Injectable glTF transport for testing or custom caching/auth layers. */
  readonly gltfTransport?: GltfAssetTransport;
  /** Invoked when a glTF load fails and the manager falls back to procedural. */
  readonly onFallback?: (assetId: string, uri: string, error: unknown) => void;
}

function createDefaultGltfTransport(
  dracoDecoderPath: string,
  ktx2TranscoderPath: string,
  renderer?: THREE.WebGLRenderer
): GltfAssetTransport {
  const loader = new GLTFLoader();
  let dracoLoader: DRACOLoader | null = null;
  let ktx2Loader: KTX2Loader | null = null;

  return {
    async load(uri, options) {
      if (options.draco && !dracoLoader) {
        dracoLoader = new DRACOLoader();
        dracoLoader.setDecoderPath(dracoDecoderPath);
        loader.setDRACOLoader(dracoLoader);
      }
      if (options.ktx2 && !ktx2Loader) {
        ktx2Loader = new KTX2Loader();
        ktx2Loader.setTranscoderPath(ktx2TranscoderPath);
        if (renderer) ktx2Loader.detectSupport(renderer);
        loader.setKTX2Loader(ktx2Loader);
      }
      const gltf = await loader.loadAsync(uri);
      return gltf.scene;
    },
    dispose() {
      dracoLoader?.dispose();
      dracoLoader = null;
      ktx2Loader?.dispose();
      ktx2Loader = null;
    },
  };
}

function disposeObjectTreeResources(root: THREE.Object3D): void {
  disposeObjectTreeBvh(root);
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of list) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value);
        }
      }
    }
  });

  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}

/**
 * Shared 3D asset loader & prototype cache.
 *
 * - Supports glTF 2.0 + Draco mesh compression + KTX2/Basis GPU textures +
 *   automatic `three-mesh-bvh` raycast acceleration on loaded prototypes.
 * - Owns loaded glTF prototypes (geometry/materials/textures) and hands out
 *   clones so instances borrow GPU resources safely.
 * - Automatically falls back to `spec.fallbackVisual` if a glTF asset fails
 *   to fetch or decode.
 */
export class WorldAssetManager {
  private readonly factories = new Map<string, ProceduralAssetFactory>();
  private readonly gltfPromises = new Map<string, Promise<THREE.Object3D>>();
  private readonly gltfPrototypes = new Map<string, THREE.Object3D>();
  private readonly transport: GltfAssetTransport;
  private readonly accelerateRaycast: boolean;
  private readonly onFallback?: (assetId: string, uri: string, error: unknown) => void;
  private disposed = false;

  constructor(options: WorldAssetManagerOptions = {}) {
    this.transport =
      options.gltfTransport ??
      createDefaultGltfTransport(
        options.dracoDecoderPath ?? '/draco/',
        options.ktx2TranscoderPath ?? '/basis/',
        options.renderer
      );
    this.accelerateRaycast = options.accelerateRaycast ?? true;
    this.onFallback = options.onFallback;
  }

  registerProceduralFactory(factoryId: string, factory: ProceduralAssetFactory): void {
    if (this.disposed) throw new Error('WorldAssetManager is disposed');
    const id = factoryId.trim();
    if (!id) throw new Error('Procedural factory id must be non-empty');
    if (this.factories.has(id)) throw new Error(`Duplicate procedural factory: ${id}`);
    this.factories.set(id, factory);
  }

  listProceduralFactories(): string[] {
    return Array.from(this.factories.keys()).sort();
  }

  hasCachedGltf(uri: string): boolean {
    return this.gltfPrototypes.has(uri);
  }

  async resolve(spec: ResolvableAssetSpec): Promise<LoadedAssetInstance> {
    if (this.disposed) throw new Error('WorldAssetManager is disposed');
    if (spec.visual.kind === 'procedural') {
      return this.instantiateProcedural(spec.id, spec.visual, false);
    }

    try {
      const prototype = await this.loadGltfPrototype(spec.visual);
      if (this.disposed) throw new Error('WorldAssetManager disposed during load');
      const instance = prototype.clone(true);
      if (this.accelerateRaycast) accelerateObjectTreeRaycast(instance);
      if (spec.visual.scale !== undefined && spec.visual.scale !== 1) {
        instance.scale.multiplyScalar(spec.visual.scale);
      }
      instance.name = spec.id;
      let instanceDisposed = false;
      return {
        assetId: spec.id,
        sourceKind: 'gltf',
        usedFallback: false,
        object3D: instance,
        dispose() {
          if (instanceDisposed) return;
          instanceDisposed = true;
          instance.removeFromParent();
        },
      };
    } catch (error) {
      if (!spec.fallbackVisual || this.disposed) throw error;
      this.onFallback?.(spec.id, spec.visual.uri, error);
      return this.instantiateProcedural(spec.id, spec.fallbackVisual, true);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const prototype of this.gltfPrototypes.values()) {
      disposeObjectTreeResources(prototype);
    }
    this.gltfPrototypes.clear();
    this.gltfPromises.clear();
    this.factories.clear();
    this.transport.dispose();
  }

  private instantiateProcedural(
    assetId: string,
    visual: ProceduralVisualDescriptor,
    usedFallback: boolean
  ): LoadedAssetInstance {
    const factory = this.factories.get(visual.factoryId);
    if (!factory) {
      throw new Error(`Missing procedural factory "${visual.factoryId}" for asset "${assetId}"`);
    }
    const built = factory(visual.params);
    built.object3D.name = assetId;
    let instanceDisposed = false;
    return {
      assetId,
      sourceKind: 'procedural',
      usedFallback,
      object3D: built.object3D,
      dispose() {
        if (instanceDisposed) return;
        instanceDisposed = true;
        built.object3D.removeFromParent();
        built.dispose?.();
      },
    };
  }

  private loadGltfPrototype(visual: GltfVisualDescriptor): Promise<THREE.Object3D> {
    const cached = this.gltfPrototypes.get(visual.uri);
    if (cached) return Promise.resolve(cached);

    const inflight = this.gltfPromises.get(visual.uri);
    if (inflight) return inflight;

    const promise = this.transport
      .load(visual.uri, { draco: visual.draco ?? false, ktx2: visual.ktx2 ?? false })
      .then((scene) => {
        if (this.disposed) {
          disposeObjectTreeResources(scene);
          throw new Error('WorldAssetManager disposed during load');
        }
        if (this.accelerateRaycast) accelerateObjectTreeRaycast(scene);
        this.gltfPrototypes.set(visual.uri, scene);
        this.gltfPromises.delete(visual.uri);
        return scene;
      })
      .catch((error) => {
        this.gltfPromises.delete(visual.uri);
        throw error;
      });

    this.gltfPromises.set(visual.uri, promise);
    return promise;
  }
}
