import {
  defineApp,
  defineSlice,
  type Client,
  type CommandCtx,
  type ResourceSpec,
  type ScenarioCtx,
  type Slice,
  type VocabularyCtx,
} from "framework/core";
import { model } from "framework/ui/state";
import { Button, Text, type UIComponent } from "framework/ui";

type TypeSurfaceActor = {
  id: string;
};

type TypeSurfaceResource = {
  Key: { id: string };
  State: { title: string };
  Sync: {
    Topology: "clientServer";
    Authority: "server";
    Consistency: "strong";
    Latency: "interactive";
  };
  Access: {
    Read: "actor";
    Command: "actor";
    Signal: "actor";
    Stream: "actor";
  };
  Events: {
    Renamed: { title: string };
  };
  Signals: {
    Highlight: { color: string };
  };
  Streams: {
    CursorTrail: {
      Open: { color: string };
      Chunk: { line: number; col: number };
      Close: { reason: string };
    };
  };
  Queries: {
    title: string;
  };
  Commands: {
    rename: {
      args: [title: string];
      event: "Renamed";
      error: never;
    };
  };
};

type ItemScenario = {
  renameTo(title: string): void;
  shouldBeNamed(title: string): void;
};

type TypeSurfaceVocabulary = {
  Items: {
    item(id: string): ItemScenario;
  };
};

type TypeSurfaceApp = {
  Actor: TypeSurfaceActor;
  Resources: {
    items: TypeSurfaceResource;
  };
  Vocabulary: TypeSurfaceVocabulary;
  Capabilities: {
    Search: {
      index(id: string): Promise<void>;
    };
  };
  Services: {
    IndexItem: true;
  };
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
        Item: { path: "/items/:itemId"; query: { tab?: string; page?: number } };
        Search: { path: "/search"; query: { q?: string } };
      };
    };
  };
};

type WidgetApp = {
  Use: {
    Widgets: WidgetSlice;
  };
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
};

type ComposedUiApp = {
  Use: {
    Layout: LayoutSlice;
  };
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
};

type CapabilitySlice = {
  Capabilities: {
    Search: {
      index(id: string): Promise<void>;
    };
  };
  Runtimes: {
    ServerWorker: {
      Capabilities: {
        Search: true;
      };
    };
  };
  Services: {
    Index: {
      Runtime: "ServerWorker";
    };
  };
};

type CapabilityDerivedApp = {
  Use: {
    Search: CapabilitySlice;
  };
  Capabilities: {
    Email: {
      send(id: string): Promise<void>;
    };
  };
  Runtimes: {
    ServerWorker: {
      Capabilities: {
        Email: true;
        Search: true;
      };
    };
  };
  Services: {
    Notify: {
      Runtime: "ServerWorker";
    };
  };
};

