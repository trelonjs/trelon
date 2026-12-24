import type { RouteDefinition } from "@trelon/router";
import {
  DEFAULT_HTTP_METHODS,
  expandRouteMethods,
  extractRouteParamSlots,
  joinRoutePath,
  normalizeBasePath,
  parseRouteSegments,
  trailingOptionalCount,
  type RouteParamSlot,
} from "@trelon/utils";
import type { OpenAPIV3_1 } from "openapi-types";

export interface ExpandedPath {
  readonly openApiPath: string;
  readonly params: readonly RouteParamSlot[];
}

const METHOD_ORDER = ["get", "post", "put", "patch", "delete", "options", "head", "trace"];

export function resolveEffectiveBasePath(
  rawBasePath: string | undefined,
  servers: readonly OpenAPIV3_1.ServerObject[] | undefined,
): string {
  const basePath = normalizeBasePath(rawBasePath);
  if (!basePath || !servers || servers.length === 0) return basePath;

  const allServersIncludeBase = servers.every((server) => {
    try {
      const pathname = normalizeBasePath(new URL(server.url, "http://localhost").pathname);
      return pathname === basePath || pathname.endsWith(basePath);
    } catch {
      return false;
    }
  });

  return allServersIncludeBase ? "" : basePath;
}

export function expandOpenApiPaths(basePath: string, canonicalPath: string): ExpandedPath[] {
  const segments = parseRouteSegments(canonicalPath);
  const trailingOptional = trailingOptionalCount(segments);
  const mandatory = segments.slice(0, segments.length - trailingOptional);
  const trailing = segments.slice(segments.length - trailingOptional);
  const variants: ExpandedPath[] = [];

  for (let count = 0; count <= trailing.length; count += 1) {
    const included = [...mandatory, ...trailing.slice(0, count)];
    const parts = included.map((segment) => {
      if (segment.kind === "literal") return segment.value;
      if (segment.kind === "wildcard") return "{wildcard}";
      return `{${segment.name}}`;
    });
    const routePath = parts.length === 0 ? "/" : `/${parts.join("/")}`;
    variants.push({
      openApiPath: joinRoutePath(basePath, routePath),
      params: extractRouteParamSlots(included),
    });
  }

  return variants;
}

export function buildParameters(
  pathParams: readonly RouteParamSlot[],
  paramProps: Record<string, OpenAPIV3_1.SchemaObject>,
  queryProps: Record<string, OpenAPIV3_1.SchemaObject>,
  queryRequired: ReadonlySet<string>,
): OpenAPIV3_1.ParameterObject[] {
  const parameters: OpenAPIV3_1.ParameterObject[] = [];

  for (const param of pathParams) {
    const schema = paramProps[param.sourceName] ?? paramProps[param.name] ?? { type: "string" };
    parameters.push({
      name: param.name,
      in: "path",
      required: true,
      schema: schema as NonNullable<OpenAPIV3_1.ParameterObject["schema"]>,
    });
  }

  for (const [name, schema] of Object.entries(queryProps)) {
    parameters.push({
      name,
      in: "query",
      required: queryRequired.has(name),
      schema: schema as NonNullable<OpenAPIV3_1.ParameterObject["schema"]>,
    });
  }

  return parameters;
}

export function expandHttpMethods(methodKey: string, routeDef: RouteDefinition): string[] {
  return expandRouteMethods(methodKey, routeDef.methods, DEFAULT_HTTP_METHODS).map((method) =>
    method.toLowerCase(),
  );
}

export function sortRecord<T>(record: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) {
    out[key] = record[key]!;
  }
  return out;
}

export function sortPaths(paths: OpenAPIV3_1.PathsObject): OpenAPIV3_1.PathsObject {
  const sorted: OpenAPIV3_1.PathsObject = {};
  for (const pathKey of Object.keys(paths).sort()) {
    const pathItem = paths[pathKey] as Record<string, unknown>;
    const sortedItem: Record<string, unknown> = {};
    const keys = Object.keys(pathItem).sort((a, b) => {
      const ai = METHOD_ORDER.indexOf(a);
      const bi = METHOD_ORDER.indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.localeCompare(b);
    });
    for (const k of keys) sortedItem[k] = pathItem[k];
    sorted[pathKey] = sortedItem as OpenAPIV3_1.PathItemObject;
  }
  return sorted;
}
