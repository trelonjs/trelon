import { resolve } from "pathe";
import type { Plugin, ViteBuilder } from "vite";

import {
  assertServerEntry,
  normalizeBasePath,
  resolveRuntimeModule,
  resolveServerFile,
} from "../core.js";
import { disposeSession, getSession, syncViteMode, type VitePluginContext } from "./context.js";

const VIRTUAL_SERVER_ENTRY = "virtual:trelon-server-entry";
const RESOLVED_VIRTUAL_SERVER_ENTRY = "\0trelon:server-entry";

const toPosix = (file: string) => JSON.stringify(file.replaceAll("\\", "/"));

function renderClientEntry(serverFile: string, basePath: string): string {
  const runtimeFile = resolveRuntimeModule("vite-client");
  const baseProp = basePath ? `basePath: ${JSON.stringify(basePath)}, ` : "";
  return [
    `import app from ${toPosix(serverFile)};`,
    `import { createClientHandler } from ${toPosix(runtimeFile)};`,
    `export default createClientHandler(app, { ${baseProp}metaUrl: import.meta.url });`,
    "",
  ].join("\n");
}

export function trelonBuild(ctx: VitePluginContext): Plugin {
  let serverFile: string | undefined;

  return {
    name: "trelon:build",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    resolveId(id) {
      if (id === VIRTUAL_SERVER_ENTRY) return RESOLVED_VIRTUAL_SERVER_ENTRY;
      return null;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_SERVER_ENTRY || !serverFile) return null;
      return renderClientEntry(serverFile, normalizeBasePath(ctx.options.basePath));
    },

    config: {
      order: "post",
      async handler(userConfig) {
        syncViteMode(ctx, userConfig);
        if (ctx.nitroMode || ctx.codegenOnly) return;

        const { paths } = await getSession(ctx).load();
        serverFile = resolveServerFile(paths, ctx.root, ctx.options);
        assertServerEntry(serverFile);

        const serverBuild = {
          outDir: resolve(ctx.root, ctx.buildOutDir, "server"),
          emptyOutDir: true,
          ssr: ctx.clientEnabled ? true : serverFile,
          rolldownOptions: {
            ...(ctx.clientEnabled ? { input: VIRTUAL_SERVER_ENTRY } : {}),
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
            trelon: {
              consumer: "server",
              resolve: { noExternal: ["srvx", /^srvx\//] },
              build: serverBuild,
            },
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
