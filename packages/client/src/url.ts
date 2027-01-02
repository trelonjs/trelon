import { stripTrailingSlashes } from "@trelon/utils";

export const CLIENT_PREFIX_KEY = Symbol.for("trelon.client.prefix");

export function splitPath(path: string): string[] {
  return path.split("/").filter(Boolean);
}

export function isDynamicSegment(segment: string): boolean {
  return segment === "*" || segment.startsWith(":");
}

/** The param name a dynamic segment binds: `*` maps to `_splat`, `:id` maps to `id`. */
export function segmentParamName(segment: string): string {
  return segment === "*" ? "_splat" : segment.slice(1);
}

export function applyPathParams(
  path: string,
  param: Record<string, unknown> | undefined,
): string[] {
  const segments: string[] = [];
  let omitted: string | undefined;
  for (const segment of splitPath(path)) {
    if (!isDynamicSegment(segment)) {
      segments.push(segment);
      continue;
    }

    const optional = segment.endsWith("?");
    const name = segmentParamName(optional ? segment.slice(0, -1) : segment);
    const value = param?.[name];
    if (value == null) {
      if (!optional) throw new Error(`Missing path param "${name}" for route "${path}"`);
      omitted ??= name;
      continue;
    }
    if (omitted)
      throw new Error(`Cannot supply "${name}" without "${omitted}" for route "${path}"`);
    segments.push(encodeURIComponent(String(value)));
  }
  return segments;
}

export function buildUrl(
  baseUrl: string,
  path: string,
  param?: Record<string, unknown>,
  query?: Record<string, unknown>,
): string {
  const base = stripTrailingSlashes(baseUrl);
  const pathname = applyPathParams(path, param).join("/");
  const queryString = buildSearchParams(query);
  return `${`${base}${pathname ? `/${pathname}` : ""}` || "/"}${queryString}`;
}

const serializeQueryValue = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : String(value);

export function buildQueryEntries(
  query: Record<string, unknown> | undefined,
): [string, string | string[]][] {
  if (!query) return [];

  const entries: [string, string | string[]][] = [];
  for (const [key, val] of Object.entries(query)) {
    if (val === undefined || val === null) continue;

    if (Array.isArray(val)) {
      const items = val.filter((v) => v !== undefined && v !== null).map(serializeQueryValue);
      if (items.length > 0) entries.push([key, items]);
      continue;
    }

    entries.push([key, serializeQueryValue(val)]);
  }
  return entries;
}

export function buildSearchParams(query: Record<string, unknown> | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of buildQueryEntries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, value);
    }
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export type HeaderValue =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

export function resolveHeaders(
  ...sources: Array<HeaderValue | undefined>
): Promise<Record<string, string>> | Record<string, string> {
  const merge = (list: Array<Record<string, string> | undefined>) =>
    Object.assign({}, ...list.filter((s): s is Record<string, string> => Boolean(s)));

  if (!sources.some((s) => typeof s === "function")) {
    return merge(sources as Array<Record<string, string> | undefined>);
  }

  return Promise.all(sources.map(async (s) => (typeof s === "function" ? s() : s))).then(merge);
}
