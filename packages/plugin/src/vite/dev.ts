import type { ServerHandler } from "srvx";
import { isRunnableDevEnvironment, type Plugin, type ViteDevServer } from "vite";

import { resolveServerFile } from "../core.js";
import {
  createFetchMiddleware,
  getSession,
  resolveAppBasePath,
  type NodeMiddleware,
  type VitePluginContext,
} from "./context.js";

// Requests Vite itself serves (HMR client, module graph, deps, `?import`-style queries).
const VITE_OWNED_URL =
  /^\/(?:@|__vite|__open-in-editor|node_modules\/)|[?&](?:import|raw|url|worker)\b/;

function isFetchApp(value: unknown): value is { fetch: ServerHandler } {
  return (
    value !== null &&
    typeof value === "object" &&
    "fetch" in value &&
    typeof value.fetch === "function"
  );
}

export function trelonDev(ctx: VitePluginContext): Plugin {
  let devHandler: Promise<NodeMiddleware> | undefined;
  ctx.invalidateDevHandler = () => {
    devHandler = undefined;
  };

  async function createDevHandler(server: ViteDevServer): Promise<NodeMiddleware> {
    const { paths } = await getSession(ctx).load();
    const serverFile = resolveServerFile(paths, ctx.root, ctx.options);
    const mod: unknown = await server.ssrLoadModule(serverFile);
    const app: unknown = mod && typeof mod === "object" && "default" in mod ? mod.default : mod;

    if (!isFetchApp(app)) {
      throw new Error(
        `[trelon] Server entry "${serverFile}" must export a default Fetch handler ({ fetch }).`,
      );
    }

    const basePath = resolveAppBasePath(app, ctx.options.basePath);

    return createFetchMiddleware((request) => app.fetch(request), {
      basePath,
      probeFallback: ctx.clientEnabled,
    });
  }

  return {
    name: "trelon:dev",
    apply: (_config, env) => env.command === "serve" && !env.isPreview,

    configureServer(server) {
      if (ctx.codegenOnly || ctx.nitroMode) return;

      server.middlewares.use(async (req, res, next) => {
        const ssrEnv = server.environments.ssr;
        if (
          !req.url ||
          VITE_OWNED_URL.test(req.url) ||
          !ssrEnv ||
          !isRunnableDevEnvironment(ssrEnv)
        ) {
          next();
          return;
        }
        try {
          devHandler ??= createDevHandler(server);
          const handle = await devHandler;
          await handle(req, res, next);
        } catch (error) {
          devHandler = undefined;
          if (error instanceof Error) server.ssrFixStacktrace(error);
          next(error);
        }
      });
    },
  };
}
