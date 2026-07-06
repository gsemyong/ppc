import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  ActivityDef,
  App,
  AppSpec,
  Client,
  ComposedWorkflowCallers,
  WorkflowDef,
  WorkflowRunOptions,
  WorkflowRunCtx,
} from "framework/core";
import type { JsonValue } from "framework/sync/protocol";

export type WorkflowHistoryEvent =
  | {
      type: "WorkflowStarted";
      workflowId: string;
      runId: string;
      workflow: string;
      input: unknown;
      at: number;
    }
  | {
      type: "ActivityScheduled";
      activityId: string;
      activity: string;
      input: unknown;
      idempotencyKey: string;
      at: number;
    }
  | {
      type: "ActivityCompleted";
      activityId: string;
      activity: string;
      output: unknown;
      at: number;
    }
  | {
      type: "ActivityAttemptFailed";
      activityId: string;
      activity: string;
      attempt: number;
      error: string;
      at: number;
    }
  | {
      type: "ActivityHeartbeat";
      activityId: string;
      activity: string;
      attempt: number;
      details?: JsonValue;
      at: number;
    }
  | {
      type: "ActivityCancelled";
      activityId: string;
      activity: string;
      attempt: number;
      reason: string;
      at: number;
    }
  | {
      type: "ActivityFailed";
      activityId: string;
      activity: string;
      attempt: number;
      error: string;
      at: number;
    }
  | {
      type: "TimerScheduled";
      timerId: string;
      ms: number;
      at: number;
    }
  | {
      type: "TimerFired";
      timerId: string;
      at: number;
    }
  | {
      type: "WorkflowVersionMarker";
      change: string;
      version: number;
      at: number;
    }
  | {
      type: "WorkflowCompleted";
      output: unknown;
      at: number;
    }
  | {
      type: "WorkflowCancelled";
      reason: string;
      at: number;
    }
  | {
      type: "WorkflowFailed";
      error: string;
      at: number;
    };

export type WorkflowHistoryStore = {
  loadHistory(workflowId: string): WorkflowHistoryEvent[];
  appendHistory(workflowId: string, events: WorkflowHistoryEvent[]): void;
};

export type WorkflowEngineOpts<Spec extends AppSpec> = {
  Resources: Client<Spec>;
  capabilities?: Record<string, unknown>;
  runtime?: string;
  store?: WorkflowHistoryStore;
  now?: () => number;
  id?: () => string;
};

export type WorkflowRunResult<Output = unknown> = {
  workflowId: string;
  runId: string;
  output: Output;
  replayed: boolean;
  history: WorkflowHistoryEvent[];
};

export type WorkflowEngine<Spec extends AppSpec> = {
  run<Output = unknown>(
    workflow: string,
    input?: unknown,
    opts?: WorkflowRunOptions,
  ): Promise<WorkflowRunResult<Output>>;
};

export function createMemoryWorkflowStore(
  initial?: Record<string, WorkflowHistoryEvent[]>,
): WorkflowHistoryStore & { histories: Map<string, WorkflowHistoryEvent[]> } {
  const histories = new Map<string, WorkflowHistoryEvent[]>(
    Object.entries(initial ?? {}).map(([key, events]) => [key, [...events]]),
  );

  return {
    histories,
    loadHistory(workflowId) {
      return [...(histories.get(workflowId) ?? [])];
    },
    appendHistory(workflowId, events) {
      histories.set(workflowId, [...(histories.get(workflowId) ?? []), ...events]);
    },
  };
}

export function createLocalWorkflowStore(baseDir: string): WorkflowHistoryStore {
  mkdirSync(baseDir, { recursive: true });

  function load(workflowId: string): WorkflowHistoryEvent[] {
    const path = historyPath(baseDir, workflowId);
    if (!existsSync(path)) return [];
    try {
      const raw = readFileSync(path, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as WorkflowHistoryEvent[]) : [];
    } catch {
      return [];
    }
  }

  return {
    loadHistory: load,
    appendHistory(workflowId, events) {
      if (events.length === 0) return;
      const path = historyPath(baseDir, workflowId);
      const next = [...load(workflowId), ...events];
      atomicWriteJSON(path, next);
    },
  };
}

