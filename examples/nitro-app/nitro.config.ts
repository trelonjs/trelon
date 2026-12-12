import { trelon } from "@trelon/plugin/nitro";
import { defineConfig } from "nitro/config";

export default defineConfig({
  preset: "node-server",
  modules: [trelon()],
});
