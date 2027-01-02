import type { InertiaPageObject } from "./types.js";

const BIG_INT_MARKER = "$bigint";

function replaceBigInt(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") {
    return { [BIG_INT_MARKER]: value.toString() };
  }
  return value;
}

/**
 * Serializes an Inertia page object, matching `@inertiajs/core/json`'s `{ $bigint }` marker and
 * `preserveBigIntegers: true` flag only when serialization encounters a `bigint`.
 */
export function stringifyPage(page: InertiaPageObject): string {
  try {
    return JSON.stringify(page);
  } catch (error) {
    try {
      return JSON.stringify({ ...page, preserveBigIntegers: true }, replaceBigInt);
    } catch {
      throw error;
    }
  }
}

/** Escapes serialized JSON for safe embedding inside `<script type="application/json">`. */
export function escapeJsonForHtml(json: string): string {
  return json.replaceAll("/", "\\/").replaceAll("<", "\\u003c");
}
