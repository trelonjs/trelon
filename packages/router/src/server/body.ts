import type { Context } from "hono";

import { UnsupportedMediaTypeError, type BodyMode } from "../shared/media.js";

function parseMediaType(contentType: string | null | undefined): [string, string] | null {
  if (!contentType) return null;
  const semicolon = contentType.indexOf(";");
  const media = (semicolon === -1 ? contentType : contentType.slice(0, semicolon))
    .trim()
    .toLowerCase();
  const slash = media.indexOf("/");
  if (slash === -1) return null;
  return [media.slice(0, slash), media.slice(slash + 1)];
}

function detectBodyMode(media: [string, string] | null): BodyMode | undefined {
  if (!media) return undefined;
  const [type, subtype] = media;
  if (type === "application" && (subtype === "json" || subtype.endsWith("+json"))) return "json";
  if (type === "multipart" && subtype === "form-data") return "form";
  if (type === "application" && subtype === "x-www-form-urlencoded") return "urlencoded";
  if (type === "text") return "text";
  return undefined;
}

function matchesMode(expected: BodyMode, detected: BodyMode | undefined): boolean {
  if (expected === "raw") return true;
  if (expected === "form") return detected === "form" || detected === "urlencoded";
  return detected === expected;
}

function readBody(c: Context, mode: BodyMode): unknown | Promise<unknown> {
  switch (mode) {
    case "json":
      return c.req.json();
    case "form":
    case "urlencoded":
      return c.req.parseBody({ all: true });
    case "text":
      return c.req.text();
    case "raw":
      return c.req.raw;
  }
}

export async function extractBody(c: Context, mode?: BodyMode): Promise<unknown> {
  if (c.req.method === "GET" || c.req.method === "HEAD") return undefined;

  const rawContentType = c.req.header("content-type");
  if (mode === "json" && rawContentType === "application/json") {
    return c.req.json();
  }

  const detected = detectBodyMode(parseMediaType(rawContentType));
  if (mode !== undefined) {
    if (!matchesMode(mode, detected)) {
      throw new UnsupportedMediaTypeError(
        `Unsupported Media Type: expected ${mode} payload, received ${rawContentType || "none"}`,
      );
    }
    return readBody(c, mode);
  }

  return detected ? readBody(c, detected) : undefined;
}
