import type { TrelonDefinition } from "@trelon/router";
import type { RouteManifest, RouteManifestEntry } from "@trelon/router/server";
import type { OpenAPIV3_1 } from "openapi-types";
import type ts from "typescript";

import {
  DEFAULT_API_TITLE,
  DEFAULT_API_VERSION,
  OPENAPI_META_KEY,
} from "./constants.js";
import { collectChainMeta } from "./meta.js";
import {
  buildParameters,
  expandHttpMethods,
  expandOpenApiPaths,
  resolveEffectiveBasePath,
  sortPaths,
  sortRecord,
} from "./paths.js";
import { buildResponses } from "./responses.js";
import {
  bodyModeContent,
  collectRouteChain,
  createValidationErrorRefs,
  hasInputSchemas,
  resolveInputSchemas,
} from "./schemas.js";
import { createTsAnalyzer } from "./ts-analyzer.js";

export interface GenerateOpenApiOptions {
  readonly manifest: RouteManifest;
  readonly trelon?: TrelonDefinition<any> | undefined;
  readonly routesGenPath?: string | undefined;
  readonly cwd?: string | undefined;
  readonly tsconfigPath?: string | undefined;
  readonly previousProgram?: ts.Program | undefined;
  readonly info?: OpenAPIV3_1.InfoObject | undefined;
  readonly servers?: readonly OpenAPIV3_1.ServerObject[] | undefined;
  readonly securitySchemes?: Readonly<Record<string, OpenAPIV3_1.SecuritySchemeObject>> | undefined;
  readonly security?: readonly OpenAPIV3_1.SecurityRequirementObject[] | undefined;
}

export interface GenerateOpenApiResult {
  readonly document: OpenAPIV3_1.Document;
  readonly tsProgram?: ts.Program | undefined;
}

