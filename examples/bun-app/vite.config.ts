import { trelon } from "@trelon/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon({ nitro: { preset: "bun" } })],
});
