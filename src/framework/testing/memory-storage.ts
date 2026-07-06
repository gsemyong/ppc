import type { ClientStorage, ServerStorage, SyncBackend } from "framework/storage/types";
import { createLocalBackend } from "framework/storage/local";

export function createMemoryClientStorage(): ClientStorage & { _snapshot: unknown } {
  let snapshot: unknown = undefined;
  const storage: ClientStorage & { _snapshot: unknown } = {
    _snapshot: undefined,
    loadSnapshot() {
      return snapshot;
    },
    saveSnapshot(s: unknown) {
      snapshot = s;
      (storage as any)._snapshot = s;
    },
  };
  return storage;
}

export function createFailingClientStorage(failures?: {
  loadSnapshot?: Error | "throw";
  saveSnapshot?: Error | "throw";
}): ClientStorage {
  let snapshot: unknown = undefined;
  return {
    loadSnapshot() {
      if (failures?.loadSnapshot) {
        throw failures.loadSnapshot === "throw"
          ? new Error("loadSnapshot failed")
          : failures.loadSnapshot;
      }
      return snapshot;
    },
    saveSnapshot(s: unknown) {
      if (failures?.saveSnapshot) {
        throw failures.saveSnapshot === "throw"
          ? new Error("saveSnapshot failed")
          : failures.saveSnapshot;
      }
      snapshot = s;
    },
  };
}

export type DebuggableMemoryServerStorage = ServerStorage & {
  _debugScopeIds(): string[];
};

export function createMemoryServerStorage(): DebuggableMemoryServerStorage {
  const snapshots = new Map<string, { version: number; seq: number; data: unknown }>();
  const events = new Map<string, unknown[]>();
  const commandIds = new Map<string, Set<string>>();

  const storage: DebuggableMemoryServerStorage = {
    loadSnapshot(key: string) {
      return snapshots.get(key) ?? null;
    },
    saveSnapshot(key: string, snapshot: { version: number; seq: number; data: unknown }) {
      snapshots.set(key, snapshot);
    },
    appendEvents(key: string, evts: unknown[], _commandId?: string) {
      const existing = events.get(key) ?? [];
      events.set(key, [...existing, ...evts]);
    },
    getEvents(key: string) {
      return events.get(key) ?? [];
    },
    clearEvents(key: string) {
      events.set(key, []);
    },
    saveCommandId(scopeId: string, commandId: string) {
      let set = commandIds.get(scopeId);
      if (!set) {
        set = new Set();
        commandIds.set(scopeId, set);
      }
      set.add(commandId);
    },
    getCommandIds(scopeId: string) {
      return commandIds.get(scopeId) ?? new Set();
    },
    clearCommandIds(scopeId: string) {
      commandIds.delete(scopeId);
    },
    _debugScopeIds() {
      return [...new Set([...snapshots.keys(), ...events.keys(), ...commandIds.keys()])];
    },
  };

  return storage;
}

export function createFailingMemoryServerStorage(failures?: {
  saveSnapshot?: Error | "throw";
  appendEvents?: Error | "throw";
  clearEvents?: Error | "throw";
}): ServerStorage {
  const inner = createMemoryServerStorage();

  return {
    loadSnapshot(key) {
      return inner.loadSnapshot(key);
    },
    saveSnapshot(key, snapshot) {
      if (failures?.saveSnapshot) {
        throw failures.saveSnapshot === "throw"
          ? new Error("saveSnapshot failed")
          : failures.saveSnapshot;
      }
      return inner.saveSnapshot(key, snapshot);
    },
    appendEvents(key, events, commandId?) {
      if (failures?.appendEvents) {
        throw failures.appendEvents === "throw"
          ? new Error("appendEvents failed")
          : failures.appendEvents;
      }
      return inner.appendEvents(key, events, commandId);
    },
    getEvents(key) {
      return inner.getEvents(key);
    },
    clearEvents(key) {
      if (failures?.clearEvents) {
        throw failures.clearEvents === "throw"
          ? new Error("clearEvents failed")
          : failures.clearEvents;
      }
      return inner.clearEvents(key);
    },
    saveCommandId(scopeId, commandId) {
      return inner.saveCommandId(scopeId, commandId);
    },
    getCommandIds(scopeId) {
      return inner.getCommandIds(scopeId);
    },
    clearCommandIds(scopeId) {
      return inner.clearCommandIds(scopeId);
    },
  };
}

export function createMemoryBackend(): SyncBackend {
  return createLocalBackend(createMemoryServerStorage());
}
