import { existsSync, readFileSync } from "node:fs";

import { notFound } from "@trelon/router/reply";
import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const app = defineTrelon(routeManifest, {
  basePath: "/api",
  context,
  notFound: () => notFound({ message: "Not Found" }),
});

// Serve the built SPA shell for client-side deep links (e.g. GET /about).
// Registered after defineTrelon so /api/* still returns JSON 404s.
const indexHtml = new URL("../client/index.html", import.meta.url);
if (existsSync(indexHtml)) {
  const html = readFileSync(indexHtml, "utf8");
  app.get("*", (c) => c.html(html));
}

export default app;

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}
