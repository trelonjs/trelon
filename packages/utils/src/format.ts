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

const FORMAT_MEDIA_TYPES: Record<ResponseFormat, string | undefined> = {
  json: "application/json",
  text: "text/plain",
  html: "text/html",
  binary: "application/octet-stream",
  stream: "application/octet-stream",
  redirect: undefined,
};

/** The media type a stamped format is served as; redirects carry no body media type. */
export function mediaTypeFor(format: ResponseFormat): string | undefined {
  return FORMAT_MEDIA_TYPES[format];
}

const BINARY_MEDIA_PREFIXES = [
  "image/",
  "audio/",
  "video/",
  "font/",
  "application/pdf",
  "application/zip",
];

/** Guesses the format of an unstamped response from its Content-Type, defaulting to JSON. */
export function sniffResponseFormat(contentType: string | null | undefined): ResponseFormat {
  const type = (contentType ?? "").toLowerCase();
  if (type.includes("text/event-stream")) return "stream";
  if (type.startsWith("text/html")) return "html";
  if (type.startsWith("text/")) return "text";
  if (type.startsWith("application/json") || type.includes("+json")) return "json";
  if (
    type.startsWith("application/octet-stream") ||
    BINARY_MEDIA_PREFIXES.some((prefix) => type.startsWith(prefix))
  ) {
    return "binary";
  }
  return "json";
}
