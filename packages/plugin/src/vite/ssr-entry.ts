import { fileURLToPath } from "node:url";

import { resolve } from "pathe";
import type { Plugin } from "vite";

import { getEnvInput, isServerEnv, type VitePluginContext } from "./context.js";

const BUNDLED_SRVX_IDS = new Set(["srvx", "srvx/static"]);

export function trelonSsrEntry(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:ssr-entry",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    resolveId: {
      order: "pre",
      handler(id) {
        if (ctx.nitroMode) return;
        if (this.environment.name === "trelon" && ctx.ssrImport && id === ctx.ssrImport) {
          return { id, external: true };
        }
        // User apps do not depend on srvx directly; resolve it from @trelon/plugin so the bundle is self-contained.
        // Programmatic `vite.build()` for API-only apps runs legacy single-env mode (`ssr`/`client` instead of `trelon`).
        if ((this.environment.name === "trelon" || ctx.apiOnly) && BUNDLED_SRVX_IDS.has(id)) {
          return fileURLToPath(import.meta.resolve(id));
        }
      },
    },

    generateBundle(_options, bundle) {
      if (ctx.nitroMode || ctx.apiOnly) return;
      const env = this.environment;
      if (!isServerEnv(env.name, env.config)) return;

      const chunks = Object.values(bundle).filter(
        (item): item is Extract<typeof item, { type: "chunk" }> =>
          item.type === "chunk" && item.isEntry,
      );
      if (chunks.length === 0) return;

      const configured = getEnvInput(env.config);
      const configuredAbs = configured ? resolve(env.config.root, configured) : undefined;
      const entry =
        (configuredAbs
          ? chunks.find(
              (chunk) => chunk.facadeModuleId && resolve(chunk.facadeModuleId) === configuredAbs,
            )
          : undefined) ?? chunks[0]!;
      ctx.builtServerEntries.set(
        env.name,
        resolve(env.config.root, env.config.build.outDir, entry.fileName),
      );
    },
  };
}
