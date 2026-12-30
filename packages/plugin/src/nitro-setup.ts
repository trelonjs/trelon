import { existsSync, readFileSync } from "node:fs";

import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { resolve } from "pathe";

import {
  assertServerEntry,
  INERTIA_BUILD_PLUGIN_NAME,
  quoteModulePath,
  resolveRuntimeModule,
  type TrelonPluginOptions,
} from "./core.js";

export interface NitroHandlerConfig {
  route?: string;
  middleware?: boolean;
  lazy?: boolean;
  handler: string;
}

export interface NitroPublicAssetDir {
  baseURL?: string;
  maxAge?: number;
  fallthrough?: boolean;
}

export interface NitroInstance {
  options: {
    rootDir?: string;
    baseURL?: string;
    dev?: boolean;
    services?: { ssr?: unknown };
    renderer?: { handler?: string; template?: string };
    publicAssets?: NitroPublicAssetDir[];
    serveStatic?: boolean | string;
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
const NITRO_HTML_TEMPLATE_ID = "#trelon/virtual/html-template";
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

function collectAssetCache(nitro: NitroInstance): Array<{ base: string; maxAge: number }> {
  const dirs = nitro.options.publicAssets;
  if (!dirs?.length) return [];

  const rootBase = (nitro.options.baseURL ?? "/").replace(/\/+$/, "");
  const rules: Array<{ base: string; maxAge: number }> = [];
  for (const dir of dirs) {
    if (dir.fallthrough || !dir.baseURL || dir.baseURL === "/") continue;
    if (!dir.maxAge || dir.maxAge <= 0) continue;
    const prefix = dir.baseURL.startsWith("/") ? dir.baseURL : `/${dir.baseURL}`;
    rules.push({ base: `${rootBase}${prefix}`.replace(/\/+$/, "") + "/", maxAge: dir.maxAge });
  }
  return rules;
}

async function readHtmlTemplate(nitro: NitroInstance): Promise<string | undefined> {
  const built = await nitro._pageTemplate?.html?.();
  if (typeof built === "string") return built;
  const template = nitro.options.renderer?.template;
  if (typeof template === "string" && existsSync(template)) {
    return readFileSync(template, "utf8");
  }
  return undefined;
}

function renderNitroHandler(serverFile: string, hasSpaRenderer: boolean): string {
  const runtimeFile = resolveRuntimeModule("nitro");
  return [
    `import app from ${quoteModulePath(serverFile)};`,
    `import { createNitroHandler } from ${quoteModulePath(runtimeFile)};`,
    `export default createNitroHandler(app, ${JSON.stringify({ hasSpaRenderer })});`,
    "",
  ].join("\n");
}

function renderStandaloneApp(
  serverFile: string,
  options: {
    hasPublicAssets: boolean;
    assetCache: Array<{ base: string; maxAge: number }>;
    hasSpaFallback: boolean;
  },
): string {
  const runtimeFile = resolveRuntimeModule("nitro");
  const { hasPublicAssets, assetCache, hasSpaFallback } = options;
  const config = [
    ...(hasPublicAssets ? ["assets", "assetLookup"] : []),
    ...(hasPublicAssets && assetCache.length ? [`assetCache: ${JSON.stringify(assetCache)}`] : []),
    ...(hasSpaFallback ? ["spaHtml"] : []),
  ];

  return [
    `import app from ${quoteModulePath(serverFile)};`,
    ...(hasPublicAssets
      ? [
          'import * as assets from "#nitro/virtual/public-assets";',
          'import * as assetLookup from "#nitro/runtime/public-assets";',
        ]
      : []),
    ...(hasSpaFallback ? [`import spaHtml from "${NITRO_HTML_TEMPLATE_ID}";`] : []),
    `import { createNitroStandaloneApp } from ${quoteModulePath(runtimeFile)};`,
    `export const { createNitroApp, initNitroPlugins } = createNitroStandaloneApp(app${config.length ? `, { ${config.join(", ")} }` : ""});`,
    "",
  ].join("\n");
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

  const { config, paths } = await session.load();
  const serverFile = paths.serverFile;
  if (!hasSsrService) assertServerEntry(serverFile);

  await session.generate({ scaffold: isDev, fix: isDev, watch: isDev });

  if (!hasSsrService) {
    const hasInertiaPlugin = config.plugins.some(
      (plugin) => plugin.name === INERTIA_BUILD_PLUGIN_NAME,
    );
    const spaEnabled = options.spa ?? !hasInertiaPlugin;

    nitro.options.virtual ??= {};

    if (options.standalone !== false) {
      nitro.options.virtual[NITRO_HTML_TEMPLATE_ID] = async () =>
        `export default ${JSON.stringify((await readHtmlTemplate(nitro)) ?? "")};`;
      nitro.options.virtual[NITRO_APP_ID] = async () => {
        const hasPublicAssets = Boolean(
          nitro.options.publicAssets?.length && nitro.options.serveStatic !== false,
        );
        const assetCache = hasPublicAssets ? collectAssetCache(nitro) : [];
        const hasSpaFallback = spaEnabled && Boolean(await readHtmlTemplate(nitro));
        return renderStandaloneApp(serverFile, { hasPublicAssets, assetCache, hasSpaFallback });
      };
      nitro.options.virtual[NITRO_ROUTING_ID] = () => NITRO_ROUTING_STUB;
    } else {
      const hasSpaRenderer =
        spaEnabled && Boolean(nitro.options.renderer?.handler || nitro.options.renderer?.template);
      nitro.options.virtual[NITRO_HANDLER_ID] = () =>
        renderNitroHandler(serverFile, hasSpaRenderer);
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
