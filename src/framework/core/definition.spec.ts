import { describe, it, expect } from "bun:test";
import { createTestApp } from "framework/testing/test-app";
import { defineApp, defineSlice } from "framework/core";
import { createAppManifest } from "framework/core/manifest";
import { runScenario, runScenarioAsync } from "framework/core/scenarios";
import { startAppServices } from "framework/runtime/services";

const app = createTestApp("test-token");

const handlerApp = defineApp<{
  Actor: { id: string; name: string };
  Resources: {
    record: {
      Key: { id: string };
      State: { lastActor: string; lastSeq: number; lastAt: number };
      Events: { Recorded: { actorId: string; seq: number; at: number } };
      Queries: Record<string, never>;
      Commands: {
        doRecord: { args: []; event: "Recorded"; error: never };
        addIfPositive: { args: [amount: number]; event: "Recorded"; error: never };
      };
    };
  };
}>({
  version: 1,
  identify({ token }) {
    if (token === "t") return { id: "user", name: "User" };
    return null;
  },
  resources: {
    record: {
      initial: { lastActor: "", lastSeq: 0, lastAt: 0 },
      events: {
        Recorded({ state, payload: _payload, actor, seq, at }) {
          state.lastActor = actor.id;
          state.lastSeq = seq;
          state.lastAt = at;
        },
      },
      queries: {},
      commands: {
        doRecord(ctx) {
          return ctx.emit.Recorded({ actorId: "", seq: 0, at: 0 });
        },
        addIfPositive(ctx, _amount) {
          if (ctx.state.lastSeq > 0) {
            return ctx.emit.Recorded({ actorId: "positive", seq: 99, at: 1 });
          } else {
            return ctx.emit.Recorded({ actorId: "zero", seq: 0, at: 0 });
          }
        },
      },
    },
  },
});

