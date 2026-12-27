---
"@trelon/router": minor
"@trelon/cli": minor
"@trelon/openapi": minor
"@trelon/mcp": minor
"@trelon/plugin": minor
"create-trelon": minor
---

Holistic pre-1.0 server entry and plugin refactor:

- **`@trelon/router`**: Replace `defineTrelon()` / `t.app()` / `createTrelonApp()` with `defineTrelonServer(manifest, options)` in `@trelon/router/server`. Infer `notFound`'s `ctx` directly from `options.context`, export `InferContext<T>`, expose `TRELON_BASE_PATH` on returned apps for wrapper dispatch without regex scanning, remove `mountNodeHost` / `mountFetchHost`, and remove `@trelon/router/server/serve`, `@trelon/router/server/serve/node`, and the `srvx` dependency (use `srvx` / `srvx/node` directly).
- **`@trelon/cli`**: Emit pure data and type `routes.gen.ts` manifests (no app creation, no `trelon.ts` import, no `runtimePlugins` injection). Derive `AppContext` via `import type { context } from "../context.js"` when `context.ts` exists. Replace `app` / `serve` config options with `context` and `server`.
- **`@trelon/openapi`**: Separate build-time and runtime configuration. Move `specPath`, `docsPath`, and `scalar` out of `@trelon/openapi/plugin` (removing `assertSerializableScalarOptions`), add `pathPrefix` and `hasOnError`, export `defineOpenApiPlugin()` from `@trelon/openapi/runtime`, and generate `openapi.gen.ts` as a typed factory invoked in `src/server.ts`.
- **`@trelon/mcp`**: Remove `@trelon/mcp/plugin`; mount `serveMcp()` directly in `src/server.ts`.
- **`@trelon/plugin`**: Standardize on a universal `src/server.ts` entry across Vite and Nitro (failing loudly when missing), remove `host.ts` and `readBasePath()`, split the Vite 8 Environment API plugin into modular `src/vite/*` files, depend on `srvx` directly (emitting direct `srvx` / `srvx/static` imports and using `srvx/loader` in preview), and preserve zero-`h3`/zero-`rou3` Nitro standalone builds across API, SPA, and SSR apps.
- **`create-trelon`**: Scaffold `src/server.ts` + `src/context.ts`, compose hosts directly inside `src/server.ts` (importing `toFetchHandler` from `srvx/node` and adding `srvx` for Node hosts), remove TanStack Start's unnecessary `src/routes/api/$.tsx`, and default Vite SPAs to standalone Nitro mode.
