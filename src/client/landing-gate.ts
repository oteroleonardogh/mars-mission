/** Holds what arrives while the rover is still landing, and delivers it once it has landed. */
export interface Gate<T> {
  /** Starts holding, and forgets what an earlier landing was still holding. */
  close(): void;
  /** Delivers everything held, in the order it came, and lets the rest straight through. */
  open(): void;
  pass(item: T): void;
}

export function createGate<T>(deliver: (item: T) => void): Gate<T> {
  let closed = false;
  let held: T[] = [];

  return {
    close() {
      closed = true;
      held = [];
    },

    open() {
      closed = false;
      const waiting = held;
      held = [];
      waiting.forEach(deliver);
    },

    pass(item) {
      if (closed) held.push(item);
      else deliver(item);
    },
  };
}
