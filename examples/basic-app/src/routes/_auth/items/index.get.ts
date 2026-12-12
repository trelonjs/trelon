import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/items").handler(() => {
  return json({ items: ["item-1", "item-2"] });
});
