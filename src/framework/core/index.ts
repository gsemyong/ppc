import type {
  JsonValue,
  SessionData,
  TransientSignal,
  TransientStreamEvent,
} from "framework/sync/protocol";
import * as uiRuntime from "framework/ui";
import type { RouteDef, TokenOverrides, UINode } from "framework/ui";

export type AppSpec = {
  Activities?: Record<string, any>;
  Actor?: { id: string };
  Capabilities?: Record<string, any>;
  Environments?: Record<string, any>;
  Platforms?: Record<string, any>;
  Resources?: Record<string, any>;
  Runtimes?: Record<string, any>;
  Scenarios?: Record<string, any>;
  Services?: Record<string, any>;
  UI?: Record<string, any>;
  Use?: Record<string, any>;
  Vocabulary?: Record<string, any>;
  Workflows?: Record<string, any>;
};

type AppSpecSection =
  | "Activities"
  | "Actor"
  | "Capabilities"
  | "Environments"
  | "Platforms"
  | "Resources"
  | "Runtimes"
  | "Scenarios"
  | "Services"
  | "Use"
  | "Vocabulary"
  | "Workflows";

type SliceSpecSection =
  | "Activities"
  | "Actor"
  | "Capabilities"
  | "Resources"
  | "Runtimes"
  | "Scenarios"
  | "Services"
  | "UI"
  | "Use"
  | "Vocabulary"
  | "Workflows";

type NoUnsupportedSpecSections<
  Spec,
  Allowed extends keyof AppSpec,
  Unsupported = Exclude<keyof Spec, Allowed>,
> =
  [Unsupported] extends [never]
  ? {}
  : {
      readonly __unsupportedSpecSections__: Unsupported;
    };

export type ActorOf<Spec extends AppSpec> = Spec extends { Actor: infer Actor }
  ? Actor extends { id: string }
    ? Actor
    : never
  : { id: string };

export type ResourceSpec = {
  Key: JsonValue;
  State: any;
  Sync?: ResourceSyncHints;
  Access?: ResourceAccessHints;
  Presence?: any;
  Events: Record<string, any>;
  Signals?: Record<string, any>;
  Streams?: Record<string, StreamSpec>;
  Queries: Record<string, any>;
  Commands: Record<string, any>;
};

export type ResourceSyncTopology =
  | "localOnly"
  | "clientServer"
  | "peerToPeer"
  | "sameDevice"
  | "edgeMesh";

export type ResourceAuthority = "client" | "server" | "shared";

export type ResourceConsistency = "strong" | "eventual" | "conflictTolerant";

export type ResourceLatency = "realtime" | "interactive" | "background";

export type ResourceSyncHints = {
  Topology?: ResourceSyncTopology;
  Authority?: ResourceAuthority;
  Consistency?: ResourceConsistency;
  Latency?: ResourceLatency;
};

export type ResourceAccessMode = "public" | "actor" | "capability";

export type ResourceAccessHints = {
  Read?: ResourceAccessMode;
  Command?: ResourceAccessMode;
  Signal?: ResourceAccessMode;
  Stream?: ResourceAccessMode;
};

export type StreamSpec = {
  Open?: any;
  Chunk: any;
  Close?: any;
};

export type CommandSpec = {
  args: any[];
  event?: string;
  error?: string | [string, any];
};

type UseOf<Spec> = Spec extends { Use: infer U }
  ? U extends Record<string, any>
    ? U
    : {}
  : {};
type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;
type UsedSpecUnionFromUse<Use> = [keyof Use] extends [never]
  ? never
  : Use extends Record<string, any>
    ? Extract<Use[keyof Use], AppSpec>
    : never;

type OwnResourceMapOf<Spec> = Spec extends { Resources: infer Resources }
  ? Resources extends Record<string, any>
    ? Resources
    : {}
  : {};

type OwnCapabilitiesOf<Spec> =
  Spec extends { Capabilities: infer C } ? (C extends Record<string, any> ? C : {}) : {};

type OwnRuntimesOf<Spec> =
  Spec extends { Runtimes: infer R } ? (R extends Record<string, any> ? R : {}) : {};

type OwnVocabularyOf<Spec> = Spec extends { Vocabulary: infer V } ? V : {};

type SliceResourceMapFromUsed<Used extends AppSpec> = [Used] extends [never]
  ? {}
  : UnionToIntersection<Used extends AppSpec ? ComposedResourceMapOf<Used> : never>;

type SliceCapabilitiesFromUsed<Used extends AppSpec> = [Used] extends [never]
  ? {}
  : UnionToIntersection<Used extends AppSpec ? CapabilitiesOf<Used> : never>;

type SliceRuntimesFromUsed<Used extends AppSpec> = [Used] extends [never]
  ? {}
  : UnionToIntersection<Used extends AppSpec ? RuntimesOf<Used> : never>;

type SliceVocabularyFromUsed<Used extends AppSpec> = [Used] extends [never]
  ? {}
  : UnionToIntersection<Used extends AppSpec ? VocabularyOf<Used> : never>;

type SliceComponentNamespaces<Use> = {
  [K in keyof Use]: Use[K] extends { UI: { Web: infer Web } }
    ? {
        [C in keyof Web]: uiRuntime.UIComponent<PropsOfWebDef<Web[C]>>;
      }
    : never;
};

type ComponentsFromUse<Use> = [keyof Use] extends [never]
  ? {}
  : Use extends Record<string, any>
    ? SliceComponentNamespaces<Use>
    : {};

type UsedSpecsOf<Spec extends AppSpec, Use = UseOf<Spec>> = UsedSpecUnionFromUse<Use>;
type SliceVocabularyOf<Spec extends AppSpec> = SliceVocabularyFromUsed<UsedSpecsOf<Spec>>;

type ComposedResourceMapOf<Spec extends AppSpec> =
  OwnResourceMapOf<Spec> & SliceResourceMapFromUsed<UsedSpecsOf<Spec>>;

type ResourceDefsFor<Spec extends AppSpec, Resources extends Record<string, any>> = {
  [K in keyof Resources]: Resources[K] extends ResourceSpec
    ? ResourceDef<Spec, Resources[K]>
    : never;
};

type ResourceDefs<Spec extends AppSpec> = ResourceDefsFor<Spec, OwnResourceMapOf<Spec>>;

type CapabilitiesOf<Spec extends AppSpec> =
  OwnCapabilitiesOf<Spec> & SliceCapabilitiesFromUsed<UsedSpecsOf<Spec>>;
export type AppCapabilities<Spec extends AppSpec> = CapabilitiesOf<Spec>;
type ComponentsOf<Spec extends AppSpec> = ComponentsFromUse<UseOf<Spec>>;
type EnvironmentsOf<Spec> = Spec extends { Environments: infer E } ? E : {};
type PlatformsOf<Spec> = Spec extends { Platforms: infer P } ? P : {};
type RoutesOf<Spec> =
  Spec extends { Platforms: { Web: { routes: infer R } } } ? R : {};
type ScenariosOf<Spec> = Spec extends { Scenarios: infer S } ? S : {};
type RuntimesOf<Spec extends AppSpec> =
  OwnRuntimesOf<Spec> & SliceRuntimesFromUsed<UsedSpecsOf<Spec>>;
type ActivitiesOf<Spec> =
  Spec extends { Activities: infer A } ? (A extends Record<string, any> ? A : {}) : {};
type ServicesOf<Spec> = Spec extends { Services: infer S } ? S : {};
type WorkflowsOf<Spec> =
  Spec extends { Workflows: infer W } ? (W extends Record<string, any> ? W : {}) : {};
type UIOf<Spec> = Spec extends { UI: infer U } ? U : {};
type VocabularyOf<Spec extends AppSpec> = OwnVocabularyOf<Spec> & SliceVocabularyOf<Spec>;

