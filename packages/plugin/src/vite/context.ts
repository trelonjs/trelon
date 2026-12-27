import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { createManifestSession, type ManifestSession } from "@trelon/cli";
import { TRELON_BASE_PATH } from "@trelon/router/server";
import { join } from "pathe";
import type { ServerHandler } from "srvx";
import { sendNodeResponse, toNodeHandler } from "srvx/node";
import type { EnvironmentOptions, PluginOption, ResolvedConfig, UserConfig } from "vite";

import { normalizeBasePath, type TrelonPluginOptions } from "../core.js";

const META_FRAMEWORK_PLUGIN_PREFIXES = [
  "tanstack-start",
  "react-router",
  "vite-plugin-sveltekit",
  "nuxt:",
  "astro:",
] as const;

export interface VitePluginContext {
  options: TrelonPluginOptions;
  root: string;
  session?: ManifestSession | undefined;
  viteCommand: "serve" | "build";
  buildGenerated: boolean;
  usingBuildApp: boolean;
  nitroMode: boolean;
  codegenOnly: boolean;
  clientEnabled: boolean;
  buildOutDir: string;
  invalidateDevHandler?: (() => void) | undefined;
}

export type NodeMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void,
) => Promise<void>;

function collectPluginNames(plugins: readonly PluginOption[] | undefined, names: string[]): void {
  if (!plugins) return;
  for (const plugin of plugins) {
    if (Array.isArray(plugin)) {
      collectPluginNames(plugin, names);
    } else if (
      plugin &&
      typeof plugin === "object" &&
      "name" in plugin &&
      typeof plugin.name === "string"
    ) {
      names.push(plugin.name);
    }
  }
}

function getRawEnvInput(env: EnvironmentOptions | undefined): unknown {
  return (
    env?.build?.rolldownOptions?.input ??
    env?.build?.rollupOptions?.input ??
    (env?.build && "ssr" in env.build ? env.build.ssr : undefined)
  );
}

function hasEnvInput(input: unknown): boolean {
  if (typeof input === "string") return input.length > 0;
  if (Array.isArray(input)) return input.length > 0;
  return Boolean(input && typeof input === "object" && Object.keys(input).length > 0);
}

function isHtmlInput(input: unknown): boolean {
  const first = typeof input === "string" ? input : Array.isArray(input) ? input[0] : undefined;
  return typeof first === "string" && /\.html?(?:$|\?)/i.test(first);
}

function isServerEnv(name: string, env: EnvironmentOptions | undefined): boolean {
  return env?.consumer === "server" || (env?.consumer === undefined && name !== "client");
}

type ViteConfigLike = UserConfig | ResolvedConfig;

function hasServerEnvEntry(config: ViteConfigLike | undefined): boolean {
  if (config?.build?.ssr) return true;
  const envs = config?.environments;
  if (!envs) return false;
  return Object.entries(envs).some(([name, env]) => {
    if (name === "trelon" || !isServerEnv(name, env)) return false;
    const input = getRawEnvInput(env);
    return hasEnvInput(input) && !isHtmlInput(input);
  });
}

export function hasNitroPlugin(config: ViteConfigLike | undefined): boolean {
  const names: string[] = [];
  collectPluginNames(config?.plugins, names);
  return names.some((name) => name.startsWith("nitro:"));
}

export function hasMetaFramework(config: ViteConfigLike | undefined): boolean {
  const names: string[] = [];
  collectPluginNames(config?.plugins, names);
  if (
    names.some((name) => META_FRAMEWORK_PLUGIN_PREFIXES.some((prefix) => name.startsWith(prefix)))
  ) {
    return true;
  }
  return hasServerEnvEntry(config);
}

export function hasClientEntry(root: string, config: ViteConfigLike | undefined): boolean {
  const clientInput = getRawEnvInput(config?.environments?.client);
  const topInput = config?.build?.rolldownOptions?.input ?? config?.build?.rollupOptions?.input;
  return Boolean(
    hasEnvInput(clientInput) || hasEnvInput(topInput) || existsSync(join(root, "index.html")),
  );
}

export function syncViteMode(ctx: VitePluginContext, config: ViteConfigLike | undefined): void {
  ctx.nitroMode = hasNitroPlugin(config);
  ctx.codegenOnly = ctx.options.mode === "codegen" || hasMetaFramework(config);
  ctx.clientEnabled = hasClientEntry(ctx.root, config);
}

export function matchesBasePath(pathname: string, basePath: string): boolean {
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

export function resolveAppBasePath(app: unknown, explicitBasePath?: string): string | undefined {
  const normalizedExplicit = normalizeBasePath(explicitBasePath);
  if (normalizedExplicit) return normalizedExplicit;
  if (app && typeof app === "object" && TRELON_BASE_PATH in app) {
    const appBase = (app as Record<symbol, unknown>)[TRELON_BASE_PATH];
    if (typeof appBase === "string") return normalizeBasePath(appBase) || undefined;
  }
  return undefined;
}

function toHeaders(raw: IncomingMessage["headers"]): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const entry of value) headers.append(key, entry);
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

export function createFetchMiddleware(
  fetchFn: ServerHandler,
  options: { basePath?: string | undefined; probeFallback: boolean },
): NodeMiddleware {
  const handle = toNodeHandler(fetchFn);
  const { basePath, probeFallback } = options;

  return async (req, res, next) => {
    if (basePath) {
      const pathname = (req.url ?? "/").split("?")[0] ?? "/";
      if (!matchesBasePath(pathname, basePath)) {
        next();
        return;
      }
      await handle(req, res);
      return;
    }

    if (probeFallback && (req.method === "GET" || req.method === "HEAD")) {
      const response = await fetchFn(
        new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
          method: req.method,
          headers: toHeaders(req.headers),
        }),
      );
      if (response.status === 404) {
        next();
        return;
      }
      await sendNodeResponse(res, response);
      return;
    }

    await handle(req, res);
  };
}

export const getSession = (ctx: VitePluginContext): ManifestSession =>
  (ctx.session ??= createManifestSession({ cwd: ctx.root, configPath: ctx.options.config }));

export async function disposeSession(ctx: VitePluginContext): Promise<void> {
  const active = ctx.session;
  ctx.session = undefined;
  await active?.dispose();
}
