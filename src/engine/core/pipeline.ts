import type { RuntimeSystem } from './runtime';

/**
 * Named, prioritized unit of per-frame simulation work.
 * Lower `priority` values run earlier each frame; ties preserve registration order.
 */
export interface SimulationSystem extends RuntimeSystem {
  readonly id: string;
  readonly priority: number;
  enabled?: boolean;
  init?(): void;
}

interface PipelineEntry {
  readonly system: SimulationSystem;
  readonly order: number;
  initialized: boolean;
  enabled: boolean;
}

/**
 * Deterministic priority-ordered pipeline of simulation systems.
 * Implements `RuntimeSystem` so it plugs directly into `EngineRuntime`.
 */
export class SystemPipeline implements RuntimeSystem {
  private readonly entries = new Map<string, PipelineEntry>();
  private ordered: PipelineEntry[] = [];
  private nextOrder = 0;
  private disposed = false;

  register(system: SimulationSystem): void {
    if (this.disposed) throw new Error('SystemPipeline is disposed');
    const id = system.id.trim();
    if (!id) throw new Error('SimulationSystem id must be non-empty');
    if (!Number.isFinite(system.priority)) {
      throw new Error(`SimulationSystem "${id}" priority must be finite`);
    }
    if (this.entries.has(id)) {
      throw new Error(`Duplicate SimulationSystem id: ${id}`);
    }
    const entry: PipelineEntry = {
      system,
      order: this.nextOrder++,
      initialized: false,
      enabled: system.enabled ?? true,
    };
    this.entries.set(id, entry);
    this.rebuildOrder();
  }

  unregister(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.rebuildOrder();
    entry.system.dispose();
    return true;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown SimulationSystem: ${id}`);
    entry.enabled = enabled;
  }

  isEnabled(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown SimulationSystem: ${id}`);
    return entry.enabled;
  }

  listIds(): string[] {
    return this.ordered.map((entry) => entry.system.id);
  }

  initAll(): void {
    if (this.disposed) throw new Error('SystemPipeline is disposed');
    for (const entry of this.ordered) {
      if (!entry.initialized) {
        entry.system.init?.();
        entry.initialized = true;
      }
    }
  }

  update(deltaSeconds: number, timestampMs: number): void {
    if (this.disposed) throw new Error('SystemPipeline is disposed');
    // Iterate over a snapshot in case a system registers/unregisters during update.
    const snapshot = this.ordered.slice();
    for (const entry of snapshot) {
      if (this.disposed) break;
      if (!this.entries.has(entry.system.id)) continue;
      if (!entry.enabled) continue;
      if (!entry.initialized) {
        entry.system.init?.();
        entry.initialized = true;
      }
      entry.system.update(deltaSeconds, timestampMs);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const toDispose = this.ordered.slice().reverse();
    this.entries.clear();
    this.ordered = [];
    const errors: unknown[] = [];
    for (const entry of toDispose) {
      try {
        entry.system.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, 'SystemPipeline cleanup failed');
    }
  }

  private rebuildOrder(): void {
    this.ordered = Array.from(this.entries.values()).sort((a, b) => {
      if (a.system.priority !== b.system.priority) {
        return a.system.priority - b.system.priority;
      }
      return a.order - b.order;
    });
  }
}
