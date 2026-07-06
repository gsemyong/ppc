import type { App, AppSpec, Client } from "framework/core";
import { connect } from "framework/sync/client";
import type { ClientStorage } from "framework/storage/types";
import * as uiRuntime from "framework/ui";
import { createComponentState, renderUI, useResource, type UINode } from "framework/ui";

export type RenderWebAppOpts<Spec extends AppSpec> = {
  target: HTMLElement;
  wsUrl?: string;
  token?: string;
  api?: Client<Spec>;
};

export async function renderWebApp<Spec extends AppSpec>(
  app: App<Spec>,
  opts: RenderWebAppOpts<Spec>,
): Promise<void | (() => void)> {
  const api =
    opts.api ??
    (await connect(app, {
      wsUrl: opts.wsUrl ?? `ws://${location.host}/ws`,
      token: opts.token ?? new URLSearchParams(location.search).get("token") ?? "dev-root",
      storage: createEphemeralClientStorage(),
    }));

  if (app.def.routes) {
    const routes = app.def.routes as Record<
      string,
      {
        path: string;
        guard?: (ctx: any) => true | false | UINode | { route: string; params?: any; query?: any };
        redirect?: (ctx: any) => { route: string; params?: any; query?: any } | null | undefined;
        render: (ctx: any) => UINode;
      }
    >;
    const Resources = createResources(api);
    const Navigation = createNavigation(app);
    const components = createComponents(app, Resources, Navigation);
    const routeName = new URLSearchParams(location.search).get("route");
    const route = (routeName ? routes[routeName] : undefined) ?? routeForPath(routes, location.pathname);
    if (!route) {
      const cleanup = renderUI(
        () => renderNotFound(app, Resources, Navigation, components, location.pathname),
        opts.target,
        { tokens: app.def.tokens },
      );
      return () => {
        cleanup();
        api.dispose();
      };
    }
    const Params = matchRouteParams(route.path, location.pathname);
    const Query = readQuery(new URLSearchParams(location.search));
    const routeCtx = {
      App: app,
      Resources,
      UI: uiRuntime,
      State: createComponentState(`route:${route.path}:${JSON.stringify(Params)}`),
      Navigation,
      Params,
      Query,
      ...components,
    };
    const redirect = route.redirect?.(routeCtx);
    if (redirect) {
      location.replace(hrefForTarget(Navigation, redirect));
      return () => api.dispose();
    }
    const guard = route.guard?.(routeCtx);
    let guardNode: UINode | undefined;
    if (guard === true || guard === false || guard === undefined) {
      guardNode = undefined;
    } else if (isNavigationTarget(guard)) {
      location.replace(hrefForTarget(Navigation, guard));
      return () => api.dispose();
    } else {
      guardNode = guard as UINode;
    }

    const cleanup = renderUI(
      () => {
        if (guard === false) {
          return renderNotFound(app, Resources, Navigation, components, location.pathname);
        }
        if (guardNode !== undefined) return guardNode;
        return route.render(routeCtx);
      },
      opts.target,
      { tokens: app.def.tokens },
    );

    const dispose = () => {
      cleanup();
      api.dispose();
    };

    window.addEventListener("beforeunload", dispose, { once: true });
    return dispose;
  }

  opts.target.textContent = "No web route is defined for this app.";
  return () => api.dispose();
}

function createEphemeralClientStorage(): ClientStorage {
  let snapshot: unknown;
  return {
    loadSnapshot() {
      return snapshot;
    },
    saveSnapshot(nextSnapshot) {
      snapshot = nextSnapshot;
    },
  };
}

function renderNotFound<Spec extends AppSpec>(
  app: App<Spec>,
  Resources: Client<Spec>,
  Navigation: unknown,
  components: Record<string, unknown>,
  path: string,
): UINode {
  const notFound = (
    app.def.platforms as { Web?: { notFound?: (ctx: Record<string, unknown>) => UINode } } | undefined
  )?.Web?.notFound;
  if (!notFound) return uiRuntime.Text({ children: "No route is defined for this app." });
  return notFound({
    App: app,
    Resources,
    UI: uiRuntime,
    State: createComponentState(`route:not-found:${path}`),
    Navigation,
    Path: path,
    ...components,
  });
}

function createResources<Spec extends AppSpec>(api: Client<Spec>) {
  return new Proxy(
    {},
    {
      get(_target, resource) {
        return (key: unknown) => useResource((api as any)[resource](key));
      },
    },
  ) as Client<Spec>;
}

