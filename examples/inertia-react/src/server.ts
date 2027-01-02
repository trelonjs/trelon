import { defineInertiaPlugin } from "@trelon/inertia";
import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { renderPage } from "./ssr.js";

export default defineTrelon(routeManifest, {
  plugins: [defineInertiaPlugin({ render: renderPage })],
});
