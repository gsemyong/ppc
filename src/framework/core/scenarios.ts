import { isDeepStrictEqual } from "node:util";
import type {
  ActorOf,
  App,
  AppCapabilities,
  AppSpec,
  Client,
  ExpectApi,
  ScenarioCase,
  ScenarioCapabilities,
  ScenarioClock,
  ScenarioCtx,
  ScenarioNarrator,
  ScenarioResources,
  ScenarioRuntime,
  ScenarioSessions,
  ScenarioTools,
  ScenarioWeb,
  VocabularyCtx,
} from "framework/core";
import type { SessionData } from "framework/sync/protocol";
import { scopeId } from "framework/sync/protocol";
import {
  createMemoryWorkflowStore,
  createWorkflowClient,
  createWorkflowEngine,
} from "framework/runtime/workflows";

export type ScenarioResult = {
  name: string;
  ok: boolean;
  steps: string[];
  error?: string;
};

export type RunScenarioOpts<Spec extends AppSpec> = {
  actor?: ActorOf<Spec>;
  capabilities?: Partial<AppCapabilities<Spec>>;
  now?: number | (() => number);
  token?: string;
};

type ScenarioState = {
  resource: string;
  key: unknown;
  state: any;
};

type ScenarioStateStore = {
  app: App<any>;
  actor: any;
  sessions: SessionData<any, any>[];
  states: Map<string, ScenarioState>;
  Time: ScenarioClock;
  nextId: number;
};

type ScenarioCommandError = {
  error: string;
  data?: unknown;
};

type ScenarioCommandResult = {
  cursor?: number;
  errors: ScenarioCommandError[];
};

