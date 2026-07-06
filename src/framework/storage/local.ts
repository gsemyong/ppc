import { EventEmitter } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type {
  ClientStorage,
  ServerPubSub,
  ServerSequencer,
  ServerStorage,
  SyncBackend,
} from "framework/storage/types";

function safeFilename(key: string): string {
  return encodeURIComponent(key);
}

function atomicWriteJSON(path: string, data: unknown) {
  const tmp = path + ".tmp";
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(tmp, JSON.stringify(data), "utf8");
  renameSync(tmp, path);
}

function readEventLog(path: string): unknown[] {
  try {
    const raw = readFileSync(path, "utf8");
    const results: unknown[] = [];
    for (const line of raw.trim().split("\n")) {
      if (!line) continue;
      try {
        const record = JSON.parse(line);
        if (
          record &&
          typeof record === "object" &&
          record.type === "batch" &&
          Array.isArray(record.events)
        ) {
          if ("cid" in record) {
            for (const ev of record.events) {
              (ev as any).__cid = record.cid;
            }
          }
          results.push(...record.events);
        } else if (
          record &&
          typeof record === "object" &&
          typeof record.id === "string" &&
          typeof record.seq === "number"
        ) {
          results.push(record);
        } else {
          console.warn(`corrupt event log line in ${path}, skipping`);
        }
      } catch {
        console.warn(`corrupt event log line in ${path}, skipping`);
      }
    }
    return results;
  } catch {
    return [];
  }
}

function clearFile(path: string) {
  try {
    writeFileSync(path, "", "utf8");
  } catch {}
}

function readJSON(path: string): unknown {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

export function createLocalClientStorage(snapshotPath: string): ClientStorage {
  return {
    loadSnapshot() {
      return readJSON(snapshotPath) ?? undefined;
    },
    saveSnapshot(snapshot: unknown) {
      atomicWriteJSON(snapshotPath, snapshot);
    },
  };
}

export function createLocalServerStorage(baseDir: string): ServerStorage {
  mkdirSync(baseDir, { recursive: true });

  return {
    loadSnapshot(key: string) {
      const safeKey = safeFilename(key);
      const path = join(baseDir, `${safeKey}.snapshot.json`);
      const raw = readJSON(path);
      if (!raw) return null;
      return raw as { version: number; seq: number; data: unknown };
    },

    saveSnapshot(key: string, snapshot: { version: number; seq: number; data: unknown }) {
      const safeKey = safeFilename(key);
      const path = join(baseDir, `${safeKey}.snapshot.json`);
      atomicWriteJSON(path, snapshot);
    },

    appendEvents(key: string, events: unknown[], commandId?: string) {
      const safeKey = safeFilename(key);
      const path = join(baseDir, `${safeKey}.events.jsonl`);
      if (events.length === 0) return;
      const batchRecord = JSON.stringify(
        commandId != null ? { type: "batch", cid: commandId, events } : { type: "batch", events },
      );
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, batchRecord + "\n", "utf8");
    },

    getEvents(key: string) {
      const safeKey = safeFilename(key);
      const path = join(baseDir, `${safeKey}.events.jsonl`);
      return readEventLog(path);
    },

    clearEvents(key: string) {
      const safeKey = safeFilename(key);
      const path = join(baseDir, `${safeKey}.events.jsonl`);
      clearFile(path);
    },

    saveCommandId(scopeId: string, commandId: string) {
      const safeKey = safeFilename(scopeId);
      const path = join(baseDir, `${safeKey}.commands.jsonl`);
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, commandId + "\n", "utf8");
    },

    getCommandIds(scopeId: string) {
      const safeKey = safeFilename(scopeId);
      const path = join(baseDir, `${safeKey}.commands.jsonl`);
      const set = new Set<string>();
      try {
        const raw = readFileSync(path, "utf8");
        for (const line of raw.split("\n")) {
          const trimmed = line.trim();
          if (trimmed) set.add(trimmed);
        }
      } catch {}
      return set;
    },

    clearCommandIds(scopeId: string) {
      const safeKey = safeFilename(scopeId);
      const path = join(baseDir, `${safeKey}.commands.jsonl`);
      clearFile(path);
    },
  };
}

function createLocalPubSub(): ServerPubSub {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(Infinity);
  return {
    subscribe(scopeId, handler) {
      emitter.on(scopeId, handler);
      return () => {
        emitter.off(scopeId, handler);
      };
    },
    publish(scopeId, message) {
      emitter.emit(scopeId, message);
    },
  };
}

function createLocalSequencer(): ServerSequencer {
  const seqs = new Map<string, number>();
  return {
    next(scopeId) {
      const next = (seqs.get(scopeId) ?? 0) + 1;
      seqs.set(scopeId, next);
      return next;
    },
  };
}

export function createLocalBackend(storage: string | ServerStorage = ".runtime/server"): SyncBackend {
  return {
    storage: typeof storage === "string" ? createLocalServerStorage(storage) : storage,
    pubsub: createLocalPubSub(),
    sequencer: createLocalSequencer(),
  };
}
