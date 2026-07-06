import { mkdir, rm } from "node:fs/promises";
import { basename, dirname, extname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { App, AppSpec } from "framework/core";
import { createAppManifest } from "framework/core/manifest";

type GeneratedPaths = {
  root: string;
  generated: string;
  web: string;
  webDist: string;
  manifest: string;
  webMain: string;
  webIndex: string;
  serverEntry: string;
  workerEntry: string;
};

const repoRoot = process.cwd();
const requestedCommand = Bun.argv[2];
const command = isCommand(requestedCommand) ? requestedCommand : "dev";
const appArg = command === "dev"
  ? requestedCommand ?? "src/app.tsx"
  : Bun.argv[3] ?? "src/app.tsx";
const appFile = resolve(repoRoot, appArg);
const paths = pathsForApp();

switch (command) {
  case "manifest":
    await writeManifestCommand(appFile, paths);
    break;
  case "generate":
    await generateCommand(appFile, paths);
    break;
  case "build":
    await buildCommand(appFile, paths);
    break;
  case "dev":
    await devCommand(appFile, paths);
    break;
}

async function writeManifestCommand(file: string, output: GeneratedPaths) {
  const app = await loadApp(file);
  await mkdir(output.root, { recursive: true });
  await Bun.write(output.manifest, `${JSON.stringify(createAppManifest(app), null, 2)}\n`);
  console.log(output.manifest);
}

async function generateCommand(file: string, output: GeneratedPaths) {
  await mkdir(output.generated, { recursive: true });
  await mkdir(output.web, { recursive: true });
  await writeManifestCommand(file, output);

  const appImport = importPath(output.webMain, file);
  const webRuntimeImport = importPath(
    output.webMain,
    resolve(repoRoot, "src/framework/runtime/web.ts"),
  );
  const serverAppImport = importPath(output.serverEntry, file);
  const serverImport = importPath(
    output.serverEntry,
    resolve(repoRoot, "src/framework/sync/server.ts"),
  );
  const localStorageImport = importPath(
    output.serverEntry,
    resolve(repoRoot, "src/framework/storage/local.ts"),
  );
  const workerAppImport = importPath(output.workerEntry, file);
  const clientImport = importPath(
    output.workerEntry,
    resolve(repoRoot, "src/framework/sync/client.ts"),
  );
  const localClientStorageImport = importPath(
    output.workerEntry,
    resolve(repoRoot, "src/framework/storage/local.ts"),
  );
  const servicesImport = importPath(
    output.workerEntry,
    resolve(repoRoot, "src/framework/runtime/services.ts"),
  );
  const workflowsImport = importPath(
    output.workerEntry,
    resolve(repoRoot, "src/framework/runtime/workflows.ts"),
  );

  await Bun.write(
    output.webMain,
    `import app from ${JSON.stringify(appImport)};
import { renderWebApp } from ${JSON.stringify(webRuntimeImport)};

await renderWebApp(app, {
  target: document.body,
  wsUrl: \`\${location.protocol === "https:" ? "wss" : "ws"}://\${location.hostname || "localhost"}:3000/ws\`,
});
`,
  );

  await Bun.write(
    output.serverEntry,
    `import app from ${JSON.stringify(serverAppImport)};
import { serve } from ${JSON.stringify(serverImport)};
import { createLocalBackend } from ${JSON.stringify(localStorageImport)};

serve(app, {
  port: Number(process.env.PORT ?? "3000"),
  backend: createLocalBackend(process.env.APP_STORAGE_DIR ?? ".runtime/server"),
});
`,
  );

  await Bun.write(
    output.workerEntry,
    `import app from ${JSON.stringify(workerAppImport)};
import { connect } from ${JSON.stringify(clientImport)};
import { createLocalClientStorage } from ${JSON.stringify(localClientStorageImport)};
import { startAppServices } from ${JSON.stringify(servicesImport)};
import { createLocalWorkflowStore, createWorkflowClient, createWorkflowEngine } from ${JSON.stringify(workflowsImport)};

const runtime = "ServerWorker";
const capabilitySource = app.def.environments?.Local?.runtimes?.[runtime]?.capabilities;
const capabilities =
  typeof capabilitySource === "function"
    ? await capabilitySource({ Runtime: { name: runtime } })
    : capabilitySource ?? {};

const Resources = await connect(app, {
  wsUrl: process.env.APP_WS_URL ?? "ws://localhost:3000/ws",
  token: process.env.APP_WORKER_TOKEN ?? "dev-worker",
  storage: createLocalClientStorage(process.env.APP_WORKER_SNAPSHOT ?? ".runtime/worker-snapshot.json"),
});

const workflowEngine = createWorkflowEngine(app, {
  Resources,
  capabilities,
  runtime,
  store: createLocalWorkflowStore(process.env.APP_WORKFLOW_HISTORY_DIR ?? ".runtime/workflows"),
});

const Workflows = createWorkflowClient(app, workflowEngine);

const handle = await startAppServices(app, {
  Resources,
  Workflows,
  capabilities,
  runtime,
});

async function stop() {
  await handle.stop();
  Resources.dispose();
}

process.on("SIGINT", async () => {
  await stop();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await stop();
  process.exit(0);
});
`,
  );
}

async function devCommand(file: string, output: GeneratedPaths) {
  await generateCommand(file, output);
  await buildWeb(output);
  console.log("Starting Task Assistant dev stack");
  console.log("Open http://127.0.0.1:5174");

  const server = Bun.spawn(["bun", "run", output.serverEntry], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const worker = Bun.spawn(["bun", "run", output.workerEntry], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const web = serveWeb(output.webDist);

  const stop = () => {
    server.kill();
    worker.kill();
    web.stop();
  };

  process.on("SIGINT", () => {
    stop();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    stop();
    process.exit(0);
  });

  await Promise.race([server.exited, worker.exited]);
  stop();
}

async function buildCommand(file: string, output: GeneratedPaths) {
  await generateCommand(file, output);
  await buildWeb(output);
}

async function buildWeb(output: GeneratedPaths) {
  await rm(output.webDist, { recursive: true, force: true });
  const assetDir = resolve(output.webDist, "assets");
  await mkdir(assetDir, { recursive: true });

  const build = await Bun.build({
    entrypoints: [output.webMain],
    outdir: assetDir,
    target: "browser",
    format: "esm",
  });

  if (!build.success) {
    for (const log of build.logs) console.error(log);
    throw new Error("Web build failed");
  }

  const entry = build.outputs.find((artifact) => artifact.path.endsWith(".js"));
  if (!entry) throw new Error("Web build did not produce a JavaScript entrypoint");

  await Bun.write(
    output.webIndex,
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Task Assistant</title>
  </head>
  <body>
    <script type="module" src="/assets/${basename(entry.path)}"></script>
  </body>
</html>
`,
  );
}

function serveWeb(root: string) {
  const rootDir = resolve(root);
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 5174,
    async fetch(request) {
      const url = new URL(request.url);
      const pathname = decodeURIComponent(url.pathname);
      const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
      const filePath = resolve(rootDir, relativePath);

      if (!isInside(rootDir, filePath)) {
        return new Response("Not found", { status: 404 });
      }

      const file = Bun.file(filePath);
      if (await file.exists()) {
        return new Response(file, {
          headers: { "content-type": contentType(filePath) },
        });
      }

      return new Response(Bun.file(resolve(rootDir, "index.html")), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  });
}

function isInside(root: string, file: string) {
  return file === root || file.startsWith(`${root}/`);
}

function contentType(path: string) {
  switch (extname(path)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

async function loadApp(file: string): Promise<App<AppSpec>> {
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  const app = mod.default ?? mod.app;
  if (!app?.def?.resources) {
    throw new Error(`Expected ${file} to export a default app`);
  }
  return app;
}

function pathsForApp(): GeneratedPaths {
  const root = resolve(repoRoot, "dist/app");
  const generated = resolve(root, "generated");
  const web = resolve(generated, "web");
  const webDist = resolve(root, "web");
  return {
    root,
    generated,
    web,
    webDist,
    manifest: resolve(root, "app-manifest.json"),
    webMain: resolve(web, "main.js"),
    webIndex: resolve(webDist, "index.html"),
    serverEntry: resolve(generated, "server.js"),
    workerEntry: resolve(generated, "worker.js"),
  };
}

function importPath(fromFile: string, targetFile: string): string {
  const value = relative(dirname(fromFile), targetFile).replaceAll("\\", "/");
  return value.startsWith(".") ? value : `./${value}`;
}

function isCommand(value: string | undefined): value is "dev" | "manifest" | "generate" | "build" {
  return value === "dev" || value === "manifest" || value === "generate" || value === "build";
}
