import type { App, AppSpec } from "framework/core";
import type {
  ClientMessage,
  CommittedEvent,
  JsonValue,
  ServerMessage,
  ServerMessages,
  SessionData,
  Snapshot,
  TransientSignal,
  TransientStreamEvent,
} from "framework/sync/protocol";
import { scopeId, validateClientMessage } from "framework/sync/protocol";
import type { SyncBackend } from "framework/storage/types";
import { createLocalBackend } from "framework/storage/local";

const SNAPSHOT_INTERVAL = 5000;
const DELTA_THRESHOLD = 200;
const PING_INTERVAL_MS = 30000;
const SHUTDOWN_DRAIN_MS = 25;
export const SERVER_SHUTDOWN_CLOSE_CODE = 4000;
export const SERVER_SHUTDOWN_REASON = "server_shutdown";

export type ServeOpts = {
  port?: number;
  backend?: SyncBackend;
  routes?: Record<string, any>;
  snapshotIntervalMs?: number;
  observability?: ServerObservabilitySink;
  authorize?: ServerAuthorize;
};

export type ServerHandle = {
  url: URL;
  stop: (options?: ServerShutdownOptions) => ServerObservabilitySnapshot;
  health: () => ServerHealth;
  observability: () => ServerObservabilitySnapshot;
};

export type ServerShutdownOptions = {
  closeCode?: number;
  reason?: string;
  closeActiveConnections?: boolean;
  flush?: boolean;
};

export type ServerLogLevel = "info" | "warn" | "error";

export type ServerLogEntry = {
  at: number;
  level: ServerLogLevel;
  event: string;
  generation: string;
  actorId?: string;
  commandId?: string;
  resource?: string;
  scopeId?: string;
  streamId?: string;
  latencyMs?: number;
  error?: string;
  data?: unknown;
};

export type ServerHealth = {
  status: "ok" | "degraded";
  generation: string;
  uptimeMs: number;
  connectedSessions: number;
  storageErrors: number;
};

export type ServerMetrics = {
  startedAt: number;
  uptimeMs: number;
  connectedSessions: number;
  activeSubscriptions: number;
  knownResourceScopes: number;
  sessionsStarted: number;
  reconnects: number;
  syncRequests: number;
  commandsSucceeded: number;
  commandsFailed: number;
  commandsDeduplicated: number;
  authorizationsDenied: number;
  eventsCommitted: number;
  pubsubEventsAccepted: number;
  signalsReceived: number;
  streamEventsReceived: number;
  snapshotWrites: number;
  snapshotFailures: number;
  gracefulShutdowns: number;
  forcedShutdowns: number;
  storageErrors: number;
  workflowLag: number;
  commandLatencyMs: {
    count: number;
    total: number;
    average: number;
    max: number;
  };
};

export type ServerObservabilitySnapshot = {
  health: ServerHealth;
  metrics: ServerMetrics;
  logs: ServerLogEntry[];
};

export type ServerObservabilitySink = {
  log?: (entry: ServerLogEntry) => void;
  maxLogs?: number;
};

export type ServerResourceOperation = "read" | "command" | "signal" | "stream";

export type ServerAuthorizeArgs = {
  operation: ServerResourceOperation;
  actor: unknown;
  session: SessionData<any>;
  resource: string;
  key: JsonValue;
  name?: string;
  commandId?: string;
};

export type ServerAuthorizationDecision =
  | boolean
  | {
      ok: boolean;
      error?: string;
      data?: unknown;
    };

export type ServerAuthorize = (args: ServerAuthorizeArgs) => ServerAuthorizationDecision;

type AppWebSocketData = {
  app: true;
};

export function computeSync(
  resource: string,
  key: JsonValue,
  cursor: number,
  backend: SyncBackend,
  eventBuffers: Map<string, unknown[]>,
  states: Map<string, any>,
  instanceSeqs: Map<string, number>,
  app: App<any>,
  generation: string,
): { snapshot?: Snapshot; events?: unknown[]; cursor: number } {
  const id = scopeId(resource, key);
  const buf = (eventBuffers.get(id) as CommittedEvent[]) ?? [];
  const currentSeq = instanceSeqs.get(id) ?? 0;
  const minBufSeq = buf[0]?.seq ?? 0;

  const firstAfterCursor = (buf as CommittedEvent[]).find((e) => e.seq > cursor);
  const hasGapAfterCursor = firstAfterCursor !== undefined && firstAfterCursor.seq > cursor + 1;

  const needsSnapshot =
    cursor === 0 ||
    cursor < minBufSeq ||
    (buf.length === 0 && cursor !== currentSeq) ||
    hasGapAfterCursor;

  if (needsSnapshot) {
    if (states.has(id)) {
      const state = states.get(id);
      return {
        snapshot: { ...app.snapshot(state, currentSeq), generation },
        cursor: currentSeq,
      };
    }
    const snap = backend.storage.loadSnapshot(id);
    if (snap) {
      const state = app.restore(resource, snap);
      return {
        snapshot: { ...app.snapshot(state, snap.seq), generation },
        cursor: snap.seq,
      };
    }
    const freshState = app.createState(resource);
    states.set(id, freshState);
    instanceSeqs.set(id, 0);
    return {
      snapshot: { ...app.snapshot(freshState, 0), generation },
      cursor: 0,
    };
  }

  const events = buf.filter((e) => e.seq > cursor);
  if (events.length > 0) {
    return { events, cursor: events[events.length - 1]!.seq };
  }
  return { cursor: currentSeq };
}

