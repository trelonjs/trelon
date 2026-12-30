import { existsSync, realpathSync } from "node:fs";

import { createManifestSession, shouldRegenerateFile, type ManifestSession } from "@trelon/cli";
import { nitro, type NitroPluginConfig } from "nitro/vite";
import { join, resolve } from "pathe";
import type {
  EnvironmentOptions,
  Plugin,
  PluginOption,
  ResolvedConfig,
  UserConfig,
  ViteDevServer,
} from "vite";

import { INERTIA_BUILD_PLUGIN_NAME, type TrelonPluginOptions } from "./core.js";
import { setupTrelonNitro, type NitroInstance } from "./nitro-setup.js";

export type TrelonVitePlugin = Plugin & {
  nitro?: { setup: (nitro: NitroInstance) => Promise<void> | void };
};

export interface TrelonVitePluginOptions extends TrelonPluginOptions {
  /** Options passed to the internal Nitro Vite plugin, or forwarded via the `config` hook when an explicit `nitro()` plugin is present (in either plugin order). */
  nitro?: NitroPluginConfig | undefined;
}

const META_FRAMEWORK_PLUGIN_PREFIXES = [
  "tanstack-start",
  "react-router",
  "vite-plugin-sveltekit",
  "nuxt:",
  "astro:",
] as const;

const INERTIA_VITE_PLUGIN_NAME = "@inertiajs/vite";
const INTERNAL_NITRO_PLUGINS = new WeakSet<object>();

type ViteConfigLike = UserConfig | ResolvedConfig;

function flattenNamedPlugins(plugins: readonly PluginOption[] | undefined): Plugin[] {
  const result: Plugin[] = [];
  const stack: PluginOption[] = [...(plugins ?? [])];
  while (stack.length > 0) {
    const plugin = stack.pop();
    if (!plugin) continue;
    if (Array.isArray(plugin)) {
      stack.push(...plugin);
      continue;
    }
    if (typeof plugin === "object" && "name" in plugin && typeof plugin.name === "string") {
      result.push(plugin);
    }
  }
  return result;
}

async function resolveNamedPlugins(
  plugins: readonly PluginOption[] | undefined,
): Promise<Plugin[]> {
  const result: Plugin[] = [];
  const visit = async (option: PluginOption | undefined): Promise<void> => {
    const resolved = await option;
    if (!resolved) return;
    if (Array.isArray(resolved)) {
      await Promise.all(resolved.map((entry) => visit(entry)));
      return;
    }
    if (typeof resolved === "object" && "name" in resolved && typeof resolved.name === "string") {
      result.push(resolved);
    }
  };
  await Promise.all((plugins ?? []).map((entry) => visit(entry)));
  return result;
}

function hasExternalNitro(plugins: readonly Plugin[]): boolean {
  return plugins.some(
    (plugin) => plugin.name.startsWith("nitro:") && !INTERNAL_NITRO_PLUGINS.has(plugin),
  );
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

function hasMetaFramework(
  config: ViteConfigLike | undefined,
  plugins: readonly Plugin[] = flattenNamedPlugins(config?.plugins),
): boolean {
  if (!config) return false;
  if (
    plugins.some(({ name }) =>
      META_FRAMEWORK_PLUGIN_PREFIXES.some((prefix) => name.startsWith(prefix)),
    )
  ) {
    return true;
  }
  if (config.build?.ssr) return true;
  const envs = config.environments;
  if (!envs) return false;
  return Object.entries(envs).some(([name, env]) => {
    if (name === "nitro" || !isServerEnv(name, env)) return false;
    const input = getRawEnvInput(env);
    return hasEnvInput(input) && !isHtmlInput(input);
  });
}

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const resolved = resolve(manifestFile);
  let id = resolved;
  try {
    id = realpathSync.native(resolved);
  } catch {}
  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }
  server.ws.send({ type: "full-reload" });
}

const NON_HOOK_PLUGIN_KEYS = new Set(["name", "apply", "enforce", "sharedDuringBuild", "api"]);

// Vite's sync `apply()` misses promised plugins (e.g. async `sveltekit()`), so hooks also check `isDisabled()` set in `config` (order: "pre").
function guardPluginHooks(plugin: Plugin, isDisabled: () => boolean): void {
  const record = plugin as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (NON_HOOK_PLUGIN_KEYS.has(key)) continue;
    if (typeof value === "function") {
      record[key] = function guardedHook(this: unknown, ...args: unknown[]) {
        if (isDisabled()) return;
        return (value as (...hookArgs: unknown[]) => unknown).apply(this, args);
      };
    } else if (
      value &&
      typeof value === "object" &&
      "handler" in value &&
      typeof value.handler === "function"
    ) {
      const handler = value.handler as (...hookArgs: unknown[]) => unknown;
      record[key] = {
        ...value,
        handler: function guardedHandler(this: unknown, ...args: unknown[]) {
          if (isDisabled()) return;
          return handler.apply(this, args);
        },
      };
    }
  }
}

