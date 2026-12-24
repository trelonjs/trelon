import type { McpServer, RegisteredTool, ServerContext } from "@modelcontextprotocol/server";
import type { RouteManifest } from "@trelon/router/server";
import { normalizeBasePath } from "@trelon/utils";

import { compileManifest, type CompiledManifest, type McpFilter } from "./compiler.js";
import { ToolDispatcher, type McpDispatch, type McpHeadersOption } from "./dispatch.js";
import { toPassthroughStandardSchema } from "./schema.js";

export type { McpFilter, McpRouteInfo } from "./compiler.js";
export type { McpDispatch, McpHeadersOption } from "./dispatch.js";

export interface McpRegistrarOptions {
  readonly dispatch: McpDispatch;
  readonly basePath?: string | undefined;
  readonly filter?: McpFilter | undefined;
  readonly headers?: McpHeadersOption | undefined;
  readonly forwardHeaders?: readonly string[] | undefined;
}

export interface McpRegistered {
  readonly tools: Record<string, RegisteredTool>;
}

export class McpRegistrar {
  private readonly manifest: RouteManifest;
  private readonly dispatch: McpDispatch;
  private readonly basePath: string;
  private readonly filter?: McpFilter | undefined;
  private readonly headersOption?: McpHeadersOption | undefined;
  private readonly forwardHeaders?: readonly string[] | undefined;
  private compiled?: Promise<CompiledManifest> | undefined;

  constructor(manifest: RouteManifest, options: McpRegistrarOptions) {
    this.manifest = manifest;
    this.dispatch = options.dispatch;
    this.basePath = normalizeBasePath(options.basePath);
    this.filter = options.filter;
    this.headersOption = options.headers;
    this.forwardHeaders = options.forwardHeaders;
  }

  async register(server: McpServer): Promise<McpRegistered> {
    const compiled = await this.resolveTools();
    const dispatcher = new ToolDispatcher({
      dispatch: this.dispatch,
      basePath: this.basePath,
      headers: this.headersOption,
      forwardHeaders: this.forwardHeaders,
      routePatterns: compiled.routePatterns,
    });
    const registered: Record<string, RegisteredTool> = {};

    for (const tool of compiled.tools) {
      const annotations = tool.annotations
        ? {
            ...(tool.annotations.title !== undefined ? { title: tool.annotations.title } : {}),
            ...(tool.annotations.readOnlyHint !== undefined
              ? { readOnlyHint: tool.annotations.readOnlyHint }
              : {}),
            ...(tool.annotations.destructiveHint !== undefined
              ? { destructiveHint: tool.annotations.destructiveHint }
              : {}),
            ...(tool.annotations.idempotentHint !== undefined
              ? { idempotentHint: tool.annotations.idempotentHint }
              : {}),
            ...(tool.annotations.openWorldHint !== undefined
              ? { openWorldHint: tool.annotations.openWorldHint }
              : {}),
          }
        : undefined;
      const icons = tool.icons?.map((icon) => ({
        src: icon.src,
        ...(icon.mimeType !== undefined ? { mimeType: icon.mimeType } : {}),
        ...(icon.sizes !== undefined ? { sizes: icon.sizes } : {}),
        ...(icon.theme !== undefined ? { theme: icon.theme } : {}),
      }));

      registered[tool.name] = server.registerTool(
        tool.name,
        {
          inputSchema: toPassthroughStandardSchema(tool.inputPlan.schema),
          ...(tool.title !== undefined ? { title: tool.title } : {}),
          ...(tool.description !== undefined ? { description: tool.description } : {}),
          ...(tool.outputSchema
            ? { outputSchema: toPassthroughStandardSchema(tool.outputSchema) }
            : {}),
          ...(annotations ? { annotations } : {}),
          ...(icons ? { icons } : {}),
          ...(tool._meta !== undefined ? { _meta: tool._meta } : {}),
        },
        (args: unknown, ctx: ServerContext) => dispatcher.invoke(tool, args, ctx),
      );
    }

    return { tools: registered };
  }

  private resolveTools(): Promise<CompiledManifest> {
    if (this.compiled) return this.compiled;

    this.compiled = compileManifest(this.manifest, {
      basePath: this.basePath,
      filter: this.filter,
    }).catch((error: unknown) => {
      this.compiled = undefined;
      throw error;
    });
    return this.compiled;
  }
}