type StringKeys<T> = string extends keyof T ? never : keyof T & string;
type BadPascalKeys<T, Keys extends string = StringKeys<T>> = Exclude<Keys, Capitalize<Keys>>;
type BadLowerCamelKeys<T, Keys extends string = StringKeys<T>> = Exclude<
  Keys,
  Uncapitalize<Keys>
>;
type BadPascalSectionKeys<T> = [keyof T] extends [never] ? never : BadPascalKeys<T>;
type CasingViolation<Path extends string, Bad> = [Bad] extends [never]
  ? never
  : readonly [Path, Bad & string];
type ResourceCasingViolation<
  Resource extends string,
  Section extends string,
  Bad,
> = [Bad] extends [never]
  ? never
  : readonly ["Resources", Resource, Section, Bad & string];
type ResourceMemberCasingViolations<Resources> = {
  [R in keyof Resources & string]: Resources[R] extends ResourceSpec
    ?
        | ResourceCasingViolation<R, "Commands", BadLowerCamelKeys<Resources[R]["Commands"]>>
        | ResourceCasingViolation<R, "Queries", BadLowerCamelKeys<Resources[R]["Queries"]>>
        | ResourceCasingViolation<R, "Events", BadPascalKeys<Resources[R]["Events"]>>
        | ResourceCasingViolation<R, "Signals", BadPascalKeys<Resources[R]["Signals"]>>
        | ResourceCasingViolation<R, "Streams", BadPascalKeys<Resources[R]["Streams"]>>
    : never;
}[keyof Resources & string];
type NamingCheck<Name extends string, Bad> = [Bad] extends [never]
  ? {}
  : {
      readonly [K in Name]: Bad;
    };
type SectionCasingViolations<
  Resources,
  Activities,
  Capabilities,
  Environments,
  Platforms,
  Runtimes,
  Services,
  Use,
  Vocabulary,
  Workflows,
  UI,
> =
  | CasingViolation<"Resources", BadLowerCamelKeys<Resources>>
  | CasingViolation<"Activities", BadPascalKeys<Activities>>
  | CasingViolation<"Capabilities", BadPascalKeys<Capabilities>>
  | CasingViolation<"Environments", BadPascalSectionKeys<Environments>>
  | CasingViolation<"Platforms", BadPascalSectionKeys<Platforms>>
  | CasingViolation<"Runtimes", BadPascalKeys<Runtimes>>
  | CasingViolation<"Services", BadPascalKeys<Services>>
  | CasingViolation<"Use", BadPascalSectionKeys<Use>>
  | CasingViolation<"Vocabulary", BadPascalKeys<Vocabulary>>
  | CasingViolation<"Workflows", BadPascalKeys<Workflows>>
  | (UI extends { Web: infer Web } ? CasingViolation<"UI.Web", BadPascalKeys<Web>> : never);
type NamingRules<
  Spec,
  Resources = OwnResourceMapOf<Spec>,
  Activities = ActivitiesOf<Spec>,
  Capabilities = OwnCapabilitiesOf<Spec>,
  Environments = EnvironmentsOf<Spec>,
  Platforms = PlatformsOf<Spec>,
  Runtimes = OwnRuntimesOf<Spec>,
  Services = ServicesOf<Spec>,
  Use = UseOf<Spec>,
  Vocabulary = OwnVocabularyOf<Spec>,
  Workflows = WorkflowsOf<Spec>,
  UI = UIOf<Spec>,
> = NamingCheck<
  "__namesMustFollowProductLanguageCasing__",
  | SectionCasingViolations<
      Resources,
      Activities,
      Capabilities,
      Environments,
      Platforms,
      Runtimes,
      Services,
      Use,
      Vocabulary,
      Workflows,
      UI
    >
  | ResourceMemberCasingViolations<Resources>
>;

type EventNameFor<C> = C extends { event: infer E } ? E : never;

type ErrorFor<C> = C extends { error: infer E } ? E : never;

type CommandArgs<C> = C extends CommandSpec
  ? C["args"]
  : C extends any[]
    ? C
    : [];

type CommandError<C> = C extends CommandSpec ? ErrorFor<C> : never;

type ResourceField<Name extends string, Value, Section> = [keyof Section] extends [never]
  ? { [K in Name]?: never }
  : { [K in Name]: Value };

type ResourceSignalHandlers<Spec extends AppSpec, R extends ResourceSpec> = {
  [K in keyof SignalPayloads<R>]: (args: {
    state: Readonly<R["State"]>;
    payload: SignalPayloads<R>[K];
    actor: ActorOf<Spec>;
    at: number;
  }) => void;
};

type ResourceStreamHandlers<Spec extends AppSpec, R extends ResourceSpec> = {
  [K in keyof StreamPayloads<R>]: {
    open?: (args: {
      state: Readonly<R["State"]>;
      payload: StreamOpenPayload<R, K>;
      actor: ActorOf<Spec>;
      at: number;
      streamId: string;
    }) => void;
    chunk?: (args: {
      state: Readonly<R["State"]>;
      payload: StreamChunkPayload<R, K>;
      actor: ActorOf<Spec>;
      at: number;
      streamId: string;
      seq: number;
    }) => void;
    close?: (args: {
      state: Readonly<R["State"]>;
      payload: StreamClosePayload<R, K>;
      actor: ActorOf<Spec>;
      at: number;
      streamId: string;
      seq: number;
    }) => void;
    cancel?: (args: {
      state: Readonly<R["State"]>;
      actor: ActorOf<Spec>;
      at: number;
      streamId: string;
      reason?: string;
    }) => void;
  };
};

export type ResourceDef<Spec extends AppSpec, R extends ResourceSpec> = {
  initial: R["State"];
  presence?: R["Presence"];
} & ResourceField<"signals", ResourceSignalHandlers<Spec, R>, SignalPayloads<R>> &
  ResourceField<"streams", ResourceStreamHandlers<Spec, R>, StreamPayloads<R>> & {
  events: {
    [K in keyof R["Events"]]: (args: {
      state: R["State"];
      payload: R["Events"][K];
      actor: ActorOf<Spec>;
      at: number;
      seq: number;
    }) => void;
  };
  queries?: {
    [K in keyof R["Queries"]]: (args: {
      state: R["State"];
      actor: ActorOf<Spec> | null;
      sessions: SessionData<ActorOf<Spec>, R["Presence"]>[];
      key: R["Key"];
    }) => R["Queries"][K];
  };
  commands?: {
    [K in keyof R["Commands"]]: (
      ctx: CommandCtx<Spec, R, R["Commands"][K] extends CommandSpec ? R["Commands"][K] : never>,
      ...args: CommandArgs<R["Commands"][K]>
    ) => void;
  };
};

type RuntimeName<Spec extends AppSpec> = keyof RuntimesOf<Spec> & string;
type DefaultRuntime<Spec extends AppSpec> =
  [RuntimeName<Spec>] extends [never] ? string : RuntimeName<Spec>;
type RuntimeCapabilityNames<Spec extends AppSpec, Runtime extends string> =
  Runtime extends keyof RuntimesOf<Spec>
    ? RuntimesOf<Spec>[Runtime] extends { Capabilities: infer C }
      ? keyof C & keyof CapabilitiesOf<Spec> & string
      : keyof CapabilitiesOf<Spec> & string
    : keyof CapabilitiesOf<Spec> & string;
type RuntimeCapabilitiesOf<Spec extends AppSpec, Runtime extends string> = Pick<
  CapabilitiesOf<Spec>,
  RuntimeCapabilityNames<Spec, Runtime>
>;

type WorkflowInputOf<Value> = Value extends { Input: infer Input } ? Input : never;
type WorkflowOutputOf<Value> = Value extends { Output: infer Output } ? Output : void;

export type WorkflowRunReceipt<Output = unknown> = Promise<{
  workflowId: string;
  runId: string;
  output: Output;
  replayed: boolean;
}>;