export function createWorkflowEngine<Spec extends AppSpec>(
  app: App<Spec>,
  opts: WorkflowEngineOpts<Spec>,
): WorkflowEngine<Spec> {
  installWorkflowDeterminismGuards();

  const store = opts.store ?? createMemoryWorkflowStore();
  const id = opts.id ?? (() => crypto.randomUUID());
  const now = opts.now ?? Date.now;
  const runtime = opts.runtime ?? Object.keys(app.def.runtimes)[0] ?? "ServerWorker";
  const capabilities = opts.capabilities ?? {};

  return {
    async run<Output = unknown>(workflow: string, input?: unknown, runOpts?: {
      workflowId?: string;
      runId?: string;
      signal?: AbortSignal;
    }) {
      const workflowDef = app.def.workflows[workflow] as WorkflowDef<any, any, any> | undefined;
      if (!workflowDef) throw new Error(`Unknown workflow "${workflow}"`);
      const signal = runOpts?.signal;

      const workflowId = runOpts?.workflowId ?? `${workflow}:${id()}`;
      const existingHistory = store.loadHistory(workflowId);
      const completed = existingHistory.findLast((event) => event.type === "WorkflowCompleted");
      if (completed?.type === "WorkflowCompleted") {
        return {
          workflowId,
          runId: workflowRunId(existingHistory) ?? runOpts?.runId ?? id(),
          output: completed.output as Output,
          replayed: true,
          history: existingHistory,
        };
      }

      const runId = workflowRunId(existingHistory) ?? runOpts?.runId ?? id();
      if (existingHistory.length === 0) {
        store.appendHistory(workflowId, [
          {
            type: "WorkflowStarted",
            workflowId,
            runId,
            workflow,
            input,
            at: now(),
          },
        ]);
      }

      let activityIndex = 0;
      let timerIndex = 0;

      const ctx: WorkflowRunCtx<any> = {
        App: app as App<any>,
        Resources: opts.Resources as Client<any>,
        Activities: activityCallers({
          app,
          capabilities,
          getActivityIndex: () => activityIndex++,
          now,
          Resources: opts.Resources,
          runtime,
          signal,
          store,
          workflow,
          workflowId,
        }) as any,
        Workflow: {
          id: workflowId,
          runId,
          cancelled: () => isWorkflowCancelled(signal),
          throwIfCancelled: () => throwIfWorkflowCancelled(signal),
          now,
          sleep: async (ms: number) => {
            throwIfWorkflowCancelled(signal);
            const timerId = `timer-${timerIndex++}`;
            const current = store.loadHistory(workflowId);
            const fired = current.some(
              (event) => event.type === "TimerFired" && event.timerId === timerId,
            );
            if (!fired) {
              store.appendHistory(workflowId, [
                { type: "TimerScheduled", timerId, ms, at: now() },
                { type: "TimerFired", timerId, at: now() },
              ]);
            }
            throwIfWorkflowCancelled(signal);
          },
          version: (change: string, current: number) => {
            throwIfWorkflowCancelled(signal);
            if (!Number.isSafeInteger(current) || current < 0) {
              throw new Error(
                `Workflow version marker "${change}" must use a non-negative safe integer`,
              );
            }

            const recorded = store.loadHistory(workflowId).find(
              (event) => event.type === "WorkflowVersionMarker" && event.change === change,
            );
            if (recorded?.type === "WorkflowVersionMarker") return recorded.version;

            store.appendHistory(workflowId, [
              {
                type: "WorkflowVersionMarker",
                change,
                version: current,
                at: now(),
              },
            ]);
            return current;
          },
        },
      };

      try {
        throwIfWorkflowCancelled(signal);
        const output = await runWorkflowDeterministically(() =>
          (workflowDef.run as any)(
            ctx,
            ...(input === undefined ? [] : [input]),
          ),
        );
        store.appendHistory(workflowId, [{ type: "WorkflowCompleted", output, at: now() }]);
        return {
          workflowId,
          runId,
          output,
          replayed: false,
          history: store.loadHistory(workflowId),
        };
      } catch (error) {
        if (error instanceof WorkflowCancelledError) {
          store.appendHistory(workflowId, [
            { type: "WorkflowCancelled", reason: error.message, at: now() },
          ]);
          throw error;
        }

        const message = error instanceof Error ? error.message : String(error);
        store.appendHistory(workflowId, [{ type: "WorkflowFailed", error: message, at: now() }]);
        throw error;
      }
    },
  };
}

