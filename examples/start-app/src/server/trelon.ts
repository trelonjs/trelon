import { defineTrelon } from "@trelon/router";
import { notFound } from "@trelon/router/reply";

export default defineTrelon()
  .basePath("/api")
  .notFound(() => notFound({ message: "Not Found" }));
