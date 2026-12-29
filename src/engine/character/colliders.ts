/**
 * Static horizontal colliders for ground walking (2026-12-29).
 *
 * The geographic DEM provider has no colliders of its own, so the
 * character walked through railings, benches, trees and walls in the
 * Bach Dang entry segment (owner-reported). Scene builders now
 * register simple XZ colliders for the objects they place, and the
 * character controller resolves penetration with sliding: the
 * position is pushed out along the shortest escape direction, so
 * tangential movement along a wall/railing is preserved.
 *
 * Scope is deliberately ground walking only. Fly-to/tour flights set
 * the position directly and never call the controller, so they are
 * unaffected. Colliders are XZ-only (no height): a railing blocks
 * even while jumping, which also keeps the character out of the
 * river; benches/tables cannot be stood on.
 */
export type StaticCollider =
  | { readonly kind: 'circle'; readonly x: number; readonly z: number; readonly radius: number }
  | {
      readonly kind: 'segment';
      readonly ax: number;
      readonly az: number;
      readonly bx: number;
      readonly bz: number;
      readonly radius: number;
    };

/**
 * Push (x, z) out of every collider it penetrates (expanded by
 * `playerRadius`). Two passes so corners (railing + bench, wall +
 * tree) settle instead of oscillating. The collider list is local
 * to one detailed segment (hundreds of entries); a bounding-box
 * pre-check keeps the per-tick cost negligible without a spatial
 * index.
 */
export function resolveStaticColliders(
  x: number,
  z: number,
  playerRadius: number,
  colliders: readonly StaticCollider[]
): { x: number; z: number } {
  let rx = x;
  let rz = z;
  for (let pass = 0; pass < 2; pass++) {
    for (const collider of colliders) {
      if (collider.kind === 'circle') {
        const minDist = collider.radius + playerRadius;
        const dx = rx - collider.x;
        const dz = rz - collider.z;
        if (Math.abs(dx) > minDist || Math.abs(dz) > minDist) continue;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        if (distSq < 1e-8) {
          // Dead centre: escape east deterministically.
          rx = collider.x + minDist;
          continue;
        }
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) / dist;
        rx += dx * push;
        rz += dz * push;
      } else {
        const minDist = collider.radius + playerRadius;
        const minX = Math.min(collider.ax, collider.bx) - minDist;
        const maxX = Math.max(collider.ax, collider.bx) + minDist;
        const minZ = Math.min(collider.az, collider.bz) - minDist;
        const maxZ = Math.max(collider.az, collider.bz) + minDist;
        if (rx < minX || rx > maxX || rz < minZ || rz > maxZ) continue;
        const abx = collider.bx - collider.ax;
        const abz = collider.bz - collider.az;
        const lengthSq = abx * abx + abz * abz;
        const t =
          lengthSq < 1e-8
            ? 0
            : Math.min(1, Math.max(0, ((rx - collider.ax) * abx + (rz - collider.az) * abz) / lengthSq));
        const closestX = collider.ax + abx * t;
        const closestZ = collider.az + abz * t;
        const dx = rx - closestX;
        const dz = rz - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq >= minDist * minDist) continue;
        if (distSq < 1e-8) {
          // On the segment centreline: escape along its normal.
          const length = Math.sqrt(lengthSq) || 1;
          rx += (-abz / length) * minDist;
          rz += (abx / length) * minDist;
          continue;
        }
        const dist = Math.sqrt(distSq);
        const push = (minDist - dist) / dist;
        rx += dx * push;
        rz += dz * push;
      }
    }
  }
  return { x: rx, z: rz };
}
