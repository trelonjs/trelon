import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/posts/:category?").handler(async ({ req }) => {
  return json({ category: req.params.category ?? "all" });
});
