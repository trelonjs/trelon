import { isPlainObjectOrArray, RESPONSE_FORMAT_HEADER, type ResponseFormat } from "@trelon/utils";

import { withDefaultHeaders } from "./headers.js";

export type { ResponseFormat } from "@trelon/utils";

export interface TypedResponse<
  T = unknown,
  TStatus extends number = number,
  TFormat extends ResponseFormat = "json",
> extends Response {
  readonly _data?: T;
  readonly _status?: TStatus;
  readonly _format?: TFormat;
  json: TFormat extends "json" ? () => Promise<T> : never;
  text(): TFormat extends "text" | "html"
    ? Promise<T extends string ? T : string>
    : Promise<string>;
}

export type ExtractStatus<
  TDefault extends number,
  TInit extends ResponseInit | undefined,
> = TInit extends { status: infer S extends number } ? S : TDefault;

export type FormatOf<T> = unknown extends T
  ? "json"
  : [T] extends [string]
    ? "text"
    : [T] extends [Blob | ArrayBuffer | ArrayBufferView]
      ? "binary"
      : [T] extends [ReadableStream]
        ? "stream"
        : [T] extends [URLSearchParams | FormData]
          ? "text"
          : "json";

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const TEXT_CONTENT_TYPE = "text/plain; charset=utf-8";
const HTML_CONTENT_TYPE = "text/html; charset=utf-8";
const JSON_HEADERS = { "content-type": JSON_CONTENT_TYPE };
const TEXT_HEADERS = { "content-type": TEXT_CONTENT_TYPE };
const HTML_HEADERS = { "content-type": HTML_CONTENT_TYPE };

const isJsonValue = (value: unknown): boolean =>
  isPlainObjectOrArray(value) || typeof value === "number" || typeof value === "boolean";

function classify(data: unknown): { body: BodyInit | null; format: ResponseFormat; json: boolean } {
  if (data === undefined || data === null) return { body: null, format: "json", json: false };
  if (isJsonValue(data)) return { body: JSON.stringify(data), format: "json", json: true };
  if (typeof data === "string") return { body: data, format: "text", json: false };
  if (data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    return { body: data as BodyInit, format: "binary", json: false };
  }
  if (data instanceof ReadableStream) return { body: data, format: "stream", json: false };
  return { body: data as BodyInit, format: "text", json: false };
}

function attachExpando<T, TStatus extends number, TFormat extends ResponseFormat>(
  response: Response,
  data: T,
  status: TStatus,
  format: TFormat,
): TypedResponse<T, TStatus, TFormat> {
  const typed = response as TypedResponse<T, TStatus, TFormat>;
  (typed as any)._data = data;
  (typed as any)._status = status;
  (typed as any)._format = format;
  return typed;
}

export function stamp<T, TStatus extends number, TFormat extends ResponseFormat>(
  response: Response,
  data: T,
  status: TStatus,
  format: TFormat,
): TypedResponse<T, TStatus, TFormat> {
  response.headers.set(RESPONSE_FORMAT_HEADER, format);
  return attachExpando(response, data, status, format);
}

// Fresh plain object per call so Response implementations like srvx's FastResponse can safely keep/mutate init.
function quickResponse<T, TStatus extends number, TFormat extends ResponseFormat>(
  body: BodyInit,
  data: T,
  status: TStatus,
  contentType: string,
  format: TFormat,
): TypedResponse<T, TStatus, TFormat> {
  const response = new Response(body, {
    status,
    headers: { "content-type": contentType, [RESPONSE_FORMAT_HEADER]: format },
  });
  return attachExpando(response, data, status, format);
}

function buildResponse<T, TStatus extends number, TFormat extends ResponseFormat>(
  body: BodyInit | null,
  init: ResponseInit | undefined,
  defaultStatus: number,
  headers: HeadersInit | undefined,
  data: T,
  format: TFormat,
): TypedResponse<T, TStatus, TFormat> {
  const status = (init?.status ?? defaultStatus) as TStatus;
  if (headers === undefined || headers instanceof Headers || Array.isArray(headers)) {
    const response = new Response(body, {
      ...init,
      status,
      ...(headers !== undefined ? { headers } : {}),
    });
    return stamp(response, data, status, format);
  }
  const response = new Response(body, {
    ...init,
    status,
    headers: { ...headers, [RESPONSE_FORMAT_HEADER]: format },
  });
  return attachExpando(response, data, status, format);
}

function createReply<TStatus extends number>(defaultStatus: TStatus) {
  return function <T = unknown, const TInit extends ResponseInit = ResponseInit>(
    data?: T,
    init?: TInit,
  ): TypedResponse<T, ExtractStatus<TStatus, TInit>, FormatOf<T>> {
    const { body, format, json: isJson } = classify(data);
    const headers = isJson ? withDefaultHeaders(init?.headers, JSON_HEADERS) : undefined;
    return buildResponse(body, init, defaultStatus, headers, data as T, format as FormatOf<T>);
  };
}

export function json<T, const TInit extends ResponseInit = ResponseInit>(
  data: T,
  init?: TInit,
): TypedResponse<T, ExtractStatus<200, TInit>, "json"> {
  const payload = JSON.stringify(data);
  if (init === undefined) {
    return quickResponse(
      payload,
      data,
      200 as ExtractStatus<200, TInit>,
      JSON_CONTENT_TYPE,
      "json",
    );
  }
  return buildResponse(
    payload,
    init,
    200,
    withDefaultHeaders(init.headers, JSON_HEADERS),
    data,
    "json",
  );
}

export const ok = createReply(200);
export const created = createReply(201);
export const accepted = createReply(202);

export function noContent<const TInit extends ResponseInit = ResponseInit>(
  init?: TInit,
): TypedResponse<null, ExtractStatus<204, TInit>, "json"> {
  return buildResponse(null, init, 204, undefined, null, "json");
}

export function text<const TInit extends ResponseInit = ResponseInit>(
  data: string,
  init?: TInit,
): TypedResponse<string, ExtractStatus<200, TInit>, "text"> {
  if (init === undefined) {
    return quickResponse(data, data, 200 as ExtractStatus<200, TInit>, TEXT_CONTENT_TYPE, "text");
  }
  return buildResponse(
    data,
    init,
    200,
    withDefaultHeaders(init.headers, TEXT_HEADERS),
    data,
    "text",
  );
}

export function html<const TInit extends ResponseInit = ResponseInit>(
  data: string,
  init?: TInit,
): TypedResponse<string, ExtractStatus<200, TInit>, "html"> {
  if (init === undefined) {
    return quickResponse(data, data, 200 as ExtractStatus<200, TInit>, HTML_CONTENT_TYPE, "html");
  }
  return buildResponse(
    data,
    init,
    200,
    withDefaultHeaders(init.headers, HTML_HEADERS),
    data,
    "html",
  );
}

export function redirect<const TInit extends ResponseInit = ResponseInit>(
  url: string | URL,
  init?: TInit,
): TypedResponse<null, ExtractStatus<302, TInit>, "redirect"> {
  const location = typeof url === "string" ? url : url.toString();
  const headers = new Headers(init?.headers);
  headers.set("location", location);
  return buildResponse(null, init, 302, headers, null, "redirect");
}

export const badRequest = createReply(400);
export const unauthorized = createReply(401);
export const forbidden = createReply(403);
export const notFound = createReply(404);
export const methodNotAllowed = createReply(405);
export const conflict = createReply(409);
export const payloadTooLarge = createReply(413);
export const unprocessable = createReply(422);
export const tooManyRequests = createReply(429);
export const internalServerError = createReply(500);
