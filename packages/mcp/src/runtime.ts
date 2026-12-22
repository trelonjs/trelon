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

export interface ServeMcpOptions {
  /** Endpoint path relative to the app's `basePath`. Default: `"/.mcp"`. */
  readonly path?: string | undefined;
  /** Server name advertised during MCP initialization. Default: `"trelon-api"`. */
  readonly name?: string | undefined;
  /** Server version advertised during MCP initialization. Default: `"1.0.0"`. */
  readonly version?: string | undefined;
  /** Optional instructions advertised to MCP clients. */
  readonly instructions?: string | undefined;
  /** Explicit route manifest when mounting outside `createTrelonApp`'s generated plugin context. */
  readonly manifest?: RouteManifest | undefined;
  /** Return `false` to exclude a route from the MCP server. */
  readonly filter?: McpFilter | undefined;
  /** Extra headers attached to every dispatched route request. */
  readonly headers?: McpHeadersOption | undefined;
  /** Incoming MCP HTTP headers forwarded to dispatched routes. */
  readonly forwardHeaders?: readonly string[] | undefined;
  /** How 2025-era non-envelope MCP HTTP requests are handled. Default: `"stateless"`. */
  readonly legacy?: CreateMcpHandlerOptions["legacy"];
  /** Response mode for modern MCP HTTP exchanges. Default: `"auto"`. */
  readonly responseMode?: CreateMcpHandlerOptions["responseMode"];
}

/**
 * Creates a `TrelonRuntimePlugin` that mounts an MCP Streamable HTTP endpoint
 * under the application's configured `basePath`.
 */
export function serveMcp(options: ServeMcpOptions = {}): TrelonRuntimePlugin {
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
          "[trelon/mcp] Missing route manifest in runtime plugin context. Upgrade @trelon/router or pass `manifest` to serveMcp({ manifest }).",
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
