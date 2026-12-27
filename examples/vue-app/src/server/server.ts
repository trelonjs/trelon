import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

export default defineTrelon(routeManifest, {
  basePath: "/api",
  context,
});

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}
