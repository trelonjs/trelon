import {
  BAGGAGE_META_KEY,
  TRACEPARENT_META_KEY,
  TRACESTATE_META_KEY,
  type CallToolResult,
  type McpServer,
  type RegisteredTool,
  type ServerContext,
} from "@modelcontextprotocol/server";
import type { RouteDefinition } from "@trelon/router";
import type { RouteManifest } from "@trelon/router/server";
import {
  DEFAULT_HTTP_METHODS,
  isPlainObject,
  joinRoutePath,
  normalizeBasePath,
} from "@trelon/utils";

import { DEFAULT_FORWARD_HEADERS, MCP_META_KEY, NO_CONTENT_STATUSES } from "./constants.js";
import {
  collectChainMcpMeta,
  collectChainOpenApiMeta,
  type McpToolAnnotations,
  type McpToolMeta,
  type OpenApiFallbackMeta,
} from "./meta.js";
import {
  collectRouteChain,
  extractPathParams,
  resolveToolInputPlan,
  resolveToolOutputSchema,
  toPassthroughStandardSchema,
  type JsonSchemaObject,
  type PathParamSlot,
  type ToolInputPlan,
} from "./schema.js";

const TRACE_META_KEYS = [TRACEPARENT_META_KEY, TRACESTATE_META_KEY, BAGGAGE_META_KEY] as const;

const METHOD_ANNOTATIONS: Readonly<Record<string, McpToolAnnotations>> = {
  GET: { readOnlyHint: true },
  HEAD: { readOnlyHint: true },
  QUERY: { readOnlyHint: true },
  PUT: { idempotentHint: true },
  DELETE: { idempotentHint: true },
};

export type McpDispatch = (request: Request) => Response | Promise<Response>;

export interface McpRouteInfo {
  readonly method: string;
  readonly path: string;
  readonly definition: RouteDefinition;
  readonly mcp: McpToolMeta;
  readonly openApi: OpenApiFallbackMeta;
}

export type McpFilter = (route: McpRouteInfo) => boolean;

export type McpHeadersOption =
  | HeadersInit
  | ((ctx: ServerContext) => HeadersInit | undefined | Promise<HeadersInit | undefined>);

export interface McpRegistrarOptions {
  /** Dispatches constructed Fetch requests into Trelon (e.g. `(req) => app.fetch(req)`). */
  readonly dispatch: McpDispatch;
  /** Base path the Trelon app is mounted under (e.g. `"/api"`). */
  readonly basePath?: string | undefined;
  /** Return `false` to skip registering a route as an MCP tool. */
  readonly filter?: McpFilter | undefined;
  /** Extra headers attached to every dispatched route request (static or per-call). */
  readonly headers?: McpHeadersOption | undefined;
  /** Incoming MCP HTTP headers forwarded to dispatched routes. Defaults to auth, cookie, accept-language. */
  readonly forwardHeaders?: readonly string[] | undefined;
}

export interface McpRegistered {
  readonly tools: Record<string, RegisteredTool>;
}

interface RoutePattern {
  readonly canonicalPath: string;
  readonly methodKey: string;
  readonly methods: readonly string[];
  readonly segments: readonly string[];
  readonly trailingOptional: number;
  readonly hasWildcard: boolean;
  readonly staticCount: number;
  readonly order: number;
}

interface CompiledTool {
  readonly name: string;
  readonly method: string;
  readonly pattern: RoutePattern;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly inputPlan: ToolInputPlan;
  readonly outputSchema?: JsonSchemaObject | undefined;
  readonly annotations?: McpToolAnnotations | undefined;
  readonly icons?: McpToolMeta["icons"] | undefined;
  readonly _meta?: Record<string, unknown> | undefined;
  readonly pathParams: readonly PathParamSlot[];
}

function expandMethods(methodKey: string, routeDef: RouteDefinition): string[] {
  const upper = methodKey.toUpperCase();
  if (upper === "ANY") {
    const methods =
      routeDef.methods && routeDef.methods.length > 0 ? routeDef.methods : DEFAULT_HTTP_METHODS;
    return methods.map((m) => m.toUpperCase());
  }
  if (upper === "ALL") {
    return ["POST"];
  }
  return [upper];
}