export type WorkflowRunOptions = {
  workflowId?: string;
  runId?: string;
  signal?: AbortSignal;
};

type WorkflowCallArgs<Input> = [Input] extends [never]
  ? [options?: WorkflowRunOptions]
  : [payload: Input, options?: WorkflowRunOptions];

type WorkflowCallers<Spec extends AppSpec> = {
  [K in keyof WorkflowsOf<Spec>]: (
    ...args: WorkflowCallArgs<WorkflowInputOf<WorkflowsOf<Spec>[K]>>
  ) => WorkflowRunReceipt<WorkflowOutputOf<WorkflowsOf<Spec>[K]>>;
};

type SliceWorkflowNamespaces<Use extends Record<string, any>> = [keyof Use] extends [never]
  ? {}
  : {
      [K in keyof Use]: Use[K] extends AppSpec
        ? ComposedWorkflowCallers<Use[K]>
        : never;
    };

export type ComposedWorkflowCallers<
  Spec extends AppSpec,
  Use extends Record<string, any> = UseOf<Spec>,
> = WorkflowCallers<Spec> & SliceWorkflowNamespaces<Use>;

export type ServiceStartCtx<
  Spec extends AppSpec,
  Runtime extends string = DefaultRuntime<Spec>,
  Capabilities extends Record<string, any> = RuntimeCapabilitiesOf<Spec, Runtime>,
> = {
  App: App<Spec>;
  Resources: Client<Spec>;
  Workflows: ComposedWorkflowCallers<Spec>;
  Capabilities: Capabilities;
  Runtime: {
    name: Runtime;
  };
};

export type ServiceStop = () => void | Promise<void>;

export type ServiceDef<
  Spec extends AppSpec = AppSpec,
  Runtime extends string = DefaultRuntime<Spec>,
  Capabilities extends Record<string, any> = RuntimeCapabilitiesOf<Spec, Runtime>,
> = {
  runtime?: Runtime;
  requires?: readonly (keyof Capabilities & string)[];
  start: (
    ctx: ServiceStartCtx<Spec, Runtime, Capabilities>,
  ) => void | ServiceStop | Promise<void | ServiceStop>;
};

type ActivityInputOf<Value> = Value extends { Input: infer Input } ? Input : never;
type ActivityOutputOf<Value> = Value extends { Output: infer Output } ? Output : void;
type ActivityErrorOf<Value> = Value extends { Error: infer Error } ? Error : never;
type ActivityRuntimeFor<Spec extends AppSpec, Value> =
  Value extends { Runtime: infer Runtime extends DefaultRuntime<Spec> }
    ? Runtime
    : DefaultRuntime<Spec>;

export type ActivityRunCtx<
  Spec extends AppSpec,
  Runtime extends string = DefaultRuntime<Spec>,
  Capabilities extends Record<string, any> = RuntimeCapabilitiesOf<Spec, Runtime>,
> = {
  App: App<Spec>;
  Resources: Client<Spec>;
  Capabilities: Capabilities;
  Runtime: {
    name: Runtime;
  };
  Activity: {
    idempotencyKey: string;
    attempt: number;
    cancelled: () => boolean;
    throwIfCancelled: () => void;
    heartbeat: (details?: JsonValue) => void;
  };
};

export type ActivityDef<
  Spec extends AppSpec = AppSpec,
  Input = never,
  Output = void,
  Error = never,
  Runtime extends string = DefaultRuntime<Spec>,
  Capabilities extends Record<string, any> = RuntimeCapabilitiesOf<Spec, Runtime>,
> = {
  runtime?: Runtime;
  requires?: readonly (keyof Capabilities & string)[];
  timeout?: {
    startToCloseMs?: number;
    heartbeatMs?: number;
  };
  retry?: {
    maxAttempts?: number;
    backoffMs?: number;
  };
  run: (
    ctx: ActivityRunCtx<Spec, Runtime, Capabilities>,
    ...args: PayloadArg<Input>
  ) => Output | Promise<Output>;
  errors?: readonly (Error extends string ? Error : never)[];
};

type ActivityFor<Spec extends AppSpec, Value> =
  Value extends ActivityDef<any, any, any, any, any, any>
    ? Value
    : ActivityDef<
        Spec,
        ActivityInputOf<Value>,
        ActivityOutputOf<Value>,
        ActivityErrorOf<Value>,
        ActivityRuntimeFor<Spec, Value>
      >;

type ActivityInput<Spec extends AppSpec> = [keyof ActivitiesOf<Spec>] extends [never]
  ? Record<string, ActivityDef<Spec, any, any, any, any, any>>
  : {
      [K in keyof ActivitiesOf<Spec>]: ActivityFor<Spec, ActivitiesOf<Spec>[K]>;
    };

type ActivityCallers<Spec extends AppSpec> = {
  [K in keyof ActivitiesOf<Spec>]: (
    ...args: PayloadArg<ActivityInputOf<ActivitiesOf<Spec>[K]>>
  ) => Promise<ActivityOutputOf<ActivitiesOf<Spec>[K]>>;
};
type SliceActivityNamespaces<Use extends Record<string, any>> = [keyof Use] extends [never]
  ? {}
  : {
      [K in keyof Use]: Use[K] extends AppSpec
        ? ComposedActivityCallers<Use[K]>
        : never;
    };
type ComposedActivityCallers<
  Spec extends AppSpec,
  Use extends Record<string, any> = UseOf<Spec>,
> = ActivityCallers<Spec> & SliceActivityNamespaces<Use>;

export type WorkflowRunCtx<Spec extends AppSpec> = {
  App: App<Spec>;
  Resources: Client<Spec>;
  Activities: ComposedActivityCallers<Spec>;
  Workflow: {
    id: string;
    runId: string;
    cancelled: () => boolean;
    throwIfCancelled: () => void;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    version: (change: string, current: number) => number;
  };
};

export type WorkflowDef<
  Spec extends AppSpec = AppSpec,
  Input = never,
  Output = void,
> = {
  run: (
    ctx: WorkflowRunCtx<Spec>,
    ...args: PayloadArg<Input>
  ) => Output | Promise<Output>;
};

type WorkflowFor<Spec extends AppSpec, Value> =
  Value extends WorkflowDef<any, any, any>
    ? Value
    : WorkflowDef<Spec, WorkflowInputOf<Value>, WorkflowOutputOf<Value>>;

type WorkflowInput<Spec extends AppSpec> = [keyof WorkflowsOf<Spec>] extends [never]
  ? Record<string, WorkflowDef<Spec, any, any>>
  : {
      [K in keyof WorkflowsOf<Spec>]: WorkflowFor<Spec, WorkflowsOf<Spec>[K]>;
    };

export type RouteParamNames<Path extends string> =
  Path extends `${string}:${infer Param}/${infer Rest}`
    ? CleanRouteParam<Param> | RouteParamNames<`/${Rest}`>
    : Path extends `${string}:${infer Param}`
      ? CleanRouteParam<Param>
      : never;

type CleanRouteParam<Param extends string> =
  Param extends `${infer Name}?` ? Name : Param extends `${infer Name}.${string}` ? Name : Param;

export type RouteParams<Path extends string> = [RouteParamNames<Path>] extends [never]
  ? {}
  : { [K in RouteParamNames<Path>]: string };

type QueryValue = string | number | boolean | null | undefined;
type QueryValues<Query> = {
  [K in keyof Query]: Query[K] extends QueryValue ? Query[K] : never;
};

type RouteName<Spec> = keyof RoutesOf<Spec> & string;

type RoutePath<Spec, Name extends RouteName<Spec>> =
  RoutesOf<Spec>[Name] extends { path: infer Path extends string } ? Path : string;

type RouteQuery<Spec, Name extends RouteName<Spec>> =
  RoutesOf<Spec>[Name] extends { query: infer Query }
    ? QueryValues<Query>
    : {};

