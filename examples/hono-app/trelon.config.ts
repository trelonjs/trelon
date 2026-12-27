import { defineConfig } from "@trelon/cli";

export default defineConfig({
  serverDir: "src",
  routesDir: "routes",
  outputDir: ".trelon",
  context: "context.ts",
  server: "server.ts",
});