type DurableApp = {
  Actor: TypeSurfaceActor;
  Capabilities: {
    Search: {
      index(id: string): Promise<void>;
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
      Output: { ok: true };
    };
  };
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

type WidgetSlice = {
  UI: {
    Web: {
      Card: { label: string };
    };
  };
};

type SharedWidgetSlice = {
  UI: {
    Web: {
      Badge: { label: string };
    };
  };
};

type LayoutSlice = {
  Use: {
    Widgets: SharedWidgetSlice;
  };
  UI: {
    Web: {
      Panel: {};
    };
  };
};

type SelfContainedUiSlice = {
  UI: {
    Web: {
      Label: { text: string };
      Card: { label: string };
    };
  };
};

type ItemSlice = {
  Actor: TypeSurfaceActor;
  Resources: {
    items: TypeSurfaceResource;
  };
  Vocabulary: TypeSurfaceVocabulary;
};

type NamedActorSlice = {
  Actor: {
    id: string;
    name: string;
  };
};

type ProductVocabulary = {
  Product: {
    item(id: string): ItemScenario;
  };
};

type ProductApp = {
  Actor: TypeSurfaceActor;
  Use: {
    Items: ItemSlice;
  };
  Vocabulary: ProductVocabulary;
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
};

type ParentItemSlice = {
  Actor: TypeSurfaceActor;
  Use: {
    Items: ItemSlice;
  };
  Vocabulary: {
    ParentItems: {
      item(id: string): ItemScenario;
    };
  };
};

type NestedItemApp = {
  Actor: TypeSurfaceActor;
  Use: {
    Parent: ParentItemSlice;
  };
};

type DeepLeafSlice = {
  Actor: TypeSurfaceActor;
  Resources: {
    items: TypeSurfaceResource;
  };
  Capabilities: {
    Search: {
      index(id: string): Promise<void>;
    };
  };
  Runtimes: {
    ServerWorker: {
      Capabilities: {
        Search: true;
      };
    };
  };
  Services: {
    Index: {
      Runtime: "ServerWorker";
    };
  };
  UI: {
    Web: {
      Badge: { label: string };
    };
  };
  Vocabulary: {
    Leaf: {
      item(id: string): ItemScenario;
    };
  };
  Scenarios: {
    leafSmoke: unknown;
  };
};

type DeepMiddleSlice = {
  Actor: TypeSurfaceActor;
  Use: {
    Leaf: DeepLeafSlice;
  };
  UI: {
    Web: {
      Panel: { label: string };
    };
  };
  Vocabulary: {
    Middle: {
      item(id: string): ItemScenario;
    };
  };
  Scenarios: {
    middleSmoke: unknown;
  };
};

type DeepRootSlice = {
  Actor: TypeSurfaceActor;
  Use: {
    Middle: DeepMiddleSlice;
  };
  UI: {
    Web: {
      Shell: { title: string };
    };
  };
  Vocabulary: {
    Root: {
      item(id: string): ItemScenario;
    };
  };
  Scenarios: {
    rootSmoke: unknown;
  };
};

type DeepNestedApp = {
  Actor: TypeSurfaceActor;
  Use: {
    Root: DeepRootSlice;
  };
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
};

const unknownAppSection = defineApp<{
  Actor: TypeSurfaceActor;
  Platfrms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
}>(
  // @ts-expect-error spec section names are closed over the product language vocabulary.
  {
    identify: () => ({ id: "typo" }),
  },
);

const appWithTopLevelComponents = defineApp<{
  Actor: TypeSurfaceActor;
  Components: {
    Card: UIComponent<{ label: string }>;
  };
}>(
  // @ts-expect-error components are inferred from used slices, not declared as an app section.
  {
    identify: () => ({ id: "components" }),
  },
);

const appWithSliceOnlyUi = defineApp<{
  UI: {
    Web: {
      Card: { label: string };
    };
  };
}>(
  // @ts-expect-error UI components belong to slices; apps define platform entrypoints.
  {},
);

const appMissingDeclaredPlatforms = defineApp<{
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
}>(
  // @ts-expect-error declared app platform entrypoints require matching implementation.
  {},
);

const appWithUndeclaredUse = defineApp<{}>(
  {
    // @ts-expect-error slice composition must start in the app type's `Use` section.
    use: {
      Widgets: {} as Slice<WidgetSlice>,
    },
  },
);

const unknownSliceSection = defineSlice<{
  UI: {
    Web: {
      Card: { label: string };
    };
  };
  Vocablary: TypeSurfaceVocabulary;
}>(
  // @ts-expect-error slice spec section names reject typos even when other sections are valid.
  {
    ui: {
      Web: {
        Card({ label }) {
          return <Text>{label}</Text>;
        },
      },
    },
  },
);

const sliceWithAppOnlyPlatforms = defineSlice<{
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
      };
    };
  };
}>(
  // @ts-expect-error platform entrypoints belong to apps, not reusable slices.
  {},
);

const sliceMissingDeclaredUi = defineSlice<{
  UI: {
    Web: {
      Card: { label: string };
    };
  };
}>(
  // @ts-expect-error declared slice UI requires matching implementation.
  {},
);

const sliceWithUndeclaredResource = defineSlice<{}>(
  {
    // @ts-expect-error resource implementation must start in the slice type's `Resources` section.
    resources: {
      items: {} as never,
    },
  },
);

const sliceMissingDeclaredUse = defineSlice<{
  Use: {
    Widgets: WidgetSlice;
  };
}>(
  // @ts-expect-error declared slice dependencies require matching `use` composition.
  {},
);

const missingCustomActorIdentify = defineApp<{
  Actor: TypeSurfaceActor;
}>(
  // @ts-expect-error apps that declare a custom actor shape must provide identity.
  {},
);

const namedActorSlice = defineSlice<NamedActorSlice>({});

const appWithIncompatibleSliceActor = defineApp<{
  Actor: TypeSurfaceActor;
  Use: {
    Secure: NamedActorSlice;
  };
}>({
  identify: () => ({ id: "user" }),
  use: {
    // @ts-expect-error app actors must include the actor shape required by every used slice.
    Secure: namedActorSlice,
  },
});

