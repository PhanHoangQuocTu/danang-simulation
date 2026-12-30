'use client';
import type { messages } from '@/messages';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { WorldDialog } from './HudPrimitives';

type CopyKey = keyof typeof messages.en.worldExplorer;

export function Interactions({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const target = m.snapshot?.target;
  const name = (id: string) => t(id as CopyKey);
  const vehicle = m.snapshot?.vehicle;
  const vehicleKind = vehicle?.riding ?? vehicle?.near ?? null;
  return (
    <>
      <div className={`world-reticle ${target?.status === 'eligible' ? 'world-eligible' : ''}`} aria-hidden='true' />
      {m.snapshot && m.snapshot.showPhase !== 'none' && (
        <div
          className='pointer-events-none absolute bottom-40 left-1/2 z-20 -translate-x-1/2 rounded-2xl border border-orange-300/50 bg-slate-950/85 px-4 py-2 text-center text-sm font-semibold text-orange-200 shadow-xl'
          data-testid='dragon-show-notice'
          role='status'
        >
          {t(
            { fire: 'dragonShowFire', water: 'dragonShowWater', closed: 'dragonShowClosed', none: 'dragonShowClosed' }[
              m.snapshot.showPhase
            ] as CopyKey
          )}
        </div>
      )}
      {vehicle?.riding && !m.dialog && (
        <div
          className='world-speedometer'
          data-testid='vehicle-speedometer'
          role='status'
          aria-label={t('vehicleSpeedLabel')}
        >
          <strong>{Math.abs(Math.round(vehicle.speedKmh))}</strong>
          <span>km/h{vehicle.speedKmh < -0.5 ? ` · ${t('vehicleReverse')}` : ''}</span>
        </div>
      )}
      {vehicleKind && !m.dialog && (
        <div className='ds-surface-card world-interaction-prompt world-eligible' data-testid='vehicle-prompt'>
          <button
            type='button'
            onClick={(event) => {
              m.onCommand('interact');
              event.currentTarget.blur();
            }}
          >
            <kbd>{m.profile.showTouchControls ? t('interact') : 'E'}</kbd>
            <div>
              <strong>
                {t(vehicle?.riding ? 'vehicleDismount' : 'vehicleMount', {
                  vehicle: t(vehicleKind === 'bicycle' ? 'vehicleBicycle' : 'vehicleMotorbike'),
                })}
              </strong>
              <small>{t(m.profile.showTouchControls ? 'vehicleControlsTouch' : 'vehicleControls')}</small>
            </div>
          </button>
        </div>
      )}
      {target?.definition && target.status !== 'idle' && target.status !== 'disabled' && !m.dialog && (
        <div
          className={`ds-surface-card world-interaction-prompt world-${target.status}`}
          data-testid='interaction-prompt-container'
          data-interaction-status={target.status}
        >
          {target.status === 'eligible' ? (
            <button type='button' onClick={() => m.onCommand('interact')}>
              <kbd>{m.profile.showTouchControls ? t('interact') : 'E'}</kbd>
              <div>
                <strong>{t(target.definition.type)}</strong>
                <small>
                  {name(target.definition.id)} · {target.distanceMeters.toFixed(1)} m{' '}
                  {target.definition.type === 'activate' && t(target.isActivated ? 'on' : 'off')}
                </small>
              </div>
            </button>
          ) : (
            <p>
              {target.status === 'occluded'
                ? t('occluded', { distance: target.distanceMeters.toFixed(1) })
                : t('closer', {
                    distance: target.distanceMeters.toFixed(1),
                    max: target.definition.maxDistance.toFixed(1),
                  })}
            </p>
          )}
        </div>
      )}
      {m.feedback !== null && !m.dialog && (
        <div className='ds-surface-card world-feedback' role='status'>
          {t(m.feedback ? 'activated' : 'deactivated')}
        </div>
      )}
      {m.dialog === 'specs' && (
        <WorldDialog title={t('specsTitle')} onClose={() => m.setDialog(null)} container={m.root.current}>
          <div className='world-specs-grid'>
            {(['Time', 'World', 'Controls', 'Render'] as const).map((section) => (
              <section className='ds-surface-elevated' key={section}>
                <h3>{t(`specs${section}Title`)}</h3>
                <p>{t(`specs${section}`)}</p>
              </section>
            ))}
          </div>
        </WorldDialog>
      )}
      {m.dialog && m.dialog !== 'specs' && m.dialog.definition && (
        <WorldDialog title={name(m.dialog.definition.id)} onClose={() => m.setDialog(null)} container={m.root.current}>
          <p>{t(`${m.dialog.definition.id}-detail` as CopyKey)}</p>
          {m.dialog.definition.type === 'information' && (
            <div className='ds-surface-elevated world-station-data'>
              {m.clock.timeString} ·{' '}
              {m.weather
                ? `${Math.round(m.weather.temperature)}°C · ${t(m.weather.mapped.category)}`
                : t('weatherUnavailable')}
              <p>
                {t('solarAltitude')}: {m.solar.altitudeDeg.toFixed(1)}°
              </p>
            </div>
          )}
          <small>{t('interactionCount', { value: m.dialog.interactionCount })}</small>
        </WorldDialog>
      )}
    </>
  );
}
