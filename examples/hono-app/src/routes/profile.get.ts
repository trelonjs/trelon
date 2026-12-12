import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/profile").handler(({ state }) => {
  return json({ ok: "profile", userId: state.userId });
});
