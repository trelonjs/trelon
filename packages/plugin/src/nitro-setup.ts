import { existsSync, readFileSync } from "node:fs";

import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { resolve } from "pathe";

import {
  assertServerEntry,
  normalizeBasePath,
  resolveServerFile,
  type TrelonPluginOptions,
} from "./core.js";

export interface NitroHandlerConfig {
  route?: string;
  middleware?: boolean;
  lazy?: boolean;
  handler: string;
}

export interface NitroInstance {
  options: {
    rootDir?: string;
    dev?: boolean;
    services?: { ssr?: unknown };
    renderer?: { handler?: string; template?: string };
    publicAssets?: unknown[];
    virtual?: Record<string, string | (() => string | Promise<string>)>;
    handlers?: NitroHandlerConfig[];
  };
  hooks: {
    hook(name: "close", fn: () => Promise<void> | void): unknown;
  };
  routing?: {
    sync?: () => void;
  };
  _pageTemplate?: {
    html?: () => string | Promise<string | undefined> | undefined;
  };
}

const NITRO_HANDLER_ID = "#trelon/virtual/nitro-handler";
const NITRO_SPA_HTML_ID = "#trelon/virtual/spa-html";
const NITRO_APP_ID = "#nitro/virtual/app";
const NITRO_ROUTING_ID = "#nitro/virtual/routing";
const registeredNitros = new WeakSet<object>();

const NITRO_ROUTING_STUB = [
  "export const findRoute = () => undefined;",
  "export const findRouteRules = () => [];",
  "export const findRoutedMiddleware = () => [];",
  "export const globalMiddleware = [];",
  "",
].join("\n");

const NITRO_STATIC_READER = [
  "const serveStatic = async (req) => {",
  '  if (req.method !== "GET" && req.method !== "HEAD") return;',
  "  let id = new URL(req.url).pathname;",
  '  if (id.length > 1 && id.endsWith("/")) id = id.slice(0, -1);',
  '  if (id.includes("%")) {',
  '    try { id = decodeURIComponent(id); } catch { return new Response("Bad Request", { status: 400 }); }',
  "  }",
  '  const indexId = id === "/" ? "/index.html" : `${id}/index.html`;',
  "  if (!hasAsset(id) && !hasAsset(indexId) && !isPublicAssetURL(id)) return;",
  "  const assetId = getAsset(id) ? id : getAsset(indexId) ? indexId : undefined;",
  "  const asset = assetId ? getAsset(assetId) : undefined;",
  "  if (!asset) {",
  "    return isPublicAssetURL(id)",
  '      ? new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } })',
  "      : undefined;",
  "  }",
  "  const headers = new Headers();",
  '  if (asset.type) headers.set("content-type", asset.type);',
  '  if (asset.etag) headers.set("etag", asset.etag);',
  '  if (asset.mtime) headers.set("last-modified", asset.mtime);',
  '  if (asset.encoding) headers.set("content-encoding", asset.encoding);',
  "  const meta = getPublicAssetMeta(assetId);",
  '  if (meta?.maxAge) headers.set("cache-control", `public, max-age=${meta.maxAge}, immutable`);',
  '  if (asset.etag && req.headers.get("if-none-match") === asset.etag) {',
  "    return new Response(null, { status: 304, headers });",
  "  }",
  "  const data = await readAsset(assetId);",
  "  if (data == null) return undefined;",
  '  return new Response(req.method === "HEAD" ? null : data, { status: 200, headers });',
  "};",
].join("\n");

async function readSpaHtml(nitro: NitroInstance): Promise<string | undefined> {
  const built = await nitro._pageTemplate?.html?.();
  if (typeof built === "string") return built;
  const template = nitro.options.renderer?.template;
  if (typeof template === "string" && existsSync(template)) {
    return readFileSync(template, "utf8");
  }
  return undefined;
}

function renderNitroHandler(serverFile: string, basePath: string, hasSpaRenderer: boolean): string {
  const explicitBase = basePath ? JSON.stringify(basePath) : "undefined";
  return [
    "// @ts-nocheck",
    `import app from "${serverFile.replaceAll("\\", "/")}";`,
    `const explicitBase = ${explicitBase};`,
    `const appBase = app[Symbol.for("trelon.basePath")];`,
    `const basePath = explicitBase || (typeof appBase === "string" ? appBase : undefined);`,
    `const hasSpaRenderer = ${String(hasSpaRenderer)};`,
    "export default async (event) => {",
    "  if (basePath) {",
    "    const { pathname } = event.url;",
    "    if (pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return;",
    "    return app.fetch(event.req);",
    "  }",
    '  const isProbe = hasSpaRenderer && (event.req.method === "GET" || event.req.method === "HEAD");',
    "  // Clone GET/HEAD probes as plain Web Requests so Node hosts (e.g. Express via srvx) do not flush a 404 onto Nitro's live socket before SPA fallback.",
    "  const req = isProbe",
    "    ? new Request(event.req.url, { method: event.req.method, headers: event.req.headers })",
    "    : event.req;",
    "  const res = await app.fetch(req);",
    "  return isProbe && res.status === 404 ? undefined : res;",
    "};",
    "",
  ].join("\n");
}

