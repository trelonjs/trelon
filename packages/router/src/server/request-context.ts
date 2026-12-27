import type { Context } from "hono";

import type { MiddlewareArgs, TrelonRequest } from "../types.js";

/** Internal runtime context bag shared between `defineTrelonServer`, `pipeline`, and `layout`. */
export interface InternalRequestContext {
  context?: Context | undefined;
  state: Record<string, unknown>;
  services: Record<string, unknown>;
  [key: string]: unknown;
}

export function getHonoContext(ctx: Record<string, unknown>): Context | undefined {
  return (ctx as { context?: Context | undefined }).context;
}

/** Mutates a middleware layer's args in place so per-layer `_splat` views add zero allocations. */
export function assignMiddlewareRequest(cx: MiddlewareArgs, req: TrelonRequest): void {
  const target = cx as { req: TrelonRequest<any, any, any>; params?: unknown };
  target.req = req;
  target.params = req.params;
}
