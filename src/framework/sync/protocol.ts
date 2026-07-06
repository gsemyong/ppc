export type CommittedEvent = {
  id: string;
  seq: number;
  at: number;
  actor: unknown;
  name: string;
  payload: unknown;
};

export type TransientSignal = {
  id: string;
  at: number;
  actor: unknown;
  sessionId: string;
  name: string;
  payload: unknown;
};

export type TransientStreamEvent =
  | {
      id: string;
      streamId: string;
      at: number;
      actor: unknown;
      sessionId: string;
      name: string;
      kind: "open";
      payload?: unknown;
    }
  | {
      id: string;
      streamId: string;
      at: number;
      actor: unknown;
      sessionId: string;
      name: string;
      kind: "chunk";
      seq: number;
      payload: unknown;
    }
  | {
      id: string;
      streamId: string;
      at: number;
      actor: unknown;
      sessionId: string;
      name: string;
      kind: "close";
      seq: number;
      payload?: unknown;
    }
  | {
      id: string;
      streamId: string;
      at: number;
      actor: unknown;
      sessionId: string;
      name: string;
      kind: "cancel";
      reason?: string;
    };

export type SessionData<A = unknown, P = unknown> = {
  id: string;
  actor: A;
  presence: P;
};

export type Snapshot = { version: number; seq: number; data: unknown; generation?: string };

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ClientMessages = {
  connect: { type: "connect"; token: string };
  subscribe: {
    type: "subscribe";
    resource: string;
    key: JsonValue;
    cursor: number;
  };
  command: {
    type: "command";
    commandId: string;
    name: string;
    args: unknown[];
    resource: string;
    key: JsonValue;
  };
  signal: {
    type: "signal";
    resource: string;
    key: JsonValue;
    name: string;
    payload: JsonValue;
  };
  streamOpen: {
    type: "streamOpen";
    resource: string;
    key: JsonValue;
    streamId: string;
    name: string;
    payload?: JsonValue;
  };
  streamChunk: {
    type: "streamChunk";
    resource: string;
    key: JsonValue;
    streamId: string;
    name: string;
    seq: number;
    payload: JsonValue;
  };
  streamClose: {
    type: "streamClose";
    resource: string;
    key: JsonValue;
    streamId: string;
    name: string;
    seq: number;
    payload?: JsonValue;
  };
  streamCancel: {
    type: "streamCancel";
    resource: string;
    key: JsonValue;
    streamId: string;
    name: string;
    reason?: string;
  };
};

export type ClientMessage = ClientMessages[keyof ClientMessages];

export type ServerMessages = {
  init: {
    type: "init";
    sessions: SessionData[];
    selfId: string;
  };
  synced: {
    type: "synced";
    resource: string;
    key: JsonValue;
    snapshot?: Snapshot;
    events?: unknown[];
    presence?: SessionData[];
    cursor: number;
    generation?: string;
  };
  event: { type: "event"; event: CommittedEvent; resource: string; key: JsonValue };
  signal: { type: "signal"; signal: TransientSignal; resource: string; key: JsonValue };
  streamOpen: {
    type: "streamOpen";
    stream: TransientStreamEvent;
    resource: string;
    key: JsonValue;
  };
  streamChunk: {
    type: "streamChunk";
    stream: TransientStreamEvent;
    resource: string;
    key: JsonValue;
  };
  streamClose: {
    type: "streamClose";
    stream: TransientStreamEvent;
    resource: string;
    key: JsonValue;
  };
  streamCancel: {
    type: "streamCancel";
    stream: TransientStreamEvent;
    resource: string;
    key: JsonValue;
  };
  session: { type: "session"; session: SessionData };
  sessionLeft: { type: "sessionLeft"; sessionId: string };
  presence: { type: "presence"; resource: string; key: JsonValue; session: SessionData };
  presenceLeft: { type: "presenceLeft"; resource: string; key: JsonValue; sessionId: string };
  commandAck: {
    type: "commandAck";
    commandId: string;
    ok: boolean;
    cursor?: number;
    events?: CommittedEvent[];
    error?: string;
    data?: unknown;
  };
};

export type ServerMessage = ServerMessages[keyof ServerMessages];

function stableKey(v: JsonValue): string {
  return canonicalJSON(v);
}