const resourceNameCasing = defineSlice<{
  Resources: {
    Items: TypeSurfaceResource;
  };
}>(
  // @ts-expect-error resource names are lower camel.
  {
    resources: {
      Items: {
        initial: { title: "" },
        events: {
          Renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        signals: {
          Highlight() {},
        },
        streams: {
          CursorTrail: {},
        },
        queries: {
          title({ state }) {
            return state.title;
          },
        },
        commands: {
          rename(ctx, title) {
            ctx.emit.Renamed({ title });
          },
        },
      },
    },
  },
);

const commandNameCasing = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Queries: { title: string };
      Commands: {
        Rename: { args: [title: string]; event: "Renamed"; error: never };
      };
    };
  };
}>(
  // @ts-expect-error command names are lower camel.
  {
    resources: {
      items: {
        initial: { title: "" },
        events: {
          Renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        queries: {
          title({ state }) {
            return state.title;
          },
        },
        commands: {
          Rename(ctx, title) {
            ctx.emit.Renamed({ title });
          },
        },
      },
    },
  },
);

const queryNameCasing = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Queries: { Title: string };
      Commands: {
        rename: { args: [title: string]; event: "Renamed"; error: never };
      };
    };
  };
}>(
  // @ts-expect-error query names are lower camel.
  {
    resources: {
      items: {
        initial: { title: "" },
        events: {
          Renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        queries: {
          Title({ state }) {
            return state.title;
          },
        },
        commands: {
          rename(ctx, title) {
            ctx.emit.Renamed({ title });
          },
        },
      },
    },
  },
);

const eventNameCasing = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { renamed: { title: string } };
      Queries: { title: string };
      Commands: {
        rename: { args: [title: string]; event: "renamed"; error: never };
      };
    };
  };
}>(
  // @ts-expect-error event names are PascalCase.
  {
    resources: {
      items: {
        initial: { title: "" },
        events: {
          renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        queries: {
          title({ state }) {
            return state.title;
          },
        },
        commands: {
          rename(ctx, title) {
            ctx.emit.renamed({ title });
          },
        },
      },
    },
  },
);

const signalNameCasing = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Signals: { highlighted: { color: string } };
      Queries: { title: string };
      Commands: {
        rename: { args: [title: string]; event: "Renamed"; error: never };
      };
    };
  };
}>(
  // @ts-expect-error signal names are PascalCase.
  {
    resources: {
      items: {
        initial: { title: "" },
        events: {
          Renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        signals: {
          highlighted() {},
        },
        queries: {
          title({ state }) {
            return state.title;
          },
        },
        commands: {
          rename(ctx, title) {
            ctx.emit.Renamed({ title });
          },
        },
      },
    },
  },
);

const streamNameCasing = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Streams: { cursorTrail: { Chunk: { line: number; col: number } } };
      Queries: { title: string };
      Commands: {};
    };
  };
}>(
  // @ts-expect-error stream names are PascalCase.
  {
    resources: {
      items: {
        initial: { title: "" },
        events: {
          Renamed({ state, payload }) {
            state.title = payload.title;
          },
        },
        streams: {
          cursorTrail: {},
        },
        queries: {
          title({ state }) {
            return state.title;
          },
        },
        commands: {},
      },
    },
  },
);

const missingDeclaredSignals = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Signals: { Highlight: { color: string } };
      Queries: { title: string };
      Commands: {};
    };
  };
}>({
  resources: {
    // @ts-expect-error declared signals require matching runtime handlers.
    items: {
      initial: { title: "" },
      events: {
        Renamed({ state, payload }) {
          state.title = payload.title;
        },
      },
      queries: {
        title({ state }) {
          return state.title;
        },
      },
      commands: {},
    },
  },
});

const missingDeclaredStreams = defineSlice<{
  Resources: {
    items: {
      Key: { id: string };
      State: { title: string };
      Events: { Renamed: { title: string } };
      Streams: { CursorTrail: { Chunk: { line: number; col: number } } };
      Queries: { title: string };
      Commands: {};
    };
  };
}>({
  resources: {
    // @ts-expect-error declared streams require matching runtime handlers.
    items: {
      initial: { title: "" },
      events: {
        Renamed({ state, payload }) {
          state.title = payload.title;
        },
      },
      queries: {
        title({ state }) {
          return state.title;
        },
      },
      commands: {},
    },
  },
});

type InvalidSyncHintResource = {
  Key: { id: string };
  State: { title: string };
  Sync: {
    Topology: "globalCluster";
  };
  Events: { Renamed: { title: string } };
  Queries: { title: string };
  Commands: {};
};

// @ts-expect-error sync hints are a closed semantic vocabulary.
const invalidResourceSyncHint: InvalidSyncHintResource extends ResourceSpec ? true : false = true;

type InvalidAccessHintResource = {
  Key: { id: string };
  State: { title: string };
  Access: {
    Command: "role";
  };
  Events: { Renamed: { title: string } };
  Queries: { title: string };
  Commands: {};
};

// @ts-expect-error access hints describe policy source, not an auth model.
const invalidResourceAccessHint: InvalidAccessHintResource extends ResourceSpec ? true : false =
  true;

const activityNameCasing = defineSlice<{
  Activities: {
    indexItem: {
      Input: { id: string };
      Output: void;
    };
  };
}>(
  // @ts-expect-error activity names are PascalCase.
  {
    activities: {
      indexItem: {
        run() {},
      },
    },
  },
);