function createComponents<Spec extends AppSpec>(
  app: App<Spec>,
  Resources: Client<Spec>,
  Navigation: unknown,
) {
  const components: Record<string, unknown> = {};
  const cache = new Map<string, Record<string, unknown>>();

  function buildSliceComponents(
    slice: App<any>["slices"][string],
    path: string,
  ): Record<string, unknown> {
    const cached = cache.get(path);
    if (cached) return cached;

    const next: Record<string, unknown> = {};
    cache.set(path, next);

    const dependencies: Record<string, unknown> = {};
    for (const [dependencyName, dependency] of Object.entries(slice.def.use ?? {}) as Array<
      [string, App<any>["slices"][string]]
    >) {
      const dependencyComponents = buildSliceComponents(dependency, `${path}.${dependencyName}`);
      if (Object.keys(dependencyComponents).length > 0) {
        dependencies[dependencyName] = dependencyComponents;
      }
    }

    const webUI = (
      slice.def.ui as
        | { Web?: Record<string, (props: Record<string, unknown>, ctx: unknown) => unknown> }
        | undefined
    )?.Web;

    if (webUI) {
      for (const [componentName, component] of Object.entries(webUI)) {
        next[componentName] = (props: Record<string, unknown>) =>
          component(props, {
            App: app,
            Resources,
            UI: uiRuntime,
            State: createComponentState(
              `${path}.${componentName}:${stableJson(props)}`,
            ),
            Navigation,
            Self: next,
            ...dependencies,
          });
      }
    }

    return next;
  }

  for (const [sliceName, slice] of Object.entries(app.slices)) {
    const next = buildSliceComponents(slice, sliceName);
    if (Object.keys(next).length > 0) components[sliceName] = next;
  }
  return components;
}

function createNavigation<Spec extends AppSpec>(app: App<Spec>) {
  const routes = app.def.routes as Record<string, { path: string }> | undefined;
  const href = (
    routeName: string,
    paramsOrOptions: Record<string, unknown> = {},
    options: { query?: Record<string, unknown> } = {},
  ) => {
    const route = routes?.[routeName];
    if (!route) return "/";
    const args = normalizeNavigationArgs(paramsOrOptions, options);
    return appendQuery(fillPath(route.path, args.params), args.query);
  };

  return {
    href,
    go(routeName: string, ...args: [Record<string, unknown>?, { query?: Record<string, unknown> }?]) {
      location.assign(href(routeName, ...args));
    },
    replace(
      routeName: string,
      ...args: [Record<string, unknown>?, { query?: Record<string, unknown> }?]
    ) {
      location.replace(href(routeName, ...args));
    },
    Link(props: {
      route: string;
      params?: Record<string, string>;
      query?: Record<string, unknown>;
      children?: unknown;
    }) {
      return uiRuntime.h("Link", {
        href: href(props.route, props.params ?? { query: props.query }, { query: props.query }),
        children: props.children,
      });
    },
  };
}

function hrefForTarget(
  Navigation: { href(route: string, params?: Record<string, unknown>, options?: { query?: Record<string, unknown> }): string },
  target: { route: string; params?: unknown; query?: unknown },
) {
  const params = objectRecord(target.params);
  const query = objectRecord(target.query);
  return Navigation.href(target.route, params ?? { query }, { query });
}

function isNavigationTarget(value: unknown): value is { route: string; params?: unknown; query?: unknown } {
  return typeof value === "object" && value !== null && typeof (value as { route?: unknown }).route === "string";
}

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function routeForPath<T extends { path: string }>(routes: Record<string, T>, pathname: string) {
  return Object.values(routes).find((route) => matchRouteParams(route.path, pathname) !== null);
}

function matchRouteParams(path: string, pathname: string): Record<string, string> | null {
  const routeParts = splitPath(path);
  const pathParts = splitPath(pathname);
  if (routeParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let index = 0; index < routeParts.length; index++) {
    const routePart = routeParts[index];
    const pathPart = pathParts[index];
    if (!routePart || pathPart === undefined) return null;
    if (routePart.startsWith(":")) {
      params[routePart.slice(1)] = decodeURIComponent(pathPart);
      continue;
    }
    if (routePart !== pathPart) return null;
  }
  return params;
}

function readQuery(search: URLSearchParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of search) {
    query[key] = value;
  }
  return query;
}

function fillPath(path: string, params: Record<string, string>): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) =>
    encodeURIComponent(params[name] ?? ""),
  );
}

function normalizeNavigationArgs(
  paramsOrOptions: Record<string, unknown> = {},
  options: { query?: Record<string, unknown> } = {},
) {
  if ("query" in paramsOrOptions && Object.keys(paramsOrOptions).length === 1) {
    return {
      params: {},
      query: paramsOrOptions.query as Record<string, unknown> | undefined,
    };
  }
  return {
    params: paramsOrOptions as Record<string, string>,
    query: options.query,
  };
}

function appendQuery(path: string, query: Record<string, unknown> | undefined): string {
  if (!query) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    search.set(key, String(value));
  }
  const next = search.toString();
  return next ? `${path}?${next}` : path;
}

function splitPath(path: string): string[] {
  return path.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, next) => {
    if (!next || typeof next !== "object" || Array.isArray(next)) return next;
    return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  });
}
