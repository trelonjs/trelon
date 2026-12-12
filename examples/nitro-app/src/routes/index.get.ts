import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/").handler(({ state }) => {
  return json({ message: "Hello from Trelon + Nitro!", appName: state.appName });
});