export function createWorkflowClient<Spec extends AppSpec>(
  app: App<Spec>,
  engine: WorkflowEngine<Spec>,
): ComposedWorkflowCallers<Spec> {
  const callers: Record<
    string,
    (input?: unknown, opts?: WorkflowRunOptions) => Promise<WorkflowRunResult>
  > = {};

  for (const workflow of Object.keys(app.def.workflows)) {
    const caller = (input?: unknown, opts?: WorkflowRunOptions) => engine.run(workflow, input, opts);
    if (!workflow.includes(".")) {
      callers[workflow] = caller;
    } else {
      assignNestedCaller(callers, workflow, caller);
    }
  }

  return callers as unknown as ComposedWorkflowCallers<Spec>;
}

function activityCallers(opts: {
  app: App<any>;
  capabilities: Record<string, unknown>;
  getActivityIndex: () => number;
  now: () => number;
  Resources: Client<any>;
  runtime: string;
  signal?: AbortSignal;
  store: WorkflowHistoryStore;
  workflow: string;
  workflowId: string;
}): Record<string, (input?: unknown) => Promise<unknown>> {
  const callers: Record<string, (input?: unknown) => Promise<unknown>> = {};
  const ownerPath = workflowOwnerPath(opts.workflow);

  for (const [activity, value] of Object.entries(opts.app.def.activities)) {
    const caller = async (input?: unknown) => allowWorkflowSideEffects(async () => {
      throwIfWorkflowCancelled(opts.signal);
      const activityId = `activity-${opts.getActivityIndex()}`;
      const existing = opts.store.loadHistory(opts.workflowId);
      const completed = existing.find(
        (event) => event.type === "ActivityCompleted" && event.activityId === activityId,
      );
      if (completed?.type === "ActivityCompleted") return completed.output;

      const failed = existing.find(
        (event) => event.type === "ActivityFailed" && event.activityId === activityId,
      );
      if (failed?.type === "ActivityFailed") throw new Error(failed.error);

      const scheduled = existing.some(
        (event) => event.type === "ActivityScheduled" && event.activityId === activityId,
      );
      const def = value as ActivityDef<any, any, any, any, string, any>;
      const activityRuntime = def.runtime ?? opts.runtime;

      for (const requirement of def.requires ?? []) {
        if (!(requirement in opts.capabilities)) {
          throw new Error(`Activity "${activity}" requires missing capability "${requirement}"`);
        }
      }

      if (!scheduled) {
        opts.store.appendHistory(opts.workflowId, [
          {
            type: "ActivityScheduled",
            activityId,
            activity,
            input,
            idempotencyKey: `${opts.workflowId}:${activityId}`,
            at: opts.now(),
          },
        ]);
      }

      const failedAttempts = existing.filter(
        (event) => event.type === "ActivityAttemptFailed" && event.activityId === activityId,
      ).length;
      const maxAttempts = Math.max(1, def.retry?.maxAttempts ?? 1);
      let attempt = Math.min(failedAttempts + 1, maxAttempts);

      while (attempt <= maxAttempts) {
        try {
          const output = await runActivityAttempt({
            activity,
            activityId,
            activityRuntime,
            attempt,
            def,
            input,
            opts,
          });
          opts.store.appendHistory(opts.workflowId, [
            { type: "ActivityCompleted", activityId, activity, output, at: opts.now() },
          ]);
          return output;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (error instanceof WorkflowCancelledError) {
            opts.store.appendHistory(opts.workflowId, [
              {
                type: "ActivityCancelled",
                activityId,
                activity,
                attempt,
                reason: message,
                at: opts.now(),
              },
            ]);
            throw error;
          }

          if (attempt < maxAttempts) {
            opts.store.appendHistory(opts.workflowId, [
              {
                type: "ActivityAttemptFailed",
                activityId,
                activity,
                attempt,
                error: message,
                at: opts.now(),
              },
            ]);
            attempt++;
            continue;
          }

          opts.store.appendHistory(opts.workflowId, [
            {
              type: "ActivityFailed",
              activityId,
              activity,
              attempt,
              error: message,
              at: opts.now(),
            },
          ]);
          throw error;
        }
      }

      throw new Error(`Activity "${activity}" failed without a recorded terminal state`);
    });

    if (!activity.includes(".")) {
      callers[activity] = caller;
    } else {
      assignNestedCaller(callers, activity, caller);
    }

    if (ownerPath && activity.startsWith(`${ownerPath}.`)) {
      const scopedName = activity.slice(ownerPath.length + 1);
      if (!scopedName.includes(".")) callers[scopedName] = caller;
      assignNestedCaller(callers, scopedName, caller);
    }
  }

  return callers;
}