function renderStandaloneApp(
  serverFile: string,
  basePath: string,
  options: { hasPublicAssets: boolean; hasSpa: boolean },
): string {
  const appImport = `import app from "${serverFile.replaceAll("\\", "/")}";`;
  const { hasPublicAssets, hasSpa } = options;

  if (!hasPublicAssets && !hasSpa) {
    return [
      "// @ts-nocheck",
      appImport,
      "",
      "export function createNitroApp() {",
      "  return {",
      "    fetch: (req) => app.fetch(req),",
      "    captureError: (error) => console.error(error),",
      "    hooks: undefined,",
      "  };",
      "}",
      "",
      "export function initNitroPlugins(nitroApp) {",
      "  return nitroApp;",
      "}",
      "",
    ].join("\n");
  }

  const explicitBase = basePath ? JSON.stringify(basePath) : "undefined";
  const imports = [
    "// @ts-nocheck",
    appImport,
    ...(hasPublicAssets
      ? [
          'import { getAsset, getPublicAssetMeta, hasAsset, isPublicAssetURL, readAsset } from "#nitro/virtual/public-assets";',
        ]
      : []),
    ...(hasSpa ? [`import spaHtml from "${NITRO_SPA_HTML_ID}";`] : []),
  ];

  const staticCheck = hasPublicAssets
    ? ["  const staticRes = await serveStatic(req);", "  if (staticRes) return staticRes;"]
    : [];

  const spaResponse =
    'new Response(req.method === "HEAD" ? null : spaHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })';

  const body = [
    `const explicitBase = ${explicitBase};`,
    'const appBase = app[Symbol.for("trelon.basePath")];',
    'const basePath = explicitBase || (typeof appBase === "string" ? appBase : undefined);',
    ...(hasPublicAssets ? [NITRO_STATIC_READER] : []),
    "const fetch = async (req) => {",
    '  const isRead = req.method === "GET" || req.method === "HEAD";',
    "  if (basePath) {",
    "    const { pathname } = new URL(req.url);",
    "    if (pathname === basePath || pathname.startsWith(`${basePath}/`)) return app.fetch(req);",
    ...staticCheck,
    ...(hasSpa ? [`    if (isRead) return ${spaResponse};`] : []),
    '    return new Response("Not Found", { status: 404 });',
    "  }",
    ...staticCheck,
    ...(hasSpa
      ? [
          "  if (isRead) {",
          "    const probe = new Request(req.url, { method: req.method, headers: req.headers });",
          "    const res = await app.fetch(probe);",
          `    return res.status === 404 ? ${spaResponse} : res;`,
          "  }",
        ]
      : []),
    "  return app.fetch(req);",
    "};",
    "",
    "export function createNitroApp() {",
    "  return {",
    "    fetch,",
    "    captureError: (error) => console.error(error),",
    "    hooks: undefined,",
    "  };",
    "}",
    "",
    "export function initNitroPlugins(nitroApp) {",
    "  return nitroApp;",
    "}",
    "",
  ];

  return [...imports, "", ...body].join("\n");
}

/** Registers Trelon on a Nitro instance at most once, even if multiple integrations invoke it. */
export function setupTrelonNitro(
  nitro: NitroInstance,
  options: TrelonPluginOptions & { readonly session?: ManifestSession | undefined } = {},
): Promise<void> | void {
  if (registeredNitros.has(nitro)) return;
  registeredNitros.add(nitro);
  return applyTrelonNitro(nitro, options);
}

async function applyTrelonNitro(
  nitro: NitroInstance,
  options: TrelonPluginOptions & { readonly session?: ManifestSession | undefined },
): Promise<void> {
  if (options.mode === "codegen") return;
  const hasSsrService = Boolean(nitro.options.services?.ssr);
  const ownsSession = !options.session;
  if (hasSsrService && !ownsSession) return;

  const cwd = resolve(nitro.options.rootDir || options.cwd || process.cwd());
  const isDev = Boolean(nitro.options.dev);
  const session =
    options.session ?? createManifestSession({ cwd, configPath: options.config, watch: isDev });
  const syncRouting = () => nitro.routing?.sync?.();

  if (ownsSession) nitro.hooks.hook("close", () => session.dispose());

  const { paths } = await session.load();
  const serverFile = resolveServerFile(paths, cwd, options);
  if (!hasSsrService) assertServerEntry(serverFile);

  await session.generate({ scaffold: isDev, fix: isDev, watch: isDev });

  if (!hasSsrService) {
    const basePath = normalizeBasePath(options.basePath);
    nitro.options.virtual ??= {};

    if (options.standalone !== false) {
      nitro.options.virtual[NITRO_SPA_HTML_ID] = async () =>
        `export default ${JSON.stringify((await readSpaHtml(nitro)) ?? "")};`;
      nitro.options.virtual[NITRO_APP_ID] = async () => {
        const hasPublicAssets = Boolean(nitro.options.publicAssets?.length);
        const hasSpa = Boolean(await readSpaHtml(nitro));
        return renderStandaloneApp(serverFile, basePath, { hasPublicAssets, hasSpa });
      };
      nitro.options.virtual[NITRO_ROUTING_ID] = () => NITRO_ROUTING_STUB;
    } else {
      const hasSpaRenderer = Boolean(
        nitro.options.renderer?.handler || nitro.options.renderer?.template,
      );
      nitro.options.virtual[NITRO_HANDLER_ID] = () =>
        renderNitroHandler(serverFile, basePath, hasSpaRenderer);
      nitro.options.handlers ??= [];
      nitro.options.handlers.unshift({
        route: "/**",
        middleware: true,
        lazy: false,
        handler: NITRO_HANDLER_ID,
      });
    }
    syncRouting();
  }

  if (ownsSession && isDev) {
    await session.watch({ scaffold: true, fix: true, onAfterRun: syncRouting });
  }
}
