import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/").handler(() => {
  return json({ message: "Welcome to Trelon!" });
});
