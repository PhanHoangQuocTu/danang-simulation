import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { buildEastBank, eastBankGroundYAt, EAST_BANK_QUAY, LOVE_BRIDGE_DECK_Y, LOVE_BRIDGE_SPAWN } from '../east-bank';

describe('east-bank grounding surface (teleport not water 0 m)', () => {
  it('Love Bridge spawn grounds on the quay slab at exactly 4.9 m', () => {
    expect(LOVE_BRIDGE_SPAWN.y).toBe(4.9);
    expect(eastBankGroundYAt(LOVE_BRIDGE_SPAWN.x, LOVE_BRIDGE_SPAWN.z)).toBe(EAST_BANK_QUAY.y);
    expect(eastBankGroundYAt(2900, -945)).toBeGreaterThanOrEqual(EAST_BANK_QUAY.y);
    expect(eastBankGroundYAt(2894, -900)).toBe(EAST_BANK_QUAY.y);
  });

  it('pier deck grounds at 2.2 m along the arc, null in open water', () => {
    expect(LOVE_BRIDGE_DECK_Y).toBe(2.2);
    // Arc centre ~(2864, -1001) and pier end (2835, -1010).
    expect(eastBankGroundYAt(2864, -1001)).toBe(LOVE_BRIDGE_DECK_Y);
    expect(eastBankGroundYAt(2836, -1010)).toBe(LOVE_BRIDGE_DECK_Y);
    expect(eastBankGroundYAt(2800, -1010)).toBeNull();
    expect(eastBankGroundYAt(2864, -950)).toBeNull();
    expect(eastBankGroundYAt(Number.NaN, -980)).toBeNull();
  });

  it('entrance steps ramp between quay and deck', () => {
    const top = eastBankGroundYAt(2911, -980)!;
    const mid = eastBankGroundYAt(2902, -980)!;
    expect(top).toBeCloseTo(EAST_BANK_QUAY.y, 5);
    expect(mid).toBeLessThan(top);
    expect(mid).toBeGreaterThan(LOVE_BRIDGE_DECK_Y);
  });

  it('build exposes groundYAt, promenade lamps/trees and padlocks', () => {
    const scope = new ResourceScope();
    const result = buildEastBank(scope, () => null);
    expect(result.groundYAt(LOVE_BRIDGE_SPAWN.x, LOVE_BRIDGE_SPAWN.z)).toBe(4.9);
    expect(result.counts.padlocks).toBeGreaterThan(100);
    expect(result.counts.heartPosts).toBeGreaterThanOrEqual(6);
    expect(result.counts.promenadeTrees).toBeGreaterThanOrEqual(6);
    expect(result.promenadeLampMaterial.emissiveIntensity).toBeGreaterThan(1);
    const names: string[] = [];
    result.group.traverse((object) => names.push(object.name));
    expect(names).toContain('love-bridge-padlock-shackles');
    expect(names).toContain('love-bridge-entrance-sign');
    scope.dispose();
  });
});
