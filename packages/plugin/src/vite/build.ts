import { existsSync } from "node:fs";

import { join, resolve } from "pathe";
import type { Plugin, ViteBuilder } from "vite";

import {
  disposeSession,
  emitShim,
  hasEnvInput,
  hasNitroPlugin,
  isHtmlInput,
  isServerEnv,
  toPosixRelative,
  type VitePluginContext,
} from "./context.js";

export function trelonBuild(ctx: VitePluginContext): Plugin {
  return {
    name: "trelon:build",
    apply: (_config, env) => env.command === "build" && !env.isPreview,

    buildApp: {
      order: "post",
      async handler(builder: ViteBuilder) {
        if (ctx.nitroMode || hasNitroPlugin(builder.config)) return;
        try {
          const remaining = ctx.apiOnly
            ? []
            : Object.entries(builder.environments)
                .filter(([name, env]) => name !== "trelon" && !env.isBuilt)
                .filter(
                  ([name, env]) =>
                    (name === "client" && ctx.clientEnabled) ||
                    (hasEnvInput(env.config) &&
                      !(isServerEnv(name, env.config) && isHtmlInput(env.config))),
                );
          const ordered = [
            ...remaining.filter(([name, env]) => !isServerEnv(name, env.config)),
            ...remaining.filter(([name, env]) => isServerEnv(name, env.config)),
          ];
          await ordered.reduce(
            (chain, [, env]) =>
              chain.then(async () => {
                await builder.build(env);
              }),
            Promise.resolve(),
          );

          const trelonEnv = builder.environments.trelon;
          if (trelonEnv && !trelonEnv.isBuilt) {
            const ssrEntryAbs =
              ctx.builtServerEntries.get("ssr") ?? ctx.builtServerEntries.values().next().value;
            const trelonOutDir = resolve(trelonEnv.config.root, trelonEnv.config.build.outDir);
            ctx.ssrImport = ssrEntryAbs ? toPosixRelative(trelonOutDir, ssrEntryAbs) : undefined;
            const clientEnv = builder.environments.client;
            const hasBuiltClient = Boolean(clientEnv?.isBuilt);
            const hasSpaHtml =
              hasBuiltClient &&
              !ctx.ssrImport &&
              existsSync(
                join(resolve(clientEnv!.config.root, clientEnv!.config.build.outDir), "index.html"),
              );
            await emitShim(ctx, {
              staticClient: hasBuiltClient,
              ssrEntry: ctx.ssrImport,
              spaHtml: hasSpaHtml,
            });
            await builder.build(trelonEnv);
          }
        } finally {
          await disposeSession(ctx);
        }
      },
    },
  };
}
