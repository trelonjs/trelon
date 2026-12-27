import { defineTrelon } from "@trelon/router/server";
import { Hono } from "hono";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const api = defineTrelon(routeManifest, {
  basePath: "/api",
  context,
  notFound: ({ req }) => Response.json({ message: `Not Found: ${req.url}` }, { status: 404 }),
});

const host = new Hono();

host.get("/host", (c) => c.json({ message: "Hello, from Host!" }));
host.all("/api", (c) => api.fetch(c.req.raw));
host.all("/api/*", (c) => api.fetch(c.req.raw));

export default host;

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}