export function serve<Spec extends AppSpec>(app: App<Spec>, opts: ServeOpts = {}): ServerHandle {
  const port = opts.port ?? 3000;
  const snapshotIntervalMs = opts.snapshotIntervalMs ?? SNAPSHOT_INTERVAL;
  const backend = opts.backend ?? createLocalBackend(".runtime/server");
  const serverGeneration = crypto.randomUUID();
  const startedAt = Date.now();
  const maxLogs = opts.observability?.maxLogs ?? 500;
  const logs: ServerLogEntry[] = [];
  const seenActorIds = new Set<string>();
  const metrics = {
    sessionsStarted: 0,
    reconnects: 0,
    syncRequests: 0,
    commandsSucceeded: 0,
    commandsFailed: 0,
    commandsDeduplicated: 0,
    authorizationsDenied: 0,
    eventsCommitted: 0,
    pubsubEventsAccepted: 0,
    signalsReceived: 0,
    streamEventsReceived: 0,
    snapshotWrites: 0,
    snapshotFailures: 0,
    gracefulShutdowns: 0,
    forcedShutdowns: 0,
    storageErrors: 0,
    commandLatencyTotalMs: 0,
    commandLatencyMaxMs: 0,
    commandLatencyCount: 0,
  };

  const dirtyScopes = new Set<string>();
  const failedSnapshotScopes = new Set<string>();
  const needsCompaction = new Set<string>();
  const eventBuffers = new Map<string, unknown[]>();
  const instanceSeqs = new Map<string, number>();
  const wsClients = new Map<any, SessionData<any>>();
  const states = new Map<string, any>();
  const subscribers = new Map<string, Set<any>>();
  const pubsubUnsubscribers = new Map<string, () => void>();
  const scopeKeys = new Map<string, { resource: string; key: JsonValue }>();
  const processedCommandIds = new Map<string, Set<string>>();
  const scopePresence = new Map<string, Map<string, any>>();
  let stopped = false;

  function observeLatency(started: number) {
    const latency = Date.now() - started;
    metrics.commandLatencyCount++;
    metrics.commandLatencyTotalMs += latency;
    metrics.commandLatencyMaxMs = Math.max(metrics.commandLatencyMaxMs, latency);
    return latency;
  }

  function record(level: ServerLogLevel, event: string, fields: Partial<ServerLogEntry> = {}) {
    const entry: ServerLogEntry = {
      at: Date.now(),
      level,
      event,
      generation: serverGeneration,
      ...fields,
    };
    logs.push(entry);
    if (logs.length > maxLogs) logs.shift();
    opts.observability?.log?.(entry);
  }

  function activeSubscriptionCount() {
    let count = 0;
    for (const set of subscribers.values()) count += set.size;
    return count;
  }

  function health(): ServerHealth {
    return {
      status: metrics.storageErrors > 0 || failedSnapshotScopes.size > 0 ? "degraded" : "ok",
      generation: serverGeneration,
      uptimeMs: Date.now() - startedAt,
      connectedSessions: wsClients.size,
      storageErrors: metrics.storageErrors,
    };
  }

  function observability(): ServerObservabilitySnapshot {
    const uptimeMs = Date.now() - startedAt;
    return {
      health: health(),
      metrics: {
        startedAt,
        uptimeMs,
        connectedSessions: wsClients.size,
        activeSubscriptions: activeSubscriptionCount(),
        knownResourceScopes: scopeKeys.size,
        sessionsStarted: metrics.sessionsStarted,
        reconnects: metrics.reconnects,
        syncRequests: metrics.syncRequests,
        commandsSucceeded: metrics.commandsSucceeded,
        commandsFailed: metrics.commandsFailed,
        commandsDeduplicated: metrics.commandsDeduplicated,
        authorizationsDenied: metrics.authorizationsDenied,
        eventsCommitted: metrics.eventsCommitted,
        pubsubEventsAccepted: metrics.pubsubEventsAccepted,
        signalsReceived: metrics.signalsReceived,
        streamEventsReceived: metrics.streamEventsReceived,
        snapshotWrites: metrics.snapshotWrites,
        snapshotFailures: metrics.snapshotFailures,
        gracefulShutdowns: metrics.gracefulShutdowns,
        forcedShutdowns: metrics.forcedShutdowns,
        storageErrors: metrics.storageErrors,
        workflowLag: 0,
        commandLatencyMs: {
          count: metrics.commandLatencyCount,
          total: metrics.commandLatencyTotalMs,
          average:
            metrics.commandLatencyCount === 0
              ? 0
              : metrics.commandLatencyTotalMs / metrics.commandLatencyCount,
          max: metrics.commandLatencyMaxMs,
        },
      },
      logs: [...logs],
    };
  }

  function authorize(args: ServerAuthorizeArgs): {
    ok: boolean;
    error?: string;
    data?: unknown;
  } {
    let decision: ServerAuthorizationDecision = true;
    try {
      decision = opts.authorize?.(args) ?? true;
    } catch (error) {
      decision = {
        ok: false,
        error: "forbidden",
        data: { message: error instanceof Error ? error.message : String(error) },
      };
    }

    const normalized =
      typeof decision === "boolean"
        ? { ok: decision, error: decision ? undefined : "forbidden" }
        : { ok: decision.ok, error: decision.error, data: decision.data };

    if (!normalized.ok) {
      metrics.authorizationsDenied++;
      record("warn", "auth.denied", {
        actorId: String((args.actor as { id?: unknown } | null)?.id ?? ""),
        commandId: args.commandId,
        resource: args.resource,
        scopeId: scopeId(args.resource, args.key),
        error: normalized.error ?? "forbidden",
        data: { operation: args.operation, name: args.name, data: normalized.data },
      });
    }

    return normalized;
  }

  function getEventBuffer(key: string): unknown[] {
    let buf = eventBuffers.get(key);
    if (!buf) {
      buf = [];
      eventBuffers.set(key, buf);
    }
    return buf;
  }

  function loadScope(id: string, resource: string): any {
    if (states.has(id)) return states.get(id);

    let s: any;
    const snap = backend.storage.loadSnapshot(id);
    if (snap) {
      s = app.restore(resource, snap);
      instanceSeqs.set(id, snap.seq);
    } else {
      s = app.createState(resource);
      instanceSeqs.set(id, 0);
      try {
        backend.storage.clearCommandIds(id);
      } catch (error) {
        metrics.storageErrors++;
        record("warn", "storage.commandIds.clearFailed", {
          scopeId: id,
          resource,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    states.set(id, s);

    const snapshotSeq = snap ? snap.seq : 0;
    const snapshotVersion = snap?.version ?? app.def.version;
    const events = backend.storage.getEvents(id);
    let prevSeq = snapshotSeq;
    for (const ev of events) {
      const e = ev as any;
      if (e.seq <= prevSeq) continue;
      if (e.seq > prevSeq + 1) break;
      app.applyEvent(
        resource,
        s,
        {
          id: e.id ?? "",
          seq: e.seq ?? 0,
          at: e.at ?? 0,
          actor: e.actor,
          name: e.name,
          payload: e.payload,
        },
        snapshotVersion,
      );
      prevSeq = e.seq;
      const cur = instanceSeqs.get(id) ?? 0;
      if (e.seq > cur) instanceSeqs.set(id, e.seq);
      const buf = getEventBuffer(id);
      buf.push(e);
    }

    const storedCids = backend.storage.getCommandIds(id);
    if (storedCids.size > 0) {
      let scopeCommands = processedCommandIds.get(id);
      if (!scopeCommands) {
        scopeCommands = new Set();
        processedCommandIds.set(id, scopeCommands);
      }
      for (const cid of storedCids) {
        scopeCommands.add(cid);
      }
    }
    return s;
  }

  function subscribe(
    ws: any,
    resource: string,
    key: JsonValue,
    session?: SessionData<any>,
  ) {
    const id = scopeId(resource, key);
    scopeKeys.set(id, { resource, key });
    let set = subscribers.get(id);
    if (!set) {
      set = new Set();
      subscribers.set(id, set);
      // Subscribe once per known scope so shared backends can fan out committed events.
      const unsubscribe = backend.pubsub.subscribe(id, (msg) => {
        const events = msg as CommittedEvent[];
        if (!Array.isArray(events)) return;
        let s = states.get(id);
        if (!s) {
          s = app.createState(resource);
          states.set(id, s);
        }
        const accepted: CommittedEvent[] = [];
        for (const ev of events) {
          const current = instanceSeqs.get(id) ?? 0;
          if (ev.seq <= current) continue;
          app.applyEvent(resource, s, {
            id: ev.id,
            seq: ev.seq,
            at: ev.at,
            actor: ev.actor as any,
            name: ev.name,
            payload: ev.payload,
          });
          if (ev.seq > current) instanceSeqs.set(id, ev.seq);
          accepted.push(ev);
        }
        const buf = getEventBuffer(id);
        for (const ev of accepted) {
          const exists = buf.some((e: any) => e.seq === ev.seq);
          if (!exists) buf.push(ev);
        }
        metrics.pubsubEventsAccepted += accepted.length;
        if (accepted.length > 0) {
          record("info", "pubsub.eventsAccepted", {
            scopeId: id,
            resource,
            data: { count: accepted.length },
          });
        }
        for (const ev of accepted) {
          broadcastToSubscribers(id, {
            type: "event",
            event: ev,
            resource,
            key,
          });
        }
      });
      pubsubUnsubscribers.set(id, unsubscribe);
    }
    const alreadySubscribed = set.has(ws);
    set.add(ws);
    if (!alreadySubscribed && session) {
      record("info", "resource.subscribed", {
        actorId: String(session.actor?.id ?? ""),
        resource,
        scopeId: id,
      });
      broadcastToSubscribers(id, {
        type: "presence",
        resource,
        key,
        session: scopedSession(id, session),
      });
    }
  }

  function scopedSession(id: string, session: SessionData<any>) {
    const presence = scopePresence.get(id)?.get(session.id) ?? {};
    return {
      ...session,
      presence,
    };
  }

  function scopeSessions(id: string): SessionData<any>[] {
    const set = subscribers.get(id);
    if (!set) return [];

    const current: SessionData<any>[] = [];
    for (const client of set) {
      const session = wsClients.get(client);
      if (session) current.push(scopedSession(id, session));
    }
    return current;
  }

  function evictClient(client: any, notifyPresence: boolean = false) {
    const session = wsClients.get(client);
    wsClients.delete(client);
    for (const [id, set] of subscribers) {
      const wasPresent = set.delete(client);
      if (wasPresent && session) {
        scopePresence.get(id)?.delete(session.id);
        if (notifyPresence) {
          const scope = scopeKeys.get(id);
          if (scope) {
            broadcastToSubscribers(id, {
              type: "presenceLeft",
              resource: scope.resource,
              key: scope.key,
              sessionId: session.id,
            });
          }
        }
      }
      if (set.size === 0) {
        subscribers.delete(id);
        pubsubUnsubscribers.get(id)?.();
        pubsubUnsubscribers.delete(id);
      }
    }
  }

  function safeSend(client: any, data: string) {
    try {
      client.send(data);
    } catch {
      evictClient(client);
    }
  }

  function broadcastToSubscribers(id: string, msg: ServerMessage) {
    const data = JSON.stringify(msg);
    const set = subscribers.get(id);
    if (set) {
      for (const client of set) safeSend(client, data);
    }
  }

  function broadcastExcept(exclude: any, msg: ServerMessage) {
    const data = JSON.stringify(msg);
    for (const [client] of wsClients) {
      if (client !== exclude) safeSend(client, data);
    }
  }

  type ClientStreamMessage = Extract<
    ClientMessage,
    { type: "streamOpen" | "streamChunk" | "streamClose" | "streamCancel" }
  >;

  function isClientStreamMessage(msg: ClientMessage): msg is ClientStreamMessage {
    return (
      msg.type === "streamOpen" ||
      msg.type === "streamChunk" ||
      msg.type === "streamClose" ||
      msg.type === "streamCancel"
    );
  }

  function handleStreamMessage(ws: any, msg: ClientStreamMessage) {
    const session = wsClients.get(ws);
    if (!session) return;
    if (!(msg.resource in app.def.resources)) return;

    const resourceDef = (app.def.resources as Record<string, any>)[msg.resource];
    const streamDef = resourceDef.streams?.[msg.name];
    if (!streamDef) return;

    const key = msg.key as JsonValue;
    const id = scopeId(msg.resource, key);
    const at = Date.now();

    const auth = authorize({
      operation: "stream",
      actor: session.actor,
      session,
      resource: msg.resource,
      key,
      name: msg.name,
    });
    if (!auth.ok) return;

    subscribe(ws, msg.resource, key, session);
    metrics.streamEventsReceived++;

    let stream: TransientStreamEvent;
    try {
      const state = structuredClone(loadScope(id, msg.resource));
      if (msg.type === "streamOpen") {
        streamDef.open?.({
          state,
          payload: "payload" in msg ? msg.payload : undefined,
          actor: session.actor,
          at,
          streamId: msg.streamId,
        });
        stream = {
          id: crypto.randomUUID(),
          streamId: msg.streamId,
          at,
          actor: session.actor,
          sessionId: session.id,
          name: msg.name,
          kind: "open",
          ...("payload" in msg ? { payload: msg.payload } : {}),
        };
      } else if (msg.type === "streamChunk") {
        streamDef.chunk?.({
          state,
          payload: msg.payload,
          actor: session.actor,
          at,
          streamId: msg.streamId,
          seq: msg.seq,
        });
        stream = {
          id: crypto.randomUUID(),
          streamId: msg.streamId,
          at,
          actor: session.actor,
          sessionId: session.id,
          name: msg.name,
          kind: "chunk",
          seq: msg.seq,
          payload: msg.payload,
        };
      } else if (msg.type === "streamClose") {
        streamDef.close?.({
          state,
          payload: "payload" in msg ? msg.payload : undefined,
          actor: session.actor,
          at,
          streamId: msg.streamId,
          seq: msg.seq,
        });
        stream = {
          id: crypto.randomUUID(),
          streamId: msg.streamId,
          at,
          actor: session.actor,
          sessionId: session.id,
          name: msg.name,
          kind: "close",
          seq: msg.seq,
          ...("payload" in msg ? { payload: msg.payload } : {}),
        };
      } else {
        streamDef.cancel?.({
          state,
          actor: session.actor,
          at,
          streamId: msg.streamId,
          reason: msg.reason,
        });
        stream = {
          id: crypto.randomUUID(),
          streamId: msg.streamId,
          at,
          actor: session.actor,
          sessionId: session.id,
          name: msg.name,
          kind: "cancel",
          ...(msg.reason !== undefined ? { reason: msg.reason } : {}),
        };
      }
    } catch (e) {
      console.error("server stream handler error", e);
      return;
    }

    broadcastToSubscribers(id, {
      type: msg.type,
      stream,
      resource: msg.resource,
      key,
    } as ServerMessage);
    record("info", "stream.delivered", {
      actorId: String(session.actor?.id ?? ""),
      resource: msg.resource,
      scopeId: id,
      streamId: msg.streamId,
      data: { name: msg.name, kind: stream.kind },
    });
  }

  function commitBatch(
    events: Array<{
      id: string;
      seq: number;
      at: number;
      actor: any;
      name: string;
      payload: any;
    }>,
    resource: string,
    key: JsonValue,
    commandId?: string,
  ): CommittedEvent[] | null {
    if (events.length === 0) return null;

    const id = scopeId(resource, key);
    const currentState = loadScope(id, resource);

    // Pre-allocate global sequence numbers via the sequencer
    const committed: CommittedEvent[] = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      const seq = backend.sequencer.next(id) as number;
      committed.push({
        id: ev.id,
        seq,
        at: ev.at,
        actor: ev.actor,
        name: ev.name,
        payload: ev.payload,
      });
    }

    const nextState = structuredClone(currentState);
    for (const ev of committed) {
      app.applyEvent(resource, nextState, {
        id: ev.id,
        seq: ev.seq,
        at: ev.at,
        actor: ev.actor as any,
        name: ev.name,
        payload: ev.payload,
      });
    }

    backend.storage.appendEvents(id, committed, commandId);

    states.set(id, nextState);
    instanceSeqs.set(id, committed[committed.length - 1]!.seq);

    const buf = getEventBuffer(id);
    for (const ev of committed) buf.push(ev);
    dirtyScopes.add(id);

    for (const ev of committed) {
      broadcastToSubscribers(id, {
        type: "event",
        event: ev,
        resource,
        key,
      });
    }

    // Publish committed events for any sibling server sharing this backend.
    backend.pubsub.publish(id, committed);

    return committed;
  }

  const server = Bun.serve<AppWebSocketData>({
    port,
    fetch(req, server) {
      const url = new URL(req.url);
      if (url.pathname === "/ws") {
        if (stopped) return new Response("server stopping", { status: 503 });
        if (server.upgrade(req, { data: { app: true } })) return;
        return new Response("upgrade failed", { status: 500 });
      }
      if (url.pathname === "/health") {
        return Response.json(health());
      }
      if (url.pathname === "/metrics") {
        return Response.json(observability().metrics);
      }
      if (url.pathname === "/observability") {
        return Response.json(observability());
      }
      return new Response("ok", { status: 200 });
    },
    websocket: {
      async open(ws) {
        if (!ws.data.app) return;
      },
      close(ws) {
        if (!ws.data.app) return;
        const session = wsClients.get(ws);
        if (!session) return;
        evictClient(ws, true);
        broadcastExcept(ws, { type: "sessionLeft", sessionId: session.id });
      },
      message(ws, data) {
        if (!ws.data.app) return;
        try {
          const parsed = JSON.parse(data as string);
          const msg = validateClientMessage(parsed);
          if (!msg) return;

          if (msg.type === "connect") {
            const token = typeof msg.token === "string" ? msg.token : "";
            const actor = app.def.identify({ token });
            if (!actor) return ws.close(4001, "unauthorized");

            const session: SessionData<any> = {
              id: `${actor.id}-${crypto.randomUUID().slice(0, 9)}`,
              actor,
              presence: {} as any,
            };
            wsClients.set(ws, session);
            metrics.sessionsStarted++;
            const actorId = String(actor.id);
            if (seenActorIds.has(actorId)) metrics.reconnects++;
            seenActorIds.add(actorId);
            record("info", "client.connected", { actorId });

            ws.send(
              JSON.stringify({
                type: "init",
                sessions: Array.from(wsClients.values()),
                selfId: session.id,
              } satisfies ServerMessages["init"]),
            );

            broadcastExcept(ws, { type: "session", session });
            return;
          }

          if (msg.type === "subscribe") {
            const session = wsClients.get(ws);
            if (!session) return;
            if (typeof msg.resource !== "string") return;
            if (!(msg.resource in app.def.resources)) return;
            const cursor = typeof msg.cursor === "number" ? msg.cursor : 0;
            metrics.syncRequests++;

            const key = msg.key as JsonValue;
            const auth = authorize({
              operation: "read",
              actor: session.actor,
              session,
              resource: msg.resource,
              key,
            });
            if (!auth.ok) return;

            subscribe(ws, msg.resource, key, session);
            loadScope(scopeId(msg.resource, key), msg.resource);
            const sync = computeSync(
              msg.resource,
              msg.key,
              cursor,
              backend,
              eventBuffers,
              states,
              instanceSeqs,
              app,
              serverGeneration,
            );
            record("info", "sync.computed", {
              actorId: String(session.actor?.id ?? ""),
              resource: msg.resource,
              scopeId: scopeId(msg.resource, key),
              data: {
                cursor: sync.cursor,
                sentSnapshot: sync.snapshot !== undefined,
                sentEvents: sync.events?.length ?? 0,
              },
            });

            ws.send(
              JSON.stringify({
                type: "synced",
                resource: msg.resource,
                key,
                snapshot: sync.snapshot,
                events: sync.events,
                presence: scopeSessions(scopeId(msg.resource, key)),
                cursor: sync.cursor,
                generation: serverGeneration,
              } satisfies ServerMessages["synced"]),
            );
            return;
          }

          if (msg.type === "command") {
            const session = wsClients.get(ws);
            if (!session) return;
            if (typeof msg.resource !== "string" || typeof msg.name !== "string") return;
            if (!(msg.resource in app.def.resources)) return;
            const args: any[] = Array.isArray(msg.args) ? msg.args : [];
            const key = msg.key as JsonValue;
            const commandId: string = msg.commandId as string;
            const commandStartedAt = Date.now();

            const id = scopeId(msg.resource, key);
            const auth = authorize({
              operation: "command",
              actor: session.actor,
              session,
              resource: msg.resource,
              key,
              name: msg.name,
              commandId,
            });
            if (!auth.ok) {
              const latencyMs = observeLatency(commandStartedAt);
              metrics.commandsFailed++;
              ws.send(
                JSON.stringify({
                  type: "commandAck",
                  commandId,
                  ok: false,
                  cursor: instanceSeqs.get(id) ?? 0,
                  error: auth.error ?? "forbidden",
                  data: auth.data,
                } satisfies ServerMessages["commandAck"]),
              );
              record("warn", "command.forbidden", {
                actorId: String(session.actor?.id ?? ""),
                commandId,
                resource: msg.resource,
                scopeId: id,
                latencyMs,
                error: auth.error ?? "forbidden",
              });
              return;
            }

            let scopeCommands = processedCommandIds.get(id);
            if (!scopeCommands) {
              scopeCommands = new Set();
              processedCommandIds.set(id, scopeCommands);
            }

            if (scopeCommands.has(commandId)) {
              metrics.commandsDeduplicated++;
              record("info", "command.deduplicated", {
                actorId: String(session.actor?.id ?? ""),
                commandId,
                resource: msg.resource,
                scopeId: id,
              });
              ws.send(
                JSON.stringify({
                  type: "commandAck",
                  commandId,
                  ok: true,
                  cursor: instanceSeqs.get(id) ?? 0,
                } satisfies ServerMessages["commandAck"]),
              );
              return;
            }

            subscribe(ws, msg.resource, key, session);

            const collectedEvents: Array<{
              id: string;
              seq: number;
              at: number;
              actor: any;
              name: string;
              payload: any;
            }> = [];

            const collectedPresence: Array<any> = [];

            let handlerError: { error: string; data?: unknown } | null = null;
            let handlerThrew = false;
            try {
              app.runCommand(
                msg.resource,
                loadScope(id, msg.resource),
                session.actor,
                key,
                msg.name as string,
                args,
                (event) => collectedEvents.push(event),
                (patch) => collectedPresence.push(patch),
                (error, data) => {
                  handlerError = { error, data };
                },
              );
            } catch (e) {
              console.error("server command handler error", e);
              handlerThrew = true;
            }

            if (handlerThrew || handlerError) {
              const latencyMs = observeLatency(commandStartedAt);
              const err = handlerError as {
                error: string;
                data?: unknown;
              } | null;
              metrics.commandsFailed++;
              record("error", "command.failed", {
                actorId: String(session.actor?.id ?? ""),
                commandId,
                resource: msg.resource,
                scopeId: id,
                latencyMs,
                error: err?.error ?? "internal_error",
              });
              scopeCommands.add(commandId);
              ws.send(
                JSON.stringify({
                  type: "commandAck",
                  commandId,
                  ok: false,
                  cursor: instanceSeqs.get(id) ?? 0,
                  error: err?.error ?? "internal_error",
                  data: err?.data,
                } satisfies ServerMessages["commandAck"]),
              );
              return;
            }

            let allCommitted = true;
            let committedEvents: CommittedEvent[] | null = null;
            if (collectedEvents.length > 0) {
              try {
                committedEvents = commitBatch(collectedEvents, msg.resource, key, commandId);
              } catch (e) {
                console.error("server commit error", e);
                metrics.storageErrors++;
                record("error", "storage.commitFailed", {
                  actorId: String(session.actor?.id ?? ""),
                  commandId,
                  resource: msg.resource,
                  scopeId: id,
                  error: e instanceof Error ? e.message : String(e),
                });
                allCommitted = false;
              }
            }

            if (allCommitted) {
              scopeCommands.add(commandId);

              try {
                backend.storage.saveCommandId(id, commandId);
              } catch (error) {
                metrics.storageErrors++;
                record("warn", "storage.commandId.saveFailed", {
                  actorId: String(session.actor?.id ?? ""),
                  commandId,
                  resource: msg.resource,
                  scopeId: id,
                  error: error instanceof Error ? error.message : String(error),
                });
              }

              if (collectedPresence.length > 0) {
                let presences = scopePresence.get(id);
                if (!presences) {
                  presences = new Map();
                  scopePresence.set(id, presences);
                }
                let sessionPresence = presences.get(session.id);
                if (!sessionPresence) {
                  sessionPresence = {};
                  presences.set(session.id, sessionPresence);
                }
                for (const patch of collectedPresence) {
                  Object.assign(sessionPresence, patch);
                }
                broadcastToSubscribers(id, {
                  type: "presence",
                  resource: msg.resource,
                  key,
                  session: { ...session, presence: sessionPresence },
                });
              }
            }
            const latencyMs = observeLatency(commandStartedAt);
            if (allCommitted) {
              metrics.commandsSucceeded++;
              metrics.eventsCommitted += committedEvents?.length ?? 0;
              record("info", "command.committed", {
                actorId: String(session.actor?.id ?? ""),
                commandId,
                resource: msg.resource,
                scopeId: id,
                latencyMs,
                data: { events: committedEvents?.length ?? 0 },
              });
            } else {
              metrics.commandsFailed++;
              record("error", "command.failed", {
                actorId: String(session.actor?.id ?? ""),
                commandId,
                resource: msg.resource,
                scopeId: id,
                latencyMs,
                error: "commit_failed",
              });
            }

            ws.send(
              JSON.stringify({
                type: "commandAck",
                commandId,
                ok: allCommitted,
                cursor: instanceSeqs.get(id) ?? 0,
                events: committedEvents ?? undefined,
              } satisfies ServerMessages["commandAck"]),
            );
            return;
          }

          if (msg.type === "signal") {
            const session = wsClients.get(ws);
            if (!session) return;
            if (typeof msg.resource !== "string" || typeof msg.name !== "string") return;

            const resourceDef = (app.def.resources as Record<string, any>)[msg.resource];
            if (!resourceDef) return;

            const signalHandler = resourceDef.signals?.[msg.name];
            if (!signalHandler) return;

            const key = msg.key as JsonValue;
            const id = scopeId(msg.resource, key);
            const at = Date.now();
            const auth = authorize({
              operation: "signal",
              actor: session.actor,
              session,
              resource: msg.resource,
              key,
              name: msg.name,
            });
            if (!auth.ok) return;

            metrics.signalsReceived++;
            subscribe(ws, msg.resource, key, session);

            try {
              signalHandler({
                state: structuredClone(loadScope(id, msg.resource)),
                payload: msg.payload,
                actor: session.actor,
                at,
              });
            } catch (e) {
              console.error("server signal handler error", e);
              return;
            }

            const signal: TransientSignal = {
              id: crypto.randomUUID(),
              at,
              actor: session.actor,
              sessionId: session.id,
              name: msg.name,
              payload: msg.payload,
            };

            broadcastToSubscribers(id, {
              type: "signal",
              signal,
              resource: msg.resource,
              key,
            });
            record("info", "signal.delivered", {
              actorId: String(session.actor?.id ?? ""),
              resource: msg.resource,
              scopeId: id,
              data: { name: msg.name },
            });
            return;
          }

          if (isClientStreamMessage(msg)) {
            handleStreamMessage(ws, msg);
            return;
          }
        } catch (e) {
          console.error("server message error", e);
        }
      },
    },
  });

  function trimBuffer(key: string) {
    const buf = eventBuffers.get(key);
    if (buf && buf.length > DELTA_THRESHOLD) {
      eventBuffers.set(key, buf.slice(-DELTA_THRESHOLD));
    }
  }

  function flushDirtyScopes(reason: "interval" | "shutdown") {
    const scopesToSnapshot = new Set([...dirtyScopes, ...failedSnapshotScopes]);
    for (const id of scopesToSnapshot) {
      const s = states.get(id);
      if (!s) continue;
      const seq = instanceSeqs.get(id) ?? 0;
      try {
        backend.storage.saveSnapshot(id, app.snapshot(s, seq));
        metrics.snapshotWrites++;
        dirtyScopes.delete(id);
        failedSnapshotScopes.delete(id);
        needsCompaction.add(id);
        record("info", "storage.snapshotSaved", {
          scopeId: id,
          data: { reason, seq },
        });
      } catch (error) {
        metrics.snapshotFailures++;
        metrics.storageErrors++;
        failedSnapshotScopes.add(id);
        record("warn", "storage.snapshotFailed", {
          scopeId: id,
          error: error instanceof Error ? error.message : String(error),
          data: { reason },
        });
      }
    }

    for (const id of Array.from(needsCompaction)) {
      try {
        backend.storage.clearEvents(id);
      } catch (error) {
        metrics.storageErrors++;
        record("warn", "storage.events.clearFailed", {
          scopeId: id,
          error: error instanceof Error ? error.message : String(error),
          data: { reason },
        });
        continue;
      }
      needsCompaction.delete(id);
      trimBuffer(id);
    }
  }

  const snapshotInterval = setInterval(() => {
    try {
      flushDirtyScopes("interval");
    } catch (e) {
      console.error("server snapshot error", e);
    }
  }, snapshotIntervalMs);

  console.log(`app server running on ws://localhost:${server.port}`);

  const keepaliveInterval = setInterval(() => {
    for (const [ws] of wsClients) {
      try {
        ws.ping();
      } catch {}
    }
  }, PING_INTERVAL_MS);

  function closeActiveClients(closeCode: number, reason: string) {
    for (const [client] of Array.from(wsClients)) {
      try {
        client.close(closeCode, reason);
      } catch {}
      evictClient(client, false);
    }
    for (const unsubscribe of pubsubUnsubscribers.values()) {
      unsubscribe();
    }
    pubsubUnsubscribers.clear();
    subscribers.clear();
    scopePresence.clear();
  }

  function stop(options: ServerShutdownOptions = {}): ServerObservabilitySnapshot {
    if (stopped) return observability();
    stopped = true;

    const shouldFlush = options.flush ?? true;
    const closeActiveConnections = options.closeActiveConnections ?? true;
    const closeCode = options.closeCode ?? SERVER_SHUTDOWN_CLOSE_CODE;
    const reason = options.reason ?? SERVER_SHUTDOWN_REASON;

    record("info", "server.stopping", {
      data: { flush: shouldFlush, closeActiveConnections },
    });

    clearInterval(snapshotInterval);
    clearInterval(keepaliveInterval);

    try {
      if (shouldFlush) {
        flushDirtyScopes("shutdown");
        metrics.gracefulShutdowns++;
      } else {
        metrics.forcedShutdowns++;
      }
    } catch (error) {
      metrics.storageErrors++;
      metrics.forcedShutdowns++;
      record("error", "server.shutdownFlushFailed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const hadActiveConnections = wsClients.size > 0;
    if (closeActiveConnections) {
      closeActiveClients(closeCode, reason);
    }

    if (closeActiveConnections && hadActiveConnections) {
      setTimeout(() => server.stop(false), SHUTDOWN_DRAIN_MS);
    } else {
      server.stop(false);
    }
    record("info", "server.stopped", {
      data: { connectedSessions: wsClients.size },
    });
    return observability();
  }

  return {
    url: server.url,
    stop,
    health,
    observability,
  };
}
