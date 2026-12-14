import { defineConfig } from "@trelon/cli";

export default defineConfig({
  serverDir: "src/server",
  routesDir: "routes",
  outputDir: ".trelon",
  app: "trelon.ts",
  extension: false,
});
