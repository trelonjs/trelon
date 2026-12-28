import { readFileSync, realpathSync } from "node:fs";

import { shouldRegenerateFile, type TrelonPaths } from "@trelon/cli";
import { resolve } from "pathe";
import type { Plugin, ViteDevServer } from "vite";

import { setupTrelonNitro, type NitroInstance } from "../nitro-setup.js";
import {
  disposeSession,
  ensureServerEntry,
  getSession,
  syncViteMode,
  type VitePluginContext,
} from "./context.js";

export type TrelonVitePlugin = Plugin & {
  nitro?: { setup: (nitro: NitroInstance) => Promise<void> | void };
};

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

function isServerGraphFile(
  server: ViteDevServer,
  file: string,
  serverFile: string,
  paths: TrelonPaths,
): boolean {
  if (shouldRegenerateFile(file, paths)) return true;
  if (isSameFile(file, serverFile)) return true;
  const resolved = resolve(file);
  const real = safeRealpath(resolved);
  const graph = server.environments.ssr?.moduleGraph;
  if (!graph) return false;
  return Boolean(
    graph.getModulesByFile(resolved)?.size ||
    (real !== resolved && graph.getModulesByFile(real)?.size),
  );
}

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const id = safeRealpath(manifestFile);
  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }
  server.ws.send({ type: "full-reload" });
}

export function trelonManifest(ctx: VitePluginContext): TrelonVitePlugin {
  let viteServer: ViteDevServer | undefined;
  let lastManifestContent: string | undefined;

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
      const active = getSession(ctx);
      const { paths } = await active.load();
      const result = await active.generate({ scaffold: isDev, fix: isDev, watch: isDev });
      if (!result) return;
      lastManifestContent = result.generateResult.content;
      ctx.invalidateDevHandler?.();
      if (viteServer) invalidateManifest(viteServer, paths.manifestFile);
    } catch (error) {
      if (!isDev) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[trelon] Route generation warning: ${message}`);
    }
  }

  return {
    name: "trelon:plugin",

    ...(ctx.options.mode !== "codegen"
      ? {
          nitro: {
            setup: (nitro: NitroInstance) =>
              ctx.codegenOnly
                ? undefined
                : setupTrelonNitro(nitro, { ...ctx.options, session: getSession(ctx) }),
          },
        }
      : {}),

    config: {
      order: "pre",
      handler(userConfig, env) {
        ctx.viteCommand = env.command;
        if (!ctx.options.cwd && userConfig.root && resolve(userConfig.root) !== ctx.root) {
          ctx.root = resolve(userConfig.root);
          ctx.session = undefined;
        }
        syncViteMode(ctx, userConfig);
        ctx.buildOutDir = userConfig.build?.outDir ?? "dist";
      },
    },

    configResolved(resolvedConfig) {
      if (ctx.viteCommand === "build") return;
      syncViteMode(ctx, resolvedConfig);
    },

    async buildStart() {
      const isDev = ctx.viteCommand !== "build";
      if (!isDev && ctx.buildGenerated) return;
      ctx.buildGenerated = !isDev;
      if (!ctx.codegenOnly && !ctx.nitroMode) {
        await ensureServerEntry(ctx);
      }
      await regenerate(isDev);
    },

    async buildEnd(error) {
      if (ctx.viteCommand === "build" && !ctx.nitroMode && !error) return;
      await disposeSession(ctx);
    },

    async closeBundle() {
      if (ctx.viteCommand !== "build" || ctx.nitroMode || ctx.usingBuildApp) return;
      await disposeSession(ctx);
    },

    async configureServer(server) {
      viteServer = server;
      const { paths } = await getSession(ctx).load();
      const onFileEvent = async (file: string) => {
        if (isSelfWrittenManifest(file, paths.manifestFile)) return;
        if (isServerGraphFile(server, file, paths.serverFile, paths)) {
          ctx.invalidateDevHandler?.();
        }
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };
      for (const event of ["add", "unlink", "change", "addDir", "unlinkDir"]) {
        server.watcher.on(event, onFileEvent);
      }
      const watchTargets = ctx.codegenOnly
        ? [paths.routesDir]
        : [paths.routesDir, paths.serverFile];
      server.watcher.add(watchTargets);
    },
  };
}
