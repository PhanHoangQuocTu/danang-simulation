/**
 * Dragon Bridge (Cầu Rồng) fire/water show schedule — pure logic, no THREE.
 *
 * Real-world schedule this models (Da Nang, local time): on Friday,
 * Saturday and Sunday evenings the dragon head breathes fire, then
 * sprays water, starting at 21:00. Traffic over the bridge is stopped
 * around the show. The exact minute boundaries below are the
 * simulation's documented approximation of that routine:
 *
 *   20:45–21:00  'closed'  bridge closed to traffic, pre-show
 *   21:00–21:02  'fire'    fire-breathing
 *   21:02–21:05  'water'   water-spraying
 *   21:05–21:30  'closed'  bridge still closed, crowd disperses
 *   otherwise    'none'    no show, bridge open
 *
 * Times are fractional local hours (21.5 = 21:30). Day of week follows
 * the JavaScript `Date.getDay()` convention: 0 = Sunday … 6 = Saturday.
 * An explicit override (debug / deep-link, see `parseShowOverride`)
 * forces the fire or water phase regardless of day and time.
 */

export type DragonShowPhase = 'none' | 'fire' | 'water' | 'closed';

export type DragonShowOverride = 'fire' | 'water';

/** Friday, Saturday, Sunday in `Date.getDay()` numbering. */
export const DRAGON_SHOW_DAYS: readonly number[] = [5, 6, 0];

/** Fractional-hour boundaries of the show window (local time). */
export const DRAGON_SHOW_TIMES = {
  /** 20:45 — bridge closes before the show. */
  closesAt: 20.75,
  /** 21:00 — fire starts. */
  fireStartsAt: 21,
  /** 21:02 — fire ends, water starts. */
  waterStartsAt: 21 + 2 / 60,
  /** 21:05 — water ends. */
  waterEndsAt: 21 + 5 / 60,
  /** 21:30 — bridge reopens. */
  reopensAt: 21.5,
} as const;

/**
 * Show phase for a day of week (0 = Sunday … 6 = Saturday) and a
 * fractional local hour. Intervals are start-inclusive, end-exclusive,
 * so exactly 21:00 is already 'fire' and exactly 21:30 is 'none'.
 * A non-null override always wins.
 */
export function dragonShowPhaseAt(
  dayOfWeek: number,
  fractionalHours: number,
  override?: DragonShowOverride | null
): DragonShowPhase {
  if (override === 'fire' || override === 'water') return override;
  if (!DRAGON_SHOW_DAYS.includes(dayOfWeek)) return 'none';
  const t = fractionalHours;
  if (t < DRAGON_SHOW_TIMES.closesAt || t >= DRAGON_SHOW_TIMES.reopensAt) return 'none';
  if (t < DRAGON_SHOW_TIMES.fireStartsAt) return 'closed';
  if (t < DRAGON_SHOW_TIMES.waterStartsAt) return 'fire';
  if (t < DRAGON_SHOW_TIMES.waterEndsAt) return 'water';
  return 'closed';
}

/** The bridge deck is closed to traffic in every phase except 'none'. */
export function isBridgeClosedForShow(phase: DragonShowPhase): boolean {
  return phase !== 'none';
}

export interface ShowOverrideParams {
  /** Forced show phase from `?show=fire|water`, or null. */
  show: DragonShowOverride | null;
  /** Day of week from `?day=sun|mon|tue|wed|thu|fri|sat`, or null. */
  dayOfWeek: number | null;
}

const DAY_NAME_TO_DAY_OF_WEEK: Readonly<Record<string, number>> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

/**
 * Parse the debug/deep-link show parameters from a query string
 * (with or without the leading '?') or a `URLSearchParams`:
 * `?show=fire|water` forces a phase, `?day=fri|sat|sun|mon|…`
 * pretends it is that weekday. Unknown values parse to null.
 */
export function parseShowOverride(search: string | URLSearchParams): ShowOverrideParams {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const showRaw = params.get('show')?.trim().toLowerCase();
  const dayRaw = params.get('day')?.trim().toLowerCase();
  return {
    show: showRaw === 'fire' || showRaw === 'water' ? showRaw : null,
    dayOfWeek: dayRaw !== undefined && dayRaw in DAY_NAME_TO_DAY_OF_WEEK ? DAY_NAME_TO_DAY_OF_WEEK[dayRaw]! : null,
  };
}

/**
 * Han River Bridge swing span: the central span rotates open around
 * the circular pier late on weekend nights (~23:00 Sat/Sun) to let
 * boats pass. Returns the swing angle in radians (0 = closed to
 * traffic, ~1.35 rad = open parallel to the river), easing open
 * 23:00-23:08, holding, closing 23:16-23:24. `?show=swing` forces
 * the open angle for QA.
 */
export function hanSwingAngleAt(dayOfWeek: number, fractionalHours: number, override?: string | null): number {
  const OPEN = 1.35;
  if (override === 'swing') return OPEN;
  if (dayOfWeek !== 6 && dayOfWeek !== 0) return 0;
  const t = fractionalHours;
  const ease = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return c * c * (3 - 2 * c);
  };
  if (t < 23 || t >= 23.4) return 0;
  if (t < 23 + 8 / 60) return OPEN * ease((t - 23) / (8 / 60));
  if (t < 23 + 16 / 60) return OPEN;
  return OPEN * (1 - ease((t - (23 + 16 / 60)) / (8 / 60)));
}
