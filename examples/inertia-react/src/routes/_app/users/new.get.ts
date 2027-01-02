import { render } from "@trelon/inertia";
import { t } from "@trelon/router";

export default t.get("/users/new").handler(() =>
  render("Users/Form", {
    mode: "create" as const,
    defaults: { name: "", email: "" },
  }),
);
