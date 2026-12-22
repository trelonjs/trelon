import { defineConfig } from "@trelon/cli";
import { mcp } from "@trelon/mcp/plugin";
import { openapi } from "@trelon/openapi/plugin";

export default defineConfig({
  serverDir: "src",
  routesDir: "routes",
  outputDir: ".trelon",
  app: "trelon.ts",
  plugins: [
    openapi({
      title: "Trelon Basic App API",
      version: "0.0.1",
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
        },
      },
    }),
    mcp({
      name: "Trelon Basic App",
      version: "0.0.1",
    }),
  ],
});
