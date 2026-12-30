import type * as THREE from 'three';
import { WorldAssetManager, type LoadedAssetInstance } from '@/engine/assets/loader';
import type { TerrainProvider } from '@/engine/terrain/type';
import { registerDefaultPlaceholderFactories } from '@/world-assets';
import type { AssetSwapRegistry } from '@/world-core/contracts/asset';
import {
  applyAssetManifestOverrides,
  fetchDaNangAssetManifest,
  type AssetManifestOverride,
  type DaNangAssetManifest,
} from './asset-manifest';
import { createDaNangAssetRegistry } from './assets';
import { HAN_RIVER_WATER } from './bach-dang';
import type { GisLayerResult } from './gis-layer';
import { APEC_PARK_DOME } from './nga6';

export interface LandmarkAssetMount {
  readonly assetId: string;
  readonly position: readonly [number, number, number];
  readonly rotationYRad: number;
  /** Optional procedural Object3D hidden only once an upgraded glTF mounts. */
  readonly proceduralNode?: THREE.Object3D | null;
}

export type AssetMountPhase = 'procedural' | 'loading' | 'gltf-loaded' | 'fallback';

export interface AssetMountStatus {
  readonly assetId: string;
  readonly phase: AssetMountPhase;
  readonly uri: string | null;
  readonly provenance: string | null;
  readonly reason: string | null;
}

export interface DaNangAssetMountOptions {
  readonly scene: THREE.Scene;
  readonly terrain: TerrainProvider;
  readonly gisLayer: GisLayerResult | null;
  readonly renderer?: THREE.WebGLRenderer;
  readonly registry?: AssetSwapRegistry;
  readonly assetManager?: WorldAssetManager;
  readonly mounts?: readonly LandmarkAssetMount[];
  /** Explicit manifest (for tests or preloaded config); omitted fetches static manifest. */
  readonly manifest?: DaNangAssetManifest | null;
  readonly onStatusChange?: (statuses: readonly AssetMountStatus[]) => void;
}

export interface DaNangAssetMountHandle {
  /** Resolves once manifest fetch + any active glTF swap requests settle. */
  readonly ready: Promise<void>;
  getStatuses(): readonly AssetMountStatus[];
  dispose(): void;
}

function groundedY(terrain: TerrainProvider, x: number, z: number, fallbackY: number): number {
  const sample = terrain.sampleElevation(x, z);
  return sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : fallbackY;
}

/**
 * Computes grounded world anchors for Da Nang's swappable landmark assets.
 * Only geographic worlds expose real landmark anchors; synthetic scenes stay empty.
 */
export function buildDaNangLandmarkMounts(
  terrain: TerrainProvider,
  gisLayer: GisLayerResult | null
): LandmarkAssetMount[] {
  if (!terrain.metadata.isGeographic || !gisLayer) return [];

  const mounts: LandmarkAssetMount[] = [];

  if (gisLayer.bridgeNight.dragonHead) {
    mounts.push({
      assetId: 'danang.bridge.dragon',
      position: [gisLayer.bridgeNight.dragonHead.x, HAN_RIVER_WATER.levelMeters, gisLayer.bridgeNight.dragonHead.z],
      rotationYRad: 0,
    });
  }

  if (gisLayer.bridgeNight.hanSwingPivot) {
    mounts.push({
      assetId: 'danang.bridge.han',
      position: [
        gisLayer.bridgeNight.hanSwingPivot.x,
        gisLayer.bridgeNight.hanSwingPivot.deckY,
        gisLayer.bridgeNight.hanSwingPivot.z,
      ],
      rotationYRad: gisLayer.bridgeNight.hanSwingBaseRotationY,
      proceduralNode: gisLayer.bridgeNight.hanSwing,
    });
  }

  mounts.push({
    assetId: 'danang.landmark.apec-dome',
    position: [APEC_PARK_DOME.x, groundedY(terrain, APEC_PARK_DOME.x, APEC_PARK_DOME.z, 5.1), APEC_PARK_DOME.z],
    rotationYRad: 0,
  });

  if (gisLayer.eastBank) {
    const lb = gisLayer.eastBank.loveBridge.centre;
    mounts.push({
      assetId: 'danang.landmark.love-bridge',
      position: [lb.x, HAN_RIVER_WATER.levelMeters, lb.z],
      rotationYRad: 0,
    });
    mounts.push({
      assetId: 'danang.landmark.marina-ship',
      position: [2865, HAN_RIVER_WATER.levelMeters, -900],
      rotationYRad: 0,
    });
  }

  return mounts;
}

