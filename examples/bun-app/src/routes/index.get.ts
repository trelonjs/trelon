import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/").handler((_ctx) => {
  return json({ message: "Welcome to Trelon on Bun!" });
});
