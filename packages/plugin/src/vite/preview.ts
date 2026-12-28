import { resolve } from "pathe";
import { loadServerEntry } from "srvx/loader";
import { toNodeHandler } from "srvx/node";
import type { Plugin } from "vite";

import { TRELON_FETCH_SHELL } from "../runtime/fetch-shell.js";
import { createFetchMiddleware, resolveBasePath, type VitePluginContext } from "./context.js";

function isFetchShell(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === "object" &&
    TRELON_FETCH_SHELL in value &&
    (value as Record<symbol, unknown>)[TRELON_FETCH_SHELL] === true,
  );
}

export function trelonPreview(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:preview",
    apply: (_config, env) => Boolean(env.isPreview),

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

      if (isFetchShell(app)) {
        const handle = toNodeHandler(entry.fetch);
        server.middlewares.use(async (req, res, next) => {
          try {
            await handle(req, res);
          } catch (error) {
            next(error);
          }
        });
        return;
      }

      const basePath = resolveBasePath(app, ctx.options.basePath);
      const dispatch = createFetchMiddleware(entry.fetch, {
        basePath,
        probeFallback: false,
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
