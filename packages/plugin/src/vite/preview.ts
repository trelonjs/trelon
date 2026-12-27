import { existsSync } from "node:fs";

import { resolve } from "pathe";
import { loadServerEntry } from "srvx/loader";
import type { Plugin } from "vite";

import { createFetchMiddleware, resolveAppBasePath, type VitePluginContext } from "./context.js";

export function trelonPreview(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:preview",
    apply: (_config, env) => Boolean(env.isPreview),

    config: {
      order: "post",
      handler() {
        if (ctx.codegenOnly || ctx.nitroMode) return;
        const clientDir = resolve(ctx.root, ctx.buildOutDir, "client");
        if (!existsSync(resolve(clientDir, "index.html"))) return;
        return { build: { outDir: clientDir } };
      },
    },

    async configurePreviewServer(server) {
      if (ctx.codegenOnly || ctx.nitroMode) return;
      const entryPath = resolve(ctx.root, ctx.buildOutDir, "server", "index.mjs");
      const entry = await loadServerEntry({ entry: entryPath, nodeServer: server.httpServer });
      if (entry.notFound) return;
      if (!entry.fetch) {
        throw new Error(
          `[trelon] Built server entry "${entryPath}" does not export a Fetch handler.`,
        );
      }

      const rawModule: unknown = entry.module;
      const app: unknown =
        rawModule && typeof rawModule === "object" && "default" in rawModule
          ? rawModule.default
          : rawModule;
      const basePath = resolveAppBasePath(app, ctx.options.basePath);
      const hasClientDist = existsSync(resolve(ctx.root, ctx.buildOutDir, "client", "index.html"));
      const dispatch = createFetchMiddleware(entry.fetch, {
        basePath,
        probeFallback: hasClientDist,
      });

      server.middlewares.use(async (req, res, next) => {
        try {
          await dispatch(req, res, next);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
