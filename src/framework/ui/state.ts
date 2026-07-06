export type Unsubscribe = () => void;

export type Readable<T> = {
  readonly value: T;
  subscribe(fn: (value: T) => void): Unsubscribe;
};

export type Model<T> = Readable<T> & {
  set(value: T): void;
  update(fn: (value: T) => T): void;
};

const MODEL = Symbol("model");

type ModelInternals<T> = Model<T> & {
  [MODEL]: true;
};

export function isModel<T = unknown>(value: unknown): value is Model<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Partial<ModelInternals<T>>)[MODEL] === true
  );
}

export const model = {
  value<T>(initial: T): Model<T> {
    return createModel(initial);
  },

  text(initial = ""): Model<string> {
    return createModel(initial);
  },

  boolean(initial = false): Model<boolean> {
    return createModel(initial);
  },

  list<T>(initial: T[] = []): Model<T[]> {
    return createModel([...initial]);
  },
};

export function computed<T>(fn: () => T, deps: Readable<unknown>[] = []): Readable<T> {
  const state = createModel(fn());
  for (const dep of deps) {
    dep.subscribe(() => {
      state.set(fn());
    });
  }
  return state;
}

export function action<Args extends unknown[]>(
  fn: (...args: Args) => void,
): (...args: Args) => void {
  return (...args) => fn(...args);
}

export function watch<T>(source: Readable<T>, fn: (value: T) => void): Unsubscribe {
  fn(source.value);
  return source.subscribe(fn);
}

function createModel<T>(initial: T): Model<T> {
  let current = initial;
  const subscribers = new Set<(value: T) => void>();

  const state: ModelInternals<T> = {
    [MODEL]: true,

    get value() {
      return current;
    },

    set(value) {
      if (Object.is(current, value)) return;
      current = value;
      for (const subscriber of subscribers) {
        subscriber(current);
      }
    },

    update(fn) {
      state.set(fn(current));
    },

    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
  };

  return state;
}
