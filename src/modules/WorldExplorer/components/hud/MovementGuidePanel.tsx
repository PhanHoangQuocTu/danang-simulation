'use client';
import type { messages } from '@/messages';
import { getActiveControlGuideInstructions } from '../../controls';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { ChevronDown, ChevronUp, Gamepad2, Keyboard } from '../Icons';
import { HudButton, HudKbd } from './HudPrimitives';

type CopyKey = keyof typeof messages.en.worldExplorer;

const copy: Record<string, [CopyKey, CopyKey]> = {
  'kb-move-wasd': ['move', 'moveDescription'],
  'kb-sprint-shift': ['sprint', 'sprintDescription'],
  'kb-jump-space': ['jump', 'jumpDescription'],
  'mouse-look-orbit': ['orbit', 'orbitDescription'],
  'mouse-wheel-zoom': ['zoom', 'zoomDescription'],
  'touch-virtual-joystick': ['joystick', 'joystickDescription'],
  'touch-camera-swipe': ['swipe', 'swipeDescription'],
  'touch-sprint-action': ['sprint', 'touchSprint'],
  'touch-jump-action': ['jump', 'touchJumpDescription'],
  'touch-multitouch-tip': ['multitouch', 'multitouchDescription'],
};

export function MovementGuide({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const collapsed = m.panels.movementGuide === 'collapsed';
  const instructions = getActiveControlGuideInstructions(m.profile.showTouchControls).map((instruction) => {
    const [title, description] = copy[instruction.id];
    const keys =
      instruction.keys
        ?.map((key) => (key === 'MOUSE' ? t('mouseKey') : (() => (key === 'SCROLL' ? t('scrollKey') : key))()))
        .join(' · ') ?? '';
    return { id: instruction.id, title, description, keys };
  });
  return (
    <section
      className={`world-guide ${collapsed ? '' : 'ds-surface-card'}`}
      data-hud-zone='bottom-left'
      data-hud-interactive='true'
      data-guide-mode={m.panels.movementGuide}
    >
      {collapsed ? (
        <HudButton expanded={false} onClick={() => m.toggle('movementGuide')}>
          {m.profile.showTouchControls ? <Gamepad2 /> : <Keyboard />}
          {t('controls')} <HudKbd>H</HudKbd>
          <ChevronUp />
        </HudButton>
      ) : (
        <>
          <header className='world-panel-heading'>
            <strong>
              {m.profile.showTouchControls ? <Gamepad2 /> : <Keyboard />}
              {t('guide')}
            </strong>
            <HudButton
              expanded
              label={t('collapse', { panel: t('controls') })}
              onClick={() => m.toggle('movementGuide')}
            >
              <ChevronDown />
            </HudButton>
          </header>
          <small className='world-sky'>{t(m.profile.showTouchControls ? 'touchActive' : 'keyboardActive')}</small>
          <ul>
            {instructions.map(({ id, title, description, keys }) => (
              <li key={id}>
                <div>
                  <strong>{t(title)}</strong>
                  <p>{t(description)}</p>
                </div>
                {keys &&
                  (title === 'move' ? (
                    <div className='world-wasd' role='group' aria-label='W A S D'>
                      <HudKbd>W</HudKbd>
                      <div>
                        <HudKbd>A</HudKbd>
                        <HudKbd>S</HudKbd>
                        <HudKbd>D</HudKbd>
                      </div>
                    </div>
                  ) : (
                    <HudKbd>{keys}</HudKbd>
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
