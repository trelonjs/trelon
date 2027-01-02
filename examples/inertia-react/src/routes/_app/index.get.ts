import { defer, once, optional, render } from "@trelon/inertia";
import { t } from "@trelon/router";

import { users } from "../../store.js";

export default t.get("/").handler(() =>
  render("Home", {
    heading: "Trelon + Inertia v3 + Nitro",
    stats: defer(() => ({ usersCount: users.length, uptime: "99.9%" })),
    note: optional(() => "Loaded only via partial reload"),
    regions: once(() => ["us-east", "eu-west", "ap-south"]),
  }),
);
