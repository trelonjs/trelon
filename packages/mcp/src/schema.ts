import { toOpenAPISchema } from "@standard-community/standard-openapi";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { RouteDefinition } from "@trelon/router";
import type { RouteManifest } from "@trelon/router/server";
import { collectRouteChain as collectChain, isPlainObject } from "@trelon/utils";

import { NO_CONTENT_STATUSES } from "./constants.js";
import type { MetaHolder } from "./meta.js";

export type JsonSchemaObject = Record<string, unknown>;

export interface ChainHolder extends MetaHolder {
  readonly schemas?:
    | {
        readonly params?: StandardSchemaV1 | undefined;
        readonly query?: StandardSchemaV1 | undefined;
        readonly body?:
          | StandardSchemaV1
          | { readonly schema?: StandardSchemaV1 | undefined; readonly mode?: string | undefined }
          | undefined;
      }
    | undefined;
}

export interface PathParamSlot {
  readonly key: string;
  readonly sourceName: string;
  readonly optional: boolean;
  readonly isWildcard: boolean;
}

export type ToolInputPlan =
  | {
      readonly mode: "flat";
      readonly schema: JsonSchemaObject;
      readonly paramKeys: ReadonlySet<string>;
      readonly queryKeys: ReadonlySet<string>;
      readonly bodyKeys: ReadonlySet<string>;
      readonly wrappedBodyKey?: string | undefined;
      readonly bodyMode?: string | undefined;
      readonly hasBody: boolean;
    }
  | {
      readonly mode: "faceted";
      readonly schema: JsonSchemaObject;
      readonly bodyMode?: string | undefined;
      readonly hasBody: boolean;
    };

const STANDARD_SCHEMA_OPTS = { unrepresentable: "any" } as const;
const COMPONENT_REF_PREFIX = "#/components/schemas/";
const DEFS_REF_PREFIX = "#/$defs/";
const WRAPPED_BODY_KEY = "body";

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

export function extractPathParams(canonicalPath: string): PathParamSlot[] {
  const slots: PathParamSlot[] = [];
  for (const seg of canonicalPath.split("/").filter(Boolean)) {
    if (seg === "*") {
      slots.push({ key: "wildcard", sourceName: "*", optional: false, isWildcard: true });
    } else if (seg.startsWith(":")) {
      const optional = seg.endsWith("?");
      const name = optional ? seg.slice(1, -1) : seg.slice(1);
      slots.push({ key: name, sourceName: name, optional, isWildcard: false });
    }
  }
  return slots;
}

function rewriteComponentRefs(value: unknown, usedDefs: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteComponentRefs(item, usedDefs));
  }
  if (!isPlainObject(value)) return value;

  const out: JsonSchemaObject = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === "$schema") continue;
    if (key === "$ref" && typeof entry === "string" && entry.startsWith(COMPONENT_REF_PREFIX)) {
      const name = entry.slice(COMPONENT_REF_PREFIX.length);
      usedDefs.add(name);
      out.$ref = `${DEFS_REF_PREFIX}${name}`;
      continue;
    }
    out[key] = rewriteComponentRefs(entry, usedDefs);
  }
  return out;
}

function collectDefs(
  components: Record<string, unknown> | undefined,
  defs: Record<string, JsonSchemaObject>,
): void {
  const schemas = components?.schemas;
  if (!isPlainObject(schemas)) return;
  for (const [name, schema] of Object.entries(schemas)) {
    if (isPlainObject(schema)) defs[name] = schema;
  }
}

function attachReferencedDefs(
  schema: JsonSchemaObject,
  allDefs: Record<string, JsonSchemaObject>,
  usedDefs: Set<string>,
): JsonSchemaObject {
  const resolved: Record<string, JsonSchemaObject> = {};
  const queue = [...usedDefs];

  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined || name in resolved) continue;
    const def = allDefs[name];
    if (!def) continue;
    const nested = new Set<string>();
    const rewritten = rewriteComponentRefs(def, nested);
    if (!isPlainObject(rewritten)) continue;
    resolved[name] = rewritten;
    for (const refName of nested) {
      if (!(refName in resolved)) queue.push(refName);
    }
  }

  return Object.keys(resolved).length > 0 ? { ...schema, $defs: resolved } : schema;
}