export async function generateOpenApi(
  options: GenerateOpenApiOptions,
): Promise<GenerateOpenApiResult> {
  const { manifest, trelon } = options;
  const effectiveBasePath = resolveEffectiveBasePath(trelon?.options?.basePath, options.servers);
  const hasOnError = Boolean(trelon?.options?.onError);

  const analyzer =
    options.routesGenPath && options.cwd
      ? createTsAnalyzer({
          routesGenPath: options.routesGenPath,
          cwd: options.cwd,
          tsconfigPath: options.tsconfigPath,
          previousProgram: options.previousProgram,
        })
      : undefined;

  const components: OpenAPIV3_1.ComponentsObject = {
    schemas: {},
    ...(options.securitySchemes ? { securitySchemes: { ...options.securitySchemes } } : {}),
  };
  const validationErrorRefs = createValidationErrorRefs();
  const paths: OpenAPIV3_1.PathsObject = {};

  const routeEntries: Array<{
    canonicalPath: string;
    methodKey: string;
    entry: RouteManifestEntry;
  }> = [];
  for (const [canonicalPath, methodsMap] of Object.entries(manifest.routes)) {
    for (const [methodKey, entry] of Object.entries(methodsMap)) {
      routeEntries.push({ canonicalPath, methodKey, entry });
    }
  }

  const builtOperations = await Promise.all(
    routeEntries.map(async ({ canonicalPath, methodKey, entry }) => {
      const routeDef = entry.route;
      const chain = collectRouteChain(manifest, entry);
      const meta = collectChainMeta(chain);
      if (meta.hide) return [];

      // .all.ts routes are omitted unless explicitly annotated with .meta(openapi(...))
      if (methodKey === "ALL" && !routeDef.metadata?.[OPENAPI_META_KEY]) return [];

      const inputs = await resolveInputSchemas(chain, components);
      const responses = await buildResponses({
        routeDef,
        layoutIds: entry.layouts ?? [],
        meta,
        canonicalPath,
        methodKey,
        hasInputs: hasInputSchemas(chain),
        hasOnError,
        analyzer,
        components,
        createValidationErrorRef: () => validationErrorRefs.create(),
      });

      const expandedPaths = expandOpenApiPaths(effectiveBasePath, canonicalPath);
      const httpMethods = expandHttpMethods(methodKey, routeDef).filter((method) => {
        if (method === "query") {
          console.warn(
            `[trelon/openapi] Skipping QUERY ${canonicalPath}: OpenAPI 3.1.0 does not support the QUERY method.`,
          );
          return false;
        }
        return true;
      });
      if (httpMethods.length === 0) return [];

      const multiOperation = httpMethods.length > 1 || expandedPaths.length > 1;
      const operations: Array<{
        path: string;
        method: string;
        operation: Record<string, unknown>;
        isExpandedOptional: boolean;
      }> = [];

      for (const [variantIndex, variant] of expandedPaths.entries()) {
        const isExpandedOptional =
          expandedPaths.length > 1 && variantIndex < expandedPaths.length - 1;
        const parameters = buildParameters(
          variant.params,
          inputs.paramProps,
          inputs.queryProps,
          inputs.queryRequired,
        );

        const baseOperation: Record<string, unknown> = {
          ...(meta.summary !== undefined ? { summary: meta.summary } : {}),
          ...(meta.description !== undefined ? { description: meta.description } : {}),
          ...(meta.tags && meta.tags.length > 0 ? { tags: [...meta.tags] } : {}),
          ...(meta.deprecated !== undefined ? { deprecated: meta.deprecated } : {}),
          ...(meta.externalDocs ? { externalDocs: meta.externalDocs } : {}),
          ...(meta.security ? { security: [...meta.security] } : {}),
          ...(meta.servers ? { servers: [...meta.servers] } : {}),
          ...(parameters.length > 0 ? { parameters } : {}),
          ...(inputs.bodyEntry
            ? {
                requestBody: {
                  required: true,
                  content: bodyModeContent(inputs.bodyEntry.mode, inputs.bodyEntry.schema),
                },
              }
            : {}),
          responses,
          ...meta.extensions,
        };

        for (const method of httpMethods) {
          const operationId =
            meta.operationId === undefined
              ? undefined
              : !multiOperation
                ? meta.operationId
                : expandedPaths.length > 1 && httpMethods.length > 1
                  ? `${meta.operationId}_${method}_${variantIndex}`
                  : httpMethods.length > 1
                    ? `${meta.operationId}_${method}`
                    : `${meta.operationId}_${variantIndex}`;

          operations.push({
            path: variant.openApiPath,
            method,
            operation: {
              ...(operationId !== undefined ? { operationId } : {}),
              ...baseOperation,
            },
            isExpandedOptional,
          });
        }
      }

      return operations;
    }),
  );

  const registered = new Map<string, boolean>();
  for (const group of builtOperations) {
    for (const { path, method, operation, isExpandedOptional } of group) {
      const key = `${method} ${path}`;
      const existingIsExpanded = registered.get(key);
      if (existingIsExpanded !== undefined && !(existingIsExpanded && !isExpandedOptional)) {
        continue;
      }
      const pathItem = (paths[path] ??= {}) as Record<string, unknown>;
      pathItem[method] = operation;
      registered.set(key, isExpandedOptional);
    }
  }

  validationErrorRefs.finalize(components);

  const sortedSchemas = sortRecord(components.schemas ?? {});
  const hasSchemas = Object.keys(sortedSchemas).length > 0;
  const sortedComponents: OpenAPIV3_1.ComponentsObject | undefined =
    hasSchemas || components.securitySchemes
      ? {
          ...(hasSchemas ? { schemas: sortedSchemas } : {}),
          ...(components.securitySchemes
            ? { securitySchemes: sortRecord(components.securitySchemes) }
            : {}),
        }
      : undefined;

  const document: OpenAPIV3_1.Document = {
    openapi: "3.1.0",
    info: options.info ?? { title: DEFAULT_API_TITLE, version: DEFAULT_API_VERSION },
    ...(options.servers && options.servers.length > 0 ? { servers: [...options.servers] } : {}),
    ...(options.security && options.security.length > 0 ? { security: [...options.security] } : {}),
    paths: sortPaths(paths),
    ...(sortedComponents ? { components: sortedComponents } : {}),
  };

  return { document, tsProgram: analyzer?.program };
}
