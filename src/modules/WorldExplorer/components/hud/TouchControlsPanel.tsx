'use client';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { ArrowUpCircle, Footprints } from '../Icons';

const joystickDirectionKeys = [
  'joystickEast',
  'joystickNortheast',
  'joystickNorth',
  'joystickNorthwest',
  'joystickWest',
  'joystickSouthwest',
  'joystickSouth',
  'joystickSoutheast',
] as const;

export function TouchControls({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const riding = Boolean(m.snapshot?.vehicle?.riding);
  const joy = m.joystickHandlers;
  const percent = Math.round(m.touch.magnitude * 100);
  // Screen y grows downward, so forward (up on screen) is north.
  const sector = Math.round(Math.atan2(-m.touch.y, m.touch.x) / (Math.PI / 4));
  const directionKey = percent === 0 ? 'joystickCenter' : joystickDirectionKeys[((sector % 8) + 8) % 8];
  return (
    <div className='world-touch-controls' data-hud-interactive='true'>
      <div className='world-joystick-group'>
        <div
          role='slider'
          tabIndex={0}
          aria-label={t('joystick')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={t('joystickValue', { direction: t(directionKey), value: percent })}
          className={`world-joystick ${m.touch.active ? 'world-active' : ''}`}
          {...joy}
          onPointerCancel={joy.onPointerUp}
          onLostPointerCapture={joy.onPointerUp}
        >
          <div className='world-joystick-ring' />
          <div className='world-joystick-thumb' style={{ transform: `translate(${m.touch.x}px,${m.touch.y}px)` }} />
        </div>
        <small>{t('movePercent', { value: Math.round(m.touch.magnitude * 100) })}</small>
      </div>
      <div className='world-touch-actions'>
        {(['sprint', 'jump'] as const).map((action) => {
          const handlers = m.actionHandlers(action);
          const active = m.touch[action] || (action === 'sprint' && m.touch.latched);
          return (
            <button
              type='button'
              key={action}
              className={`world-touch-action world-touch-${action} ${active ? 'world-active' : ''}`}
              aria-label={
                riding
                  ? t(action === 'sprint' ? 'vehicleThrottle' : 'vehicleBrake')
                  : t(action === 'sprint' ? 'touchSprint' : 'jump')
              }
              aria-pressed={active}
              {...handlers}
              onPointerCancel={handlers.onPointerUp}
              onLostPointerCapture={handlers.onPointerUp}
            >
              {action === 'sprint' ? <Footprints /> : <ArrowUpCircle />}
              {riding
                ? t(action === 'sprint' ? 'vehicleThrottle' : 'vehicleBrake')
                : t(action === 'sprint' && m.touch.latched ? 'run' : action)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
