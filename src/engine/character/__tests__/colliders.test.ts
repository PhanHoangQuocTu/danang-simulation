import { describe, expect, it } from 'vitest';
import { resolveStaticColliders, type StaticCollider } from '../colliders';

const RADIUS = 0.38;

describe('static colliders (Bach Dang v4)', () => {
  it('stops the character at a railing segment instead of crossing into the river', () => {
    const railing: StaticCollider[] = [{ kind: 'segment', ax: 10, az: -50, bx: 10, bz: 50, radius: 0.16 }];
    // Walking east through the railing line ends west of it.
    const resolved = resolveStaticColliders(9.8, 0, RADIUS, railing);
    expect(resolved.x).toBeLessThan(10);
    expect(resolved.x).toBeCloseTo(10 - 0.16 - RADIUS, 6);
    expect(resolved.z).toBe(0);
  });

  it('slides along a wall: tangential movement is preserved', () => {
    const wall: StaticCollider[] = [{ kind: 'segment', ax: 0, az: -50, bx: 0, bz: 50, radius: 0.25 }];
    const resolved = resolveStaticColliders(0.4, 12.5, RADIUS, wall);
    expect(resolved.x).toBeCloseTo(0.25 + RADIUS, 6);
    expect(resolved.z).toBe(12.5);
  });

  it('blocks on a bench/tree circle and pushes out radially', () => {
    const tree: StaticCollider[] = [{ kind: 'circle', x: 5, z: 5, radius: 0.45 }];
    const resolved = resolveStaticColliders(5.4, 5, RADIUS, tree);
    expect(Math.hypot(resolved.x - 5, resolved.z - 5)).toBeCloseTo(0.45 + RADIUS, 6);
    expect(resolved.x).toBeGreaterThan(5);
  });

  it('leaves a free position untouched (spawn not stuck)', () => {
    const colliders: StaticCollider[] = [
      { kind: 'circle', x: 20, z: 20, radius: 0.45 },
      { kind: 'segment', ax: 30, az: -50, bx: 30, bz: 50, radius: 0.16 },
    ];
    expect(resolveStaticColliders(0, 0, RADIUS, colliders)).toEqual({ x: 0, z: 0 });
  });

  it('settles in a corner of two colliders', () => {
    const corner: StaticCollider[] = [
      { kind: 'segment', ax: 10, az: -50, bx: 10, bz: 50, radius: 0.16 },
      { kind: 'segment', ax: -50, az: 10, bx: 10, bz: 10, radius: 0.16 },
    ];
    const resolved = resolveStaticColliders(9.8, 9.8, RADIUS, corner);
    expect(resolved.x).toBeLessThanOrEqual(10 - 0.16 - RADIUS + 1e-6);
    expect(resolved.z).toBeLessThanOrEqual(10 - 0.16 - RADIUS + 1e-6);
  });
});
