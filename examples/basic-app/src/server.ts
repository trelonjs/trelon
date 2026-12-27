import { serveMcp } from "@trelon/mcp/runtime";
import { defineTrelon } from "@trelon/router/server";

import openapiPlugin from "./.trelon/openapi.gen.js";
import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

const app = defineTrelon(routeManifest, {
  context,
  plugins: [
    openapiPlugin(),
    serveMcp({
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
