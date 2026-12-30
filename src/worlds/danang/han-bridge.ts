/**
 * Han River Bridge (Cầu Sông Hàn) swing schedule — pure logic.
 *
 * The real bridge's central 122.7 m cable-stayed span rotates 90°
 * around its circular central pier so boats can pass on both sides,
 * the deck ending parallel to the river flow. Documented routine
 * this models (Da Nang local time, owner-verified research
 * 2026-12-29):
 *
 *   Sat/Sun  22:45 traffic stops, barriers close
 *            23:00–23:15 rotate open (eased, ~15 min)
 *            23:15–23:45 hold open
 *            23:45–00:00 rotate back, traffic resumes ~00:00
 *   Mon–Fri  00:45 traffic stops, barriers close
 *            01:00–01:15 rotate open, hold to 01:30,
 *            01:30–01:45 rotate back
 *
 * QA overrides: `?show=swing` forces fully open; `?swing=0..1`
 * pins the rotation fraction (0 closed … 1 = 90°) regardless of
 * clock, for screenshots/tests. Times are fractional local hours;
 * day of week follows `Date.getDay()` (0 = Sunday … 6 = Saturday).
 */

export type HanSwingPhase = 'open-traffic' | 'barriers-closed' | 'opening' | 'open' | 'returning';

export interface HanSwingState {
  /** Swing angle in radians, 0 = closed to traffic, PI/2 = open. */
  readonly angleRad: number;
  readonly phase: HanSwingPhase;
  /** Barriers down: traffic must stop at both swing-span ends. */
  readonly barriersClosed: boolean;
  /** Span misaligned with the approaches (angle beyond a crack). */
  readonly spanMisaligned: boolean;
}

export const HAN_SWING_OPEN_RAD = Math.PI / 2;

/**
 * Deck cross-section + safe teleport spawn (owner QA 2026-12-30:
 * "spawn ledge outside railing / avatar sinks / flags in water").
 * Verified against the geometry builders (engine/gis/bridge.ts,
 * not edited here): deck 12.9 m wide, carriageway 7 m, sidewalks
 * 2.7 m with top at deckY + 0.03, white railing centred 0.18 m
 * inside the edge (lateral 6.27 m), flags hung on that railing at
 * deckY + 0.72..1.26 — i.e. flags are ON the deck, not in the
 * water; they only read as water-level from a low camera when the
 * avatar has sunk below deck level.
 *
 * The landmark snap (engine bridgeDeckSnap) offsets halfWidth-1.2
 * = 5.25 m from the centreline: inside the railing by 1.02 m, but
 * only 0.4 m of avatar-radius clearance and hard against the
 * railing/flags. The correct spawn is the SIDEWALK CENTRE:
 * lateral 4.85 m south of the centreline, feet at deckY + 0.03
 * (deckY = 11.18 m, so 11.21 m), facing east along the deck.
 * Integrator: change the snap offset to halfWidth - 1.6 (= 4.85
 * for Han) in bridgeDeckSnap / landmarks.ts; spawn coords live
 * there, not in this file.
 */
export const HAN_DECK = {
  deckYMeters: 11.18,
  widthMeters: 12.9,
  carriagewayWidthMeters: 7,
  sidewalkWidthMeters: 2.7,
  sidewalkTopOffsetMeters: 0.03,
  /** Railing centreline lateral distance from deck centreline. */
  railingLateralMeters: 12.9 / 2 - 0.18,
  /** Flag band above deck surface (on the railing). */
  flagBottomAboveDeckMeters: 0.72,
  flagTopAboveDeckMeters: 1.26,
  /** Safe spawn: sidewalk centre, south side. */
  spawnLateralMeters: 7 / 2 + 2.7 / 2,
  spawnFeetYMeters: 11.18 + 0.03,
} as const;

/** Lateral clearance from spawn centre to the railing (m). */
export function hanSpawnRailingClearanceMeters(): number {
  return HAN_DECK.railingLateralMeters - HAN_DECK.spawnLateralMeters;
}

/** Weekend (Sat/Sun) swing window, fractional local hours. */
export const HAN_SWING_WEEKEND = {
  barriersCloseAt: 22.75, // 22:45
  rotateStartsAt: 23, // 23:00
  rotateMinutes: 15,
  holdEndsAt: 23.75, // 23:45, back by 00:00
} as const;

/** Weekday (Mon–Fri) swing window, fractional local hours. */
export const HAN_SWING_WEEKDAY = {
  barriersCloseAt: 0.75, // 00:45
  rotateStartsAt: 1, // 01:00
  rotateMinutes: 15,
  holdEndsAt: 1.5, // 01:30, back by 01:45
} as const;

function ease(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

function state(angleRad: number, phase: HanSwingPhase): HanSwingState {
  return {
    angleRad,
    phase,
    barriersClosed: phase !== 'open-traffic',
    spanMisaligned: angleRad > 0.02,
  };
}

/**
 * Swing state for a day of week and fractional local hour.
 * `override` is the raw `?show=` value ('swing' forces open);
 * `swingFraction` is the parsed `?swing=0..1` value or null.
 */
export function hanSwingStateAt(
  dayOfWeek: number,
  fractionalHours: number,
  override?: string | null,
  swingFraction?: number | null
): HanSwingState {
  if (swingFraction !== null && swingFraction !== undefined && Number.isFinite(swingFraction)) {
    const fraction = Math.min(1, Math.max(0, swingFraction));
    if (fraction === 0) return state(0, 'open-traffic');
    return state(fraction * HAN_SWING_OPEN_RAD, fraction >= 1 ? 'open' : 'opening');
  }
  if (override === 'swing') return state(HAN_SWING_OPEN_RAD, 'open');
  const weekend = dayOfWeek === 6 || dayOfWeek === 0;
  const window = weekend ? HAN_SWING_WEEKEND : HAN_SWING_WEEKDAY;
  const t = fractionalHours;
  const rotateHours = window.rotateMinutes / 60;
  if (t < window.barriersCloseAt || t >= window.holdEndsAt + rotateHours) return state(0, 'open-traffic');
  if (t < window.rotateStartsAt) return state(0, 'barriers-closed');
  if (t < window.rotateStartsAt + rotateHours) {
    return state(HAN_SWING_OPEN_RAD * ease((t - window.rotateStartsAt) / rotateHours), 'opening');
  }
  if (t < window.holdEndsAt) return state(HAN_SWING_OPEN_RAD, 'open');
  return state(HAN_SWING_OPEN_RAD * (1 - ease((t - window.holdEndsAt) / rotateHours)), 'returning');
}

/** Swing angle only (radians); see hanSwingStateAt for the schedule. */
export function hanSwingAngleAt(
  dayOfWeek: number,
  fractionalHours: number,
  override?: string | null,
  swingFraction?: number | null
): number {
  return hanSwingStateAt(dayOfWeek, fractionalHours, override, swingFraction).angleRad;
}

/** Parse `?swing=0..1` from a query string; null when absent/invalid. */
export function parseSwingFraction(search: string | URLSearchParams): number | null {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const raw = params.get('swing');
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}
