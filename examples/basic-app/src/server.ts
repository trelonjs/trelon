import { defineMcpPlugin } from "@trelon/mcp";
import { defineOpenApiPlugin } from "@trelon/openapi";
import { defineTrelon } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const app = defineTrelon(routeManifest, {
  context,
  plugins: [
    defineOpenApiPlugin(() => import("./.trelon/openapi.json", { with: { type: "json" } })),
    defineMcpPlugin({
      name: "Trelon Basic App",
      version: "0.0.1",
    }),
  ],
});

app.get("/host", (c) => c.text("Hello, world!"));

export default app;

declare module "@trelon/router" {
  interface RouterRegister {
    AppContext: typeof context.$Infer;
  }
}
