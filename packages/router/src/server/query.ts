import type { Context } from "hono";

export type ParsedQuery = Record<string, string | string[]>;

const EMPTY_QUERY: ParsedQuery = Object.freeze({});
const PROTOTYPE_KEY = "__proto__";

/**
 * Reads query parameters via Hono's native `c.req.queries()` once, flattening single-value arrays
 * to strings and ignoring `__proto__` keys.
 */
export function readQuery(c: Context): ParsedQuery {
  const all = c.req.queries();
  const keys = Object.keys(all);
  if (keys.length === 0) return EMPTY_QUERY;

  const query: ParsedQuery = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    if (key === PROTOTYPE_KEY) continue;
    const values = all[key]!;
    query[key] = values.length === 1 ? values[0]! : values;
  }
  return query;
}
