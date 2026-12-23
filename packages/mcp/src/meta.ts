import { MCP_META_KEY, OPENAPI_META_KEY } from "./constants.js";

export { MCP_META_KEY };

/** Structural match for `@modelcontextprotocol/server`'s `ToolAnnotations`. */
export interface McpToolAnnotations {
  readonly title?: string | undefined;
  readonly readOnlyHint?: boolean | undefined;
  readonly destructiveHint?: boolean | undefined;
  readonly idempotentHint?: boolean | undefined;
  readonly openWorldHint?: boolean | undefined;
}

/** Structural match for `@modelcontextprotocol/server`'s `Icon`. */
export interface McpToolIcon {
  readonly src: string;
  readonly mimeType?: string | undefined;
  readonly sizes?: string[] | undefined;
  readonly theme?: "light" | "dark" | undefined;
}

/**
 * MCP tool options attached via `.meta(mcp.tool({ ... }))` on middlewares, layouts, or routes.
 * Fields left undefined fall back to the route's OpenAPI metadata when present.
 */
export interface McpToolMeta {
  /** Unique tool name on the MCP server. Defaults to OpenAPI `operationId`, else method + path. */
  readonly name?: string | undefined;
  /** Human-readable tool title shown in client UIs. Defaults to OpenAPI `summary`. */
  readonly title?: string | undefined;
  /** Description read by models to decide when to call the tool. Defaults to OpenAPI description/summary. */
  readonly description?: string | undefined;
  /** Behavior hints merged per-hint over HTTP method defaults. Pass `undefined` to reset. */
  readonly annotations?: McpToolAnnotations | undefined;
  /** Icons representing the tool in client UIs. */
  readonly icons?: readonly McpToolIcon[] | undefined;
  /** Arbitrary metadata attached to the tool definition. */
  readonly _meta?: Record<string, unknown> | undefined;
  /** Omits this route (or every route in a layout) from the MCP server. */
  readonly hide?: boolean | undefined;
}

/** Subset of `@trelon/openapi` metadata consumed as defaults when MCP metadata is omitted. */
export interface OpenApiFallbackMeta {
  readonly summary?: string | undefined;
  readonly description?: string | undefined;
  readonly operationId?: string | undefined;
  readonly deprecated?: boolean | undefined;
  readonly hide?: boolean | undefined;
}

export type McpMetaRecord = Record<typeof MCP_META_KEY, McpToolMeta[]>;

export interface McpMetaHelper {
  /** Opts a middleware, layout, or route into MCP exposure and attaches optional tool metadata. */
  tool(meta?: McpToolMeta): McpMetaRecord;
  /** Omits this route (or every route in a layout) from the MCP server. */
  hide(): McpMetaRecord;
}

function createMeta(meta: McpToolMeta): McpMetaRecord {
  return { [MCP_META_KEY]: [meta] };
}

export const mcp: McpMetaHelper = {
  tool: (meta = {}) => createMeta(meta),
  hide: () => createMeta({ hide: true }),
};

export interface MetaHolder {
  readonly metadata?: Record<string, unknown> | undefined;
}

/** Merges MCP tool metadata entries in order; `annotations` merges per-hint unless reset to `undefined`. */
export function mergeMcpToolMeta(entries: readonly McpToolMeta[]): McpToolMeta {
  const merged: { -readonly [K in keyof McpToolMeta]: McpToolMeta[K] } = {};

  for (const entry of entries) {
    if (entry.name !== undefined) merged.name = entry.name;
    if (entry.title !== undefined) merged.title = entry.title;
    if (entry.description !== undefined) merged.description = entry.description;
    if (entry.icons !== undefined) merged.icons = entry.icons;
    if (entry._meta !== undefined) merged._meta = entry._meta;
    if (entry.hide !== undefined) merged.hide = entry.hide;

    if ("annotations" in entry) {
      merged.annotations =
        entry.annotations === undefined
          ? undefined
          : { ...merged.annotations, ...entry.annotations };
    }
  }

  return merged;
}

function readMetaEntries<T>(holder: MetaHolder, key: string): T[] {
  const raw = holder.metadata?.[key];
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is T => Boolean(item) && typeof item === "object");
}

/** Reads and merges `mcp.tool(...)` metadata attached directly to a route, layout, or middleware. */
export function getMcpToolMeta(holder: MetaHolder): McpToolMeta | undefined {
  const entries = readMetaEntries<McpToolMeta>(holder, MCP_META_KEY);
  return entries.length > 0 ? mergeMcpToolMeta(entries) : undefined;
}

/** Extracts and merges all `mcp.tool(...)` entries across an outer-to-inner chain, or `undefined` when none exist. */
export function collectChainMcpMeta(holders: readonly MetaHolder[]): McpToolMeta | undefined {
  const entries: McpToolMeta[] = [];
  for (const holder of holders) {
    entries.push(...readMetaEntries<McpToolMeta>(holder, MCP_META_KEY));
  }
  return entries.length > 0 ? mergeMcpToolMeta(entries) : undefined;
}

/** Extracts relevant `@trelon/openapi` fallback fields across an outer-to-inner chain. */
export function collectChainOpenApiMeta(holders: readonly MetaHolder[]): OpenApiFallbackMeta {
  const merged: { -readonly [K in keyof OpenApiFallbackMeta]: OpenApiFallbackMeta[K] } = {};

  for (const holder of holders) {
    for (const entry of readMetaEntries<OpenApiFallbackMeta>(holder, OPENAPI_META_KEY)) {
      if (entry.summary !== undefined) merged.summary = entry.summary;
      if (entry.description !== undefined) merged.description = entry.description;
      if (entry.operationId !== undefined) merged.operationId = entry.operationId;
      if (entry.deprecated !== undefined) merged.deprecated = entry.deprecated;
      if (entry.hide !== undefined) merged.hide = entry.hide;
    }
  }

  return merged;
}
