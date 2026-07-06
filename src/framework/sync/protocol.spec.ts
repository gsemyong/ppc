import { describe, it, expect } from "bun:test";
import { scopeId, validateClientMessage, validateServerMessage } from "framework/sync/protocol";

const jsonKeys: unknown[] = [
  "",
  "room",
  0,
  42,
  true,
  false,
  null,
  [],
  ["a", "b"],
  { a: "1", b: "2" },
  { nested: { z: "last", a: "first" } },
];

describe("protocol", () => {
  describe("scopeId collision resistance", () => {
    it("distinguishes string 1 from number 1", () => {
      expect(scopeId("r", "1")).not.toBe(scopeId("r", 1));
    });

    it("distinguishes string true from boolean true", () => {
      expect(scopeId("r", "true")).not.toBe(scopeId("r", true));
    });

    it("distinguishes string false from boolean false", () => {
      expect(scopeId("r", "false")).not.toBe(scopeId("r", false));
    });

    it("distinguishes string null from null", () => {
      expect(scopeId("r", "null")).not.toBe(scopeId("r", null));
    });

    it("distinguishes array-like string from actual array", () => {
      expect(scopeId("r", "[a,b]")).not.toBe(scopeId("r", ["a", "b"]));
    });

    it("distinguishes object-like string from actual object", () => {
      expect(scopeId("r", '{"a":1}')).not.toBe(scopeId("r", { a: 1 }));
    });

    it("distinguishes string with @ from resource separator", () => {
      const id1 = scopeId("chat", "room@1");
      const id2 = scopeId("chat@room", "1");
      expect(id1).not.toBe(id2);
    });

    it("distinguishes array with nested array from similar string", () => {
      expect(scopeId("r", ["a,b"])).not.toBe(scopeId("r", "a,b"));
    });

    it("different numbers produce different IDs", () => {
      expect(scopeId("r", 1)).not.toBe(scopeId("r", 2));
      expect(scopeId("r", -1)).not.toBe(scopeId("r", 1));
      expect(scopeId("r", 0)).not.toBe(scopeId("r", 1));
    });

    it("object keys with special characters are safe", () => {
      const k = { "a:b": 1, "c,d": 2 };
      expect(scopeId("r", k)).toBe(scopeId("r", k));
      expect(scopeId("r", k)).not.toBe(scopeId("r", { a: "b:1" }));
    });

    it("different objects with same serialized string are distinct", () => {
      expect(scopeId("r", { a: 1, b: 2 })).not.toBe(scopeId("r", { "a:1": 0, "b:2": 0 }));
    });

    it("empty array and empty object are distinct", () => {
      expect(scopeId("r", [])).not.toBe(scopeId("r", {}));
    });
  });

  describe("object key ordering", () => {
    it("different insertion orders produce same ID", () => {
      const k1: Record<string, number> = {};
      k1.a = 1;
      k1.b = 2;
      const k2: Record<string, number> = {};
      k2.b = 2;
      k2.a = 1;
      expect(scopeId("r", k1)).toBe(scopeId("r", k2));
    });

    it("nested objects with different key orders produce same ID", () => {
      const k1 = { a: { x: 1, y: 2 } };
      const k2 = { a: { y: 2, x: 1 } };
      expect(scopeId("r", k1)).toBe(scopeId("r", k2));
    });
  });

  describe("resource separation", () => {
    it("different resources with same key produce different IDs", () => {
      expect(scopeId("chat", "room1")).not.toBe(scopeId("doc", "room1"));
    });
  });

  describe("nested structures", () => {
    it("nested objects with different values produce different IDs", () => {
      expect(scopeId("r", { a: { b: 1 } })).not.toBe(scopeId("r", { a: { b: 2 } }));
    });

    it("deeply nested structure is stable", () => {
      const key = { a: { b: { c: { d: 1 } } } };
      expect(scopeId("r", key)).toBe(scopeId("r", key));
    });
  });

  describe("scopeId invariants", () => {
    it("determinism: same key always produces same ID", () => {
      for (const key of jsonKeys) {
        expect(scopeId("r", key as any)).toBe(scopeId("r", key as any));
      }
    });

    it("identity: different resources with same key are different", () => {
      for (const key of jsonKeys) {
        expect(scopeId("r1", key as any)).not.toBe(scopeId("r2", key as any));
      }
    });

    it("prefix: scope ID always starts with resource@", () => {
      for (const key of jsonKeys) {
        expect(scopeId("resource", key as any).startsWith("resource@")).toBe(true);
      }
    });

    it("key ordering: shuffled object insertion produces same ID", () => {
      expect(scopeId("r", { a: "1", b: "2", c: "3" })).toBe(
        scopeId("r", { c: "3", a: "1", b: "2" }),
      );
    });

    it("type distinction: string and number with same representation differ", () => {
      for (const n of [-1000, -1, 0, 1, 1000]) {
        expect(scopeId("r", String(n))).not.toBe(scopeId("r", n));
      }
    });

    it("type distinction: string and boolean true differ", () => {
      expect(scopeId("r", "true")).not.toBe(scopeId("r", true));
    });

    it("known distinct keys have different IDs", () => {
      for (let i = 0; i < jsonKeys.length; i++) {
        for (let j = i + 1; j < jsonKeys.length; j++) {
          if (JSON.stringify(jsonKeys[i]) === JSON.stringify(jsonKeys[j])) continue;
          expect(scopeId("r", jsonKeys[i] as any)).not.toBe(scopeId("r", jsonKeys[j] as any));
        }
      }
    });
  });

  describe("scopeId input validation", () => {
    it("throws on NaN", () => {
      expect(() => scopeId("r", NaN as any)).toThrow();
    });

    it("throws on Infinity", () => {
      expect(() => scopeId("r", Infinity as any)).toThrow();
    });

    it("throws on negative Infinity", () => {
      expect(() => scopeId("r", -Infinity as any)).toThrow();
    });
  });

  describe("validateClientMessage", () => {
    it("accepts valid connect", () => {
      expect(validateClientMessage({ type: "connect", token: "abc" })).toBeTruthy();
    });

    it("accepts valid subscribe", () => {
      expect(
        validateClientMessage({
          type: "subscribe",
          resource: "chat",
          key: { id: "1" },
          cursor: 0,
        }),
      ).toBeTruthy();
    });

    it("rejects subscribe with invalid cursor", () => {
      expect(
        validateClientMessage({ type: "subscribe", resource: "r", key: "k", cursor: -1 }),
      ).toBeNull();
      expect(
        validateClientMessage({ type: "subscribe", resource: "r", key: "k", cursor: NaN }),
      ).toBeNull();
    });

    it("rejects subscribe with missing resource", () => {
      expect(validateClientMessage({ type: "subscribe", key: "k", cursor: 0 })).toBeNull();
    });

    it("rejects unknown message type", () => {
      expect(validateClientMessage({ type: "unknown" })).toBeNull();
    });

    it("rejects non-object input", () => {
      expect(validateClientMessage(null)).toBeNull();
      expect(validateClientMessage("string")).toBeNull();
      expect(validateClientMessage(42)).toBeNull();
    });

    it("accepts valid command", () => {
      expect(
        validateClientMessage({
          type: "command",
          commandId: "cmd-1",
          resource: "counter",
          name: "increment",
          args: [1],
          key: { counterId: "c1" },
        }),
      ).toBeTruthy();
    });

    it("accepts valid signal", () => {
      expect(
        validateClientMessage({
          type: "signal",
          resource: "doc",
          key: { docId: "d1" },
          name: "CursorMoved",
          payload: { line: 1, col: 2 },
        }),
      ).toBeTruthy();
    });

    it("rejects signal with non-json payload", () => {
      expect(
        validateClientMessage({
          type: "signal",
          resource: "doc",
          key: { docId: "d1" },
          name: "CursorMoved",
          payload: undefined,
        }),
      ).toBeNull();
    });

    it("accepts valid stream lifecycle messages", () => {
      const key = { docId: "d1" };
      expect(
        validateClientMessage({
          type: "streamOpen",
          resource: "doc",
          key,
          streamId: "stream-1",
          name: "CursorTrail",
          payload: { color: "gold" },
        }),
      ).toBeTruthy();
      expect(
        validateClientMessage({
          type: "streamChunk",
          resource: "doc",
          key,
          streamId: "stream-1",
          name: "CursorTrail",
          seq: 1,
          payload: { line: 1, col: 2 },
        }),
      ).toBeTruthy();
      expect(
        validateClientMessage({
          type: "streamClose",
          resource: "doc",
          key,
          streamId: "stream-1",
          name: "CursorTrail",
          seq: 2,
          payload: { reason: "done" },
        }),
      ).toBeTruthy();
      expect(
        validateClientMessage({
          type: "streamCancel",
          resource: "doc",
          key,
          streamId: "stream-1",
          name: "CursorTrail",
          reason: "replaced",
        }),
      ).toBeTruthy();
    });

    it("rejects invalid stream lifecycle messages", () => {
      expect(
        validateClientMessage({
          type: "streamChunk",
          resource: "doc",
          key: { docId: "d1" },
          streamId: "stream-1",
          name: "CursorTrail",
          seq: NaN,
          payload: { line: 1, col: 2 },
        }),
      ).toBeNull();
      expect(
        validateClientMessage({
          type: "streamChunk",
          resource: "doc",
          key: { docId: "d1" },
          streamId: "",
          name: "CursorTrail",
          seq: 1,
          payload: { line: 1, col: undefined },
        }),
      ).toBeNull();
      expect(
        validateClientMessage({
          type: "streamCancel",
          resource: "doc",
          key: { docId: "d1" },
          streamId: "stream-1",
          name: "CursorTrail",
          reason: 123,
        }),
      ).toBeNull();
    });

    it("rejects command without resource", () => {
      expect(validateClientMessage({ type: "command", name: "x", args: [], key: "k" })).toBeNull();
    });

    it("rejects connect with non-string token", () => {
      expect(validateClientMessage({ type: "connect", token: 123 })).toBeNull();
    });
  });

  describe("validateServerMessage", () => {
    it("accepts valid init", () => {
      expect(validateServerMessage({ type: "init", sessions: [], selfId: "s1" })).toBeTruthy();
    });

    it("accepts valid synced with events", () => {
      expect(
        validateServerMessage({
          type: "synced",
          resource: "chat",
          key: "k",
          cursor: 5,
          events: [{ id: "e1", seq: 5, at: 1000, name: "test", payload: {} }],
          presence: [{ id: "s1", actor: { id: "a1" }, presence: { status: "typing" } }],
        }),
      ).toBeTruthy();
    });

    it("rejects synced with invalid cursor", () => {
      expect(
        validateServerMessage({ type: "synced", resource: "r", key: "k", cursor: NaN }),
      ).toBeNull();
    });

    it("rejects event with missing fields", () => {
      expect(
        validateServerMessage({ type: "event", resource: "r", key: "k", event: {} }),
      ).toBeNull();
    });

    it("rejects event with invalid seq", () => {
      expect(
        validateServerMessage({
          type: "event",
          resource: "r",
          key: "k",
          event: { id: "e1", seq: NaN, at: 1, name: "x", payload: {} },
        }),
      ).toBeNull();
    });

    it("accepts valid session", () => {
      expect(
        validateServerMessage({
          type: "session",
          session: { id: "s1", actor: { id: "a1" } },
        }),
      ).toBeTruthy();
    });

    it("accepts valid signal", () => {
      expect(
        validateServerMessage({
          type: "signal",
          resource: "doc",
          key: { docId: "d1" },
          signal: {
            id: "sig-1",
            at: 1000,
            actor: { id: "a1" },
            sessionId: "s1",
            name: "CursorMoved",
            payload: { line: 1, col: 2 },
          },
        }),
      ).toBeTruthy();
    });

    it("rejects signal with non-json payload", () => {
      expect(
        validateServerMessage({
          type: "signal",
          resource: "doc",
          key: { docId: "d1" },
          signal: {
            id: "sig-1",
            at: 1000,
            actor: { id: "a1" },
            sessionId: "s1",
            name: "CursorMoved",
            payload: undefined,
          },
        }),
      ).toBeNull();
    });

    it("accepts valid server stream lifecycle messages", () => {
      const base = {
        id: "msg-1",
        streamId: "stream-1",
        at: 1000,
        actor: { id: "a1" },
        sessionId: "s1",
        name: "CursorTrail",
      };
      expect(
        validateServerMessage({
          type: "streamOpen",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "open", payload: { color: "gold" } },
        }),
      ).toBeTruthy();
      expect(
        validateServerMessage({
          type: "streamChunk",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "chunk", seq: 1, payload: { line: 1, col: 2 } },
        }),
      ).toBeTruthy();
      expect(
        validateServerMessage({
          type: "streamClose",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "close", seq: 2, payload: { reason: "done" } },
        }),
      ).toBeTruthy();
      expect(
        validateServerMessage({
          type: "streamCancel",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "cancel", reason: "replaced" },
        }),
      ).toBeTruthy();
    });

    it("rejects server stream messages with mismatched kind or invalid payload", () => {
      const base = {
        id: "msg-1",
        streamId: "stream-1",
        at: 1000,
        actor: { id: "a1" },
        sessionId: "s1",
        name: "CursorTrail",
      };
      expect(
        validateServerMessage({
          type: "streamOpen",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "chunk", seq: 1, payload: { line: 1, col: 2 } },
        }),
      ).toBeNull();
      expect(
        validateServerMessage({
          type: "streamChunk",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "chunk", seq: 1, payload: undefined },
        }),
      ).toBeNull();
      expect(
        validateServerMessage({
          type: "streamCancel",
          resource: "doc",
          key: { docId: "d1" },
          stream: { ...base, kind: "cancel", reason: 123 },
        }),
      ).toBeNull();
    });

    it("rejects session without actor.id", () => {
      expect(
        validateServerMessage({
          type: "session",
          session: { id: "s1", actor: {} },
        }),
      ).toBeNull();
      expect(
        validateServerMessage({
          type: "session",
          session: { id: "s1" },
        }),
      ).toBeNull();
    });

    it("rejects session without id", () => {
      expect(
        validateServerMessage({
          type: "session",
          session: { actor: { id: "a1" } },
        }),
      ).toBeNull();
    });

    it("accepts valid sessionLeft", () => {
      expect(validateServerMessage({ type: "sessionLeft", sessionId: "s1" })).toBeTruthy();
    });

    it("accepts valid scoped presence", () => {
      expect(
        validateServerMessage({
          type: "presence",
          resource: "doc",
          key: { docId: "d1" },
          session: {
            id: "s1",
            actor: { id: "a1" },
            presence: { cursor: { line: 1, col: 2 } },
          },
        }),
      ).toBeTruthy();
    });

    it("accepts valid scoped presence leave", () => {
      expect(
        validateServerMessage({
          type: "presenceLeft",
          resource: "doc",
          key: { docId: "d1" },
          sessionId: "s1",
        }),
      ).toBeTruthy();
    });

    it("rejects unknown type", () => {
      expect(validateServerMessage({ type: "unknown" })).toBeNull();
    });

    it("rejects synced with invalid snapshot", () => {
      expect(
        validateServerMessage({
          type: "synced",
          resource: "r",
          key: "k",
          cursor: 0,
          snapshot: {},
        }),
      ).toBeNull();
      expect(
        validateServerMessage({
          type: "synced",
          resource: "r",
          key: "k",
          cursor: 0,
          snapshot: { version: "not-number", seq: 0 },
        }),
      ).toBeNull();
    });

    it("rejects synced with invalid event in events array", () => {
      expect(
        validateServerMessage({
          type: "synced",
          resource: "r",
          key: "k",
          cursor: 0,
          events: [{ id: "e1", seq: 1, at: 1000, name: "x" }, {}],
        }),
      ).toBeNull();
    });

    it("rejects synced with invalid scoped presence", () => {
      expect(
        validateServerMessage({
          type: "synced",
          resource: "r",
          key: "k",
          cursor: 0,
          presence: [{ id: "s1", actor: {} }],
        }),
      ).toBeNull();
    });

    it("rejects init with invalid session in array", () => {
      expect(
        validateServerMessage({
          type: "init",
          sessions: [{ id: "s1", actor: { id: "a1" } }, { id: "s2" }],
          selfId: "self",
        }),
      ).toBeNull();
    });

    it("rejects command with undefined in args", () => {
      expect(
        validateClientMessage({
          type: "command",
          commandId: "c1",
          resource: "r",
          name: "x",
          args: [undefined],
          key: "k",
        }),
      ).toBeNull();
    });

    it("accepts valid synced with snapshot", () => {
      expect(
        validateServerMessage({
          type: "synced",
          resource: "r",
          key: "k",
          cursor: 0,
          snapshot: { version: 1, seq: 5, data: { count: 0 } },
        }),
      ).toBeTruthy();
    });
  });
});