async function convertSchema(
  schema: StandardSchemaV1,
  io: "input" | "output",
  allDefs: Record<string, JsonSchemaObject>,
  usedDefs: Set<string>,
): Promise<JsonSchemaObject> {
  const components: { schemas: Record<string, JsonSchemaObject> } = { schemas: {} };
  const result = await toOpenAPISchema(schema, {
    io,
    components,
    options: STANDARD_SCHEMA_OPTS,
  });
  if (isPlainObject(result.components)) {
    collectDefs(result.components, allDefs);
  }
  const rewritten = rewriteComponentRefs(result.schema, usedDefs);
  return isPlainObject(rewritten) ? rewritten : {};
}

function derefDef(
  schema: JsonSchemaObject | undefined,
  allDefs: Record<string, JsonSchemaObject>,
  usedDefs?: Set<string>,
): JsonSchemaObject | undefined {
  if (!schema || typeof schema.$ref !== "string" || !schema.$ref.startsWith(DEFS_REF_PREFIX)) {
    return schema;
  }
  const def = allDefs[schema.$ref.slice(DEFS_REF_PREFIX.length)];
  if (!def) return schema;
  return usedDefs ? (rewriteComponentRefs(def, usedDefs) as JsonSchemaObject) : def;
}

function isObjectSchema(
  schema: JsonSchemaObject,
): schema is JsonSchemaObject & { readonly properties: Record<string, JsonSchemaObject> } {
  return (
    isPlainObject(schema.properties) &&
    typeof schema.$ref !== "string" &&
    !schema.allOf &&
    !schema.oneOf &&
    !schema.anyOf &&
    (schema.type === undefined || schema.type === "object")
  );
}

function mergeObjectSchemas(prev: JsonSchemaObject, next: JsonSchemaObject): JsonSchemaObject {
  if (!isObjectSchema(prev) || !isObjectSchema(next)) return next;

  const required = new Set<string>(
    Array.isArray(prev.required)
      ? prev.required.filter((item): item is string => typeof item === "string")
      : [],
  );
  if (Array.isArray(next.required)) {
    for (const key of next.required) {
      if (typeof key === "string" && key in next.properties) required.add(key);
    }
  }

  return {
    type: "object",
    properties: { ...prev.properties, ...next.properties },
    ...(required.size > 0 ? { required: [...required] } : {}),
  };
}

function hasKeyOverlap(sets: readonly ReadonlySet<string>[]): boolean {
  const seen = new Set<string>();
  for (const set of sets) {
    for (const key of set) {
      if (seen.has(key)) return true;
      seen.add(key);
    }
  }
  return false;
}

function buildFacetedInputSchema(
  paramsSchema: JsonSchemaObject | undefined,
  querySchema: JsonSchemaObject | undefined,
  bodySchema: JsonSchemaObject | undefined,
  allDefs: Record<string, JsonSchemaObject>,
  usedDefs: Set<string>,
): JsonSchemaObject {
  const properties: Record<string, JsonSchemaObject> = {};
  const required: string[] = [];

  if (paramsSchema) {
    properties.params = paramsSchema;
    const req = paramsSchema.required;
    if (Array.isArray(req) && req.length > 0) required.push("params");
  }
  if (querySchema) {
    properties.query = querySchema;
    const req = querySchema.required;
    if (Array.isArray(req) && req.length > 0) required.push("query");
  }
  if (bodySchema) {
    properties.body = bodySchema;
    required.push("body");
  }

  return attachReferencedDefs(
    {
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
    },
    allDefs,
    usedDefs,
  );
}

