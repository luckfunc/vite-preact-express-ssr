export interface Signal<T> {
  get(): T;
  set(next: T | ((prev: T) => T)): void;
}

type Listener = () => void;

let activeListener: Listener | null = null;

export function signal<T>(initial: T): Signal<T> {
  let value = initial;
  const listeners = new Set<Listener>();

  return {
    get(): T {
      if (activeListener) {
        listeners.add(activeListener);
      }
      return value;
    },
    set(next: T | ((prev: T) => T)): void {
      const updated = typeof next === 'function' ? (next as (prev: T) => T)(value) : next;
      if (Object.is(value, updated)) {
        return;
      }
      value = updated;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

export function effect(fn: Listener): void {
  const run = () => {
    activeListener = run;
    try {
      fn();
    } finally {
      activeListener = null;
    }
  };
  run();
}