async function runActivityAttempt(args: {
  activity: string;
  activityId: string;
  activityRuntime: string;
  attempt: number;
  def: ActivityDef<any, any, any, any, string, any>;
  input: unknown;
  opts: {
    app: App<any>;
    now: () => number;
    Resources: Client<any>;
    capabilities: Record<string, unknown>;
    signal?: AbortSignal;
    store: WorkflowHistoryStore;
    workflowId: string;
  };
}) {
  const idempotencyKey = `${args.opts.workflowId}:${args.activityId}`;
  return allowWorkflowSideEffects(() => {
    return withActivityLimits(
      (markHeartbeat) =>
        Promise.resolve(
          (args.def.run as any)(
            {
              App: args.opts.app,
              Resources: args.opts.Resources,
              Capabilities: args.opts.capabilities as any,
              Runtime: {
                name: args.activityRuntime,
              },
              Activity: {
                idempotencyKey,
                attempt: args.attempt,
                cancelled: () => isWorkflowCancelled(args.opts.signal),
                throwIfCancelled: () => throwIfWorkflowCancelled(args.opts.signal),
                heartbeat: (details?: JsonValue) => {
                  args.opts.store.appendHistory(args.opts.workflowId, [
                    {
                      type: "ActivityHeartbeat",
                      activityId: args.activityId,
                      activity: args.activity,
                      attempt: args.attempt,
                      details,
                      at: args.opts.now(),
                    },
                  ]);
                  markHeartbeat();
                },
              },
            },
            ...(args.input === undefined ? [] : [args.input]),
          ),
        ),
      {
        heartbeatMs: args.def.timeout?.heartbeatMs,
        label: `Activity "${args.activity}"`,
        signal: args.opts.signal,
        startToCloseMs: args.def.timeout?.startToCloseMs,
      },
    );
  });
}

function withActivityLimits<T>(
  run: (markHeartbeat: () => void) => Promise<T>,
  opts: {
    heartbeatMs?: number;
    label: string;
    signal?: AbortSignal;
    startToCloseMs?: number;
  },
) {
  const hasStartToClose = opts.startToCloseMs !== undefined && opts.startToCloseMs > 0;
  const hasHeartbeat = opts.heartbeatMs !== undefined && opts.heartbeatMs > 0;

  if (!hasStartToClose && !hasHeartbeat && !opts.signal) return run(() => {});

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let startToCloseTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;

    const abortListener = () => finish(reject, workflowCancelledError(opts.signal));

    const cleanup = () => {
      if (startToCloseTimer) clearTimeout(startToCloseTimer);
      if (heartbeatTimer) clearTimeout(heartbeatTimer);
      opts.signal?.removeEventListener("abort", abortListener);
    };

    const finish = (fn: (value: any) => void, value: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const markHeartbeat = () => {
      if (!hasHeartbeat || settled) return;
      if (heartbeatTimer) clearTimeout(heartbeatTimer);
      heartbeatTimer = setTimeout(() => {
        finish(
          reject,
          new Error(`${opts.label} missed heartbeat after ${opts.heartbeatMs}ms`),
        );
      }, opts.heartbeatMs);
    };

    if (hasStartToClose) {
      startToCloseTimer = setTimeout(() => {
        finish(
          reject,
          new Error(`${opts.label} timed out after ${opts.startToCloseMs}ms`),
        );
      }, opts.startToCloseMs);
    }

    markHeartbeat();

    if (opts.signal?.aborted) {
      abortListener();
      return;
    }

    opts.signal?.addEventListener("abort", abortListener, { once: true });

    run(markHeartbeat).then(
      (result) => {
        finish(resolve, result);
      },
      (error) => {
        finish(reject, error);
      },
    );
  });
}

class WorkflowCancelledError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "WorkflowCancelledError";
  }
}

function isWorkflowCancelled(signal: AbortSignal | undefined): boolean {
  return signal?.aborted ?? false;
}

