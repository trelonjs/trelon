import { HTTP_METHODS, type HttpMethodName } from "@trelon/utils";

export type { HttpMethodName };

export type ClientMethodKey = `$${Lowercase<HttpMethodName>}`;

export const CLIENT_METHODS = new Set<string>(
  HTTP_METHODS.map((method) => `$${method.toLowerCase()}`),
);
