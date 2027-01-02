import { render } from "@trelon/inertia";
import { t } from "@trelon/router";

import { users } from "../../../store.js";

export default t.get("/users").handler(() =>
  render("Users/Index", {
    users,
  }),
);
