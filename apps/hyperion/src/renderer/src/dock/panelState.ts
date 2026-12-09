/**
 * The dock panels' state stores (plan W02, Design note 5; the brainstorm's "The panel contract"):
 * a panel's own state, kept outside its component, so that a panel hidden, moved or docked back
 * comes back as it was.
 *
 * @remarks
 * The stores are in memory and in no layout. State the crew shares lives on the server, and a
 * panel's own state across launches is a later ask.
 */

import { useCallback, useSyncExternalStore } from "react";

import { parseInstanceId } from "./catalogue";
import type { PanelInstanceId } from "./catalogue";

/**
 * A typed key of one value of a panel's state, made once as a module constant of the panel's, with
 * the value a fresh instance starts from.
 *
 * @remarks
 * It holds each store's value itself, by the store, so that a value read back has the key's type
 * with no cast; a store dropped takes its values with it.
 */
export class PanelStateKey<T> {
  readonly #values = new WeakMap<PanelStore, { readonly value: T }>();

  /**
   * @param name - The value's name, for diagnostics.
   * @param initial - The value of an instance that has written none.
   */
  constructor(
    readonly name: string,
    readonly initial: T,
  ) {}

  /**
   * The value `store` holds under this key, for {@link PanelStore.read}.
   *
   * @internal Panels read through the store.
   */
  valueIn(store: PanelStore): T {
    const held = this.#values.get(store);
    return held === undefined ? this.initial : held.value;
  }

  /**
   * Holds `value` in `store` under this key, for {@link PanelStore.write}, which tells the key's
   * watchers.
   *
   * @internal Panels write through the store, since this tells no watcher.
   * @returns Whether the value changed.
   */
  holdIn(store: PanelStore, value: T): boolean {
    if (Object.is(this.valueIn(store), value)) {
      return false;
    }
    this.#values.set(store, { value });
    return true;
  }
}

/** One panel instance's state: values by {@link PanelStateKey}, each watched. */
export class PanelStore {
  readonly #watchers = new Map<object, Set<() => void>>();

  /** The value under `key`: its initial until one is written. */
  read<T>(key: PanelStateKey<T>): T {
    return key.valueIn(this);
  }

  /** Writes `value` under `key`, telling its watchers if it changed. */
  write<T>(key: PanelStateKey<T>, value: T): void {
    if (key.holdIn(this, value)) {
      for (const watcher of this.#watchers.get(key) ?? []) {
        watcher();
      }
    }
  }

  /**
   * Calls `onChange` with the value under `key` each time it changes, until the returned function
   * is called.
   */
  watch<T>(key: PanelStateKey<T>, onChange: (value: T) => void): () => void {
    const watcher = (): void => {
      onChange(this.read(key));
    };
    const watchers = this.#watchers.get(key) ?? new Set<() => void>();
    watchers.add(watcher);
    this.#watchers.set(key, watchers);
    return () => {
      watchers.delete(watcher);
      if (watchers.size === 0 && this.#watchers.get(key) === watchers) {
        this.#watchers.delete(key);
      }
    };
  }
}

/**
 * The dock's stores, one per panel instance, keyed by its instance ID.
 *
 * @remarks
 * A first copy's store outlives hiding, moving and docking back; a further copy's goes when it is
 * hidden (Decision 8), so that the next copy of that number starts afresh.
 */
export class PanelStates {
  readonly #stores = new Map<PanelInstanceId, PanelStore>();

  /** The instance's store, made at its first ask. */
  of(instance: PanelInstanceId): PanelStore {
    const found = this.#stores.get(instance);
    if (found !== undefined) {
      return found;
    }
    const store = new PanelStore();
    this.#stores.set(instance, store);
    return store;
  }

  /** Tells the stores the instance was hidden: a further copy's state is discarded. */
  hidden(instance: PanelInstanceId): void {
    const parsed = parseInstanceId(instance);
    if (parsed === null || parsed.copy > 1) {
      this.#stores.delete(instance);
    }
  }
}

/** Reads and writes one value of a panel's state, re-rendering the component as it changes. */
export function usePanelState<T>(
  store: PanelStore,
  key: PanelStateKey<T>,
): readonly [T, (value: T) => void] {
  const subscribe = useCallback((onChange: () => void) => store.watch(key, onChange), [store, key]);
  const value = useSyncExternalStore(subscribe, () => store.read(key));
  const set = useCallback(
    (next: T) => {
      store.write(key, next);
    },
    [store, key],
  );
  return [value, set];
}
