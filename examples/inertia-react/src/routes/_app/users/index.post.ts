import { flash } from "@trelon/inertia";
import { t } from "@trelon/router";
import { redirect } from "@trelon/router/reply";
import { z } from "zod";

import { users } from "../../../store.js";

export default t
  .post("/users")
  .body(
    z.object({
      name: z.string().min(2, "Name must be at least 2 characters."),
      email: z.string().email("Please enter a valid email address."),
    }),
  )
  .handler(({ req }) => {
    const nextId = users.reduce((max, u) => Math.max(max, u.id), 0) + 1;
    users.push({ id: nextId, name: req.body.name, email: req.body.email });
    return flash(redirect("/users"), { toast: `Created ${req.body.name}.` });
  });