function sanitizeToolName(raw: string): string {
  return raw
    .replaceAll(/[^A-Za-z0-9_.-]/g, "_")
    .replaceAll(/_+/g, "_")
    .replaceAll(/_\./g, "_")
    .replaceAll(/\._/g, "_")
    .replaceAll(/^[_.]+|[_.]+$/g, "");
}

function compileRoutePattern(
  basePath: string,
  canonicalPath: string,
  methodKey: string,
  routeDef: RouteDefinition,
  order: number,
): RoutePattern {
  const segments = joinRoutePath(basePath, canonicalPath).split("/").filter(Boolean);
  let trailingOptional = 0;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i];
    if (!seg || !(seg.startsWith(":") && seg.endsWith("?"))) break;
    trailingOptional += 1;
  }
  const hasWildcard = segments.includes("*");
  const staticCount = segments.filter((seg) => seg !== "*" && !seg.startsWith(":")).length;
  return {
    canonicalPath,
    methodKey,
    methods: expandMethods(methodKey, routeDef),
    segments,
    trailingOptional,
    hasWildcard,
    staticCount,
    order,
  };
}

function matchesRoutePattern(parts: readonly string[], pattern: RoutePattern): boolean {
  const { segments, trailingOptional } = pattern;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg) return false;
    if (seg === "*") return true;
    const part = parts[i];
    if (part === undefined) {
      return i >= segments.length - trailingOptional;
    }
    if (!seg.startsWith(":") && seg !== part) return false;
  }

  return parts.length === segments.length;
}

function isMoreSpecific(candidate: RoutePattern, target: RoutePattern): boolean {
  if (candidate.hasWildcard !== target.hasWildcard) return !candidate.hasWildcard;
  if (candidate.staticCount !== target.staticCount) {
    return candidate.staticCount > target.staticCount;
  }
  return candidate.trailingOptional < target.trailingOptional;
}

function patternMatchesMethod(pattern: RoutePattern, method: string): boolean {
  return pattern.methodKey.toUpperCase() === "ALL" || pattern.methods.includes(method);
}

function deriveToolName(
  method: string,
  canonicalPath: string,
  suffix: string,
  mcpMeta: McpToolMeta,
  openApiMeta: OpenApiFallbackMeta,
): string {
  const explicit = mcpMeta.name ?? openApiMeta.operationId;
  if (explicit) return sanitizeToolName(`${explicit}${suffix}`);

  const pathPart = canonicalPath
    .split("/")
    .filter(Boolean)
    .map((seg) => {
      if (seg === "*") return "wildcard";
      if (seg.startsWith(":")) return seg.endsWith("?") ? seg.slice(1, -1) : seg.slice(1);
      return seg;
    })
    .join("_");

  const base = pathPart ? `${method.toLowerCase()}_${pathPart}` : `${method.toLowerCase()}_root`;
  return sanitizeToolName(base);
}

function mergeAnnotations(method: string, mcpMeta: McpToolMeta): McpToolAnnotations | undefined {
  if ("annotations" in mcpMeta && mcpMeta.annotations === undefined) return undefined;
  const inferred = METHOD_ANNOTATIONS[method];
  if (!inferred && !mcpMeta.annotations) return undefined;
  return { ...inferred, ...mcpMeta.annotations };
}

function encodePathSegment(segment: string, paramName: string): string {
  if (segment === "." || segment === "..") {
    throw new Error(
      `Invalid path parameter "${paramName}": path traversal segments are not allowed.`,
    );
  }
  return encodeURIComponent(segment);
}

function buildUrlPath(
  basePath: string,
  canonicalPath: string,
  pathParams: readonly PathParamSlot[],
  paramValues: Record<string, unknown>,
): string {
  let slotIdx = 0;
  const segments: string[] = [];

  for (const seg of canonicalPath.split("/").filter(Boolean)) {
    if (seg === "*" || seg.startsWith(":")) {
      const slot = pathParams[slotIdx++];
      const raw = slot ? paramValues[slot.key] : undefined;
      if (raw === undefined || raw === null) {
        if (slot?.optional) continue;
        throw new Error(`Missing required path parameter "${slot?.key ?? seg}".`);
      }
      const str = String(raw);
      const paramName = slot?.key ?? seg;
      segments.push(
        slot?.isWildcard
          ? str
              .split("/")
              .map((part) => encodePathSegment(part, paramName))
              .join("/")
          : encodePathSegment(str, paramName),
      );
    } else {
      segments.push(seg);
    }
  }

  return joinRoutePath(basePath, segments.length === 0 ? "/" : `/${segments.join("/")}`);
}

