'use client';
import { Progress } from '@/components/ui/progress';
import { GAME_CONFIG } from '@/engine/core/const';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { ChevronDown, Footprints } from '../Icons';
import { HudButton } from './HudPrimitives';

export function CharacterStatus({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const s = m.snapshot;
  const speedPercent = Math.min(100, ((s?.speed ?? 0) / GAME_CONFIG.physics.runSpeed) * 100);
  if (m.panels.playerStatus === 'compact')
    return (
      <section
        className='world-character-compact world-chips'
        data-hud-zone='bottom-right-status'
        data-panel-mode='compact'
        data-hud-interactive='true'
      >
        <HudButton
          expanded={false}
          label={t('expand', { panel: t('character') })}
          onClick={() => m.toggle('playerStatus')}
        >
          <Footprints />
          {s?.vehicle?.riding ? t('playerRiding') : t(s?.animation ?? 'IDLE')}
        </HudButton>
        <HudButton expanded={false} label={t('expand', { panel: t('speed') })} onClick={() => m.toggle('playerStatus')}>
          {t('speed')}: {s?.speed.toFixed(2) ?? '0.00'} m/s
        </HudButton>
      </section>
    );
  return (
    <section
      className='world-character ds-surface-card'
      data-hud-zone='bottom-right-status'
      data-panel-mode={m.panels.playerStatus}
      data-hud-interactive='true'
    >
      <div>
        <small>{t('character')}</small>
        <strong className={s?.grounded ? 'world-sky' : 'world-amber'}>
          {s?.vehicle?.riding ? t('playerRiding') : t(s?.animation ?? 'IDLE')}{' '}
          <span title={t(s?.grounded ? 'grounded' : 'airborne')}>●</span>
        </strong>
      </div>
      <div>
        <small>{t('speed')}</small>
        <strong>{s?.speed.toFixed(2) ?? '0.00'} m/s</strong>
        {m.panels.playerStatus === 'expanded' && (
          <Progress value={speedPercent} className='world-speed-progress' aria-label={t('speed')} />
        )}
      </div>
      <HudButton expanded label={t('collapse', { panel: t('character') })} onClick={() => m.toggle('playerStatus')}>
        <ChevronDown />
      </HudButton>
    </section>
  );
}
