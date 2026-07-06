# Application Framework Architecture

## Overview

This repository is a TypeScript-first framework for defining a local-first application as one
product file. The product file owns the app definition, reusable slices, resources, runtimes,
runtime services, local environment capabilities, reusable scenario vocabulary, and executable
scenarios.

The framework layer supplies the runtime pieces around that definition:

- Event-sourced resources with typed state, events, queries, and commands
- WebSocket sync with reconnect, command acknowledgements, and local persistence
- A small UI primitive runtime for custom JSX
- Runtime services with explicit start/stop lifecycle and typed capability requirements
- Colocated scenarios that run from the app definition
- A CLI that generates web, server, and worker entrypoints from the app file

## File Organization

```text
src/
  app.tsx         Canonical app: slices, resources, runtimes, services, UI, vocabulary, scenarios

src/framework/
  core/           Definition language: defineApp, defineSlice, manifests, scenarios, type tests
  runtime/        Runtime orchestration: dev/build runner, services, workflows, Web renderer
  sync/           Client/server sync runtime, wire protocol, and sync behavior tests
  ui/             UI primitives, JSX runtime, component state, and UI tests
  storage/        Local development backend and storage tests
  testing/        Shared test fakes, fixtures, and test helpers

docs/
  vision.md                   Product-language vision and simplification principles
```

Generated entrypoints live under `dist/app/` and are not checked in. Local runtime state lives
under `.runtime/` by default and is also ignored.

## Test Boundaries

Tests live beside the framework code they protect. Product behavior belongs in app or slice
scenarios, not in a second parallel fixture.

Framework tests stay under the matching framework area. `framework/testing/` contains only shared
test runtime pieces: fake DOM for renderer tests, fake WebSocket for deterministic client protocol
tests, memory storage for fast sync tests, and small polling/temp helpers. These are test doubles,
not production code.

## Canonical App Shape

An application is authored as one TypeScript file:

```typescript
export const app = defineApp<AppSpec>({
  use: {
    Chat: chatSlice,
    Activity: activitySlice,
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view({ Chat }) {
            return <Chat.Thread sessionId="default" />;
          },
        },
      },
    },
  },
  scenarios: {
    appLoads({ Chat, Web }) {
      Web.route("Home").shouldHavePath("/");
      const thread = Chat.emptyThread("default");
      thread.userSends("Welcome");
      thread.shouldContainUserMessage("Welcome");
    },
  },
});
```

Slices are reusable product units. A slice can define resources, compose other slices, expose
platform UI components, declare runtime services, publish vocabulary, and own scenarios. Apps
compose slices with uppercase `use` namespaces and connect them through typed routes, commands,
services, and product vocabulary.

When the app spec declares `Use`, resource clients, scenario vocabulary, capabilities, and direct
Web component namespaces are inherited from those slice types. The app does not need to duplicate
the same surface in separate `Resources`, `Vocabulary`, `Capabilities`, or `Components` sections.
`Components` is intentionally not a product-language section; reusable UI belongs under slice `UI`.
Scenario names are authored directly in `scenarios`; service, resource, UI, composition, and
vocabulary surfaces start in the generic type so implementation cannot drift away from the product
surface.

Slice `UI.Web` entries declare component props, not component function types. Slice `Services`
entries declare service slots, usually with the runtime they start in. `defineSlice` turns both into typed
implementation contexts. A reusable slice stays scoped to the surface it declares. When one slice
needs another slice's component surface or vocabulary, it declares that relationship in its `Use`
type and composes the dependency in its own `use` implementation. The app can use only the parent
slice unless it also wants direct access to the dependency's UI namespace.

