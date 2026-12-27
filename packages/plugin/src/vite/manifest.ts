import { realpathSync } from "node:fs";

import { shouldRegenerateFile } from "@trelon/cli";
import { resolve } from "pathe";
import type { Plugin, ViteDevServer } from "vite";

import { assertServerEntry, resolveServerFile } from "../core.js";
import { setupTrelonNitro, type NitroInstance } from "../nitro-setup.js";
import {
  disposeSession,
  getSession,
  hasClientEntry,
  hasMetaFramework,
  hasNitroPlugin,
  type VitePluginContext,
} from "./context.js";

export type TrelonVitePlugin = Plugin & {
  nitro?: { setup: (nitro: NitroInstance) => Promise<void> | void };
};

function invalidateManifest(server: ViteDevServer, manifestFile: string): void {
  const id = realpathSync.native(resolve(manifestFile));
  for (const environment of Object.values(server.environments)) {
    environment.moduleGraph.onFileChange(id);
  }
  server.ws.send({ type: "full-reload" });
}

export function trelonManifest(ctx: VitePluginContext): TrelonVitePlugin {
  let viteServer: ViteDevServer | undefined;

  async function regenerate(isDev: boolean): Promise<void> {
    try {
      const active = getSession(ctx);
      const { paths } = await active.load();
      if (!(await active.generate({ scaffold: isDev, fix: isDev, watch: isDev }))) return;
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
        ctx.nitroMode = hasNitroPlugin(userConfig);
        ctx.codegenOnly = ctx.options.mode === "codegen" || hasMetaFramework(userConfig);
        ctx.clientEnabled = hasClientEntry(ctx.root, userConfig);
        ctx.buildOutDir = userConfig.build?.outDir ?? "dist";
      },
    },

    configResolved(resolvedConfig) {
      if (ctx.viteCommand === "build") return;
      ctx.nitroMode = hasNitroPlugin(resolvedConfig);
      ctx.codegenOnly = ctx.options.mode === "codegen" || hasMetaFramework(resolvedConfig);
      ctx.clientEnabled = hasClientEntry(ctx.root, resolvedConfig);
    },

    async buildStart() {
      const isDev = ctx.viteCommand !== "build";
      if (!isDev && ctx.buildGenerated) return;
      ctx.buildGenerated = !isDev;
      if (!ctx.codegenOnly && !ctx.nitroMode) {
        const { paths } = await getSession(ctx).load();
        assertServerEntry(resolveServerFile(paths, ctx.root, ctx.options));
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
      const serverFile = resolveServerFile(paths, ctx.root, ctx.options);
      const onFileEvent = async (file: string) => {
        ctx.invalidateDevHandler?.();
        if (shouldRegenerateFile(file, paths)) await regenerate(true);
      };
      for (const event of ["add", "unlink", "change", "addDir", "unlinkDir"]) {
        server.watcher.on(event, onFileEvent);
      }
      const watchTargets = ctx.codegenOnly ? [paths.routesDir] : [paths.routesDir, serverFile];
      server.watcher.add(watchTargets);
    },
  };
}
