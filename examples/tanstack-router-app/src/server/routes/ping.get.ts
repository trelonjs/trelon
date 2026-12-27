import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/ping").handler(({ ctx }) => {
  return json({ ok: true, requestId: ctx.requestId });
});
