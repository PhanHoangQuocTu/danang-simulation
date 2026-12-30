import { describe, expect, it, vi } from 'vitest';
import { WorldEventBus } from '../events';

interface SampleEvents extends Record<string, unknown> {
  'player:moved': { x: number; z: number };
  'zone:mounted': { zoneId: string };
}

describe('WorldEventBus', () => {
  it('delivers typed payloads and supports unsubscribe', () => {
    const bus = new WorldEventBus<SampleEvents>();
    const received: { x: number; z: number }[] = [];
    const unsubscribe = bus.on('player:moved', (payload) => received.push(payload));

    bus.emit('player:moved', { x: 1, z: 2 });
    expect(bus.listenerCount('player:moved')).toBe(1);

    unsubscribe();
    bus.emit('player:moved', { x: 3, z: 4 });

    expect(received).toEqual([{ x: 1, z: 2 }]);
    expect(bus.listenerCount('player:moved')).toBe(0);
  });

  it('supports once listeners without skipping sibling listeners', () => {
    const bus = new WorldEventBus<SampleEvents>();
    const calls: string[] = [];

    bus.once('zone:mounted', ({ zoneId }) => calls.push(`once:${zoneId}`));
    bus.on('zone:mounted', ({ zoneId }) => calls.push(`on:${zoneId}`));

    bus.emit('zone:mounted', { zoneId: 'bach-dang' });
    bus.emit('zone:mounted', { zoneId: 'nga6' });

    expect(calls).toEqual(['once:bach-dang', 'on:bach-dang', 'on:nga6']);
  });

  it('routes listener exceptions to onError without blocking remaining listeners', () => {
    const onError = vi.fn();
    const bus = new WorldEventBus<SampleEvents>({ onError });
    const survivor = vi.fn();

    bus.on('zone:mounted', () => {
      throw new Error('boom');
    });
    bus.on('zone:mounted', survivor);

    bus.emit('zone:mounted', { zoneId: 'dragon-bridge' });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[1]).toBe('zone:mounted');
    expect(survivor).toHaveBeenCalledWith({ zoneId: 'dragon-bridge' });
  });

  it('throws AggregateError when multiple listeners fail without an onError handler', () => {
    const bus = new WorldEventBus<SampleEvents>();
    bus.on('zone:mounted', () => {
      throw new Error('first');
    });
    bus.on('zone:mounted', () => {
      throw new Error('second');
    });

    expect(() => bus.emit('zone:mounted', { zoneId: 'han-bridge' })).toThrow(AggregateError);
  });

  it('clears all listeners cleanly', () => {
    const bus = new WorldEventBus<SampleEvents>();
    const listener = vi.fn();
    bus.on('player:moved', listener);
    bus.clear();
    bus.emit('player:moved', { x: 0, z: 0 });
    expect(listener).not.toHaveBeenCalled();
    expect(bus.listenerCount('player:moved')).toBe(0);
  });
});