/** Resolves a route chain's `params`, `query`, and `body` schemas into a single MCP tool input plan. */
export async function resolveToolInputPlan(
  chain: readonly ChainHolder[],
  pathParams: readonly PathParamSlot[],
): Promise<ToolInputPlan> {
  const allDefs: Record<string, JsonSchemaObject> = {};
  const usedDefs = new Set<string>();

  const paramProps: Record<string, JsonSchemaObject> = {};
  const queryProps: Record<string, JsonSchemaObject> = {};
  const queryRequired = new Set<string>();
  let bodySchema: JsonSchemaObject | undefined;
  let bodyMode: string | undefined;

  const resolvedLayers = await Promise.all(
    chain.map(async (holder) => {
      const schemas = holder.schemas;
      if (!schemas) return undefined;

      const bodyCfg = schemas.body as
        | { readonly schema?: StandardSchemaV1 | undefined; readonly mode?: string | undefined }
        | undefined;
      const rawBodySchema = bodyCfg?.schema ?? (schemas.body as StandardSchemaV1 | undefined);

      const [params, query, body] = await Promise.all([
        schemas.params ? convertSchema(schemas.params, "input", allDefs, usedDefs) : undefined,
        schemas.query ? convertSchema(schemas.query, "input", allDefs, usedDefs) : undefined,
        rawBodySchema ? convertSchema(rawBodySchema, "input", allDefs, usedDefs) : undefined,
      ]);

      return { params, query, body, bodyMode: bodyCfg?.mode };
    }),
  );

  for (const layer of resolvedLayers) {
    if (!layer) continue;

    const paramsSchema = derefDef(layer.params, allDefs, usedDefs);
    if (paramsSchema && isPlainObject(paramsSchema.properties)) {
      Object.assign(paramProps, paramsSchema.properties);
    }

    const querySchema = derefDef(layer.query, allDefs, usedDefs);
    if (querySchema && isPlainObject(querySchema.properties)) {
      const req = new Set(
        Array.isArray(querySchema.required) ? (querySchema.required as string[]) : [],
      );
      for (const [key, prop] of Object.entries(querySchema.properties)) {
        queryProps[key] = prop as JsonSchemaObject;
        if (req.has(key)) queryRequired.add(key);
      }
    }

    if (layer.body) {
      // Earliest parser owns the wire format, matching @trelon/openapi.
      if (bodyMode === undefined && layer.bodyMode !== undefined) bodyMode = layer.bodyMode;
      bodySchema = bodySchema ? mergeObjectSchemas(bodySchema, layer.body) : layer.body;
    }
  }

  const finalParamProps: Record<string, JsonSchemaObject> = {};
  const paramRequired: string[] = [];
  for (const slot of pathParams) {
    finalParamProps[slot.key] = paramProps[slot.sourceName] ??
      paramProps[slot.key] ?? { type: "string" };
    if (!slot.optional) paramRequired.push(slot.key);
  }

  const paramKeys = new Set(Object.keys(finalParamProps));
  const queryKeys = new Set(Object.keys(queryProps));
  const hasBody = bodySchema !== undefined;
  const bodyObj = derefDef(bodySchema, allDefs, usedDefs);
  const canFlattenBody = !bodyObj || isObjectSchema(bodyObj);
  const bodyProps =
    canFlattenBody && bodyObj && isPlainObject(bodyObj.properties)
      ? (bodyObj.properties as Record<string, JsonSchemaObject>)
      : undefined;
  const bodyKeys = new Set(bodyProps ? Object.keys(bodyProps) : []);
  const wrappedBodyKey = hasBody && !canFlattenBody ? WRAPPED_BODY_KEY : undefined;
  const wrappedKeySet = wrappedBodyKey ? new Set([wrappedBodyKey]) : new Set<string>();

  if (hasKeyOverlap([paramKeys, queryKeys, wrappedBodyKey ? wrappedKeySet : bodyKeys])) {
    const paramsObject: JsonSchemaObject | undefined =
      paramKeys.size > 0
        ? {
            type: "object",
            properties: finalParamProps,
            ...(paramRequired.length > 0 ? { required: paramRequired } : {}),
          }
        : undefined;
    const queryObject: JsonSchemaObject | undefined =
      queryKeys.size > 0
        ? {
            type: "object",
            properties: queryProps,
            ...(queryRequired.size > 0 ? { required: [...queryRequired] } : {}),
          }
        : undefined;

    return {
      mode: "faceted",
      schema: buildFacetedInputSchema(paramsObject, queryObject, bodySchema, allDefs, usedDefs),
      bodyMode,
      hasBody,
    };
  }

  const properties: Record<string, JsonSchemaObject> = {
    ...finalParamProps,
    ...queryProps,
    ...bodyProps,
    ...(wrappedBodyKey && bodySchema ? { [wrappedBodyKey]: bodySchema } : {}),
  };

  const bodyRequired =
    bodyObj && Array.isArray(bodyObj.required) ? (bodyObj.required as string[]) : [];
  const required = [
    ...paramRequired,
    ...queryRequired,
    ...bodyRequired.filter((k) => k in (bodyProps ?? {})),
    ...(wrappedBodyKey ? [wrappedBodyKey] : []),
  ];

  const schema = attachReferencedDefs(
    {
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
    },
    allDefs,
    usedDefs,
  );

  return {
    mode: "flat",
    schema,
    paramKeys,
    queryKeys,
    bodyKeys,
    wrappedBodyKey,
    bodyMode,
    hasBody,
  };
}

