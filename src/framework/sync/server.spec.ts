import { describe, it, expect } from "bun:test";
import { computeSync } from "framework/sync/server";
import { scopeId } from "framework/sync/protocol";
import { createTestApp } from "framework/testing/test-app";
import { createMemoryServerStorage } from "framework/testing/memory-storage";
import type { ServerStorage } from "framework/storage/types";
import { createLocalBackend } from "framework/storage/local";
import type { JsonValue } from "framework/sync/protocol";

const app = createTestApp("test-token");
const resource = "counter";
const key: JsonValue = { counterId: "test" };
const bid = scopeId(resource, key);

describe("computeSync", () => {
  function makeEvent(seq: number, name: string, payload?: any) {
    return {
      id: `ev-${seq}`,
      seq,
      at: 1000 + seq,
      actor: { id: "u", name: "U" },
      name,
      payload: payload ?? {},
    };
  }

  function setup(storage?: ServerStorage) {
    const eventBuffers = new Map<string, unknown[]>();
    const states = new Map<string, any>();
    const instanceSeqs = new Map<string, number>();
    const s = storage ?? createMemoryServerStorage();
    return { eventBuffers, states, instanceSeqs, storage: s, backend: createLocalBackend(s) };
  }

  it("returns cursor 0 when no state or snapshot exists", () => {
    const ctx = setup();
    const result = computeSync(
      resource,
      key,
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.cursor).toBe(0);
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot!.data).toBeDefined();
    expect(result.events).toBeUndefined();
  });

  it("returns snapshot from storage when cursor is 0", () => {
    const ctx = setup();
    ctx.storage.saveSnapshot(bid, { version: 1, seq: 0, data: { count: 0 } });
    const result = computeSync(
      resource,
      key,
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot!.seq).toBe(0);
  });

  it("returns snapshot from in-memory state when cursor is 0", () => {
    const ctx = setup();
    const state = app.createState("counter");
    ctx.states.set(bid, state);
    ctx.instanceSeqs.set(bid, 5);
    const result = computeSync(
      resource,
      key,
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect((result.snapshot!.data as any).count).toBe(0);
    expect(result.cursor).toBe(5);
  });

  it("returns snapshot when cursor is before buffer start (stale cursor)", () => {
    const ctx = setup();
    const id = bid;
    ctx.instanceSeqs.set(id, 10);
    ctx.eventBuffers.set(id, [
      makeEvent(5, "Incremented", { amount: 1 }),
      makeEvent(6, "Incremented", { amount: 2 }),
    ]);
    const state = app.createState("counter");
    ctx.states.set(id, state);
    const result = computeSync(
      resource,
      key,
      2,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
  });

  it("returns delta events when cursor is within buffer", () => {
    const ctx = setup();
    const id = bid;
    ctx.instanceSeqs.set(id, 10);
    ctx.eventBuffers.set(id, [
      makeEvent(5, "Incremented", { amount: 1 }),
      makeEvent(6, "Incremented", { amount: 2 }),
      makeEvent(7, "Incremented", { amount: 3 }),
    ]);
    const result = computeSync(
      resource,
      key,
      5,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeUndefined();
    expect(result.events).toBeDefined();
    expect(result.events!.length).toBe(2);
    expect((result.events![0] as any).seq).toBe(6);
    expect((result.events![1] as any).seq).toBe(7);
    expect(result.cursor).toBe(7);
  });

  it("returns no events when cursor is current", () => {
    const ctx = setup();
    const id = bid;
    ctx.instanceSeqs.set(id, 10);
    ctx.eventBuffers.set(id, [makeEvent(10, "Incremented", { amount: 1 })]);
    const result = computeSync(
      resource,
      key,
      10,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.events).toBeUndefined();
    expect(result.cursor).toBe(10);
  });

  it("returns snapshot when buffer is empty and cursor is behind", () => {
    const ctx = setup();
    const id = bid;
    const state = app.createState("counter");
    state.count = 42;
    ctx.states.set(id, state);
    ctx.instanceSeqs.set(id, 10);
    const result = computeSync(
      resource,
      key,
      5,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect((result.snapshot!.data as any).count).toBe(42);
    expect(result.cursor).toBe(10);
  });

  it("returns cursor current when buffer empty and cursor equals current seq", () => {
    const ctx = setup();
    const id = bid;
    ctx.instanceSeqs.set(id, 5);
    const result = computeSync(
      resource,
      key,
      5,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.cursor).toBe(5);
  });

  it("handles cursor larger than current seq", () => {
    const ctx = setup();
    const id = bid;
    ctx.instanceSeqs.set(id, 5);
    const result = computeSync(
      resource,
      key,
      100,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect(result.cursor).toBe(0);
  });

  it("different resources do not leak state between scopes", () => {
    const ctx = setup();
    ctx.storage.saveSnapshot(scopeId("counter", key), { version: 1, seq: 3, data: { count: 99 } });
    ctx.states.set(
      scopeId("counter", key),
      (() => {
        const s = app.createState("counter");
        s.count = 99;
        return s;
      })(),
    );
    ctx.instanceSeqs.set(scopeId("counter", key), 3);

    const result = computeSync(
      "doc",
      { docId: "test" },
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot!.data as any).toBeDefined();
    expect(result.cursor).toBe(0);
  });

  it("rejects version-mismatched stored snapshot", () => {
    const ctx = setup();
    const id = bid;
    ctx.storage.saveSnapshot(id, { version: 999, seq: 10, data: { count: 100 } });
    const result = computeSync(
      resource,
      key,
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot!.version).toBe(1);
    expect(result.snapshot!.seq).toBe(10);
    expect(result.cursor).toBe(10);
  });

  it("accepts matching version stored snapshot", () => {
    const ctx = setup();
    const id = bid;
    ctx.storage.saveSnapshot(id, { version: 1, seq: 10, data: { count: 100 } });
    const result = computeSync(
      resource,
      key,
      0,
      ctx.backend,
      ctx.eventBuffers,
      ctx.states,
      ctx.instanceSeqs,
      app,
      "test-gen",
    );
    expect(result.snapshot).toBeDefined();
    expect(result.snapshot!.version).toBe(1);
    expect(result.snapshot!.seq).toBe(10);
    expect(result.cursor).toBe(10);
  });
});

describe("buffer trimming", () => {
  const DELTA_THRESHOLD = 200;

  function makeEvent(seq: number) {
    return {
      id: `ev-${seq}`,
      seq,
      at: 1000 + seq,
      actor: { id: "u", name: "U" },
      name: "Incremented",
      payload: { amount: 1 },
    };
  }

  it("preserves exactly the last DELTA_THRESHOLD events when buffer exceeds threshold", () => {
    const buf = [];
    for (let i = 0; i < DELTA_THRESHOLD + 1; i++) {
      buf.push(makeEvent(i + 1));
    }
    buf.splice(0, buf.length - DELTA_THRESHOLD);

    expect(buf.length).toBe(DELTA_THRESHOLD);
    expect(buf[0]!.seq).toBe(2);
    expect(buf[buf.length - 1]!.seq).toBe(DELTA_THRESHOLD + 1);
  });

  it("computeSync returns snapshot for cursor below trimmed buffer start", () => {
    const resource = "counter";
    const key = { counterId: "trim-test" };

    const eventBuffers = new Map<string, unknown[]>();
    const states = new Map<string, any>();
    const instanceSeqs = new Map<string, number>();

    const bid = 'counter@{"counterId":"trim-test"}';

    const buf = [];
    for (let i = 0; i < DELTA_THRESHOLD + 50; i++) {
      buf.push(makeEvent(i + 1));
    }

    const trimmed = buf.slice(-DELTA_THRESHOLD);
    eventBuffers.set(bid, trimmed);
    instanceSeqs.set(bid, DELTA_THRESHOLD + 50);

    const state = app.createState("counter");
    state.count = 999;
    states.set(bid, state);

    const result = computeSync(
      resource,
      key,
      trimmed[0]!.seq - 1,
      createLocalBackend(createMemoryServerStorage()),
      eventBuffers,
      states,
      instanceSeqs,
      app,
      "test-gen",
    );

    expect(result.snapshot).toBeDefined();
    expect(result.cursor).toBe(DELTA_THRESHOLD + 50);
  });

  it("computeSync returns delta events for cursor within trimmed buffer", () => {
    const resource = "counter";
    const key = { counterId: "trim-test2" };

    const eventBuffers = new Map<string, unknown[]>();
    const states = new Map<string, any>();
    const instanceSeqs = new Map<string, number>();

    const bid = 'counter@{"counterId":"trim-test2"}';

    const buf = [];
    for (let i = 0; i < DELTA_THRESHOLD + 10; i++) {
      buf.push(makeEvent(i + 1));
    }

    const trimmed = buf.slice(-DELTA_THRESHOLD);
    eventBuffers.set(bid, trimmed);
    instanceSeqs.set(bid, DELTA_THRESHOLD + 10);

    const result = computeSync(
      resource,
      key,
      trimmed[0]!.seq + 5,
      createLocalBackend(createMemoryServerStorage()),
      eventBuffers,
      states,
      instanceSeqs,
      app,
      "test-gen",
    );

    expect(result.snapshot).toBeUndefined();
    expect(result.events).toBeDefined();
    expect(result.events!.length).toBeGreaterThan(0);
  });
});