function createInternalNitroPlugins(
  options: TrelonVitePluginOptions,
  isDisabled: () => boolean,
): Plugin[] {
  if (options.mode === "codegen") return [];
  const wrappedPlugins: Plugin[] = [];
  for (const rawPlugin of nitro(options.nitro)) {
    const plugin = rawPlugin as unknown as Plugin;
    const originalApply = plugin.apply;
    plugin.apply = function applyInternalNitro(config, env) {
      if (hasMetaFramework(config) || hasExternalNitro(flattenNamedPlugins(config.plugins))) {
        return false;
      }
      if (typeof originalApply === "function") return originalApply.call(this, config, env);
      if (originalApply) return originalApply === env.command;
      return true;
    };
    guardPluginHooks(plugin, isDisabled);
    INTERNAL_NITRO_PLUGINS.add(plugin);
    wrappedPlugins.push(plugin);
  }
  return wrappedPlugins;
}

export function trelon(options: TrelonVitePluginOptions = {}): Plugin[] {
  let root = resolve(options.cwd ?? process.cwd());
  let session: ManifestSession | undefined;
  let viteCommand: "serve" | "build" = "serve";
  let buildGenerated = false;
  let codegenOnly = options.mode === "codegen";
  let internalNitroDisabled = codegenOnly;
  let hasInertiaVite = false;
  let viteServer: ViteDevServer | undefined;

  const getSession = (): ManifestSession =>
    (session ??= createManifestSession({ cwd: root, configPath: options.config }));

  const disposeSession = async (): Promise<void> => {
    const active = session;
    session = undefined;
    await active?.dispose();
  };

  const resolveSpaOption = (): boolean | undefined =>
    options.spa ?? (hasInertiaVite ? false : undefined);

  async function regenerate(isDev: boolean): Promise<void> {
    try {
      const active = getSession();
      const { paths } = await active.load();
      const result = await active.generate({ scaffold: isDev, fix: isDev, watch: isDev });
      if (!result) return;
      if (viteServer) invalidateManifest(viteServer, paths.manifestFile);
    } catch (error) {
      if (!isDev) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[trelon] Route generation warning: ${message}`);
    }
  }

  const manifestPlugin: TrelonVitePlugin = {
    name: "trelon:plugin",

    ...(options.mode !== "codegen"
      ? {
          nitro: {
            setup: (nitroInstance: NitroInstance) =>
              codegenOnly
                ? undefined
                : setupTrelonNitro(nitroInstance, {
                    ...options,
                    spa: resolveSpaOption(),
                    session: getSession(),
                  }),
          },
        }
      : {}),

    config: {
      order: "pre",
      async handler(userConfig, env) {
        viteCommand = env.command;
        if (!options.cwd && userConfig.root && resolve(userConfig.root) !== root) {
          root = resolve(userConfig.root);
          session = undefined;
        }
        const resolvedPlugins = await resolveNamedPlugins(userConfig.plugins);
        const hasExternal = hasExternalNitro(resolvedPlugins);
        codegenOnly = options.mode === "codegen" || hasMetaFramework(userConfig, resolvedPlugins);
        internalNitroDisabled = codegenOnly || hasExternal;
        hasInertiaVite = resolvedPlugins.some((plugin) => plugin.name === INERTIA_VITE_PLUGIN_NAME);

        const viteRoot = resolve(userConfig.root ?? process.cwd());
        const manifestConfig =
          !codegenOnly &&
          userConfig.build?.manifest === undefined &&
          existsSync(join(viteRoot, "index.html"));

        let enableManifest = false;
        if (manifestConfig) {
          let spaEnabled = resolveSpaOption();
          if (spaEnabled === undefined) {
            const { config } = await getSession().load();
            spaEnabled = !config.plugins.some(
              (plugin) => plugin.name === INERTIA_BUILD_PLUGIN_NAME,
            );
          }
          enableManifest = !spaEnabled;
        }

        const nitroPatch =
          !codegenOnly && hasExternal && options.nitro ? { nitro: options.nitro } : undefined;

        if (!enableManifest && !nitroPatch) return;
        return {
          ...(enableManifest ? { build: { manifest: true } } : {}),
          ...nitroPatch,
        };
      },
    },

    configResolved(resolvedConfig) {
      if (viteCommand === "build") return;
      const plugins = flattenNamedPlugins(resolvedConfig.plugins);
      codegenOnly = options.mode === "codegen" || hasMetaFramework(resolvedConfig, plugins);
      internalNitroDisabled = codegenOnly || hasExternalNitro(plugins);
      hasInertiaVite = plugins.some((plugin) => plugin.name === INERTIA_VITE_PLUGIN_NAME);
    },

    async buildStart() {
      const isDev = viteCommand !== "build";
      if (!isDev && buildGenerated) return;
      buildGenerated = !isDev;
      await regenerate(isDev);
    },

    async buildEnd(error) {
      if (viteCommand === "build" && !codegenOnly && !error) return;
      await disposeSession();
    },

    async closeBundle() {
      if (viteCommand !== "build" || codegenOnly) return;
      await disposeSession();
    },

    async configureServer(server) {
      viteServer = server;
      const { paths } = await getSession().load();
      const onFileEvent = async (file: string) => {
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };
      for (const event of ["add", "unlink", "change", "addDir", "unlinkDir"]) {
        server.watcher.on(event, onFileEvent);
      }
      server.watcher.add(paths.routesDir);
    },
  };

  return [manifestPlugin, ...createInternalNitroPlugins(options, () => internalNitroDisabled)];
}

export default trelon;
export type { TrelonPluginOptions };