const serviceNameCasing = defineSlice<{
  Services: {
    syncItems: true;
  };
}>(
  // @ts-expect-error service names are PascalCase.
  {
    services: {
      syncItems: {
        start() {},
      },
    },
  },
);

const runtimeNameCasing = defineSlice<{
  Runtimes: {
    serverWorker: {
      Capabilities: {};
    };
  };
}>(
  // @ts-expect-error runtime names are PascalCase.
  {
    runtimes: {
      serverWorker: {
        Capabilities: {},
      },
    },
  },
);

const capabilityNameCasing = defineSlice<{
  Capabilities: {
    search: {
      index(id: string): Promise<void>;
    };
  };
}>(
  // @ts-expect-error capability names are PascalCase.
  {},
);

const vocabularyNameCasing = defineSlice<{
  Vocabulary: {
    items: TypeSurfaceVocabulary["Items"];
  };
}>(
  // @ts-expect-error vocabulary namespaces are PascalCase.
  {
    vocabulary() {
      return {
        items: {
          item(id: string) {
            void id;
            return {
              renameTo() {},
              shouldBeNamed() {},
            };
          },
        },
      };
    },
  },
);

const useNameCasing = defineApp<{
  Use: {
    widgets: WidgetSlice;
  };
}>(
  // @ts-expect-error used slice namespaces are PascalCase.
  {
    use: {
      widgets: {} as Slice<WidgetSlice>,
    },
  },
);

const workflowNameCasing = defineSlice<{
  Workflows: {
    refreshItem: {
      Input: { id: string };
      Output: void;
    };
  };
}>(
  // @ts-expect-error workflow names are PascalCase.
  {
    workflows: {
      refreshItem: {
        run() {},
      },
    },
  },
);

const webComponentNameCasing = defineSlice<{
  UI: {
    Web: {
      card: { label: string };
    };
  };
}>(
  // @ts-expect-error Web component names are PascalCase.
  {
    ui: {
      Web: {
        card({ label }) {
          return <Text>{label}</Text>;
        },
      },
    },
  },
);

const typeSurfaceApp = defineApp<TypeSurfaceApp>({
  identify: () => ({ id: "typecheck" }),
  resources: {
    items: {
      initial: { title: "" },
      events: {
        Renamed({ state, payload }) {
          state.title = payload.title;
        },
      },
      signals: {
        Highlight() {},
      },
      streams: {
        CursorTrail: {},
      },
      queries: {
        title({ state }) {
          return state.title;
        },
      },
      commands: {
        rename(
          ctx: CommandCtx<
            TypeSurfaceApp,
            TypeSurfaceResource,
            TypeSurfaceResource["Commands"]["rename"]
          >,
          title,
        ) {
          ctx.emit.Renamed({ title });
        },
      },
    },
  },
  services: {
    IndexItem: {
      requires: ["Search"],
      start({ Capabilities }) {
        void Capabilities.Search.index("item-1");

        // @ts-expect-error capabilities are typed from the app surface.
        Capabilities.Email.send("item-1");
      },
    },
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view: () => <Text>Home</Text>,
        },
        Item: {
          path: "/items/:itemId",
          view({ Navigation, Params, Query }) {
            const itemId: string = Params.itemId;
            const href: string = Navigation.href("Item", { itemId });
            const tab: string | undefined = Query.tab;
            const page: string | undefined = Query.page;
            Navigation.Link({
              route: "Item",
              params: { itemId },
              query: { tab, page: 2 },
              children: "Item",
            });
            Navigation.href("Item", { itemId }, { query: { tab: "details", page: 2 } });
            Navigation.go("Item", { itemId }, { query: { tab: "details" } });
            Navigation.replace("Item", { itemId });
            Navigation.href("Search", { query: { q: "assistant" } });
            Navigation.Link({
              route: "Search",
              query: { q: "assistant" },
              children: "Search",
            });

            // @ts-expect-error only route params from the path are exposed.
            Params.missing;

            // @ts-expect-error only query keys from the route surface are exposed.
            Query.missing;

            // @ts-expect-error param routes require params.
            Navigation.href("Item");

            // @ts-expect-error non-param routes do not accept params.
            Navigation.href("Home", {});

            // @ts-expect-error route params are exact and string-valued.
            Navigation.href("Item", { itemId: 123 });

            // @ts-expect-error Link also requires params for param routes.
            Navigation.Link({ route: "Item", children: "Item" });

            // @ts-expect-error query keys are exact.
            Navigation.href("Search", { query: { missing: "x" } });

            // @ts-expect-error query values follow the route query type.
            Navigation.href("Search", { query: { q: 123 } });

            return <Text>{href}</Text>;
          },
        },
        Search: {
          path: "/search",
          view({ Query }) {
            const q: string | undefined = Query.q;
            return <Text>{q}</Text>;
          },
        },
      },
    },
  },
  vocabulary({ Resources, Expect }) {
    return {
      Items: {
        item(id) {
          const Item = Resources.items({ id });
          return {
            renameTo(title) {
              Item.rename(title);
            },
            shouldBeNamed(title) {
              Expect(Item.title).toBe(title);
            },
          };
        },
      },
    };
  },
  scenarios: {
    renameItem({ Items, Web }) {
      Web.route("Home").shouldHavePath("/");
      Web.route("Item").shouldHavePath("/items/:itemId");
      const item = Items.item("item-1");
      item.renameTo("Next");
      item.shouldBeNamed("Next");
    },
  },
});

