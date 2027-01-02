import { defer, once, optional, render } from "@trelon/inertia";
import { t } from "@trelon/router";

export default t.get("/").handler(() =>
  render("Home", {
    heading: "Trelon + Inertia v3 + Nitro",
    stats: defer(() => ({ usersCount: 2, uptime: "99.9%" })),
    note: optional(() => "Loaded only via partial reload"),
    regions: once(() => ["us-east", "eu-west", "ap-south"]),
  }),
);
