import { describe, expect, it } from "bun:test";
import { defineApp, defineSlice, type Client } from "framework/core";
import {
  createLocalWorkflowStore,
  createMemoryWorkflowStore,
  createWorkflowClient,
  createWorkflowEngine,
  type WorkflowHistoryEvent,
} from "framework/runtime/workflows";
import { createTempDir } from "framework/testing/temp-dir";

type IndexOutput = {
  indexed: string;
  key: string;
};

type WorkflowTestSpec = {
  Capabilities: {
    Search: {
      index(id: string, idempotencyKey: string): IndexOutput | Promise<IndexOutput>;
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
      Input: { id: string };
      Output: IndexOutput;
    };
    FlakyIndex: {
      Input: { id: string };
      Output: IndexOutput;
    };
    SlowIndex: {
      Input: { id: string };
      Output: IndexOutput;
    };
    HeartbeatIndex: {
      Input: { id: string };
      Output: IndexOutput;
    };
    SilentHeartbeatIndex: {
      Input: { id: string };
      Output: IndexOutput;
    };
    CancellableIndex: {
      Input: { id: string };
      Output: IndexOutput;
    };
    AmbientSideEffect: {
      Output: number;
    };
  };
  Workflows: {
    RefreshItem: {
      Input: { id: string };
      Output: IndexOutput;
    };
    DelayedRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    RetryRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    TimeoutRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    HeartbeatRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    MissedHeartbeatRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    CancelRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
    AmbientTime: {
      Output: number;
    };
    AmbientRandom: {
      Output: number;
    };
    AmbientUuid: {
      Output: string;
    };
    AmbientFetch: {
      Output: string;
    };
    AmbientTimer: {
      Output: string;
    };
    ActivityUsesAmbient: {
      Output: number;
    };
    VersionedRefresh: {
      Input: { id: string };
      Output: IndexOutput;
    };
  };
};

type DurableSliceSpec = {
  Capabilities: WorkflowTestSpec["Capabilities"];
  Runtimes: WorkflowTestSpec["Runtimes"];
  Activities: {
    IndexItem: {
      Input: { id: string };
      Output: IndexOutput;
    };
  };
  Workflows: {
    RefreshItem: {
      Input: { id: string };
      Output: IndexOutput;
    };
  };
};

type HostWorkflowSpec = {
  Use: {
    Durable: DurableSliceSpec;
  };
  Workflows: {
    RefreshFromApp: {
      Input: { id: string };
      Output: IndexOutput;
    };
  };
};

const Resources: Client<WorkflowTestSpec> = {
  connected: true,
  dispose() {},
};

const HostResources: Client<HostWorkflowSpec> = {
  connected: true,
  dispose() {},
};

type WorkflowTestAppOpts = {
  activityCalls?: string[];
  failuresBeforeSuccess?: number;
  slowDelayMs?: number;
  workflowVersion?: number;
};

