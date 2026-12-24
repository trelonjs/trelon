import type { RouteDefinition } from "@trelon/router";
import type { RouteManifest } from "@trelon/router/server";
import {
  collectRouteChain,
  expandRouteMethods,
  extractRouteParamSlots,
  joinRoutePath,
  parseRouteSegments,
  trailingOptionalCount,
  type RouteParamSlot,
  type RouteSegment,
} from "@trelon/utils";

import { MCP_META_KEY } from "./constants.js";
import {
  collectChainMcpMeta,
  collectChainOpenApiMeta,
  type McpToolAnnotations,
  type McpToolMeta,
  type OpenApiFallbackMeta,
} from "./meta.js";
import {
  resolveToolInputPlan,
  resolveToolOutputSchema,
  type ChainHolder,
  type JsonSchemaObject,
  type ToolInputPlan,
} from "./schema.js";

const METHOD_ANNOTATIONS: Readonly<Record<string, McpToolAnnotations>> = {
  GET: { readOnlyHint: true },
  HEAD: { readOnlyHint: true },
  QUERY: { readOnlyHint: true },
  PUT: { idempotentHint: true },
  DELETE: { idempotentHint: true },
};

export interface McpRouteInfo {
  readonly method: string;
  readonly path: string;
  readonly definition: RouteDefinition;
  readonly mcp: McpToolMeta;
  readonly openApi: OpenApiFallbackMeta;
}

export type McpFilter = (route: McpRouteInfo) => boolean;

export interface RoutePattern {
  readonly canonicalPath: string;
  readonly methodKey: string;
  readonly methods: readonly string[];
  readonly segments: readonly RouteSegment[];
  readonly trailingOptional: number;
  readonly order: number;
}

export interface CompiledTool {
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
  readonly pathParams: readonly RouteParamSlot[];
}

export interface CompiledManifest {
  readonly tools: readonly CompiledTool[];
  readonly routePatterns: readonly RoutePattern[];
}

export interface CompileManifestOptions {
  readonly basePath: string;
  readonly filter?: McpFilter | undefined;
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
  const segments = parseRouteSegments(joinRoutePath(basePath, canonicalPath));
  return {
    canonicalPath,
    methodKey,
    methods: expandRouteMethods(methodKey, routeDef.methods, ["POST"]),
    segments,
    trailingOptional: trailingOptionalCount(segments),
    order,
  };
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

  const pathPart = parseRouteSegments(canonicalPath)
    .map((segment) => {
      if (segment.kind === "wildcard") return "wildcard";
      if (segment.kind === "param") return segment.name;
      return segment.value;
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

export async function compileManifest(
  manifest: RouteManifest,
  options: CompileManifestOptions,
): Promise<CompiledManifest> {
  const allPatterns: RoutePattern[] = [];
  const entries: Array<{
    routeDef: RouteDefinition;
    pattern: RoutePattern;
    mcpMeta: McpToolMeta;
    openApiMeta: OpenApiFallbackMeta;
    pathParams: RouteParamSlot[];
    chain: ChainHolder[];
  }> = [];

  let order = 0;
  for (const [canonicalPath, methodsMap] of Object.entries(manifest.routes)) {
    for (const [methodKey, routeDef] of Object.entries(methodsMap)) {
      const pattern = compileRoutePattern(
        options.basePath,
        canonicalPath,
        methodKey,
        routeDef,
        order++,
      );
      allPatterns.push(pattern);

      const layoutIds = manifest.routeLayouts?.[canonicalPath]?.[methodKey] ?? [];
      const chain = collectRouteChain<ChainHolder>(manifest.layouts, routeDef, layoutIds);
      const mcpMeta = collectChainMcpMeta(chain);
      const openApiMeta = collectChainOpenApiMeta(chain);

      if (!mcpMeta || mcpMeta.hide) continue;
      if (methodKey.toUpperCase() === "ALL" && !routeDef.metadata?.[MCP_META_KEY]) continue;

      entries.push({
        routeDef,
        pattern,
        mcpMeta,
        openApiMeta,
        pathParams: extractRouteParamSlots(parseRouteSegments(canonicalPath)),
        chain,
      });
    }
  }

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
        options.filter &&
        !options.filter({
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

  return { tools, routePatterns: allPatterns };
}
