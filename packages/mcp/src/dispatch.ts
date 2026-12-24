import {
  BAGGAGE_META_KEY,
  TRACEPARENT_META_KEY,
  TRACESTATE_META_KEY,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  isNoContentStatus,
  isPlainObject,
  joinRoutePath,
  parseRouteSegments,
  type RouteParamSlot,
} from "@trelon/utils";

import type { CompiledTool, RoutePattern } from "./compiler.js";
import { DEFAULT_FORWARD_HEADERS } from "./constants.js";
import type { ToolInputPlan } from "./schema.js";

const TRACE_META_KEYS = [TRACEPARENT_META_KEY, TRACESTATE_META_KEY, BAGGAGE_META_KEY] as const;

export type McpDispatch = (request: Request) => Response | Promise<Response>;

export type McpHeadersOption =
  | HeadersInit
  | ((ctx: ServerContext) => HeadersInit | undefined | Promise<HeadersInit | undefined>);

export interface ToolDispatcherOptions {
  readonly dispatch: McpDispatch;
  readonly basePath: string;
  readonly headers?: McpHeadersOption | undefined;
  readonly forwardHeaders?: readonly string[] | undefined;
  readonly routePatterns: readonly RoutePattern[];
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURI(segment);
  } catch {
    return segment.replace(/(?:%[0-9a-fA-F]{2})+/g, (match) => {
      try {
        return decodeURI(match);
      } catch {
        return match;
      }
    });
  }
}

function splitPathnameSegments(pathname: string): string[] {
  const raw = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  if (!raw) return [];
  return raw.split("/").map(decodePathSegment);
}

function matchesRoutePattern(parts: readonly string[], pattern: RoutePattern): boolean {
  const { segments, trailingOptional } = pattern;

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (!segment) return false;
    if (segment.kind === "wildcard") return true;
    const part = parts[i];
    if (part === undefined) {
      return i >= segments.length - trailingOptional;
    }
    if (segment.kind === "literal" && segment.value !== part) return false;
  }

  return parts.length === segments.length;
}

function patternMatchesMethod(pattern: RoutePattern, method: string): boolean {
  return pattern.methodKey.toUpperCase() === "ALL" || pattern.methods.includes(method);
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
  pathParams: readonly RouteParamSlot[],
  paramValues: Record<string, unknown>,
): string {
  let slotIdx = 0;
  const segments: string[] = [];

  for (const segment of parseRouteSegments(canonicalPath)) {
    if (segment.kind === "literal") {
      segments.push(segment.value);
      continue;
    }
    const slot = pathParams[slotIdx++];
    const raw = slot ? paramValues[slot.name] : undefined;
    if (raw === undefined || raw === null) {
      if (slot?.optional) continue;
      const paramName = slot?.name ?? (segment.kind === "wildcard" ? "wildcard" : segment.name);
      throw new Error(`Missing required path parameter "${paramName}".`);
    }
    const str = String(raw);
    const paramName = slot?.name ?? (segment.kind === "wildcard" ? "wildcard" : segment.name);
    if (slot?.wildcard && str.startsWith("/")) {
      throw new Error(`Invalid path parameter "${paramName}": a leading "/" is not allowed.`);
    }
    segments.push(
      slot?.wildcard
        ? str
            .split("/")
            .map((part) => encodePathSegment(part, paramName))
            .join("/")
        : encodePathSegment(str, paramName),
    );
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
  let wrappedBody: unknown;
  let hasWrappedBody = false;

  for (const [key, value] of Object.entries(args)) {
    if (inputPlan.paramKeys.has(key)) {
      params[key] = value;
    } else if (inputPlan.queryKeys.has(key)) {
      query[key] = value;
    } else if (inputPlan.wrappedBodyKey && key === inputPlan.wrappedBodyKey) {
      wrappedBody = value;
      hasWrappedBody = true;
    } else if (inputPlan.bodyKeys.has(key) || inputPlan.hasBody) {
      bodyObj[key] = value;
      hasBodyEntries = true;
    }
  }

  if (hasWrappedBody) return { params, query, body: wrappedBody };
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

  if (isNoContentStatus(response.status)) {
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

export class ToolDispatcher {
  private readonly dispatch: McpDispatch;
  private readonly basePath: string;
  private readonly headersOption?: McpHeadersOption | undefined;
  private readonly forwardHeaders: readonly string[];
  private readonly routePatterns: readonly RoutePattern[];

  constructor(options: ToolDispatcherOptions) {
    this.dispatch = options.dispatch;
    this.basePath = options.basePath;
    this.headersOption = options.headers;
    this.forwardHeaders = options.forwardHeaders ?? DEFAULT_FORWARD_HEADERS;
    this.routePatterns = options.routePatterns;
  }

  async invoke(tool: CompiledTool, args: unknown, ctx: ServerContext): Promise<CallToolResult> {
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

  private async buildHeaders(ctx: ServerContext): Promise<Headers> {
    const headers = new Headers();
    const incoming = ctx.http?.req?.headers;

    if (incoming) {
      for (const name of this.forwardHeaders) {
        // The MCP request content-type describes the tool call, not the upstream body.
        if (name.toLowerCase() === "content-type") continue;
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
    const parts = splitPathnameSegments(pathname);
    for (const pattern of this.routePatterns) {
      if (pattern.order >= tool.pattern.order) break;
      if (!patternMatchesMethod(pattern, tool.method)) continue;
      if (matchesRoutePattern(parts, pattern)) return pattern;
    }
    return undefined;
  }
}