/**
 * Coordinates non-blocking runtime upgrades from procedural placeholders to
 * surveyed `.glb` models declared in `/assets/danang/manifest.json`.
 *
 * Frame 1 always renders immediately using the existing procedural geometry;
 * upgraded models attach asynchronously and hide their placeholder only once
 * fully loaded. Any failure falls back honestly to procedural.
 */
export function mountDaNangUpgradedAssets(options: DaNangAssetMountOptions): DaNangAssetMountHandle {
  const registry = options.registry ?? createDaNangAssetRegistry();
  const ownsManager = !options.assetManager;
  const assetManager = options.assetManager ?? new WorldAssetManager({ renderer: options.renderer });
  if (ownsManager) registerDefaultPlaceholderFactories(assetManager);

  const mounts = options.mounts ?? buildDaNangLandmarkMounts(options.terrain, options.gisLayer);
  const statuses = new Map<string, AssetMountStatus>();
  const mountedInstances: LoadedAssetInstance[] = [];
  const hiddenNodes: THREE.Object3D[] = [];
  let disposed = false;

  for (const mount of mounts) {
    statuses.set(mount.assetId, {
      assetId: mount.assetId,
      phase: 'procedural',
      uri: null,
      provenance: null,
      reason: null,
    });
  }

  const snapshot = (): readonly AssetMountStatus[] => Array.from(statuses.values());
  const notify = () => options.onStatusChange?.(snapshot());

  const run = async (): Promise<void> => {
    const manifest = options.manifest !== undefined ? options.manifest : await fetchDaNangAssetManifest();
    if (disposed) return;

    const overridesById = new Map<string, AssetManifestOverride>();
    if (manifest) {
      const result = applyAssetManifestOverrides(registry, manifest);
      for (const applied of result.applied) overridesById.set(applied.assetId, applied);
    }

    const jobs: Promise<void>[] = [];
    for (const mount of mounts) {
      const spec = registry.get(mount.assetId);
      if (spec?.visual.kind !== 'gltf') continue;

      const overrideMeta = overridesById.get(mount.assetId);
      const uri = spec.visual.uri;
      statuses.set(mount.assetId, {
        assetId: mount.assetId,
        phase: 'loading',
        uri,
        provenance: overrideMeta?.provenance ?? null,
        reason: null,
      });
      notify();

      const job = assetManager
        .resolve({ id: spec.id, visual: spec.visual })
        .then((loaded) => {
          if (disposed) {
            loaded.dispose();
            return;
          }
          const offset = overrideMeta?.offsetMeters ?? [0, 0, 0];
          loaded.object3D.position.set(
            mount.position[0] + offset[0],
            mount.position[1] + offset[1],
            mount.position[2] + offset[2]
          );
          loaded.object3D.rotation.y = mount.rotationYRad + (overrideMeta?.rotationYRad ?? 0);
          options.scene.add(loaded.object3D);
          mountedInstances.push(loaded);

          if (mount.proceduralNode) {
            mount.proceduralNode.visible = false;
            hiddenNodes.push(mount.proceduralNode);
          }

          statuses.set(mount.assetId, {
            assetId: mount.assetId,
            phase: 'gltf-loaded',
            uri,
            provenance: overrideMeta?.provenance ?? null,
            reason: null,
          });
          notify();
        })
        .catch((error: unknown) => {
          if (disposed) return;
          statuses.set(mount.assetId, {
            assetId: mount.assetId,
            phase: 'fallback',
            uri,
            provenance: overrideMeta?.provenance ?? null,
            reason: error instanceof Error ? error.message : 'Asset load failed',
          });
          notify();
        });

      jobs.push(job);
    }

    await Promise.all(jobs);
  };

  const ready = run();

  return {
    ready,
    getStatuses: snapshot,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const instance of mountedInstances.reverse()) instance.dispose();
      mountedInstances.length = 0;
      for (const node of hiddenNodes) node.visible = true;
      hiddenNodes.length = 0;
      if (ownsManager) assetManager.dispose();
    },
  };
}
