import { notFound } from "@trelon/router/reply";
import { defineTrelonServer } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";

export default defineTrelonServer(routeManifest, {
  basePath: "/api",
  notFound: () => notFound({ message: "Not Found" }),
});
