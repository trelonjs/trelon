import { defineConfig } from "@trelon/cli";
import { openapi } from "@trelon/openapi/plugin";

export default defineConfig({
  serverDir: "src",
  routesDir: "routes",
  outputDir: ".trelon",
  context: "context.ts",
  server: "server.ts",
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
  ],
});
