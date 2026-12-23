import { toOpenAPISchema } from "@standard-community/standard-openapi";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { RouteDefinition } from "@trelon/router";
import type { RouteManifest } from "@trelon/router/server";
import { collectRouteChain as collectChain } from "@trelon/utils";
import type { OpenAPIV3_1 } from "openapi-types";

import { VALIDATION_ERROR_SCHEMA, VALIDATION_ERROR_SCHEMA_NAME } from "./constants.js";
import { canonicalStringify } from "./meta.js";

export interface ChainHolder {
  readonly schemas?: {
    readonly params?: StandardSchemaV1 | undefined;
    readonly query?: StandardSchemaV1 | undefined;
    readonly body?:
      | StandardSchemaV1
      | { readonly schema?: StandardSchemaV1; readonly mode?: string | undefined }
      | undefined;
  };
  readonly metadata?: Record<string, unknown> | undefined;
}

const STANDARD_SCHEMA_OPTS = { unrepresentable: "any" } as const;

export function bodyModeContent(
  mode: string | undefined,
  schema: OpenAPIV3_1.SchemaObject,
): Record<string, OpenAPIV3_1.MediaTypeObject> {
  switch (mode) {
    case "form":
      return {
        "multipart/form-data": { schema },
        "application/x-www-form-urlencoded": { schema },
      };
    case "urlencoded":
      return { "application/x-www-form-urlencoded": { schema } };
    case "text":
      return { "text/plain": { schema } };
    case "raw":
      return { "application/octet-stream": { schema } };
    default:
      return { "application/json": { schema } };
  }
}

export function collectRouteChain(
  manifest: RouteManifest,
  route: RouteDefinition,
  layoutIds: readonly string[],
): ChainHolder[] {
  return collectChain<ChainHolder>(
    manifest.layouts as
      | Readonly<
          Record<
            string,
            ChainHolder & { readonly middlewares?: readonly ChainHolder[] | undefined }
          >
        >
      | undefined,
    route as ChainHolder & { readonly middlewares?: readonly ChainHolder[] | undefined },
    layoutIds,
  );
}

function derefLocalSchema(
  schema: OpenAPIV3_1.SchemaObject | undefined,
  components: OpenAPIV3_1.ComponentsObject,
): OpenAPIV3_1.SchemaObject | undefined {
  if (!schema || !("$ref" in schema) || typeof schema.$ref !== "string") return schema;
  const prefix = "#/components/schemas/";
  if (!schema.$ref.startsWith(prefix)) return schema;
  const resolved = components.schemas?.[schema.$ref.slice(prefix.length)];
  return (resolved as OpenAPIV3_1.SchemaObject | undefined) ?? schema;
}

export async function convertSchema(
  schema: StandardSchemaV1,
  io: "input" | "output",
  components: OpenAPIV3_1.ComponentsObject,
): Promise<OpenAPIV3_1.SchemaObject> {
  const result = await toOpenAPISchema(schema, {
    io,
    components,
    options: STANDARD_SCHEMA_OPTS,
  });
  return result.schema as OpenAPIV3_1.SchemaObject;
}

type BodyEntry = { schema: OpenAPIV3_1.SchemaObject; mode?: string | undefined };

function isInlineObjectSchema(schema: OpenAPIV3_1.SchemaObject): boolean {
  return Boolean(
    schema.properties &&
    !("$ref" in schema && schema.$ref) &&
    !schema.allOf &&
    !schema.oneOf &&
    !schema.anyOf &&
    (schema.type === undefined || schema.type === "object"),
  );
}

function schemaFingerprint(schema: unknown): string {
  return canonicalStringify(schema ?? null);
}

function mergePropertySchemas(
  prev: OpenAPIV3_1.SchemaObject,
  next: OpenAPIV3_1.SchemaObject,
): Record<string, OpenAPIV3_1.SchemaObject> {
  const prevProps = prev.properties ?? {};
  const merged: Record<string, OpenAPIV3_1.SchemaObject> = { ...prevProps };

  for (const [key, nextProp] of Object.entries(next.properties ?? {})) {
    const prevProp = prevProps[key];
    merged[key] =
      prevProp && schemaFingerprint(prevProp) !== schemaFingerprint(nextProp)
        ? { allOf: [prevProp, nextProp] }
        : nextProp;
  }

  return merged;
}

function mergeBodyEntries(prev: BodyEntry, next: BodyEntry): BodyEntry {
  // Earliest parser owns the wire format.
  const wireMode = prev.mode ?? next.mode;
  if (!isInlineObjectSchema(prev.schema) || !isInlineObjectSchema(next.schema)) {
    return { ...next, mode: wireMode };
  }

  // Union required fields since every layer validates the raw body.
  const required = new Set(Array.isArray(prev.schema.required) ? prev.schema.required : []);
  const nextRequired = new Set(Array.isArray(next.schema.required) ? next.schema.required : []);
  for (const key of nextRequired) {
    if (next.schema.properties && key in next.schema.properties) required.add(key);
  }

  const { required: _prevReq, ...prevRest } = prev.schema;
  const { required: _nextReq, ...nextRest } = next.schema;
  return {
    mode: wireMode,
    schema: {
      ...prevRest,
      ...nextRest,
      type: "object",
      properties: mergePropertySchemas(prev.schema, next.schema),
      ...(required.size > 0 ? { required: [...required] } : {}),
    },
  };
}

