import { mcp } from "@trelon/mcp";
import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t
  .get("/posts/:category?")
  .meta(mcp.tool())
  .handler(async ({ req }) => {
    return json({ category: req.params.category ?? "all" });
  });
