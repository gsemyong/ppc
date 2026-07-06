import { afterEach, describe, expect, it } from "bun:test";
import { connect } from "framework/sync/client";
import { serve } from "framework/sync/server";
import {
  createMemoryClientStorage,
  createMemoryServerStorage,
} from "framework/testing/memory-storage";
import { createTestApp } from "framework/testing/test-app";
import { poll } from "framework/testing/wait";
import { createLocalBackend } from "framework/storage/local";

const app = createTestApp("test-token");

describe("realtime resource semantics", () => {
  let handle: ReturnType<typeof serve> | null = null;

  afterEach(() => {
    handle?.stop();
    handle = null;
  });

  function startServer() {
    handle = serve(app, {
      port: 0,
      backend: createLocalBackend(createMemoryServerStorage()),
      snapshotIntervalMs: 60000,
    });
    return handle.url;
  }

  async function connectClient(url: URL) {
    return connect(app, {
      wsUrl: `${url.origin.replace("http", "ws")}/ws`,
      token: "test-token",
      storage: createMemoryClientStorage(),
      reconnectMs: 99999,
      persistIntervalMs: 99999,
    });
  }

  it("combines durable state, signals, and streams without conflating replay semantics", async () => {
    const url = startServer();
    const clientA = await connectClient(url);
    const clientB = await connectClient(url);

    const docA = clientA.doc({ docId: "demo" });
    const docB = clientB.doc({ docId: "demo" });
    docA.subscribe(() => {});
    docB.subscribe(() => {});
    await poll(() => !docA.sync.syncing && !docB.sync.syncing);

    const signals: unknown[] = [];
    const streams: unknown[] = [];
    docB.on.CursorMoved((signal) => signals.push(signal));
    docB.watch.CursorTrail((event) => streams.push(event));

    docA.changeBody("durable text");
    await poll(() => docB.body === "durable text");
    const durableCursor = docB.sync.cursor;

    docA.send.CursorMoved({ line: 1, col: 2 });
    const trail = docA.open.CursorTrail({ color: "gold" });
    expect(trail).not.toBeNull();
    trail?.push({ line: 1, col: 2 });
    trail?.close({ reason: "done" });

    await poll(() => signals.length === 1 && streams.length === 3);
    expect(docB.body).toBe("durable text");
    expect(docB.sync.cursor).toBe(durableCursor);

    const lateClient = await connectClient(url);
    const lateDoc = lateClient.doc({ docId: "demo" });
    const lateSignals: unknown[] = [];
    const lateStreams: unknown[] = [];
    lateDoc.on.CursorMoved((signal) => lateSignals.push(signal));
    lateDoc.watch.CursorTrail((event) => lateStreams.push(event));
    lateDoc.subscribe(() => {});

    await poll(() => lateDoc.body === "durable text");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(lateDoc.body).toBe("durable text");
    expect(lateSignals).toEqual([]);
    expect(lateStreams).toEqual([]);
  });
});
