import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  createLocalBackend,
  createLocalClientStorage,
  createLocalServerStorage,
} from "framework/storage/local";
import { createTempDir } from "framework/testing/temp-dir";

describe("local storage", () => {
  let tempDir: ReturnType<typeof createTempDir> | null = null;

  afterEach(() => {
    tempDir?.cleanup();
    tempDir = null;
  });

  function tempPath(...parts: string[]) {
    tempDir ??= createTempDir();
    return join(tempDir.path, ...parts);
  }

  it("saves and loads a client snapshot", () => {
    const storage = createLocalClientStorage(tempPath("client", "snapshot.json"));

    expect(storage.loadSnapshot()).toBeUndefined();
    storage.saveSnapshot({ version: 1, scopes: [] });

    expect(storage.loadSnapshot()).toEqual({ version: 1, scopes: [] });
  });

  it("saves snapshots, event batches, and command ids per resource scope", () => {
    const storage = createLocalServerStorage(tempPath("server"));

    storage.saveSnapshot("counter@1", { version: 1, seq: 2, data: { count: 2 } });
    storage.appendEvents("counter@1", [{ id: "e3", seq: 3 }], "cmd-1");
    storage.saveCommandId("counter@1", "cmd-1");

    expect(storage.loadSnapshot("counter@1")).toEqual({
      version: 1,
      seq: 2,
      data: { count: 2 },
    });
    expect(storage.getEvents("counter@1")).toEqual([{ id: "e3", seq: 3, __cid: "cmd-1" }]);
    expect(storage.getCommandIds("counter@1")).toEqual(new Set(["cmd-1"]));
    expect(storage.getEvents("counter@2")).toEqual([]);
  });

  it("clears replay data without deleting the latest snapshot", () => {
    const storage = createLocalServerStorage(tempPath("server"));

    storage.saveSnapshot("scope", { version: 1, seq: 1, data: { ok: true } });
    storage.appendEvents("scope", [{ id: "e2", seq: 2 }], "cmd-2");
    storage.saveCommandId("scope", "cmd-2");
    storage.clearEvents("scope");
    storage.clearCommandIds("scope");

    expect(storage.loadSnapshot("scope")).toEqual({ version: 1, seq: 1, data: { ok: true } });
    expect(storage.getEvents("scope")).toEqual([]);
    expect(storage.getCommandIds("scope")).toEqual(new Set());
  });

  it("keeps resource scope ids inside the storage directory", () => {
    const root = tempPath("server");
    const storage = createLocalServerStorage(root);

    storage.saveSnapshot("../outside", { version: 1, seq: 0, data: {} });
    storage.appendEvents("a/b/c", [{ id: "e1", seq: 1 }]);

    expect(existsSync(join(root, "..", "outside.snapshot.json"))).toBe(false);
    expect(storage.loadSnapshot("../outside")).toEqual({ version: 1, seq: 0, data: {} });
    expect(storage.getEvents("a/b/c")).toEqual([{ id: "e1", seq: 1 }]);
  });

  describe("corrupt files", () => {
    let warn: typeof console.warn;

    beforeEach(() => {
      warn = console.warn;
      console.warn = () => {};
    });

    afterEach(() => {
      console.warn = warn;
    });

    it("ignores corrupt client snapshots, server snapshots, and event log lines", () => {
      const clientPath = tempPath("client.json");
      const serverRoot = tempPath("server");

      mkdirSync(serverRoot, { recursive: true });
      writeFileSync(clientPath, "not json", "utf8");
      writeFileSync(join(serverRoot, "bad.snapshot.json"), "not json", "utf8");
      writeFileSync(
        join(serverRoot, "scope.events.jsonl"),
        '{"id":"e1","seq":1}\nnot json\n{"id":"e2","seq":2}\n',
        "utf8",
      );

      expect(createLocalClientStorage(clientPath).loadSnapshot()).toBeUndefined();
      const server = createLocalServerStorage(serverRoot);
      expect(server.loadSnapshot("bad")).toBeNull();
      expect(server.getEvents("scope")).toEqual([
        { id: "e1", seq: 1 },
        { id: "e2", seq: 2 },
      ]);
    });
  });

  it("builds the local development backend in one call", async () => {
    const backend = createLocalBackend(tempPath("server"));
    const seen: unknown[] = [];

    const unsubscribe = backend.pubsub.subscribe("scope", (message) => seen.push(message));
    backend.pubsub.publish("scope", { ok: true });
    unsubscribe();
    backend.pubsub.publish("scope", { ignored: true });

    expect(seen).toEqual([{ ok: true }]);
    expect(await backend.sequencer.next("scope")).toBe(1);
    expect(await backend.sequencer.next("scope")).toBe(2);
    expect(backend.storage.getEvents("scope")).toEqual([]);
  });
});
