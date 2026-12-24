import { canonicalStringify, isPlainObject } from "./object.js";
import { DEFAULT_HTTP_METHODS } from "./route.js";

export const OPENAPI_META_KEY = "@trelon/openapi" as const;

export const NO_CONTENT_STATUSES: ReadonlySet<number> = new Set([204, 304]);

export function isNoContentStatus(status: number | string): boolean {
  return NO_CONTENT_STATUSES.has(typeof status === "number" ? status : Number(status));
}

export interface MetaHolder {
  readonly metadata?: Record<string, unknown> | undefined;
}

export function readChainMetaEntries<T>(holders: readonly MetaHolder[], key: string): T[] {
  const entries: T[] = [];
  for (const holder of holders) {
    const raw = holder.metadata?.[key];
    if (!Array.isArray(raw)) continue;
    for (const item of raw) {
      if (item && typeof item === "object") {
        entries.push(item as T);
      }
    }
  }
  return entries;
}

export type RouteSegment =
  | { readonly kind: "literal"; readonly value: string }
  | { readonly kind: "param"; readonly name: string; readonly optional: boolean }
  | { readonly kind: "wildcard" };

export function parseRouteSegments(path: string): RouteSegment[] {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      if (segment === "*") return { kind: "wildcard" } as const;
      if (segment.startsWith(":")) {
        const optional = segment.endsWith("?");
        const name = optional ? segment.slice(1, -1) : segment.slice(1);
        return { kind: "param", name, optional } as const;
      }
      return { kind: "literal", value: segment } as const;
    });
}

export function trailingOptionalCount(segments: readonly RouteSegment[]): number {
  let count = 0;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    if (!segment || segment.kind !== "param" || !segment.optional) break;
    count += 1;
  }
  return count;
}

export interface RouteParamSlot {
  /** Router parameter name (`wildcard` for `*`). */
  readonly name: string;
  /** Schema property name (`*` for wildcard splats). */
  readonly sourceName: string;
  readonly optional: boolean;
  readonly wildcard: boolean;
}

export function extractRouteParamSlots(segments: readonly RouteSegment[]): RouteParamSlot[] {
  const slots: RouteParamSlot[] = [];
  for (const segment of segments) {
    if (segment.kind === "wildcard") {
      slots.push({ name: "wildcard", sourceName: "*", optional: false, wildcard: true });
    } else if (segment.kind === "param") {
      slots.push({
        name: segment.name,
        sourceName: segment.name,
        optional: segment.optional,
        wildcard: false,
      });
    }
  }
  return slots;
}

export function expandRouteMethods(
  methodKey: string,
  explicitMethods: readonly string[] | undefined,
  allMethods: readonly string[],
): string[] {
  const key = methodKey.toUpperCase();
  if (key === "ANY") {
    const methods =
      explicitMethods && explicitMethods.length > 0 ? explicitMethods : DEFAULT_HTTP_METHODS;
    return methods.map((method) => method.toUpperCase());
  }
  if (key === "ALL") {
    return allMethods.map((method) => method.toUpperCase());
  }
  return [key];
}

export interface SchemaHolder<TSchema extends object = Record<string, unknown>> extends MetaHolder {
  readonly schemas?:
    | {
        readonly params?: TSchema | undefined;
        readonly query?: TSchema | undefined;
        readonly body?: TSchema | BodySchemaConfig<TSchema> | undefined;
      }
    | undefined;
}

export interface BodySchemaConfig<TSchema extends object = Record<string, unknown>> {
  readonly schema?: TSchema | undefined;
  readonly mode?: string | undefined;
}

export interface BodySchemaEntry<TSchema extends object = Record<string, unknown>> {
  readonly schema: TSchema;
  readonly mode?: string | undefined;
}

function isBodySchemaConfig<TSchema extends object>(
  value: TSchema | BodySchemaConfig<TSchema>,
): value is BodySchemaConfig<TSchema> {
  return isPlainObject(value) && ("schema" in value || "mode" in value);
}

