import type { IncomingMessage, ServerResponse } from "node:http";

import { matchesBasePath } from "@trelon/router/server/serve";
import { sendNodeResponse, toNodeHandler } from "@trelon/router/server/serve/node";
import { isRunnableDevEnvironment, type Plugin, type ViteDevServer } from "vite";

import { readBasePath } from "../core.js";
import { detectHostServer, mountHost } from "../host.js";
import { getSession, hasClientEntry, hasNitroPlugin, type VitePluginContext } from "./context.js";

// Requests Vite itself serves (HMR client, module graph, deps, `?import`-style queries).
const VITE_OWNED_URL =
  /^\/(?:@|__vite|__open-in-editor|node_modules\/)|[?&](?:import|raw|url|worker)\b/;

type DevMiddleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;

export function trelonDev(ctx: VitePluginContext): Plugin {
  let devHandler: Promise<DevMiddleware | undefined> | undefined;
  ctx.invalidateDevHandler = () => {
    devHandler = undefined;
  };

  async function createDevHandler(server: ViteDevServer): Promise<DevMiddleware | undefined> {
    const { paths } = await getSession(ctx).load();
    const manifest = await server.ssrLoadModule(paths.manifestFile);
    const app = manifest.createApp();
    if (typeof app?.fetch !== "function") return undefined;

    const host = detectHostServer(paths.serverDir, ctx.root, ctx.options.serverEntry);
    if (host) mountHost(app, await server.ssrLoadModule(host.path), host.type);

    const handle = toNodeHandler((request: Request) => app.fetch(request));
    const basePath = host ? "" : readBasePath(paths.appFile);
    const probeFallback = ctx.clientEnabled && !host && !manifest.trelon?.options?.notFound;

    return async (req, res, next) => {
      if (basePath && !matchesBasePath((req.url ?? "/").split("?")[0] ?? "/", basePath)) {
        next();
        return;
      }
      if (!probeFallback || (req.method !== "GET" && req.method !== "HEAD")) {
        await handle(req, res);
        return;
      }
      const response = await app.fetch(
        new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
          method: req.method,
          headers: req.headers as HeadersInit,
        }),
      );
      if (response.status === 404) next();
      else await sendNodeResponse(res, response);
    };
  }

  return {
    name: "trelon:dev",
    apply: (_config, env) => env.command === "serve" && !env.isPreview,

    configureServer(server) {
      ctx.nitroMode = hasNitroPlugin(server.config);
      ctx.clientEnabled = hasClientEntry(ctx.root, server.config);
      if (ctx.nitroMode) return;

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
          if (handle) await handle(req, res, next);
          else next();
        } catch (error) {
          devHandler = undefined;
          server.ssrFixStacktrace(error as Error);
          next(error);
        }
      });
    },
  };
}
