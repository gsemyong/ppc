import type { App, AppSpec, Client, SyncMeta } from "framework/core";
import type {
  ClientMessage,
  ClientMessages,
  CommittedEvent,
  JsonValue,
  ServerMessage,
  SessionData,
  Snapshot,
  TransientSignal,
  TransientStreamEvent,
} from "framework/sync/protocol";
import { scopeId, validateServerMessage } from "framework/sync/protocol";
import type { ClientStorage } from "framework/storage/types";

const RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 30000;

type ScopeEntry = {
  resource: string;
  key: JsonValue;
  snapshot: Snapshot;
};

type ClientSnapshot = {
  version: number;
  generation?: string;
  scopeGenerations?: Record<string, string>;
  scopes: ScopeEntry[];
  pending?: Array<{ commandId: string; message: ClientMessage }>;
};

export type ConnectOpts = {
  wsUrl: string;
  token: string;
  storage: ClientStorage;
  WebSocket?: typeof WebSocket;
  reconnectMs?: number;
  persistIntervalMs?: number;
};

export async function connect<Spec extends AppSpec>(
  app: App<Spec>,
  opts: ConnectOpts,
): Promise<Client<Spec>> {
  let saved: ClientSnapshot | undefined;
  try {
    const raw = await opts.storage.loadSnapshot();
    saved = raw as ClientSnapshot | undefined;
  } catch {
    // load failed, start fresh
  }
  return wire<Spec>(app, saved, opts);
}

