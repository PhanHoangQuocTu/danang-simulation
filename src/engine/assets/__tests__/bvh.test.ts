import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { accelerateObjectListRaycast, accelerateObjectTreeRaycast, disposeObjectTreeBvh } from '../bvh';

describe('three-mesh-bvh raycast acceleration', () => {
  it('builds MeshBVH boundsTree on mesh geometries, preserves exact raycast hits, and cleans up cleanly', () => {
    const root = new THREE.Group();
    const geometry = new THREE.BoxGeometry(2, 2, 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    root.add(mesh);

    const count = accelerateObjectTreeRaycast(root);
    expect(count).toBe(1);
    expect((geometry as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeDefined();

    root.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(new THREE.Vector3(0.3, 0.2, 5), new THREE.Vector3(0, 0, -1));
    const hits = raycaster.intersectObject(root, true);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.distance).toBeCloseTo(4, 4);

    disposeObjectTreeBvh(root);
    expect((geometry as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeUndefined();
    geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });

  it('accelerates a deduplicated list of scene meshes and disposes cleanly via handle', () => {
    const geoA = new THREE.BoxGeometry(1, 1, 1);
    const geoB = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial();
    const meshA = new THREE.Mesh(geoA, mat);
    const meshB = new THREE.Mesh(geoB, mat);

    const handle = accelerateObjectListRaycast([meshA, meshB, meshA]);
    expect(handle.acceleratedMeshes).toBe(2);
    expect((geoA as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeDefined();
    expect((geoB as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeDefined();

    handle.dispose();
    expect((geoA as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeUndefined();
    expect((geoB as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeUndefined();
    geoA.dispose();
    geoB.dispose();
    mat.dispose();
  });
});
