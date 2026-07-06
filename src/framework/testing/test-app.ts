import { defineApp } from "framework/core";

export type TestActor = {
  id: string;
  name: string;
};

export type CounterState = {
  count: number;
};

export type CounterEvents = {
  Incremented: { amount: number };
  Decremented: { amount: number };
  Reset: Record<string, never>;
};

export type CounterSignals = {
  Ping: { value: string };
};

export type CounterQueries = {
  count: number;
  isPositive: boolean;
  sessions: any[];
};

export type CounterCommands = {
  increment: {
    args: [amount: number];
    event: "Incremented";
    error: never;
  };
  decrement: {
    args: [amount: number];
    event: "Decremented";
    error: never;
  };
  reset: {
    args: [];
    event: "Reset";
    error: never;
  };
  emitTwoEvents: {
    args: [];
    event: "Incremented";
    error: never;
  };
  throwError: {
    args: [];
    error: never;
  };
};

export type DocState = {
  title: string;
  body: string;
};

export type DocEvents = {
  TitleChanged: { title: string };
  BodyChanged: { body: string };
  Cleared: Record<string, never>;
};

export type DocSignals = {
  CursorMoved: { line: number; col: number };
};

export type DocStreams = {
  CursorTrail: {
    Open: { color: string };
    Chunk: { line: number; col: number };
    Close: { reason: string };
  };
};

export type DocQueries = {
  title: string;
  body: string;
  sessions: any[];
};

export type DocCommands = {
  changeTitle: {
    args: [title: string];
    event: "TitleChanged";
    error: never;
  };
  changeBody: {
    args: [body: string];
    event: "BodyChanged";
    error: never;
  };
  clear: {
    args: [];
    event: "Cleared";
    error: never;
  };
  setStatus: {
    args: [status: string];
    error: never;
  };
  setStatusAndThrow: {
    args: [status: string];
    error: never;
  };
};

export function createTestApp(token: string = "test-token") {
  return defineApp<{
    Actor: TestActor;
    Resources: {
      counter: {
        Key: { counterId: string };
        State: CounterState;
        Presence: { cursor?: { line: number; col: number }; status?: string };
        Events: CounterEvents;
        Signals: CounterSignals;
        Queries: CounterQueries;
        Commands: CounterCommands;
      };
      doc: {
        Key: { docId: string };
        State: DocState;
        Presence: { cursor?: { line: number; col: number }; status?: string };
        Events: DocEvents;
        Signals: DocSignals;
        Streams: DocStreams;
        Queries: DocQueries;
        Commands: DocCommands;
      };
    };
  }>({
    version: 1,
    identify({ token: t }) {
      if (t === token) return { id: "test-user", name: "Test User" };
      return null;
    },
    resources: {
      counter: {
        initial: { count: 0 },
        presence: {},
        events: {
          Incremented({ state, payload }) {
            state.count += payload.amount;
          },
          Decremented({ state, payload }) {
            state.count -= payload.amount;
          },
          Reset({ state }) {
            state.count = 0;
          },
        },
        signals: {
          Ping() {},
        },
        queries: {
          count({ state }) {
            return state.count;
          },
          isPositive({ state }) {
            return state.count > 0;
          },
          sessions({ sessions }: any) {
            return sessions;
          },
        },
        commands: {
          increment(ctx, amount) {
            return ctx.emit.Incremented({ amount });
          },
          decrement(ctx, amount) {
            return ctx.emit.Decremented({ amount });
          },
          reset(ctx) {
            return ctx.emit.Reset({});
          },
          emitTwoEvents(ctx) {
            ctx.emit.Incremented({ amount: 1 });
            return ctx.emit.Incremented({ amount: 2 });
          },
          throwError() {
            throw new Error("test error");
          },
        },
      },
      doc: {
        initial: { title: "", body: "" },
        presence: {},
        events: {
          TitleChanged({ state, payload }) {
            state.title = payload.title;
          },
          BodyChanged({ state, payload }) {
            state.body = payload.body;
          },
          Cleared({ state }) {
            state.title = "";
            state.body = "";
          },
        },
        signals: {
          CursorMoved() {},
        },
        streams: {
          CursorTrail: {},
        },
        queries: {
          title({ state }) {
            return state.title;
          },
          body({ state }) {
            return state.body;
          },
          sessions({ sessions }: any) {
            return sessions;
          },
        },
        commands: {
          changeTitle(ctx, title) {
            return ctx.emit.TitleChanged({ title });
          },
          changeBody(ctx, body) {
            return ctx.emit.BodyChanged({ body });
          },
          clear(ctx) {
            return ctx.emit.Cleared({});
          },
          setStatus(ctx, status) {
            ctx.setPresence({ status });
          },
          setStatusAndThrow(ctx, status) {
            ctx.setPresence({ status });
            throw new Error("test presence throw");
          },
        },
      },
    },
  });
}
