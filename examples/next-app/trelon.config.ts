import { defineConfig } from "@trelon/cli";

export default defineConfig({
  serverDir: "src/server",
  routesDir: "routes",
  outputDir: ".trelon",
  server: "server.ts",
  extension: false,
});