type ReadQuery<Query> = {
  [K in keyof Query]?: string;
};

type NavigationOptions<
  Spec,
  Name extends RouteName<Spec>,
  Query = RouteQuery<Spec, Name>,
> =
  keyof Query extends never
    ? never
    : { query?: Query };

type NavigationArgs<
  Spec,
  Name extends RouteName<Spec>,
  Path extends string = RoutePath<Spec, Name>,
  Params = RouteParams<Path>,
  Query = RouteQuery<Spec, Name>,
> =
  keyof Params extends never
    ? keyof Query extends never
      ? []
      : [options?: NavigationOptions<Spec, NoInfer<Name>, Query>]
    : keyof Query extends never
      ? [params: Params]
      : [
          params: Params,
          options?: NavigationOptions<Spec, NoInfer<Name>, Query>,
        ];

type NavigationTargetProps<
  Spec,
  Name extends RouteName<Spec>,
  Path extends string = RoutePath<Spec, Name>,
  Params = RouteParams<Path>,
  Query = RouteQuery<Spec, Name>,
> =
  { route: Name } & (keyof Params extends never
    ? { params?: never }
    : { params: Params }) &
    (keyof Query extends never
      ? { query?: never }
      : { query?: Query });

export type NavigationTarget<Spec extends AppSpec> = {
  [Name in RouteName<Spec>]: NavigationTargetProps<Spec, Name>;
}[RouteName<Spec>];

type NavigationLinkProps<
  Spec,
  Name extends RouteName<Spec>,
  Target = NavigationTargetProps<Spec, Name>,
> = Target & { children?: UINode };

export type Navigation<Spec extends AppSpec> = {
  href: <Name extends RouteName<Spec>>(route: Name, ...args: NavigationArgs<Spec, Name>) => string;
  go: <Name extends RouteName<Spec>>(route: Name, ...args: NavigationArgs<Spec, Name>) => void;
  replace: <Name extends RouteName<Spec>>(route: Name, ...args: NavigationArgs<Spec, Name>) => void;
  Link: <Name extends RouteName<Spec>>(props: NavigationLinkProps<Spec, Name>) => UINode;
};

export type ViewCtx<
  Spec extends AppSpec,
  Path extends string = string,
  Query = {},
> = {
  App: App<Spec>;
  Resources: ResourceClient<Spec>;
  UI: typeof uiRuntime;
  State: uiRuntime.ComponentState;
  Navigation: Navigation<Spec>;
  Params: RouteParams<Path>;
  Query: ReadQuery<Query>;
} & ComponentsOf<Spec>;

type OwnWebComponents<Spec extends AppSpec> = UIOf<Spec> extends { Web: infer Web }
  ? {
      [C in keyof Web]: uiRuntime.UIComponent<PropsOfWebDef<Web[C]>>;
    }
  : {};

export type WebComponentCtx<Spec extends AppSpec> = Omit<ViewCtx<Spec>, "Params"> & {
  Self: OwnWebComponents<Spec>;
};

export type WebComponent<
  Spec extends AppSpec,
  Props = {},
> = (props: Props & { children?: UINode }, ctx: WebComponentCtx<Spec>) => UINode;

type PropsOfWebDef<Value> =
  Value extends WebComponent<any, infer Props>
    ? Props
    : Value extends uiRuntime.UIComponent<infer Props>
      ? Props
      : Value extends undefined
        ? {}
        : Value;

type WebComponentFor<Spec extends AppSpec, Value> =
  Value extends WebComponent<any, any>
    ? Value
    : Value extends uiRuntime.UIComponent<any>
      ? Value
      : WebComponent<Spec, PropsOfWebDef<Value>>;

type WebUIInput<Spec extends AppSpec, Web> = {
  [K in keyof Web]: WebComponentFor<Spec, Web[K]>;
};

type UIInput<Spec extends AppSpec> = [keyof UIOf<Spec>] extends [never]
  ? Record<string, unknown>
  : UIOf<Spec> extends { Web: infer Web }
    ? Omit<UIOf<Spec>, "Web"> & {
        Web: WebUIInput<Spec, Web>;
      }
    : UIOf<Spec>;

type ServiceRuntimeFor<Spec extends AppSpec, Value> =
  Value extends { Runtime: infer Runtime extends DefaultRuntime<Spec> }
    ? Runtime
    : DefaultRuntime<Spec>;

type ServiceFor<Spec extends AppSpec, Value> =
  Value extends ServiceDef<any, any, any>
    ? Value
    : ServiceDef<Spec, ServiceRuntimeFor<Spec, Value>>;

type ServiceInput<Spec extends AppSpec> = [keyof ServicesOf<Spec>] extends [never]
  ? Record<string, ServiceDef<Spec, any, any>>
  : {
      [K in keyof ServicesOf<Spec>]: ServiceFor<Spec, ServicesOf<Spec>[K]>;
    };

export type WebRouteDef<
  Spec extends AppSpec,
  Path extends string = string,
  Query = {},
  Ctx = ViewCtx<Spec, Path, Query>,
> = {
  path: Path;
  guard?: (ctx: Ctx) => true | false | UINode | NavigationTarget<Spec>;
  redirect?: (ctx: Ctx) => NavigationTarget<Spec> | null | undefined;
  view: (ctx: Ctx) => UINode;
};

export type WebNotFound<Spec extends AppSpec> = (
  ctx: Omit<ViewCtx<Spec>, "Params" | "Query"> & { Path: string },
) => UINode;

type WebRoutesInput<Spec extends AppSpec> = [keyof RoutesOf<Spec>] extends [never]
  ? Record<string, WebRouteDef<Spec, string>>
  : {
      [K in keyof RoutesOf<Spec>]: RoutesOf<Spec>[K] extends { path: infer Path extends string }
        ? RoutesOf<Spec>[K] extends { query: infer Query }
          ? WebRouteDef<Spec, Path, Query>
          : WebRouteDef<Spec, Path>
        : WebRouteDef<Spec, string>;
    };

export type PlatformInput<Spec extends AppSpec> = [keyof PlatformsOf<Spec>] extends [never]
  ? { Web?: { routes?: Record<string, WebRouteDef<Spec, string>>; notFound?: WebNotFound<Spec> } }
  : Omit<PlatformsOf<Spec>, "Web"> & {
      Web?: { routes?: WebRoutesInput<Spec>; notFound?: WebNotFound<Spec> };
    };

export type RuntimeInput<Spec extends AppSpec> = [keyof RuntimesOf<Spec>] extends [never]
  ? Record<string, { Capabilities?: Record<string, true> }>
  : {
      [K in keyof RuntimesOf<Spec>]: RuntimesOf<Spec>[K];
    };

export type RuntimeEnvironmentDef<
  Spec extends AppSpec,
  Runtime extends string,
> = {
  capabilities?:
    | Partial<RuntimeCapabilitiesOf<Spec, Runtime>>
    | ((
        ctx: { Runtime: { name: Runtime } },
      ) =>
        | Partial<RuntimeCapabilitiesOf<Spec, Runtime>>
        | Promise<Partial<RuntimeCapabilitiesOf<Spec, Runtime>>>);
};

export type EnvironmentDef<Spec extends AppSpec> = {
  runtimes?: [keyof RuntimesOf<Spec>] extends [never]
    ? Record<string, RuntimeEnvironmentDef<Spec, string>>
    : {
        [K in keyof RuntimesOf<Spec>]?: RuntimeEnvironmentDef<Spec, K & string>;
      };
};

export type EnvironmentInput<Spec extends AppSpec> = [keyof EnvironmentsOf<Spec>] extends [never]
  ? Record<string, EnvironmentDef<Spec>>
  : {
      [K in keyof EnvironmentsOf<Spec>]?: EnvironmentDef<Spec>;
    };

