export type EventMap = Record<string, unknown>;
export type EventListener<TPayload> = (payload: TPayload) => void;
export type Unsubscribe = () => void;

export interface EventBusOptions<TEvents extends EventMap> {
  onError?: (error: unknown, event: keyof TEvents) => void;
}

/**
 * Lightweight typed publish/subscribe bus for decoupling simulation systems,
 * zone modules and UI adapters. Pure TypeScript, zero DOM/React/Three deps.
 */
export class WorldEventBus<TEvents extends EventMap> {
  private readonly listeners = new Map<keyof TEvents, Set<EventListener<unknown>>>();
  private readonly onError?: (error: unknown, event: keyof TEvents) => void;

  constructor(options: EventBusOptions<TEvents> = {}) {
    this.onError = options.onError;
  }

  on<K extends keyof TEvents>(event: K, listener: EventListener<TEvents[K]>): Unsubscribe {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    const typedListener = listener as EventListener<unknown>;
    bucket.add(typedListener);
    return () => {
      bucket.delete(typedListener);
      if (bucket.size === 0) this.listeners.delete(event);
    };
  }

  once<K extends keyof TEvents>(event: K, listener: EventListener<TEvents[K]>): Unsubscribe {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      listener(payload);
    });
    return unsubscribe;
  }

  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    // Snapshot so listeners unsubscribing during emit cannot skip siblings.
    const snapshot = Array.from(bucket);
    const errors: unknown[] = [];
    for (const listener of snapshot) {
      try {
        listener(payload);
      } catch (error) {
        if (this.onError) {
          this.onError(error, event);
        } else {
          errors.push(error);
        }
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, `Multiple listeners failed for event "${String(event)}"`);
    }
  }

  listenerCount<K extends keyof TEvents>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
  }
}
