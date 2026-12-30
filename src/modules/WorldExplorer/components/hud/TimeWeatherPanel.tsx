'use client';
import { Separator } from '@/components/ui/separator';
import { useTranslations } from '@/hooks';
import { formatCompassDirection } from '@/integrations/weather/service';
import type { messages } from '@/messages';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { ChevronDown, ChevronUp, Moon, Sun } from '../Icons';
import { HudBadge, HudButton, WeatherIcon, type HudBadgeTone } from './HudPrimitives';

type CopyKey = keyof typeof messages.en.worldExplorer;

const compassKeys: Record<string, CopyKey> = {
  Bắc: 'north',
  ĐB: 'northeast',
  Đông: 'east',
  ĐN: 'southeast',
  Nam: 'south',
  TN: 'southwest',
  Tây: 'west',
  TB: 'northwest',
};

export function TimeWeather({ model: m }: { model: WorldExplorerModel }) {
  const { t, locale } = useTranslations('worldExplorer');
  const compact = m.panels.statusWidget === 'compact';
  const weather = m.weather;
  const temperature = weather ? `${Math.round(weather.temperature)}°C` : t('noTemperature');
  const label = weather
    ? t(weather.mapped.category)
    : t(m.weatherStatus === 'loading' ? 'weatherLoading' : 'weatherUnavailable');
  let freshnessTone: HudBadgeTone = 'neutral';
  if (weather) freshnessTone = weather.freshness === 'stale' ? 'warning' : 'success';
  return (
    <aside
      className={`ds-surface-card world-weather ${compact ? 'world-weather-compact' : ''}`}
      data-hud-interactive='true'
      data-hud-zone='top-right'
      data-widget-mode={m.panels.statusWidget}
      aria-label={t('weather')}
    >
      <header className='world-weather-heading'>
        <div>
          {!compact && <strong className='world-sky'>{t('location')}</strong>}
          <time dateTime={new Date(m.clock.timestampMs).toISOString()}>
            {compact && m.profile.formFactor === 'mobile' ? m.clock.timeShortString : m.clock.timeString}
          </time>
          {!compact && (
            <>
              <small>{locale === 'vi' ? m.clock.dateStringVi : m.clock.dateStringEn}</small>
              <small className='world-muted'>{t('timezone')}</small>
            </>
          )}
        </div>
        {!compact && (
          <HudBadge tone='info' className='world-phase'>
            {m.solar.phase === 'NIGHT' ? <Moon /> : <Sun />}
            {t(m.solar.phase)}
            <small>{m.solar.altitudeDeg.toFixed(1)}°</small>
          </HudBadge>
        )}
        {compact && (
          <>
            <WeatherIcon model={m} />
            <strong title={label}>{temperature}</strong>
            {weather?.freshness === 'stale' && (
              <span role='img' className='world-amber' aria-label={t('stale')}>
                ●
              </span>
            )}
          </>
        )}
        <HudButton
          expanded={!compact}
          label={t(compact ? 'expand' : 'collapse', { panel: t('weather') })}
          onClick={() => m.toggle('statusWidget')}
        >
          {compact ? <ChevronDown /> : <ChevronUp />}
        </HudButton>
      </header>
      {!compact && (
        <>
          <div className='ds-surface-elevated world-weather-summary'>
            <WeatherIcon model={m} />
            <div>
              <strong>{temperature}</strong>
              {weather && <small>{t('feelsLike', { value: Math.round(weather.apparentTemperature) })}</small>}
              <p>{label}</p>
            </div>
            <div className='world-weather-status'>
              {weather && <small className='world-muted'>WMO #{weather.weatherCode}</small>}
              <HudBadge tone={freshnessTone}>
                {weather
                  ? t(weather.freshness === 'stale' ? 'stale' : 'live')
                  : t(m.weatherStatus === 'loading' ? 'weatherLoading' : 'weatherUnavailable')}
              </HudBadge>
            </div>
          </div>
          {m.weatherStatus === 'error' && (
            <div className='world-weather-error' role='status'>
              <p>{t('weatherError')}</p>
              <HudButton onClick={() => void m.refresh()}>{t('retry')}</HudButton>
            </div>
          )}
          {weather && (
            <>
              <dl className='world-metrics'>
                <div>
                  <dt>{t('humidity')}</dt>
                  <dd>{weather.humidity}%</dd>
                </div>
                <div>
                  <dt>{t('clouds')}</dt>
                  <dd>{weather.cloudCover}%</dd>
                </div>
                <div>
                  <dt>{t('wind')}</dt>
                  <dd>
                    {weather.windSpeed.toFixed(1)} km/h ·{' '}
                    {t(compassKeys[formatCompassDirection(weather.windDirection)])}
                  </dd>
                </div>
                <div>
                  <dt>{t('precipitation')}</dt>
                  <dd>{weather.precipitation.toFixed(1)} mm</dd>
                </div>
              </dl>
              <div className='world-inline world-sun-times'>
                <span>
                  {t('sunrise')} <b>{weather.sunriseFormatted}</b>
                </span>
                <span>
                  {t('sunset')} <b>{weather.sunsetFormatted}</b>
                </span>
              </div>
            </>
          )}
          <Separator className='world-separator' />
          <div className='world-env-controls'>
            <span>{t('envTimeOfDay')}</span>
            <div className='world-inline'>
              {(
                [
                  [null, 'envLive'],
                  [10, 'envDay'],
                  [17.4, 'envSunset'],
                  [21, 'envNight'],
                ] as const
              ).map(([hours, key]) => (
                <HudButton
                  key={key}
                  active={m.envOverride.timeHours === hours}
                  onClick={() => m.applyEnvOverride(hours, m.envOverride.weatherKey)}
                >
                  {t(key)}
                </HudButton>
              ))}
            </div>
            <span>{t('envWeather')}</span>
            <div className='world-inline'>
              {(
                [
                  [null, 'envLive'],
                  ['clear', 'envClear'],
                  ['overcast', 'envCloudy'],
                  ['rain', 'envRain'],
                ] as const
              ).map(([key, itemLabel]) => (
                <HudButton
                  key={itemLabel}
                  active={m.envOverride.weatherKey === key}
                  onClick={() => m.applyEnvOverride(m.envOverride.timeHours, key)}
                >
                  {t(itemLabel)}
                </HudButton>
              ))}
            </div>
          </div>
          <footer className='world-weather-footer'>
            <small>{weather ? t('updated', { value: weather.apiObservationTime }) : t('weatherUnavailable')}</small>
            <a href='https://open-meteo.com/' target='_blank' rel='noreferrer'>
              {t('provider')}
            </a>
            {weather?.freshness === 'stale' && <HudButton onClick={() => void m.refresh()}>{t('refresh')}</HudButton>}
          </footer>
        </>
      )}
    </aside>
  );
}