/** Resolves the primary 2xx schema as an object-rooted MCP `outputSchema`, omitting it if any 2xx status is no-content or non-object. */
export async function resolveToolOutputSchema(
  routeDef: RouteDefinition,
): Promise<JsonSchemaObject | undefined> {
  const returns = routeDef.returns;
  if (!returns) return undefined;

  const statuses = Object.keys(returns)
    .map(Number)
    .filter((code) => code >= 200 && code < 300)
    .sort((a, b) => a - b);
  if (statuses.length === 0) return undefined;
  if (statuses.some((code) => NO_CONTENT_STATUSES.has(code))) return undefined;

  const schemas = statuses.map((status) => returns[status]);
  if (schemas.some((schema) => !schema)) return undefined;

  const convertedEntries = await Promise.all(
    schemas.map(async (schema) => {
      const defs: Record<string, JsonSchemaObject> = {};
      const usedDefs = new Set<string>();
      const converted = await convertSchema(schema!, "output", defs, usedDefs);
      const resolved = derefDef(converted, defs, usedDefs);
      return { defs, usedDefs, resolved };
    }),
  );

  for (const { resolved } of convertedEntries) {
    if (!resolved || (resolved.type !== "object" && !isPlainObject(resolved.properties))) {
      return undefined;
    }
  }

  const primary = convertedEntries[0]!;
  const rootSchema =
    primary.resolved!.type === "object"
      ? primary.resolved!
      : { ...primary.resolved!, type: "object" };
  return attachReferencedDefs(rootSchema, primary.defs, primary.usedDefs);
}

const passthroughValidate = (value: unknown) => ({ value });

/**
 * Wraps a precomputed JSON Schema as a Standard Schema so `@modelcontextprotocol/server`
 * advertises it verbatim while leaving validation to Trelon's own route pipeline.
 */
export function toPassthroughStandardSchema(jsonSchema: JsonSchemaObject): {
  readonly "~standard": {
    readonly vendor: "trelon";
    readonly version: 1;
    readonly validate: (value: unknown) => { readonly value: unknown };
    readonly jsonSchema: {
      readonly input: () => JsonSchemaObject;
      readonly output: () => JsonSchemaObject;
    };
  };
} {
  const getJsonSchema = () => jsonSchema;
  return {
    "~standard": {
      vendor: "trelon",
      version: 1,
      validate: passthroughValidate,
      jsonSchema: {
        input: getJsonSchema,
        output: getJsonSchema,
      },
    },
  };
}
