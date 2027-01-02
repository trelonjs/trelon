import { render } from "@trelon/inertia";
import { t } from "@trelon/router";
import { notFound } from "@trelon/router/reply";
import { z } from "zod";

import { users } from "../../../../store.js";

export default t
  .get("/users/:id/edit")
  .params(z.object({ id: z.coerce.number().int().positive() }))
  .handler(({ req }) => {
    const user = users.find((entry) => entry.id === req.params.id);
    if (!user) return notFound({ error: "User not found" });
    return render("Users/Form", {
      mode: "edit" as const,
      user,
    });
  });
