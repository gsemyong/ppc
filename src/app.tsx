import { defineApp, defineSlice } from "framework/core";

type Actor = {
  id: string;
  name: string;
  role: "user" | "worker" | "admin";
};

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

type ChatState = {
  messages: Message[];
  status: "idle" | "generating" | "error";
  streamingText: string | null;
  error: string | null;
};

type ChatResource = {
  Key: { sessionId: string };
  State: ChatState;
  Events: {
    MessageSent: { id: string; text: string; timestamp: number };
    GenerationChunk: { text: string };
    GenerationCompleted: { id: string; text: string; timestamp: number };
    GenerationFailed: { message: string };
  };
  Queries: {
    messages: Message[];
    status: ChatState["status"];
    streamingText: string | null;
    error: string | null;
  };
  Commands: {
    sendMessage: {
      args: [text: string];
      event: "MessageSent";
      error: "empty";
    };
    streamChunk: {
      args: [text: string];
      event: "GenerationChunk";
      error: never;
    };
    completeGeneration: {
      args: [data: { id: string; text: string; timestamp: number }];
      event: "GenerationCompleted";
      error: "duplicate";
    };
    failGeneration: {
      args: [message: string];
      event: "GenerationFailed";
      error: never;
    };
  };
};

type ActivityEntry = {
  id: string;
  sourceId?: string;
  kind: "MessageSent" | "GenerationCompleted" | "system";
  summary: string;
  timestamp: number;
};

type ActivityState = {
  entries: ActivityEntry[];
};

type ActivityResource = {
  Key: { feedId: string };
  State: ActivityState;
  Events: {
    ActivityRecorded: ActivityEntry;
  };
  Queries: {
    entries: ActivityEntry[];
    latest: ActivityEntry | null;
  };
  Commands: {
    record: {
      args: [entry: Pick<ActivityEntry, "kind" | "summary" | "sourceId">];
      event: "ActivityRecorded";
      error: "empty";
    };
  };
};

type AssistantCapabilities = {
  Assistant: {
    generate(args: {
      idempotencyKey: string;
      messages: Array<{ role: Message["role"]; text: string }>;
      onChunk: (text: string) => void;
    }): Promise<{ text: string }>;
  };
};

type ChatGenerationMessage = {
  role: Message["role"];
  text: string;
};

type GenerateResponseInput = {
  sessionId: string;
  userMessageId: string;
  messages: ChatGenerationMessage[];
};

type GenerateResponseOutput = {
  id: string;
  text: string;
  timestamp: number;
};

type ChatThreadScenario = {
  userSends(text: string): void;
  shouldBeGenerating(): void;
  shouldContainUserMessage(text: string): void;
};

type ChatScenarioVocabulary = {
  Chat: {
    emptyThread(sessionId?: string): ChatThreadScenario;
    thread(sessionId: string, state?: ChatState): ChatThreadScenario;
  };
};

type ActivityFeedScenario = {
  recordsMessage(summary: string): void;
  shouldHaveLatest(summary: string): void;
};

type ActivityScenarioVocabulary = {
  Activity: {
    emptyFeed(feedId?: string): ActivityFeedScenario;
    feed(feedId: string, state?: ActivityState): ActivityFeedScenario;
  };
};

type AssistantConversationScenario = {
  userSends(text: string): void;
  shouldBeProcessing(text: string): void;
};

type AssistantScenarioVocabulary = {
  Assistant: {
    conversation(
      sessionId?: string,
      feedId?: string,
    ): AssistantConversationScenario;
  };
};

type AssistantApp = {
  Actor: Actor;
  Use: {
    Chat: ChatSlice;
    Activity: ActivitySlice;
  };
  Runtimes: {
    ServerWorker: {
      Capabilities: {
        Assistant: true;
      };
    };
  };
  Services: {
    RecordChatActivity: {
      Runtime: "ServerWorker";
    };
  };
  Vocabulary: AssistantScenarioVocabulary;
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
        Activity: { path: "/activity" };
      };
    };
  };
};

