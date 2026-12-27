import { existsSync } from "node:fs";

import { createManifestSession, formatRelativeImport, type ManifestSession } from "@trelon/cli";
import { join, relative } from "pathe";

import { resolveServerFile, type TrelonPluginOptions } from "../core.js";
import { emitServeShim } from "../entries.js";

export interface VitePluginContext {
  options: TrelonPluginOptions;
  root: string;
  session?: ManifestSession | undefined;
  viteCommand: "serve" | "build";
  buildGenerated: boolean;
  nitroMode: boolean;
  clientEnabled: boolean;
  apiOnly: boolean;
  buildOutDir: string;
  ssrImport?: string | undefined;
  builtServerEntries: Map<string, string>;
  invalidateDevHandler?: (() => void) | undefined;
}

export const hasNitroPlugin = (config: { plugins?: readonly unknown[] } | undefined): boolean =>
  Boolean(
    config?.plugins
      ?.flat(Infinity)
      .some((plugin) => (plugin as { name?: string } | null)?.name?.startsWith("nitro:")),
  );

export const isServerEnv = (name: string, config: any): boolean =>
  config?.consumer === "server" || (config?.consumer === undefined && name !== "client");

export const matchesBasePath = (pathname: string, basePath: string): boolean =>
  pathname === basePath || pathname.startsWith(`${basePath}/`);

const rawEnvInput = (config: any) =>
  config?.build?.rolldownOptions?.input ??
  config?.build?.rollupOptions?.input ??
  config?.build?.ssr;

export const hasEnvInput = (config: any): boolean => {
  const input = rawEnvInput(config);
  return typeof input === "string"
    ? input.length > 0
    : Array.isArray(input)
      ? input.length > 0
      : Boolean(input && typeof input === "object" && Object.keys(input).length > 0);
};

export function getEnvInput(config: any): string | undefined {
  const input = rawEnvInput(config);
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
  const serverFile = resolveServerFile(paths, ctx.root, ctx.options);
  emitServeShim(shimPath, formatRelativeImport(paths.outputDir, serverFile, config.importExt), {
    staticClient: overrides.staticClient ?? ctx.clientEnabled,
    ssrEntry: overrides.ssrEntry,
    spaHtml: overrides.spaHtml,
    basePath: ctx.options.basePath,
  });
  return shimPath;
}
