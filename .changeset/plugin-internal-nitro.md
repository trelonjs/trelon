---
"@trelon/plugin": patch
"create-trelon": patch
---

Wrap Nitro 3 (`nitro/vite`) directly inside `@trelon/plugin/vite` while keeping `standalone: true` (zero H3/rou3), automatic deduplication when users pass an explicit `nitro()` plugin (in either plugin order), `spa` auto-inference for Inertia plugins (`@inertiajs/vite` / `@trelon/inertia`), automatic `build.manifest: true` when `spa: false` with `index.html`, and `#trelon/virtual/html-template`. Removed the redundant non-Nitro Vite dev/build/preview server plumbing, `runtime/vite-client.ts`, and direct `srvx` dependency. Simplified `create-trelon` API-only and Vite SPA scaffolds to rely on built-in Nitro without emitting `nitro.config.ts` or an explicit `nitro()` plugin (keeping explicit Nitro for TanStack Start where Trelon runs in codegen-only mode).