export function runScenario<Spec extends AppSpec>(
  app: App<Spec>,
  name: string,
  scenario: ScenarioCase<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): ScenarioResult {
  const steps: string[] = [];

  try {
    const actor = opts.actor ?? app.def.identify({ token: opts.token ?? "dev-root" });
    if (!actor) throw new Error(`Scenario "${name}" could not identify an actor`);

    const result = scenario(createScenarioContext(app, actor, steps, opts));
    if (isPromiseLike(result)) {
      Promise.resolve(result).catch(() => {});
      throw new Error(`Scenario "${name}" is async; use runScenarioAsync`);
    }

    return { name, ok: true, steps };
  } catch (error) {
    return {
      name,
      ok: false,
      steps,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runScenarioAsync<Spec extends AppSpec>(
  app: App<Spec>,
  name: string,
  scenario: ScenarioCase<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): Promise<ScenarioResult> {
  const steps: string[] = [];

  try {
    const actor = opts.actor ?? app.def.identify({ token: opts.token ?? "dev-root" });
    if (!actor) throw new Error(`Scenario "${name}" could not identify an actor`);

    await scenario(createScenarioContext(app, actor, steps, opts));

    return { name, ok: true, steps };
  } catch (error) {
    return {
      name,
      ok: false,
      steps,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function runScenarios<Spec extends AppSpec>(
  app: App<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): ScenarioResult[] {
  return Object.entries(app.scenarios).map(([name, scenario]) =>
    runScenario(app, name, scenario as ScenarioCase<Spec>, opts),
  );
}

export function runScenariosAsync<Spec extends AppSpec>(
  app: App<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): Promise<ScenarioResult[]> {
  return Promise.all(
    Object.entries(app.scenarios).map(([name, scenario]) =>
      runScenarioAsync(app, name, scenario as ScenarioCase<Spec>, opts),
    ),
  );
}

export function assertScenarios<Spec extends AppSpec>(
  app: App<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): ScenarioResult[] {
  const results = runScenarios(app, opts);
  const failed = results.filter((result) => !result.ok);
  if (failed.length > 0) {
    throw new Error(
      failed.map((result) => `${result.name}: ${result.error ?? "failed"}`).join("\n"),
    );
  }
  return results;
}

export async function assertScenariosAsync<Spec extends AppSpec>(
  app: App<Spec>,
  opts: RunScenarioOpts<Spec> = {},
): Promise<ScenarioResult[]> {
  const results = await runScenariosAsync(app, opts);
  const failed = results.filter((result) => !result.ok);
  if (failed.length > 0) {
    throw new Error(
      failed.map((result) => `${result.name}: ${result.error ?? "failed"}`).join("\n"),
    );
  }
  return results;
}

export function formatScenarioReport<Spec extends AppSpec>(app: App<Spec>): string {
  const lines = [`Feature: ${app.def.name ?? "App"}`];

  for (const result of runScenarios(app)) {
    lines.push("", `  Scenario: ${result.name}`);
    for (const step of result.steps) lines.push(`    ${step}`);
    if (!result.ok) lines.push(`    Error: ${result.error ?? "failed"}`);
  }

  return lines.join("\n");
}

export async function formatScenarioReportAsync<Spec extends AppSpec>(
  app: App<Spec>,
): Promise<string> {
  const lines = [`Feature: ${app.def.name ?? "App"}`];

  for (const result of await runScenariosAsync(app)) {
    lines.push("", `  Scenario: ${result.name}`);
    for (const step of result.steps) lines.push(`    ${step}`);
    if (!result.ok) lines.push(`    Error: ${result.error ?? "failed"}`);
  }

  return lines.join("\n");
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function createScenarioStateStore<Spec extends AppSpec>(
  app: App<Spec>,
  actor: ActorOf<Spec>,
  sessions: SessionData<ActorOf<Spec>, any>[],
  Time: ScenarioClock,
): ScenarioStateStore {
  return {
    app,
    actor,
    sessions,
    states: new Map(),
    Time,
    nextId: 0,
  };
}

function entryFor(
  store: ScenarioStateStore,
  resource: string,
  key: unknown,
  initial?: unknown,
): ScenarioState {
  const id = scopeId(resource, key as any);
  let entry = store.states.get(id);
  if (!entry) {
    const state = initial === undefined
      ? store.app.createState(resource)
      : structuredClone(initial);
    if (state === undefined) throw new Error(`Unknown resource "${resource}"`);
    entry = { resource, key, state };
    store.states.set(id, entry);
  } else if (initial !== undefined) {
    entry.state = structuredClone(initial);
  }
  return entry;
}

function runScenarioCommand(
  store: ScenarioStateStore,
  resource: string,
  entry: ScenarioState,
  propName: string,
  args: unknown[],
): ScenarioCommandResult {
  const events: Array<{
    id: string;
    seq: number;
    at: number;
    actor: any;
    name: string;
    payload: unknown;
  }> = [];
  const errors: ScenarioCommandError[] = [];

  store.app.runCommand(
    resource,
    entry.state,
    store.actor,
    entry.key,
    propName,
    args,
    (event) => events.push(event),
    () => {},
    (error, data) => errors.push({ error, data }),
    {
      id: () => `scenario-${++store.nextId}`,
      now: store.Time.now,
    },
  );

  if (errors.length > 0) return { errors };

  for (const event of events) {
    store.app.applyEvent(resource, entry.state, event);
  }

  return { cursor: events.at(-1)?.seq, errors };
}

function createQuerySnapshot(
  store: ScenarioStateStore,
  resource: string,
  entry: ScenarioState,
): Record<string, unknown> {
  const resourceDef = (store.app.def.resources as Record<string, any>)[resource];
  const snapshot: Record<string, unknown> = {};
  for (const [name, query] of Object.entries(resourceDef?.queries ?? {})) {
    snapshot[name] = (query as (args: any) => unknown)({
      state: entry.state,
      actor: store.actor,
      sessions: store.sessions,
      key: entry.key as any,
    });
  }
  return snapshot;
}

function createScenarioResources<Spec extends AppSpec>(
  store: ScenarioStateStore,
): ScenarioResources<Spec> {

  return new Proxy(
    {},
    {
      get(_target, resourceName) {
        return (key: unknown, initial?: unknown) => {
          const resource = String(resourceName);
          const entry = entryFor(store, resource, key, initial);

          return new Proxy(
            {},
            {
              get(_scopeTarget, prop) {
                if (prop === "state") return entry.state;
                if (prop === "key") return entry.key;

                const resourceDef = (store.app.def.resources as Record<string, any>)[resource];
                const propName = String(prop);

                if (resourceDef?.queries && propName in resourceDef.queries) {
                  const query = resourceDef.queries[propName];
                  if (!query) return undefined;
                  return query({
                    state: entry.state,
                    actor: store.actor,
                    sessions: store.sessions,
                    key: entry.key as any,
                  });
                }

                if (resourceDef?.commands && propName in resourceDef.commands) {
                  return (...args: unknown[]) => {
                    const result = runScenarioCommand(store, resource, entry, propName, args);
                    if (result.errors.length > 0) {
                      throw new Error(
                        `Command ${resource}.${propName} failed: ${result.errors
                          .map((failure) => failure.error)
                          .join(", ")}`,
                      );
                    }
                  };
                }

                return undefined;
              },
            },
          );
        };
      },
    },
  ) as ScenarioResources<Spec>;
}

function createScenarioClient<Spec extends AppSpec>(
  store: ScenarioStateStore,
): Client<Spec> {
  const client = new Proxy(
    {
      connected: true,
      dispose() {},
    },
    {
      get(target, resourceName, receiver) {
        if (resourceName in target) return Reflect.get(target, resourceName, receiver);

        return (key: unknown) => {
          const resource = String(resourceName);
          const entry = entryFor(store, resource, key);

          return new Proxy(
            {},
            {
              get(_scopeTarget, prop) {
                if (prop === "sync") {
                  return {
                    cursor: 0,
                    syncing: false,
                    stale: false,
                    error: null,
                  };
                }
                if (prop === "send") return new Proxy({}, { get: () => () => false });
                if (prop === "on") return new Proxy({}, { get: () => () => () => {} });
                if (prop === "open") return new Proxy({}, { get: () => () => null });
                if (prop === "watch") return new Proxy({}, { get: () => () => () => {} });
                if (prop === "subscribe") {
                  return (fn: (scope: Record<string, unknown>) => void) => {
                    fn(createQuerySnapshot(store, resource, entry));
                    return () => {};
                  };
                }

                const resourceDef = (store.app.def.resources as Record<string, any>)[resource];
                const propName = String(prop);

                if (resourceDef?.queries && propName in resourceDef.queries) {
                  const query = resourceDef.queries[propName];
                  if (!query) return undefined;
                  return query({
                    state: entry.state,
                    actor: store.actor,
                    sessions: store.sessions,
                    key: entry.key as any,
                  });
                }

                if (resourceDef?.commands && propName in resourceDef.commands) {
                  return async (...args: unknown[]) => {
                    const result = runScenarioCommand(store, resource, entry, propName, args);
                    if (result.errors.length > 0) {
                      const [failure] = result.errors;
                      return {
                        ok: false,
                        error: failure?.error,
                        data: failure?.data,
                      };
                    }
                    return {
                      ok: true,
                      cursor: result.cursor,
                    };
                  };
                }

                return undefined;
              },
            },
          );
        };
      },
    },
  );

  return client as Client<Spec>;
}

function createScenarioContext<Spec extends AppSpec>(
  app: App<Spec>,
  actor: ActorOf<Spec>,
  steps: string[],
  opts: RunScenarioOpts<Spec>,
): ScenarioCtx<Spec> {
  const Time = createScenarioClock(opts.now);
  const sessions: SessionData<ActorOf<Spec>, any>[] = [
    {
      id: "scenario",
      actor,
      presence: {},
    },
  ];
  const state = createScenarioStateStore(app, actor, sessions, Time);
  const Resources = createScenarioResources<Spec>(state);
  const ResourceClient = createScenarioClient<Spec>(state);
  let workflowId = 0;
  const workflowEngine = createWorkflowEngine(app as App<any>, {
    Resources: ResourceClient as Client<any>,
    capabilities: opts.capabilities ?? {},
    id: () => `scenario-workflow-${++workflowId}`,
    now: Time.now,
    store: createMemoryWorkflowStore(),
  });
  const Runtime: ScenarioRuntime<Spec> = {
    Expect: createExpect(),
    Platform: (app.def.platforms ?? {}) as ScenarioRuntime<Spec>["Platform"],
    Resources,
    Workflows: createWorkflowClient(
      app as App<any>,
      workflowEngine,
    ) as ScenarioRuntime<Spec>["Workflows"],
  };
  const tools: ScenarioTools<Spec> = {
    Actor: { current: actor },
    Capabilities: createScenarioCapabilities(opts.capabilities),
    Scenario: createScenarioNarrator(steps),
    Sessions: createScenarioSessions(sessions, actor, steps),
    Time,
    Web: createScenarioWeb(app, Runtime.Expect, steps),
    Runtime,
  };
  const vocabularyCtx: VocabularyCtx<Spec> = {
    ...tools,
    ...Runtime,
  };
  const vocabulary: Record<string, unknown> = {};

  for (const [sliceName, slice] of Object.entries(app.slices)) {
    mergeSliceVocabulary(vocabulary, sliceName, slice, vocabularyCtx);
  }

  mergeVocabulary(
    vocabulary,
    app.def.vocabulary?.({
      ...vocabularyCtx,
      ...vocabulary,
    } as any) as Record<string, unknown> | undefined,
    "app vocabulary",
  );

  return {
    ...tools,
    ...vocabulary,
  } as ScenarioCtx<Spec>;
}

function mergeSliceVocabulary(
  target: Record<string, unknown>,
  path: string,
  slice: App<any>["slices"][string],
  vocabularyCtx: VocabularyCtx<any>,
) {
  for (const [name, dependency] of Object.entries(slice.def.use ?? {}) as Array<
    [string, App<any>["slices"][string]]
  >) {
    mergeSliceVocabulary(target, `${path}.${name}`, dependency, vocabularyCtx);
  }

  const vocabularyInput = slice.def.vocabulary as ((ctx: any) => unknown) | undefined;
  const value = vocabularyInput?.({
    ...vocabularyCtx,
    ...target,
  });
  mergeVocabulary(target, value as Record<string, unknown> | undefined, `slice "${path}"`);
}

function mergeVocabulary(
  target: Record<string, unknown>,
  source: Record<string, unknown> | undefined,
  owner: string,
) {
  if (!source) return;
  for (const [name, value] of Object.entries(source)) {
    if (name in target) {
      throw new Error(`Duplicate scenario vocabulary "${name}" while composing ${owner}`);
    }
    target[name] = value;
  }
}

function createScenarioNarrator(steps: string[]): ScenarioNarrator {
  return {
    given(text) {
      steps.push(`Given ${text}`);
    },
    when(text) {
      steps.push(`When ${text}`);
    },
    then(text) {
      steps.push(`Then ${text}`);
    },
    note(text) {
      steps.push(`And ${text}`);
    },
  };
}

function createScenarioClock(seed: number | (() => number) | undefined): ScenarioClock {
  let current = typeof seed === "function" ? seed() : (seed ?? Date.now());

  return {
    now() {
      return current;
    },
    freeze(at) {
      current = at instanceof Date ? at.getTime() : at;
    },
    advance(ms) {
      current += ms;
    },
  };
}

function createScenarioSessions<Spec extends AppSpec>(
  sessions: SessionData<ActorOf<Spec>, any>[],
  actor: ActorOf<Spec>,
  steps: string[],
): ScenarioSessions<Spec> {
  return {
    current() {
      return structuredClone(sessions);
    },
    join(nextActor = actor, presence = {}) {
      const session = {
        id: `scenario-session-${sessions.length + 1}`,
        actor: nextActor,
        presence,
      };
      sessions.push(session);
      steps.push(`Given actor ${JSON.stringify(nextActor.id)} has joined the scenario`);
      return structuredClone(session);
    },
    leave(sessionId) {
      const index = sessions.findIndex((session) => session.id === sessionId);
      if (index >= 0) sessions.splice(index, 1);
      steps.push(`When session ${JSON.stringify(sessionId)} leaves the scenario`);
    },
  };
}

function createScenarioCapabilities<Spec extends AppSpec>(
  capabilities: Partial<AppCapabilities<Spec>> = {},
): ScenarioCapabilities<Spec> {
  return {
    current: capabilities,
    use(name) {
      const capability = (capabilities as Record<string, unknown>)[name];
      if (capability === undefined) {
        throw new Error(`Scenario capability "${name}" is not available`);
      }
      return capability as never;
    },
  };
}

function createScenarioWeb<Spec extends AppSpec>(
  app: App<Spec>,
  Expect: ExpectApi,
  steps: string[],
): ScenarioWeb<Spec> {
  return {
    route(name: string) {
      const route = (app.def.routes as Record<string, { path: string }> | undefined)?.[name];
      return {
        path: route?.path,
        shouldExist() {
          steps.push(`Then Web route ${JSON.stringify(name)} exists`);
          Expect(route).toExist();
        },
        shouldHavePath(path: string) {
          steps.push(`Then Web route ${JSON.stringify(name)} has path ${JSON.stringify(path)}`);
          Expect(route?.path).toBe(path);
        },
      };
    },
  } as ScenarioWeb<Spec>;
}

function createExpect(): ExpectApi {
  return <T>(actual: T) => ({
    toBe(expected: T) {
      if (!Object.is(actual, expected)) {
        throw new Error(
          `Expected ${formatValue(actual)} to be identical to ${formatValue(expected)}`,
        );
      }
    },
    toEqual(expected: T) {
      if (!isDeepStrictEqual(actual, expected)) {
        throw new Error(
          `Expected ${formatValue(actual)} to deeply equal ${formatValue(expected)}`,
        );
      }
    },
    toSatisfy(assertion: (actual: T) => void) {
      assertion(actual);
    },
    toExist() {
      if (actual === null || actual === undefined) {
        throw new Error("Expected value to exist");
      }
    },
  });
}

function formatValue(value: unknown): string {
  return JSON.stringify(value);
}
