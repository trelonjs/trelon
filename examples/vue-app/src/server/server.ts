import { defineTrelonServer } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

export default defineTrelonServer(routeManifest, {
  basePath: "/api",
  context,
});
