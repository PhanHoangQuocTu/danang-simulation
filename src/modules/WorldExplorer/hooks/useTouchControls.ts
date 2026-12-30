'use client';
import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { computeNormalizedJoystickInput } from '@/engine/controls/input';
import type { AdaptiveDeviceProfile } from '@/engine/core/type';
import type { WorldRuntime } from '../runtime/world';
import type { HudDialogState } from '../store/useWorldHudStore';

export interface UseTouchControlsOptions {
  readonly runtimeRef: RefObject<WorldRuntime | null>;
  readonly profile: AdaptiveDeviceProfile;
  readonly dialog: HudDialogState;
  readonly cancelTourOnTakeover: () => void;
}

/**
 * Encapsulates virtual joystick and sprint/jump touch controls (pointer
 * capture, keyboard accessibility, double-tap sprint latch, and clean reset).
 */
export function useTouchControls({ runtimeRef, profile, dialog, cancelTourOnTakeover }: UseTouchControlsOptions) {
  const [touch, setTouch] = useState({
    x: 0,
    y: 0,
    magnitude: 0,
    active: false,
    sprint: false,
    latched: false,
    jump: false,
  });

  const pointer = useRef<number | null>(null);
  const joystickCenter = useRef({ x: 0, y: 0 });
  const sprintTap = useRef(Number.NEGATIVE_INFINITY);
  const actionPointers = useRef<{ sprint: number | null; jump: number | null }>({ sprint: null, jump: null });

  const resetTouch = useCallback(() => {
    pointer.current = null;
    actionPointers.current = { sprint: null, jump: null };
    setTouch({ x: 0, y: 0, magnitude: 0, active: false, sprint: false, latched: false, jump: false });
  }, []);

  const setJoystick = (event: React.PointerEvent<HTMLElement>) => {
    const radius = profile.formFactor === 'tablet' ? 54 : 44;
    const result = computeNormalizedJoystickInput(
      event.clientX - joystickCenter.current.x,
      event.clientY - joystickCenter.current.y,
      radius,
      0.12
    );
    runtimeRef.current?.joystick(result.input);
    setTouch((current) => ({
      ...current,
      x: result.thumbOffsetPx.x,
      y: result.thumbOffsetPx.y,
      magnitude: result.input.magnitude,
      active: true,
    }));
  };

  const joystickHandlers = {
    onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
      const directions: Record<string, [number, number]> = {
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const direction = directions[event.code];
      if (!direction || dialog) return;
      cancelTourOnTakeover();
      event.preventDefault();
      runtimeRef.current?.joystick({ x: direction[0], y: direction[1], magnitude: 1, active: true });
      setTouch((current) => ({ ...current, x: direction[0] * 44, y: -direction[1] * 44, magnitude: 1, active: true }));
    },
    onKeyUp(event: React.KeyboardEvent<HTMLElement>) {
      if (!event.code.startsWith('Arrow')) return;
      runtimeRef.current?.joystick({ x: 0, y: 0, magnitude: 0, active: false });
      setTouch((current) => ({ ...current, x: 0, y: 0, magnitude: 0, active: false }));
    },
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      event.preventDefault();
      event.stopPropagation();
      if (dialog || pointer.current !== null) return;
      cancelTourOnTakeover();
      pointer.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect = event.currentTarget.getBoundingClientRect();
      joystickCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      setJoystick(event);
    },
    onPointerMove(event: React.PointerEvent<HTMLElement>) {
      if (pointer.current === event.pointerId) {
        event.preventDefault();
        setJoystick(event);
      }
    },
    onPointerUp(event: React.PointerEvent<HTMLElement>) {
      if (pointer.current !== event.pointerId) return;
      pointer.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      runtimeRef.current?.joystick({ x: 0, y: 0, magnitude: 0, active: false });
      setTouch((current) => ({ ...current, x: 0, y: 0, magnitude: 0, active: false }));
    },
  };

  const actionHandlers = (action: 'sprint' | 'jump') => ({
    onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
      event.preventDefault();
      event.stopPropagation();
      if (dialog || actionPointers.current[action] !== null) return;
      cancelTourOnTakeover();
      actionPointers.current[action] = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      runtimeRef.current?.action(action, true);
      setTouch((current) => ({ ...current, [action]: true }));
      if (action === 'sprint') {
        const now = performance.now();
        if (now - sprintTap.current < 320) {
          setTouch((current) => {
            runtimeRef.current?.action('sprintLatched', !current.latched);
            return { ...current, latched: !current.latched };
          });
          sprintTap.current = Number.NEGATIVE_INFINITY;
        } else {
          sprintTap.current = now;
        }
      }
    },
    onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
      if (actionPointers.current[action] !== event.pointerId) return;
      actionPointers.current[action] = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      runtimeRef.current?.action(action, false);
      setTouch((current) => ({ ...current, [action]: false }));
    },
    onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        runtimeRef.current?.action(action, true);
        setTouch((current) => ({ ...current, [action]: true }));
      }
    },
    onKeyUp() {
      runtimeRef.current?.action(action, false);
      setTouch((current) => ({ ...current, [action]: false }));
    },
  });

  return { touch, resetTouch, joystickHandlers, actionHandlers };
}
