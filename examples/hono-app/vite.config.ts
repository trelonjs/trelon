import { trelon } from "@trelon/plugin/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon({ standalone: false }), nitro()],
});