describe("app", () => {
  describe("createState", () => {
    it("creates initial counter state", () => {
      const state = app.createState("counter");
      expect(state).toEqual({ count: 0 });
    });

    it("creates initial doc state", () => {
      const state = app.createState("doc");
      expect(state).toEqual({ title: "", body: "" });
    });

    it("returns deep clone, not reference", () => {
      const s1 = app.createState("counter");
      const s2 = app.createState("counter");
      expect(s1).not.toBe(s2);
      s1.count = 5;
      expect(s2.count).toBe(0);
    });

    it("returns independent copies, mutations do not cross", () => {
      const s1 = app.createState("doc");
      const s2 = app.createState("doc");
      s1.title = "changed";
      s1.body = "also changed";
      expect(s2.title).toBe("");
      expect(s2.body).toBe("");
    });
  });

  describe("applyEvent", () => {
    it("applies known event", () => {
      const state = app.createState("counter");
      app.applyEvent("counter", state, {
        id: "ev1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "Incremented",
        payload: { amount: 5 },
      });
      expect(state.count).toBe(5);
    });

    it("ignores unknown event name", () => {
      const state = app.createState("counter");
      app.applyEvent("counter", state, {
        id: "ev1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "nonexistent",
        payload: {},
      });
      expect(state.count).toBe(0);
    });

    it("ignores unknown resource", () => {
      const state = { count: 0 };
      app.applyEvent("nonexistent", state, {
        id: "ev1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "Incremented",
        payload: { amount: 5 },
      });
      expect(state.count).toBe(0);
    });

    it("passes actor, at, seq to event handler", () => {
      const state = handlerApp.createState("record");
      handlerApp.applyEvent("record", state, {
        id: "ev42",
        seq: 99,
        at: 5000,
        actor: { id: "actor-1", name: "Alice" },
        name: "Recorded",
        payload: { actorId: "", seq: 0, at: 0 },
      });
      expect(state.lastActor).toBe("actor-1");
      expect(state.lastSeq).toBe(99);
      expect(state.lastAt).toBe(5000);
    });

    it("chains multiple events", () => {
      const state = app.createState("counter");
      app.applyEvent("counter", state, {
        id: "e1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "Incremented",
        payload: { amount: 3 },
      });
      app.applyEvent("counter", state, {
        id: "e2",
        seq: 2,
        at: 1001,
        actor: { id: "u", name: "U" },
        name: "Incremented",
        payload: { amount: 7 },
      });
      app.applyEvent("counter", state, {
        id: "e3",
        seq: 3,
        at: 1002,
        actor: { id: "u", name: "U" },
        name: "Decremented",
        payload: { amount: 2 },
      });
      expect(state.count).toBe(8);
    });

    it("reset event clears count", () => {
      const state = app.createState("counter");
      state.count = 42;
      app.applyEvent("counter", state, {
        id: "e1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "Reset",
        payload: {},
      });
      expect(state.count).toBe(0);
    });

    it("applyEvent is independent of snapshot version", () => {
      const state = app.createState("counter");
      app.applyEvent("counter", state, {
        id: "e1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "U" },
        name: "Incremented",
        payload: { amount: 10 },
      });
      expect(state.count).toBe(10);
    });
  });

  describe("snapshot", () => {
    it("produces snapshot with version and seq", () => {
      const state = app.createState("counter");
      state.count = 7;
      const snap = app.snapshot(state, 12);
      expect(snap.version).toBe(app.def.version);
      expect(snap.seq).toBe(12);
      expect(snap.data).toEqual({ count: 7 });
    });

    it("returns deep clone, not reference", () => {
      const state = app.createState("counter");
      state.count = 7;
      const snap = app.snapshot(state, 5);
      state.count = 999;
      expect((snap.data as any).count).toBe(7);
    });

    it("snapshots empty doc state", () => {
      const state = app.createState("doc");
      const snap = app.snapshot(state, 0);
      expect(snap.data).toEqual({ title: "", body: "" });
      expect(snap.seq).toBe(0);
    });
  });

  describe("restore", () => {
    it("restores from matching version snapshot", () => {
      const restored = app.restore("counter", {
        version: app.def.version,
        data: { count: 99 },
      });
      expect(restored).toEqual({ count: 99 });
    });

    it("returns deep clone from snapshot", () => {
      const snapData = { count: 42 };
      const restored = app.restore("counter", {
        version: app.def.version,
        data: snapData,
      });
      snapData.count = 0;
      expect(restored).toEqual({ count: 42 });
    });

    it("returns fresh state for mismatched version", () => {
      const restored = app.restore("counter", {
        version: 999,
        data: { count: 99 },
      });
      expect(restored).toEqual({ count: 0 });
    });

    it("returns fresh state for undefined/null snapshot", () => {
      const restored = app.restore("counter", null as any);
      expect(restored).toEqual({ count: 0 });
    });

    it("handles empty snapshot object", () => {
      const restored = app.restore("counter", {} as any);
      expect(restored).toEqual({ count: 0 });
    });
  });

  describe("runCommand", () => {
    it("emits single event from command", () => {
      const events: any[] = [];
      const presence: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "increment",
        [5],
        (ev) => events.push(ev),
        (p) => presence.push(p),
        () => {},
      );

      expect(events.length).toBe(1);
      expect(events[0].name).toBe("Incremented");
      expect(events[0].payload).toEqual({ amount: 5 });
      expect(events[0].actor).toEqual({ id: "u", name: "U" });
    });

    it("emits multiple events from one command", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "emitTwoEvents",
        [],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(2);
      expect(events[0].name).toBe("Incremented");
      expect(events[0].payload).toEqual({ amount: 1 });
      expect(events[1].name).toBe("Incremented");
      expect(events[1].payload).toEqual({ amount: 2 });
    });

    it("event has unique IDs", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "emitTwoEvents",
        [],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events[0].id).not.toBe(events[1].id);
      expect(typeof events[0].id).toBe("string");
      expect(events[0].id.length).toBeGreaterThan(0);
    });

    it("uses sequential local sequence numbers", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "emitTwoEvents",
        [],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events[0].seq).toBe(0);
      expect(events[1].seq).toBe(1);
    });

    it("ignores unknown command", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "nonexistent",
        [],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(0);
    });

    it("ignores unknown resource", () => {
      const events: any[] = [];
      const state = { x: 1 };

      app.runCommand(
        "nonexistent",
        state,
        { id: "u", name: "U" },
        { id: "k" },
        "something",
        [],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(0);
    });

    it("passes actor to command context", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      const actor = { id: "alice", name: "Alice" };
      app.runCommand(
        "counter",
        state,
        actor,
        { counterId: "c1" },
        "increment",
        [3],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events[0].actor).toEqual(actor);
    });

    it("includes timestamp on events", () => {
      const events: any[] = [];
      const state = app.createState("counter");

      app.runCommand(
        "counter",
        state,
        { id: "u", name: "U" },
        { counterId: "c1" },
        "increment",
        [1],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(typeof events[0].at).toBe("number");
      expect(events[0].at).toBeGreaterThan(0);
    });

    it("passes current state to command handler", () => {
      const events: any[] = [];
      const state = handlerApp.createState("record");
      state.lastSeq = 5;

      handlerApp.runCommand(
        "record",
        state,
        { id: "u", name: "U" },
        { id: "k" },
        "addIfPositive",
        [0],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(1);
      expect(events[0].payload.actorId).toBe("positive");
    });

    it("command handler receives zero-state correctly", () => {
      const events: any[] = [];
      const state = handlerApp.createState("record");

      handlerApp.runCommand(
        "record",
        state,
        { id: "u", name: "U" },
        { id: "k" },
        "addIfPositive",
        [0],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(1);
      expect(events[0].payload.actorId).toBe("zero");
    });

    it("passes key to command context", () => {
      const events: any[] = [];
      const state = app.createState("doc");
      const key = { docId: "roadmap" };

      app.runCommand(
        "doc",
        state,
        { id: "u", name: "U" },
        key,
        "changeTitle",
        ["New Title"],
        (ev) => events.push(ev),
        () => {},
        () => {},
      );

      expect(events.length).toBe(1);
      expect(events[0].name).toBe("TitleChanged");
      expect(events[0].payload).toEqual({ title: "New Title" });
    });
  });

  describe("command safety", () => {
    it("command cannot mutate real state by modifying ctx.state directly", () => {
      const realState = app.createState("counter");
      realState.count = 100;

      const testApp = defineApp<{
        Actor: { id: string; name: string };
        Resources: {
          test: {
            Key: string;
            State: { count: number };
            Events: { Mutated: { newCount: number } };
            Queries: Record<string, never>;
            Commands: { badMutate: { args: []; event: "Mutated"; error: never } };
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          test: {
            initial: { count: 0 },
            events: {
              Mutated({ state, payload }) {
                state.count = payload.newCount;
              },
            },
            queries: {},
            commands: {
              badMutate(ctx) {
                ctx.state.count = 9999;
                return ctx.emit.Mutated({ newCount: 9999 });
              },
            },
          },
        },
      });

      testApp.runCommand(
        "test",
        realState,
        { id: "u", name: "U" },
        "k",
        "badMutate",
        [],
        () => {},
        () => {},
        () => {},
      );

      expect(realState.count).toBe(100);
    });

    it("createState ignores non-existent resource", () => {
      const state = app.createState("nonexistent" as any);
      expect(state).toBeUndefined();
    });

    it("restore ignores non-existent resource", () => {
      const state = app.restore("nonexistent" as any, {} as any);
      expect(state).toBeUndefined();
    });
  });

  describe("defineApp properties", () => {
    it("version is exposed on def", () => {
      expect(app.def.version).toBe(1);
    });

    it("defaults the app version when no schema version is declared", () => {
      const minimal = defineApp<{
        Actor: { id: string };
      }>({
        identify: () => ({ id: "u" }),
      });

      expect(minimal.def.version).toBe(1);
    });

    it("defaults identity when no custom actor shape is declared", () => {
      const minimal = defineApp<{}>({});

      expect(minimal.def.identify({ token: "reader" })).toEqual({ id: "reader" });
      expect(minimal.def.identify({ token: "" })).toEqual({ id: "anonymous" });
    });

    it("resources are defined", () => {
      expect(Object.keys(app.def.resources)).toContain("counter");
      expect(Object.keys(app.def.resources)).toContain("doc");
    });

    it("resource manifest includes transient communication surfaces", () => {
      const manifest = createAppManifest(app);
      const doc = manifest.resources.find((resource) => resource.name === "doc");
      expect(doc?.signals).toEqual(["CursorMoved"]);
      expect(doc?.streams).toEqual(["CursorTrail"]);
    });

    it("identify returns actor for valid token", () => {
      const actor = app.def.identify({ token: "test-token" });
      expect(actor).toEqual({ id: "test-user", name: "Test User" });
    });

    it("identify returns null for invalid token", () => {
      const actor = app.def.identify({ token: "bad-token" });
      expect(actor).toBeNull();
    });
  });

  describe("slices", () => {
    type SliceActor = { id: string; name: string };
    type CounterResource = {
      Key: { counterId: string };
      State: { count: number };
      Events: { Incremented: { amount: number } };
      Queries: { count: number };
      Commands: {
        increment: {
          args: [amount: number];
          event: "Incremented";
          error: never;
        };
      };
    };

    function createCounterSlice() {
      return defineSlice<{
        Actor: SliceActor;
        Resources: {
          counter: CounterResource;
        };
      }>({
        resources: {
          counter: {
            initial: { count: 0 },
            events: {
              Incremented({ state, payload }) {
                state.count += payload.amount;
              },
            },
            queries: {
              count({ state }) {
                return state.count;
              },
            },
            commands: {
              increment(ctx, amount) {
                return ctx.emit.Incremented({ amount });
              },
            },
          },
        },
      });
    }

    it("defines reusable slices with resources only", () => {
      const slice = createCounterSlice();

      expect(Object.keys(slice.def.resources)).toEqual(["counter"]);
    });

    it("allows resource-less slices without empty resource boilerplate", () => {
      const slice = defineSlice<{
        Services: {
          Noop: true;
        };
      }>({
        services: {
          Noop: {
            start() {},
          },
        },
      });

      expect(slice.def.resources).toBeUndefined();
      expect(Object.keys(slice.def.services ?? {})).toEqual(["Noop"]);
    });

    it("composes slice resources through defineApp use", () => {
      const composed = defineApp<{
        Actor: SliceActor;
        Use: {
          Counter: {
            Actor: SliceActor;
            Resources: {
              counter: CounterResource;
            };
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "User" }),
        use: {
          Counter: createCounterSlice(),
        },
      });

      const state = composed.createState("counter");
      composed.applyEvent("counter", state, {
        id: "ev1",
        seq: 1,
        at: 1000,
        actor: { id: "u", name: "User" },
        name: "Incremented",
        payload: { amount: 3 },
      });

      expect(composed.slices.Counter).toBeDefined();
      expect(Object.keys(composed.def.resources)).toEqual(["counter"]);
      expect(state).toEqual({ count: 3 });
    });

    it("carries nested slice dependencies through the app", () => {
      type ChildSlice = {
        Actor: SliceActor;
        Resources: {
          counter: CounterResource;
        };
        Services: {
          SyncCounter: true;
        };
        Scenarios: {
          childSmoke: true;
        };
      };
      type ParentSlice = {
        Actor: SliceActor;
        Use: {
          Child: ChildSlice;
        };
        Services: {
          SyncParent: true;
        };
      };
      type GrandparentSlice = {
        Actor: SliceActor;
        Use: {
          Parent: ParentSlice;
        };
        Services: {
          SyncGrandparent: true;
        };
      };

      const child = defineSlice<ChildSlice>({
        resources: createCounterSlice().def.resources,
        services: {
          SyncCounter: {
            start() {},
          },
        },
        scenarios: {
          childSmoke() {},
        },
      });
      const parent = defineSlice<ParentSlice>({
        use: {
          Child: child,
        },
        services: {
          SyncParent: {
            start() {},
          },
        },
      });
      const grandparent = defineSlice<GrandparentSlice>({
        use: {
          Parent: parent,
        },
        services: {
          SyncGrandparent: {
            start() {},
          },
        },
      });
      const composed = defineApp<{
        Actor: SliceActor;
        Use: {
          Grandparent: GrandparentSlice;
        };
      }>({
        identify: () => ({ id: "u", name: "User" }),
        use: {
          Grandparent: grandparent,
        },
      });

      expect(Object.keys(composed.def.resources)).toEqual(["counter"]);
      expect(Object.keys(composed.def.services)).toEqual([
        "Grandparent.Parent.Child.SyncCounter",
        "Grandparent.Parent.SyncParent",
        "Grandparent.SyncGrandparent",
      ]);
      expect(Object.keys(composed.scenarios)).toEqual(["Grandparent.Parent.Child.childSmoke"]);
    });

    it("rejects duplicate resources while composing slices", () => {
      expect(() =>
        defineApp<{
          Actor: SliceActor;
          Use: {
            First: {
              Actor: SliceActor;
              Resources: {
                counter: CounterResource;
              };
            };
            Second: {
              Actor: SliceActor;
              Resources: {
                counter: CounterResource;
              };
            };
          };
        }>({
          version: 1,
          identify: () => ({ id: "u", name: "User" }),
          use: {
            First: createCounterSlice(),
            Second: createCounterSlice(),
          },
        }),
      ).toThrow('Duplicate resource "counter"');
    });
  });

  describe("services", () => {
    type ServiceApp = {
      Capabilities: {
        Formatter: {
          label(text: string): string;
        };
        Cache: {
          put(key: string): void;
        };
      };
      Runtimes: {
        ServerWorker: {
          Capabilities: {
            Formatter: true;
          };
        };
        BrowserWorker: {
          Capabilities: {
            Cache: true;
          };
        };
      };
      Services: {
        Format: {
          Runtime: "ServerWorker";
        };
        Audit: {
          Runtime: "ServerWorker";
        };
        CacheWarm: {
          Runtime: "BrowserWorker";
        };
      };
    };

    function createServiceApp(events: string[]) {
      return defineApp<ServiceApp>({
        runtimes: {
          ServerWorker: {
            Capabilities: {
              Formatter: true,
            },
          },
          BrowserWorker: {
            Capabilities: {
              Cache: true,
            },
          },
        },
        services: {
          Format: {
            runtime: "ServerWorker",
            requires: ["Formatter"],
            start({ Capabilities, Runtime }) {
              events.push(`${Runtime.name}:${Capabilities.Formatter.label("ready")}`);
              return () => {
                events.push("stop:Format");
              };
            },
          },
          Audit: {
            runtime: "ServerWorker",
            start({ Runtime }) {
              events.push(`${Runtime.name}:Audit`);
              return () => {
                events.push("stop:Audit");
              };
            },
          },
          CacheWarm: {
            runtime: "BrowserWorker",
            requires: ["Cache"],
            start({ Capabilities, Runtime }) {
              Capabilities.Cache.put("ready");
              events.push(`${Runtime.name}:CacheWarm`);
            },
          },
        },
      });
    }

    it("starts only services for the selected runtime and stops them in reverse order", async () => {
      const events: string[] = [];
      const app = createServiceApp(events);

      const handle = await startAppServices(app, {
        Resources: {} as never,
        runtime: "ServerWorker",
        capabilities: {
          Formatter: {
            label: (text: string) => `formatted:${text}`,
          },
        },
      });

      expect(events).toEqual(["ServerWorker:formatted:ready", "ServerWorker:Audit"]);

      await handle.stop();

      expect(events).toEqual([
        "ServerWorker:formatted:ready",
        "ServerWorker:Audit",
        "stop:Audit",
        "stop:Format",
      ]);
    });

    it("fails fast when a selected service is missing a required capability", async () => {
      const events: string[] = [];
      const app = createServiceApp(events);

      await expect(
        startAppServices(app, {
          Resources: {} as never,
          runtime: "ServerWorker",
          capabilities: {},
        }),
      ).rejects.toThrow('Service "Format" requires missing capability "Formatter"');

      expect(events).toEqual([]);
    });

    it("injects typed workflow callers into selected services", async () => {
      type WorkflowServiceApp = {
        Workflows: {
          RefreshItem: {
            Input: { id: string };
            Output: { ok: true };
          };
        };
        Services: {
          TriggerRefresh: {
            Runtime: "ServerWorker";
          };
        };
      };

      const calls: string[] = [];
      const app = defineApp<WorkflowServiceApp>({
        workflows: {
          RefreshItem: {
            run() {
              return { ok: true };
            },
          },
        },
        services: {
          TriggerRefresh: {
            runtime: "ServerWorker",
            async start({ Workflows }) {
              const run = await Workflows.RefreshItem({ id: "from-service" });
              calls.push(run.output.ok ? "ok" : "failed");
            },
          },
        },
      });

      await startAppServices(app, {
        Resources: {} as never,
        Workflows: {
          async RefreshItem(input) {
            calls.push(input.id);
            return {
              workflowId: "wf-service",
              runId: "run-service",
              output: { ok: true as const },
              replayed: false,
            };
          },
        },
        runtime: "ServerWorker",
      });

      expect(calls).toEqual(["from-service", "ok"]);
    });
  });

  describe("workflows and activities", () => {
    it("composes durable definitions separately from lifecycle services", () => {
      type DurableSlice = {
        Activities: {
          IndexItem: {
            Input: { id: string };
            Output: { ok: true };
          };
        };
        Workflows: {
          RefreshItem: {
            Input: { id: string };
            Output: { ok: true };
          };
        };
      };

      type DurableApp = {
        Use: {
          Durable: DurableSlice;
        };
        Activities: {
          AuditRefresh: {
            Input: { id: string };
            Output: void;
          };
        };
        Workflows: {
          NightlyRefresh: {
            Input: { id: string };
            Output: void;
          };
        };
      };

      const durableSlice = defineSlice<DurableSlice>({
        activities: {
          IndexItem: {
            async run(_ctx, input) {
              expect(input.id).toBe("item-1");
              return { ok: true };
            },
          },
        },
        workflows: {
          RefreshItem: {
            async run(ctx, input) {
              return ctx.Activities.IndexItem(input);
            },
          },
        },
      });

      const durableApp = defineApp<DurableApp>({
        use: {
          Durable: durableSlice,
        },
        activities: {
          AuditRefresh: {
            run() {},
          },
        },
        workflows: {
          NightlyRefresh: {
            run() {},
          },
        },
      });

      expect(Object.keys(durableApp.def.activities)).toEqual([
        "Durable.IndexItem",
        "AuditRefresh",
      ]);
      expect(Object.keys(durableApp.def.workflows)).toEqual([
        "Durable.RefreshItem",
        "NightlyRefresh",
      ]);
      expect(Object.keys(durableApp.def.services)).toEqual([]);

      const manifest = createAppManifest(durableApp);
      expect(manifest.activities).toEqual(["Durable.IndexItem", "AuditRefresh"]);
      expect(manifest.workflows).toEqual(["Durable.RefreshItem", "NightlyRefresh"]);
    });
  });

  describe("scenarios", () => {
    type ScenarioActor = { id: string; name: string };
    type AuditResource = {
      Key: { auditId: string };
      State: { entries: Array<{ id: string; at: number; text: string }> };
      Presence: { editing?: boolean };
      Events: { Recorded: { id: string; at: number; text: string } };
      Queries: {
        entries: Array<{ id: string; at: number; text: string }>;
        sessionCount: number;
      };
      Commands: {
        record: {
          args: [text: string];
          event: "Recorded";
          error: never;
        };
      };
    };
    type AuditVocabulary = {
      Audit: {
        emptyLog(id?: string): {
          record(text: string): void;
          shouldContain(text: string, at: number): void;
          shouldHaveSessions(count: number): void;
        };
      };
    };
    type ScenarioApp = {
      Actor: ScenarioActor;
      Resources: {
        audit: AuditResource;
      };
      Capabilities: {
        Formatter: {
          label(text: string): string;
        };
      };
      Vocabulary: AuditVocabulary;
      Scenarios: {
        runtimeBoundaries: unknown;
        requiresCapability: unknown;
      };
    };
    type WorkflowScenarioApp = {
      Capabilities: {
        Search: {
          index(input: { id: string; idempotencyKey: string }): Promise<{
            indexed: string;
            key: string;
          }>;
        };
      };
      Runtimes: {
        ServerWorker: {
          Capabilities: {
            Search: true;
          };
        };
      };
      Activities: {
        IndexItem: {
          Runtime: "ServerWorker";
          Input: { id: string };
          Output: { indexed: string; key: string };
        };
      };
      Workflows: {
        RefreshItem: {
          Input: { id: string };
          Output: { indexed: string; key: string };
        };
      };
      Vocabulary: {
        Jobs: {
          refresh(id: string): Promise<void>;
        };
      };
      Scenarios: {
        refreshJob: unknown;
      };
    };
    type SearchIndexInput = { id: string; idempotencyKey: string };

    const scenarioApp = defineApp<ScenarioApp>({
      version: 1,
      identify: () => ({ id: "scenario-user", name: "Scenario User" }),
      resources: {
        audit: {
          initial: { entries: [] },
          presence: {},
          events: {
            Recorded({ state, payload }) {
              state.entries.push(payload);
            },
          },
          queries: {
            entries({ state }) {
              return state.entries;
            },
            sessionCount({ sessions }) {
              return sessions.length;
            },
          },
          commands: {
            record(ctx, text) {
              ctx.emit.Recorded({
                id: ctx.id(),
                at: ctx.now(),
                text,
              });
            },
          },
        },
      },
      vocabulary({ Resources, Expect, Scenario }) {
        return {
          Audit: {
            emptyLog(id = "main") {
              Scenario.given(`audit log "${id}" is empty`);
              const Log = Resources.audit({ auditId: id }, { entries: [] });

              return {
                record(text) {
                  Scenario.when(`audit log "${id}" records "${text}"`);
                  Log.record(text);
                },
                shouldContain(text, at) {
                  Scenario.then(`audit log "${id}" contains "${text}" at ${at}`);
                  Expect(Log.entries).toEqual([{ id: "scenario-1", at, text }]);
                },
                shouldHaveSessions(count) {
                  Scenario.then(`audit log "${id}" has ${count} active sessions`);
                  Expect(Log.sessionCount).toBe(count);
                },
              };
            },
          },
        };
      },
      scenarios: {
        runtimeBoundaries({ Audit, Capabilities, Scenario, Sessions, Time }) {
          Time.freeze(1_000);
          Sessions.join({ id: "reader", name: "Reader" }, { editing: true });
          const formatter = Capabilities.use("Formatter");
          const log = Audit.emptyLog();

          log.record(formatter.label("saved"));
          log.shouldContain("formatted:saved", 1_000);
          log.shouldHaveSessions(2);
          Scenario.note("runtime boundaries are available without leaking root resources");
        },
        requiresCapability({ Capabilities }) {
          Capabilities.use("Formatter");
        },
      },
    });
    const workflowScenarioApp = defineApp<WorkflowScenarioApp>({
      runtimes: {
        ServerWorker: {
          Capabilities: {
            Search: true,
          },
        },
      },
      activities: {
        IndexItem: {
          runtime: "ServerWorker",
          requires: ["Search"],
          async run({ Capabilities, Activity }, input) {
            return Capabilities.Search.index({
              id: input.id,
              idempotencyKey: Activity.idempotencyKey,
            });
          },
        },
      },
      workflows: {
        RefreshItem: {
          async run({ Activities }, input) {
            return Activities.IndexItem(input);
          },
        },
      },
      vocabulary({ Expect, Scenario, Workflows }) {
        return {
          Jobs: {
            async refresh(id) {
              Scenario.when(`job "${id}" refreshes through a durable workflow`);
              const run = await Workflows.RefreshItem({ id });
              Scenario.then(`workflow "${run.workflowId}" indexed "${id}"`);
              Expect(run.output.indexed).toBe(id);
            },
          },
        };
      },
      scenarios: {
        async refreshJob({ Jobs }) {
          await Jobs.refresh("job-1");
        },
      },
    });

    it("executes typed product scenarios with time, sessions, and capabilities", () => {
      const result = runScenario(
        scenarioApp,
        "runtimeBoundaries",
        scenarioApp.scenarios.runtimeBoundaries!,
        {
          capabilities: {
            Formatter: {
              label: (text: string) => `formatted:${text}`,
            },
          },
        },
      );

      expect(result.ok).toBe(true);
      expect(result.steps).toContain('Given audit log "main" is empty');
      expect(result.steps).toContain('When audit log "main" records "formatted:saved"');
      expect(result.steps).toContain('Then audit log "main" contains "formatted:saved" at 1000');
      expect(result.steps).toContain('Then audit log "main" has 2 active sessions');
    });

    it("fails scenarios when a required capability is missing", () => {
      const result = runScenario(
        scenarioApp,
        "requiresCapability",
        scenarioApp.scenarios.requiresCapability!,
      );

      expect(result.ok).toBe(false);
      expect(result.error).toContain('Scenario capability "Formatter" is not available');
    });

    it("executes async product vocabulary that starts durable workflows", async () => {
      const indexed: string[] = [];
      const result = await runScenarioAsync(
        workflowScenarioApp,
        "refreshJob",
        workflowScenarioApp.scenarios.refreshJob!,
        {
          capabilities: {
            Search: {
              async index(input: SearchIndexInput) {
                indexed.push(`${input.id}:${input.idempotencyKey}`);
                return {
                  indexed: input.id,
                  key: input.idempotencyKey,
                };
              },
            },
          },
          now: 10_000,
        },
      );

      expect(result.ok).toBe(true);
      expect(indexed).toEqual(["job-1:RefreshItem:scenario-workflow-1:activity-0"]);
      expect(result.steps).toContain(
        'When job "job-1" refreshes through a durable workflow',
      );
      expect(result.steps).toContain(
        'Then workflow "RefreshItem:scenario-workflow-1" indexed "job-1"',
      );
    });

    it("tells callers to use the async runner for workflow scenarios", () => {
      const result = runScenario(
        workflowScenarioApp,
        "refreshJob",
        workflowScenarioApp.scenarios.refreshJob!,
        {
          capabilities: {
            Search: {
              async index(input: SearchIndexInput) {
                return {
                  indexed: input.id,
                  key: input.idempotencyKey,
                };
              },
            },
          },
        },
      );

      expect(result.ok).toBe(false);
      expect(result.error).toContain("runScenarioAsync");
    });
  });

  describe("migrations", () => {
    it("migrates state with per-resource callback via previous chain", () => {
      const v1 = defineApp<{
        Actor: { id: string; name: string };
        Resources: {
          counter: {
            Key: { counterId: string };
            State: { count: number };
            Events: { Inc: { amount: number } };
            Queries: Record<string, never>;
            Commands: Record<string, never>;
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { count: 0 },
            events: {
              Inc({ state, payload }) {
                state.count += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const v2 = defineApp<
        {
          Actor: { id: string; name: string };
          Resources: {
            counter: {
              Key: { counterId: string };
              State: { total: number; max: number };
              Events: { Incremented: { amount: number } };
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
          };
        },
        typeof v1
      >({
        version: 2,
        previous: v1,
        migrate: {
          state: {
            counter(data) {
              return { total: data.count, max: 100 };
            },
          },
        },
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { total: 0, max: 100 },
            events: {
              Incremented({ state, payload }) {
                state.total += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const state = v2.restore("counter", { version: 1, data: { count: 42 } });
      expect(state).toEqual({ total: 42, max: 100 });
    });

    it("upcasts events with per-resource callback via previous chain", () => {
      const v1 = defineApp<{
        Actor: { id: string; name: string };
        Resources: {
          counter: {
            Key: { counterId: string };
            State: { count: number };
            Events: { Inc: { amt: number } };
            Queries: Record<string, never>;
            Commands: Record<string, never>;
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { count: 0 },
            events: {
              Inc({ state, payload }) {
                state.count += payload.amt;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const v2 = defineApp<
        {
          Actor: { id: string; name: string };
          Resources: {
            counter: {
              Key: { counterId: string };
              State: { total: number };
              Events: { Incremented: { amount: number } };
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
          };
        },
        typeof v1
      >({
        version: 2,
        previous: v1,
        migrate: {
          event: {
            counter(name, payload) {
              if (name === "Inc") return { name: "Incremented", payload: { amount: payload.amt } };
              return { name, payload };
            },
          },
        },
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { total: 0 },
            events: {
              Incremented({ state, payload }) {
                state.total += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const state = v2.createState("counter");
      v2.applyEvent(
        "counter",
        state,
        {
          id: "e1",
          seq: 1,
          at: 1000,
          actor: { id: "u", name: "U" },
          name: "Inc",
          payload: { amt: 5 },
        },
        1,
      );

      expect(state.total).toBe(5);
    });

    it("walks chain through three versions (v1→v2→v3)", () => {
      const v1 = defineApp<{
        Actor: { id: string; name: string };
        Resources: {
          counter: {
            Key: { counterId: string };
            State: { count: number };
            Events: { Inc: { amt: number } };
            Queries: Record<string, never>;
            Commands: Record<string, never>;
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { count: 0 },
            events: {
              Inc({ state, payload }) {
                state.count += payload.amt;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const v2 = defineApp<
        {
          Actor: { id: string; name: string };
          Resources: {
            counter: {
              Key: { counterId: string };
              State: { total: number; max: number };
              Events: { Incremented: { amount: number } };
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
          };
        },
        typeof v1
      >({
        version: 2,
        previous: v1,
        migrate: {
          state: {
            counter(data) {
              return { total: data.count, max: 100 };
            },
          },
          event: {
            counter(name, payload) {
              if (name === "Inc") return { name: "Incremented", payload: { amount: payload.amt } };
              return { name, payload };
            },
          },
        },
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { total: 0, max: 100 },
            events: {
              Incremented({ state, payload }) {
                state.total += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      const v3 = defineApp<
        {
          Actor: { id: string; name: string };
          Resources: {
            counter: {
              Key: { counterId: string };
              State: { total: number; max: number; label: string };
              Events: { Incremented: { amount: number; label?: string } };
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
          };
        },
        typeof v2
      >({
        version: 3,
        previous: v2,
        migrate: {
          state: {
            counter(data) {
              return { total: data.total, max: data.max, label: "" };
            },
          },
        },
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { total: 0, max: 100, label: "" },
            events: {
              Incremented({ state, payload }) {
                state.total += payload.amount;
                if (payload.label) state.label = payload.label;
              },
            },
            queries: {},
            commands: {},
          },
        },
      });

      // v1 snapshot restored by v3 — runs through v2→v3 migration
      const state = v3.restore("counter", { version: 1, data: { count: 7 } });
      expect(state).toEqual({ total: 7, max: 100, label: "" });

      // v1 event applied by v3 — runs through v1→v2 and v2→v3 event upcast
      const state2 = v3.createState("counter");
      v3.applyEvent(
        "counter",
        state2,
        {
          id: "e1",
          seq: 1,
          at: 1000,
          actor: { id: "u", name: "U" },
          name: "Inc",
          payload: { amt: 3 },
        },
        1,
      );
      expect(state2.total).toBe(3);
    });

    it("passes through unchanged resources when omitted from migrate", () => {
      const v1 = defineApp<{
        Actor: { id: string; name: string };
        Resources: {
          counter: {
            Key: { counterId: string };
            State: { count: number };
            Events: { Inc: { amount: number } };
            Queries: Record<string, never>;
            Commands: Record<string, never>;
          };
          doc: {
            Key: { docId: string };
            State: { title: string };
            Events: Record<string, never>;
            Queries: Record<string, never>;
            Commands: Record<string, never>;
          };
        };
      }>({
        version: 1,
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { count: 0 },
            events: {
              Inc({ state, payload }) {
                state.count += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
          doc: {
            initial: { title: "" },
            events: {},
            queries: {},
            commands: {},
          },
        },
      });

      const v2 = defineApp<
        {
          Actor: { id: string; name: string };
          Resources: {
            counter: {
              Key: { counterId: string };
              State: { total: number; max: number };
              Events: { Incremented: { amount: number } };
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
            doc: {
              Key: { docId: string };
              State: { title: string };
              Events: Record<string, never>;
              Queries: Record<string, never>;
              Commands: Record<string, never>;
            };
          };
        },
        typeof v1
      >({
        version: 2,
        previous: v1,
        migrate: {
          state: {
            // doc omitted — should pass through unchanged
            counter(data) {
              return { total: data.count, max: 200 };
            },
          },
        },
        identify: () => ({ id: "u", name: "U" }),
        resources: {
          counter: {
            initial: { total: 0, max: 200 },
            events: {
              Incremented({ state, payload }) {
                state.total += payload.amount;
              },
            },
            queries: {},
            commands: {},
          },
          doc: {
            initial: { title: "" },
            events: {},
            queries: {},
            commands: {},
          },
        },
      });

      const counterState = v2.restore("counter", { version: 1, data: { count: 10 } });
      expect(counterState).toEqual({ total: 10, max: 200 });

      const docState = v2.restore("doc", { version: 1, data: { title: "hello" } });
      expect(docState).toEqual({ title: "hello" });
    });
  });

  describe("state invariants", () => {
    it("snapshot/restore round trip preserves state", () => {
      for (const count of [0, 1, 2, 17, 1000]) {
        const state = app.createState("counter");
        state.count = count;

        const restored = app.restore("counter", app.snapshot(state, 1));

        expect(restored.count).toBe(count);
      }
    });

    it("snapshot at seq N + replay events after N equals apply all", () => {
      for (const amounts of [
        [1, 2, 3],
        [0, 5, 10, 15],
        [50, 1, 0, 7, 12],
      ]) {
        const splitAt = Math.max(1, Math.floor(amounts.length / 2));
        const stateFull = app.createState("counter");
        const events = amounts.map((amount, i) => ({
          id: `e-${i}`,
          seq: i + 1,
          at: 1000 + i,
          actor: { id: "u", name: "U" },
          name: "Incremented",
          payload: { amount },
        }));

        for (const ev of events) app.applyEvent("counter", stateFull, ev);

        const statePartial = app.createState("counter");
        for (let i = 0; i < splitAt; i++) {
          app.applyEvent("counter", statePartial, events[i]!);
        }

        const restored = app.restore("counter", app.snapshot(statePartial, splitAt));
        for (let i = splitAt; i < events.length; i++) {
          app.applyEvent("counter", restored, events[i]!);
        }

        expect(restored.count).toBe(stateFull.count);
      }
    });
  });
});
