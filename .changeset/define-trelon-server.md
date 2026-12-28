---
"@trelon/router": minor
"@trelon/cli": minor
"@trelon/openapi": minor
"@trelon/mcp": minor
"@trelon/plugin": minor
"create-trelon": minor
---

Holistic pre-1.0 server entry and plugin refactor:

- **`@trelon/router`**: Replace the old `defineTrelon()` builder / `t.app()` / `createTrelonApp()` with `defineTrelon(manifest, options)` in `@trelon/router/server`. Infer `notFound`'s `ctx` directly from `options.context`, expose `$Infer` on `ContextDefinition` (removing `InferContext<T>`), expose `TRELON_BASE_PATH` on returned apps for wrapper dispatch without regex scanning, remove `mountNodeHost` / `mountFetchHost`, and remove `@trelon/router/server/serve`, `@trelon/router/server/serve/node`, and the `srvx` dependency (use `srvx` / `srvx/node` directly).
- **`@trelon/cli`**: Emit pure route/layout data and type `routes.gen.ts` manifests (no app creation, no `trelon.ts` import, no `runtimePlugins` injection, no `AppContext` or `context.ts` import). Replace `app` / `serve` config options with `server` (apps with a context register `AppContext: typeof context.$Infer` via `declare module "@trelon/router"` in `src/server.ts`).
- **`@trelon/openapi`**: Separate build-time and runtime configuration. Move `specPath`, `docsPath`, and `scalar` out of `@trelon/openapi/plugin` (removing `assertSerializableScalarOptions`), add `pathPrefix` and `hasOnError`, emit `.trelon/openapi.json` without generating `openapi.gen.ts`, and export `defineOpenApiPlugin()` directly from `@trelon/openapi` (removing the `@trelon/openapi/runtime` subpath).
- **`@trelon/mcp`**: Remove `@trelon/mcp/plugin` and `@trelon/mcp/runtime`; export `defineMcpPlugin()` and `McpRegistrar` directly from `@trelon/mcp` to mount in `src/server.ts`, and move `@modelcontextprotocol/server` to `dependencies`.
- **`@trelon/plugin`**: Standardize on a universal `src/server.ts` entry across Vite and Nitro (failing loudly in Vite/Nitro production builds when missing), remove `host.ts`, `readBasePath()`, and the `standalone` option, add `mode?: "auto" | "codegen"` (auto-detecting fullstack meta-frameworks like TanStack Start, Next.js, Nuxt, SvelteKit, and React Router to stay in pure codegen mode), emit `dist/server/index.mjs` (pure Fetch handler, no `.trelon/serve.ts` shim) for plain Vite API/SPA builds served with `srvx`, and register a lightweight `basePath`-scoped Nitro middleware handler without `#nitro/virtual/app` overrides.
- **`create-trelon`**: Scaffold `src/server.ts` + `src/context.ts`, compose hosts directly inside `src/server.ts` (importing `toFetchHandler` from `srvx/node` and adding `srvx` for Node hosts), keep TanStack Start's `src/routes/api/$.tsx` forwarding to `src/server/server.ts`, and configure Vite SPAs cleanly with Nitro or `srvx`.