type ChatSlice = {
  Actor: Actor;
  Resources: {
    chat: ChatResource;
  };
  Capabilities: AssistantCapabilities;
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
  Activities: {
    GenerateAssistantResponse: {
      Runtime: "ServerWorker";
      Input: GenerateResponseInput;
      Output: GenerateResponseOutput;
    };
  };
  Workflows: {
    GenerateResponse: {
      Input: GenerateResponseInput;
      Output: GenerateResponseOutput;
    };
  };
  UI: {
    Web: {
      Thread: { sessionId: string };
      Composer: { sessionId: string };
    };
  };
  Vocabulary: ChatScenarioVocabulary;
};

type ActivitySlice = {
  Actor: Actor;
  Resources: {
    activity: ActivityResource;
  };
  UI: {
    Web: {
      Feed: { feedId: string };
    };
  };
  Vocabulary: ActivityScenarioVocabulary;
};

const chatKey = { sessionId: "default" };
const activityKey = { feedId: "default" };

function emptyChatState(): ChatState {
  return {
    messages: [],
    status: "idle",
    streamingText: null,
    error: null,
  };
}

function emptyActivityState(): ActivityState {
  return {
    entries: [],
  };
}

function identify({ token }: { token: string }): Actor | null {
  if (token === "dev-root") return { id: "root", name: "Root", role: "admin" };
  if (token === "dev-worker")
    return { id: "worker", name: "Worker", role: "worker" };
  return null;
}

function chatGenerationWorkflowId(
  sessionId: string,
  userMessageId: string,
): string {
  return `Chat.GenerateResponse:${sessionId}:${userMessageId}`;
}

