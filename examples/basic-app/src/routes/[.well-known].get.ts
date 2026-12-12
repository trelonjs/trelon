import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/.well-known").handler((_ctx) => {
  return json({ ok: true });
});