function appendQueryParams(search: URLSearchParams, queryValues: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(queryValues)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) search.append(key, String(item));
      }
      continue;
    }
    search.append(key, typeof value === "object" ? JSON.stringify(value) : String(value));
  }
}

function splitToolArgs(
  args: unknown,
  inputPlan: ToolInputPlan,
): { params: Record<string, unknown>; query: Record<string, unknown>; body: unknown } {
  if (!isPlainObject(args)) {
    return { params: {}, query: {}, body: inputPlan.hasBody ? args : undefined };
  }

  if (inputPlan.mode === "faceted") {
    return {
      params: isPlainObject(args.params) ? args.params : {},
      query: isPlainObject(args.query) ? args.query : {},
      body: args.body,
    };
  }

  const params: Record<string, unknown> = {};
  const query: Record<string, unknown> = {};
  const bodyObj: Record<string, unknown> = {};
  let hasBodyEntries = false;

  for (const [key, value] of Object.entries(args)) {
    if (inputPlan.paramKeys.has(key)) {
      params[key] = value;
    } else if (inputPlan.queryKeys.has(key)) {
      query[key] = value;
    } else if (inputPlan.wrappedBodyKey && key === inputPlan.wrappedBodyKey) {
      return { params, query, body: value };
    } else if (inputPlan.bodyKeys.has(key) || inputPlan.hasBody) {
      bodyObj[key] = value;
      hasBodyEntries = true;
    }
  }

  return { params, query, body: hasBodyEntries ? bodyObj : undefined };
}

function encodeBody(
  body: unknown,
  bodyMode: string | undefined,
  headers: Headers,
): BodyInit | undefined {
  if (body === undefined) return undefined;

  switch (bodyMode) {
    case "text":
      if (!headers.has("content-type")) headers.set("content-type", "text/plain; charset=utf-8");
      return typeof body === "string" ? body : String(body);

    case "urlencoded": {
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/x-www-form-urlencoded");
      }
      const params = new URLSearchParams();
      if (isPlainObject(body)) appendQueryParams(params, body);
      return params;
    }

    case "form": {
      const form = new FormData();
      if (isPlainObject(body)) {
        for (const [key, value] of Object.entries(body)) {
          if (value === undefined || value === null) continue;
          if (value instanceof Blob) form.append(key, value);
          else form.append(key, String(value));
        }
      }
      return form;
    }

    case "raw":
      if (body instanceof Uint8Array || body instanceof ArrayBuffer || typeof body === "string") {
        return body as BodyInit;
      }
      return JSON.stringify(body);

    default:
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
      return JSON.stringify(body);
  }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractOrigin(ctx: ServerContext): string {
  const reqUrl = ctx.http?.req?.url;
  if (!reqUrl) return "http://localhost";
  return new URL(reqUrl).origin;
}

function toErrorResult(text: string): CallToolResult {
  return {
    content: [{ type: "text", text }],
    isError: true,
  };
}

async function toCallToolResult(response: Response): Promise<CallToolResult> {
  const contentType =
    response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const isJson = contentType === "application/json" || contentType.endsWith("+json");

  if (response.status >= 400) {
    const text = await response.text();
    return toErrorResult(text || `HTTP ${response.status}`);
  }

  if (NO_CONTENT_STATUSES.has(response.status)) {
    return { content: [] };
  }

  if (isJson) {
    const text = await response.text();
    if (!text) return { content: [] };
    const parsed = JSON.parse(text) as unknown;
    return isPlainObject(parsed)
      ? { content: [{ type: "text", text }], structuredContent: parsed }
      : { content: [{ type: "text", text }] };
  }

  if (contentType.startsWith("text/")) {
    return { content: [{ type: "text", text: await response.text() }] };
  }

  if (contentType.startsWith("image/")) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      content: [{ type: "image", data: encodeBase64(bytes), mimeType: contentType }],
    };
  }

  if (contentType.startsWith("audio/")) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      content: [{ type: "audio", data: encodeBase64(bytes), mimeType: contentType }],
    };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) return { content: [] };

  return {
    content: [
      {
        type: "resource",
        resource: {
          uri: "file:///response",
          mimeType: contentType || "application/octet-stream",
          blob: encodeBase64(bytes),
        },
      },
    ],
  };
}