export const chatSlice = defineSlice<ChatSlice>({
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Assistant: true,
      },
    },
  },

  resources: {
    chat: {
      initial: emptyChatState(),

      events: {
        MessageSent({ state, payload }) {
          if (state.messages.some((message) => message.id === payload.id))
            return;
          state.messages.push({
            id: payload.id,
            role: "user",
            text: payload.text,
            timestamp: payload.timestamp,
          });
          state.status = "generating";
          state.streamingText = null;
          state.error = null;
        },

        GenerationChunk({ state, payload }) {
          state.streamingText = payload.text;
        },

        GenerationCompleted({ state, payload }) {
          if (state.messages.some((message) => message.id === payload.id))
            return;
          state.messages.push({
            id: payload.id,
            role: "assistant",
            text: payload.text,
            timestamp: payload.timestamp,
          });
          state.status = "idle";
          state.streamingText = null;
          state.error = null;
        },

        GenerationFailed({ state, payload }) {
          state.status = "error";
          state.streamingText = null;
          state.error = payload.message;
        },
      },

      queries: {
        messages({ state }) {
          return state.messages;
        },
        status({ state }) {
          return state.status;
        },
        streamingText({ state }) {
          return state.streamingText;
        },
        error({ state }) {
          return state.error;
        },
      },

      commands: {
        sendMessage(ctx, text) {
          const trimmed = text.trim();
          if (!trimmed) return ctx.fail("empty");
          return ctx.emit.MessageSent({
            id: ctx.id(),
            text: trimmed,
            timestamp: ctx.now(),
          });
        },

        streamChunk(ctx, text) {
          return ctx.emit.GenerationChunk({ text });
        },

        completeGeneration(ctx, data) {
          if (ctx.state.messages.some((message) => message.id === data.id)) {
            return ctx.fail("duplicate");
          }
          return ctx.emit.GenerationCompleted(data);
        },

        failGeneration(ctx, message) {
          return ctx.emit.GenerationFailed({ message });
        },
      },
    },
  },

  activities: {
    GenerateAssistantResponse: {
      runtime: "ServerWorker",
      requires: ["Assistant"],
      timeout: {
        startToCloseMs: 30_000,
      },
      retry: {
        maxAttempts: 3,
        backoffMs: 250,
      },
      async run({ Capabilities, Activity }, input) {
        const { text } = await Capabilities.Assistant.generate({
          idempotencyKey: Activity.idempotencyKey,
          messages: input.messages,
          onChunk() {},
        });

        return {
          id: Activity.idempotencyKey,
          text,
          timestamp: Date.now(),
        };
      },
    },
  },

  workflows: {
    GenerateResponse: {
      async run({ Activities }, input) {
        return Activities.GenerateAssistantResponse(input);
      },
    },
  },

  services: {
    GenerateResponse: {
      runtime: "ServerWorker",
      start({ Resources, Workflows }) {
        const chat = Resources.chat(chatKey);
        const running = new Set<string>();

        return chat.subscribe(({ messages, status }) => {
          const latestUserMessage = messages.findLast(
            (message) => message.role === "user",
          );
          if (!latestUserMessage || status !== "generating") return;
          if (running.has(latestUserMessage.id)) return;

          running.add(latestUserMessage.id);
          const input: GenerateResponseInput = {
            sessionId: chatKey.sessionId,
            userMessageId: latestUserMessage.id,
            messages: messages.map((message) => ({
              role: message.role,
              text: message.text,
            })),
          };

          Workflows.GenerateResponse(input, {
            workflowId: chatGenerationWorkflowId(
              input.sessionId,
              input.userMessageId,
            ),
          })
            .then(({ output }) => {
              void chat.completeGeneration(output);
            })
            .catch((error) => {
              void chat.failGeneration(
                error instanceof Error ? error.message : String(error),
              );
            })
            .finally(() => {
              running.delete(latestUserMessage.id);
            });
        });
      },
    },
  },

  ui: {
    Web: {
      Thread({ sessionId }, { Resources, UI }) {
        const chat = Resources.chat({ sessionId });

        return (
          <UI.Stack gap="md">
            <UI.View tone="neutral" border minHeight="280px">
              <UI.Show
                when={chat.messages.length > 0}
                fallback={<UI.Text tone="muted">No messages yet.</UI.Text>}
              >
                <UI.Stack gap="sm">
                  <UI.For each={chat.messages}>
                    {(message: Message) => (
                      <UI.View
                        tone={
                          message.role === "assistant" ? "assistive" : "neutral"
                        }
                        border
                      >
                        <UI.Text weight="strong" size="sm">
                          {message.role === "assistant" ? "Assistant" : "You"}
                        </UI.Text>
                        <UI.Text>{message.text}</UI.Text>
                      </UI.View>
                    )}
                  </UI.For>
                </UI.Stack>
              </UI.Show>
            </UI.View>
            <UI.Text tone={chat.error ? "danger" : "muted"}>
              {chatStatusText(chat)}
            </UI.Text>
          </UI.Stack>
        );
      },

      Composer({ sessionId }, { Resources, State, UI }) {
        const chat = Resources.chat({ sessionId });
        const draft = State.text("draft");
        const send = () => {
          const text = draft.value.trim();
          if (!text) return;
          void chat.sendMessage(text);
          draft.set("");
        };

        return (
          <UI.Form onSubmit={send}>
            <UI.Field
              value={draft}
              placeholder="Write a message"
              submitLabel="Send"
            />
            <UI.Button command="chat.send" onPress={send}>
              Send
            </UI.Button>
          </UI.Form>
        );
      },
    },
  },

  vocabulary({ Resources, Expect, Scenario }) {
    const thread = (
      sessionId: string,
      state?: ChatState,
    ): ChatThreadScenario => {
      const Thread = Resources.chat({ sessionId }, state);

      return {
        userSends(text) {
          Scenario.when(
            `the user sends "${text}" in chat thread "${sessionId}"`,
          );
          Thread.sendMessage(text);
        },
        shouldBeGenerating() {
          Scenario.then(`chat thread "${sessionId}" starts generating`);
          Expect(Thread.status).toBe("generating");
        },
        shouldContainUserMessage(text) {
          Scenario.then(
            `chat thread "${sessionId}" includes the user message "${text}"`,
          );
          Expect(Thread.messages).toSatisfy((messages) => {
            if (
              !messages.some(
                (message) => message.role === "user" && message.text === text,
              )
            ) {
              throw new Error(
                `Expected chat thread "${sessionId}" to include "${text}"`,
              );
            }
          });
        },
      };
    };

    return {
      Chat: {
        emptyThread(sessionId = chatKey.sessionId) {
          Scenario.given(`chat thread "${sessionId}" is empty`);
          return thread(sessionId, emptyChatState());
        },
        thread,
      },
    };
  },

  scenarios: {
    sendMessage({ Chat }) {
      const thread = Chat.emptyThread();
      thread.userSends("Hello from a colocated scenario");
      thread.shouldBeGenerating();
      thread.shouldContainUserMessage("Hello from a colocated scenario");
    },
  },
});

