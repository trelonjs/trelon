import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/hello").handler((_ctx) => {
  return json({
    greeting: `Hello, World!`,
    from: "trelon",
  });
});
