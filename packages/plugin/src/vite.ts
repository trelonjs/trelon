import { existsSync, readFileSync, realpathSync } from "node:fs";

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

function flattenNamedPlugins(plugins: readonly PluginOption[] | undefined): Array<Plugin> {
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

function collectPluginNames(plugins: readonly PluginOption[] | undefined): string[] {
  return flattenNamedPlugins(plugins).map((plugin) => plugin.name);
}

function hasExternalNitro(config: ViteConfigLike): boolean {
  return flattenNamedPlugins(config.plugins).some(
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

function hasMetaFramework(config: ViteConfigLike | undefined): boolean {
  if (!config) return false;
  const names = collectPluginNames(config.plugins);
  if (
    names.some((name) => META_FRAMEWORK_PLUGIN_PREFIXES.some((prefix) => name.startsWith(prefix)))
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

function safeRealpath(file: string): string {
  const resolved = resolve(file);
  try {
    return realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function isSameFile(a: string, b: string): boolean {
  const resolvedA = resolve(a);
  const resolvedB = resolve(b);
  return resolvedA === resolvedB || safeRealpath(resolvedA) === safeRealpath(resolvedB);
}

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const id = safeRealpath(manifestFile);
  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }
  server.ws.send({ type: "full-reload" });
}

function createInternalNitroPlugins(options: TrelonVitePluginOptions): Plugin[] {
  if (options.mode === "codegen") return [];
  const wrappedPlugins: Plugin[] = [];
  for (const rawPlugin of nitro(options.nitro)) {
    const plugin = rawPlugin as unknown as Plugin;
    const originalApply = plugin.apply;
    plugin.apply = function applyInternalNitro(config, env) {
      if (hasMetaFramework(config) || hasExternalNitro(config)) return false;
      if (typeof originalApply === "function") return originalApply.call(this, config, env);
      if (originalApply) return originalApply === env.command;
      return true;
    };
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
  let hasInertiaVite = false;
  let viteServer: ViteDevServer | undefined;
  let lastManifestContent: string | undefined;

  const getSession = (): ManifestSession =>
    (session ??= createManifestSession({ cwd: root, configPath: options.config }));

  const disposeSession = async (): Promise<void> => {
    const active = session;
    session = undefined;
    await active?.dispose();
  };

  const resolveSpaOption = (): boolean | undefined =>
    options.spa ?? (hasInertiaVite ? false : undefined);

  function isSelfWrittenManifest(file: string, manifestFile: string): boolean {
    if (!isSameFile(file, manifestFile) || lastManifestContent === undefined) return false;
    try {
      const current = readFileSync(manifestFile, "utf-8");
      if (current === lastManifestContent) return true;
      lastManifestContent = current;
      return false;
    } catch {
      return false;
    }
  }

  async function regenerate(isDev: boolean): Promise<void> {
    try {
      const active = getSession();
      const { paths } = await active.load();
      const result = await active.generate({ scaffold: isDev, fix: isDev, watch: isDev });
      if (!result) return;
      lastManifestContent = result.generateResult.content;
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
        codegenOnly = options.mode === "codegen" || hasMetaFramework(userConfig);
        hasInertiaVite = collectPluginNames(userConfig.plugins).includes(INERTIA_VITE_PLUGIN_NAME);

        const viteRoot = resolve(userConfig.root ?? process.cwd());
        const hasExternal = hasExternalNitro(userConfig);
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
      codegenOnly = options.mode === "codegen" || hasMetaFramework(resolvedConfig);
      hasInertiaVite = collectPluginNames(resolvedConfig.plugins).includes(
        INERTIA_VITE_PLUGIN_NAME,
      );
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
        if (isSelfWrittenManifest(file, paths.manifestFile)) return;
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };
      for (const event of ["add", "unlink", "change", "addDir", "unlinkDir"]) {
        server.watcher.on(event, onFileEvent);
      }
      server.watcher.add(paths.routesDir);
    },
  };

  return [manifestPlugin, ...createInternalNitroPlugins(options)];
}

export default trelon;
export type { TrelonPluginOptions };
