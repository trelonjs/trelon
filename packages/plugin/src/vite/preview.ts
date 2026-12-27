import { resolve } from "pathe";
import { loadServerEntry } from "srvx/loader";
import { toNodeHandler } from "srvx/node";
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
      const entry = await loadServerEntry({ entry: entryPath, nodeServer: server.httpServer });
      if ("notFound" in entry) return;
      if (!entry.fetch) {
        throw new Error(
          `[trelon] Built server entry "${entryPath}" does not export a Fetch handler.`,
        );
      }

      const handle = toNodeHandler(entry.fetch);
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
