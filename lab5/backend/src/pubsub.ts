type Listener = (payload: unknown) => void;

/**
 * Минимальная реализация Pub/Sub без внешних зависимостей.
 * Поддерживает async iteration, необходимое для GraphQL Subscriptions.
 */
export class SimplePubSub {
  private listeners = new Map<string, Set<Listener>>();

  publish(topic: string, payload: unknown): void {
    const topicListeners = this.listeners.get(topic);
    if (!topicListeners) return;
    for (const listener of topicListeners) {
      listener(payload);
    }
  }

  subscribe<T = unknown>(topic: string): AsyncIterableIterator<T> {
    const queue: T[] = [];
    let pending: ((result: IteratorResult<T>) => void) | null = null;
    let closed = false;

    const push: Listener = (payload) => {
      const value = payload as T;
      if (pending) {
        const resolve = pending;
        pending = null;
        resolve({ value, done: false });
      } else {
        queue.push(value);
      }
    };

    let topicListeners = this.listeners.get(topic);
    if (!topicListeners) {
      topicListeners = new Set<Listener>();
      this.listeners.set(topic, topicListeners);
    }
    topicListeners.add(push);

    const iterator: AsyncIterableIterator<T> = {
      [Symbol.asyncIterator]() {
        return iterator;
      },
      next(): Promise<IteratorResult<T>> {
        if (queue.length > 0) {
          return Promise.resolve({ value: queue.shift() as T, done: false });
        }
        if (closed) {
          return Promise.resolve({ value: undefined as unknown as T, done: true });
        }
        return new Promise((resolve) => {
          pending = resolve;
        });
      },
      return(): Promise<IteratorResult<T>> {
        closed = true;
        topicListeners?.delete(push);
        if (pending) {
          const resolve = pending;
          pending = null;
          resolve({ value: undefined as unknown as T, done: true });
        }
        return Promise.resolve({ value: undefined as unknown as T, done: true });
      },
      throw(error?: unknown): Promise<IteratorResult<T>> {
        closed = true;
        topicListeners?.delete(push);
        return Promise.reject(error);
      },
    };

    return iterator;
  }
}
