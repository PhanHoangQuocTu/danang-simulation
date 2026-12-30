import * as THREE from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';

type BvhBufferGeometry = THREE.BufferGeometry & { boundsTree?: MeshBVH };

/**
 * Builds a `MeshBVH` acceleration structure on every indexed/non-indexed mesh
 * geometry in a loaded 3D object tree and binds `acceleratedRaycast` locally
 * on those meshes (without mutating `THREE.Mesh.prototype`).
 */
export function accelerateObjectTreeRaycast(root: THREE.Object3D): number {
  let acceleratedCount = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry as BvhBufferGeometry | undefined;
    if (!geometry?.attributes?.position || geometry.attributes.position.count < 3) return;
    if (!geometry.boundsTree) {
      geometry.boundsTree = new MeshBVH(geometry);
    }
    node.raycast = acceleratedRaycast;
    acceleratedCount++;
  });
  return acceleratedCount;
}

/** Releases BVH references attached to geometries in an object tree. */
export function disposeObjectTreeBvh(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry as BvhBufferGeometry | undefined;
    if (geometry?.boundsTree) {
      geometry.boundsTree = undefined;
    }
  });
}

export interface BvhAccelerationHandle {
  readonly acceleratedMeshes: number;
  dispose(): void;
}

/**
 * Accelerates raycasting across a list of scene objects (e.g. terrain blocker
 * meshes and interactable meshes) and returns a `Disposable` handle for
 * `ResourceScope`.
 */
export function accelerateObjectListRaycast(objects: readonly THREE.Object3D[]): BvhAccelerationHandle {
  const unique = Array.from(new Set(objects));
  let acceleratedMeshes = 0;
  for (const obj of unique) {
    acceleratedMeshes += accelerateObjectTreeRaycast(obj);
  }
  let disposed = false;
  return {
    acceleratedMeshes,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const obj of unique) disposeObjectTreeBvh(obj);
    },
  };
}
