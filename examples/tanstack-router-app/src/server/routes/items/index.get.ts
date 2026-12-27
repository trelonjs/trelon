import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

import { listItems } from "../../services/items.js";

export default t.get("/items").handler(({ ctx }) => {
  return json({ items: listItems(), requestId: ctx.requestId });
});