export function unwrapBodySchema<TSchema extends object>(
  body: TSchema | BodySchemaConfig<TSchema> | undefined,
): { readonly schema: TSchema | undefined; readonly mode: string | undefined } {
  if (body === undefined) return { schema: undefined, mode: undefined };
  if (isBodySchemaConfig(body)) {
    return { schema: body.schema, mode: body.mode };
  }
  return { schema: body, mode: undefined };
}

export interface ResolvedLayerSchemas<TSchema extends object> {
  readonly params?: TSchema | undefined;
  readonly query?: TSchema | undefined;
  readonly body?: BodySchemaEntry<TSchema> | undefined;
}

export async function resolveLayerSchemas<
  TSchemaInput extends object,
  TSchemaOutput extends object,
>(
  holders: readonly SchemaHolder<TSchemaInput>[],
  convert: (schema: TSchemaInput) => Promise<TSchemaOutput>,
): Promise<ResolvedLayerSchemas<TSchemaOutput>[]> {
  return Promise.all(
    holders.map(async (holder): Promise<ResolvedLayerSchemas<TSchemaOutput>> => {
      const schemas = holder.schemas;
      if (!schemas) return {};

      const body = unwrapBodySchema(schemas.body);
      const [params, query, bodySchema] = await Promise.all([
        schemas.params ? convert(schemas.params) : undefined,
        schemas.query ? convert(schemas.query) : undefined,
        body.schema ? convert(body.schema) : undefined,
      ]);

      const resolvedBody: BodySchemaEntry<TSchemaOutput> | undefined =
        bodySchema === undefined
          ? undefined
          : body.mode === undefined
            ? { schema: bodySchema }
            : { schema: bodySchema, mode: body.mode };

      return { params, query, body: resolvedBody };
    }),
  );
}

function isInlineObjectSchema(
  schema: object,
): schema is Record<string, unknown> & { readonly properties: Record<string, unknown> } {
  if (!("properties" in schema) || !isPlainObject(schema.properties)) return false;
  if ("$ref" in schema && typeof schema.$ref === "string") return false;
  if ("allOf" in schema && schema.allOf) return false;
  if ("oneOf" in schema && schema.oneOf) return false;
  if ("anyOf" in schema && schema.anyOf) return false;
  return !("type" in schema) || schema.type === undefined || schema.type === "object";
}

/** Earliest parser owns the wire mode; conflicting inline object properties merge via `allOf`. */
export function mergeBodySchemas<TSchema extends object>(
  prev: BodySchemaEntry<TSchema>,
  next: BodySchemaEntry<TSchema>,
): BodySchemaEntry<TSchema> {
  const mode = prev.mode ?? next.mode;
  const withMode = mode === undefined ? {} : { mode };
  if (!isInlineObjectSchema(prev.schema) || !isInlineObjectSchema(next.schema)) {
    return { schema: next.schema, ...withMode };
  }

  const prevProperties = prev.schema.properties;
  const nextProperties = next.schema.properties;
  const properties: Record<string, unknown> = { ...prevProperties };
  for (const [key, nextProp] of Object.entries(nextProperties)) {
    const prevProp = prevProperties[key];
    properties[key] =
      prevProp && canonicalStringify(prevProp) !== canonicalStringify(nextProp)
        ? { allOf: [prevProp, nextProp] }
        : nextProp;
  }

  const required = new Set<string>(
    Array.isArray(prev.schema.required)
      ? prev.schema.required.filter((item): item is string => typeof item === "string")
      : [],
  );
  if (Array.isArray(next.schema.required)) {
    for (const key of next.schema.required) {
      if (typeof key === "string" && key in nextProperties) required.add(key);
    }
  }

  const { required: _prevRequired, ...prevRest } = prev.schema;
  const { required: _nextRequired, ...nextRest } = next.schema;
  const merged: Record<string, unknown> = {
    ...prevRest,
    ...nextRest,
    type: "object",
    properties,
    ...(required.size > 0 ? { required: [...required] } : {}),
  };
  return { schema: merged as TSchema, ...withMode };
}
