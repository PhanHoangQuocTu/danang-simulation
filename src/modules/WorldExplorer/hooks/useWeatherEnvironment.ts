'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { GAME_CONFIG } from '@/engine/core/const';
import { fetchWeather } from '@/integrations/weather/client';
import { isWeatherStale } from '@/integrations/weather/freshness';
import type { NormalizedWeatherState } from '@/integrations/weather/type';
import { calculateDaNangSolarData, getDaNangClockData, parseEnvironmentOverrides } from '@/worlds/danang';
import type { WorldRuntime } from '../runtime/world';

function clockForOverrideHours(timeHours: number) {
  const base = getDaNangClockData();
  const hour = Math.floor(timeHours);
  const minute = Math.floor((timeHours - hour) * 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    ...base,
    hour,
    minute,
    second: 0,
    fractionalHours: timeHours,
    timeString: `${pad(hour)}:${pad(minute)}:00`,
    timeShortString: `${pad(hour)}:${pad(minute)}`,
  };
}

export interface UseWeatherEnvironmentOptions {
  readonly runtimeRef: RefObject<WorldRuntime | null>;
  readonly runtimeGenerationRef: RefObject<number | null>;
  readonly generation: number;
}

/**
 * Manages Da Nang wall clock, solar azimuth/altitude, live Open-Meteo polling
 * with freshness/stale transitions, and `?time=`/`?weather=` QA overrides.
 */
export function useWeatherEnvironment({ runtimeRef, runtimeGenerationRef, generation }: UseWeatherEnvironmentOptions) {
  const [clock, setClock] = useState(() => {
    if (typeof window === 'undefined') return getDaNangClockData();
    const { timeHours } = parseEnvironmentOverrides(window.location.search);
    return timeHours === null ? getDaNangClockData() : clockForOverrideHours(timeHours);
  });
  const solar = calculateDaNangSolarData(clock);

  const [weather, setWeather] = useState<NormalizedWeatherState | null>(() =>
    typeof window === 'undefined' ? null : parseEnvironmentOverrides(window.location.search).weather
  );
  const [weatherStatus, setWeatherStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [envOverride, setEnvOverride] = useState<{ timeHours: number | null; weatherKey: string | null }>(() => {
    if (typeof window === 'undefined') return { timeHours: null, weatherKey: null };
    const params = new URLSearchParams(window.location.search);
    return {
      timeHours: parseEnvironmentOverrides(window.location.search).timeHours,
      weatherKey: params.get('weather'),
    };
  });

  const envOverrideRef = useRef(envOverride);
  envOverrideRef.current = envOverride;
  const weatherRef = useRef<NormalizedWeatherState | null>(weather);
  const liveWeatherRef = useRef<NormalizedWeatherState | null>(null);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  const weatherRequest = useRef<AbortController | null>(null);

  const applyEnvOverride = useCallback(
    (timeHours: number | null, weatherKey: string | null) => {
      setEnvOverride({ timeHours, weatherKey });
      const search = new URLSearchParams(window.location.search);
      if (timeHours === null) search.delete('time');
      else {
        const hour = Math.floor(timeHours);
        const minute = Math.floor((timeHours - hour) * 60);
        search.set('time', `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
      }
      if (weatherKey === null) search.delete('weather');
      else search.set('weather', weatherKey);

      const parsed = parseEnvironmentOverrides(`?${search.toString()}`);
      runtimeRef.current?.setEnvironmentOverride(parsed.timeHours, parsed.weather);

      if (parsed.weather) {
        weatherRef.current = parsed.weather;
        setWeather(parsed.weather);
      } else if (envOverrideRef.current.weatherKey !== null) {
        weatherRef.current = liveWeatherRef.current;
        setWeather(liveWeatherRef.current);
        void refreshRef.current?.();
      }

      if (timeHours === null) setClock(getDaNangClockData());
      else setClock(clockForOverrideHours(timeHours));
    },
    [runtimeRef]
  );

  const refresh = useCallback(async () => {
    weatherRequest.current?.abort();
    const controller = new AbortController();
    weatherRequest.current = controller;
    if (!weatherRef.current) setWeatherStatus('loading');
    try {
      const observation = await fetchWeather(controller.signal);
      if (controller.signal.aborted) return;
      const current = {
        ...observation,
        freshness: isWeatherStale(observation) ? ('stale' as const) : ('live' as const),
      };
      liveWeatherRef.current = current;
      if (!envOverrideRef.current.weatherKey) {
        weatherRef.current = current;
        setWeather(current);
      }
      setWeatherStatus('ready');
    } catch {
      if (controller.signal.aborted) return;
      setWeatherStatus('error');
      if (liveWeatherRef.current) {
        const stale = { ...liveWeatherRef.current, freshness: 'stale' as const };
        liveWeatherRef.current = stale;
        if (!envOverrideRef.current.weatherKey) {
          weatherRef.current = stale;
          setWeather(stale);
        }
      }
    }
  }, []);
  refreshRef.current = refresh;

  useEffect(() => {
    if (runtimeGenerationRef.current === generation) runtimeRef.current?.setWeather(weather);
  }, [weather, generation, runtimeRef, runtimeGenerationRef]);

  useEffect(() => {
    const update = () => {
      if (envOverrideRef.current.timeHours === null) setClock(getDaNangClockData());
    };
    update();
    const timer = setInterval(update, 1000);
    const visible = () => {
      if (!document.hidden) update();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, GAME_CONFIG.weatherRefreshIntervalMs);
    const visible = () => {
      if (
        !document.hidden &&
        Date.now() - (weatherRef.current?.fetchedAtTimestampMs ?? 0) >= GAME_CONFIG.weatherRefreshIntervalMs
      ) {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      weatherRequest.current?.abort();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);

  useEffect(() => {
    if (
      !envOverrideRef.current.weatherKey &&
      weatherRef.current &&
      isWeatherStale(weatherRef.current, clock.timestampMs) &&
      weatherRef.current.freshness !== 'stale'
    ) {
      const stale = { ...weatherRef.current, freshness: 'stale' as const };
      weatherRef.current = stale;
      liveWeatherRef.current = stale;
      setWeather(stale);
    }
  }, [clock.timestampMs]);

  return {
    clock,
    solar,
    weather,
    weatherRef,
    weatherStatus,
    envOverride,
    applyEnvOverride,
    refresh,
  };
}
