import { describe, expect, it } from 'vitest';
import {
  bridgeClearanceMeters,
  bridgeDeckHeightAt,
  bridgeDeckSnap,
  bridgeDeckProfile,
  buildBridgeDeckGeometry,
  buildBridgePiers,
  buildBridgeStructure,
  DRAGON_BRIDGE_SPEC,
  dragonBodyRiseAt,
  dragonSpanSupportFractions,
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

  it('builds the dragon variant: thin mustard-gold rib body, head east, tail west', () => {
    const road = bridgeRoad(760);
    const profile = bridgeDeckProfile(road, 1, water)!;
    const structure = buildBridgeStructure('arch', road, profile, [0.95, 0.66, 0.1], {
      variant: 'dragon',
      lateralOffsetMeters: -9,
    })!;
    const positions = structure.attributes.position!;
    const colors = structure.attributes.color!;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minX = Number.POSITIVE_INFINITY;
    let goldVertices = 0;
    let maneVertices = 0;
    for (let i = 0; i < positions.count; i++) {
      maxY = Math.max(maxY, positions.getY(i));
      maxX = Math.max(maxX, positions.getX(i));
      minX = Math.min(minX, positions.getX(i));
      if (colors.getX(i) > 0.72 && colors.getY(i) > 0.45 && colors.getY(i) < 0.7 && colors.getZ(i) < 0.25)
        goldVertices++;
      if (colors.getX(i) > 0.7 && colors.getY(i) < 0.45 && colors.getY(i) > 0.3) maneVertices++;
    }
    // Arch body rises well above the deck; head reaches near the east
    // end, tail near the west end; gold + orange mane are present.
    expect(maxY).toBeGreaterThan(profile.maxDeckY + 30);
    expect(maxX).toBeGreaterThan(700);
    expect(minX).toBeLessThan(60);
    expect(goldVertices).toBeGreaterThan(200);
    expect(maneVertices).toBeGreaterThan(50);
    structure.dispose();
  });

  it('builds the han variant: blue A-pylon, red cables, circular pier', () => {
    const road = bridgeRoad(490);
    const profile = bridgeDeckProfile(road, 1, water)!;
    const structure = buildBridgeStructure('cable-stayed', road, profile, [0.05, 0.32, 0.78], {
      variant: 'han',
    })!;
    const positions = structure.attributes.position!;
    const colors = structure.attributes.color!;
    let maxY = Number.NEGATIVE_INFINITY;
    let blueVertices = 0;
    let redVertices = 0;
    let minY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < positions.count; i++) {
      maxY = Math.max(maxY, positions.getY(i));
      minY = Math.min(minY, positions.getY(i));
      if (colors.getZ(i) > 0.65 && colors.getX(i) < 0.2) blueVertices++;
      if (colors.getX(i) > 0.7 && colors.getY(i) < 0.25) redVertices++;
    }
    expect(maxY).toBeGreaterThan(profile.maxDeckY + 55);
    expect(blueVertices).toBeGreaterThan(100);
    expect(redVertices).toBeGreaterThan(50);
    // Circular pier reaches below the waterline.
    expect(minY).toBeLessThan(0);
    structure.dispose();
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

describe('Dragon Bridge published spec (fidelity v3)', () => {
  it('carries the verified dimensions and span proportions', () => {
    expect(DRAGON_BRIDGE_SPEC.totalLengthMeters).toBe(666);
    expect(DRAGON_BRIDGE_SPEC.widthMeters).toBe(37.5);
    expect(DRAGON_BRIDGE_SPEC.lanes).toBe(6);
    expect(DRAGON_BRIDGE_SPEC.medianWidthMeters).toBe(6);
    expect(DRAGON_BRIDGE_SPEC.sidewalkWidthMeters).toBe(2.5);
    expect([...DRAGON_BRIDGE_SPEC.spansMeters]).toEqual([64.15, 128, 200, 128, 72]);
    expect(DRAGON_BRIDGE_SPEC.structureHeightMeters).toBe(53);
    expect(DRAGON_BRIDGE_SPEC.navigationClearanceMeters).toBe(7);
    expect(DRAGON_BRIDGE_SPEC.bodyTubeCount).toBe(5);
    expect(DRAGON_BRIDGE_SPEC.bodyTubeDiameterMeters).toBe(1.2);
    expect(DRAGON_BRIDGE_SPEC.headLengthMeters).toBe(18.24);
    expect(DRAGON_BRIDGE_SPEC.tailLengthMeters).toBe(19.37);
    const fractions = dragonSpanSupportFractions();
    expect(fractions).toHaveLength(6);
    expect(fractions[0]).toBe(0);
    expect(fractions[5]).toBeCloseTo(1, 9);
    // Main 200 m span is the widest gap between supports.
    const gaps = fractions.slice(1).map((fraction, index) => fraction - fractions[index]!);
    expect(Math.max(...gaps)).toBeCloseTo(200 / 592.15, 6);
  });

  it('sine profile: clear undulation, peaks 25-32 m, troughs near deck', () => {
    const peaks = [dragonBodyRiseAt(0.07), dragonBodyRiseAt(0.29), dragonBodyRiseAt(0.56), dragonBodyRiseAt(0.8)];
    const troughs = [dragonBodyRiseAt(0.15), dragonBodyRiseAt(0.42), dragonBodyRiseAt(0.68), dragonBodyRiseAt(0.9)];
    expect(DRAGON_BRIDGE_SPEC.headCrownAboveDeckMeters).toBeGreaterThan(Math.max(...peaks));
    expect(Math.max(...peaks)).toBeCloseTo(DRAGON_BRIDGE_SPEC.bodyPeakAboveDeckMeters, 5);
    for (const peak of peaks.slice(1)) expect(peak).toBeGreaterThanOrEqual(25);
    for (const trough of troughs) {
      expect(trough).toBeGreaterThanOrEqual(2);
      expect(trough).toBeLessThanOrEqual(4);
    }
    // Amplitude between every adjacent peak/trough is unmistakable.
    for (let i = 0; i < peaks.length; i++) {
      expect(peaks[i]! - troughs[i]!).toBeGreaterThan(10);
    }
    // Smooth sine-like curve: sampled rises/falls alternate.
    const samples = Array.from({ length: 101 }, (_, i) => dragonBodyRiseAt(i / 100));
    let directionChanges = 0;
    for (let i = 2; i < samples.length; i++) {
      const d1 = samples[i - 1]! - samples[i - 2]!;
      const d2 = samples[i]! - samples[i - 1]!;
      if (Math.abs(d1) > 0.01 && Math.abs(d2) > 0.01 && Math.sign(d1) !== Math.sign(d2)) directionChanges++;
    }
    expect(directionChanges).toBeGreaterThanOrEqual(6);
  });

  it('flat iconic deck ignores mid-span terrain bumps; deck height grounds on deck', () => {
    const bumpy = (x: number) => (x < 60 || x > 740 ? 6 : 3 + 4 * Math.abs(Math.sin(x / 37)));
    const profile = bridgeDeckProfile(bridgeRoad(800), 1, bumpy, { targetDeckYMeters: 8.68, flatDeck: true })!;
    for (const d of [200, 300, 400, 500, 600]) {
      expect(profileAt(profile, d).deckY).toBeCloseTo(8.68, 5);
    }
    const surfaces = [{ points: profile.points, halfWidthMeters: 7 }];
    expect(bridgeDeckHeightAt(surfaces, 400, 5)).toBeCloseTo(8.68, 5);
    expect(bridgeDeckHeightAt(surfaces, 400, 40)).toBeNull();
    // Off-centreline landmark point snaps onto the south sidewalk.
    const snapped = bridgeDeckSnap(surfaces, 400, -55)!;
    expect(snapped).not.toBeNull();
    expect(snapped.z).toBeCloseTo(5.8, 5);
    expect(snapped.deckY).toBeCloseTo(8.68, 5);
    expect(bridgeDeckHeightAt(surfaces, snapped.x, snapped.z)).toBeCloseTo(8.68, 5);
    expect(bridgeDeckSnap(surfaces, 400, -500)).toBeNull();
  });

  it('body is a thin central rib: width about 1/10 of deck width', () => {
    const ratio = DRAGON_BRIDGE_SPEC.bodyRibWidthMeters / DRAGON_BRIDGE_SPEC.widthMeters;
    expect(ratio).toBeGreaterThan(0.07);
    expect(ratio).toBeLessThan(0.13);
    // Mass from vertical depth, not width.
    expect(DRAGON_BRIDGE_SPEC.bodyRibDepthMeters).toBeGreaterThan(DRAGON_BRIDGE_SPEC.bodyRibWidthMeters);
    expect(DRAGON_BRIDGE_SPEC.bodyRibWidthMeters).toBeLessThan(DRAGON_BRIDGE_SPEC.medianWidthMeters);
  });

  it('places dragon piers only at span supports and deck at 7 m clearance', () => {
    const road = bridgeRoad(666);
    const profile = bridgeDeckProfile(road, 1, water, { targetDeckYMeters: 0.18 + 7 })!;
    expect(profileAt(profile, 333).deckY).toBeCloseTo(7.18, 5);
    const { geometry, piers } = buildBridgePiers(road, profile, { variant: 'dragon' });
    // Four interior supports of the five published spans.
    expect(piers).toBe(4);
    expect(geometry).not.toBeNull();
    geometry!.dispose();
  });
});
