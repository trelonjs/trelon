import inertia from "@inertiajs/vite";
import { trelon } from "@trelon/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [trelon(), inertia({ ssr: false }), react()],
});
