import { describe, expect, it, vi } from 'vitest';
import { EngineRuntime, type FrameScheduler } from '../runtime';
import { SystemPipeline, type SimulationSystem } from '../pipeline';

function createManualScheduler(): { scheduler: FrameScheduler; step(timestampMs: number): void } {
  let nextId = 1;
  const pending = new Map<number, (timestampMs: number) => void>();
  return {
    scheduler: {
      request(callback) {
        const id = nextId++;
        pending.set(id, callback);
        return id;
      },
      cancel(handle) {
        pending.delete(handle);
      },
    },
    step(timestampMs: number) {
      const entries = Array.from(pending.entries());
      pending.clear();
      for (const [, callback] of entries) callback(timestampMs);
    },
  };
}

describe('SystemPipeline', () => {
  it('runs systems in deterministic priority order and preserves tie registration order', () => {
    const pipeline = new SystemPipeline();
    const trace: string[] = [];

    const makeSystem = (id: string, priority: number): SimulationSystem => ({
      id,
      priority,
      init() {
        trace.push(`init:${id}`);
      },
      update(dt) {
        trace.push(`update:${id}:${dt.toFixed(2)}`);
      },
      dispose() {
        trace.push(`dispose:${id}`);
      },
    });

    pipeline.register(makeSystem('render', 100));
    pipeline.register(makeSystem('physics-a', 10));
    pipeline.register(makeSystem('physics-b', 10));
    pipeline.register(makeSystem('input', 0));

    expect(pipeline.listIds()).toEqual(['input', 'physics-a', 'physics-b', 'render']);

    pipeline.update(0.016, 16);
    pipeline.dispose();

    expect(trace).toEqual([
      'init:input',
      'update:input:0.02',
      'init:physics-a',
      'update:physics-a:0.02',
      'init:physics-b',
      'update:physics-b:0.02',
      'init:render',
      'update:render:0.02',
      'dispose:render',
      'dispose:physics-b',
      'dispose:physics-a',
      'dispose:input',
    ]);
  });

  it('supports toggling enabled state and dynamic unregistration', () => {
    const pipeline = new SystemPipeline();
    const updateA = vi.fn();
    const disposeA = vi.fn();
    const updateB = vi.fn();

    pipeline.register({ id: 'a', priority: 1, update: updateA, dispose: disposeA });
    pipeline.register({ id: 'b', priority: 2, update: updateB, dispose: vi.fn() });

    pipeline.setEnabled('a', false);
    expect(pipeline.isEnabled('a')).toBe(false);
    pipeline.update(0.016, 16);
    expect(updateA).not.toHaveBeenCalled();
    expect(updateB).toHaveBeenCalledTimes(1);

    expect(pipeline.unregister('a')).toBe(true);
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(pipeline.has('a')).toBe(false);
  });

  it('rejects duplicate ids, empty ids, non-finite priorities, and post-dispose registration', () => {
    const pipeline = new SystemPipeline();
    const noop = vi.fn();

    expect(() => pipeline.register({ id: '  ', priority: 1, update: noop, dispose: noop })).toThrow();
    expect(() => pipeline.register({ id: 'bad', priority: Number.NaN, update: noop, dispose: noop })).toThrow();

    pipeline.register({ id: 'dup', priority: 1, update: noop, dispose: noop });
    expect(() => pipeline.register({ id: 'dup', priority: 2, update: noop, dispose: noop })).toThrow();

    pipeline.dispose();
    expect(() => pipeline.register({ id: 'late', priority: 1, update: noop, dispose: noop })).toThrow();
  });

  it('plugs directly into EngineRuntime as a RuntimeSystem', () => {
    const { scheduler, step } = createManualScheduler();
    const pipeline = new SystemPipeline();
    const onError = vi.fn();
    const ticks: number[] = [];

    pipeline.register({
      id: 'traffic',
      priority: 20,
      update(dt) {
        ticks.push(dt);
      },
      dispose: vi.fn(),
    });

    const runtime = new EngineRuntime(scheduler, [pipeline], onError);
    runtime.start();
    step(100);
    step(116);
    runtime.dispose();

    expect(onError).not.toHaveBeenCalled();
    expect(ticks).toEqual([0, 0.016]);
  });
});
