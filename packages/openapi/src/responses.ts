import { STATUS_CODES } from "node:http";

import type { RouteManifestEntry } from "@trelon/router/server";
import { isResponseFormat, mediaTypeFor } from "@trelon/utils";
import type { OpenAPIV3_1 } from "openapi-types";

import { NO_CONTENT_STATUSES } from "./constants.js";
import { dedupeObjects, type OpenApiMeta, type OpenApiResponseMeta } from "./meta.js";
import { convertSchema } from "./schemas.js";
import {
  getHandlerReturnType,
  getMiddlewareReturnTypes,
  unwrapTypedResponseMembers,
  type TsAnalyzerContext,
  type UnwrappedTypedResponse,
} from "./ts-analyzer.js";

function formatToMediaType(format: string): string | undefined {
  return isResponseFormat(format) ? mediaTypeFor(format) : "application/json";
}

function defaultStatusDescription(status: string): string {
  return STATUS_CODES[status] ?? `Response ${status}`;
}

function mergeSchemaUnion(schemas: readonly OpenAPIV3_1.SchemaObject[]): OpenAPIV3_1.SchemaObject {
  const unique = dedupeObjects(schemas);
  return unique.length === 1 ? unique[0]! : { anyOf: unique };
}

function applyTsInferredResponses(
  responses: Record<string, OpenAPIV3_1.ResponseObject>,
  args: {
    analyzer: TsAnalyzerContext;
    canonicalPath: string;
    methodKey: string;
    layoutIds: readonly string[];
    components: OpenAPIV3_1.ComponentsObject;
  },
): void {
  const { analyzer, canonicalPath, methodKey, layoutIds, components } = args;
  const members: UnwrappedTypedResponse[] = [];
  const handlerReturnType = getHandlerReturnType(analyzer, canonicalPath, methodKey);
  if (handlerReturnType) {
    members.push(...unwrapTypedResponseMembers(handlerReturnType, analyzer.checker));
  }
  for (const mwType of getMiddlewareReturnTypes(analyzer, canonicalPath, methodKey, layoutIds)) {
    members.push(
      ...unwrapTypedResponseMembers(mwType, analyzer.checker, { includeUntypedFallback: false }),
    );
  }
  if (members.length === 0) return;

  const grouped = new Map<
    string,
    { redirect: boolean; byMediaType: Map<string, OpenAPIV3_1.SchemaObject[]> }
  >();

  for (const member of members) {
    if (responses[member.status]) continue;
    let bucket = grouped.get(member.status);
    if (!bucket) {
      bucket = { redirect: false, byMediaType: new Map() };
      grouped.set(member.status, bucket);
    }

    if (member.format === "redirect") {
      bucket.redirect = true;
      continue;
    }
    if (NO_CONTENT_STATUSES.has(member.status)) continue;

    const mediaType = formatToMediaType(member.format);
    if (!mediaType || !member.payloadType) continue;

    const schema = analyzer.convertType(
      member.payloadType,
      components,
      `${methodKey} ${canonicalPath}`,
    );
    if (!schema) continue;

    const list = bucket.byMediaType.get(mediaType) ?? [];
    list.push(schema);
    bucket.byMediaType.set(mediaType, list);
  }

  for (const [status, bucket] of grouped) {
    if (bucket.redirect && bucket.byMediaType.size === 0) {
      responses[status] = { description: `Redirect (${status})` };
      continue;
    }
    const content: Record<string, OpenAPIV3_1.MediaTypeObject> = {};
    for (const [mediaType, schemas] of bucket.byMediaType) {
      content[mediaType] = { schema: mergeSchemaUnion(schemas) };
    }
    responses[status] = {
      description: defaultStatusDescription(status),
      ...(Object.keys(content).length > 0 ? { content } : {}),
    };
  }
}

function applyMetaResponses(
  responses: Record<string, OpenAPIV3_1.ResponseObject>,
  resolvedMetaResponses: readonly (readonly [
    string,
    OpenAPIV3_1.ResponseObject | OpenApiResponseMeta,
    OpenAPIV3_1.SchemaObject | undefined,
  ])[],
): void {
  for (const [status, rawRes, convertedSchema] of resolvedMetaResponses) {
    const metaRes = rawRes as OpenApiResponseMeta;
    const rawObj = rawRes as OpenAPIV3_1.ResponseObject;
    const existing = responses[status];

    if (existing) {
      responses[status] = {
        ...existing,
        ...(metaRes.description !== undefined ? { description: metaRes.description } : {}),
        ...(rawObj.headers ? { headers: { ...existing.headers, ...rawObj.headers } } : {}),
        ...(rawObj.links ? { links: { ...existing.links, ...rawObj.links } } : {}),
        ...(!existing.content && convertedSchema && !NO_CONTENT_STATUSES.has(status)
          ? { content: { "application/json": { schema: convertedSchema } } }
          : !existing.content && rawObj.content
            ? { content: rawObj.content }
            : {}),
      };
      continue;
    }

    if (convertedSchema && !NO_CONTENT_STATUSES.has(status)) {
      responses[status] = {
        description: metaRes.description ?? defaultStatusDescription(status),
        ...(metaRes.headers ? { headers: metaRes.headers } : {}),
        ...(metaRes.links ? { links: metaRes.links } : {}),
        content: { "application/json": { schema: convertedSchema } },
      };
    } else {
      const { schema: _ignored, ...rest } = rawObj as OpenAPIV3_1.ResponseObject & {
        schema?: unknown;
      };
      responses[status] = {
        ...rest,
        description: rawObj.description ?? defaultStatusDescription(status),
      };
    }
  }
}