/**
 * Exposes every eligible route in a Trelon `RouteManifest` as an MCP tool on an `McpServer`.
 * Tool metadata derives from `mcp.tool(...)`, falling back to `@trelon/openapi` metadata and
 * the route's HTTP method/path. Calls dispatch through Trelon's full request pipeline.
 */
export class McpRegistrar {
  private readonly manifest: RouteManifest;
  private readonly dispatch: McpDispatch;
  private readonly basePath: string;
  private readonly filter?: McpFilter | undefined;
  private readonly headersOption?: McpHeadersOption | undefined;
  private readonly forwardHeaders: readonly string[];
  private compiled?: CompiledTool[] | undefined;
  private routePatterns: RoutePattern[] = [];

  constructor(manifest: RouteManifest, options: McpRegistrarOptions) {
    this.manifest = manifest;
    this.dispatch = options.dispatch;
    this.basePath = normalizeBasePath(options.basePath);
    this.filter = options.filter;
    this.headersOption = options.headers;
    this.forwardHeaders = options.forwardHeaders ?? DEFAULT_FORWARD_HEADERS;
  }

  /** Registers every compiled tool on `server` and returns them keyed by tool name. */
  async register(server: McpServer): Promise<McpRegistered> {
    const tools = await this.resolveTools();
    const registered: Record<string, RegisteredTool> = {};

    for (const tool of tools) {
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
        (args, ctx) => this.invokeTool(tool, args, ctx),
      );
    }