export const activitySlice = defineSlice<ActivitySlice>({
  resources: {
    activity: {
      initial: emptyActivityState(),

      events: {
        ActivityRecorded({ state, payload }) {
          if (state.entries.some((entry) => entry.id === payload.id)) return;
          state.entries.push(payload);
        },
      },

      queries: {
        entries({ state }) {
          return state.entries;
        },
        latest({ state }) {
          return state.entries[state.entries.length - 1] ?? null;
        },
      },

      commands: {
        record(ctx, entry) {
          if (!entry.summary.trim()) return ctx.fail("empty");
          if (
            entry.sourceId &&
            ctx.state.entries.some(
              (existing) => existing.sourceId === entry.sourceId,
            )
          )
            return;
          return ctx.emit.ActivityRecorded({
            id: entry.sourceId ?? ctx.id(),
            sourceId: entry.sourceId,
            kind: entry.kind,
            summary: entry.summary.trim(),
            timestamp: ctx.now(),
          });
        },
      },
    },
  },

  ui: {
    Web: {
      Feed({ feedId }, { Resources, UI }) {
        const activity = Resources.activity({ feedId });

        return (
          <UI.View tone="neutral" border>
            <UI.Stack gap="sm">
              <UI.Heading level={2}>Activity</UI.Heading>
              <UI.Show
                when={activity.entries.length > 0}
                fallback={<UI.Text tone="muted">No activity yet.</UI.Text>}
              >
                <UI.For each={activity.entries}>
                  {(entry: ActivityEntry) => (
                    <UI.Text tone="muted">{entry.summary}</UI.Text>
                  )}
                </UI.For>
              </UI.Show>
            </UI.Stack>
          </UI.View>
        );
      },
    },
  },

  vocabulary({ Resources, Expect, Scenario }) {
    const feed = (
      feedId: string,
      state?: ActivityState,
    ): ActivityFeedScenario => {
      const Feed = Resources.activity({ feedId }, state);

      return {
        recordsMessage(summary) {
          Scenario.when(`activity feed "${feedId}" records "${summary}"`);
          Feed.record({
            kind: "MessageSent",
            summary,
          });
        },
        shouldHaveLatest(summary) {
          Scenario.then(
            `activity feed "${feedId}" latest entry is "${summary}"`,
          );
          Expect(Feed.latest).toSatisfy((entry) => {
            if (!entry)
              throw new Error(
                `Expected activity feed "${feedId}" to have an entry`,
              );
            if (entry.summary !== summary) {
              throw new Error(
                `Expected activity feed "${feedId}" latest entry to be "${summary}"`,
              );
            }
          });
        },
      };
    };

    return {
      Activity: {
        emptyFeed(feedId = activityKey.feedId) {
          Scenario.given(`activity feed "${feedId}" is empty`);
          return feed(feedId, { entries: [] });
        },
        feed,
      },
    };
  },

  scenarios: {
    recordActivity({ Activity }) {
      const feed = Activity.emptyFeed();
      feed.recordsMessage("Hello from activity");
      feed.shouldHaveLatest("Hello from activity");
    },
  },
});

