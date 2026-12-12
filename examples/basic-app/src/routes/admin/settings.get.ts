import { openapi } from "@trelon/openapi";
import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t
  .get("/admin/settings")
  .meta(
    openapi({
      summary: "Get admin settings",
      description: "Get admin settings",
      tags: ["admin"],
    }),
  )
  .handler(async () => {
    return json({ message: "Hello from /admin/settings" });
  });