The Web UI runtime exposes a canonical primitive set rather than raw DOM authoring: layout
(`AppShell`, `RouteView`, `Stack`, `Grid`, `View`), content (`Text`, `Heading`, `List`, `Table`,
`Media`, `Canvas`), actions (`Button`, `Link`, `Menu`, `Dialog`), form state (`Field`, `Form`,
`Select`, `Checkbox`, `Radio`, `Switch`, `Slider`), and status patterns (`Tabs`, `Toast`,
`Status`, `Progress`, `Skeleton`, `Show`, `Slot`). Interactive controls are backed by typed
`Model<T>` state so product UI stays declarative while the Web renderer maps that intent to native
elements, roles, labels, focus handoff, keyboard navigation, validation attributes, and error text.
Semantic tokens cover color, spacing, radius, typography, density, and motion, then compile to Web
CSS variables at render time.
Lists support a typed paging window for large collections without committing product code to a
specific Web virtualizer.
SSR/prerendering is a renderer target for the same `UINode` tree, not a separate product API.
The current implementation ships a client DOM renderer for development. A future server renderer
can evaluate route views against explicit resource snapshots and the same typed route/query context;
capabilities, services, workflows, and ambient effects stay outside render.

Resources, vocabulary, and capabilities can be declared by the slice that owns or needs them. A
composed app inherits that surface from its slices, so app-level services, scenarios, routes, and
local environments can use it without restating it at the app root. Runtime names are declared under
`Runtimes`; environment capability implementations are supplied under
`environments.Local.runtimes.<Runtime>.capabilities`.
Definitions can also omit `Actor` when `{ id: string }` is enough; slices only declare a richer
actor shape when their resource logic or scenarios need those fields. Apps that omit `Actor` can
also omit `identify`; the runtime supplies a minimal token-based actor for simple local apps. Apps
that declare a richer actor shape provide `identify` so authentication remains explicit. TypeScript
also checks slice composition: a parent app or slice actor must include the actor fields required by
every slice it uses.

```typescript
type ChatSlice = {
  Resources: { chat: ChatResource };
  Capabilities: {
    Assistant: AssistantCapability;
  };
  Runtimes: {
    ServerWorker: {
      Capabilities: {
        Assistant: true;
      };
    };
  };
  Services: {
    GenerateResponse: {
      Runtime: "ServerWorker";
    };
  };
  UI: {
    Web: {
      Thread: { sessionId: string };
      Composer: { sessionId: string };
    };
  };
  Vocabulary: ChatVocabulary;
};
```

Web routes are typed from the app spec. Route params are available through `Params`, route query
keys are available through `Query`, and `Navigation.href` / `Navigation.go` /
`Navigation.replace` / `Navigation.Link` require params and query keys only for routes whose
surface declares them. Routes can also declare a typed `guard`, a typed `redirect`, and the Web
platform can provide `notFound` UI for unmatched paths.

```typescript
type ProductSurface = {
  Platforms: {
    Web: {
      routes: {
        Item: { path: "/items/:itemId"; query: { tab?: string } };
      };
    };
  };
};

platforms: {
  Web: {
    routes: {
      Item: {
        path: "/items/:itemId",
        view({ Navigation, Params, Query }) {
          return (
            <Navigation.Link route="Item" params={{ itemId: Params.itemId }} query={{ tab: Query.tab }}>
              Open
            </Navigation.Link>
          );
        },
      },
    },
  },
}
```

Each slice can expose a scenario vocabulary: a tiny typed product language built on top of
resources, expectations, actors, platform surfaces, and other runtime details. Scenario bodies use
that product language by default; low-level resources remain available behind `Runtime` for rare
extension work.

An app can also expose vocabulary that composes the vocabularies from its slices. That is the
right place for product-level words that connect vertical slices, such as an assistant conversation
that uses both chat and activity.

Cross-slice product behavior belongs in app-level `services`. Routes should render the
typed UI and navigate; they should not carry hidden business callbacks just to connect slices.

```typescript
const chatSlice = defineSlice<ChatSlice>({
  // resources, UI, and services omitted
  vocabulary({ Resources, Expect, Scenario }) {
    return {
      Chat: {
        emptyThread(sessionId = "default") {
          Scenario.given(`chat thread "${sessionId}" is empty`);
          const Thread = Resources.chat({ sessionId }, emptyChatState());

          return {
            userSends(text: string) {
              Scenario.when(`the user sends "${text}"`);
              Thread.sendMessage(text);
            },
            shouldBeGenerating() {
              Scenario.then(`chat thread "${sessionId}" starts generating`);
              Expect(Thread.status).toBe("generating");
            },
          };
        },
      },
    };
  },
  scenarios: {
    sendMessage({ Chat }) {
      const thread = Chat.emptyThread();
      thread.userSends("Hello");
      thread.shouldBeGenerating();
      thread.shouldContainUserMessage("Hello");
    },
  },
});
```

