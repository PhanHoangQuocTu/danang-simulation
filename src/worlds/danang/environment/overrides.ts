import { mapWmoWeatherCode } from '@/integrations/weather/mapper';
import type { NormalizedWeatherState } from '@/integrations/weather/type';

/**
 * Manual QA overrides (2026-12-29): `?time=21:00` pins the solar
 * clock and `?weather=clear|partly|overcast|rain|storm|fog` pins the
 * weather mapping, so night bridge lights and sky states can be
 * verified at any real hour. Default (no params) remains live local
 * time + live Open-Meteo weather. Overrides are QA tools, never the
 * default experience, and are documented in docs/PHASE_STATUS.md.
 */
export interface EnvironmentOverrides {
  /** Fractional local hours 0..24, or null for live clock. */
  readonly timeHours: number | null;
  /** Fabricated weather state for the pinned category, or null. */
  readonly weather: NormalizedWeatherState | null;
}

const WEATHER_CODES: Readonly<Record<string, { code: number; cloudCover: number }>> = {
  clear: { code: 0, cloudCover: 4 },
  partly: { code: 2, cloudCover: 42 },
  overcast: { code: 3, cloudCover: 88 },
  fog: { code: 45, cloudCover: 95 },
  rain: { code: 63, cloudCover: 92 },
  storm: { code: 95, cloudCover: 98 },
};

export function parseEnvironmentOverrides(search: string): EnvironmentOverrides {
  const params = new URLSearchParams(search);
  let timeHours: number | null = null;
  const time = params.get('time');
  if (time) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
    if (match) timeHours = Number(match[1]) + Number(match[2]) / 60;
  }
  let weather: NormalizedWeatherState | null = null;
  const weatherKey = params.get('weather')?.toLowerCase();
  const preset = weatherKey ? WEATHER_CODES[weatherKey] : undefined;
  if (preset) {
    const isDay = timeHours === null ? true : timeHours > 6 && timeHours < 18;
    weather = {
      source: 'Open-Meteo Forecast API',
      temperature: 25,
      apparentTemperature: 27,
      humidity: 59,
      isDay,
      precipitation: preset.code >= 51 ? 2.4 : 0,
      rain: preset.code >= 51 ? 2.4 : 0,
      showers: 0,
      weatherCode: preset.code,
      cloudCover: preset.cloudCover,
      windSpeed: 6,
      windDirection: 0,
      windGusts: 10,
      sunriseIso: '',
      sunsetIso: '',
      sunriseFormatted: '06:13',
      sunsetFormatted: '17:24',
      apiObservationTime: '',
      fetchedAtFormatted: '',
      fetchedAtTimestampMs: 0,
      freshness: 'live',
      validationStatus: 'valid',
      mapped: mapWmoWeatherCode(preset.code),
    };
  }
  return { timeHours, weather };
}
