import type { Context } from "hono";

import type { NextFunction } from "../types.js";

/** Forwards Hono's verified JWT claims into Trelon state as `jwtPayload` downstream. */
export function jwtPayloadRefine<TClaims>() {
  return (c: Context, next: NextFunction) =>
    next({ jwtPayload: c.get("jwtPayload") as TClaims });
}
