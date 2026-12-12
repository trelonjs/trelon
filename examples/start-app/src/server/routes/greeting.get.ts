import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/greeting").handler((_ctx) => {
  return json({ greeting: "Hello from trelon inside TanStack Start!" });
});
