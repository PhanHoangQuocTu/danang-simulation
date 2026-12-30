'use client';
import { computeMiniMapVisibleSpanMeters } from '@/engine/spatial/minimap';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { corridorMinimapLabels } from '../../landmarks';
import { getActiveTerrainProvider, resolveMiniMapHalfExtentMeters } from '../../runtime/world';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Compass,
  Info,
  MapIcon,
  Maximize2,
  Minimize2,
  NavigationArrowIcon,
  RotateCcw,
  Route,
  Search,
} from '../Icons';
import { HudBadge, HudButton } from './HudPrimitives';

export function MiniMap({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const locale = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi';
  const compact = m.panels.miniMap === 'compact';
  const mapCenter = m.map.follow && m.snapshot ? { x: m.snapshot.x, z: m.snapshot.z } : { x: 0, z: 0 };
  const halfSpanMeters = resolveMiniMapHalfExtentMeters(getActiveTerrainProvider()) / m.map.zoom;
  const mapLabels = corridorMinimapLabels(mapCenter, halfSpanMeters)
    .sort((a, b) => Math.hypot(a.u - 0.5, a.v - 0.5) - Math.hypot(b.u - 0.5, b.v - 0.5))
    .reduce<ReturnType<typeof corridorMinimapLabels>>((accepted, candidate) => {
      const minGap = compact ? 0.32 : 0.2;
      const limit = compact ? 3 : 6;
      if (accepted.length >= limit) return accepted;
      if (accepted.some((existing) => Math.hypot(existing.u - candidate.u, existing.v - candidate.v) < minGap)) {
        return accepted;
      }
      accepted.push(candidate);
      return accepted;
    }, []);
  const showRawCoords = m.panels.secondaryInfo !== 'hidden';
  return (
    <section
      className={`world-minimap-column ${compact ? 'world-map-compact' : ''}`}
      data-hud-interactive='true'
      data-hud-zone='top-left'
    >
      <div className='ds-surface-card world-brand'>
        <Compass />
        <div>
          <strong>{t('brand')}</strong>
          <small>
            {t(m.profile.formFactor)} · {t(m.profile.activeInput)}
          </small>
        </div>
        <HudButton
          expanded={!compact}
          label={t(compact ? 'expand' : 'collapse', { panel: t('map') })}
          onClick={() => m.toggle('miniMap')}
        >
          {compact ? <ChevronDown /> : <ChevronUp />}
        </HudButton>
      </div>
      <div className='ds-surface-card world-map-panel' data-testid='minimap-container'>
        <header className='world-panel-heading world-map-header'>
          <div className='world-map-header-top'>
            <strong>
              <MapIcon />
              {t(m.map.follow ? 'follow' : 'overview')}
            </strong>
            <HudBadge tone='info' className='world-mono-badge'>
              {m.map.zoom.toFixed(1)}×
            </HudBadge>
          </div>
          <HudButton
            active={m.map.follow}
            label={t('follow')}
            onClick={() => m.onCommand('follow')}
            className='world-map-follow-btn'
          >
            {t(m.map.follow ? 'follow' : 'static')}
          </HudButton>
        </header>
        <div className='world-map-body'>
          <div className='world-map-viewport' data-testid='minimap-viewport'>
            <canvas ref={m.mapCanvas} width={256} height={256} aria-label={t('mapLabel')} />
            <div className='world-map-cross' aria-hidden='true' />
            <div ref={m.marker} className='world-map-marker' data-testid='minimap-player-marker'>
              <div ref={m.cone} className='world-map-cone' data-testid='minimap-player-direction'>
                <svg viewBox='0 0 40 40' aria-hidden='true'>
                  <path d='M20 20 L8 4 A18 18 0 0 1 32 4 Z' fill='currentColor' />
                </svg>
                <NavigationArrowIcon />
              </div>
              <span ref={m.edge} hidden>
                {t('edge')}
              </span>
            </div>
            <div className='world-map-compass' aria-hidden='true'>
              <span>{t('north')}</span>
              <span>{t('west')}</span>
              <span>{t('east')}</span>
              <span>{t('south')}</span>
            </div>
            {mapLabels.map((label) => (
              <span
                key={label.id}
                data-testid={`minimap-label-${label.id}`}
                className='world-map-poi-label'
                style={{ left: `${label.u * 100}%`, top: `${label.v * 100}%` }}
              >
                {locale === 'vi' ? label.nameVi : label.nameEn}
              </span>
            ))}
            {m.snapshot?.mapStatus !== 'ready' && (
              <div className='world-map-loading' role='status'>
                {t(m.snapshot?.mapStatus === 'unavailable' ? 'mapUnavailable' : 'mapLoading')}
              </div>
            )}
          </div>
          <div className='world-map-controls'>
            {!compact && (
              <>
                {showRawCoords && (
                  <>
                    <small className='world-sky'>{t('position')}</small>
                    <strong data-testid='minimap-player-coords'>
                      {m.snapshot?.x.toFixed(2) ?? '0.00'} m, {m.snapshot?.z.toFixed(2) ?? '0.00'} m
                    </strong>
                  </>
                )}
                <small>
                  {t('span', {
                    value: computeMiniMapVisibleSpanMeters(
                      m.map.zoom,
                      resolveMiniMapHalfExtentMeters(getActiveTerrainProvider())
                    ),
                  })}
                </small>
              </>
            )}
            <div className='world-inline'>
              <HudButton label={t('zoomIn')} onClick={() => m.zoom(0.35)} disabled={m.map.zoom >= 12}>
                +
              </HudButton>
              <HudButton label={t('zoomOut')} onClick={() => m.zoom(-0.35)} disabled={m.map.zoom <= 2}>
                −
              </HudButton>
            </div>
            {!compact && (
              <HudButton onClick={() => m.setMap((value) => ({ ...value, zoom: 4 }))} disabled={m.map.zoom === 4}>
                {t('resetZoom')}
              </HudButton>
            )}
          </div>
        </div>
      </div>
      <nav className='world-toolbar' aria-label={t('controls')}>
        <HudButton
          active={m.landmarkPanelOpen}
          expanded={m.landmarkPanelOpen}
          label={t('landmarks')}
          onClick={() => m.setLandmarkPanelOpen(!m.landmarkPanelOpen)}
        >
          <Search />
          {t('landmarks')}
        </HudButton>
        <HudButton
          active={m.tour.status === 'playing' || m.tour.status === 'paused'}
          label={t(m.tour.status === 'playing' || m.tour.status === 'paused' ? 'tourStop' : 'tourStart')}
          onClick={() => (m.tour.status === 'playing' || m.tour.status === 'paused' ? m.stopTour() : m.startTour())}
        >
          <Route />
          {t('tour')}
        </HudButton>
        <HudButton label={`${t('reset')} (R)`} onClick={() => m.onCommand('reset')}>
          <RotateCcw />
          {t('reset')}
        </HudButton>
        <HudButton active={m.panels.environmentPanel !== 'hidden'} onClick={() => m.toggle('environmentPanel')}>
          <MapIcon />
          {t('environment')}
        </HudButton>
        <HudButton active={m.panels.secondaryInfo !== 'hidden'} onClick={() => m.toggle('secondaryInfo')}>
          <Activity />
          {t('debug')}
        </HudButton>
        <HudButton label={t('specs')} onClick={() => m.setDialog('specs')}>
          <Info />
          <span className='world-desktop-label'>{t('specs')}</span>
        </HudButton>
        <HudButton label={t(m.fullscreen ? 'exitFullscreen' : 'fullscreen')} onClick={() => void m.toggleFullscreen()}>
          {m.fullscreen ? <Minimize2 /> : <Maximize2 />}
        </HudButton>
      </nav>
      {m.fullscreenError && <p role='status'>{t('fullscreenError')}</p>}
    </section>
  );
}
