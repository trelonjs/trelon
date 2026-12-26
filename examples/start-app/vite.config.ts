import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { trelon } from "@trelon/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    trelon({ standalone: false }),
    tanstackStart({ router: { quoteStyle: "double", semicolons: true } }),
    viteReact(),
    nitro(),
  ],
});
