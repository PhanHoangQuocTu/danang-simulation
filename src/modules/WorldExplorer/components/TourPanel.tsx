'use client';
import { useTranslations } from '@/hooks';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';
import { getActiveTerrainProvider } from '../runtime/world';
import { tourNarration } from '../tour';
import { HudButton } from './WorldHud';
import { ChevronLeft, ChevronRight, Pause, Play, Route, X } from './Icons';

/**
 * Guided-tour controls: progress (aria-live polite), pause/resume,
 * previous/next stop and exit — all real buttons with bilingual
 * labels. In synthetic mode the tour still runs, but the panel says
 * positions are only relative and how to get the real-terrain tour.
 * The selected landmark's info card renders separately (LandmarkPanel).
 */
export function TourPanel({ model: m }: { model: WorldExplorerModel }) {
  const { t, locale } = useTranslations('worldExplorer');
  const tour = m.tour;
  if (tour.status === 'idle') return null;
  const isGeographic = getActiveTerrainProvider().metadata.isGeographic;

  if (tour.status === 'finished') {
    return (
      <section className='ds-surface-card world-tour-panel' data-hud-interactive='true' aria-label={t('tour')}>
        <header className='world-panel-heading'>
          <strong>
            <Route />
            {t('tourFinished')}
          </strong>
          <HudButton label={t('tourDismiss')} onClick={m.stopTour}>
            <X />
          </HudButton>
        </header>
        <p className='world-tour-note' role='status'>
          {t('tourFinishedHint')}
        </p>
      </section>
    );
  }

  const stop = m.tourRoute[tour.index];
  let stopName = '';
  if (stop) stopName = locale === 'vi' ? stop.nameVi : stop.nameEn;
  const narration = stop ? tourNarration(stop.id) : null;
  let phaseText = t('tourDwelling');
  if (tour.status === 'paused') phaseText = t('tourPaused');
  else if (tour.phase === 'flying') phaseText = t('tourFlying');
  return (
    <section className='ds-surface-card world-tour-panel' data-hud-interactive='true' aria-label={t('tour')}>
      <header className='world-panel-heading'>
        <strong>
          <Route />
          {t('tour')}
        </strong>
        <HudButton label={t('tourStop')} onClick={m.stopTour}>
          <X />
        </HudButton>
      </header>
      <p className='world-tour-progress' aria-live='polite'>
        {t('tourProgress', { current: String(tour.index + 1), total: String(m.tourRoute.length), name: stopName })}
      </p>
      <p className='world-tour-note' role='status'>
        {phaseText}
      </p>
      {narration && (
        <article className='world-tour-narration' aria-live='polite'>
          <strong>{stopName}</strong>
          <p>{locale === 'vi' ? narration.vi : narration.en}</p>
        </article>
      )}
      {!isGeographic && <p className='world-tour-note'>{t('tourSyntheticNote')}</p>}
      <div className='world-tour-controls'>
        <HudButton label={t('tourPrev')} onClick={m.prevTourStop} disabled={tour.index <= 0}>
          <ChevronLeft />
          {t('tourPrev')}
        </HudButton>
        {tour.status === 'paused' ? (
          <HudButton label={t('tourResume')} onClick={m.resumeTour}>
            <Play />
            {t('tourResume')}
          </HudButton>
        ) : (
          <HudButton label={t('tourPause')} onClick={m.pauseTour}>
            <Pause />
            {t('tourPause')}
          </HudButton>
        )}
        <HudButton label={t('tourNext')} onClick={m.nextTourStop}>
          {t('tourNext')}
          <ChevronRight />
        </HudButton>
      </div>
    </section>
  );
}
