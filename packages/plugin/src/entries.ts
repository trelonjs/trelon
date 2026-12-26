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
  ssrEntry?: string | undefined;
  basePath?: string | undefined;
}

export function serveShimSource(routesImport: string, options: ServeShimOptions = {}): string {
  const { host, staticClient, ssrEntry, basePath } = options;
  const hasFallback = Boolean(staticClient || ssrEntry);
  const setup = [
    "globalThis.Response = FastResponse;",
    ...(staticClient
      ? [
          'const serveStatic = staticMiddleware({ dir: fileURLToPath(new URL("../client", import.meta.url)) });',
        ]
      : []),
    ...(ssrEntry
      ? [
          'const ssrFetch = (req) => (typeof ssrEntry === "function" ? ssrEntry(req) : ssrEntry.fetch(req));',
        ]
      : []),
  ];
  const fallbackBody =
    staticClient && ssrEntry
      ? "const fallback = (req) => serveStatic(req, () => ssrFetch(req));"
      : staticClient
        ? 'const fallback = (req, res = new FastResponse("Not Found", { status: 404 })) => serveStatic(req, () => res);'
        : "const fallback = ssrFetch;";
  const handlerBlock = !hasFallback
    ? "const handler = trelonApp;"
    : basePath
      ? `const base = ${JSON.stringify(basePath)};\nconst matchBase = (req) => {\n  const p = new URL(req.url).pathname;\n  return p === base || p.startsWith(\`\${base}/\`);\n};\n${fallbackBody}\nconst handler = {\n  fetch: (req) => (matchBase(req) ? trelonApp.fetch(req) : fallback(req)),\n};`
      : `${fallbackBody}\nconst handler = {\n  fetch: async (req) => {\n    const res = await trelonApp.fetch(req);\n    return res.status === 404 ? fallback(req, res) : res;\n  },\n};`;
  const serveGuard =
    'if (typeof process !== "undefined" && process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {\n  serve(handler);\n}';
  const body = `${setup.join("\n")}\n\n${handlerBlock}\n\nexport { trelonApp as app };\nexport default handler;\n${serveGuard}`;

  return renderEntry(
    routesImport,
    host,
    body,
    ["FastResponse", "serve"],
    staticClient ? ["staticMiddleware"] : [],
    [
      'import { resolve } from "node:path";',
      `import { ${staticClient ? "fileURLToPath, " : ""}pathToFileURL } from "node:url";`,
      ...(ssrEntry ? [`import ssrEntry from "${toPosix(ssrEntry)}";`] : []),
    ],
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