function canonicalJSON(v: JsonValue): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean" || v === null) return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJSON).join(",") + "]";
  const keys = Object.keys(v).sort();
  return (
    "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJSON((v as any)[k])).join(",") + "}"
  );
}

export function scopeId(resource: string, key: JsonValue): string {
  if (typeof key === "number" && !Number.isFinite(key)) {
    throw new Error(`scopeId called with non-finite number: ${key}`);
  }
  return resource + "@" + stableKey(key);
}

export function validateClientMessage(data: unknown): ClientMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as any;
  if (m.type === "connect") return typeof m.token === "string" ? m : null;
  if (m.type === "subscribe") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (typeof m.cursor !== "number" || !Number.isFinite(m.cursor) || m.cursor < 0) return null;
    return m;
  }
  if (m.type === "command") {
    if (typeof m.resource !== "string") return null;
    if (typeof m.name !== "string") return null;
    if (typeof m.commandId !== "string" || m.commandId.length === 0) return null;
    if (!Array.isArray(m.args)) return null;
    if (!m.args.every((a: unknown) => isValidJsonValue(a))) return null;
    if (!isValidJsonValue(m.key)) return null;
    return m;
  }
  if (m.type === "signal") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (typeof m.name !== "string") return null;
    if (!isValidJsonValue(m.payload)) return null;
    return m;
  }
  if (m.type === "streamOpen") {
    if (!isValidClientStreamBase(m)) return null;
    if (m.payload !== undefined && !isValidJsonValue(m.payload)) return null;
    return m;
  }
  if (m.type === "streamChunk") {
    if (!isValidClientStreamBase(m)) return null;
    if (!isValidStreamSeq(m.seq)) return null;
    if (!isValidJsonValue(m.payload)) return null;
    return m;
  }
  if (m.type === "streamClose") {
    if (!isValidClientStreamBase(m)) return null;
    if (!isValidStreamSeq(m.seq)) return null;
    if (m.payload !== undefined && !isValidJsonValue(m.payload)) return null;
    return m;
  }
  if (m.type === "streamCancel") {
    if (!isValidClientStreamBase(m)) return null;
    if (m.reason !== undefined && typeof m.reason !== "string") return null;
    return m;
  }
  return null;
}

export function validateServerMessage(data: unknown): ServerMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as any;
  if (m.type === "init") {
    if (!Array.isArray(m.sessions)) return null;
    if (!m.sessions.every((s: unknown) => isValidSession(s))) return null;
    if (typeof m.selfId !== "string") return null;
    return m;
  }
  if (m.type === "synced") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (typeof m.cursor !== "number" || !Number.isFinite(m.cursor) || m.cursor < 0) return null;
    if (m.snapshot !== undefined && m.snapshot !== null) {
      if (!isValidSnapshot(m.snapshot)) return null;
    }
    if (m.events !== undefined && m.events !== null) {
      if (!Array.isArray(m.events)) return null;
      if (!m.events.every((e: unknown) => isValidEvent(e))) return null;
    }
    if (m.presence !== undefined && m.presence !== null) {
      if (!Array.isArray(m.presence)) return null;
      if (!m.presence.every((s: unknown) => isValidSession(s))) return null;
    }
    return m;
  }
  if (m.type === "event") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (!m.event || typeof m.event !== "object") return null;
    if (typeof m.event.id !== "string") return null;
    if (typeof m.event.seq !== "number" || !Number.isFinite(m.event.seq) || m.event.seq < 0)
      return null;
    if (typeof m.event.at !== "number" || !Number.isFinite(m.event.at)) return null;
    if (typeof m.event.name !== "string") return null;
    return m;
  }
  if (m.type === "signal") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (!isValidSignal(m.signal)) return null;
    return m;
  }
  if (
    m.type === "streamOpen" ||
    m.type === "streamChunk" ||
    m.type === "streamClose" ||
    m.type === "streamCancel"
  ) {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (!isValidStreamEvent(m.stream)) return null;
    if (m.type === "streamOpen" && m.stream.kind !== "open") return null;
    if (m.type === "streamChunk" && m.stream.kind !== "chunk") return null;
    if (m.type === "streamClose" && m.stream.kind !== "close") return null;
    if (m.type === "streamCancel" && m.stream.kind !== "cancel") return null;
    return m;
  }
  if (m.type === "session") {
    if (!isValidSession(m.session)) return null;
    return m;
  }
  if (m.type === "sessionLeft") {
    if (typeof m.sessionId !== "string") return null;
    return m;
  }
  if (m.type === "presence") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (!isValidSession(m.session)) return null;
    return m;
  }
  if (m.type === "presenceLeft") {
    if (typeof m.resource !== "string") return null;
    if (!isValidJsonValue(m.key)) return null;
    if (typeof m.sessionId !== "string") return null;
    return m;
  }
  if (m.type === "commandAck") {
    if (typeof m.commandId !== "string") return null;
    if (typeof m.ok !== "boolean") return null;
    if (m.cursor !== undefined && typeof m.cursor !== "number") return null;
    if (m.events !== undefined) {
      if (!Array.isArray(m.events)) return null;
      if (!m.events.every((e: unknown) => isValidEvent(e))) return null;
    }
    if (m.error !== undefined && typeof m.error !== "string") return null;
    return m;
  }
  return null;
}

