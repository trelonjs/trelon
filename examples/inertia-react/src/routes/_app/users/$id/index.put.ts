import { flash } from "@trelon/inertia";
import { t } from "@trelon/router";
import { notFound, redirect } from "@trelon/router/reply";
import { z } from "zod";

import { users } from "../../../../store.js";

export default t
  .put("/users/:id")
  .params(z.object({ id: z.coerce.number().int().positive() }))
  .body(
    z.object({
      name: z.string().min(2, "Name must be at least 2 characters."),
      email: z.string().email("Please enter a valid email address."),
    }),
  )
  .handler(({ req }) => {
    const user = users.find((entry) => entry.id === req.params.id);
    if (!user) return notFound({ error: "User not found" });
    user.name = req.body.name;
    user.email = req.body.email;
    return flash(redirect("/users"), { toast: `Updated ${user.name}.` });
  });