function createWorkflowTestApp(options: string[] | WorkflowTestAppOpts = []) {
  const opts = Array.isArray(options) ? { activityCalls: options } : options;
  const activityCalls = opts.activityCalls ?? [];
  let flakyFailures = 0;

  return defineApp<WorkflowTestSpec>({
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
        timeout: {
          startToCloseMs: 1_000,
          heartbeatMs: 250,
        },
        retry: {
          maxAttempts: 3,
          backoffMs: 10,
        },
        run(ctx, input) {
          activityCalls.push(`${input.id}:${ctx.Activity.idempotencyKey}`);
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      FlakyIndex: {
        runtime: "ServerWorker",
        requires: ["Search"],
        retry: {
          maxAttempts: 3,
          backoffMs: 1,
        },
        run(ctx, input) {
          activityCalls.push(`flaky:${input.id}:${ctx.Activity.attempt}`);
          if (flakyFailures < (opts.failuresBeforeSuccess ?? 0)) {
            flakyFailures++;
            throw new Error(`flaky failure ${flakyFailures}`);
          }
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      SlowIndex: {
        runtime: "ServerWorker",
        requires: ["Search"],
        timeout: {
          startToCloseMs: 1,
        },
        async run(ctx, input) {
          activityCalls.push(`slow:${input.id}:${ctx.Activity.attempt}`);
          await wait(opts.slowDelayMs ?? 20);
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      HeartbeatIndex: {
        runtime: "ServerWorker",
        requires: ["Search"],
        timeout: {
          startToCloseMs: 1_000,
          heartbeatMs: 250,
        },
        run(ctx, input) {
          activityCalls.push(`heartbeat:${input.id}:${ctx.Activity.attempt}`);
          ctx.Activity.heartbeat({ step: "started" });
          ctx.Activity.heartbeat({ step: "indexed" });
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      SilentHeartbeatIndex: {
        runtime: "ServerWorker",
        requires: ["Search"],
        timeout: {
          startToCloseMs: 1_000,
          heartbeatMs: 1,
        },
        async run(ctx, input) {
          activityCalls.push(`silent:${input.id}:${ctx.Activity.attempt}`);
          await wait(20);
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      CancellableIndex: {
        runtime: "ServerWorker",
        requires: ["Search"],
        timeout: {
          startToCloseMs: 1_000,
          heartbeatMs: 250,
        },
        async run(ctx, input) {
          activityCalls.push(`cancel:${input.id}:${ctx.Activity.attempt}`);
          await wait(20);
          ctx.Activity.throwIfCancelled();
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
        },
      },
      AmbientSideEffect: {
        runtime: "ServerWorker",
        run() {
          return Date.now() > 0 ? 1 : 0;
        },
      },
    },
    workflows: {
      RefreshItem: {
        async run(ctx, input) {
          return ctx.Activities.IndexItem(input);
        },
      },
      DelayedRefresh: {
        async run(ctx, input) {
          await ctx.Workflow.sleep(5_000);
          return ctx.Activities.IndexItem(input);
        },
      },
      RetryRefresh: {
        async run(ctx, input) {
          return ctx.Activities.FlakyIndex(input);
        },
      },
      TimeoutRefresh: {
        async run(ctx, input) {
          return ctx.Activities.SlowIndex(input);
        },
      },
      HeartbeatRefresh: {
        async run(ctx, input) {
          return ctx.Activities.HeartbeatIndex(input);
        },
      },
      MissedHeartbeatRefresh: {
        async run(ctx, input) {
          return ctx.Activities.SilentHeartbeatIndex(input);
        },
      },
      CancelRefresh: {
        async run(ctx, input) {
          ctx.Workflow.throwIfCancelled();
          return ctx.Activities.CancellableIndex(input);
        },
      },
      AmbientTime: {
        run() {
          return Date.now();
        },
      },
      AmbientRandom: {
        run() {
          return Math.random();
        },
      },
      AmbientUuid: {
        run() {
          return crypto.randomUUID();
        },
      },
      AmbientFetch: {
        async run() {
          await fetch("https://example.invalid");
          return "unreachable";
        },
      },
      AmbientTimer: {
        async run() {
          await wait(1);
          return "unreachable";
        },
      },
      ActivityUsesAmbient: {
        async run(ctx) {
          return ctx.Activities.AmbientSideEffect();
        },
      },
      VersionedRefresh: {
        async run(ctx, input) {
          const version = ctx.Workflow.version(
            "versioned-refresh-input-shape",
            opts.workflowVersion ?? 1,
          );
          return ctx.Activities.IndexItem({ id: `${input.id}-v${version}` });
        },
      },
    },
  });
}

function createHierarchicalWorkflowApp(activityCalls: string[] = []) {
  const durableSlice = defineSlice<DurableSliceSpec>({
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
        run(ctx, input) {
          activityCalls.push(`${input.id}:${ctx.Activity.idempotencyKey}`);
          return ctx.Capabilities.Search.index(input.id, ctx.Activity.idempotencyKey);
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

  return defineApp<HostWorkflowSpec>({
    use: {
      Durable: durableSlice,
    },
    workflows: {
      RefreshFromApp: {
        async run(ctx, input) {
          return ctx.Activities.Durable.IndexItem(input);
        },
      },
    },
  });
}

function createSearchCapability() {
  return {
    Search: {
      index(id: string, idempotencyKey: string): IndexOutput {
        return { indexed: id, key: idempotencyKey };
      },
    },
  };
}

function eventTypes(events: WorkflowHistoryEvent[]) {
  return events.map((event) => event.type);
}

function countEvents(events: WorkflowHistoryEvent[], type: WorkflowHistoryEvent["type"]) {
  return events.filter((event) => event.type === type).length;
}

describe("workflow runtime", () => {
  it("records workflow history and replays completed runs without re-running activities", async () => {
    const activityCalls: string[] = [];
    const app = createWorkflowTestApp(activityCalls);
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(app, {
      Resources,
      capabilities: createSearchCapability(),
      id: () => "generated",
      now: () => 100,
      store,
    });

    const first = await engine.run<IndexOutput>(
      "RefreshItem",
      { id: "doc-1" },
      { workflowId: "wf-complete", runId: "run-1" },
    );

    expect(first.replayed).toBe(false);
    expect(first.output).toEqual({ indexed: "doc-1", key: "wf-complete:activity-0" });
    expect(activityCalls).toEqual(["doc-1:wf-complete:activity-0"]);
    expect(eventTypes(first.history)).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);

    activityCalls.length = 0;
    const second = await engine.run<IndexOutput>(
      "RefreshItem",
      { id: "ignored" },
      { workflowId: "wf-complete" },
    );

    expect(second.replayed).toBe(true);
    expect(second.runId).toBe("run-1");
    expect(second.output).toEqual(first.output);
    expect(activityCalls).toEqual([]);
    expect(second.history).toEqual(first.history);
  });

  it("creates typed workflow callers for app and nested slice workflows", async () => {
    const activityCalls: string[] = [];
    const app = createHierarchicalWorkflowApp(activityCalls);
    const engine = createWorkflowEngine(app, {
      Resources: HostResources,
      capabilities: createSearchCapability(),
      id: () => "client-generated",
      now: () => 100,
      store: createMemoryWorkflowStore(),
    });
    const Workflows = createWorkflowClient(app, engine);

    const appRun = await Workflows.RefreshFromApp(
      { id: "from-app" },
    );
    const sliceRun = await Workflows.Durable.RefreshItem(
      { id: "from-slice" },
    );
    const stableRun = await Workflows.RefreshFromApp(
      { id: "stable" },
      { workflowId: "stable-app" },
    );
    const replayedStableRun = await Workflows.RefreshFromApp(
      { id: "ignored" },
      { workflowId: "stable-app" },
    );

    expect(appRun.output).toEqual({
      indexed: "from-app",
      key: `${appRun.workflowId}:activity-0`,
    });
    expect(sliceRun.output).toEqual({
      indexed: "from-slice",
      key: `${sliceRun.workflowId}:activity-0`,
    });
    expect(stableRun.workflowId).toBe("stable-app");
    expect(replayedStableRun.replayed).toBe(true);
    expect(replayedStableRun.output).toEqual(stableRun.output);
    expect(activityCalls).toEqual([
      `from-app:${appRun.workflowId}:activity-0`,
      `from-slice:${sliceRun.workflowId}:activity-0`,
      "stable:stable-app:activity-0",
    ]);
  });

  it("continues an incomplete workflow from recorded activity output after restart", async () => {
    const recordedOutput = { indexed: "stored-doc", key: "wf-restart:activity-0" };
    const store = createMemoryWorkflowStore({
      "wf-restart": [
        {
          type: "WorkflowStarted",
          workflowId: "wf-restart",
          runId: "run-original",
          workflow: "RefreshItem",
          input: { id: "stored-doc" },
          at: 1,
        },
        {
          type: "ActivityScheduled",
          activityId: "activity-0",
          activity: "IndexItem",
          input: { id: "stored-doc" },
          idempotencyKey: "wf-restart:activity-0",
          at: 2,
        },
        {
          type: "ActivityCompleted",
          activityId: "activity-0",
          activity: "IndexItem",
          output: recordedOutput,
          at: 3,
        },
      ],
    });
    const activityCalls: string[] = [];
    const engine = createWorkflowEngine(createWorkflowTestApp(activityCalls), {
      Resources,
      capabilities: createSearchCapability(),
      id: () => "new-run",
      now: () => 4,
      store,
    });

    const result = await engine.run<IndexOutput>(
      "RefreshItem",
      { id: "stored-doc" },
      { workflowId: "wf-restart", runId: "run-should-not-win" },
    );

    expect(result.replayed).toBe(false);
    expect(result.runId).toBe("run-original");
    expect(result.output).toEqual(recordedOutput);
    expect(activityCalls).toEqual([]);
    expect(eventTypes(result.history)).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);
  });

  it("reuses fired timers during replay and does not duplicate timer history", async () => {
    const recordedOutput = { indexed: "slow-doc", key: "wf-timer:activity-0" };
    const store = createMemoryWorkflowStore({
      "wf-timer": [
        {
          type: "WorkflowStarted",
          workflowId: "wf-timer",
          runId: "run-timer",
          workflow: "DelayedRefresh",
          input: { id: "slow-doc" },
          at: 1,
        },
        { type: "TimerScheduled", timerId: "timer-0", ms: 5_000, at: 2 },
        { type: "TimerFired", timerId: "timer-0", at: 3 },
        {
          type: "ActivityScheduled",
          activityId: "activity-0",
          activity: "IndexItem",
          input: { id: "slow-doc" },
          idempotencyKey: "wf-timer:activity-0",
          at: 4,
        },
        {
          type: "ActivityCompleted",
          activityId: "activity-0",
          activity: "IndexItem",
          output: recordedOutput,
          at: 5,
        },
      ],
    });
    const activityCalls: string[] = [];
    const engine = createWorkflowEngine(createWorkflowTestApp(activityCalls), {
      Resources,
      capabilities: createSearchCapability(),
      now: () => 6,
      store,
    });

    const result = await engine.run<IndexOutput>(
      "DelayedRefresh",
      { id: "slow-doc" },
      { workflowId: "wf-timer" },
    );

    expect(result.output).toEqual(recordedOutput);
    expect(activityCalls).toEqual([]);
    expect(countEvents(result.history, "TimerScheduled")).toBe(1);
    expect(countEvents(result.history, "TimerFired")).toBe(1);
    expect(eventTypes(result.history).at(-1)).toBe("WorkflowCompleted");
  });

  it("replays recorded workflow version markers when workflow code changes", async () => {
    const recordedOutput = { indexed: "doc-version-v1", key: "wf-version-old:activity-0" };
    const store = createMemoryWorkflowStore({
      "wf-version-old": [
        {
          type: "WorkflowStarted",
          workflowId: "wf-version-old",
          runId: "run-version-old",
          workflow: "VersionedRefresh",
          input: { id: "doc-version" },
          at: 1,
        },
        {
          type: "WorkflowVersionMarker",
          change: "versioned-refresh-input-shape",
          version: 1,
          at: 2,
        },
        {
          type: "ActivityScheduled",
          activityId: "activity-0",
          activity: "IndexItem",
          input: { id: "doc-version-v1" },
          idempotencyKey: "wf-version-old:activity-0",
          at: 3,
        },
        {
          type: "ActivityCompleted",
          activityId: "activity-0",
          activity: "IndexItem",
          output: recordedOutput,
          at: 4,
        },
      ],
    });
    const activityCalls: string[] = [];
    const engine = createWorkflowEngine(
      createWorkflowTestApp({ activityCalls, workflowVersion: 2 }),
      {
        Resources,
        capabilities: createSearchCapability(),
        now: () => 5,
        store,
      },
    );

    const replay = await engine.run<IndexOutput>(
      "VersionedRefresh",
      { id: "doc-version" },
      { workflowId: "wf-version-old" },
    );

    expect(replay.output).toEqual(recordedOutput);
    expect(activityCalls).toEqual([]);
    expect(countEvents(replay.history, "WorkflowVersionMarker")).toBe(1);
    expect(eventTypes(replay.history)).toEqual([
      "WorkflowStarted",
      "WorkflowVersionMarker",
      "ActivityScheduled",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);

    const fresh = await engine.run<IndexOutput>(
      "VersionedRefresh",
      { id: "doc-version" },
      { workflowId: "wf-version-new" },
    );

    expect(fresh.output).toEqual({
      indexed: "doc-version-v2",
      key: "wf-version-new:activity-0",
    });
    expect(activityCalls).toEqual(["doc-version-v2:wf-version-new:activity-0"]);
    expect(
      fresh.history.find((event) => event.type === "WorkflowVersionMarker"),
    ).toEqual({
      type: "WorkflowVersionMarker",
      change: "versioned-refresh-input-shape",
      version: 2,
      at: 5,
    });
  });

  it("fails before scheduling an activity when a required capability is missing", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      capabilities: {},
      now: () => 10,
      store,
    });

    await expect(
      engine.run("RefreshItem", { id: "doc-missing" }, { workflowId: "wf-missing" }),
    ).rejects.toThrow('Activity "IndexItem" requires missing capability "Search"');

    expect(eventTypes(store.loadHistory("wf-missing"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("retries failed activity attempts before recording completion", async () => {
    const activityCalls: string[] = [];
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(
      createWorkflowTestApp({ activityCalls, failuresBeforeSuccess: 2 }),
      {
        Resources,
        capabilities: createSearchCapability(),
        now: () => 11,
        store,
      },
    );

    const result = await engine.run<IndexOutput>(
      "RetryRefresh",
      { id: "doc-retry" },
      { workflowId: "wf-retry" },
    );

    expect(result.output).toEqual({ indexed: "doc-retry", key: "wf-retry:activity-0" });
    expect(activityCalls).toEqual([
      "flaky:doc-retry:1",
      "flaky:doc-retry:2",
      "flaky:doc-retry:3",
    ]);
    expect(eventTypes(result.history)).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityAttemptFailed",
      "ActivityAttemptFailed",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);
  });

  it("records activity timeout as terminal activity and workflow failure", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp({ slowDelayMs: 20 }), {
      Resources,
      capabilities: createSearchCapability(),
      now: () => 12,
      store,
    });

    await expect(
      engine.run("TimeoutRefresh", { id: "doc-slow" }, { workflowId: "wf-timeout" }),
    ).rejects.toThrow('Activity "SlowIndex" timed out after 1ms');

    expect(eventTypes(store.loadHistory("wf-timeout"))).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityFailed",
      "WorkflowFailed",
    ]);
  });

  it("records activity heartbeats in workflow history", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      capabilities: createSearchCapability(),
      now: () => 13,
      store,
    });

    const result = await engine.run<IndexOutput>(
      "HeartbeatRefresh",
      { id: "doc-heartbeat" },
      { workflowId: "wf-heartbeat" },
    );

    const heartbeats = result.history.filter((event) => event.type === "ActivityHeartbeat");
    expect(eventTypes(result.history)).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityHeartbeat",
      "ActivityHeartbeat",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);
    expect(heartbeats.map((event) => event.details)).toEqual([
      { step: "started" },
      { step: "indexed" },
    ]);
  });

  it("records activity heartbeat liveness failure when an activity stops heartbeating", async () => {
    const activityCalls: string[] = [];
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp({ activityCalls }), {
      Resources,
      capabilities: createSearchCapability(),
      now: () => 14,
      store,
    });

    await expect(
      engine.run("MissedHeartbeatRefresh", { id: "doc-silent" }, { workflowId: "wf-heartbeat-timeout" }),
    ).rejects.toThrow('Activity "SilentHeartbeatIndex" missed heartbeat after 1ms');

    expect(activityCalls).toEqual(["silent:doc-silent:1"]);
    expect(eventTypes(store.loadHistory("wf-heartbeat-timeout"))).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityFailed",
      "WorkflowFailed",
    ]);
  });

  it("records workflow and activity cancellation without treating cancellation as activity failure", async () => {
    const activityCalls: string[] = [];
    const store = createMemoryWorkflowStore();
    const controller = new AbortController();
    const engine = createWorkflowEngine(createWorkflowTestApp({ activityCalls }), {
      Resources,
      capabilities: createSearchCapability(),
      now: () => 15,
      store,
    });

    const run = engine.run(
      "CancelRefresh",
      { id: "doc-cancel" },
      { workflowId: "wf-cancel", signal: controller.signal },
    );

    await wait(0);
    controller.abort("operator stop");

    await expect(run).rejects.toThrow("Workflow cancelled: operator stop");

    expect(activityCalls).toEqual(["cancel:doc-cancel:1"]);
    expect(eventTypes(store.loadHistory("wf-cancel"))).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityCancelled",
      "WorkflowCancelled",
    ]);
  });

  it("rejects ambient time access inside workflow logic", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 16,
      store,
    });

    await expect(
      engine.run("AmbientTime", undefined, { workflowId: "wf-ambient-time" }),
    ).rejects.toThrow("Date.now()");

    expect(eventTypes(store.loadHistory("wf-ambient-time"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("rejects ambient randomness inside workflow logic", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 17,
      store,
    });

    await expect(
      engine.run("AmbientRandom", undefined, { workflowId: "wf-ambient-random" }),
    ).rejects.toThrow("Math.random()");

    expect(eventTypes(store.loadHistory("wf-ambient-random"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("rejects ambient UUID generation inside workflow logic", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 18,
      store,
    });

    await expect(
      engine.run("AmbientUuid", undefined, { workflowId: "wf-ambient-uuid" }),
    ).rejects.toThrow("crypto.randomUUID()");

    expect(eventTypes(store.loadHistory("wf-ambient-uuid"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("rejects ambient network access inside workflow logic", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 19,
      store,
    });

    await expect(
      engine.run("AmbientFetch", undefined, { workflowId: "wf-ambient-fetch" }),
    ).rejects.toThrow("fetch()");

    expect(eventTypes(store.loadHistory("wf-ambient-fetch"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("rejects ambient timers inside workflow logic", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 20,
      store,
    });

    await expect(
      engine.run("AmbientTimer", undefined, { workflowId: "wf-ambient-timer" }),
    ).rejects.toThrow("setTimeout()");

    expect(eventTypes(store.loadHistory("wf-ambient-timer"))).toEqual([
      "WorkflowStarted",
      "WorkflowFailed",
    ]);
  });

  it("allows ambient APIs inside activities because activities are the side-effect boundary", async () => {
    const store = createMemoryWorkflowStore();
    const engine = createWorkflowEngine(createWorkflowTestApp(), {
      Resources,
      now: () => 21,
      store,
    });

    const result = await engine.run<number>(
      "ActivityUsesAmbient",
      undefined,
      { workflowId: "wf-activity-ambient" },
    );

    expect(result.output).toBe(1);
    expect(eventTypes(result.history)).toEqual([
      "WorkflowStarted",
      "ActivityScheduled",
      "ActivityCompleted",
      "WorkflowCompleted",
    ]);
  });

  it("persists history on disk and replays it through a new store instance", async () => {
    const dir = createTempDir();
    try {
      const firstCalls: string[] = [];
      const firstStore = createLocalWorkflowStore(dir.path);
      const firstEngine = createWorkflowEngine(createWorkflowTestApp(firstCalls), {
        Resources,
        capabilities: createSearchCapability(),
        now: () => 22,
        store: firstStore,
      });

      const first = await firstEngine.run<IndexOutput>(
        "RefreshItem",
        { id: "doc-fs" },
        { workflowId: "wf-fs", runId: "run-fs" },
      );

      expect(firstCalls).toEqual(["doc-fs:wf-fs:activity-0"]);
      expect(eventTypes(first.history)).toEqual([
        "WorkflowStarted",
        "ActivityScheduled",
        "ActivityCompleted",
        "WorkflowCompleted",
      ]);

      const secondCalls: string[] = [];
      const secondStore = createLocalWorkflowStore(dir.path);
      const secondEngine = createWorkflowEngine(createWorkflowTestApp(secondCalls), {
        Resources,
        now: () => 30,
        store: secondStore,
      });
      const replay = await secondEngine.run<IndexOutput>(
        "RefreshItem",
        { id: "ignored" },
        { workflowId: "wf-fs" },
      );

      expect(replay.replayed).toBe(true);
      expect(replay.runId).toBe("run-fs");
      expect(replay.output).toEqual(first.output);
      expect(secondCalls).toEqual([]);
      expect(secondStore.loadHistory("wf-fs")).toEqual(first.history);
    } finally {
      dir.cleanup();
    }
  });
});

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
