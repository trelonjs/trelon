import { existsSync } from "node:fs";

import { createManifestSession, formatRelativeImport, type ManifestSession } from "@trelon/cli";
import { join, relative, resolve } from "pathe";

import { readBasePath, type TrelonPluginOptions } from "../core.js";
import { emitServeShim, relativeHostImport } from "../entries.js";
import { detectHostServer } from "../host.js";

export interface VitePluginContext {
  readonly options: TrelonPluginOptions;
  root: string;
  session: ManifestSession | undefined;
  viteCommand: string | undefined;
  nitroMode: boolean;
  clientEnabled: boolean;
  apiOnly: boolean;
  buildOutDir: string;
  buildGenerated: boolean;
  ssrImport: string | undefined;
  readonly builtServerEntries: Map<string, string>;
  invalidateDevHandler: (() => void) | undefined;
}

export function createViteContext(options: TrelonPluginOptions): VitePluginContext {
  return {
    options,
    root: options.cwd ? resolve(options.cwd) : process.cwd(),
    session: undefined,
    viteCommand: undefined,
    nitroMode: false,
    clientEnabled: false,
    apiOnly: false,
    buildOutDir: "dist",
    buildGenerated: false,
    ssrImport: undefined,
    builtServerEntries: new Map(),
    invalidateDevHandler: undefined,
  };
}

export function hasNitroPlugin(config: unknown): boolean {
  const cfg = config as { nitro?: unknown; plugins?: readonly unknown[] } | undefined;
  return (
    Boolean(cfg?.nitro) ||
    [cfg?.plugins]
      .flat(Infinity)
      .some((p) => (p as { name?: string } | null)?.name === "nitro:init")
  );
}

export const isServerEnv = (name: string, config: any): boolean =>
  name !== "trelon" &&
  (config?.consumer === "server" || (config?.consumer === undefined && name !== "client"));

export function hasEnvInput(config: any): boolean {
  return Boolean(
    config?.build?.rolldownOptions?.input ||
    config?.build?.rollupOptions?.input ||
    typeof config?.build?.ssr === "string",
  );
}

export function getEnvInput(config: any): string | undefined {
  const input =
    config?.build?.rolldownOptions?.input ??
    config?.build?.rollupOptions?.input ??
    config?.build?.ssr;
  if (typeof input === "string") return input;
  if (Array.isArray(input) && typeof input[0] === "string") return input[0];
  return undefined;
}

export const isHtmlInput = (config: any): boolean => {
  const input = getEnvInput(config);
  return Boolean(input && /\.html?(?:$|\?)/i.test(input));
};

export function hasClientEntry(root: string, config: any): boolean {
  return Boolean(
    hasEnvInput(config?.environments?.client) ||
    hasEnvInput(config) ||
    existsSync(join(root, "index.html")),
  );
}

export function hasServerEnvEntry(config: any): boolean {
  const envs = config?.environments;
  if (!envs || typeof envs !== "object") return false;
  return Object.entries(envs).some(
    ([name, env]) => isServerEnv(name, env) && hasEnvInput(env) && !isHtmlInput(env),
  );
}

export function toPosixRelative(fromDir: string, toFile: string): string {
  const rel = relative(fromDir, toFile).replaceAll("\\", "/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

export const getSession = (ctx: VitePluginContext): ManifestSession =>
  (ctx.session ??= createManifestSession({ cwd: ctx.root, configPath: ctx.options.config }));

export async function disposeSession(ctx: VitePluginContext): Promise<void> {
  const active = ctx.session;
  ctx.session = undefined;
  await active?.dispose();
}

export async function emitShim(
  ctx: VitePluginContext,
  overrides: { staticClient?: boolean; ssrEntry?: string | undefined; spaHtml?: boolean } = {},
): Promise<string> {
  const { config, paths } = await getSession(ctx).load();
  const shimPath = join(paths.outputDir, "serve.ts");
  const hostInfo = detectHostServer(paths.serverDir, ctx.root, ctx.options.serverEntry);
  const host = relativeHostImport(hostInfo, paths.outputDir, config.importExt);
  const staticClient = overrides.staticClient ?? ctx.clientEnabled;
  const basePath = hostInfo ? "" : readBasePath(paths.appFile);
  emitServeShim(
    shimPath,
    formatRelativeImport(paths.outputDir, paths.manifestFile, config.importExt),
    {
      host,
      staticClient,
      ssrEntry: overrides.ssrEntry,
      spaHtml: overrides.spaHtml,
      basePath: basePath || undefined,
    },
  );
  return shimPath;
}