export async function resolveInputSchemas(
  chain: readonly ChainHolder[],
  components: OpenAPIV3_1.ComponentsObject,
): Promise<{
  paramProps: Record<string, OpenAPIV3_1.SchemaObject>;
  queryProps: Record<string, OpenAPIV3_1.SchemaObject>;
  queryRequired: Set<string>;
  bodyEntry?: { schema: OpenAPIV3_1.SchemaObject; mode?: string | undefined } | undefined;
}> {
  const resolved = await Promise.all(
    chain.map(async (holder) => {
      const schemas = holder.schemas;
      if (!schemas) return {};

      const bodyCfg = schemas.body as
        | { readonly schema?: StandardSchemaV1; readonly mode?: string | undefined }
        | undefined;
      const bodySchema = bodyCfg?.schema ?? (schemas.body as StandardSchemaV1 | undefined);

      const [params, query, body] = await Promise.all([
        schemas.params ? convertSchema(schemas.params, "input", components) : undefined,
        schemas.query ? convertSchema(schemas.query, "input", components) : undefined,
        bodySchema ? convertSchema(bodySchema, "input", components) : undefined,
      ]);

      return {
        params,
        query,
        body: body ? { schema: body, mode: bodyCfg?.mode } : undefined,
      };
    }),
  );

  const paramProps: Record<string, OpenAPIV3_1.SchemaObject> = {};
  const queryProps: Record<string, OpenAPIV3_1.SchemaObject> = {};
  const queryRequired = new Set<string>();
  let bodyEntry: { schema: OpenAPIV3_1.SchemaObject; mode?: string | undefined } | undefined;

  for (const item of resolved) {
    const paramsSchema = derefLocalSchema(item.params, components);
    if (paramsSchema?.properties) {
      Object.assign(paramProps, paramsSchema.properties);
    }
    const querySchema = derefLocalSchema(item.query, components);
    if (querySchema?.properties) {
      const itemRequired = new Set(Array.isArray(querySchema.required) ? querySchema.required : []);
      for (const [key, propSchema] of Object.entries(querySchema.properties)) {
        queryProps[key] = propSchema as OpenAPIV3_1.SchemaObject;
        // Every layer validates raw query, so required stays additive.
        if (itemRequired.has(key)) queryRequired.add(key);
      }
    }
    if (item.body) {
      bodyEntry = bodyEntry ? mergeBodyEntries(bodyEntry, item.body) : item.body;
    }
  }

  return { paramProps, queryProps, queryRequired, bodyEntry };
}

export function hasInputSchemas(chain: readonly ChainHolder[]): boolean {
  return chain.some((holder) =>
    Boolean(
      holder.schemas && (holder.schemas.params || holder.schemas.query || holder.schemas.body),
    ),
  );
}

function pickValidationErrorSchemaName(
  schemas: Record<string, OpenAPIV3_1.SchemaObject | OpenAPIV3_1.ReferenceObject>,
): string {
  if (!schemas[VALIDATION_ERROR_SCHEMA_NAME]) return VALIDATION_ERROR_SCHEMA_NAME;
  if (schemas[VALIDATION_ERROR_SCHEMA_NAME] === VALIDATION_ERROR_SCHEMA) {
    return VALIDATION_ERROR_SCHEMA_NAME;
  }

  for (let index = 0; ; index += 1) {
    const suffix = index === 0 ? "" : String(index + 1);
    const candidate = `Trelon${VALIDATION_ERROR_SCHEMA_NAME}${suffix}`;
    if (!schemas[candidate] || schemas[candidate] === VALIDATION_ERROR_SCHEMA) return candidate;
  }
}

export function createValidationErrorRefs(): {
  create(): OpenAPIV3_1.ReferenceObject;
  finalize(components: OpenAPIV3_1.ComponentsObject): void;
} {
  const pending: OpenAPIV3_1.ReferenceObject[] = [];

  return {
    create() {
      const ref: OpenAPIV3_1.ReferenceObject = {
        $ref: `#/components/schemas/${VALIDATION_ERROR_SCHEMA_NAME}`,
      };
      pending.push(ref);
      return ref;
    },
    finalize(components) {
      if (pending.length === 0) return;
      const schemas = (components.schemas ??= {});
      const name = pickValidationErrorSchemaName(schemas);
      if (!schemas[name]) schemas[name] = VALIDATION_ERROR_SCHEMA;
      for (const ref of pending) ref.$ref = `#/components/schemas/${name}`;
    },
  };
}
