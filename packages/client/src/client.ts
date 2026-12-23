import {
  HTTP_METHODS,
  joinRoutePath,
  stripTrailingSlashes,
  type HttpMethodName,
} from "@trelon/utils";

import type {
  Client,
  ClientMethodName,
  ClientResponse,
  CreateClientOptions,
  UntypedClientArgs,
} from "./types.js";
import { buildUrl, CLIENT_PREFIX_KEY, resolveHeaders } from "./url.js";

function encodeBody(
  method: HttpMethodName,
  inputBody: unknown,
  headers: Record<string, string>,
): BodyInit | undefined {
  if (method === "GET" || inputBody === undefined) return undefined;

  if (inputBody instanceof FormData) {
    // Let fetch set multipart/form-data boundary automatically.
    return inputBody;
  }

  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");

  if (inputBody instanceof URLSearchParams) {
    if (!hasContentType) headers["Content-Type"] = "application/x-www-form-urlencoded";
    return inputBody;
  }

  if (
    typeof inputBody === "string" ||
    inputBody instanceof Blob ||
    inputBody instanceof ArrayBuffer ||
    ArrayBuffer.isView(inputBody)
  ) {
    return inputBody as BodyInit;
  }

  if (!hasContentType) headers["Content-Type"] = "application/json";
  return JSON.stringify(inputBody);
}

async function executeRequest(
  options: CreateClientOptions,
  method: HttpMethodName,
  path: string,
  args: UntypedClientArgs = {},
): Promise<ClientResponse<any>> {
  const url = buildUrl(options.baseUrl ?? "", path, args.param, args.query);
  const headers = await resolveHeaders(options.headers, args.headers);
  const body = encodeBody(method, args.body, headers);

  const init: RequestInit = {
    ...args.init,
    method,
    headers,
  };
  if (body !== undefined) init.body = body;

  const fetchImpl = args.fetch ?? options.fetch ?? globalThis.fetch;
  const onRequest = args.onRequest ?? options.onRequest;
  const onResponse = args.onResponse ?? options.onResponse;

  const finalize = async (res: Response, req?: Request): Promise<ClientResponse<any>> => {
    if (!onResponse) return res;
    const intercepted = await onResponse(res, req ?? new Request(url, init));
    return intercepted instanceof Response ? intercepted : res;
  };

  if (onRequest) {
    const intercepted = await onRequest(new Request(url, init));
    if (intercepted instanceof Response) return intercepted;
    if (intercepted instanceof Request) {
      return finalize(await fetchImpl(intercepted), intercepted);
    }
    return finalize(await fetchImpl(url, init));
  }

  return finalize(await fetchImpl(url, init));
}

function createVerbClient(options: CreateClientOptions, prefix: string): Record<string, unknown> {
  const client: Record<string, unknown> = {
    route: (nextPrefix: string) => createVerbClient(options, joinRoutePath(prefix, nextPrefix)),
  };

  Object.defineProperty(client, CLIENT_PREFIX_KEY, { value: prefix });

  for (const method of HTTP_METHODS) {
    const key = method.toLowerCase() as ClientMethodName;
    client[key] = (path: string, args?: UntypedClientArgs) =>
      executeRequest(options, method, joinRoutePath(prefix, path), args);
  }

  return client;
}

export function createClient<TApp = never>(options: CreateClientOptions = {}): Client<TApp> {
  const clientOptions: CreateClientOptions = {
    ...options,
    baseUrl: stripTrailingSlashes(options.baseUrl ?? ""),
  };

  return createVerbClient(clientOptions, "") as Client<TApp>;
}