Scenario extension boundaries are explicit:

- `Scenario` records product-readable Given/When/Then narrative.
- `Web` exposes typed platform route assertions.
- `Actor`, `Sessions`, and `Time` model who is acting, presence, and deterministic time.
- `Capabilities` is the boundary for target-provided external APIs.
- `Workflows` starts typed app-level and nested slice workflows from async product vocabulary.
- `Runtime` is the escape hatch for low-level resources, workflows, expectations, and raw platform
  data.

Synchronous scenario runners reject async scenarios and report that the caller should use
`runScenarioAsync`. This prevents workflow-backed product scenarios from accidentally passing
before their durable coordination has completed.

## Core Concepts

| Concept | Meaning |
| --- | --- |
| `app` | The composed product definition created by `defineApp()` |
| `slice` | Reusable vertical slice of product behavior |
| `resource` | Horizontally scalable unit of state, events, queries, commands, presence, signals, and streams |
| `command` | Lower-camel typed mutation entrypoint that emits one or more events |
| `event` | PascalCase immutable state transition scoped to a resource instance |
| `query` | Lower-camel typed read projection of resource state |
| `presence` | Ephemeral per-session data scoped to a subscribed resource instance |
| `signal` | PascalCase transient resource message; typed, authenticated, broadcast to current subscribers, and never replayed |
| `stream` | PascalCase ordered transient channel for typed chunks, realtime collaboration, media, games, and partial generation |
| `ui` | Platform-specific component surface, currently `Web` |
| `service` | PascalCase long-running runtime unit with `start` and optional `stop` lifecycle |
| `activity` | PascalCase idempotent side-effect unit called by durable workflows |
| `workflow` | PascalCase deterministic durable coordination unit with replayable history |
| `runtime` | Named execution location such as `ServerWorker`, with declared capability access |
| `platform` | Platform-specific user-facing surface, currently `Web` |
| `environment` | Runtime mode configuration such as `Local` capability implementations |
| `vocabulary` | Reusable product words exposed by a slice for scenarios |
| `scenario` | Executable product specification colocated with the app or slice |

## Resource Model

```typescript
const chatSlice = defineSlice<ChatSlice>({
  resources: {
    chat: {
      initial: { messages: [], status: "idle" },
      events: {
        MessageSent({ state, payload }) {
          state.messages.push(payload);
          state.status = "generating";
        },
      },
      queries: {
        messages({ state }) {
          return state.messages;
        },
      },
      commands: {
        sendMessage(ctx, text) {
          if (!text.trim()) return ctx.fail("empty");
          ctx.emit.MessageSent({ id: ctx.id(), text, timestamp: ctx.now() });
        },
      },
    },
  },
});
```

Resource keys are JSON values. Each `{ resource, key }` pair has independent state, sequence,
snapshots, sync metadata, and subscriptions.

The `{ resource, key }` pair is the resource instance and the horizontal scaling boundary. The
runtime derives a canonical `scopeId(resource, key)` from a stable JSON representation, and storage,
sequencing, pubsub, snapshots, subscriptions, command idempotency, presence, signals, and streams
all use that scope. A distributed runtime may hash or route this scope id as a shard key, but the
product surface does not ask authors to duplicate that routing detail.

The local sync backend is deliberately plain: file or memory storage, in-process pubsub, and
an in-memory sequencer. The consistency contract is per resource scope: commands commit in total
order inside that scope, pubsub accelerates live fanout, and storage remains the replay/recovery
source.

The sync server also exposes runtime observability independent of the product authoring surface.
`serve()` returns `health()` and `observability()` snapshots, and the same data is available through
`/health`, `/metrics`, and `/observability` HTTP endpoints. Current metrics cover connected
sessions, active subscriptions, known resource scopes, sync requests, command success/failure,
command deduplication, command latency, committed events, pubsub fanout, signals, streams,
reconnects, snapshots, and storage errors. Structured log entries include the server generation,
resource scope, actor id, command id, latency, and error details where relevant.

Durable state changes must go through lower-camel `commands` and PascalCase `events`. Events are
stored, sequenced per resource instance, snapshotted, replayed, and used for recovery.