    return { tools: registered };
  }

  private async resolveTools(): Promise<CompiledTool[]> {
    if (this.compiled) return this.compiled;
    const tools = await this.compileTools();
    this.compiled ??= tools;
    return this.compiled;
  }

  private async compileTools(): Promise<CompiledTool[]> {
    const allPatterns: RoutePattern[] = [];
    const entries: Array<{
      routeDef: RouteDefinition;
      pattern: RoutePattern;
      mcpMeta: McpToolMeta;
      openApiMeta: OpenApiFallbackMeta;
      pathParams: PathParamSlot[];
      chain: ReturnType<typeof collectRouteChain>;
    }> = [];

    let order = 0;
    for (const [canonicalPath, methodsMap] of Object.entries(this.manifest.routes)) {
      for (const [methodKey, routeDef] of Object.entries(methodsMap)) {
        const pattern = compileRoutePattern(
          this.basePath,
          canonicalPath,
          methodKey,
          routeDef,
          order++,
        );
        // Track every route (including hidden/excluded ones) so tool calls cannot collide into them.
        allPatterns.push(pattern);

        const layoutIds = this.manifest.routeLayouts?.[canonicalPath]?.[methodKey] ?? [];
        const chain = collectRouteChain(this.manifest, routeDef, layoutIds);
        const mcpMeta = collectChainMcpMeta(chain);
        const openApiMeta = collectChainOpenApiMeta(chain);

        if (mcpMeta.hide) continue;
        // Skip catch-all `.all.ts` routes unless explicitly opted in via `mcp.tool(...)`.
        if (methodKey.toUpperCase() === "ALL" && !routeDef.metadata?.[MCP_META_KEY]) continue;

        entries.push({
          routeDef,
          pattern,
          mcpMeta,
          openApiMeta,
          pathParams: extractPathParams(canonicalPath),
          chain,
        });
      }
    }
    this.routePatterns = allPatterns;

    const compiledGroups = await Promise.all(
      entries.map(async (entry) => {
        const [inputPlan, outputSchema] = await Promise.all([
          resolveToolInputPlan(entry.chain, entry.pathParams),
          resolveToolOutputSchema(entry.routeDef),
        ]);
        return { entry, inputPlan, outputSchema };
      }),
    );

    const tools: CompiledTool[] = [];
    const seen = new Map<string, CompiledTool>();

    for (const {
      entry: { routeDef, pattern, mcpMeta, openApiMeta, pathParams },
      inputPlan,
      outputSchema,
    } of compiledGroups) {
      const { canonicalPath, methods } = pattern;
      for (const method of methods) {
        if (
          this.filter &&
          !this.filter({
            method,
            path: canonicalPath,
            definition: routeDef,
            mcp: mcpMeta,
            openApi: openApiMeta,
          })
        ) {
          continue;
        }

        const suffix = methods.length > 1 ? `_${method.toLowerCase()}` : "";
        const name = deriveToolName(method, canonicalPath, suffix, mcpMeta, openApiMeta);
        if (!name) {
          throw new TypeError(
            `[trelon/mcp] Route "${method} ${canonicalPath}" resolved to an empty tool name. Set one with mcp.tool({ name }).`,
          );
        }

        const existing = seen.get(name);
        if (existing) {
          throw new TypeError(
            `[trelon/mcp] Routes "${existing.method} ${existing.pattern.canonicalPath}" and "${method} ${canonicalPath}" share the tool name "${name}". Set a unique one with mcp.tool({ name }), or exclude one with the filter option.`,
          );
        }

        const compiled: CompiledTool = {
          name,
          method,
          pattern,
          title: mcpMeta.title ?? openApiMeta.summary,
          description: mcpMeta.description ?? openApiMeta.description ?? openApiMeta.summary,
          inputPlan,
          outputSchema,
          annotations: mergeAnnotations(method, mcpMeta),
          icons: mcpMeta.icons,
          _meta: mcpMeta._meta,
          pathParams,
        };
        seen.set(name, compiled);
        tools.push(compiled);
      }
    }

    return tools;
  }

  private async buildHeaders(ctx: ServerContext): Promise<Headers> {
    const headers = new Headers();
    const incoming = ctx.http?.req?.headers;

    if (incoming) {
      for (const name of this.forwardHeaders) {
        const value = incoming.get(name);
        if (value !== null) headers.set(name, value);
      }
    }

    const meta = ctx.mcpReq._meta;
    for (const key of TRACE_META_KEYS) {
      const value = meta?.[key];
      if (typeof value === "string") headers.set(key, value);
    }

    if (this.headersOption) {
      const extra =
        typeof this.headersOption === "function"
          ? await this.headersOption(ctx)
          : this.headersOption;
      if (extra) {
        for (const [key, value] of new Headers(extra).entries()) {
          headers.set(key, value);
        }
      }
    }

    return headers;
  }

  private findCollidingRoute(pathname: string, tool: CompiledTool): RoutePattern | undefined {
    const parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
    for (const pattern of this.routePatterns) {
      if (
        pattern.canonicalPath === tool.pattern.canonicalPath &&
        pattern.methodKey === tool.pattern.methodKey
      ) {
        continue;
      }
      if (!patternMatchesMethod(pattern, tool.method)) continue;
      if (!matchesRoutePattern(parts, pattern)) continue;
      if (pattern.order < tool.pattern.order || isMoreSpecific(pattern, tool.pattern)) {
        return pattern;
      }
    }
    return undefined;
  }

  private async invokeTool(
    tool: CompiledTool,
    args: unknown,
    ctx: ServerContext,
  ): Promise<CallToolResult> {
    try {
      const { params, query, body } = splitToolArgs(args, tool.inputPlan);
      const pathname = buildUrlPath(
        this.basePath,
        tool.pattern.canonicalPath,
        tool.pathParams,
        params,
      );
      const colliding = this.findCollidingRoute(pathname, tool);
      if (colliding) {
        return toErrorResult(
          `Path "${pathname}" collides with route "${colliding.methodKey} ${colliding.canonicalPath}" and cannot be invoked through tool "${tool.name}".`,
        );
      }
      const url = new URL(pathname, extractOrigin(ctx));
      appendQueryParams(url.searchParams, query);

      const headers = await this.buildHeaders(ctx);
      const canHaveBody = tool.method !== "GET" && tool.method !== "HEAD";
      const encodedBody = canHaveBody
        ? encodeBody(body, tool.inputPlan.bodyMode, headers)
        : undefined;

      const request = new Request(url.toString(), {
        method: tool.method,
        headers,
        ...(encodedBody !== undefined ? { body: encodedBody } : {}),
        signal: ctx.mcpReq.signal,
      });

      const response = await this.dispatch(request);
      return await toCallToolResult(response);
    } catch (error) {
      return toErrorResult(error instanceof Error ? error.message : String(error));
    }
  }
}
