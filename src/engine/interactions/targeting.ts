import * as THREE from 'three';
import { GAME_CONFIG } from '../core/const';
import type { ActiveInteractionTargetState } from '../core/type';
import { evaluateInteractionDistanceAndEligibility, type InteractableRegistry } from './registry';

export const createIdleInteractionTarget = (): ActiveInteractionTargetState => ({
  targetId: null,
  status: 'idle',
  distanceMeters: Number.POSITIVE_INFINITY,
  definition: null,
  isActivated: false,
  interactionCount: 0,
});

export interface InteractionTargetSelector {
  select(camera: THREE.Camera, scene: THREE.Scene, playerPosition: THREE.Vector3): ActiveInteractionTargetState;
}

/**
 * Raycast + forward-cone fallback + blocker-occlusion interaction selector.
 * Reuses scratch vectors/arrays to avoid per-tick GC allocations.
 */
export function createInteractionTargetSelector(
  registry: InteractableRegistry,
  blockerMeshes: THREE.Object3D[]
): InteractionTargetSelector {
  const raycaster = new THREE.Raycaster();
  const blockers = new THREE.Raycaster();
  const center = new THREE.Vector2();
  const forward = new THREE.Vector3();
  const toCandidate = new THREE.Vector3();
  const hits: THREE.Intersection[] = [];
  const blockerHits: THREE.Intersection[] = [];

  return {
    select(camera, scene, playerPosition) {
      camera.updateMatrixWorld();
      scene.updateMatrixWorld();
      raycaster.setFromCamera(center, camera);
      raycaster.near = 0.2;
      raycaster.far = GAME_CONFIG.interaction.maxDetectionDistance;
      hits.length = 0;
      raycaster.intersectObjects(registry.getCandidateMeshes(), false, hits);

      let entry = hits[0] ? registry.get(hits[0].object.userData.interactableId) : undefined;
      if (!entry) {
        camera.getWorldDirection(forward);
        let score = 0.94;
        for (const candidate of registry.getAll()) {
          if (!candidate.definition.enabled || !candidate.object3D.visible) continue;
          toCandidate.copy(candidate.worldAnchor).sub(camera.position);
          const distance = toCandidate.length();
          if (distance < 0.2 || distance > GAME_CONFIG.interaction.maxDetectionDistance) continue;
          const alignment = forward.dot(toCandidate.divideScalar(distance));
          if (alignment > score) {
            score = alignment;
            entry = candidate;
          }
        }
      }

      let next = createIdleInteractionTarget();
      if (entry) {
        toCandidate.copy(entry.worldAnchor).sub(camera.position);
        const distance = toCandidate.length();
        blockerHits.length = 0;
        blockers.set(camera.position, toCandidate.normalize());
        blockers.near = 0.2;
        blockers.far = Math.max(0.25, distance - 0.55);
        blockers.intersectObjects(blockerMeshes, false, blockerHits);
        const eligibility = evaluateInteractionDistanceAndEligibility(
          playerPosition,
          entry,
          distance > 0.3 && blockerHits.length > 0
        );
        next = {
          targetId: entry.definition.id,
          status: eligibility.status,
          distanceMeters: eligibility.distanceMeters,
          definition: entry.definition,
          isActivated: entry.isActivated,
          interactionCount: entry.interactionCount,
        };
      }

      registry.applyHighlight(next.targetId, next.status);
      return next;
    },
  };
}
