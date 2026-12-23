import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "mcp",
    dir: "./tests",
    environment: "node",
    globals: true,
    watch: false,
  },
});
