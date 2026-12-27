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
  spaHtml?: boolean | undefined;
  basePath?: string | undefined;
}

const NITRO_STATIC_READER = `const serveStatic = async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return;
  let id = new URL(req.url).pathname;
  if (id.length > 1 && id.endsWith("/")) id = id.slice(0, -1);
  if (id.includes("%")) {
    try { id = decodeURIComponent(id); } catch { return new Response("Bad Request", { status: 400 }); }
  }
  const indexId = id === "/" ? "/index.html" : \`\${id}/index.html\`;
  if (!hasAsset(id) && !hasAsset(indexId) && !isPublicAssetURL(id)) return;
  const assetId = getAsset(id) ? id : getAsset(indexId) ? indexId : undefined;
  const asset = assetId ? getAsset(assetId) : undefined;
  if (!asset) {
    return isPublicAssetURL(id)
      ? new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } })
      : undefined;
  }
  const headers = new Headers();
  if (asset.type) headers.set("content-type", asset.type);
  if (asset.etag) headers.set("etag", asset.etag);
  if (asset.mtime) headers.set("last-modified", asset.mtime);
  if (asset.encoding) headers.set("content-encoding", asset.encoding);
  const meta = getPublicAssetMeta(assetId);
  if (meta?.maxAge) headers.set("cache-control", \`public, max-age=\${meta.maxAge}, immutable\`);
  if (asset.etag && req.headers.get("if-none-match") === asset.etag) {
    return new Response(null, { status: 304, headers });
  }
  const data = await readAsset(assetId);
  if (data == null) return undefined;
  return new Response(req.method === "HEAD" ? null : data, { status: 200, headers });
};`;

export function serveShimSource(routesImport: string, options: ServeShimOptions = {}): string {
  const { host, staticClient, ssrEntry, spaHtml, basePath } = options;
  const hasSpaHtml = Boolean(staticClient && !ssrEntry && spaHtml);
  const hasFallback = Boolean(staticClient || ssrEntry || hasSpaHtml);
  const setup = [
    "globalThis.Response = FastResponse;",
    ...(staticClient
      ? [
          'const staticHandler = staticMiddleware({ dir: fileURLToPath(new URL("../client", import.meta.url)) });',
          "const serveStatic = (req) => staticHandler(req, () => undefined);",
        ]
      : []),
    ...(hasSpaHtml
      ? [
          "let cachedSpaHtml;",
          'const spaHtml = () => (cachedSpaHtml ??= readFileSync(new URL("../client/index.html", import.meta.url), "utf8"));',
        ]
      : []),
  ];
  const entryProps = [
    "app: trelonApp",
    ...(basePath && hasFallback ? [`basePath: ${JSON.stringify(basePath)}`] : []),
    ...(staticClient ? ["serveStatic"] : []),
    ...(ssrEntry ? ["ssr: ssrEntry"] : []),
    ...(hasSpaHtml ? ["spaHtml"] : []),
  ];
  const handlerBlock = hasFallback
    ? `const handler = createTrelonEntry({ ${entryProps.join(", ")} });`
    : "const handler = trelonApp;";
  const serveGuard =
    'if (typeof process !== "undefined" && process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {\n  serve(handler);\n}';
  const body = `${setup.join("\n")}\n\n${handlerBlock}\n\nexport { trelonApp as app };\nexport default handler;\n${serveGuard}`;

  return renderEntry(
    routesImport,
    host,
    body,
    ["FastResponse", "serve", ...(hasFallback ? ["createTrelonEntry"] : [])],
    staticClient ? ["staticMiddleware"] : [],
    [
      ...(hasSpaHtml ? ['import { readFileSync } from "node:fs";'] : []),
      'import { resolve } from "node:path";',
      `import { ${staticClient ? "fileURLToPath, " : ""}pathToFileURL } from "node:url";`,
      ...(ssrEntry ? [`import ssrEntry from "${toPosix(ssrEntry)}";`] : []),
    ],
  );
}

export interface NitroStandaloneOptions {
  basePath?: string | undefined;
  staticAssets?: boolean | undefined;
  ssr?: boolean | undefined;
  spaHtml?: boolean | undefined;
}

export function nitroStandaloneAppSource(
  routesImport: string,
  host?: HostImport,
  options: NitroStandaloneOptions = {},
): string {
  const { basePath, staticAssets, ssr, spaHtml } = options;
  const hasFallback = Boolean(staticAssets || ssr || spaHtml);
  if (!hasFallback) {
    return renderEntry(
      routesImport,
      host,
      `globalThis.Response = FastResponse;\nexport const handler = (req, ...args) => trelonApp.fetch(req, ...args);\nexport function createNitroApp() {\n  return { fetch: handler, captureError: (error) => console.error(error), hooks: undefined };\n}\nexport function initNitroPlugins(app) {\n  return app;\n}\nexport const app = trelonApp;\nexport default app;`,
      ["FastResponse"],
    );
  }

  const entryProps = [
    "app: trelonApp",
    ...(basePath ? [`basePath: ${JSON.stringify(basePath)}`] : []),
    ...(staticAssets ? ["serveStatic"] : []),
    ...(ssr ? ["ssr: services.ssr"] : []),
    ...(spaHtml ? ["spaHtml: () => spaHtmlSource"] : []),
  ];
  const body = [
    "globalThis.Response = FastResponse;",
    ...(staticAssets ? [NITRO_STATIC_READER] : []),
    `const entry = createTrelonEntry({ ${entryProps.join(", ")} });`,
    "export const handler = (req) => entry.fetch(req);",
    "export function createNitroApp() {\n  return { fetch: handler, captureError: (error) => console.error(error), hooks: undefined };\n}",
    "export function initNitroPlugins(app) {\n  return app;\n}",
    "export const app = trelonApp;",
    "export default app;",
  ].join("\n");

  return renderEntry(
    routesImport,
    host,
    body,
    ["FastResponse", "createTrelonEntry"],
    [],
    [
      ...(staticAssets
        ? [
            'import { getAsset, getPublicAssetMeta, hasAsset, isPublicAssetURL, readAsset } from "#nitro/virtual/public-assets";',
          ]
        : []),
      ...(ssr ? ['import { services } from "#nitro/virtual/services";'] : []),
      ...(spaHtml ? ['import spaHtmlSource from "#trelon/virtual/spa-html";'] : []),
    ],
  );
}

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
