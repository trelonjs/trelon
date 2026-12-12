import { HTTP_METHODS, type HttpMethodName } from "@trelon/utils";

export type { HttpMethodName };

export type ClientMethodKey = `$${Lowercase<HttpMethodName>}`;

export const METHOD_MAP = Object.fromEntries(
  HTTP_METHODS.map((method) => [method, `$${method.toLowerCase()}`]),
) as Record<HttpMethodName, ClientMethodKey>;

export const CLIENT_METHODS = new Set<string>(Object.values(METHOD_MAP));

export const CLIENT_TO_HTTP: Record<ClientMethodKey, string> = Object.fromEntries(
  Object.entries(METHOD_MAP).map(([http, client]) => [client, http]),
) as Record<ClientMethodKey, string>;
