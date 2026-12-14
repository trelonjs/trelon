import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "router",
    dir: "./tests",
    benchmark: {
      include: ["bench/**/*.bench.ts"],
    },
    environment: "node",
    globals: true,
    watch: false,
  },
});