function isValidJsonValue(v: unknown): v is JsonValue {
  if (v === null || typeof v === "boolean") return true;
  if (typeof v === "string") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isValidJsonValue);
  if (typeof v === "object") {
    return Object.values(v as object).every(isValidJsonValue);
  }
  return false;
}

function isValidClientStreamBase(m: any): boolean {
  if (typeof m.resource !== "string") return false;
  if (!isValidJsonValue(m.key)) return false;
  if (typeof m.streamId !== "string" || m.streamId.length === 0) return false;
  if (typeof m.name !== "string") return false;
  return true;
}

function isValidStreamSeq(seq: unknown): seq is number {
  return typeof seq === "number" && Number.isFinite(seq) && seq >= 0;
}

function isValidSnapshot(s: unknown): boolean {
  if (!s || typeof s !== "object") return false;
  const snap = s as any;
  if (typeof snap.version !== "number" || !Number.isFinite(snap.version) || snap.version < 0)
    return false;
  if (typeof snap.seq !== "number" || !Number.isFinite(snap.seq) || snap.seq < 0) return false;
  return true;
}

function isValidEvent(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const ev = e as any;
  if (typeof ev.id !== "string") return false;
  if (typeof ev.seq !== "number" || !Number.isFinite(ev.seq) || ev.seq < 0) return false;
  if (typeof ev.at !== "number" || !Number.isFinite(ev.at)) return false;
  if (typeof ev.name !== "string") return false;
  return true;
}

function isValidSignal(signal: unknown): boolean {
  if (!signal || typeof signal !== "object") return false;
  const s = signal as any;
  if (typeof s.id !== "string") return false;
  if (typeof s.at !== "number" || !Number.isFinite(s.at)) return false;
  if (typeof s.sessionId !== "string") return false;
  if (typeof s.name !== "string") return false;
  if (!isValidJsonValue(s.payload)) return false;
  if (!s.actor || typeof s.actor !== "object") return false;
  if (typeof s.actor.id !== "string") return false;
  return true;
}

function isValidStreamEvent(stream: unknown): boolean {
  if (!stream || typeof stream !== "object") return false;
  const s = stream as any;
  if (typeof s.id !== "string") return false;
  if (typeof s.streamId !== "string" || s.streamId.length === 0) return false;
  if (typeof s.at !== "number" || !Number.isFinite(s.at)) return false;
  if (typeof s.sessionId !== "string") return false;
  if (typeof s.name !== "string") return false;
  if (!s.actor || typeof s.actor !== "object") return false;
  if (typeof s.actor.id !== "string") return false;

  if (s.kind === "open") {
    return s.payload === undefined || isValidJsonValue(s.payload);
  }
  if (s.kind === "chunk") {
    return isValidStreamSeq(s.seq) && isValidJsonValue(s.payload);
  }
  if (s.kind === "close") {
    return isValidStreamSeq(s.seq) && (s.payload === undefined || isValidJsonValue(s.payload));
  }
  if (s.kind === "cancel") {
    return s.reason === undefined || typeof s.reason === "string";
  }
  return false;
}

function isValidSession(s: unknown): boolean {
  if (!s || typeof s !== "object") return false;
  const sess = s as any;
  if (typeof sess.id !== "string") return false;
  if (!sess.actor || typeof sess.actor !== "object") return false;
  if (typeof sess.actor.id !== "string") return false;
  return true;
}
