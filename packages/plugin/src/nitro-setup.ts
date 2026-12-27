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
    virtual?: Record<string, string | (() => string | Promise<string>)>;
    handlers?: NitroHandlerConfig[];
  };
  hooks: {
    hook(name: "close", fn: () => Promise<void> | void): unknown;
  };
  routing?: {
    sync?: () => void;
  };
}

const NITRO_HANDLER_ID = "#trelon/virtual/nitro-handler";
const registeredNitros = new WeakSet<object>();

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
    const hasSpaRenderer = Boolean(
      nitro.options.renderer?.handler || nitro.options.renderer?.template,
    );
    nitro.options.virtual ??= {};
    nitro.options.virtual[NITRO_HANDLER_ID] = () =>
      renderNitroHandler(serverFile, basePath, hasSpaRenderer);
    nitro.options.handlers ??= [];
    nitro.options.handlers.unshift({
      route: "/**",
      middleware: true,
      lazy: false,
      handler: NITRO_HANDLER_ID,
    });
    syncRouting();
  }

  if (ownsSession && isDev) {
    await session.watch({ scaffold: true, fix: true, onAfterRun: syncRouting });
  }
}
