import type { App, AppSpec } from "framework/core";

export type AppManifest = {
  name: string;
  version: number;
  slices: Array<{
    name: string;
    activities: string[];
    resources: string[];
    services: string[];
    workflows: string[];
    components: string[];
    vocabulary: string[];
    scenarios: string[];
    platforms: string[];
  }>;
  activities: string[];
  resources: Array<{
    name: string;
    commands: string[];
    events: string[];
    queries: string[];
    signals: string[];
    streams: string[];
  }>;
  runtimes: string[];
  services: string[];
  workflows: string[];
  capabilityRequirements: string[];
  vocabulary: string[];
  scenarios: string[];
  routes: Array<{ name: string; path: string }>;
  platforms: string[];
  tokens: string[];
  deployables: string[];
};

export function createAppManifest<Spec extends AppSpec>(app: App<Spec>): AppManifest {
  return {
    name: app.def.name ?? "app",
    version: app.def.version,
    slices: sliceManifestEntries(app.slices),
    activities: Object.keys(app.def.activities),
    resources: Object.entries(app.def.resources as Record<string, any>).map(([name, resource]) => ({
      name,
      commands: Object.keys(resource.commands ?? {}),
      events: Object.keys(resource.events ?? {}),
      queries: Object.keys(resource.queries ?? {}),
      signals: Object.keys(resource.signals ?? {}),
      streams: Object.keys(resource.streams ?? {}),
    })),
    runtimes: Object.keys(app.def.runtimes),
    services: Object.keys(app.def.services),
    workflows: Object.keys(app.def.workflows),
    capabilityRequirements: capabilityRequirements(app.def.services, app.def.activities),
    vocabulary: vocabularyNames(app.def.vocabulary, appVocabularyProbe(app)),
    scenarios: Object.keys(app.scenarios),
    routes: Object.entries(app.def.routes ?? {}).map(([name, route]) => ({
      name,
      path: route.path,
    })),
    platforms: app.def.routes ? ["Web"] : [],
    tokens: tokenNames(app.def.tokens),
    deployables: ["Web", "Server", "Worker"],
  };
}

function componentNames(ui: unknown): string[] {
  const web = (ui as { Web?: Record<string, unknown> } | undefined)?.Web;
  if (web) return Object.keys(web);
  return [];
}

function sliceManifestEntries(
  slices: App<any>["slices"],
  parentPath = "",
): AppManifest["slices"] {
  const entries: AppManifest["slices"] = [];

  for (const [name, slice] of Object.entries(slices) as Array<
    [string, App<any>["slices"][string]]
  >) {
    const path = parentPath ? `${parentPath}.${name}` : name;
    entries.push({
      name: path,
      activities: Object.keys(slice.def.activities ?? {}),
      resources: Object.keys(slice.def.resources ?? {}),
      services: Object.keys(slice.def.services ?? {}),
      workflows: Object.keys(slice.def.workflows ?? {}),
      components: componentNames(slice.def.ui),
      vocabulary: vocabularyNames(slice.def.vocabulary),
      scenarios: scenarioNames(slice.def.scenarios),
      platforms: platformNames(slice.def.ui),
    });
    entries.push(...sliceManifestEntries(slice.def.use ?? {}, path));
  }

  return entries;
}

function capabilityRequirements(...groups: Array<Record<string, unknown>>): string[] {
  const capabilities = new Set<string>();
  for (const group of groups) {
    for (const value of Object.values(group)) {
      if (typeof value !== "object" || value === null) continue;
      const requirements = (value as { requires?: readonly string[] }).requires ?? [];
      for (const requirement of requirements) capabilities.add(requirement);
    }
  }
  return [...capabilities].sort();
}

function vocabularyNames(input: unknown, probe = vocabularyProbe()): string[] {
  if (!input) return [];
  if (typeof input !== "function") return [];
  try {
    const result = input(probe);
    return Object.keys(result ?? {});
  } catch {
    return ["<dynamic>"];
  }
}

function appVocabularyProbe(app: App<any>): any {
  const probe = vocabularyProbe();
  const vocabulary: Record<string, unknown> = {};

  for (const slice of Object.values(app.slices)) {
    mergeSliceProbeVocabulary(vocabulary, slice, probe);
  }

  return {
    ...probe,
    ...vocabulary,
  };
}

function mergeSliceProbeVocabulary(
  target: Record<string, unknown>,
  slice: App<any>["slices"][string],
  probe: any,
) {
  for (const dependency of Object.values(slice.def.use ?? {}) as App<any>["slices"][string][]) {
    mergeSliceProbeVocabulary(target, dependency, probe);
  }

  const vocabularyInput = slice.def.vocabulary as ((ctx: any) => unknown) | undefined;
  mergeProbeVocabulary(
    target,
    vocabularyInput?.({
      ...probe,
      ...target,
    }),
  );
}

function mergeProbeVocabulary(target: Record<string, unknown>, source: unknown) {
  if (!source || typeof source !== "object") return;
  for (const [name, value] of Object.entries(source)) {
    if (!(name in target)) target[name] = value;
  }
}

function scenarioNames(input: unknown): string[] {
  if (!input) return [];
  return Object.keys(input as Record<string, unknown>);
}

function platformNames(ui: unknown): string[] {
  if (!ui || typeof ui !== "object") return [];
  return Object.keys(ui as Record<string, unknown>);
}

function tokenNames(input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  return Object.keys(input as Record<string, unknown>);
}

function vocabularyProbe(): any {
  const chain: any = new Proxy(() => undefined, {
    get() {
      return chain;
    },
    apply() {
      return chain;
    },
  });
  const Expect = () => ({
    toBe() {},
    toEqual() {},
    toSatisfy() {},
    toExist() {},
  });
  return {
    Actor: { current: {} },
    Capabilities: {
      current: {},
      use: () => chain,
    },
    Scenario: {
      given() {},
      when() {},
      then() {},
      note() {},
    },
    Sessions: {
      current: () => [],
      join: () => ({ id: "probe", actor: {}, presence: {} }),
      leave() {},
    },
    Time: {
      now: () => 0,
      freeze() {},
      advance() {},
    },
    Web: {
      route: () => ({
        path: "",
        shouldExist() {},
        shouldHavePath() {},
      }),
    },
    Resources: chain,
    Expect,
    Platform: {},
    Runtime: {
      Resources: chain,
      Expect,
      Platform: {},
    },
  };
}