const itemSlice = defineSlice<ItemSlice>({
  resources: {
    items: {
      initial: { title: "" },
      events: {
        Renamed({ state, payload }) {
          state.title = payload.title;
        },
      },
      signals: {
        Highlight() {},
      },
      streams: {
        CursorTrail: {},
      },
      queries: {
        title({ state }) {
          return state.title;
        },
      },
      commands: {
        rename(ctx, title) {
          ctx.emit.Renamed({ title });
        },
      },
    },
  },
  vocabulary({ Resources, Expect }) {
    return {
      Items: {
        item(id) {
          const Item = Resources.items({ id });
          return {
            renameTo(title) {
              Item.rename(title);
            },
            shouldBeNamed(title) {
              Expect(Item.title).toBe(title);
            },
          };
        },
      },
    };
  },
});

const parentItemSlice = defineSlice<ParentItemSlice>({
  use: {
    Items: itemSlice,
  },
  vocabulary({ Items }) {
    return {
      ParentItems: {
        item(id) {
          return Items.item(id);
        },
      },
    };
  },
});

const nestedItemApp = defineApp<NestedItemApp>({
  identify: () => ({ id: "nested-user" }),
  use: {
    Parent: parentItemSlice,
  },
  scenarios: {
    nestedSliceVocabulary({ Items, ParentItems }) {
      Items.item("item-1").renameTo("Child vocabulary is inherited");
      ParentItems.item("item-2").renameTo("Parent vocabulary is available");

      // @ts-expect-error only composed vocabulary namespaces are visible.
      Missing.item("item-3");
    },
  },
});

declare const nestedClient: Client<NestedItemApp>;
nestedClient.items({ id: "item-1" }).rename("Nested resource");

// @ts-expect-error nested resource clients preserve key types.
nestedClient.items({ id: 123 });

const resourceStateAlias = defineSlice<ItemSlice>({
  resources: {
    items: {
      // @ts-expect-error resources use `initial`; `state` is only the type-level section name.
      state: { title: "" },
      events: {
        Renamed({ state, payload }) {
          state.title = payload.title;
        },
      },
      signals: {
        Highlight() {},
      },
      streams: {
        CursorTrail: {},
      },
      queries: {
        title({ state }) {
          return state.title;
        },
      },
      commands: {
        rename(ctx, title) {
          ctx.emit.Renamed({ title });
        },
      },
    },
  },
});

const appVocabularyComposition = defineApp<ProductApp>({
  identify: () => ({ id: "product-user" }),
  use: {
    Items: itemSlice,
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view: () => <Text>Home</Text>,
        },
      },
    },
  },
  vocabulary({ Items }) {
    const item = Items.item("probe");
    item.renameTo("Ready");

    // @ts-expect-error app vocabulary only receives vocabularies from used slices.
    Items.missing("probe");

    // @ts-expect-error unrelated slice vocabulary is not available.
    Messages.thread("probe");

    return {
      Product: {
        item(id) {
          return Items.item(id);
        },
      },
    };
  },
  scenarios: {
    productRename({ Product, Items }) {
      const item = Product.item("item-1");
      item.renameTo("Composed");
      item.shouldBeNamed("Composed");
      Items.item("item-2").renameTo("Slice vocabulary still available");

      // @ts-expect-error scenarios receive declared product vocabulary, not unknown namespaces.
      Messages.thread("missing");
    },
  },
});

const widgetSlice = defineSlice<WidgetSlice>({
  ui: {
    Web: {
      Card({ label }) {
        return <Text>{label}</Text>;
      },
    },
  },
});

const sharedWidgetSlice = defineSlice<SharedWidgetSlice>({
  ui: {
    Web: {
      Badge({ label }) {
        return <Text>{label}</Text>;
      },
    },
  },
});

const layoutSlice = defineSlice<LayoutSlice>({
  use: {
    Widgets: sharedWidgetSlice,
  },
  ui: {
    Web: {
      Panel(_props, { Widgets }) {
        return <Widgets.Badge label="Nested component" />;
      },
    },
  },
});

const selfContainedUiSlice = defineSlice<SelfContainedUiSlice>({
  ui: {
    Web: {
      Label({ text }) {
        return <Text>{text}</Text>;
      },
      Card({ label }, { Self, State }) {
        const selected = State.boolean("selected");
        selected.set(true);

        // @ts-expect-error component state keeps its model value type.
        selected.set("yes");

        return <Self.Label text={label} />;
      },
    },
  },
});

