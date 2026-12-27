import {
  McpServer,
  createMcpHandler,
  type CreateMcpHandlerOptions,
} from "@modelcontextprotocol/server";
import type { RouteManifest, TrelonRuntimePlugin } from "@trelon/router/server";
import { joinRoutePath } from "@trelon/utils";

import { DEFAULT_MCP_PATH, DEFAULT_SERVER_NAME, DEFAULT_SERVER_VERSION } from "./constants.js";
import {
  McpRegistrar,
  type McpFilter,
  type McpHeadersOption,
  type McpRegistered,
  type McpRegistrarOptions,
  type McpRouteInfo,
  type McpDispatch,
} from "./registrar.js";

export {
  McpRegistrar,
  type McpDispatch,
  type McpFilter,
  type McpHeadersOption,
  type McpRegistered,
  type McpRegistrarOptions,
  type McpRouteInfo,
};

export interface DefineMcpPluginOptions {
  readonly path?: string | undefined;
  readonly name?: string | undefined;
  readonly version?: string | undefined;
  readonly instructions?: string | undefined;
  readonly manifest?: RouteManifest | undefined;
  readonly filter?: McpFilter | undefined;
  readonly headers?: McpHeadersOption | undefined;
  readonly forwardHeaders?: readonly string[] | undefined;
  readonly legacy?: CreateMcpHandlerOptions["legacy"];
  readonly responseMode?: CreateMcpHandlerOptions["responseMode"];
}

export function defineMcpPlugin(options: DefineMcpPluginOptions = {}): TrelonRuntimePlugin {
  const endpointPath = options.path ?? DEFAULT_MCP_PATH;
  const serverInfo = {
    name: options.name ?? DEFAULT_SERVER_NAME,
    version: options.version ?? DEFAULT_SERVER_VERSION,
  };
  const serverOptions =
    options.instructions !== undefined ? { instructions: options.instructions } : undefined;

  return {
    name: "@trelon/mcp",
    mount(app, ctx) {
      const manifest = options.manifest ?? ctx.manifest;
      if (!manifest) {
        throw new Error(
          "[trelon/mcp] Missing route manifest in runtime plugin context. Upgrade @trelon/router or pass `manifest` to defineMcpPlugin({ manifest }).",
        );
      }

      const registrar = new McpRegistrar(manifest, {
        dispatch: (request) => app.fetch(request),
        basePath: ctx.basePath,
        filter: options.filter,
        headers: options.headers,
        forwardHeaders: options.forwardHeaders,
      });

      const handler = createMcpHandler(
        async () => {
          const server = new McpServer(serverInfo, serverOptions);
          await registrar.register(server);
          return server;
        },
        {
          ...(options.legacy !== undefined ? { legacy: options.legacy } : {}),
          ...(options.responseMode !== undefined ? { responseMode: options.responseMode } : {}),
        },
      );

      const fullPath = joinRoutePath(ctx.basePath, endpointPath);
      app.all(fullPath, (c) => handler.fetch(c.req.raw));
    },
  };
}
