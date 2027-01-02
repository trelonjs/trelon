import { existsSync, readdirSync, readFileSync } from "node:fs";

import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { join, resolve } from "pathe";

import {
  assertServerEntry,
  INERTIA_BUILD_PLUGIN_NAME,
  quoteModulePath,
  resolveRuntimeModule,
  type TrelonPluginOptions,
} from "./core.js";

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
    output?: { publicDir?: string };
    virtual?: Record<string, string | (() => string | Promise<string>)>;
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

const NITRO_HTML_TEMPLATE_ID = "#trelon/virtual/html-template";
const NITRO_VITE_MANIFEST_ID = "#trelon/virtual/vite-manifest";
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

// Nitro pushes a public-assets dir onto `publicAssets` for every production build, even API-only ones,
// so production detection inspects the built output dir instead (populated before the nitro env builds).
function resolveHasPublicAssets(nitro: NitroInstance): boolean {
  if (nitro.options.serveStatic === false) return false;
  if (!nitro.options.dev && nitro.options.output?.publicDir) {
    const { publicDir } = nitro.options.output;
    return existsSync(publicDir) && readdirSync(publicDir).length > 0;
  }
  return Boolean(nitro.options.publicAssets?.length);
}

async function readHtmlTemplate(
  nitro: NitroInstance,
  transformDevHtml?: (rawHtml: string) => Promise<string> | undefined,
): Promise<string | undefined> {
  if (nitro.options.dev && transformDevHtml) {
    const template = nitro.options.renderer?.template;
    if (typeof template === "string" && existsSync(template)) {
      const transformed = transformDevHtml(readFileSync(template, "utf8"));
      if (transformed) return await transformed;
    }
  }
  const built = await nitro._pageTemplate?.html?.();
  if (typeof built === "string") return built;
  const template = nitro.options.renderer?.template;
  if (typeof template === "string" && existsSync(template)) {
    return readFileSync(template, "utf8");
  }
  return undefined;
}

function readViteManifest(nitro: NitroInstance, filename = ".vite/manifest.json"): string {
  if (nitro.options.dev || !nitro.options.output?.publicDir) return "{}";
  const manifestPath = join(nitro.options.output.publicDir, filename);
  if (!existsSync(manifestPath)) return "{}";
  return readFileSync(manifestPath, "utf8");
}

function renderStandaloneApp(
  serverFile: string,
  options: {
    hasPublicAssets: boolean;
    assetCache: Array<{ base: string; maxAge: number }>;
    hasSpaFallback: boolean;
    hasViteAssets: boolean;
    assetBase: string;
  },
): string {
  const { hasPublicAssets, assetCache, hasSpaFallback, hasViteAssets } = options;
  const config = [
    ...(hasPublicAssets ? ["assets", "assetLookup"] : []),
    ...(hasPublicAssets && assetCache.length ? [`assetCache: ${JSON.stringify(assetCache)}`] : []),
    ...(hasSpaFallback ? ["spaHtml"] : []),
    ...(hasViteAssets
      ? ["htmlTemplate", "viteManifest", `assetBase: ${JSON.stringify(options.assetBase)}`]
      : []),
  ];
  // A dedicated pass-through module keeps the static reader (and its public-assets references) out of API-only bundles.
  const runtimeFile = resolveRuntimeModule(config.length ? "nitro" : "direct");

  return [
    `import app from ${quoteModulePath(serverFile)};`,
    ...(hasPublicAssets
      ? [
          'import * as assets from "#nitro/virtual/public-assets";',
          'import * as assetLookup from "#nitro/runtime/public-assets";',
        ]
      : []),
    ...(hasSpaFallback ? [`import spaHtml from "${NITRO_HTML_TEMPLATE_ID}";`] : []),
    ...(hasViteAssets
      ? [
          `import htmlTemplate from "${NITRO_HTML_TEMPLATE_ID}";`,
          `import viteManifest from "${NITRO_VITE_MANIFEST_ID}";`,
        ]
      : []),
    `import { createNitroStandaloneApp } from ${quoteModulePath(runtimeFile)};`,
    `export const { createNitroApp, initNitroPlugins } = createNitroStandaloneApp(app${config.length ? `, { ${config.join(", ")} }` : ""});`,
    "",
  ].join("\n");
}

interface NitroSetupOptions extends TrelonPluginOptions {
  readonly viteAssets?: { base: string; manifest: string };
  readonly session?: ManifestSession | undefined;
  readonly transformDevHtml?: ((rawHtml: string) => Promise<string> | undefined) | undefined;
}

/** Registers Trelon on a Nitro instance at most once, even if multiple integrations invoke it. */
export function setupTrelonNitro(
  nitro: NitroInstance,
  options: NitroSetupOptions = {},
): Promise<void> | void {
  if (registeredNitros.has(nitro)) return;
  registeredNitros.add(nitro);
  return applyTrelonNitro(nitro, options);
}

async function applyTrelonNitro(nitro: NitroInstance, options: NitroSetupOptions): Promise<void> {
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
    nitro.options.virtual[NITRO_HTML_TEMPLATE_ID] = async () =>
      `export default ${JSON.stringify((await readHtmlTemplate(nitro, options.transformDevHtml)) ?? "")};`;
    nitro.options.virtual[NITRO_VITE_MANIFEST_ID] = () =>
      `export default ${readViteManifest(nitro, options.viteAssets?.manifest)};`;
    nitro.options.virtual[NITRO_APP_ID] = async () => {
      const hasPublicAssets = resolveHasPublicAssets(nitro);
      const assetCache = hasPublicAssets ? collectAssetCache(nitro) : [];
      const hasHtml = Boolean(await readHtmlTemplate(nitro));
      const hasSpaFallback = spaEnabled && hasHtml;
      const hasViteAssets = !spaEnabled && hasHtml;
      return renderStandaloneApp(serverFile, {
        hasPublicAssets,
        assetCache,
        hasSpaFallback,
        hasViteAssets,
        assetBase: options.viteAssets?.base ?? "/",
      });
    };
    nitro.options.virtual[NITRO_ROUTING_ID] = () => NITRO_ROUTING_STUB;
    syncRouting();
  }

  if (ownsSession && isDev) {
    await session.watch({ scaffold: true, fix: true, onAfterRun: syncRouting });
  }
}
