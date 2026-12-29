import { describe, expect, it } from 'vitest';
import { parseEnvironmentOverrides } from '../overrides';

describe('parseEnvironmentOverrides', () => {
  it('defaults to live time and weather without params', () => {
    expect(parseEnvironmentOverrides('')).toEqual({ timeHours: null, weather: null });
    expect(parseEnvironmentOverrides('?terrain=dem&gis=real')).toEqual({ timeHours: null, weather: null });
  });

  it('pins time and weather for QA', () => {
    const overrides = parseEnvironmentOverrides('?time=21:00&weather=clear');
    expect(overrides.timeHours).toBe(21);
    expect(overrides.weather?.weatherCode).toBe(0);
    expect(overrides.weather?.isDay).toBe(false);
    expect(parseEnvironmentOverrides('?time=11:15&weather=overcast').weather?.cloudCover).toBe(88);
  });

  it('rejects invalid values instead of guessing', () => {
    expect(parseEnvironmentOverrides('?time=25:99&weather=snowy')).toEqual({ timeHours: null, weather: null });
  });
});
