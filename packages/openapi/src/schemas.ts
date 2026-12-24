import { toOpenAPISchema } from "@standard-community/standard-openapi";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import {
  mergeBodySchemas,
  resolveLayerSchemas,
  type BodySchemaEntry,
  type SchemaHolder,
} from "@trelon/utils";
import type { OpenAPIV3_1 } from "openapi-types";

import { VALIDATION_ERROR_SCHEMA, VALIDATION_ERROR_SCHEMA_NAME } from "./constants.js";

export type ChainHolder = SchemaHolder<StandardSchemaV1>;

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

export async function resolveInputSchemas(
  chain: readonly ChainHolder[],
  components: OpenAPIV3_1.ComponentsObject,
): Promise<{
  paramProps: Record<string, OpenAPIV3_1.SchemaObject>;
  queryProps: Record<string, OpenAPIV3_1.SchemaObject>;
  queryRequired: Set<string>;
  bodyEntry?: BodySchemaEntry<OpenAPIV3_1.SchemaObject> | undefined;
}> {
  const resolved = await resolveLayerSchemas(chain, (schema) =>
    convertSchema(schema, "input", components),
  );

  const paramProps: Record<string, OpenAPIV3_1.SchemaObject> = {};
  const queryProps: Record<string, OpenAPIV3_1.SchemaObject> = {};
  const queryRequired = new Set<string>();
  let bodyEntry: BodySchemaEntry<OpenAPIV3_1.SchemaObject> | undefined;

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
      bodyEntry = bodyEntry ? mergeBodySchemas(bodyEntry, item.body) : item.body;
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
