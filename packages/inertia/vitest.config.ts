import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "inertia",
    dir: "./tests",
    environment: "node",
    globals: true,
    watch: false,
  },
});
