import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/items/:id").handler(({ req, state }) => {
  return json({ id: req.params.id, currentItemId: state.currentItemId });
});