const deepLeafSlice = defineSlice<DeepLeafSlice>({
  resources: {
    items: itemSlice.def.resources.items,
  },
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Search: true,
      },
    },
  },
  services: {
    Index: {
      runtime: "ServerWorker",
      requires: ["Search"],
      start({ Capabilities }) {
        void Capabilities.Search.index("item-1");
      },
    },
  },
  ui: {
    Web: {
      Badge({ label }) {
        return <Text>{label}</Text>;
      },
    },
  },
  vocabulary({ Resources, Expect }) {
    return {
      Leaf: {
        item(id) {
          const Item = Resources.items({ id });
          return {
            renameTo(title) {
              Item.rename(title);
            },
            shouldBeNamed(title) {
              Expect(Item.title).toBe(title);
            },
          };
        },
      },
    };
  },
  scenarios: {
    leafSmoke({ Leaf }) {
      Leaf.item("leaf").renameTo("Leaf");
    },
  },
});

const deepMiddleSlice = defineSlice<DeepMiddleSlice>({
  use: {
    Leaf: deepLeafSlice,
  },
  ui: {
    Web: {
      Panel({ label }, { Leaf }) {
        return <Leaf.Badge label={label} />;
      },
    },
  },
  vocabulary({ Leaf }) {
    return {
      Middle: {
        item(id) {
          return Leaf.item(id);
        },
      },
    };
  },
  scenarios: {
    middleSmoke({ Middle }) {
      Middle.item("middle").renameTo("Middle");
    },
  },
});

const deepRootSlice = defineSlice<DeepRootSlice>({
  use: {
    Middle: deepMiddleSlice,
  },
  ui: {
    Web: {
      Shell({ title }, { Middle }) {
        return <Middle.Panel label={title} />;
      },
    },
  },
  vocabulary({ Middle }) {
    return {
      Root: {
        item(id) {
          return Middle.item(id);
        },
      },
    };
  },
  scenarios: {
    rootSmoke({ Root }) {
      Root.item("root").renameTo("Root");
    },
  },
});

const deepNestedApp = defineApp<DeepNestedApp>({
  identify: () => ({ id: "deep" }),
  use: {
    Root: deepRootSlice,
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view({ Root }) {
            return <Root.Shell title="Deep" />;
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
            Search: {
              async index(id) {
                const typed: string = id;
                void typed;
              },
            },
          },
        },
      },
    },
  },
  scenarios: {
    deepVocabulary({ Leaf, Middle, Root }) {
      Leaf.item("leaf").renameTo("Leaf");
      Middle.item("middle").renameTo("Middle");
      Root.item("root").renameTo("Root");
    },
  },
});

declare const deepClient: Client<DeepNestedApp>;
deepClient.items({ id: "deep" }).rename("Deep resource");

const capabilitySlice = defineSlice<CapabilitySlice>({
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Search: true,
      },
    },
  },
  services: {
    Index: {
      runtime: "ServerWorker",
      requires: ["Search"],
      start({ Capabilities }) {
        void Capabilities.Search.index("item-1");

        // @ts-expect-error slice services only receive declared capabilities.
        Capabilities.Email.send("item-1");
      },
    },
  },
});

const invalidRuntimeCapabilityRequirement = defineSlice<CapabilitySlice>({
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Search: true,
      },
    },
  },
  services: {
    Index: {
      runtime: "ServerWorker",
      // @ts-expect-error services can require only capabilities available in their runtime.
      requires: ["Email"],
      start({ Capabilities }) {
        void Capabilities.Search.index("item-1");
      },
    },
  },
});

const capabilityDerivedApp = defineApp<CapabilityDerivedApp>({
  use: {
    Search: capabilitySlice,
  },
  runtimes: {
    ServerWorker: {
      Capabilities: {
        Email: true,
        Search: true,
      },
    },
  },
  services: {
    Notify: {
      runtime: "ServerWorker",
      requires: ["Email", "Search"],
      start({ Capabilities }) {
        void Capabilities.Email.send("item-1");
        void Capabilities.Search.index("item-1");

        // @ts-expect-error composed app services only receive declared or inherited capabilities.
        Capabilities.Sms.send("item-1");
      },
    },
  },
  environments: {
    Local: {
      runtimes: {
        ServerWorker: {
          capabilities: {
            Search: {
              async index(id) {
                const typed: string = id;
                void typed;
              },
            },
            Email: {
              async send(id) {
                const typed: string = id;
                void typed;
              },
            },

            // @ts-expect-error app environments only receive declared or inherited capabilities.
            Sms: {
              send() {},
            },
          },
        },
      },
    },
  },
});

