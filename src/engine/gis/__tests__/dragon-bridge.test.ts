import { describe, expect, it } from 'vitest';
import { bridgeDeckProfile, buildDragonBridgeWithMouth, DRAGON_BRIDGE_SPEC } from '../bridge';
import type { GisRoad } from '../type';

function sampleDragonRoad(reversed = false): GisRoad {
  const start = { x: 2370, z: -728.4 };
  const end = { x: 3129.8, z: -753.7 };
  return {
    osmId: 199383481,
    highway: 'primary',
    name: 'Cầu Rồng',
    lanes: 3,
    widthMeters: 15,
    widthProvenance: 'source',
    surface: 'asphalt',
    bridge: true,
    tunnel: false,
    oneway: 'yes',
    points: reversed ? [end, start] : [start, end],
  };
}

describe('Sculpted Da Nang Dragon Bridge geometry', () => {
  it('builds the 5-pipe round arch, spider frames, hangers, sculpted head, and lotus tail within triangle budget', () => {
    const road = sampleDragonRoad(false);
    const profile = bridgeDeckProfile(road, 1, () => 0.18, {
      targetDeckYMeters: 15.18,
      flatDeck: true,
    })!;
    const result = buildDragonBridgeWithMouth(road, profile, -9);

    const vertexCount = result.geometry.attributes.position!.count;
    const triangleCount = vertexCount / 3;
    expect(triangleCount).toBeGreaterThan(10_000);
    expect(triangleCount).toBeLessThan(60_000);
    expect(result.geometry.attributes.normal!.count).toBe(vertexCount);
    expect(result.geometry.attributes.color!.count).toBe(vertexCount);

    result.geometry.computeBoundingBox();
    const box = result.geometry.boundingBox!;
    // Spans full Dragon Bridge corridor (west lotus tail to east dragon head).
    expect(box.max.x - box.min.x).toBeGreaterThan(640);
    // Continuous 5-pipe arch plunges > 6 m BELOW deck (15.18 m) at the 4 river piers
    // while the main central arch rises well above deck.
    expect(box.min.y).toBeLessThan(15.18 - 6);
    expect(box.max.y).toBeGreaterThan(15.18 + DRAGON_BRIDGE_SPEC.bodyPeakAboveDeckMeters);

    // Mouth nozzle sits at the eastern seaward end, elevated in the dragon jaw (~15-16 m above approach deck).
    expect(result.mouthWorldPosition.x).toBeGreaterThan(3050);
    expect(result.mouthWorldPosition.y).toBeGreaterThan(17);
    expect(result.mouthWorldPosition.y).toBeLessThan(36);
    expect(result.mouthWorldPosition.z).toBeLessThan(-730);
    expect(result.mouthWorldPosition.z).toBeGreaterThan(-780);

    result.geometry.dispose();
  });

  it('always orients the Dragon Head east regardless of OSM road digitisation direction', () => {
    const forward = sampleDragonRoad(false);
    const reversed = sampleDragonRoad(true);
    const pForward = bridgeDeckProfile(forward, 1, () => 0.18, { targetDeckYMeters: 15.18, flatDeck: true })!;
    const pReversed = bridgeDeckProfile(reversed, 1, () => 0.18, { targetDeckYMeters: 15.18, flatDeck: true })!;

    const rForward = buildDragonBridgeWithMouth(forward, pForward, -9);
    const rReversed = buildDragonBridgeWithMouth(reversed, pReversed, 9);

    expect(rReversed.mouthWorldPosition.x).toBeCloseTo(rForward.mouthWorldPosition.x, 1);
    expect(rReversed.mouthWorldPosition.y).toBeCloseTo(rForward.mouthWorldPosition.y, 1);
    expect(rReversed.mouthWorldPosition.z).toBeCloseTo(rForward.mouthWorldPosition.z, 1);

    rForward.geometry.dispose();
    rReversed.geometry.dispose();
  });
});
