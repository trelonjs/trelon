import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "create-trelon",
    dir: "./tests",
    environment: "node",
    globals: true,
    watch: false,
  },
});