const sliceSpecBrand: unique symbol = Symbol("sliceSpec");

type SliceRef<Spec extends AppSpec = AppSpec> = {
  readonly [sliceSpecBrand]: (spec: Spec) => Spec;
};

type CompatibleSlice<Parent extends AppSpec, Child extends AppSpec> =
  ActorOf<Parent> extends ActorOf<Child>
    ? SliceRef<Child>
    : SliceRef<Child> & {
        readonly __actorMustIncludeSliceActor__: ActorOf<Child>;
      };

type UseInput<Spec extends AppSpec> = [keyof UseOf<Spec>] extends [never]
  ? Record<string, SliceRef<any>>
  : {
      [K in keyof UseOf<Spec>]: UseOf<Spec>[K] extends AppSpec
        ? CompatibleSlice<Spec, UseOf<Spec>[K]>
        : SliceRef<any>;
    };

export type WebRenderCtx<Spec extends AppSpec> = {
  app: App<Spec>;
  api: Client<Spec>;
  target: HTMLElement;
};

export type RoutesDef<Spec extends AppSpec> = {
  [K in keyof RoutesOf<Spec>]: RouteDef<any>;
};

type RouteDefsFor<Spec extends AppSpec> = [keyof RoutesOf<Spec>] extends [never]
  ? Record<string, RouteDef<any>>
  : RoutesDef<Spec>;

type RuntimeEnvironmentRegistry = Record<
  string,
  {
    runtimes?: Record<string, { capabilities?: unknown }>;
  }
>;

export type ExpectApi = <T>(
  actual: T,
) => {
  toBe(expected: T): void;
  toEqual(expected: T): void;
  toSatisfy(assertion: (actual: T) => void): void;
  toExist(): void;
};

type ScenarioResourceScope<R extends ResourceSpec> = {
  readonly state: R["State"];
  readonly key: R["Key"];
} & {
  [VK in keyof R["Queries"]]: R["Queries"][VK];
} & {
  [CK in keyof R["Commands"]]: (
    ...args: CommandArgs<R["Commands"][CK]>
  ) => void;
};

export type ScenarioResources<
  Spec extends AppSpec,
  Resources extends Record<string, any> = ComposedResourceMapOf<Spec>,
> = {
  [K in keyof Resources]: (
    key: Resources[K] extends ResourceSpec ? Resources[K]["Key"] : never,
    initial?: Resources[K] extends ResourceSpec ? Resources[K]["State"] : never,
  ) => Resources[K] extends ResourceSpec
    ? ScenarioResourceScope<Resources[K]>
    : never;
};

export type ScenarioNarrator = {
  given(text: string): void;
  when(text: string): void;
  then(text: string): void;
  note(text: string): void;
};

type ScenarioRoute<Spec, Name extends RouteName<Spec>> = {
  readonly path: RoutePath<Spec, Name>;
  shouldExist(): void;
  shouldHavePath(path: RoutePath<Spec, Name>): void;
};

export type ScenarioWeb<Spec extends AppSpec> = {
  route: <Name extends RouteName<Spec>>(name: Name) => ScenarioRoute<Spec, Name>;
};

export type ScenarioClock = {
  now(): number;
  freeze(at: number | Date): void;
  advance(ms: number): void;
};

export type ScenarioSessions<Spec extends AppSpec> = {
  current(): SessionData<ActorOf<Spec>, any>[];
  join(actor?: ActorOf<Spec>, presence?: any): SessionData<ActorOf<Spec>, any>;
  leave(sessionId: string): void;
};

export type ScenarioCapabilities<Spec extends AppSpec> = {
  current: Partial<CapabilitiesOf<Spec>>;
  use<K extends keyof CapabilitiesOf<Spec> & string>(name: K): CapabilitiesOf<Spec>[K];
};

export type ScenarioRuntime<Spec extends AppSpec> = {
  Resources: ScenarioResources<Spec>;
  Workflows: ComposedWorkflowCallers<Spec>;
  Expect: ExpectApi;
  Platform: PlatformsOf<Spec>;
};

export type ScenarioTools<Spec extends AppSpec> = {
  Actor: { current: ActorOf<Spec> };
  Capabilities: ScenarioCapabilities<Spec>;
  Scenario: ScenarioNarrator;
  Sessions: ScenarioSessions<Spec>;
  Time: ScenarioClock;
  Web: ScenarioWeb<Spec>;
  Runtime: ScenarioRuntime<Spec>;
};

export type VocabularyCtx<Spec extends AppSpec> = ScenarioTools<Spec> & ScenarioRuntime<Spec>;
export type AppVocabularyCtx<Spec extends AppSpec> =
  VocabularyCtx<Spec> & SliceVocabularyOf<Spec>;
export type ScenarioCtx<Spec extends AppSpec> = VocabularyOf<Spec> & ScenarioTools<Spec>;
export type ScenarioCase<Spec extends AppSpec> = (ctx: ScenarioCtx<Spec>) => void | Promise<void>;
export type ScenarioRecord<Spec extends AppSpec> = [keyof ScenariosOf<Spec>] extends [never]
  ? Record<string, ScenarioCase<Spec>>
  : {
      [K in keyof ScenariosOf<Spec>]: ScenarioCase<Spec>;
    };
export type ScenarioInput<Spec extends AppSpec> = ScenarioRecord<Spec>;
export type SliceVocabularyInput<Spec extends AppSpec> = (
  ctx: VocabularyCtx<Spec> & SliceVocabularyOf<Spec>,
) => OwnVocabularyOf<Spec>;
export type AppVocabularyInput<Spec extends AppSpec> = (
  ctx: AppVocabularyCtx<Spec>,
) => Partial<OwnVocabularyOf<Spec>>;

type IdentifyFn<Spec extends AppSpec> = (opts: { token: string }) => ActorOf<Spec> | null;
type IdentityInput<Spec extends AppSpec> = Spec extends { Actor: unknown }
  ? { identify: IdentifyFn<Spec> }
  : { identify?: IdentifyFn<Spec> };

type ActivitiesField<Spec extends AppSpec> = [keyof ActivitiesOf<Spec>] extends [never]
  ? { activities?: never }
  : { activities: ActivityInput<Spec> };

type ResourcesField<Spec extends AppSpec> = [keyof OwnResourceMapOf<Spec>] extends [never]
  ? { resources?: never }
  : { resources: ResourceDefs<Spec> };

type UseField<Spec extends AppSpec> = [keyof UseOf<Spec>] extends [never]
  ? { use?: never }
  : { use: UseInput<Spec> };

type RuntimesField<Spec extends AppSpec> = [keyof OwnRuntimesOf<Spec>] extends [never]
  ? { runtimes?: never }
  : { runtimes: RuntimeInput<Spec> };

type ServicesField<Spec extends AppSpec> = [keyof ServicesOf<Spec>] extends [never]
  ? { services?: never }
  : { services: ServiceInput<Spec> };

type PlatformsField<Spec extends AppSpec> = [keyof PlatformsOf<Spec>] extends [never]
  ? { platforms?: never }
  : { platforms: PlatformInput<Spec> };

type AppVocabularyField<Spec extends AppSpec> = [keyof OwnVocabularyOf<Spec>] extends [never]
  ? { vocabulary?: never }
  : { vocabulary: AppVocabularyInput<Spec> };

type SliceVocabularyField<Spec extends AppSpec> = [keyof OwnVocabularyOf<Spec>] extends [never]
  ? { vocabulary?: never }
  : { vocabulary: SliceVocabularyInput<Spec> };

type WorkflowsField<Spec extends AppSpec> = [keyof WorkflowsOf<Spec>] extends [never]
  ? { workflows?: never }
  : { workflows: WorkflowInput<Spec> };

type UIField<Spec extends AppSpec> = [keyof UIOf<Spec>] extends [never]
  ? { ui?: never }
  : { ui: UIInput<Spec> };

