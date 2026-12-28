import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/").handler(({ ctx }) => {
  return json({ message: "Hello from Trelon!", requestId: ctx.requestId });
});
