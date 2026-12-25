import { isResponseFormat, RESPONSE_FORMAT_HEADER, sniffResponseFormat } from "@trelon/utils";

import type { ClientResponseFormat, SuccessStatusCode } from "./types.js";

export type SafeSuccess<TData> = {
  readonly isSuccess: true;
  readonly data: TData;
  readonly error: undefined;
  readonly status: SuccessStatusCode;
  readonly response: Response;
};

export type SafeFailure<TError = unknown> = {
  readonly isSuccess: false;
  readonly data: undefined;
  readonly error: TError;
  readonly status: number;
  readonly response: Response;
};

export type SafeResult<TData, TError = unknown> = SafeSuccess<TData> | SafeFailure<TError>;

type ResponseOf<T> = T extends Promise<infer R> ? R : T;

type DecodedJson<TData> = [null] extends [TData] ? TData | undefined : TData;

type DecodedData<TData, TFormat> = TFormat extends "binary"
  ? Blob
  : TFormat extends "text" | "html"
    ? string
    : TFormat extends "stream"
      ? ReadableStream<Uint8Array> | null
      : TFormat extends "redirect"
        ? undefined
        : DecodedJson<TData>;

export type SafeData<T> =
  ResponseOf<T> extends { readonly _data?: infer Data; readonly _format?: infer Format }
    ? [Data] extends [never]
      ? unknown
      : DecodedData<Data, Format>
    : unknown;

function detectFormat(response: Response): ClientResponseFormat {
  const header = response.headers.get(RESPONSE_FORMAT_HEADER);
  if (isResponseFormat(header)) return header;

  const stamped = (response as { _format?: ClientResponseFormat })._format;
  if (stamped) return stamped;

  return sniffResponseFormat(response.headers.get("content-type"));
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function decode(response: Response, format: ClientResponseFormat): Promise<unknown> {
  switch (format) {
    case "text":
    case "html":
      return response.text();
    case "binary":
      return response.blob();
    case "stream":
      return response.body;
    case "redirect":
      return undefined;
    default:
      return response.status === 204 ? undefined : parseJson(response);
  }
}

async function decodeError(response: Response): Promise<unknown> {
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) return undefined;
  return parseJson(response);
}

export async function decodeResponse<TData = unknown>(
  response: Response,
): Promise<SafeResult<TData, unknown>> {
  if (response.ok) {
    return {
      isSuccess: true,
      data: (await decode(response, detectFormat(response))) as TData,
      error: undefined,
      status: response.status as SuccessStatusCode,
      response,
    };
  }

  return {
    isSuccess: false,
    data: undefined,
    error: await decodeError(response),
    status: response.status,
    response,
  };
}

/** Splits a client call into success/failure; transport errors still reject. */
export async function safe<TRequest extends Promise<any>>(
  request: TRequest,
): Promise<SafeResult<SafeData<TRequest>, unknown>> {
  return decodeResponse<SafeData<TRequest>>((await request) as Response);
}
