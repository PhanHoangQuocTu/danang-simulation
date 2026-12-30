'use client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useWorldExplorer } from '../hooks/useWorldExplorer';
import {
  MiniMap,
  TimeWeather,
  InformationPanels,
  MovementGuide,
  CharacterStatus,
  TouchControls,
  Interactions,
  HudButton,
} from './WorldHud';
import { LandmarkPanel } from './LandmarkPanel';
import { TourPanel } from './TourPanel';
import '@/styles/world-explorer.css';

export default function WorldExplorerClient() {
  const model = useWorldExplorer();
  const { t } = model;
  return (
    <TooltipProvider delayDuration={250}>
      <div
        ref={model.root}
        className={`world-explorer world-root ${model.profile.showTouchControls ? 'world-touch' : ''}`}
        data-runtime-status={model.status}
        data-player-x={model.snapshot?.x}
        data-player-y={model.snapshot?.y}
        data-player-z={model.snapshot?.z}
        data-player-state={model.snapshot?.animation}
        data-speed={model.snapshot?.speed}
        data-camera-distance={model.snapshot?.cameraDistance}
        data-camera-yaw={model.snapshot?.cameraYaw}
        data-geometries={model.snapshot?.perf.geometriesCount}
        data-textures={model.snapshot?.perf.texturesCount}
        data-fps={model.snapshot?.perf.fps}
      >
        <canvas
          key={model.generation}
          ref={model.canvas}
          className='world-canvas'
          tabIndex={0}
          aria-label={t('summary')}
        />
        <div className='world-hud'>
          <div className='world-top-left'>
            <MiniMap model={model} />
            <TourPanel model={model} />
            <LandmarkPanel model={model} />
            <InformationPanels model={model} />
            <div className='world-bottom-left'>
              <MovementGuide model={model} />
            </div>
          </div>
          <div className='world-top-right'>
            <TimeWeather model={model} />
          </div>
          <div className='world-bottom-right'>
            <CharacterStatus model={model} />
          </div>
          {model.profile.showTouchControls && <TouchControls model={model} />}
        </div>
        <Interactions model={model} />
        {model.realDataState === 'error' && model.status === 'ready' && (
          <div className='ds-surface-card world-real-data-notice' role='alert' data-hud-interactive='true'>
            <p>{t('realDataError')}</p>
            <HudButton onClick={model.retry}>{t('retry')}</HudButton>
          </div>
        )}
        {model.status !== 'ready' && (
          <div className='world-runtime-overlay' role={model.status === 'loading' ? 'status' : 'alert'}>
            <div className='ds-surface-card'>
              <h2>{t(model.status)}</h2>
              {model.realDataState === 'loading' && <p aria-live='polite'>{t('realDataLoading')}</p>}
              {model.status !== 'loading' && (
                <>
                  <p>{t('recovery')}</p>
                  <HudButton onClick={model.retry}>{t('retry')}</HudButton>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