function throwIfWorkflowCancelled(signal: AbortSignal | undefined): void {
  if (isWorkflowCancelled(signal)) throw workflowCancelledError(signal);
}

function workflowCancelledError(signal: AbortSignal | undefined): WorkflowCancelledError {
  const reason = signal?.reason;
  if (reason instanceof WorkflowCancelledError) return reason;
  if (reason instanceof Error) return new WorkflowCancelledError(reason.message);
  if (reason !== undefined) {
    return new WorkflowCancelledError(`Workflow cancelled: ${String(reason)}`);
  }
  return new WorkflowCancelledError("Workflow cancelled");
}

type WorkflowAmbientContext = "workflow" | "sideEffect";

const workflowAmbientContext = new AsyncLocalStorage<WorkflowAmbientContext>();

let workflowDeterminismGuardsInstalled = false;

function runWorkflowDeterministically<T>(run: () => T | Promise<T>): Promise<T> {
  return workflowAmbientContext.run("workflow", async () => run());
}

function allowWorkflowSideEffects<T>(run: () => T): T {
  if (workflowAmbientContext.getStore() !== "workflow") return run();
  return workflowAmbientContext.run("sideEffect", run);
}

function installWorkflowDeterminismGuards() {
  if (workflowDeterminismGuardsInstalled) return;
  workflowDeterminismGuardsInstalled = true;

  const originalDateNow = Date.now.bind(Date);
  Date.now = () => {
    assertDeterministicWorkflowApi("Date.now()");
    return originalDateNow();
  };

  const originalRandom = Math.random.bind(Math);
  Math.random = () => {
    assertDeterministicWorkflowApi("Math.random()");
    return originalRandom();
  };

  const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
    assertDeterministicWorkflowApi("setTimeout()");
    return originalSetTimeout(...args);
  }) as typeof setTimeout;

  const originalSetInterval = globalThis.setInterval.bind(globalThis);
  globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
    assertDeterministicWorkflowApi("setInterval()");
    return originalSetInterval(...args);
  }) as typeof setInterval;

  const originalFetch = globalThis.fetch?.bind(globalThis);
  if (originalFetch) {
    globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
      assertDeterministicWorkflowApi("fetch()");
      return originalFetch(...args);
    }) as typeof fetch;
  }

  const cryptoRef = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof cryptoRef?.randomUUID === "function") {
    const originalRandomUUID = cryptoRef.randomUUID.bind(cryptoRef);
    try {
      cryptoRef.randomUUID = () => {
        assertDeterministicWorkflowApi("crypto.randomUUID()");
        return originalRandomUUID();
      };
    } catch {
      Object.defineProperty(cryptoRef, "randomUUID", {
        configurable: true,
        value: () => {
          assertDeterministicWorkflowApi("crypto.randomUUID()");
          return originalRandomUUID();
        },
      });
    }
  }
}

function assertDeterministicWorkflowApi(api: string) {
  if (workflowAmbientContext.getStore() !== "workflow") return;
  throw new Error(
    `Workflow determinism violation: ${api} is nondeterministic inside workflow logic. ` +
      "Use ctx.Workflow APIs or move side effects into an activity.",
  );
}

function workflowRunId(history: WorkflowHistoryEvent[]): string | undefined {
  const started = history.find((event) => event.type === "WorkflowStarted");
  return started?.type === "WorkflowStarted" ? started.runId : undefined;
}

function workflowOwnerPath(workflow: string): string | undefined {
  const lastDot = workflow.lastIndexOf(".");
  return lastDot === -1 ? undefined : workflow.slice(0, lastDot);
}

function assignNestedCaller(
  target: Record<string, any>,
  path: string,
  caller: (input?: unknown) => Promise<unknown>,
) {
  const parts = path.split(".");
  let cursor = target;
  for (const part of parts.slice(0, -1)) {
    cursor[part] ??= {};
    cursor = cursor[part];
  }
  const leaf = parts.at(-1);
  if (leaf) cursor[leaf] = caller;
}

function historyPath(baseDir: string, workflowId: string): string {
  return join(baseDir, `${encodeURIComponent(workflowId)}.workflow.json`);
}

function atomicWriteJSON(path: string, data: unknown) {
  const tmp = path + ".tmp";
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(tmp, JSON.stringify(data), "utf8");
  renameSync(tmp, path);
}
