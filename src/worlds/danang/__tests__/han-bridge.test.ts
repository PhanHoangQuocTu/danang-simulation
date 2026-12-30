import { describe, expect, it } from 'vitest';
import {
  HAN_DECK,
  HAN_DECK_FURNITURE,
  HAN_OPERATOR_HOUSE,
  HAN_VEHICLE_TELEPORT,
  hanSpawnRailingClearanceMeters,
  hanSwingAngleAt,
  hanSwingStateAt,
  parseSwingFraction,
} from '../han-bridge';

const DEG = 180 / Math.PI;

describe('Han Bridge deck spawn (2026-12-30 ledge/sink/flags QA)', () => {
  it('spawn is the sidewalk centre, clear of railing and carriageway', () => {
    expect(HAN_DECK.spawnLateralMeters).toBeCloseTo(4.85, 9);
    // Inside the railing with >1.4 m clearance, outside the lanes.
    expect(hanSpawnRailingClearanceMeters()).toBeGreaterThan(1.4);
    expect(HAN_DECK.spawnLateralMeters).toBeGreaterThan(HAN_DECK.carriagewayWidthMeters / 2);
    expect(HAN_DECK.spawnLateralMeters + HAN_DECK.sidewalkWidthMeters / 2).toBeLessThan(HAN_DECK.widthMeters / 2);
    // Feet on the sidewalk top, not sunk to deckY or below.
    expect(HAN_DECK.spawnFeetYMeters).toBeCloseTo(11.21, 9);
    // Flags hang on the railing above deck, never in the water.
    expect(HAN_DECK.flagBottomAboveDeckMeters).toBeGreaterThan(0.5);
    expect(HAN_DECK.deckYMeters + HAN_DECK.flagBottomAboveDeckMeters).toBeGreaterThan(11);
  });
});

describe('Han Bridge swing schedule (rebuild 2026-12-29)', () => {
  it('weekend: closed 22:00, barriers 22:45, ~45° at 23:07, open 90° at 23:20, back by 00:00', () => {
    // Saturday = 6.
    expect(hanSwingStateAt(6, 22).phase).toBe('open-traffic');
    expect(hanSwingAngleAt(6, 22)).toBe(0);
    const barriers = hanSwingStateAt(6, 22.75);
    expect(barriers.phase).toBe('barriers-closed');
    expect(barriers.barriersClosed).toBe(true);
    expect(barriers.angleRad).toBe(0);
    const opening = hanSwingStateAt(6, 23 + 7 / 60);
    expect(opening.phase).toBe('opening');
    expect(opening.angleRad * DEG).toBeGreaterThan(38);
    expect(opening.angleRad * DEG).toBeLessThan(52);
    expect(opening.spanMisaligned).toBe(true);
    const open = hanSwingStateAt(6, 23 + 20 / 60);
    expect(open.phase).toBe('open');
    expect(open.angleRad).toBeCloseTo(Math.PI / 2, 9);
    expect(hanSwingStateAt(6, 23.9).phase).toBe('returning');
    // Sunday 00:30: Saturday-night swing is back and traffic flows.
    expect(hanSwingStateAt(0, 0.5).phase).toBe('open-traffic');
    expect(hanSwingAngleAt(0, 0.5)).toBe(0);
    // Saturday 00:30 (Friday night): no swing.
    expect(hanSwingAngleAt(6, 0.5)).toBe(0);
    // Sunday night swings too.
    expect(hanSwingAngleAt(0, 23.4)).toBeCloseTo(Math.PI / 2, 9);
  });

  it('weekday: rotates ~01:00 Mon-Fri, not at 23:00', () => {
    for (const day of [1, 2, 3, 4, 5]) {
      expect(hanSwingAngleAt(day, 23.4)).toBe(0);
      expect(hanSwingStateAt(day, 0.75).barriersClosed).toBe(true);
      expect(hanSwingAngleAt(day, 1 + 7 / 60) * DEG).toBeGreaterThan(38);
      expect(hanSwingAngleAt(day, 1.4)).toBeCloseTo(Math.PI / 2, 9);
      expect(hanSwingStateAt(day, 2).phase).toBe('open-traffic');
    }
  });

  it('QA overrides: ?show=swing forces 90°, ?swing=0..1 pins fraction', () => {
    expect(hanSwingAngleAt(2, 12, 'swing')).toBeCloseTo(Math.PI / 2, 9);
    expect(hanSwingStateAt(2, 12, null, 0.5).angleRad).toBeCloseTo(Math.PI / 4, 9);
    expect(hanSwingStateAt(2, 12, null, 0).phase).toBe('open-traffic');
    expect(hanSwingStateAt(2, 12, null, 1).phase).toBe('open');
    expect(parseSwingFraction('?swing=0.5')).toBe(0.5);
    expect(parseSwingFraction('?swing=2')).toBe(1);
    expect(parseSwingFraction('?swing=abc')).toBeNull();
    expect(parseSwingFraction('')).toBeNull();
  });
});

describe('Han deck furniture / operator house / vehicle teleport', () => {
  it('lamps, flags and benches sit inside the railing', () => {
    expect(HAN_DECK_FURNITURE.lampPoleLateralMeters).toBeCloseTo(5.6, 9);
    expect(HAN_DECK_FURNITURE.benchLateralMeters).toBeLessThan(HAN_DECK_FURNITURE.railingLateralMeters);
    expect(HAN_DECK_FURNITURE.flagLateralMeters).toBeLessThanOrEqual(HAN_DECK_FURNITURE.railingLateralMeters);
  });
  it('operator house is south of the pivot, clear of the swing deck', () => {
    expect(HAN_OPERATOR_HOUSE.southOffsetMeters - HAN_OPERATOR_HOUSE.radiusMeters).toBeGreaterThan(
      HAN_DECK.widthMeters / 2 - 2.7
    );
    expect(HAN_OPERATOR_HOUSE.roofTopBelowDeckMeters).toBeGreaterThan(0);
  });
  it('vehicle teleport is in the carriageway lane, inside the railing', () => {
    expect(HAN_VEHICLE_TELEPORT.lateralMeters).toBeLessThan(HAN_DECK.carriagewayWidthMeters / 2);
    expect(HAN_VEHICLE_TELEPORT.railingClearanceMeters).toBeGreaterThan(2.5);
    expect(HAN_VEHICLE_TELEPORT.deckYMeters).toBeCloseTo(11.18, 9);
  });
});
