import { t } from "@trelon/router";
import { created } from "@trelon/router/reply";
import { z } from "zod";

import { createItem } from "../../services/items.js";

export default t
  .post("/items")
  .body(z.object({ title: z.string().trim().min(1) }))
  .handler(({ req, ctx }) => {
    const item = createItem(req.body.title);

    return created(
      { item, requestId: ctx.requestId },
      { headers: { Location: `/api/items/${item.id}` } },
    );
  });
