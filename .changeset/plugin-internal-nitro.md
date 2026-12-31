---
"@trelon/plugin": patch
"create-trelon": patch
---

`@trelon/plugin/vite` now includes Nitro 3 out of the box, so API-only and Vite SPA apps only need `plugins: [trelon()]` (no separate `nitro()` plugin or `nitro.config.ts`). Pass preset overrides via `trelon({ nitro: { preset: "..." } })`. When you add your own `nitro()` plugin or a fullstack framework, Trelon steps back and lets it own the server (and ignores `trelon({ nitro })`). API-only apps with explicit `nitro()` mount `src/server.ts` automatically; apps with a frontend or fullstack framework mount `app.fetch(request)` on an API route.

Removed the `standalone` option, non-Nitro Vite server plumbing, and the direct `srvx` dependency. Simplified `create-trelon` API-only and Vite SPA scaffolds to use built-in Nitro directly.
