import { mcp } from "@trelon/mcp";
import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t
  .get("/.well-known")
  .meta(mcp.tool())
  .handler((_ctx) => {
    return json({ ok: true });
  });
