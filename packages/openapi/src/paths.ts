import type { RouteManifestEntry } from "@trelon/router/server";
import { DEFAULT_HTTP_METHODS, joinRoutePath, normalizeBasePath } from "@trelon/utils";
import type { OpenAPIV3_1 } from "openapi-types";

export interface PathParamRef {
  readonly name: string;
  readonly sourceName: string;
}

export interface ExpandedPath {
  readonly openApiPath: string;
  readonly params: readonly PathParamRef[];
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
  const segments = canonicalPath.split("/").filter(Boolean);

  let trailingOptional = 0;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index]!;
    if (!(segment.startsWith(":") && segment.endsWith("?"))) break;
    trailingOptional += 1;
  }

  const mandatory = segments.slice(0, segments.length - trailingOptional);
  const trailing = segments.slice(segments.length - trailingOptional);
  const variants: Array<{ parts: string[]; params: PathParamRef[] }> = [];

  for (let included = 0; included <= trailing.length; included += 1) {
    const parts: string[] = [];
    const params: PathParamRef[] = [];

    for (const seg of [...mandatory, ...trailing.slice(0, included)]) {
      if (seg === "*") {
        parts.push("{wildcard}");
        params.push({ name: "wildcard", sourceName: "*" });
      } else if (seg.startsWith(":") && seg.endsWith("?")) {
        const name = seg.slice(1, -1);
        parts.push(`{${name}}`);
        params.push({ name, sourceName: name });
      } else if (seg.startsWith(":")) {
        const name = seg.slice(1);
        parts.push(`{${name}}`);
        params.push({ name, sourceName: name });
      } else {
        parts.push(seg);
      }
    }

    variants.push({ parts, params });
  }

  return variants.map((v) => {
    const routePath = v.parts.length === 0 ? "/" : `/${v.parts.join("/")}`;
    return {
      openApiPath: joinRoutePath(basePath, routePath),
      params: v.params,
    };
  });
}

export function buildParameters(
  pathParams: readonly PathParamRef[],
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

export function expandHttpMethods(
  methodKey: string,
  routeDef: RouteManifestEntry["route"],
): string[] {
  if (methodKey === "ANY") {
    const methods =
      routeDef.methods && routeDef.methods.length > 0 ? routeDef.methods : DEFAULT_HTTP_METHODS;
    return methods.map((m) => m.toLowerCase());
  }
  if (methodKey === "ALL") {
    return DEFAULT_HTTP_METHODS.map((m) => m.toLowerCase());
  }
  return [methodKey.toLowerCase()];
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
