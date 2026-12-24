import { OPENAPI_META_KEY, readChainMetaEntries, type MetaHolder } from "@trelon/utils";

import { MCP_META_KEY } from "./constants.js";

export { MCP_META_KEY };

export interface McpToolAnnotations {
  readonly title?: string | undefined;
  readonly readOnlyHint?: boolean | undefined;
  readonly destructiveHint?: boolean | undefined;
  readonly idempotentHint?: boolean | undefined;
  readonly openWorldHint?: boolean | undefined;
}

export interface McpToolIcon {
  readonly src: string;
  readonly mimeType?: string | undefined;
  readonly sizes?: string[] | undefined;
  readonly theme?: "light" | "dark" | undefined;
}

export interface McpToolMeta {
  readonly name?: string | undefined;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly annotations?: McpToolAnnotations | undefined;
  readonly icons?: readonly McpToolIcon[] | undefined;
  readonly _meta?: Record<string, unknown> | undefined;
  readonly hide?: boolean | undefined;
}

export interface OpenApiFallbackMeta {
  readonly summary?: string | undefined;
  readonly description?: string | undefined;
  readonly operationId?: string | undefined;
  readonly deprecated?: boolean | undefined;
  readonly hide?: boolean | undefined;
}

export type McpMetaRecord = Record<typeof MCP_META_KEY, McpToolMeta[]>;

export interface McpMetaHelper {
  tool(meta?: McpToolMeta): McpMetaRecord;
  hide(): McpMetaRecord;
}

function createMeta(meta: McpToolMeta): McpMetaRecord {
  return { [MCP_META_KEY]: [meta] };
}

export const mcp: McpMetaHelper = {
  tool: (meta = {}) => createMeta(meta),
  hide: () => createMeta({ hide: true }),
};

export function mergeMcpToolMeta(entries: readonly McpToolMeta[]): McpToolMeta {
  const merged: { -readonly [K in keyof McpToolMeta]: McpToolMeta[K] } = {};

  for (const entry of entries) {
    if (entry.name !== undefined) merged.name = entry.name;
    if (entry.title !== undefined) merged.title = entry.title;
    if (entry.description !== undefined) merged.description = entry.description;
    if (entry.icons !== undefined) merged.icons = entry.icons;
    if (entry._meta !== undefined) merged._meta = entry._meta;
    if (entry.hide !== undefined) merged.hide = entry.hide;

    // A present `annotations` key merges hints; `undefined` resets them.
    if ("annotations" in entry) {
      merged.annotations =
        entry.annotations === undefined
          ? undefined
          : { ...merged.annotations, ...entry.annotations };
    }
  }

  return merged;
}

export function getMcpToolMeta(holder: MetaHolder): McpToolMeta | undefined {
  const entries = readChainMetaEntries<McpToolMeta>([holder], MCP_META_KEY);
  return entries.length > 0 ? mergeMcpToolMeta(entries) : undefined;
}

export function collectChainMcpMeta(holders: readonly MetaHolder[]): McpToolMeta | undefined {
  const entries = readChainMetaEntries<McpToolMeta>(holders, MCP_META_KEY);
  return entries.length > 0 ? mergeMcpToolMeta(entries) : undefined;
}

export function collectChainOpenApiMeta(holders: readonly MetaHolder[]): OpenApiFallbackMeta {
  const merged: { -readonly [K in keyof OpenApiFallbackMeta]: OpenApiFallbackMeta[K] } = {};

  for (const entry of readChainMetaEntries<OpenApiFallbackMeta>(holders, OPENAPI_META_KEY)) {
    if (entry.summary !== undefined) merged.summary = entry.summary;
    if (entry.description !== undefined) merged.description = entry.description;
    if (entry.operationId !== undefined) merged.operationId = entry.operationId;
    if (entry.deprecated !== undefined) merged.deprecated = entry.deprecated;
    if (entry.hide !== undefined) merged.hide = entry.hide;
  }

  return merged;
}
