import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { z } from "zod";

export default t
  .get("/users/:id")
  .params(z.object({ id: z.string().min(1) }))
  .handler(({ req, ctx }) => {
    return json({ id: req.params.id, requestId: ctx.requestId });
  });
