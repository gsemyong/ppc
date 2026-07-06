import type { Snapshot } from "framework/sync/protocol";

export type ClientStorage = {
  loadSnapshot(): Promise<unknown> | unknown;
  saveSnapshot(snapshot: unknown): Promise<void> | void;
};

export interface ServerStorage {
  loadSnapshot(key: string): Snapshot | null;
  saveSnapshot(key: string, snapshot: Snapshot): void;
  appendEvents(key: string, events: unknown[], commandId?: string): void;
  getEvents(key: string): unknown[];
  clearEvents(key: string): void;
  saveCommandId(scopeId: string, commandId: string): void;
  getCommandIds(scopeId: string): Set<string>;
  clearCommandIds(scopeId: string): void;
}

export interface ServerPubSub {
  subscribe(scopeId: string, handler: (message: unknown) => void): () => void;
  publish(scopeId: string, message: unknown): void;
}

export interface ServerSequencer {
  next(scopeId: string): Promise<number> | number;
}

export interface SyncBackend {
  storage: ServerStorage;
  pubsub: ServerPubSub;
  sequencer: ServerSequencer;
}
