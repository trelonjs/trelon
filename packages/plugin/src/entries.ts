import { writeIfChanged } from "@trelon/cli";

// pathe.normalize would drop the leading "./" that keeps an import relative.
const toPosix = (path: string) => path.replaceAll("\\", "/");

const ENTRY_COMPOSER = `const matchesBasePath = (pathname, basePath) =>
  pathname === basePath || pathname.startsWith(\`\${basePath}/\`);

function createEntry({ app, basePath: explicitBasePath, serveStatic, ssr, spaHtml }) {
  const appBasePath = app[Symbol.for("trelon.basePath")];
  const basePath = explicitBasePath || (typeof appBasePath === "string" ? appBasePath : undefined);
  const ssrFetch =
    ssr === undefined ? undefined : typeof ssr === "function" ? ssr : (req) => ssr.fetch(req);

  const runFallback = async (req, miss) => {
    if (serveStatic) {
      const staticRes = await serveStatic(req);
      if (staticRes) return staticRes;
    }
    if (ssrFetch) return ssrFetch(req);
    if (spaHtml && (req.method === "GET" || req.method === "HEAD")) {
      const html = await spaHtml();
      return new Response(req.method === "HEAD" ? null : html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return miss ?? new Response("Not Found", { status: 404 });
  };

  if (basePath) {
    return {
      fetch: (req) =>
        matchesBasePath(new URL(req.url).pathname, basePath) ? app.fetch(req) : runFallback(req),
    };
  }

  return {
    fetch: async (req) => {
      const res = await app.fetch(req);
      return res.status === 404 ? runFallback(req, res) : res;
    },
  };
}`;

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

const NITRO_APP_EXPORTS = [
  "export function createNitroApp() {\n  return { fetch: handler, captureError: (error) => console.error(error), hooks: undefined };\n}",
  "export function initNitroPlugins(app) {\n  return app;\n}",
  "export const app = trelonApp;",
  "export default app;",
];

const renderEntry = (serverImport: string, body: string, imports: string[] = []): string =>
  `// @ts-nocheck\n${[...imports, `import trelonApp from "${toPosix(serverImport)}";`].join("\n")}\n\n${body}\n`;

export interface ServeShimOptions {
  staticClient?: boolean | undefined;
  ssrEntry?: string | undefined;
  spaHtml?: boolean | undefined;
  basePath?: string | undefined;
}

export function serveShimSource(serverImport: string, options: ServeShimOptions = {}): string {
  const { staticClient, ssrEntry, spaHtml, basePath } = options;
  const hasSpaHtml = Boolean(staticClient && !ssrEntry && spaHtml);
  const hasFallback = Boolean(staticClient || ssrEntry || hasSpaHtml);

  const imports = [
    ...(hasSpaHtml ? ['import { readFileSync } from "node:fs";'] : []),
    ...(staticClient ? ['import { fileURLToPath } from "node:url";'] : []),
    'import { FastResponse, serve } from "srvx";',
    ...(staticClient ? ['import { staticMiddleware } from "srvx/static";'] : []),
    ...(ssrEntry ? [`import ssrEntry from "${toPosix(ssrEntry)}";`] : []),
  ];

  const entryProps = [
    "app: trelonApp",
    ...(basePath && hasFallback ? [`basePath: ${JSON.stringify(basePath)}`] : []),
    ...(staticClient ? ["serveStatic"] : []),
    ...(ssrEntry ? ["ssr: ssrEntry"] : []),
    ...(hasSpaHtml ? ["spaHtml"] : []),
  ];

  const body = hasFallback
    ? [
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
        ENTRY_COMPOSER,
        `const entry = createEntry({ ${entryProps.join(", ")} });`,
        "export const fetch = (req) => entry.fetch(req);",
        "export default entry;",
        "serve({ fetch });",
      ].join("\n")
    : [
        "globalThis.Response = FastResponse;",
        "export const fetch = (req) => trelonApp.fetch(req);",
        "export default { fetch };",
        "serve({ fetch });",
      ].join("\n");

  return renderEntry(serverImport, body, imports);
}

export interface NitroStandaloneOptions {
  basePath?: string | undefined;
  staticAssets?: boolean | undefined;
  ssr?: boolean | undefined;
  spaHtml?: boolean | undefined;
}

export function nitroStandaloneAppSource(
  serverImport: string,
  options: NitroStandaloneOptions = {},
): string {
  const { basePath, staticAssets, ssr, spaHtml } = options;
  const hasFallback = Boolean(staticAssets || ssr || spaHtml);

  const imports = [
    ...(staticAssets
      ? [
          'import { getAsset, getPublicAssetMeta, hasAsset, isPublicAssetURL, readAsset } from "#nitro/virtual/public-assets";',
        ]
      : []),
    ...(ssr ? ['import { services } from "#nitro/virtual/services";'] : []),
    ...(spaHtml ? ['import spaHtmlSource from "#trelon/virtual/spa-html";'] : []),
    'import { FastResponse } from "srvx";',
  ];

  const entryProps = [
    "app: trelonApp",
    ...(basePath ? [`basePath: ${JSON.stringify(basePath)}`] : []),
    ...(staticAssets ? ["serveStatic"] : []),
    ...(ssr ? ["ssr: services.ssr"] : []),
    ...(spaHtml ? ["spaHtml: () => spaHtmlSource"] : []),
  ];

  const body = [
    "globalThis.Response = FastResponse;",
    ...(hasFallback
      ? [
          ...(staticAssets ? [NITRO_STATIC_READER] : []),
          ENTRY_COMPOSER,
          `const entry = createEntry({ ${entryProps.join(", ")} });`,
          "export const handler = (req) => entry.fetch(req);",
        ]
      : ["export const handler = (req, ...args) => trelonApp.fetch(req, ...args);"]),
    ...NITRO_APP_EXPORTS,
  ].join("\n");

  return renderEntry(serverImport, body, imports);
}

export const nitroHandlerSource = (serverImport: string): string =>
  renderEntry(serverImport, "export default (event) => trelonApp.fetch(event.req);");

export const NITRO_ROUTING_STUB_SOURCE = [
  "export const findRouteRules = () => ({});",
  "export const findRoute = () => undefined;",
  "export const globalMiddleware = [];",
  "export const findRoutedMiddleware = () => [];",
].join("\n");

export function emitServeShim(
  shimPath: string,
  serverImport: string,
  options: ServeShimOptions = {},
): void {
  writeIfChanged(shimPath, serveShimSource(serverImport, options));
}