type ScenariosField<Spec extends AppSpec> = {
  scenarios?: ScenarioInput<Spec>;
};

type EnvironmentsField<Spec extends AppSpec> = {
  environments?: EnvironmentInput<Spec>;
};

export type AppDef<Spec extends AppSpec> = IdentityInput<Spec> & {
  name?: string;
  version?: number;
  tokens?: TokenOverrides;
} & ScenariosField<Spec> &
  EnvironmentsField<Spec> &
  ActivitiesField<Spec> &
  ResourcesField<Spec> &
  UseField<Spec> &
  RuntimesField<Spec> &
  ServicesField<Spec> &
  PlatformsField<Spec> &
  AppVocabularyField<Spec> &
  WorkflowsField<Spec>;

export type ResolvedAppDef<Spec extends AppSpec> = {
  name?: string;
  scenarios?: Record<string, ScenarioCase<any>>;
  tokens?: TokenOverrides;
  environments?: RuntimeEnvironmentRegistry;
  identify: IdentifyFn<Spec>;
  version: number;
  activities: Record<string, unknown>;
  resources: Record<string, unknown>;
  runtimes: Record<string, unknown>;
  services: Record<string, unknown>;
  workflows: Record<string, unknown>;
  routes?: RouteDefsFor<Spec>;
  use?: Record<string, SliceRef<any>>;
  platforms?: unknown;
  vocabulary?: (ctx: any) => unknown;
};

export type SliceDef<Spec extends AppSpec> = ScenariosField<Spec> &
  ActivitiesField<Spec> &
  ResourcesField<Spec> &
  UseField<Spec> &
  RuntimesField<Spec> &
  ServicesField<Spec> &
  UIField<Spec> &
  SliceVocabularyField<Spec> &
  WorkflowsField<Spec>;

export type Slice<Spec extends AppSpec = AppSpec> = SliceRef<Spec> & {
  def: SliceDef<Spec>;
};

type EventForCmd<R extends ResourceSpec, Cmd extends CommandSpec> =
  EventNameFor<Cmd> extends string
    ? EventNameFor<Cmd> extends keyof R["Events"]
      ? { [K in EventNameFor<Cmd>]: (payload: R["Events"][K]) => void }
      : {}
    : {};

export type CommandCtx<
  Spec extends AppSpec,
  R extends ResourceSpec,
  Cmd extends CommandSpec = never,
> = {
  readonly state: R["State"];
  readonly actor: ActorOf<Spec>;
  readonly key: R["Key"];
  emit: EventForCmd<R, Cmd>;
  setPresence: (patch: Partial<R["Presence"]>) => void;
  fail: ErrorFor<Cmd> extends string | [string, any]
    ? ErrorFor<Cmd> extends string
      ? (code: ErrorFor<Cmd>) => void
      : ErrorFor<Cmd> extends [infer Code extends string, infer Data]
        ? (code: Code, data: Data) => void
        : never
    : never;
  id: () => string;
  now: () => number;
};

export type CommandRuntimeError = "forbidden" | "internal_error" | "timeout";

type CommandErrorCode<E> = CommandRuntimeError | (E extends string
  ? E
  : E extends [infer Code, any]
    ? Code
    : never);

export type CommandReceipt<E = never> = Promise<
  | { ok: true; cursor?: number }
  | {
      ok: false;
      error: CommandErrorCode<E>;
      data?: E extends [string, infer Data] ? Data : never;
    }
>;

export type SyncMeta = {
  cursor: number;
  syncing: boolean;
  stale: boolean;
  error: string | null;
};

type SignalPayloads<R extends ResourceSpec> =
  R["Signals"] extends Record<string, any> ? R["Signals"] : {};

type StreamPayloads<R extends ResourceSpec> =
  R["Streams"] extends Record<string, StreamSpec> ? R["Streams"] : {};

type StreamOpenPayload<
  R extends ResourceSpec,
  Name extends keyof StreamPayloads<R>,
> = StreamPayloads<R>[Name] extends { Open: infer Payload } ? Payload : never;

type StreamChunkPayload<
  R extends ResourceSpec,
  Name extends keyof StreamPayloads<R>,
> = StreamPayloads<R>[Name] extends { Chunk: infer Payload } ? Payload : never;

type StreamClosePayload<
  R extends ResourceSpec,
  Name extends keyof StreamPayloads<R>,
> = StreamPayloads<R>[Name] extends { Close: infer Payload } ? Payload : never;

type PayloadArg<Payload> = [Payload] extends [never] ? [] : [payload: Payload];

type PayloadField<Payload> = [Payload] extends [never]
  ? { readonly payload?: never }
  : { readonly payload: Payload };

export type ResourceSignal<
  Spec extends AppSpec,
  R extends ResourceSpec,
  Name extends keyof SignalPayloads<R> = keyof SignalPayloads<R>,
> = Omit<TransientSignal, "actor" | "name" | "payload"> & {
  readonly actor: ActorOf<Spec>;
  readonly key: R["Key"];
  readonly name: Name;
  readonly payload: SignalPayloads<R>[Name];
};

type SignalSenders<R extends ResourceSpec> = {
  [SK in keyof SignalPayloads<R>]: (payload: SignalPayloads<R>[SK]) => boolean;
};

type SignalListeners<Spec extends AppSpec, R extends ResourceSpec> = {
  [SK in keyof SignalPayloads<R>]: (
    handler: (signal: ResourceSignal<Spec, R, SK>) => void,
  ) => () => void;
};

export type ResourceStreamEvent<
  Spec extends AppSpec,
  R extends ResourceSpec,
  Name extends keyof StreamPayloads<R> = keyof StreamPayloads<R>,
> = Omit<TransientStreamEvent, "actor" | "name" | "payload" | "kind"> & {
  readonly actor: ActorOf<Spec>;
  readonly key: R["Key"];
  readonly name: Name;
} & (
    | ({ readonly kind: "open" } & PayloadField<StreamOpenPayload<R, Name>>)
    | ({ readonly kind: "chunk"; readonly seq: number } & PayloadField<
        StreamChunkPayload<R, Name>
      >)
    | ({ readonly kind: "close"; readonly seq: number } & PayloadField<
        StreamClosePayload<R, Name>
      >)
    | { readonly kind: "cancel"; readonly reason?: string }
  );

export type ResourceStreamHandle<
  R extends ResourceSpec,
  Name extends keyof StreamPayloads<R>,
> = {
  readonly id: string;
  readonly name: Name;
  push(payload: StreamChunkPayload<R, Name>): boolean;
  close(...args: PayloadArg<StreamClosePayload<R, Name>>): boolean;
  cancel(reason?: string): boolean;
};

type StreamOpeners<R extends ResourceSpec> = {
  [SK in keyof StreamPayloads<R>]: (
    ...args: PayloadArg<StreamOpenPayload<R, SK>>
  ) => ResourceStreamHandle<R, SK> | null;
};

type StreamWatchers<Spec extends AppSpec, R extends ResourceSpec> = {
  [SK in keyof StreamPayloads<R>]: (
    handler: (event: ResourceStreamEvent<Spec, R, SK>) => void,
  ) => () => void;
};

export type Client<Spec extends AppSpec> = {
  connected: boolean;
  dispose: () => void;
} & ResourceClient<Spec>;

type ResourceClientScope<Spec extends AppSpec, R extends ResourceSpec> = {
  [VK in keyof R["Queries"]]: R["Queries"][VK];
} & {
  [CK in keyof R["Commands"]]: (
    ...args: CommandArgs<R["Commands"][CK]>
  ) => CommandReceipt<CommandError<R["Commands"][CK]>>;
} & {
  sync: SyncMeta;
  send: SignalSenders<R>;
  on: SignalListeners<Spec, R>;
  open: StreamOpeners<R>;
  watch: StreamWatchers<Spec, R>;
  subscribe: (
    fn: (scope: { [VK in keyof R["Queries"]]: R["Queries"][VK] }) => void,
  ) => () => void;
};

