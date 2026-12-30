import { describe, expect, it } from 'vitest';
import { DANANG_LANDMARKS } from '@/worlds/danang/data/danang-landmarks';
import {
  ALL_LANDMARKS,
  canTeleportToLandmark,
  filterLandmarks,
  isBuiltLandmark,
  landmarkDistanceMeters,
  resolveFlyTarget,
} from '../landmarks';
import { findLandmarkBySlug, tourRouteLandmarks } from '../tour';
import { deckCorridorCappedHeight } from '@/worlds/danang/terrain-mesh';
import { DRAGON_BRIDGE_DECK_CORRIDOR } from '@/worlds/danang/bach-dang';

const coverage = { minXMeters: -1500, maxXMeters: 5700, minZMeters: -5100, maxZMeters: 2100 };
const boundary = { kind: 'rect' as const, ...coverage };

describe('playtest fix landmarks', () => {
  it('search aliases find nga6 and underpass', () => {
    expect(filterLandmarks('nga6').map((l) => l.id)).toContain('nga-6-cau-rong');
    expect(filterLandmarks('ham').map((l) => l.id)).toContain('ham-bach-dang');
    expect(filterLandmarks('underpass').map((l) => l.id)).toContain('ham-bach-dang');
    expect(findLandmarkBySlug('nga6')?.id).toBe('nga-6-cau-rong');
    expect(findLandmarkBySlug('underpass')?.id).toBe('ham-bach-dang');
    expect(filterLandmarks('apec').map((l) => l.id)).toContain('cong-vien-apec');
    expect(filterLandmarks('tinh yeu').map((l) => l.id)).toContain('cau-tinh-yeu');
    expect(filterLandmarks('marina').map((l) => l.id)).toContain('tau-marina');
    expect(filterLandmarks('ca chep').map((l) => l.id)).toContain('tuong-ca-chep-hoa-rong');
  });

  it('waterfront landmarks teleport to safe promenade viewpoints, built and in coverage', () => {
    const expected: Record<string, { x: number; z: number }> = {
      'cong-vien-apec': { x: 2248, z: -668 },
      'cau-tinh-yeu': { x: 2904, z: -980 },
      'tuong-ca-chep-hoa-rong': { x: 2884, z: -945 },
      'tau-marina': { x: 2894, z: -900 },
    };
    for (const [id, viewpoint] of Object.entries(expected)) {
      const landmark = ALL_LANDMARKS.find((l) => l.id === id)!;
      expect(isBuiltLandmark(landmark)).toBe(true);
      expect(canTeleportToLandmark(landmark)).toBe(true);
      const target = resolveFlyTarget(landmark, coverage, boundary);
      expect(target.x).toBe(viewpoint.x);
      expect(target.z).toBe(viewpoint.z);
      expect(target.snapToBridgeDeck).toBe(false);
    }
  });

  it('out-of-coverage landmarks cannot teleport', () => {
    const linhUng = DANANG_LANDMARKS.find((l) => l.id === 'chua-linh-ung')!;
    expect(canTeleportToLandmark(linhUng)).toBe(false);
    const dragon = DANANG_LANDMARKS.find((l) => l.id === 'cau-rong')!;
    expect(canTeleportToLandmark(dragon)).toBe(true);
  });

  it('tour stops are all built places', () => {
    const route = tourRouteLandmarks();
    expect(route.length).toBeGreaterThanOrEqual(5);
    expect(route.every((l) => isBuiltLandmark(l))).toBe(true);
    expect(route.map((l) => l.id)).not.toContain('cho-con');
  });

  it('extra landmarks teleport to their safe viewpoint', () => {
    const ham = ALL_LANDMARKS.find((l) => l.id === 'ham-bach-dang')!;
    const target = resolveFlyTarget(ham, coverage, boundary);
    expect(target.x).toBe(2362);
    expect(target.z).toBe(-798);
    expect(landmarkDistanceMeters(ham, { x: 2362, z: -798 })).toBeLessThan(300);
  });

  it('dragon deck corridor caps terrain below deck', () => {
    expect(deckCorridorCappedHeight(2700, -685, 22, DRAGON_BRIDGE_DECK_CORRIDOR)).toBeLessThanOrEqual(6.5);
    expect(deckCorridorCappedHeight(2700, -400, 22, DRAGON_BRIDGE_DECK_CORRIDOR)).toBe(22);
  });
});
