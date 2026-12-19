import { formatRelativeImport, writeIfChanged } from "@trelon/cli";

import type { HostServerInfo, HostType } from "./host.js";

/** A host server as the generated entry imports it. */
export interface HostImport {
  type: HostType;
  specifier: string;
}

// pathe.normalize would drop the leading "./" that keeps an import relative.
const toPosix = (path: string) => path.replaceAll("\\", "/");

const SERVE_MODULE = "@trelon/router/server/serve";
const NODE_SERVE_MODULE = "@trelon/router/server/serve/node";

interface EntryParts {
  routesImport: string;
  host?: HostImport | undefined;
  serveImports?: string[];
  body: string;
}

/** Shared skeleton: import serve helpers (merged per module), app, optional host, then run `body`. */
function renderEntry({ routesImport, host, serveImports = [], body }: EntryParts): string {
  const mergedServe =
    host?.type === "fetch" ? [...serveImports, "mountFetchHost"] : [...serveImports];
  const importLines: string[] = [];

  if (mergedServe.length > 0) {
    importLines.push(`import { ${mergedServe.join(", ")} } from "${SERVE_MODULE}";`);
  }
  importLines.push(`import { app as trelonApp } from "${toPosix(routesImport)}";`);

  if (host) {
    if (host.type === "node") {
      importLines.push(`import { mountNodeHost } from "${NODE_SERVE_MODULE}";`);
    }
    importLines.push(`import hostEntry from "${toPosix(host.specifier)}";`);
  }

  const mountCall = host
    ? `${host.type === "node" ? "mountNodeHost" : "mountFetchHost"}(trelonApp, hostEntry);\n\n`
    : "";

  return `// @ts-nocheck\n${importLines.join("\n")}\n\n${mountCall}${body}\n`;
}

export function serveShimSource(routesImport: string, host?: HostImport): string {
  return renderEntry({
    routesImport,
    host,
    serveImports: ["FastResponse", "serve"],
    body: "globalThis.Response = FastResponse;\n\nexport { trelonApp as app };\nserve(trelonApp);",
  });
}

export function nitroStandaloneAppSource(routesImport: string, host?: HostImport): string {
  return renderEntry({
    routesImport,
    host,
    serveImports: ["FastResponse"],
    body: `globalThis.Response = FastResponse;

export const handler = (req, ...args) => trelonApp.fetch(req, ...args);

export function createNitroApp() {
  return {
    fetch: handler,
    captureError: (error) => console.error(error),
    hooks: undefined,
  };
}

export function initNitroPlugins(app) {
  return app;
}

export const app = trelonApp;
export default app;`,
  });
}

export function nitroHandlerSource(routesImport: string, host?: HostImport): string {
  return renderEntry({
    routesImport,
    host,
    body: "export default (event) => trelonApp.fetch(event.req);",
  });
}

export const NITRO_ROUTING_STUB_SOURCE = [
  "export const findRouteRules = () => ({});",
  "export const findRoute = () => undefined;",
  "export const globalMiddleware = [];",
  "export const findRoutedMiddleware = () => [];",
].join("\n");

/** Host imports inside the output directory are relative so the shim stays relocatable. */
export function relativeHostImport(
  host: HostServerInfo | null,
  fromDir: string,
  importExt: string,
): HostImport | undefined {
  return host
    ? { type: host.type, specifier: formatRelativeImport(fromDir, host.path, importExt) }
    : undefined;
}

export function absoluteHostImport(host: HostServerInfo | null): HostImport | undefined {
  return host ? { type: host.type, specifier: host.path } : undefined;
}

export function emitServeShim(shimPath: string, routesImport: string, host?: HostImport): void {
  writeIfChanged(shimPath, serveShimSource(routesImport, host));
}