Event ordering is total only inside one resource instance. There is no implied global order across
resources. Cross-resource coordination must be modeled explicitly by services now, and by durable
workflows once that layer exists.

Commands carry a client-generated `commandId`. The server deduplicates command ids within the
resource instance, commits emitted events atomically as one batch, and returns a `commandAck` receipt.
The client persists pending commands, resends them after reconnect, resolves receipts on ack,
times out receipts that never return, and applies ack events locally without waiting for replay.

Snapshots carry app version, resource sequence, and server generation. A client with a stale cursor
or generation mismatch resynchronizes from a snapshot. Restoring older snapshots or events walks the
declared app version chain, so migrations stay resource-scoped and deterministic.

Resources can also carry type-level `Sync` and `Access` hints. These hints are intentionally small
and semantic: they tell the compiler, manifest generator, shell, and future runtime planner what the
product needs without turning every resource into a bag of host-runtime knobs.

`Sync.Topology` describes where replicas may exist: `localOnly`, `clientServer`, `peerToPeer`,
`sameDevice`, or `edgeMesh`. `Sync.Authority` describes who is allowed to decide the final ordered
state: `client`, `server`, or `shared`. `Sync.Consistency` describes what readers should expect:
`strong`, `eventual`, or `conflictTolerant`. `Sync.Latency` describes the interaction envelope:
`realtime`, `interactive`, or `background`.

This vocabulary is enough to describe the important runtime families without asking authors to
spell out implementation details. For example, a local draft can be `localOnly` + `client`, a normal
local-first collaboration resource can be `clientServer` + `server` + `interactive`, and a game or
MMO match can combine `clientServer` or `edgeMesh` + `server` + `realtime` with durable match facts,
ephemeral signals, and high-frequency streams for player input or interpolation hints.

`Access` describes where authorization decisions come from for `Read`, `Command`, `Signal`, and
`Stream`: `public`, `actor`, or `capability`. It does not define roles, permissions, tenants, or an
auth provider. Those remain application/runtime concerns. The hint exists so generated manifests,
runtime shells, tests, and future compiler passes can preserve the authorization boundary without
hard-coding a particular auth model.

The sync server has two provider-neutral authorization boundaries. Actor identity is resolved by
`app.def.identify({ token })`; an invalid actor closes the WebSocket with an unauthorized code
before any resource operation can run. Resource authorization is supplied to `serve()` as an
optional `authorize` function. The hook receives the actor, session, operation (`read`, `command`,
`signal`, or `stream`), resource name, resource key, and operation name. A denied command returns a
`commandAck` with `ok: false` and does not call the command handler or append events. Denied reads,
signals, and streams are ignored and recorded as authorization denials. This keeps auth provider
logic in runtime infrastructure while product code remains type-first and provider-agnostic.
Because runtime infrastructure can fail or deny a command even when the product command has no
domain error, command receipts include framework-level errors: `forbidden`, `internal_error`, and
`timeout`, plus any product-declared command errors.

Ephemeral communication is deliberately separate. A resource may declare PascalCase `Signals` and
provide matching `signals` handlers. The generated client scope exposes a verb-first API:

```typescript
const doc = client.doc({ docId: "draft" });

doc.on.CursorMoved(({ payload, actor }) => {
  console.log(actor.id, payload.line, payload.col);
});

doc.send.CursorMoved({ line: 12, col: 4 });
```

Signals are authenticated by the sync server, scoped to the resource instance, and broadcast only to
currently subscribed clients. They do not allocate resource sequence numbers, do not advance cursors,
do not persist to server storage or client snapshots, are not queued while disconnected, and are not
replayed to late subscribers. The server invokes the resource signal handler against a cloned state
view, so signals cannot silently become durable state mutations.

Streams cover transient data that has lifecycle and ordering but is still not a durable fact. A
resource may declare PascalCase `Streams` with typed `Open`, required `Chunk`, and optional `Close`
payloads. The generated client scope exposes `open.StreamName(...)` and `watch.StreamName(...)`:

```typescript
const trail = doc.open.CursorTrail({ color: "gold" });

doc.watch.CursorTrail((event) => {
  if (event.kind === "chunk") {
    console.log(event.seq, event.payload.line, event.payload.col);
  }
});

trail?.push({ line: 12, col: 4 });
trail?.close({ reason: "done" });
```

Stream events are authenticated, scoped to the resource instance, delivered in lifecycle order to
currently subscribed clients, and cancellable with `trail.cancel(reason)`. A stream is not queued
while disconnected: `open.StreamName(...)` returns `null` when the transport cannot accept a new
stream, and `push`, `close`, and `cancel` return `false` if the handle can no longer send. This is
the current backpressure signal. Streams have no replay window in the current runtime, do not
allocate durable sequence numbers, do not advance resource cursors, do not persist to server storage
or client snapshots, and are not replayed to late subscribers. The server invokes optional stream
lifecycle handlers against cloned state views.

Presence is also resource-scoped. Connection-level `session` messages tell the client who is
connected, while resource-level `presence` / `presenceLeft` messages tell a resource query who is
currently present in that specific `{ resource, key }` scope. A `synced` response includes the
current scoped presence list for the subscribed resource instance. Presence updates are produced by
commands through `ctx.setPresence(...)`, but they do not create durable events, do not advance the
resource cursor, do not persist to snapshots, and are cleared when the session leaves the scope or
the client disconnects. A presence update in one resource key is never visible through another key's
queries.

## Runtimes And Services

Runtimes name where service code executes. Capabilities are host-provided powers available only in
the runtimes that declare them. This keeps platform/native APIs explicit without smuggling them into
the product logic as globals.

```typescript
const chatSlice = defineSlice<ChatSlice>({
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Assistant: true,
      },
    },
  },
  services: {
    GenerateResponse: {
      runtime: "ServerWorker",
      start({ Resources, Workflows }) {
        // subscribe to resources, emit commands,
        // or start durable workflows when coordination must survive restart
        return () => {
          // optional stop cleanup
        };
      },
    },
  },
});
```

## Durable Workflows And Activities

Services are lifecycle processes. They start in a runtime, subscribe to resources, call external
systems, and stop when the runtime stops. They are not replayed and should not be used when the
product needs Temporal-grade durability.

Durable execution uses two separate names:

- `workflows`: deterministic coordination logic. Workflows orchestrate resource commands, timers,
  child workflows, workflow signals, workflow queries, and activities through an explicit workflow
  context.
- `activities`: idempotent side-effect logic. Activities receive runtime capabilities, resource
  clients, idempotency keys, attempt numbers, retry/timeout policy, heartbeat support, and
  cancellation boundaries.

The current implementation exposes `Activities` and `Workflows` as type-first product sections,
composes them through slices, emits them in the manifest, and includes a local workflow engine in
`framework/runtime/workflows` for tests and development. That engine records workflow starts, activity
schedules/completions/failures, activity attempt failures, activity heartbeats, timers, workflow
version markers, and workflow completion/failure/cancellation in memory or on disk. It
can resume incomplete runs from recorded activity and timer history, replay recorded workflow
version markers after code changes, retry failed activity attempts according to the local retry
policy, enforce start-to-close activity timeouts, enforce heartbeat liveness, cancel workflows and
in-flight activities through `AbortSignal`, and short-circuit completed runs without re-running side
effects. Activity cancellation is recorded separately from activity failure, and workflow
cancellation is recorded separately from workflow failure. It also installs local determinism guards
while workflow code runs: ambient
`Date.now()`, `Math.random()`, `crypto.randomUUID()`, `fetch()`, `setTimeout()`, and
`setInterval()` fail with a workflow determinism error. Activity execution and workflow-engine
history machinery run outside that guarded workflow context, because activities are the explicit
side-effect boundary.

Generated workers now create a local file-backed workflow engine, build a typed workflow
caller surface from the composed app definition, and pass it to runtime services as `Workflows`.
App-level services receive the app workflow surface. Slice-owned services receive a scoped workflow
surface where workflows from the same slice are available by their local names, while the composed
namespaces remain available for cross-slice calls. That lets lifecycle services trigger durable
app-level or nested slice workflows without restating workflow names, inputs, or outputs in the
service definition.

