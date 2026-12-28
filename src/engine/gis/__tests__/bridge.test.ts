import { describe, expect, it } from 'vitest';
import {
  bridgeClearanceMeters,
  bridgeDeckProfile,
  buildBridgeDeckGeometry,
  buildBridgePiers,
  buildBridgeStructure,
  profileAt,
} from '../bridge';
import type { GisRoad } from '../type';

function bridgeRoad(lengthMeters: number, name: string | null = 'Cầu Test'): GisRoad {
  return {
    osmId: 42,
    highway: 'primary',
    name,
    lanes: 2,
    widthMeters: 14,
    widthProvenance: 'estimated',
    surface: null,
    bridge: true,
    tunnel: false,
    oneway: null,
    points: [
      { x: 0, z: 0 },
      { x: lengthMeters, z: 0 },
    ],
  };
}

const water = () => 0;
const banks = (x: number) => (x < 60 || x > 740 ? 6 : 0);

describe('GIS bridges', () => {
  it('scales visual-estimate clearance with length and OSM layer', () => {
    expect(bridgeClearanceMeters(800, 1)).toBe(12);
    expect(bridgeClearanceMeters(200, 1)).toBe(8);
    expect(bridgeClearanceMeters(100, 1)).toBe(6);
    expect(bridgeClearanceMeters(30, 1)).toBe(4.5);
    expect(bridgeClearanceMeters(200, 2)).toBe(13);
  });

  it('raises the deck over water and lands both ends on the terrain', () => {
    const profile = bridgeDeckProfile(bridgeRoad(800), 1, banks);
    expect(profile).not.toBeNull();
    expect(profile!.points[0]!.deckY).toBeCloseTo(6.08, 5);
    expect(profile!.points[profile!.points.length - 1]!.deckY).toBeCloseTo(6.08, 5);
    const middle = profileAt(profile!, 400);
    // Highest terrain on the run is the 6 m bank; clearance adds 12 m.
    expect(middle.deckY).toBeCloseTo(18, 5);
    expect(middle.deckY).toBeGreaterThan(middle.terrainY + 10);
    for (const point of profile!.points) {
      expect(point.deckY).toBeGreaterThanOrEqual(point.terrainY);
    }
  });

  it('refuses a profile when terrain is missing instead of inventing height', () => {
    expect(bridgeDeckProfile(bridgeRoad(800), 1, () => null)).toBeNull();
  });

  it('builds a deck with parapets above the driving surface', () => {
    const road = bridgeRoad(800);
    const profile = bridgeDeckProfile(road, 1, water)!;
    const deck = buildBridgeDeckGeometry(road, profile);
    expect(deck).not.toBeNull();
    const positions = deck!.attributes.position!;
    let maxY = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < positions.count; i++) {
      maxY = Math.max(maxY, positions.getY(i));
      minY = Math.min(minY, positions.getY(i));
    }
    // Deck at 12 m over water, parapet 0.9 m above, skirt 1.4 m below.
    expect(maxY).toBeCloseTo(12.9, 4);
    expect(minY).toBeLessThan(0);
    expect(deck!.attributes.color).toBeDefined();
    deck!.dispose();
  });

  it('places piers only where the deck stands clear of the terrain', () => {
    const road = bridgeRoad(800);
    const profile = bridgeDeckProfile(road, 1, water)!;
    const { geometry, piers } = buildBridgePiers(road, profile);
    expect(piers).toBeGreaterThan(8);
    expect(geometry).not.toBeNull();
    geometry!.dispose();
    // A short, low bridge over flat land needs no piers.
    const short = bridgeRoad(40);
    const shortProfile = bridgeDeckProfile(short, 1, () => 5)!;
    expect(buildBridgePiers(short, shortProfile).piers).toBe(0);
  });

  it('builds each iconic structure family above the deck', () => {
    const road = bridgeRoad(800);
    const profile = bridgeDeckProfile(road, 1, water)!;
    for (const kind of ['arch', 'cable-stayed', 'suspension'] as const) {
      const structure = buildBridgeStructure(kind, road, profile, [0.8, 0.6, 0.2]);
      expect(structure).not.toBeNull();
      const positions = structure!.attributes.position!;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < positions.count; i++) maxY = Math.max(maxY, positions.getY(i));
      expect(maxY).toBeGreaterThan(profile.maxDeckY + 15);
      expect(structure!.attributes.color).toBeDefined();
      structure!.dispose();
    }
  });
});