export async function buildResponses(args: {
  routeDef: RouteManifestEntry["route"];
  layoutIds: readonly string[];
  meta: OpenApiMeta;
  canonicalPath: string;
  methodKey: string;
  hasInputs: boolean;
  hasOnError: boolean;
  analyzer?: TsAnalyzerContext | undefined;
  components: OpenAPIV3_1.ComponentsObject;
  createValidationErrorRef: () => OpenAPIV3_1.ReferenceObject;
}): Promise<Record<string, OpenAPIV3_1.ResponseObject>> {
  const {
    routeDef,
    layoutIds,
    meta,
    canonicalPath,
    methodKey,
    hasInputs,
    hasOnError,
    analyzer,
    components,
    createValidationErrorRef,
  } = args;
  const responses: Record<string, OpenAPIV3_1.ResponseObject> = {};

  const [resolvedReturns, resolvedMetaResponses] = await Promise.all([
    routeDef.returns
      ? Promise.all(
          Object.entries(routeDef.returns).map(async ([status, schema]) => {
            const converted = await convertSchema(schema, "output", components);
            return [status, converted] as const;
          }),
        )
      : [],
    meta.responses
      ? Promise.all(
          Object.entries(meta.responses).map(async ([status, rawRes]) => {
            const metaRes = rawRes as OpenApiResponseMeta;
            const converted = metaRes.schema
              ? await convertSchema(metaRes.schema, "output", components)
              : undefined;
            return [status, rawRes, converted] as const;
          }),
        )
      : [],
  ]);

  // 1. Unit-level .returns() wins per status code
  for (const [status, schema] of resolvedReturns) {
    responses[status] = NO_CONTENT_STATUSES.has(status)
      ? { description: defaultStatusDescription(status) }
      : {
          description: defaultStatusDescription(status),
          content: { "application/json": { schema } },
        };
  }
  const declaredReturnStatuses = new Set(resolvedReturns.map(([status]) => status));

  // 2. TypeScript HandlerReturn + MiddlewareReturn fill unannotated statuses (combining multi-branch unions via anyOf)
  if (analyzer) {
    applyTsInferredResponses(responses, {
      analyzer,
      canonicalPath,
      methodKey,
      layoutIds,
      components,
    });
  }

  // 3. Automatic 422 (unioned with TS-inferred 422, skipped for explicit .returns(422))
  if (hasInputs && !declaredReturnStatuses.has("422")) {
    const meta422 = meta.responses?.["422"] as
      | (OpenApiResponseMeta & OpenAPIV3_1.ResponseObject)
      | undefined;
    const hasExplicit422Body = Boolean(meta422?.schema || meta422?.content);
    if (!hasExplicit422Body) {
      const existing = responses["422"];
      const existingSchema = existing?.content?.["application/json"]?.schema;

      if (!existing) {
        responses["422"] = {
          description: defaultStatusDescription("422"),
          content: { "application/json": { schema: createValidationErrorRef() } },
        };
      } else if (existingSchema) {
        responses["422"] = {
          ...existing,
          content: {
            ...existing.content,
            "application/json": {
              schema: mergeSchemaUnion([existingSchema, createValidationErrorRef()]),
            },
          },
        };
      } else {
        responses["422"] = {
          ...existing,
          content: {
            ...existing.content,
            "application/json": { schema: createValidationErrorRef() },
          },
        };
      }
    }
  }

  // 4. Merge explicit .meta(openapi({ responses })) — enrich existing statuses and add new ones
  applyMetaResponses(responses, resolvedMetaResponses);

  // 5. Default 500 response when onError is configured
  if (hasOnError && !responses["500"]) {
    responses["500"] = { description: defaultStatusDescription("500") };
  }

  // 6. OpenAPI 3.1 requires at least one response in a Responses Object
  if (Object.keys(responses).length === 0) {
    responses["200"] = { description: defaultStatusDescription("200") };
  }

  return responses;
}
