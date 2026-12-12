/**
 * Response-format wire values shared by the `@trelon/router` reply helpers (which stamp them)
 * and `@trelon/client` (which decodes them).
 */

export type ResponseFormat = "json" | "text" | "html" | "binary" | "stream" | "redirect";

/** Carries `_format` across the HTTP wire so clients decode accurately without guessing MIME. */
export const RESPONSE_FORMAT_HEADER = "x-trelon-format";

const RESPONSE_FORMATS: ReadonlySet<ResponseFormat> = new Set([
  "json",
  "text",
  "html",
  "binary",
  "stream",
  "redirect",
]);

export function isResponseFormat(value: unknown): value is ResponseFormat {
  return typeof value === "string" && RESPONSE_FORMATS.has(value as ResponseFormat);
}
