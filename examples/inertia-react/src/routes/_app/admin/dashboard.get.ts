import { render } from "@trelon/inertia";
import { t } from "@trelon/router";

import { users } from "../../../store.js";

export default t.get("/admin/dashboard").handler(() =>
  render("Admin/Dashboard", {
    totalUsers: users.length,
  }),
);