Workflow code can call `Workflow.version("change-name", currentVersion)` before a branch whose
behavior may change. New runs record the current version. Replayed runs return the recorded version,
so in-flight histories keep taking the same branch after code changes.

This is not a Temporal-grade scheduler. The local engine exists so product workflows can be typed,
tested, replayed, and used by the development worker without introducing another service.

Workflow determinism means workflow code must not use ambient time, randomness, host capabilities,
network, storage, or non-deterministic iteration directly. Time comes from workflow timers, random
or external work goes through activities, and any durable progress is represented in workflow
history.

Workflow history is the durable state of execution: workflow started, activity scheduled, activity
completed or failed, timer scheduled/fired, workflow signal received, child workflow started,
version marker recorded, and workflow completed or failed. Replaying that history must reproduce
the same decisions. Versioning and migration for running workflows must use explicit version markers
instead of changing old history semantics invisibly.

Scheduling is a workflow concern, not a service concern. A workflow can be started immediately,
delayed, cron-scheduled, resource-triggered, signal-triggered, or externally triggered. Resource
interaction happens through resource commands and queries; direct durable state mutation stays
inside resources.

Testing must run workflows and activities locally without third-party services. Product vocabulary
can call the typed `Workflows` surface from `runScenarioAsync`, activity capability implementations
are injectable test doubles, workflow time is controlled, and histories are inspectable.
Development hot reload can restart TypeScript workers. Workflow histories must remain compatible
with code changes through explicit version markers. Observability should expose workflow id, run id,
activity attempts, timers, heartbeats, cancellation, and replay failures.

Service names are typed from the app or slice type, and capabilities are typed from the declaring
slice or composed app. `requires` is checked against the runtime capability set, so a service cannot
ask for a native/server API that is not available where it runs.

Services are lifecycle units, not Temporal-style durable workflows. Today they can be restarted by
the generated worker and can rely on resource command idempotency and event storage for correctness.
Durable execution uses the separate `workflows`/`activities` layer with deterministic replay and
explicit idempotent side effects, rather than overloading service startup.

## Development

```bash
bun run start
```

That single command generates temporary web/server/worker entrypoints under `dist/app/`, starts the
server and worker, and serves the Web platform at `http://127.0.0.1:5174`.

For a production-style Web artifact build without adding another package script, run:

```bash
bun run src/framework/runtime/start.ts build
```

This regenerates the manifest and temporary entrypoints, then bundles the Web entrypoint with Bun
into `dist/app/web/`. The generated Web entrypoint stays minimal: it imports the app and calls
`renderWebApp`.

Browser compatibility currently targets modern evergreen browsers with native ES modules,
WebSocket, DOM, and `URLSearchParams`.

## Runtime Model

The app definition is shared by the generated deployables:

1. The generated server imports the app, serves the WebSocket protocol, and persists resource
   state through the configured sync backend.
2. The generated worker imports the app, connects as a client, loads
   `environments.Local.runtimes.ServerWorker.capabilities`, creates a local persistent workflow
   engine/client, and starts the composed services for that runtime.
3. The generated web entrypoint imports the app, connects as a client, wraps direct slice `ui.Web`
   components for routes, wraps nested slice components for their parent slices, and renders the
   selected route with the UI runtime.

The checked-in product surface remains the TypeScript app file; generated deployable files are build
artifacts.

## Storage

Server storage is per resource scope:

```typescript
interface ServerStorage {
  loadSnapshot(key: string): Snapshot | null;
  saveSnapshot(key: string, snapshot: Snapshot): void;
  appendEvents(key: string, events: unknown[]): void;
  getEvents(key: string): unknown[];
  clearEvents(key: string): void;
}
```

Client storage is a single local snapshot of resource scopes and cursors.

| Tier              | Client    | Server |
| ----------------- | --------- | ------ |
| Generated dev app | Local     | Local  |
| Tests             | Memory    | Memory |

## Verification

The repository keeps verification commands direct rather than wrapping them in package scripts:

```bash
bunx tsc --noEmit
bun test
```

In-process scenarios are executable product specifications. Browser smoke remains a platform
verification boundary: the generated Web/server/worker stack is started with `bun run start`, then
an agent browser verifies the real page, resource sync, worker service, durable workflow handoff,
restart recovery, and rendered UI together.
