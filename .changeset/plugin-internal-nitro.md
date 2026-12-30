---
"@trelon/plugin": minor
---

Wrap Nitro 3 (`nitro/vite`) directly inside `@trelon/plugin/vite` while keeping `standalone: true` (zero H3/rou3), automatic deduplication when users pass an explicit `nitro()` plugin, `spa` auto-inference for Inertia plugins (`@inertiajs/vite` / `@trelon/inertia`), automatic `build.manifest: true` when `spa: false` with `index.html`, and `#trelon/virtual/html-template`. Removed the redundant non-Nitro Vite dev/build/preview server plumbing, `runtime/vite-client.ts`, and direct `srvx` dependency.
