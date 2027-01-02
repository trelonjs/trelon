import { existsSync, realpathSync } from "node:fs";

import { createManifestSession, shouldRegenerateFile, type ManifestSession } from "@trelon/cli";
import type { NitroPluginConfig } from "nitro/vite";
import { join, resolve } from "pathe";
import type { Plugin, UserConfig, ViteDevServer } from "vite";

import { INERTIA_BUILD_PLUGIN_NAME, type TrelonPluginOptions } from "./core.js";
import { setupTrelonNitro, type NitroInstance } from "./nitro-setup.js";
import {
  detectSiblingPlugins,
  wrapInternalNitro,
  type SiblingPluginFlags,
} from "./vite/plugins.js";

export type TrelonVitePlugin = Plugin & {
  nitro?: { setup: (nitro: NitroInstance) => Promise<void> | void };
};

export interface TrelonVitePluginOptions extends TrelonPluginOptions {
  /** Options passed to the internal Nitro Vite plugin. Ignored when an explicit `nitro()` plugin is present — that instance takes its own options directly. */
  nitro?: NitroPluginConfig | undefined;
}

const WATCH_EVENTS = ["add", "unlink", "change", "addDir", "unlinkDir"] as const;
const SSR_ENTRY_DIRS = ["app", "src", ""] as const;
const SSR_ENTRY_EXTENSIONS = [".ts", ".js", ".mts", ".mjs", ".tsx", ".jsx"] as const;

function hasDiscoveredSsrEntry(root: string): boolean {
  for (const dir of SSR_ENTRY_DIRS) {
    for (const ext of SSR_ENTRY_EXTENSIONS) {
      if (existsSync(join(root, dir, `entry-server${ext}`))) return true;
    }
  }
  return false;
}

function resolveRealPath(file: string): string {
  const resolved = resolve(file);
  try {
    return realpathSync.native(resolved);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return resolved;
    throw error;
  }
}

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const id = resolveRealPath(manifestFile);

  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }

  server.ws.send({ type: "full-reload" });
}

async function resolveSsrServiceConfig(
  options: TrelonVitePluginOptions,
  siblings: SiblingPluginFlags,
  viteRoot: string,
  hasIndexHtml: boolean,
  getSession: () => ManifestSession,
): Promise<UserConfig | undefined> {
  if (
    options.mode === "codegen" ||
    !siblings.hasExternalNitro ||
    siblings.hasMetaFramework ||
    siblings.hasSsrInput ||
    hasIndexHtml ||
    hasDiscoveredSsrEntry(viteRoot)
  ) {
    return undefined;
  }

  const { paths } = await getSession().load();
  if (!existsSync(paths.serverFile)) return undefined;

  return {
    environments: {
      ssr: {
        consumer: "server",
        build: { rolldownOptions: { input: paths.serverFile } },
      },
    },
  };
}

async function resolveManifestConfig(
  userConfig: UserConfig,
  hasIndexHtml: boolean,
  resolveSpa: () => boolean | undefined,
  getSession: () => ManifestSession,
): Promise<UserConfig | undefined> {
  if (userConfig.build?.manifest !== undefined || !hasIndexHtml) return undefined;

  let spaEnabled = resolveSpa();
  if (spaEnabled === undefined) {
    const { config } = await getSession().load();
    spaEnabled = !config.plugins.some((plugin) => plugin.name === INERTIA_BUILD_PLUGIN_NAME);
  }

  return spaEnabled ? undefined : { build: { manifest: true } };
}

export function trelon(options: TrelonVitePluginOptions = {}): Plugin[] {
  let root = resolve(options.cwd ?? process.cwd());
  let session: ManifestSession | undefined;
  let viteCommand: "serve" | "build" = "serve";
  let buildGenerated = false;
  let codegenOnly = options.mode === "codegen";
  let hasInertiaVite = false;
  let viteServer: ViteDevServer | undefined;
  const viteAssets = { base: "/", manifest: ".vite/manifest.json" };
  const ownNitro = new WeakSet<object>();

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
            setup: (nitroInstance: NitroInstance) => {
              if (codegenOnly) return;
              return setupTrelonNitro(nitroInstance, {
                ...options,
                spa: resolveSpaOption(),
                viteAssets,
                session: getSession(),
                transformDevHtml: (rawHtml) =>
                  viteServer && !viteServer.environments.client?.bundledDev
                    ? viteServer.transformIndexHtml("/", rawHtml)
                    : undefined,
              });
            },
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

        const siblings = await detectSiblingPlugins(userConfig, ownNitro);
        hasInertiaVite = siblings.hasInertiaVite;
        codegenOnly =
          options.mode === "codegen" ||
          siblings.hasExternalNitro ||
          siblings.hasMetaFramework ||
          Boolean(userConfig.build?.ssr);

        const viteRoot = resolve(userConfig.root ?? process.cwd());
        const hasIndexHtml = existsSync(join(viteRoot, "index.html"));

        return codegenOnly
          ? resolveSsrServiceConfig(options, siblings, viteRoot, hasIndexHtml, getSession)
          : resolveManifestConfig(userConfig, hasIndexHtml, resolveSpaOption, getSession);
      },
    },

    configResolved(config) {
      viteAssets.base = config.base;
      const manifest = config.environments.client?.build.manifest ?? config.build.manifest;
      if (typeof manifest === "string") viteAssets.manifest = manifest;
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

    hotUpdate: {
      order: "pre",
      handler({ file, modules }) {
        if (this.environment.name !== "nitro" || !file.endsWith(".html")) return;
        const indexHtmlPath = resolveRealPath(resolve(this.environment.config.root, "index.html"));
        if (resolveRealPath(file) !== indexHtmlPath) return;
        const mod = this.environment.moduleGraph.getModuleById("#trelon/virtual/html-template");
        if (!mod || modules.includes(mod)) return;
        return [...modules, mod];
      },
    },

    async configureServer(server) {
      viteServer = server;
      const { paths } = await getSession().load();

      const onFileEvent = async (file: string) => {
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };

      for (const event of WATCH_EVENTS) {
        server.watcher.on(event, onFileEvent);
      }

      server.watcher.add(paths.routesDir);
    },
  };

  const internalNitro =
    options.mode === "codegen"
      ? []
      : wrapInternalNitro(options.nitro, ownNitro, () => !codegenOnly);

  return [manifestPlugin, ...internalNitro];
}

export default trelon;
export type { TrelonPluginOptions };
