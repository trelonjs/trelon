import { defineTrelon } from "@trelon/router";
import { notFound } from "@trelon/router/reply";

import { context } from "./context";

export default defineTrelon()
  .basePath("/api")
  .context(context)
  .notFound(() => notFound({ message: "Not Found" }));
