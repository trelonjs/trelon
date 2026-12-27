import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { toNodeHandler } from "@trelon/router/server/serve/node";
import { resolve } from "pathe";
import type { Plugin } from "vite";

import { hasNitroPlugin } from "./context.js";

export function trelonPreview(): Plugin {
  return {
    name: "trelon:preview",
    apply: (_config, env) => Boolean(env.isPreview),

    async configurePreviewServer(server) {
      if (hasNitroPlugin(server.config)) return;
      const outDir = server.config.build?.outDir ?? "dist";
      const entryPath = resolve(server.config.root, outDir, "server", "serve.mjs");
      if (!existsSync(entryPath)) return;

      const mod = await import(pathToFileURL(entryPath).href);
      const target = mod.default ?? mod.app;
      const fetchFn =
        typeof target === "function"
          ? target
          : typeof target?.fetch === "function"
            ? target.fetch.bind(target)
            : undefined;
      if (!fetchFn) {
        throw new Error(
          `[trelon] Built server entry "${entryPath}" does not export a Fetch handler.`,
        );
      }

      const handle = toNodeHandler(fetchFn);
      server.middlewares.use(async (req, res, next) => {
        try {
          await handle(req, res);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
