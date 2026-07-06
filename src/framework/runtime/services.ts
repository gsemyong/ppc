import type {
  App,
  AppSpec,
  Client,
  ComposedWorkflowCallers,
  ServiceDef,
  ServiceStop,
} from "framework/core";

export type StartServicesOpts<Spec extends AppSpec> = {
  Resources: Client<Spec>;
  Workflows?: ComposedWorkflowCallers<Spec>;
  capabilities?: Record<string, unknown>;
  runtime?: string;
};

export type ServicesHandle = {
  stop: () => Promise<void>;
};

export async function startAppServices<Spec extends AppSpec>(
  app: App<Spec>,
  opts: StartServicesOpts<Spec>,
): Promise<ServicesHandle> {
  const stops: ServiceStop[] = [];
  const capabilities = opts.capabilities ?? {};
  const runtime = opts.runtime ?? Object.keys(app.def.runtimes)[0] ?? "ServerWorker";
  const workflows = opts.Workflows ?? ({} as ComposedWorkflowCallers<Spec>);

  for (const [name, value] of Object.entries(app.def.services)) {
    if (!isServiceDef(value)) continue;
    const service = value as ServiceDef<Spec, string, any>;
    const serviceRuntime = service.runtime ?? runtime;
    if (serviceRuntime !== runtime) continue;

    for (const requirement of service.requires ?? []) {
      if (!(requirement in capabilities)) {
        throw new Error(`Service "${name}" requires missing capability "${requirement}"`);
      }
    }

    const stop = await service.start({
      App: app,
      Resources: opts.Resources,
      Workflows: scopedWorkflows(workflows, name) as ComposedWorkflowCallers<Spec>,
      Capabilities: capabilities as any,
      Runtime: {
        name: serviceRuntime,
      },
    });

    if (typeof stop === "function") stops.push(stop);
  }

  return {
    async stop() {
      for (const stop of stops.toReversed()) {
        await stop();
      }
    },
  };
}

function scopedWorkflows<Spec extends AppSpec>(
  workflows: ComposedWorkflowCallers<Spec>,
  serviceName: string,
): ComposedWorkflowCallers<Spec> {
  const owner = serviceOwnerPath(serviceName);
  if (!owner) return workflows;

  const local = valueAtPath(workflows, owner);
  if (typeof local !== "object" || local === null) return workflows;
  return {
    ...(workflows as Record<string, unknown>),
    ...(local as Record<string, unknown>),
  } as ComposedWorkflowCallers<Spec>;
}

function serviceOwnerPath(serviceName: string): string | undefined {
  const lastDot = serviceName.lastIndexOf(".");
  return lastDot === -1 ? undefined : serviceName.slice(0, lastDot);
}

function valueAtPath(target: unknown, path: string): unknown {
  let cursor = target;
  for (const part of path.split(".")) {
    if (typeof cursor !== "object" || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

function isServiceDef(value: unknown): value is ServiceDef<any, any, any> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ServiceDef).start === "function"
  );
}
