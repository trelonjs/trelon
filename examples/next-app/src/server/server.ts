import { notFound } from "@trelon/router/reply";
import { defineTrelonServer } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen";
import { context } from "./context";

export default defineTrelonServer(routeManifest, {
  basePath: "/api",
  context,
  notFound: () => notFound({ message: "Not Found" }),
});