export type ResourceClient<
  Spec extends AppSpec,
  Resources extends Record<string, any> = ComposedResourceMapOf<Spec>,
> = {
  [K in keyof Resources]: (
    key: Resources[K] extends ResourceSpec ? Resources[K]["Key"] : never,
  ) => Resources[K] extends ResourceSpec
    ? ResourceClientScope<Spec, Resources[K]>
    : never;
};

export type App<Spec extends AppSpec> = {
  def: ResolvedAppDef<Spec>;
  previous?: App<any>;
  slices: Record<string, SliceRef<any> & { def: any }>;
  scenarios: Record<string, ScenarioCase<any>>;
  createState: (resource: string) => any;
  applyEvent: (
    resource: string,
    state: any,
    event: {
      id: string;
      seq: number;
      at: number;
      actor: ActorOf<Spec>;
      name: string;
      payload: any;
    },
    eventVersion?: number,
  ) => void;
  snapshot: (state: any, seq: number) => { version: number; seq: number; data: unknown };
  restore: (resource: string, snap: { version: number; data: unknown }) => any;
  runCommand: (
    resource: string,
    state: any,
    actor: ActorOf<Spec>,
    key: any,
    name: string,
    args: any[],
    onEvent: (event: {
      id: string;
      seq: number;
      at: number;
      actor: ActorOf<Spec>;
      name: string;
      payload: any;
    }) => void,
    onSetPresence: (patch: any) => void,
    onError: (error: string, data?: any) => void,
    runtime?: {
      id?: () => string;
      now?: () => number;
    },
  ) => void;
};

type AppResourcesOf<A> = A extends App<infer S> ? ComposedResourceMapOf<S> : never;

type MigrateDef<
  Prev extends App<any>,
  Resources extends Record<string, any> = AppResourcesOf<Prev>,
> = {
  previous: Prev;
  migrate?: {
    state?: {
      [R in keyof Resources]?: (
        data: Resources[R] extends { State: infer S } ? S : never,
      ) => any;
    };
    event?: {
      [R in keyof Resources]?: <
        E extends keyof (
          Resources[R] extends { Events: infer EV } ? EV : never
        ) & string,
      >(
        name: E,
        payload: Resources[R] extends { Events: infer EV } ? EV[E & keyof EV] : never,
      ) => { name: string; payload: any };
    };
  };
};

export function defineApp<Spec extends AppSpec, Prev extends App<any> = never>(
  def: AppDef<Spec> &
    NoUnsupportedSpecSections<Spec, AppSpecSection> &
    NamingRules<Spec> &
    ([Prev] extends [never] ? {} : MigrateDef<Prev>),
): App<Spec>;
export function defineApp(def: any): App<any> {
  const raw = def;
  const previous = raw.previous;
  const resolvedDef = {
    ...raw,
    identify: raw.identify ?? defaultIdentify,
    version: raw.version ?? (previous ? previous.def.version + 1 : 1),
    activities: composeActivities(raw),
    resources: composeResources(raw),
    runtimes: composeRuntimes(raw),
    services: composeServices(raw),
    workflows: composeWorkflows(raw),
    routes: composeRoutes(raw),
  } as ResolvedAppDef<any>;
  const runtimeDef = resolvedDef as unknown as RuntimeResolvedDef;

  return {
    def: resolvedDef,
    previous,
    slices: raw.use ?? {},
    scenarios: composeScenarios(raw),
    createState: (r: string) => {
      const res = runtimeDef.resources[r];
      if (!res) return undefined;
      return structuredClone(initialResourceState(res));
    },
    applyEvent: (r, s, e, ev) => applyEventImpl(runtimeDef, r, s, e, ev, previous),
    snapshot: (s, seq) => ({ version: resolvedDef.version, seq, data: structuredClone(s) }),
    restore: (r, snap) => restoreImpl(runtimeDef, r, snap, previous),
    runCommand: (r, s, a, k, n, args, onE, onSP, onErr, runtime) =>
      runCommandImpl(runtimeDef, r, s, a, k, n, args, onE, onSP, onErr, runtime),
  };
}

function defaultIdentify({ token }: { token: string }): { id: string } {
  return { id: token || "anonymous" };
}

type RuntimeSlice = {
  def: ComposableRuntimeDef;
};

type RuntimeWebRouteDef = {
  path: string;
  guard?: (ctx: any) => true | false | UINode | { route: string; params?: any; query?: any };
  redirect?: (ctx: any) => { route: string; params?: any; query?: any } | null | undefined;
  view: (ctx: any) => UINode;
};

type RuntimeEvent = {
  id: string;
  seq: number;
  at: number;
  actor: any;
  name: string;
  payload: any;
};

type RuntimeResolvedDef = {
  version: number;
  resources: Record<string, any>;
  migrate?: {
    state?: Record<string, (data: any) => any>;
    event?: Record<
      string,
      (name: string, payload: any) => { name: string; payload: any }
    >;
  };
};

type ComposableRuntimeDef = {
  use?: Record<string, RuntimeSlice>;
  resources?: Record<string, unknown>;
  runtimes?: Record<string, unknown>;
  activities?: Record<string, unknown>;
  services?: Record<string, unknown>;
  workflows?: Record<string, unknown>;
  scenarios?: Record<string, ScenarioCase<any>>;
  platforms?: {
    Web?: {
      routes?: Record<string, RuntimeWebRouteDef>;
    };
  };
};

export function defineSlice<Spec extends AppSpec>(
  def: SliceDef<Spec> & NoUnsupportedSpecSections<Spec, SliceSpecSection> & NamingRules<Spec>,
): Slice<Spec>;
export function defineSlice(def: any): Slice<any> {
  return { def, [sliceSpecBrand]: undefined as never };
}

function composeResources(def: ComposableRuntimeDef): Record<string, unknown> {
  const resources: Record<string, any> = {};

  function addResource(resource: string, value: unknown, owner: string) {
    if (Object.prototype.hasOwnProperty.call(resources, resource)) {
      throw new Error(`Duplicate resource "${resource}" while composing ${owner}`);
    }
    resources[resource] = value;
  }

  visitUsedSlices(def.use, (slicePath, slice) => {
    for (const [resource, value] of Object.entries(slice.def.resources ?? {})) {
      addResource(resource, value, `slice "${slicePath}"`);
    }
  });

  for (const [resource, value] of Object.entries(def.resources ?? {})) {
    addResource(resource, value, "app resources");
  }

  return resources;
}

function composeRuntimes(def: ComposableRuntimeDef): Record<string, unknown> {
  const runtimes: Record<string, any> = {};

  function addRuntime(runtime: string, value: unknown) {
    const current = runtimes[runtime] ?? {};
    runtimes[runtime] = mergeRuntime(current, value);
  }

  visitUsedSlices(def.use, (_slicePath, slice) => {
    for (const [runtime, value] of Object.entries(slice.def.runtimes ?? {})) {
      addRuntime(runtime, value);
    }
  });

  for (const [runtime, value] of Object.entries(def.runtimes ?? {})) {
    addRuntime(runtime, value);
  }

  return runtimes;
}

function mergeRuntime(current: Record<string, any>, next: unknown): Record<string, any> {
  if (!next || typeof next !== "object") return current;
  const candidate = next as { Capabilities?: Record<string, true> };
  return {
    ...current,
    ...candidate,
    Capabilities: {
      ...(current.Capabilities ?? {}),
      ...(candidate.Capabilities ?? {}),
    },
  };
}

