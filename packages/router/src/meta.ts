import { isPlainObject } from "./shared/object.js";
import type {
  MiddlewareDefinition,
  MiddlewareHandler,
  RouteSchemas,
  TrelonMetaEntry,
} from "./types.js";

export function mergeMeta(
  base: Record<string, unknown> | undefined,
  entries: readonly TrelonMetaEntry[],
): Record<string, unknown> {
  const result: Record<string, unknown> = base ? { ...base } : {};
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    for (const [key, value] of Object.entries(entry)) {
      const prev = result[key];
      if (Array.isArray(prev) && Array.isArray(value)) {
        result[key] = [...prev, ...value];
      } else if (isPlainObject(prev) && isPlainObject(value)) {
        result[key] = { ...prev, ...value };
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

export function createMiddlewareDefinition(
  handler: MiddlewareHandler,
  layoutId?: string | undefined,
  schemas?: RouteSchemas | undefined,
  metadata?: Record<string, unknown> | undefined,
): MiddlewareDefinition<any, any, any, any, any, any, any, any> {
  const def: Record<string, unknown> = {
    kind: "middleware",
    handler,
    layoutId,
    schemas,
    metadata,
  };
  Object.defineProperty(def, "meta", {
    value: (...entries: TrelonMetaEntry[]) =>
      createMiddlewareDefinition(handler, layoutId, schemas, mergeMeta(metadata, entries)),
    enumerable: false,
  });
  return def as unknown as MiddlewareDefinition<any, any, any, any, any, any, any, any>;
}
