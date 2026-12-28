import { notFound } from "@trelon/router/reply";
import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";

export default defineTrelon(routeManifest, {
  basePath: "/api",
  notFound: () => notFound({ message: "Not Found" }),
});
