import { mcp } from "@trelon/mcp";
import { openapi } from "@trelon/openapi";
import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t
  .get("/users")
  .meta(openapi({ summary: "List users", tags: ["Users"] }))
  .meta(mcp.tool())
  .handler((_ctx) => {
    return json({ ok: true });
  });
