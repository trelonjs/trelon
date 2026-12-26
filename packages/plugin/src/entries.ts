import { formatRelativeImport, writeIfChanged } from "@trelon/cli";

import type { HostServerInfo, HostType } from "./host.js";

export interface HostImport {
  type: HostType;
  specifier: string;
}

// pathe.normalize would drop the leading "./" that keeps an import relative.
const toPosix = (path: string) => path.replaceAll("\\", "/");

const SERVE_MODULE = "@trelon/router/server/serve";
const NODE_SERVE_MODULE = "@trelon/router/server/serve/node";

function renderEntry(
  routesImport: string,
  host: HostImport | undefined,
  body: string,
  serve: string[] = [],
  nodeServe: string[] = [],
  extra: string[] = [],
): string {
  const s = host?.type === "fetch" ? [...serve, "mountFetchHost"] : serve;
  const n = host?.type === "node" ? [...nodeServe, "mountNodeHost"] : nodeServe;
  const imports = [
    ...extra,
    ...(s.length ? [`import { ${s.join(", ")} } from "${SERVE_MODULE}";`] : []),
    ...(n.length ? [`import { ${n.join(", ")} } from "${NODE_SERVE_MODULE}";`] : []),
    `import { app as trelonApp } from "${toPosix(routesImport)}";`,
    ...(host ? [`import hostEntry from "${toPosix(host.specifier)}";`] : []),
  ];
  const mount = host
    ? `${host.type === "node" ? "mountNodeHost" : "mountFetchHost"}(trelonApp, hostEntry);\n\n`
    : "";
  return `// @ts-nocheck\n${imports.join("\n")}\n\n${mount}${body}\n`;
}

interface ServeShimOptions {
  host?: HostImport | undefined;
  staticClient?: boolean | undefined;
}

export function serveShimSource(routesImport: string, options: ServeShimOptions = {}): string {
  const { host, staticClient } = options;
  const body = staticClient
    ? `globalThis.Response = FastResponse;\nconst serveStatic = staticMiddleware({ dir: fileURLToPath(new URL("../client", import.meta.url)) });\n\nexport { trelonApp as app };\nserve({\n  fetch: async (req) => {\n    const res = await trelonApp.fetch(req);\n    return res.status === 404 && (req.method === "GET" || req.method === "HEAD") ? serveStatic(req, () => res) : res;\n  },\n});`
    : `globalThis.Response = FastResponse;\n\nexport { trelonApp as app };\nserve(trelonApp);`;

  return renderEntry(
    routesImport,
    host,
    body,
    ["FastResponse", "serve"],
    staticClient ? ["staticMiddleware"] : [],
    staticClient ? ['import { fileURLToPath } from "node:url";'] : [],
  );
}

export const nitroStandaloneAppSource = (routesImport: string, host?: HostImport): string =>
  renderEntry(
    routesImport,
    host,
    `globalThis.Response = FastResponse;\nexport const handler = (req, ...args) => trelonApp.fetch(req, ...args);\nexport function createNitroApp() {\n  return { fetch: handler, captureError: (error) => console.error(error), hooks: undefined };\n}\nexport function initNitroPlugins(app) {\n  return app;\n}\nexport const app = trelonApp;\nexport default app;`,
    ["FastResponse"],
  );

export const nitroHandlerSource = (routesImport: string, host?: HostImport): string =>
  renderEntry(routesImport, host, "export default (event) => trelonApp.fetch(event.req);");

export const NITRO_ROUTING_STUB_SOURCE = [
  "export const findRouteRules = () => ({});",
  "export const findRoute = () => undefined;",
  "export const globalMiddleware = [];",
  "export const findRoutedMiddleware = () => [];",
].join("\n");

/** Host imports inside the output directory are relative so the shim stays relocatable. */
export const relativeHostImport = (
  host: HostServerInfo | null,
  fromDir: string,
  importExt: string,
): HostImport | undefined =>
  host
    ? { type: host.type, specifier: formatRelativeImport(fromDir, host.path, importExt) }
    : undefined;

export const absoluteHostImport = (host: HostServerInfo | null): HostImport | undefined =>
  host ? { type: host.type, specifier: host.path } : undefined;

export function emitServeShim(
  shimPath: string,
  routesImport: string,
  options: ServeShimOptions = {},
): void {
  writeIfChanged(shimPath, serveShimSource(routesImport, options));
}
