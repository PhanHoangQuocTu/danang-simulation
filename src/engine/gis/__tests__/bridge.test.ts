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
  HAN_BRIDGE_SPEC,
  buildHanSwingAssemblyGeometry,
  hanApproachPierDistances,
  hanStayCables,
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

  it('builds the dragon variant: mustard-gold rib body, head east, tail west', () => {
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

  it('dragon head stays east even when the OSM run is digitised westbound', () => {
    const road = {
      ...bridgeRoad(760),
      points: [
        { x: 760, z: 0 },
        { x: 0, z: 0 },
      ],
    };
    const profile = bridgeDeckProfile(road, 1, water)!;
    const structure = buildBridgeStructure('arch', road, profile, [0.95, 0.66, 0.1], {
      variant: 'dragon',
      lateralOffsetMeters: 9,
    })!;
    const positions = structure.attributes.position!;
    const colors = structure.attributes.color!;
    // Unique sculpted head features (ivory fangs: near-white R>0.9, G>0.85, B>0.7) stay at the east end.
    let headCount = 0;
    let headX = 0;
    for (let i = 0; i < positions.count; i++) {
      if (colors.getX(i) > 0.9 && colors.getY(i) > 0.85 && colors.getZ(i) > 0.7) {
        headCount++;
        headX += positions.getX(i);
      }
    }
    expect(headCount).toBeGreaterThan(0);
    expect(headX / headCount).toBeGreaterThan(680);
    structure.dispose();
  });

  it('dragon deck: brick sidewalk only at the outer edge, grey median shoulder', () => {
    const road = bridgeRoad(760);
    const profile = bridgeDeckProfile(road, 1, water)!;
    const deck = buildBridgeDeckGeometry(road, profile, { variant: 'dragon', lateralOffsetMeters: -9 })!;
    const positions = deck.attributes.position!;
    const colors = deck.attributes.color!;
    let brickOuter = 0;
    let brickMedianSide = 0;
    let greyMedianSide = 0;
    for (let i = 0; i < positions.count; i++) {
      const isBrick = Math.abs(colors.getX(i) - 0.76) < 0.02 && Math.abs(colors.getY(i) - 0.44) < 0.02;
      const isMedianGrey = Math.abs(colors.getX(i) - 0.4) < 0.02 && Math.abs(colors.getY(i) - 0.42) < 0.02;
      // Eastbound run: outer (south) edge is +z, median side is -z.
      if (isBrick && positions.getZ(i) > 3) brickOuter++;
      if (isBrick && positions.getZ(i) < -3) brickMedianSide++;
      if (isMedianGrey && positions.getZ(i) < -3) greyMedianSide++;
    }
    expect(brickOuter).toBeGreaterThan(0);
    expect(brickMedianSide).toBe(0);
    expect(greyMedianSide).toBeGreaterThan(0);
    deck.dispose();
  });

  it('builds the han static structure: circular pier below water, no pylon', () => {
    const road = bridgeRoad(495);
    const profile = bridgeDeckProfile(road, 1, water, { targetDeckYMeters: 11.18, flatDeck: true })!;
    const structure = buildBridgeStructure('cable-stayed', road, profile, [0.05, 0.32, 0.78], {
      variant: 'han',
      hanPivotDistanceMeters: 153 + HAN_BRIDGE_SPEC.swingSpanMeters / 2,
    })!;
    const positions = structure.attributes.position!;
    let maxY = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < positions.count; i++) {
      maxY = Math.max(maxY, positions.getY(i));
      minY = Math.min(minY, positions.getY(i));
    }
    // Circular pier reaches below the waterline; the static part
    // stays below lamp height — pylon/cables rotate with the span.
    expect(minY).toBeLessThan(0);
    expect(maxY).toBeLessThan(profile.maxDeckY + 9);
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

  it('through-deck sine profile: 3 soaring river arches above deck, 4 troughs plunging below deck at piers', () => {
    const peaks = [dragonBodyRiseAt(0.2164), dragonBodyRiseAt(0.4934), dragonBodyRiseAt(0.7703)];
    const pierTroughs = dragonSpanSupportFractions()
      .slice(1, -1)
      .map((f) => dragonBodyRiseAt(f));
    expect(DRAGON_BRIDGE_SPEC.headCrownAboveDeckMeters).toBeGreaterThan(Math.max(...peaks));
    expect(Math.max(...peaks)).toBeCloseTo(DRAGON_BRIDGE_SPEC.bodyPeakAboveDeckMeters, 5);
    for (const peak of peaks) expect(peak).toBeGreaterThanOrEqual(22);
    // All 4 interior pier valleys plunge cleanly BELOW the bridge deck into the river piers.
    for (const trough of pierTroughs) {
      expect(trough).toBeLessThanOrEqual(-6);
      expect(trough).toBeGreaterThanOrEqual(-10);
    }
    // Amplitude between every arch peak and adjacent under-deck valley is dramatic.
    for (let i = 0; i < peaks.length; i++) {
      expect(peaks[i]! - pierTroughs[i]!).toBeGreaterThan(28);
    }
    // Smooth continuous wave weaving above and below deck: sampled rises/falls alternate.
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
    expect(snapped.z).toBeCloseTo(5.4, 5); // sidewalk centre inset 1.6m
    expect(snapped.deckY).toBeCloseTo(8.68, 5);
    expect(bridgeDeckHeightAt(surfaces, snapped.x, snapped.z)).toBeCloseTo(8.68, 5);
    expect(bridgeDeckSnap(surfaces, 400, -500)).toBeNull();
  });

  it('body is a central rib: width about 1/8 of deck width, inside the median', () => {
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

describe('Han River Bridge published spec (rebuild 2026-12-29)', () => {
  it('carries the verified dimensions: 487.7 m, 12.9 m wide, 122.7 m swing, 11x33 m approaches', () => {
    expect(HAN_BRIDGE_SPEC.totalLengthMeters).toBe(487.7);
    expect(HAN_BRIDGE_SPEC.widthMeters).toBe(12.9);
    expect(HAN_BRIDGE_SPEC.lanes).toBe(2);
    expect(HAN_BRIDGE_SPEC.approachSpanCount).toBe(11);
    expect(HAN_BRIDGE_SPEC.approachSpanMeters).toBe(33);
    expect(HAN_BRIDGE_SPEC.swingSpanMeters).toBe(122.7);
    expect(HAN_BRIDGE_SPEC.navigationClearanceMeters).toBe(25);
    // Cross-section sums to the published width.
    const crossSection = HAN_BRIDGE_SPEC.carriagewayWidthMeters + 2 * HAN_BRIDGE_SPEC.sidewalkWidthMeters + 0.5;
    expect(crossSection).toBeCloseTo(HAN_BRIDGE_SPEC.widthMeters, 9);
    // Fixed spans + swing span account for the total length.
    const accounted =
      HAN_BRIDGE_SPEC.approachSpanCount * HAN_BRIDGE_SPEC.approachSpanMeters + HAN_BRIDGE_SPEC.swingSpanMeters;
    expect(Math.abs(accounted - HAN_BRIDGE_SPEC.totalLengthMeters)).toBeLessThan(2.5);
  });

  it('stay cables fan symmetrically: both half-spans, both edges, rising heights', () => {
    const cables = hanStayCables();
    expect(cables).toHaveLength(HAN_BRIDGE_SPEC.stayAnchorDistancesMeters.length * 4);
    for (const cable of cables) {
      // Mirror across the pivot and across the centreline exists.
      expect(
        cables.some(
          (other) =>
            other.deckAlongMeters === -cable.deckAlongMeters &&
            other.deckLateralMeters === cable.deckLateralMeters &&
            other.pylonHeightMeters === cable.pylonHeightMeters
        )
      ).toBe(true);
      expect(
        cables.some(
          (other) =>
            other.deckAlongMeters === cable.deckAlongMeters &&
            other.deckLateralMeters === -cable.deckLateralMeters &&
            other.pylonHeightMeters === cable.pylonHeightMeters
        )
      ).toBe(true);
      // Anchors stay on the swing deck, inside the railing.
      expect(Math.abs(cable.deckAlongMeters)).toBeLessThan(HAN_BRIDGE_SPEC.swingSpanMeters / 2);
      expect(Math.abs(cable.deckLateralMeters)).toBeLessThan(HAN_BRIDGE_SPEC.widthMeters / 2);
      expect(cable.pylonHeightMeters).toBeLessThan(HAN_BRIDGE_SPEC.pylonHeightAboveDeckMeters);
    }
    // Fan: farther deck anchor = higher pylon anchor.
    const byReach = [...HAN_BRIDGE_SPEC.stayAnchorDistancesMeters].map(
      (reach) => cables.find((cable) => cable.deckAlongMeters === reach)!.pylonHeightMeters
    );
    for (let i = 1; i < byReach.length; i++) expect(byReach[i]!).toBeGreaterThan(byReach[i - 1]!);
  });

  it('approach piers sit on the 33 m grid anchored at the swing end, never under the swing span', () => {
    // OSM dataset runs: west approach 153 m, east approach 219 m.
    const west = hanApproachPierDistances(153, 'end');
    expect(west).toEqual([21, 54, 87, 120]);
    const east = hanApproachPierDistances(219, 'start');
    expect(east).toEqual([33, 66, 99, 132, 165, 198]);
    for (const distances of [west, east]) {
      for (let i = 1; i < distances.length; i++) {
        expect(distances[i]! - distances[i - 1]!).toBe(33);
      }
    }
  });

  it('swing assembly is one 122.7 x 12.9 m group: deck, A-pylon, red cables, crown', () => {
    const geometry = buildHanSwingAssemblyGeometry();
    const positions = geometry.attributes.position!;
    const colors = geometry.attributes.color!;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let blueVertices = 0;
    let redVertices = 0;
    let whiteVertices = 0;
    for (let i = 0; i < positions.count; i++) {
      minX = Math.min(minX, positions.getX(i));
      maxX = Math.max(maxX, positions.getX(i));
      // Deck-level width only: the turntable disc below the deck is
      // wider than the deck, like the real circular pier.
      if (positions.getY(i) > -1.55) {
        minZ = Math.min(minZ, positions.getZ(i));
        maxZ = Math.max(maxZ, positions.getZ(i));
      }
      maxY = Math.max(maxY, positions.getY(i));
      if (colors.getZ(i) > 0.65 && colors.getX(i) < 0.2) blueVertices++;
      if (colors.getX(i) > 0.7 && colors.getY(i) < 0.25) redVertices++;
      if (colors.getX(i) > 0.88 && colors.getY(i) > 0.88 && colors.getZ(i) > 0.88) whiteVertices++;
    }
    // Exact spec footprint (edge-light strip adds centimetres).
    expect(maxX - minX).toBeCloseTo(HAN_BRIDGE_SPEC.swingSpanMeters, 0);
    expect(maxZ - minZ).toBeGreaterThan(HAN_BRIDGE_SPEC.widthMeters - 0.1);
    expect(maxZ - minZ).toBeLessThan(HAN_BRIDGE_SPEC.widthMeters + 0.3);
    // Pylon + crown rise well above the deck; blue pylon, red
    // cables, white railings all present.
    expect(maxY).toBeGreaterThan(HAN_BRIDGE_SPEC.pylonHeightAboveDeckMeters + HAN_BRIDGE_SPEC.crownHeightMeters - 1);
    expect(blueVertices).toBeGreaterThan(100);
    expect(redVertices).toBeGreaterThan(100);
    expect(whiteVertices).toBeGreaterThan(100);
    geometry.dispose();
  });

  it('approach deck is spec width and flat; swing run has no static deck or piers', () => {
    const road = bridgeRoad(219);
    const profile = bridgeDeckProfile(road, 1, water, { targetDeckYMeters: 11.18, flatDeck: true })!;
    for (const d of [60, 110, 160]) expect(profileAt(profile, d).deckY).toBeCloseTo(11.18, 5);
    const deck = buildBridgeDeckGeometry(road, profile, { variant: 'han', hanRole: 'approach-east' })!;
    const positions = deck.attributes.position!;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < positions.count; i++) {
      minZ = Math.min(minZ, positions.getZ(i));
      maxZ = Math.max(maxZ, positions.getZ(i));
    }
    expect(maxZ - minZ).toBeCloseTo(HAN_BRIDGE_SPEC.widthMeters, 1);
    deck.dispose();
    expect(buildBridgeDeckGeometry(road, profile, { variant: 'han', hanRole: 'swing' })).toBeNull();
    expect(buildBridgePiers(road, profile, { variant: 'han', hanRole: 'swing' }).piers).toBe(0);
    const { geometry, piers } = buildBridgePiers(road, profile, { variant: 'han', hanRole: 'approach-east' });
    expect(piers).toBe(6);
    geometry!.dispose();
  });

  it('landmark snap lands on the Han deck sidewalk at deck elevation', () => {
    const road = bridgeRoad(495);
    const profile = bridgeDeckProfile(road, 1, water, { targetDeckYMeters: 11.18, flatDeck: true })!;
    const surfaces = [{ points: profile.points, halfWidthMeters: HAN_BRIDGE_SPEC.widthMeters / 2 }];
    const snapped = bridgeDeckSnap(surfaces, 214, -40)!;
    expect(snapped).not.toBeNull();
    expect(snapped.deckY).toBeCloseTo(11.18, 5);
    expect(Math.abs(snapped.z)).toBeLessThan(HAN_BRIDGE_SPEC.widthMeters / 2);
    expect(bridgeDeckHeightAt(surfaces, snapped.x, snapped.z)).toBeCloseTo(11.18, 5);
  });
});

describe('deck surface winding + approach flush ends (2026-12-29)', () => {
  it('han approach deck top faces point up (not culled from above)', () => {
    const road = bridgeRoad(219);
    const profile = bridgeDeckProfile(road, 1, water, { targetDeckYMeters: 11.18, flatDeck: true })!;
    const deck = buildBridgeDeckGeometry(road, profile, { variant: 'han', hanRole: 'approach-east' })!;
    const positions = deck.attributes.position!;
    const normals = deck.attributes.normal!;
    let topFaces = 0;
    let topFacesUp = 0;
    for (let i = 0; i < positions.count; i += 3) {
      const ys = [positions.getY(i), positions.getY(i + 1), positions.getY(i + 2)];
      if (Math.min(...ys) > 11 && Math.max(...ys) - Math.min(...ys) < 0.01) {
        topFaces++;
        if (normals.getY(i) > 0.9) topFacesUp++;
      }
    }
    expect(topFaces).toBeGreaterThan(20);
    expect(topFacesUp).toBe(topFaces);
    deck.dispose();
  });

  it('approach profile meets the swing deck flush at the swing end', () => {
    const west = bridgeDeckProfile(bridgeRoad(153), 1, water, {
      targetDeckYMeters: 11.18,
      flatDeck: true,
      endDeckYMeters: 11.18,
    })!;
    expect(west.points[west.points.length - 1]!.deckY).toBeCloseTo(11.18, 5);
    const east = bridgeDeckProfile(bridgeRoad(219), 1, water, {
      targetDeckYMeters: 11.18,
      flatDeck: true,
      startDeckYMeters: 11.18,
    })!;
    expect(east.points[0]!.deckY).toBeCloseTo(11.18, 5);
    // No dip near the swing junction (bank ends still land).
    for (const point of west.points.filter((p) => p.distance > 120)) expect(point.deckY).toBeGreaterThan(10);
    for (const point of east.points.filter((p) => p.distance < 33)) expect(point.deckY).toBeGreaterThan(10);
  });
});