function wire<Spec extends AppSpec>(
  app: App<any>,
  saved: ClientSnapshot | undefined,
  opts: ConnectOpts,
): Client<Spec> {
  const _WebSocket = opts.WebSocket ?? WebSocket;
  const reconnectMs = opts.reconnectMs ?? RECONNECT_MS;
  const persistIntervalMs = opts.persistIntervalMs ?? 5000;
  let ws: any;
  let dirty = false;
  let connected = false;
  let disposed = false;
  let reconnectAttempts = 0;
  const { wsUrl, token, storage } = opts;

  const sessions: SessionData<any>[] = [];
  const scopeSessions = new Map<string, SessionData<any>[]>();
  let selfSession: SessionData<any> | null = null;
  const subs = new Set<() => void>();
  const signalSubs = new Map<string, Map<string, Set<(signal: any) => void>>>();
  const streamSubs = new Map<string, Map<string, Set<(event: any) => void>>>();
  const pendingCommands = new Map<string, ClientMessage>();
  const commandReceipts = new Map<
    string,
    { resolve: (v: { ok: boolean; cursor?: number; error?: string; data?: unknown }) => void }
  >();

  const states = new Map<string, any>();
  const cursors = new Map<string, number>();
  const syncMeta = new Map<string, SyncMeta>();
  const activeScopes = new Map<string, { resource: string; key: JsonValue }>();
  const scopeGenerations = new Map<string, string>();
  let savedGeneration: string | undefined;
  let subscribedScopes = new Set<string>();

  const intervals: ReturnType<typeof setInterval>[] = [];
  const timeouts: ReturnType<typeof setTimeout>[] = [];

  if (saved && saved.version <= app.def.version && Array.isArray(saved.scopes)) {
    savedGeneration = saved.generation;
    if (saved.scopeGenerations) {
      for (const [id, gen] of Object.entries(saved.scopeGenerations)) {
        scopeGenerations.set(id, gen);
      }
    }
    for (const entry of saved.scopes) {
      try {
        const id = scopeId(entry.resource, entry.key);
        states.set(id, app.restore(entry.resource, entry.snapshot));
        cursors.set(id, entry.snapshot.seq);
      } catch {}
    }
    if (saved.pending && Array.isArray(saved.pending)) {
      for (const p of saved.pending) {
        pendingCommands.set(p.commandId, p.message);
      }
    }
  }

  function getSyncMeta(id: string): SyncMeta {
    let m = syncMeta.get(id);
    if (!m) {
      m = { cursor: cursors.get(id) ?? 0, syncing: false, stale: false, error: null };
      syncMeta.set(id, m);
    }
    return m;
  }

  function getState(id: string, resource: string): any {
    if (!states.has(id)) {
      const s = app.createState(resource);
      states.set(id, s);
      return s;
    }
    return states.get(id);
  }

  function updateCursor(id: string, seq: number) {
    const prev = cursors.get(id) ?? 0;
    if (seq > prev) cursors.set(id, seq);
    const meta = getSyncMeta(id);
    meta.cursor = cursors.get(id) ?? 0;
    meta.syncing = false;
    meta.stale = false;
    meta.error = null;
  }

  function buildSnapshot(): ClientSnapshot {
    const scopes: ScopeEntry[] = [];
    for (const [id, { resource, key }] of activeScopes) {
      const state = states.get(id);
      if (state === undefined || state === null) continue;
      const seq = cursors.get(id) ?? 0;
      scopes.push({ resource, key, snapshot: app.snapshot(state, seq) });
    }
    const pending: Array<{ commandId: string; message: ClientMessage }> = [];
    for (const [commandId, message] of pendingCommands) {
      pending.push({ commandId, message });
    }
    const scopeGens: Record<string, string> = {};
    for (const [id, gen] of scopeGenerations) {
      scopeGens[id] = gen;
    }
    return {
      version: app.def.version,
      generation: savedGeneration,
      scopeGenerations: Object.keys(scopeGens).length > 0 ? scopeGens : undefined,
      scopes,
      pending: pending.length > 0 ? pending : undefined,
    };
  }

  let persistInFlight = false;

  function persist() {
    if (persistInFlight) return;

    const snap = buildSnapshot();
    try {
      const result = storage.saveSnapshot(snap);
      if (result instanceof Promise) {
        persistInFlight = true;
        result
          .then(() => {
            persistInFlight = false;
            if (dirty) {
              dirty = false;
              persist();
            }
          })
          .catch((e) => {
            console.error("client persist failed", e);
            persistInFlight = false;
            dirty = true;
          });
      } else {
        dirty = false;
      }
    } catch (e) {
      console.error("client persist failed", e);
    }
  }

  function notify() {
    for (const fn of subs) fn();
  }

  function notifySignal(resource: string, key: JsonValue, signal: TransientSignal) {
    const id = scopeId(resource, key);
    const byName = signalSubs.get(id);
    const listeners = byName?.get(signal.name);
    if (!listeners || listeners.size === 0) return;

    const delivered = { ...signal, key };
    for (const listener of listeners) listener(delivered);
  }

  function notifyStream(resource: string, key: JsonValue, stream: TransientStreamEvent) {
    const id = scopeId(resource, key);
    const byName = streamSubs.get(id);
    const listeners = byName?.get(stream.name);
    if (!listeners || listeners.size === 0) return;

    const delivered = { ...stream, key };
    for (const listener of listeners) listener(delivered);
  }

  function upsertScopedPresence(
    resource: string,
    key: JsonValue,
    session: SessionData<any>,
  ) {
    const id = scopeId(resource, key);
    const current = scopeSessions.get(id) ?? [];
    const index = current.findIndex((s) => s.id === session.id);
    if (index >= 0) {
      current[index] = session;
    } else {
      current.push(session);
    }
    scopeSessions.set(id, current);
  }

  function removeScopedPresence(resource: string, key: JsonValue, sessionId: string) {
    const id = scopeId(resource, key);
    const current = scopeSessions.get(id);
    if (!current) return;
    const next = current.filter((session) => session.id !== sessionId);
    scopeSessions.set(id, next);
  }

  function send(msg: ClientMessage) {
    if (ws.readyState === _WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(msg));
      } catch {
        connected = false;
        for (const m of syncMeta.values()) m.stale = true;
        notify();
      }
    }
  }

  function applyEventToState(
    ev: CommittedEvent,
    targetState: any,
    resource: string,
    id: string,
    strictGap: boolean = false,
  ): boolean {
    const cursor = cursors.get(id) ?? 0;
    if (ev.seq <= cursor) return false;
    if (ev.seq > cursor + 1) {
      if (strictGap) {
        const meta = getSyncMeta(id);
        meta.stale = true;
        const scope = activeScopes.get(id);
        if (connected && scope && ws.readyState === _WebSocket.OPEN) {
          meta.syncing = true;
          send({ type: "subscribe", resource: scope.resource, key: scope.key, cursor });
        }
      }
      return false;
    }
    app.applyEvent(resource, targetState, {
      id: ev.id,
      seq: ev.seq,
      at: ev.at,
      actor: ev.actor as any,
      name: ev.name,
      payload: ev.payload,
    });
    updateCursor(id, ev.seq);
    dirty = true;
    return true;
  }

  function flushPending() {
    if (ws.readyState !== _WebSocket.OPEN) return;
    for (const [, msg] of pendingCommands) {
      ws.send(JSON.stringify(msg));
    }
  }

  function open() {
    ws = new _WebSocket(wsUrl);

    ws.onopen = () => {
      connected = true;
      reconnectAttempts = 0;
      for (const m of syncMeta.values()) m.stale = false;
      send({ type: "connect", token });
      subscribedScopes = new Set();
      for (const [id, { resource, key }] of activeScopes) {
        subscribedScopes.add(id);
        send({ type: "subscribe", resource, key, cursor: cursors.get(id) ?? 0 });
      }
      flushPending();
    };

    ws.onclose = () => {
      connected = false;
      selfSession = null;
      sessions.length = 0;
      scopeSessions.clear();
      for (const m of syncMeta.values()) m.stale = true;
      notify();
      if (!disposed) {
        const delay = Math.min(reconnectMs * Math.pow(2, reconnectAttempts), MAX_RECONNECT_MS);
        reconnectAttempts++;
        timeouts.push(setTimeout(open, delay));
      }
    };

    ws.onmessage = (e: { data: string }) => {
      let msg: ServerMessage;
      try {
        const parsed = JSON.parse(e.data);
        msg = validateServerMessage(parsed) as ServerMessage;
        if (!msg) return;
      } catch (err) {
        console.error("client parse error", err);
        return;
      }

      if (msg.type === "init") {
        sessions.length = 0;
        sessions.push(...(msg.sessions as SessionData<any>[]));

        const self = sessions.find((s) => s.id === msg.selfId) ?? null;
        selfSession = self;

        persist();
        notify();
        return;
      }

      if (msg.type === "synced") {
        const id = scopeId(msg.resource, msg.key);
        const meta = getSyncMeta(id);

        if (msg.snapshot) {
          const generationChanged =
            msg.generation &&
            scopeGenerations.has(id) &&
            scopeGenerations.get(id) !== msg.generation;

          const localCursor = cursors.get(id) ?? 0;
          if (msg.snapshot.seq < localCursor) {
            console.warn("scope cursor regression", {
              resource: msg.resource,
              key: msg.key,
              localCursor,
              serverSeq: msg.snapshot.seq,
            });
          }

          if (generationChanged && msg.generation) {
            states.delete(id);
            cursors.delete(id);
            scopeGenerations.set(id, msg.generation);
            savedGeneration = msg.generation;
            for (const [cmdId, cmdMsg] of pendingCommands) {
              if (cmdMsg.type === "command" && scopeId(cmdMsg.resource, cmdMsg.key) === id) {
                const receipt = commandReceipts.get(cmdId);
                if (receipt) {
                  receipt.resolve({ ok: false, error: "server_reset" });
                  commandReceipts.delete(cmdId);
                }
                pendingCommands.delete(cmdId);
              }
            }
          }

          const restored = app.restore(msg.resource, msg.snapshot);
          states.set(id, restored);
          cursors.set(id, msg.snapshot.seq);
        }

        if (msg.generation && !scopeGenerations.has(id)) {
          scopeGenerations.set(id, msg.generation);
          savedGeneration = msg.generation;
        }

        if (msg.presence) {
          scopeSessions.set(id, msg.presence as SessionData<any>[]);
        }

        let hadGap = false;
        let lastApplied = cursors.get(id) ?? 0;

        if (msg.events) {
          const targetState = getState(id, msg.resource);
          let prevSeq = lastApplied;
          for (const ev of msg.events as CommittedEvent[]) {
            if (ev.seq > prevSeq + 1) {
              hadGap = true;
              break;
            }
            applyEventToState(ev, targetState, msg.resource, id);
            prevSeq = ev.seq;
          }
          lastApplied = prevSeq;
        }

        if (!hadGap) {
          if (msg.cursor > meta.cursor) {
            meta.cursor = msg.cursor;
            cursors.set(id, msg.cursor);
          }
          meta.syncing = false;
          meta.stale = false;
          meta.error = null;
        } else {
          cursors.set(id, lastApplied);
          meta.cursor = lastApplied;
          meta.stale = true;
          const scope = activeScopes.get(id);
          if (connected && scope && ws.readyState === _WebSocket.OPEN) {
            meta.syncing = true;
            send({
              type: "subscribe",
              resource: scope.resource,
              key: scope.key,
              cursor: lastApplied,
            });
          }
        }

        persist();
        notify();
        return;
      }

      if (msg.type === "event") {
        const ev = msg.event;
        const id = scopeId(msg.resource, msg.key);
        const targetState = getState(id, msg.resource);
        applyEventToState(ev, targetState, msg.resource, id, true);
        notify();
        return;
      }

      if (msg.type === "session") {
        const s = msg.session as SessionData<any>;
        const idx = sessions.findIndex((x) => x.id === s.id);
        if (idx >= 0) {
          sessions[idx] = s;
        } else {
          sessions.push(s);
        }
        if (selfSession && s.id === selfSession.id) {
          selfSession = s;
        }
        notify();
        return;
      }

      if (msg.type === "sessionLeft") {
        const idx = sessions.findIndex((s) => s.id === msg.sessionId);
        if (idx >= 0) {
          sessions.splice(idx, 1);
          if (selfSession && msg.sessionId === selfSession.id) {
            selfSession = null;
          }
          notify();
        }
        return;
      }

      if (msg.type === "presence") {
        upsertScopedPresence(
          msg.resource,
          msg.key,
          msg.session as SessionData<any>,
        );
        notify();
        return;
      }

      if (msg.type === "presenceLeft") {
        removeScopedPresence(msg.resource, msg.key, msg.sessionId);
        notify();
        return;
      }

      if (msg.type === "signal") {
        notifySignal(msg.resource, msg.key, msg.signal as TransientSignal);
        return;
      }

      if (
        msg.type === "streamOpen" ||
        msg.type === "streamChunk" ||
        msg.type === "streamClose" ||
        msg.type === "streamCancel"
      ) {
        notifyStream(msg.resource, msg.key, msg.stream as TransientStreamEvent);
        return;
      }

      if (msg.type === "commandAck") {
        const cmdMsg = pendingCommands.get(msg.commandId);
        pendingCommands.delete(msg.commandId);

        if (msg.ok && msg.events && cmdMsg && cmdMsg.type === "command") {
          const id = scopeId(cmdMsg.resource, cmdMsg.key);
          const targetState = getState(id, cmdMsg.resource);
          for (const ev of msg.events as CommittedEvent[]) {
            applyEventToState(ev, targetState, cmdMsg.resource, id);
          }
          persist();
          notify();
        }

        const receipt = commandReceipts.get(msg.commandId);
        if (receipt) {
          receipt.resolve({ ok: msg.ok, cursor: msg.cursor, error: msg.error, data: msg.data });
          commandReceipts.delete(msg.commandId);
        }
        dirty = true;
        return;
      }
    };
  }

  intervals.push(
    setInterval(() => {
      if (dirty) persist();
    }, persistIntervalMs),
  );

  open();

  const clients = new Map<string, any>();

  function getClient(resource: string, key: JsonValue): any {
    const id = scopeId(resource, key);
    activeScopes.set(id, { resource, key });

    let cached = clients.get(id);
    if (cached) return cached;

    const resDef = (app.def.resources as any)?.[resource];
    if (!resDef) return undefined;

    const meta = getSyncMeta(id);

    if (connected && !subscribedScopes.has(id)) {
      subscribedScopes.add(id);
      meta.syncing = true;
      send({ type: "subscribe", resource, key, cursor: cursors.get(id) ?? 0 });
    } else if (!connected) {
      meta.syncing = true;
      meta.stale = true;
    }

    const queries: Record<string, () => any> = {};
    if (resDef.queries) {
      for (const vk of Object.keys(resDef.queries)) {
        queries[vk] = () =>
          (resDef.queries as any)[vk]({
            state: getState(id, resource),
            actor: selfSession?.actor ?? null,
            sessions: scopeSessions.get(id) ?? [],
            key,
          });
      }
    }

    const cmds: Record<string, (...args: any[]) => any> = {};
    if (resDef.commands) {
      for (const ck of Object.keys(resDef.commands)) {
        cmds[ck] = (...args: any[]) => {
          const commandId = crypto.randomUUID();
          const msg: ClientMessages["command"] = {
            type: "command",
            commandId,
            name: ck,
            args,
            resource,
            key,
          };
          pendingCommands.set(commandId, msg);
          dirty = true;
          persist();
          if (connected && ws.readyState === _WebSocket.OPEN) {
            send(msg);
          }
          return new Promise<{ ok: boolean; cursor?: number; error?: string; data?: unknown }>(
            (resolve) => {
              const timer = setTimeout(() => {
                commandReceipts.delete(commandId);
                pendingCommands.delete(commandId);
                resolve({ ok: false, error: "timeout" });
              }, 30000);
              commandReceipts.set(commandId, {
                resolve: (v) => {
                  clearTimeout(timer);
                  resolve(v);
                },
              });
            },
          );
        };
      }
    }

    const signalSenders: Record<string, (payload: any) => boolean> = {};
    const signalListeners: Record<string, (handler: (signal: any) => void) => () => void> = {};
    if (resDef.signals) {
      for (const sk of Object.keys(resDef.signals)) {
        signalSenders[sk] = (payload: any) => {
          if (!connected || !ws || ws.readyState !== _WebSocket.OPEN) return false;
          send({
            type: "signal",
            resource,
            key,
            name: sk,
            payload,
          });
          return true;
        };

        signalListeners[sk] = (handler: (signal: any) => void) => {
          let byName = signalSubs.get(id);
          if (!byName) {
            byName = new Map();
            signalSubs.set(id, byName);
          }
          let listeners = byName.get(sk);
          if (!listeners) {
            listeners = new Set();
            byName.set(sk, listeners);
          }
          listeners.add(handler);
          return () => {
            listeners?.delete(handler);
            if (listeners?.size === 0) byName?.delete(sk);
            if (byName?.size === 0) signalSubs.delete(id);
          };
        };
      }
    }

    const streamOpeners: Record<string, (...args: any[]) => any> = {};
    const streamWatchers: Record<string, (handler: (event: any) => void) => () => void> = {};
    if (resDef.streams) {
      const canSendStream = () => connected && ws && ws.readyState === _WebSocket.OPEN;
      const sendStreamMessage = (
        message: ClientMessages[
          | "streamOpen"
          | "streamChunk"
          | "streamClose"
          | "streamCancel"
        ],
      ) => {
        if (!canSendStream()) return false;
        send(message);
        return true;
      };

      for (const sk of Object.keys(resDef.streams)) {
        streamOpeners[sk] = (...args: any[]) => {
          if (!canSendStream()) return null;

          const streamId = crypto.randomUUID();
          let seq = 0;
          let active = true;
          const openMessage: ClientMessages["streamOpen"] = {
            type: "streamOpen",
            resource,
            key,
            streamId,
            name: sk,
            ...(args.length > 0 ? { payload: args[0] as JsonValue } : {}),
          };

          if (!sendStreamMessage(openMessage)) return null;

          return {
            id: streamId,
            name: sk,
            push(payload: any) {
              if (!active) return false;
              seq++;
              const sent = sendStreamMessage({
                type: "streamChunk",
                resource,
                key,
                streamId,
                name: sk,
                seq,
                payload: payload as JsonValue,
              });
              if (!sent) active = false;
              return sent;
            },
            close(...closeArgs: any[]) {
              if (!active) return false;
              seq++;
              active = false;
              return sendStreamMessage({
                type: "streamClose",
                resource,
                key,
                streamId,
                name: sk,
                seq,
                ...(closeArgs.length > 0 ? { payload: closeArgs[0] as JsonValue } : {}),
              });
            },
            cancel(reason?: string) {
              if (!active) return false;
              active = false;
              return sendStreamMessage({
                type: "streamCancel",
                resource,
                key,
                streamId,
                name: sk,
                ...(reason !== undefined ? { reason } : {}),
              });
            },
          };
        };

        streamWatchers[sk] = (handler: (event: any) => void) => {
          let byName = streamSubs.get(id);
          if (!byName) {
            byName = new Map();
            streamSubs.set(id, byName);
          }
          let listeners = byName.get(sk);
          if (!listeners) {
            listeners = new Set();
            byName.set(sk, listeners);
          }
          listeners.add(handler);
          return () => {
            listeners?.delete(handler);
            if (listeners?.size === 0) byName?.delete(sk);
            if (byName?.size === 0) streamSubs.delete(id);
          };
        };
      }
    }

    const proxy = new Proxy(
      {
        get sync() {
          return { ...meta };
        },
        send: signalSenders,
        on: signalListeners,
        open: streamOpeners,
        watch: streamWatchers,
        subscribe: (fn: (scope: Record<string, any>) => void) => {
          const listener = () => {
            const scope: Record<string, any> = {};
            for (const vk of Object.keys(queries)) {
              scope[vk] = queries[vk]!();
            }
            fn(scope);
          };
          subs.add(listener);
          listener();
          return () => subs.delete(listener);
        },
      },
      {
        get(target, prop: string) {
          if (prop in target) return (target as any)[prop];
          const cmd = cmds[prop];
          if (cmd) return cmd;
          const query = queries[prop];
          if (query) return query();
          return undefined;
        },
      },
    );

    clients.set(id, proxy);
    return proxy;
  }

  const accessors: Record<string, (key: JsonValue) => any> = {};
  for (const resource of Object.keys(app.def.resources)) {
    accessors[resource] = (key: JsonValue) => getClient(resource, key);
  }

  return new Proxy(
    {
      get connected() {
        return connected;
      },
      dispose: () => {
        disposed = true;
        signalSubs.clear();
        streamSubs.clear();
        for (const t of timeouts) clearTimeout(t);
        for (const i of intervals) clearInterval(i);
        timeouts.length = 0;
        intervals.length = 0;
        for (const [, receipt] of commandReceipts) {
          receipt.resolve({ ok: false, error: "disposed" });
        }
        commandReceipts.clear();
        if (ws && ws.readyState !== _WebSocket.CLOSED) {
          try {
            ws.close();
          } catch {}
        }
      },
    },
    {
      get(target, prop: string) {
        if (prop in target) return (target as any)[prop];
        const fn = accessors[prop];
        if (fn) return fn;
        return undefined;
      },
    },
  ) as Client<Spec>;
}