export const app = defineApp<AssistantApp>({
  name: "Task Assistant",
  identify,

  use: {
    Chat: chatSlice,
    Activity: activitySlice,
  },

  runtimes: {
    ServerWorker: {
      Capabilities: {
        Assistant: true,
      },
    },
  },

  services: {
    RecordChatActivity: {
      runtime: "ServerWorker",
      start({ Resources }) {
        const chat = Resources.chat(chatKey);
        const activity = Resources.activity(activityKey);
        const handled = new Set<string>();

        return chat.subscribe(({ messages }) => {
          for (const message of messages) {
            if (handled.has(message.id)) continue;
            handled.add(message.id);
            void activity.record({
              sourceId: message.id,
              kind:
                message.role === "assistant"
                  ? "GenerationCompleted"
                  : "MessageSent",
              summary: message.text,
            });
          }
        });
      },
    },
  },

  tokens: {
    color: {
      accent: "#226f54",
      assistiveSurface: "#eef7f1",
      assistiveBorder: "#cfe7d6",
    },
    space: {
      lg: "20px",
      xl: "32px",
    },
  },

  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view({ Chat, Activity, Navigation, UI }) {
            return (
              <UI.AppShell
                title="Task Assistant"
                subtitle="Composed from typed slices."
              >
                <UI.RouteView>
                  <UI.Stack gap="lg">
                    <UI.Stack direction="row" gap="sm">
                      <Navigation.Link route="Home">Chat</Navigation.Link>
                      <Navigation.Link route="Activity">
                        Activity
                      </Navigation.Link>
                    </UI.Stack>
                    <UI.Grid columns="minmax(0, 1fr) 280px" gap="lg">
                      <UI.View tone="neutral" border>
                        <UI.Stack gap="md">
                          <Chat.Thread sessionId={chatKey.sessionId} />
                          <Chat.Composer sessionId={chatKey.sessionId} />
                        </UI.Stack>
                      </UI.View>
                      <Activity.Feed feedId={activityKey.feedId} />
                    </UI.Grid>
                  </UI.Stack>
                </UI.RouteView>
              </UI.AppShell>
            );
          },
        },
        Activity: {
          path: "/activity",
          view({ Activity, Navigation, UI }) {
            return (
              <UI.AppShell title="Task Assistant" subtitle="Activity timeline">
                <UI.RouteView>
                  <UI.Stack gap="lg">
                    <UI.Stack direction="row" gap="sm">
                      <Navigation.Link route="Home">Chat</Navigation.Link>
                      <Navigation.Link route="Activity">
                        Activity
                      </Navigation.Link>
                    </UI.Stack>
                    <Activity.Feed feedId={activityKey.feedId} />
                  </UI.Stack>
                </UI.RouteView>
              </UI.AppShell>
            );
          },
        },
      },
    },
  },

  environments: {
    Local: {
      runtimes: {
        ServerWorker: {
          capabilities: {
            Assistant: {
              async generate({ messages, onChunk }) {
                const latest = messages[messages.length - 1]?.text ?? "";
                const text = `Verified response for "${latest}".`;
                await new Promise<void>((resolve) =>
                  setTimeout(resolve, 1_000),
                );
                onChunk(text);
                return { text };
              },
            },
          },
        },
      },
    },
  },

  vocabulary({ Chat, Activity, Scenario }) {
    return {
      Assistant: {
        conversation(
          sessionId = chatKey.sessionId,
          feedId = activityKey.feedId,
        ) {
          Scenario.given(`assistant conversation "${sessionId}" is ready`);
          const thread = Chat.emptyThread(sessionId);
          const feed = Activity.emptyFeed(feedId);

          return {
            userSends(text) {
              thread.userSends(text);
              feed.recordsMessage(text);
            },
            shouldBeProcessing(text) {
              thread.shouldBeGenerating();
              thread.shouldContainUserMessage(text);
              feed.shouldHaveLatest(text);
            },
          };
        },
      },
    };
  },

  scenarios: {
    composedChatAndActivity({ Assistant, Web }) {
      Web.route("Home").shouldHavePath("/");
      Web.route("Activity").shouldHavePath("/activity");

      const conversation = Assistant.conversation();
      conversation.userSends("Verify app composition");
      conversation.shouldBeProcessing("Verify app composition");
    },
  },
});

function chatStatusText(
  chat: Pick<ChatState, "status" | "streamingText" | "error">,
): string {
  if (chat.streamingText) return chat.streamingText;
  if (chat.status === "generating") return "Assistant is thinking";
  if (chat.error) return `Error: ${chat.error}`;
  return "Ready";
}

export default app;
