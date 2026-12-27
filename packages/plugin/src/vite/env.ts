import { resolve } from "pathe";
import type { Plugin } from "vite";

import { assertServerEntry, resolveServerFile } from "../core.js";
import {
  emitShim,
  getSession,
  hasClientEntry,
  hasNitroPlugin,
  hasServerEnvEntry,
  isServerEnv,
  type VitePluginContext,
} from "./context.js";

export function trelonEnv(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:env",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    config: {
      order: "post",
      async handler(userConfig) {
        ctx.nitroMode = hasNitroPlugin(userConfig);
        ctx.clientEnabled = hasClientEntry(ctx.root, userConfig);
        ctx.apiOnly = !ctx.clientEnabled && !hasServerEnvEntry(userConfig);
        ctx.buildOutDir = userConfig.build?.outDir ?? "dist";
        ctx.ssrImport = undefined;
        ctx.builtServerEntries.clear();
        if (ctx.nitroMode) return;

        const { paths } = await getSession(ctx).load();
        assertServerEntry(resolveServerFile(paths, ctx.root, ctx.options));

        const trelonBuild = {
          outDir: resolve(ctx.root, ctx.buildOutDir, "server"),
          emptyOutDir: ctx.apiOnly,
          ssr: await emitShim(ctx),
          rolldownOptions: {
            external: [/^@trelon\/router\/server(?:\/.*)?$/],
            output: { entryFileNames: "serve.mjs" },
          },
        };

        return {
          builder: { sharedConfigBuild: true },
          // Programmatic `vite.build()` runs legacy single-env mode, so API-only apps mirror the server build at top level.
          ...(ctx.apiOnly ? { build: trelonBuild } : {}),
          environments: {
            ...(ctx.clientEnabled
              ? {
                  client: {
                    build: {
                      outDir: resolve(ctx.root, ctx.buildOutDir, "client"),
                      emptyOutDir: true,
                      manifest: true,
                    },
                  },
                }
              : {}),
            trelon: { consumer: "server", build: trelonBuild },
          },
        };
      },
    },

    configEnvironment: {
      order: "post",
      handler(name, envConfig) {
        if (ctx.nitroMode || ctx.apiOnly || !isServerEnv(name, envConfig)) return;
        return {
          build: {
            outDir: resolve(ctx.root, ctx.buildOutDir, "server", `_${name}`),
            emptyOutDir: true,
          },
        };
      },
    },
  };
}