function composeActivities(def: ComposableRuntimeDef): Record<string, unknown> {
  const activities: Record<string, unknown> = {};

  function addActivity(activity: string, value: unknown, owner: string) {
    if (Object.prototype.hasOwnProperty.call(activities, activity)) {
      throw new Error(`Duplicate activity "${activity}" while composing ${owner}`);
    }
    activities[activity] = value;
  }

  visitUsedSlices(def.use, (slicePath, slice) => {
    for (const [activity, value] of Object.entries(slice.def.activities ?? {})) {
      addActivity(`${slicePath}.${activity}`, value, `slice "${slicePath}" activities`);
    }
  });

  for (const [activity, value] of Object.entries(def.activities ?? {})) {
    addActivity(activity, value, "app activities");
  }

  return activities;
}

function composeServices(def: ComposableRuntimeDef): Record<string, unknown> {
  const services: Record<string, unknown> = {};

  function addService(service: string, value: unknown, owner: string) {
    if (Object.prototype.hasOwnProperty.call(services, service)) {
      throw new Error(`Duplicate service "${service}" while composing ${owner}`);
    }
    services[service] = value;
  }

  visitUsedSlices(def.use, (slicePath, slice) => {
    for (const [service, value] of Object.entries(slice.def.services ?? {})) {
      addService(`${slicePath}.${service}`, value, `slice "${slicePath}" services`);
    }
  });

  for (const [service, value] of Object.entries(def.services ?? {})) {
    addService(service, value, "app services");
  }

  return services;
}

function composeWorkflows(def: ComposableRuntimeDef): Record<string, unknown> {
  const workflows: Record<string, unknown> = {};

  function addWorkflow(workflow: string, value: unknown, owner: string) {
    if (Object.prototype.hasOwnProperty.call(workflows, workflow)) {
      throw new Error(`Duplicate workflow "${workflow}" while composing ${owner}`);
    }
    workflows[workflow] = value;
  }

  visitUsedSlices(def.use, (slicePath, slice) => {
    for (const [workflow, value] of Object.entries(slice.def.workflows ?? {})) {
      addWorkflow(`${slicePath}.${workflow}`, value, `slice "${slicePath}" workflows`);
    }
  });

  for (const [workflow, value] of Object.entries(def.workflows ?? {})) {
    addWorkflow(workflow, value, "app workflows");
  }

  return workflows;
}

function composeRoutes(def: ComposableRuntimeDef): Record<string, RouteDef<any>> | undefined {
  const routes: Record<string, RouteDef<any>> = {};

  function addRoute(route: string, value: RuntimeWebRouteDef, owner: string) {
    if (routes[route]) {
      throw new Error(`Duplicate route "${route}" while composing ${owner}`);
    }
    routes[route] = {
      path: value.path,
      guard: value.guard,
      redirect: value.redirect,
      render: value.view,
    };
  }

  const webRoutes = def.platforms?.Web?.routes;
  for (const [route, value] of Object.entries(webRoutes ?? {})) {
    addRoute(route, value, "Web platform");
  }

  return Object.keys(routes).length > 0 ? routes : undefined;
}

function normalizeScenarioInput(
  input: Record<string, ScenarioCase<any>> | undefined,
): Record<string, ScenarioCase<any>> {
  if (!input) return {};
  return input;
}

function composeScenarios(def: ComposableRuntimeDef): Record<string, ScenarioCase<any>> {
  const scenarios: Record<string, ScenarioCase<any>> = {};

  function addScenario(name: string, value: ScenarioCase<any>, owner: string) {
    if (Object.prototype.hasOwnProperty.call(scenarios, name)) {
      throw new Error(`Duplicate scenario "${name}" while composing ${owner}`);
    }
    scenarios[name] = value;
  }

  visitUsedSlices(def.use, (slicePath, slice) => {
    const scenarioRecords = normalizeScenarioInput(slice.def.scenarios);
    for (const [scenarioName, value] of Object.entries(scenarioRecords)) {
      addScenario(`${slicePath}.${scenarioName}`, value, `slice "${slicePath}" scenarios`);
    }
  });

  const appScenarios = normalizeScenarioInput(def.scenarios);
  for (const [scenarioName, value] of Object.entries(appScenarios)) {
    addScenario(scenarioName, value, "app scenarios");
  }

  return scenarios;
}

function visitUsedSlices(
  use: Record<string, RuntimeSlice> | undefined,
  visitor: (path: string, slice: RuntimeSlice) => void,
  parentPath = "",
) {
  for (const [name, slice] of Object.entries(use ?? {})) {
    const path = parentPath ? `${parentPath}.${name}` : name;
    visitUsedSlices(slice.def.use, visitor, path);
    visitor(path, slice);
  }
}

function restoreImpl(
  def: RuntimeResolvedDef,
  resource: string,
  snap: { version: number; data: unknown },
  previous?: App<any>,
): any {
  const res = def.resources[resource];
  if (!res) return undefined;
  const state = structuredClone(initialResourceState(res));
  if (!snap) return state;
  if (snap.version === def.version) return structuredClone(snap.data);
  if (snap.version < def.version && previous) {
    const defs = migrationLineage(def, previous);
    let data = structuredClone(snap.data);
    for (const d of defs) {
      if (d.version > snap.version && d.version <= def.version) {
        const migrate = d.migrate;
        if (migrate?.state?.[resource]) {
          data = migrate.state[resource](data);
        }
      }
    }
    if (data !== undefined) return data;
  }
  return state;
}

function initialResourceState(resource: { initial: unknown }): unknown {
  return resource.initial;
}

function applyEventImpl(
  def: RuntimeResolvedDef,
  resource: string,
  state: any,
  event: RuntimeEvent,
  eventVersion?: number,
  previous?: App<any>,
): void {
  let name = event.name;
  let payload = event.payload;
  if (eventVersion !== undefined && eventVersion < def.version && previous) {
    const defs = migrationLineage(def, previous);
    for (const d of defs) {
      if (d.version > eventVersion && d.version <= def.version) {
        const migrate = d.migrate;
        if (migrate?.event?.[resource]) {
          const upcasted = migrate.event[resource](name, payload);
          name = upcasted.name;
          payload = upcasted.payload;
        }
      }
    }
  }
  const handler = def.resources[resource]?.events[name];
  if (!handler) return;
  handler({ state, payload, actor: event.actor, at: event.at, seq: event.seq });
}

function migrationLineage(def: RuntimeResolvedDef, previous: App<any>): RuntimeResolvedDef[] {
  const links: RuntimeResolvedDef[] = [];
  let cur: App<any> | undefined = previous;
  while (cur) {
    links.push(cur.def as unknown as RuntimeResolvedDef);
    cur = cur.previous;
  }
  links.reverse();
  return [...links, def];
}

function runCommandImpl(
  def: RuntimeResolvedDef,
  resource: string,
  state: any,
  actor: any,
  key: any,
  name: string,
  args: any[],
  onEvent: (event: RuntimeEvent) => void,
  onSetPresence: (patch: any) => void,
  onError: (error: string, data?: any) => void,
  runtime: { id?: () => string; now?: () => number } = {},
): void {
  const resDef: any = (def.resources as Record<string, any>)[resource];
  if (!resDef) return;
  const fn = resDef.commands?.[name];
  if (!fn) return;

  const frozenState = structuredClone(state);
  let seq = 0;

  const eventMethods: any = {};
  for (const ek of Object.keys(resDef.events)) {
    eventMethods[ek] = (payload: any) => {
      onEvent({
        id: (runtime.id ?? nextId)(),
        seq: seq++,
        at: (runtime.now ?? Date.now)(),
        actor,
        name: ek,
        payload,
      });
    };
  }

  const ctx: any = {
    state: frozenState,
    actor,
    key,
    emit: eventMethods,
    setPresence: onSetPresence,
    fail: (code: string, data?: any) => {
      onError(code, data);
    },
    id: runtime.id ?? nextId,
    now: runtime.now ?? Date.now,
  };

  fn(ctx, ...args);
}

function nextId() {
  return crypto.randomUUID();
}
