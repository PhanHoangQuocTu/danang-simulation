import { describe, expect, it } from 'vitest';
import { dragonShowPhaseAt, isBridgeClosedForShow, parseShowOverride } from '../dragon-show';

// Date.getDay() numbering: 0 = Sunday … 6 = Saturday.
const SUNDAY = 0;
const MONDAY = 1;
const THURSDAY = 4;
const FRIDAY = 5;
const SATURDAY = 6;

const at = (hours: number, minutes = 0): number => hours + minutes / 60;

describe('dragonShowPhaseAt', () => {
  it.each([
    ['Friday', FRIDAY],
    ['Saturday', SATURDAY],
    ['Sunday', SUNDAY],
  ])('breathes fire at 21:00 on %s', (_name, day) => {
    expect(dragonShowPhaseAt(day, at(21, 0))).toBe('fire');
    expect(dragonShowPhaseAt(day, at(21, 1))).toBe('fire');
  });

  it.each([
    ['Friday', FRIDAY],
    ['Saturday', SATURDAY],
    ['Sunday', SUNDAY],
  ])('sprays water at 21:03 on %s', (_name, day) => {
    expect(dragonShowPhaseAt(day, at(21, 2))).toBe('water');
    expect(dragonShowPhaseAt(day, at(21, 3))).toBe('water');
    expect(dragonShowPhaseAt(day, at(21, 4))).toBe('water');
  });

  it('has no show on a Monday at 21:00', () => {
    expect(dragonShowPhaseAt(MONDAY, at(21, 0))).toBe('none');
    expect(dragonShowPhaseAt(THURSDAY, at(21, 3))).toBe('none');
  });

  it('is closed (pre-show) at 20:50 on a show day', () => {
    expect(dragonShowPhaseAt(FRIDAY, at(20, 50))).toBe('closed');
    expect(dragonShowPhaseAt(SATURDAY, at(20, 45))).toBe('closed');
    expect(dragonShowPhaseAt(SUNDAY, at(20, 59))).toBe('closed');
  });

  it('stays closed after the water until the bridge reopens at 21:30', () => {
    expect(dragonShowPhaseAt(FRIDAY, at(21, 5))).toBe('closed');
    expect(dragonShowPhaseAt(FRIDAY, at(21, 29))).toBe('closed');
    expect(dragonShowPhaseAt(FRIDAY, at(21, 30))).toBe('none');
  });

  it('is none outside the evening window on show days', () => {
    expect(dragonShowPhaseAt(FRIDAY, at(20, 44))).toBe('none');
    expect(dragonShowPhaseAt(SATURDAY, at(12, 0))).toBe('none');
    expect(dragonShowPhaseAt(SUNDAY, at(0, 0))).toBe('none');
  });

  it('override forces fire/water regardless of day and time', () => {
    expect(dragonShowPhaseAt(MONDAY, at(9, 0), 'fire')).toBe('fire');
    expect(dragonShowPhaseAt(MONDAY, at(9, 0), 'water')).toBe('water');
    expect(dragonShowPhaseAt(FRIDAY, at(21, 0), 'water')).toBe('water');
    expect(dragonShowPhaseAt(FRIDAY, at(21, 0), null)).toBe('fire');
    expect(dragonShowPhaseAt(FRIDAY, at(21, 0), undefined)).toBe('fire');
  });
});

describe('isBridgeClosedForShow', () => {
  it('closes the bridge in every show phase and only then', () => {
    expect(isBridgeClosedForShow('closed')).toBe(true);
    expect(isBridgeClosedForShow('fire')).toBe(true);
    expect(isBridgeClosedForShow('water')).toBe(true);
    expect(isBridgeClosedForShow('none')).toBe(false);
  });
});

describe('parseShowOverride', () => {
  it('parses ?show=fire and ?show=water', () => {
    expect(parseShowOverride('?show=fire')).toEqual({ show: 'fire', dayOfWeek: null });
    expect(parseShowOverride('?show=water')).toEqual({ show: 'water', dayOfWeek: null });
    expect(parseShowOverride('show=fire')).toEqual({ show: 'fire', dayOfWeek: null });
  });

  it('parses ?day= names into Date.getDay() numbers', () => {
    expect(parseShowOverride('?day=sun').dayOfWeek).toBe(0);
    expect(parseShowOverride('?day=mon').dayOfWeek).toBe(1);
    expect(parseShowOverride('?day=tue').dayOfWeek).toBe(2);
    expect(parseShowOverride('?day=wed').dayOfWeek).toBe(3);
    expect(parseShowOverride('?day=thu').dayOfWeek).toBe(4);
    expect(parseShowOverride('?day=fri').dayOfWeek).toBe(5);
    expect(parseShowOverride('?day=sat').dayOfWeek).toBe(6);
  });

  it('parses show and day together, case-insensitively', () => {
    expect(parseShowOverride('?show=WATER&day=Fri')).toEqual({ show: 'water', dayOfWeek: 5 });
    expect(parseShowOverride(new URLSearchParams('show=fire&day=sun'))).toEqual({ show: 'fire', dayOfWeek: 0 });
  });

  it('returns nulls for missing or unknown values', () => {
    expect(parseShowOverride('')).toEqual({ show: null, dayOfWeek: null });
    expect(parseShowOverride('?show=smoke&day=funday')).toEqual({ show: null, dayOfWeek: null });
    expect(parseShowOverride('?other=fire')).toEqual({ show: null, dayOfWeek: null });
  });

  it('feeds dragonShowPhaseAt for a forced deep-link show', () => {
    const { show, dayOfWeek } = parseShowOverride('?show=fire&day=mon');
    expect(dragonShowPhaseAt(dayOfWeek ?? MONDAY, at(12, 0), show)).toBe('fire');
  });
});