const durableApp = defineApp<DurableApp>({
  identify: () => ({ id: "durable" }),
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
        startToCloseMs: 1000,
        heartbeatMs: 100,
      },
      retry: {
        maxAttempts: 3,
        backoffMs: 50,
      },
      async run({ Activity, Capabilities }, input) {
        const id: string = input.id;
        const attempt: number = Activity.attempt;
        Activity.heartbeat({ id });
        void attempt;
        await Capabilities.Search.index(id);

        // @ts-expect-error activity input is typed.
        input.missing;

        return { ok: true };
      },
    },
  },
  workflows: {
    RefreshItem: {
      async run(ctx, input) {
        const id: string = input.id;
        const version: number = ctx.Workflow.version("refresh-policy", 2);
        void version;
        const result: { ok: true } = await ctx.Activities.IndexItem({ id });

        // @ts-expect-error workflow activities preserve input types.
        await ctx.Activities.IndexItem({ id: 123 });

        // @ts-expect-error workflow version markers require numeric current versions.
        ctx.Workflow.version("refresh-policy", "2");

        // @ts-expect-error workflows do not receive direct host capabilities.
        ctx.Capabilities.Search.index(id);

        return result;
      },
    },
  },
  services: {
    TriggerRefresh: {
      runtime: "ServerWorker",
      async start({ Workflows }) {
        const run = await Workflows.RefreshItem({ id: "item-1" });
        const output: { ok: true } = run.output;
        const stableRun = await Workflows.RefreshItem(
          { id: "item-2" },
          { workflowId: "refresh:item-2" },
        );
        const stableOutput: { ok: true } = stableRun.output;
        void output;
        void stableOutput;

        // @ts-expect-error workflow run options are typed.
        await Workflows.RefreshItem({ id: "item-3" }, { workflowId: 123 });

        // @ts-expect-error service workflow callers preserve workflow input types.
        await Workflows.RefreshItem({ id: 123 });

        // @ts-expect-error unknown workflows are not exposed to services.
        await Workflows.MissingWorkflow({ id: "item-1" });
      },
    },
  },
});

const componentInferenceApp = defineApp<WidgetApp>({
  use: {
    Widgets: widgetSlice,
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view({ Widgets }) {
            const valid = <Widgets.Card label="Reusable" />;

            // @ts-expect-error component props are inferred from slice UI without Components.
            const missingProp = <Widgets.Card />;

            // @ts-expect-error unknown component names are rejected.
            const missingComponent = <Widgets.List />;

            return valid;
          },
        },
      },
    },
  },
});

const crossSliceComponentApp = defineApp<ComposedUiApp>({
  use: {
    Layout: layoutSlice,
  },
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view(ctx) {
            const panel = ctx.Layout.Panel({});

            // @ts-expect-error nested slice components stay internal unless the app uses that slice directly.
            ctx.Widgets.Badge({ label: "Hidden" });

            return panel;
          },
        },
      },
    },
  },
});

const TypeSurfaceComponent: UIComponent<{ id: string }> = ({ id }) => <Text>{id}</Text>;
const _validPrimitive = <Button onPress={() => {}}>Save</Button>;
const _validComponent = <TypeSurfaceComponent id="item-1" />;
const _homeRoute = typeSurfaceApp.def.routes?.Home;
const _itemRoute = typeSurfaceApp.def.routes?.Item;

// @ts-expect-error onPress must be a function.
const _invalidPrimitive = <Button onPress="save">Save</Button>;

// @ts-expect-error required component props are enforced.
const _invalidComponent = <TypeSurfaceComponent />;

// @ts-expect-error route names are inferred from the app type.
const _missingRoute = typeSurfaceApp.def.routes?.Settings;

const draft = model.text("");
draft.set("hello");

// @ts-expect-error local text state only accepts strings.
draft.set(123);

declare const client: Client<TypeSurfaceApp>;
client.items({ id: "item-1" }).rename("Next");
client.items({ id: "item-1" }).send.Highlight({ color: "gold" });
const stopHighlight = client.items({ id: "item-1" }).on.Highlight((signal) => {
  const key: string = signal.key.id;
  const actorId: string = signal.actor.id;
  const name: "Highlight" = signal.name;
  const color: string = signal.payload.color;
  void key;
  void actorId;
  void name;
  void color;
});
const trail = client.items({ id: "item-1" }).open.CursorTrail({ color: "gold" });
if (trail) {
  const streamName: "CursorTrail" = trail.name;
  trail.push({ line: 1, col: 2 });
  trail.close({ reason: "done" });
  void streamName;
}
const stopTrail = client.items({ id: "item-1" }).watch.CursorTrail((event) => {
  const key: string = event.key.id;
  const actorId: string = event.actor.id;
  const streamId: string = event.streamId;
  if (event.kind === "chunk") {
    const line: number = event.payload.line;
    const seq: number = event.seq;
    void line;
    void seq;
  }
  void key;
  void actorId;
  void streamId;
});
stopTrail();

