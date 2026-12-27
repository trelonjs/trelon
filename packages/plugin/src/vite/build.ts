import { resolve } from "pathe";
import type { Plugin, ViteBuilder } from "vite";

import { assertServerEntry, resolveServerFile } from "../core.js";
import {
  disposeSession,
  getSession,
  hasClientEntry,
  hasMetaFramework,
  hasNitroPlugin,
  type VitePluginContext,
} from "./context.js";

export function trelonBuild(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:build",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    config: {
      order: "post",
      async handler(userConfig) {
        ctx.nitroMode = hasNitroPlugin(userConfig);
        ctx.codegenOnly = ctx.options.mode === "codegen" || hasMetaFramework(userConfig);
        ctx.clientEnabled = hasClientEntry(ctx.root, userConfig);
        if (ctx.nitroMode || ctx.codegenOnly) return;

        const { paths } = await getSession(ctx).load();
        const serverFile = resolveServerFile(paths, ctx.root, ctx.options);
        assertServerEntry(serverFile);

        const serverBuild = {
          outDir: resolve(ctx.root, ctx.buildOutDir, "server"),
          emptyOutDir: true,
          ssr: serverFile,
          rolldownOptions: {
            output: { entryFileNames: "index.mjs" },
          },
        };

        if (!ctx.clientEnabled) {
          return {
            builder: { sharedConfigBuild: true },
            build: serverBuild,
            environments: {
              trelon: { consumer: "server", build: serverBuild },
            },
          };
        }

        return {
          builder: { sharedConfigBuild: true },
          environments: {
            client: {
              build: {
                outDir: resolve(ctx.root, ctx.buildOutDir, "client"),
                emptyOutDir: true,
                manifest: true,
              },
            },
            trelon: { consumer: "server", build: serverBuild },
          },
        };
      },
    },

    buildApp: {
      order: "post",
      async handler(builder: ViteBuilder) {
        if (ctx.nitroMode || ctx.codegenOnly) return;
        ctx.usingBuildApp = true;
        try {
          const clientEnv = builder.environments.client;
          if (ctx.clientEnabled && clientEnv && !clientEnv.isBuilt) {
            await builder.build(clientEnv);
          }
          const trelonEnv = builder.environments.trelon;
          if (trelonEnv && !trelonEnv.isBuilt) {
            await builder.build(trelonEnv);
          }
        } finally {
          ctx.usingBuildApp = false;
          await disposeSession(ctx);
        }
      },
    },
  };
}
