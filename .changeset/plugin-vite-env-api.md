---
"@trelon/router": minor
"@trelon/plugin": minor
"create-trelon": minor
---

Rewrite `@trelon/plugin` around the Vite 8 Environment API and a thin bundler-agnostic `unplugin` core:

- Replace `src/plugin.ts` with `src/core.ts` (manifest session lifecycle + unplugin adapters) and `src/vite.ts` (Nitro-mirroring Vite 8 `buildEnvironments` loop emitting `dist/client` and `dist/server/serve.mjs` via `srvx` + Hono + `staticMiddleware`).
- Remove `serve` option and `FULL_STACK_PLUGIN_NAME` regex sniffing from `@trelon/plugin`. Without `nitro()`, Trelon is the outer server; with `nitro()`, Nitro owns the outer server (`standalone: true` bypasses Nitro internals; `standalone: false` mounts Trelon as a fetch handler scoped to `basePath` when no host pass-through server is present).
- Share the `ManifestSession` between `@trelon/plugin/vite` and Nitro so dev/build never run duplicate watchers.
- Re-export `sendNodeResponse` and `staticMiddleware` from `@trelon/router/server/serve/node`.