// @ts-expect-error resource keys are typed.
client.items({ id: 123 });

// @ts-expect-error resource command args are typed.
client.items({ id: "item-1" }).rename(123);

// @ts-expect-error signal payloads are typed.
client.items({ id: "item-1" }).send.Highlight({ color: 123 });

// @ts-expect-error unknown signals are rejected.
client.items({ id: "item-1" }).send.Missing({ color: "gold" });

// @ts-expect-error stream open payloads are typed.
client.items({ id: "item-1" }).open.CursorTrail({ color: 123 });

const badTrail = client.items({ id: "item-1" }).open.CursorTrail({ color: "gold" });
if (badTrail) {
  // @ts-expect-error stream chunks are typed.
  badTrail.push({ line: "one", col: 2 });
}

// @ts-expect-error unknown streams are rejected.
client.items({ id: "item-1" }).open.Missing({ color: "gold" });

function assertVocabularyTypes({ Resources, Expect }: VocabularyCtx<TypeSurfaceApp>) {
  const Item = Resources.items({ id: "item-1" });
  Item.rename("Next");
  Expect(Item.title).toBe("Next");

  // @ts-expect-error unknown resources are rejected.
  Resources.messages({ id: "item-1" });

  // @ts-expect-error unknown commands are rejected.
  Item.delete();

  // @ts-expect-error expectations preserve the actual value type.
  Expect(Item.title).toBe(123);
}

async function assertWorkflowVocabularyTypes({ Workflows, Expect }: VocabularyCtx<DurableApp>) {
  const run = await Workflows.RefreshItem({ id: "item-1" });
  Expect(run.output).toEqual({ ok: true });

  // @ts-expect-error scenario vocabulary workflow callers preserve workflow input types.
  await Workflows.RefreshItem({ id: 123 });

  // @ts-expect-error unknown workflows are not exposed to scenario vocabulary.
  await Workflows.MissingWorkflow({ id: "item-1" });
}

function assertScenarioTypes(ctx: ScenarioCtx<TypeSurfaceApp>) {
  const item = ctx.Items.item("item-1");
  item.renameTo("Next");
  item.shouldBeNamed("Next");
  ctx.Web.route("Home").shouldExist();
  ctx.Web.route("Item").shouldHavePath("/items/:itemId");
  ctx.Runtime.Resources.items({ id: "item-1" });
  ctx.Actor.current.id;
  ctx.Time.freeze(new Date("2026-01-01T00:00:00Z"));
  ctx.Time.advance(1000);
  ctx.Sessions.join({ id: "reader" });
  ctx.Capabilities.use("Search").index("item-1");

  // @ts-expect-error scenario bodies use product vocabulary, not root-level resources.
  ctx.Resources.items({ id: "item-1" });

  // @ts-expect-error vocabulary handles keep product method args typed.
  item.renameTo(123);

  // @ts-expect-error unknown vocabulary namespaces are rejected.
  ctx.Messages.item("item-1");

  // @ts-expect-error unknown route names are rejected.
  ctx.Web.route("Settings");

  // @ts-expect-error route path assertions preserve the literal route path.
  ctx.Web.route("Item").shouldHavePath("/items/:wrong");

  // @ts-expect-error unknown capabilities are rejected.
  ctx.Capabilities.use("Email");
}

void _validPrimitive;
void _validComponent;
void _homeRoute;
void _itemRoute;
void _invalidPrimitive;
void _invalidComponent;
void _missingRoute;
void stopHighlight;
void componentInferenceApp;
void crossSliceComponentApp;
void selfContainedUiSlice;
void deepNestedApp;
void deepClient;
void capabilityDerivedApp;
void durableApp;
void invalidRuntimeCapabilityRequirement;
void appVocabularyComposition;
void nestedItemApp;
void resourceStateAlias;
void resourceNameCasing;
void commandNameCasing;
void queryNameCasing;
void eventNameCasing;
void signalNameCasing;
void streamNameCasing;
void activityNameCasing;
void serviceNameCasing;
void workflowNameCasing;
void runtimeNameCasing;
void capabilityNameCasing;
void vocabularyNameCasing;
void useNameCasing;
void webComponentNameCasing;
void unknownAppSection;
void appWithTopLevelComponents;
void appWithSliceOnlyUi;
void appMissingDeclaredPlatforms;
void appWithUndeclaredUse;
void unknownSliceSection;
void sliceWithAppOnlyPlatforms;
void sliceMissingDeclaredUi;
void sliceWithUndeclaredResource;
void sliceMissingDeclaredUse;
void missingCustomActorIdentify;
void appWithIncompatibleSliceActor;
void assertVocabularyTypes;
void assertWorkflowVocabularyTypes;
void assertScenarioTypes;
