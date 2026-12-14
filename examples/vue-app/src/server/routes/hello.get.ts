import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/hello").handler(async () => {
  return json({ message: "Hello from /hello" });
});
