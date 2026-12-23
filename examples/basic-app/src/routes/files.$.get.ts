import { mcp } from "@trelon/mcp";
import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import z from "zod";

export default t
  .get("/files/*")
  .meta(mcp.tool())
  .query(z.object({ foo: z.string().optional() }))
  .handler(async ({ req, state }) => {
    return json({
      message: "Hello from /files/*",
      splat: req.params._splat,
      segment: state.segment,
      q: req.query,
    });
  });
