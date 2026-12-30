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
      // East-bank quay slab x2886..2916 (east-bank.ts): viewpoints on
      // the slab, not over the 0 m river DEM cells.
      'cau-tinh-yeu': { x: 2910, z: -980 },
      'tuong-ca-chep-hoa-rong': { x: 2908, z: -945 },
      'tau-marina': { x: 2908, z: -900 },
      'pho-di-bo-bach-dang': { x: 2361, z: -880 },
      'green-plaza': { x: 2355, z: -1017 },
      vtv8: { x: 2355, z: -810 },
      'courtyard-by-marriott': { x: 2440, z: -1969 },
      'hilton-da-nang': { x: 2440, z: -2012 },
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

  it('east-bank viewpoints carry the quay-deck groundY override', () => {
    for (const id of ['cau-tinh-yeu', 'tuong-ca-chep-hoa-rong', 'tau-marina']) {
      const landmark = ALL_LANDMARKS.find((l) => l.id === id)!;
      const target = resolveFlyTarget(landmark, coverage, boundary);
      expect(target.groundYMeters).toBe(4.9);
      expect(target.x).toBeGreaterThanOrEqual(2886);
      expect(target.x).toBeLessThanOrEqual(2916);
    }
  });

  it('corridor phase hides My Khe and Tran Thi Ly from built/teleport/tour', () => {
    for (const id of ['bai-bien-my-khe', 'cau-tran-thi-ly', 'cho-han', 'san-bay-quoc-te-da-nang']) {
      const landmark = ALL_LANDMARKS.find((l) => l.id === id)!;
      expect(isBuiltLandmark(landmark)).toBe(false);
      expect(canTeleportToLandmark(landmark)).toBe(false);
      expect(tourRouteLandmarks().map((l) => l.id)).not.toContain(id);
      expect(filterLandmarks(landmark.nameVi).map((l) => l.id)).not.toContain(id);
    }
    // Deep-link slugs still resolve so the notice can name the place.
    expect(findLandmarkBySlug('my-khe')?.id).toBe('bai-bien-my-khe');
    expect(findLandmarkBySlug('hilton')?.id).toBe('hilton-da-nang');
    expect(findLandmarkBySlug('bach-dang')?.id).toBe('pho-di-bo-bach-dang');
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
