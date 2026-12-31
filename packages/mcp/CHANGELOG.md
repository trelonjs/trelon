# @trelon/mcp

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.
- Updated dependencies [7c04623]
  - @trelon/router@0.6.2

## 0.6.1

### Patch Changes

- @trelon/router@0.6.1

## 0.6.0

### Minor Changes

- f38924a: Holistic pre-1.0 server entry and plugin refactor:

  - **`@trelon/router`**: Replace the old `defineTrelon()` builder / `t.app()` / `createTrelonApp()` with `defineTrelon(manifest, options)` in `@trelon/router/server`. Infer `notFound`'s `ctx` directly from `options.context`, expose `$Infer` on `ContextDefinition` (removing `InferContext<T>`), expose `TRELON_BASE_PATH` on returned apps for wrapper dispatch without regex scanning, remove `mountNodeHost` / `mountFetchHost`, and remove `@trelon/router/server/serve`, `@trelon/router/server/serve/node`, and the `srvx` dependency (use `srvx` / `srvx/node` directly).
  - **`@trelon/cli`**: Emit pure route/layout data and type `routes.gen.ts` manifests (no app creation, no `trelon.ts` import, no `runtimePlugins` injection, no `AppContext` or `context.ts` import). Replace `app` / `serve` config options with `server` (apps with a context register `AppContext: typeof context.$Infer` via `declare module "@trelon/router"` in `src/server.ts`).
  - **`@trelon/openapi`**: Separate build-time and runtime configuration. Move `specPath`, `docsPath`, and `scalar` out of `@trelon/openapi/plugin` (removing `assertSerializableScalarOptions`), add `pathPrefix` and `hasOnError`, emit `.trelon/openapi.json` without generating `openapi.gen.ts`, and export `defineOpenApiPlugin()` directly from `@trelon/openapi` (removing the `@trelon/openapi/runtime` subpath).
  - **`@trelon/mcp`**: Remove `@trelon/mcp/plugin` and `@trelon/mcp/runtime`; export `defineMcpPlugin()` and `McpRegistrar` directly from `@trelon/mcp` to mount in `src/server.ts`, and move `@modelcontextprotocol/server` to `dependencies`.
  - **`@trelon/plugin`**: Standardize on a universal `src/server.ts` entry across Vite and Nitro (failing loudly in Vite/Nitro production builds when missing), remove `host.ts`, `readBasePath()`, and the `standalone` option, add `mode?: "auto" | "codegen"` (auto-detecting fullstack meta-frameworks like TanStack Start, Next.js, Nuxt, SvelteKit, and React Router to stay in pure codegen mode), emit `dist/server/index.mjs` (pure Fetch handler, no `.trelon/serve.ts` shim) for plain Vite API/SPA builds served with `srvx`, and register a lightweight `basePath`-scoped Nitro middleware handler without `#nitro/virtual/app` overrides.
  - **`create-trelon`**: Scaffold `src/server.ts` + `src/context.ts`, compose hosts directly inside `src/server.ts` (importing `toFetchHandler` from `srvx/node` and adding `srvx` for Node hosts), keep TanStack Start's `src/routes/api/$.tsx` forwarding to `src/server/server.ts`, and configure Vite SPAs cleanly with Nitro or `srvx`.

### Patch Changes

- 4bc0049: Merge colliding object body properties from layered middleware, layout, and route schemas with `allOf` in MCP tool input schemas instead of overwriting earlier constraints, matching `@trelon/openapi`.
- 44c0cab: Refactor `@trelon/mcp` internals into separate compile and dispatch modules behind `McpRegistrar`, keeping public exports and runtime behavior unchanged.
- fb751ab: Disambiguate colliding public names (no backward-compatibility aliases) and type internal request-context handoff:

  - **Breaking (`@trelon/cli`, `@trelon/openapi`, `@trelon/mcp`):** Rename `TrelonPlugin` to `TrelonBuildPlugin` to distinguish build-time plugins from `TrelonRuntimePlugin`.
  - **Breaking (`@trelon/cli`, `@trelon/plugin`):** Rename the boolean `server` option in `trelon.config.ts` and `TrelonPluginOptions` to `serve` to distinguish it from `serverDir` and Nitro's `standalone`.
  - **Internal (`@trelon/router`):** Rename `src/server/context.ts` to `src/server/boot.ts` and type internal request-context handoff across `app.ts`, `pipeline.ts`, and `layout.ts` with `InternalRequestContext` while keeping all fast paths allocation-neutral.

- Updated dependencies [f38924a]
- Updated dependencies [fb751ab]
  - @trelon/router@0.6.0

## 0.5.1

### Patch Changes

- 0d09e02: Add `@trelon/mcp` to expose Trelon routes as Model Context Protocol (MCP) tools via `McpRegistrar`, `serveMcp()`, and the `@trelon/mcp/plugin` CLI plugin:

  - **`@trelon/mcp`**: `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY`, and metadata types (zero runtime dependency on `@modelcontextprotocol/server`).
  - **`@trelon/mcp/plugin`**: `mcp(options?)` `TrelonPlugin` that generates `.trelon/mcp.gen.ts` and mounts the MCP Streamable HTTP endpoint onto the generated app.
  - **`@trelon/mcp/runtime`**: `serveMcp(options?)` `TrelonRuntimePlugin` and `McpRegistrar` exposing opt-in routes annotated with `mcp.tool(...)`, with OpenAPI metadata fallback, HTTP method annotation defaults, flat/faceted input schemas, `$ref` rewriting to `$defs`, object-rooted `outputSchema` conversion (only when a single `2xx` status is declared; omitted for `204`/`304` or multi-`2xx`), header/trace forwarding, and `isError` result mapping.
  - **`@trelon/router/server`**: Pass `manifest` on `TrelonRuntimePluginContext` so runtime plugins can inspect routes without circular imports.
  - **`@trelon/router/server` (plugin precedence)**: Runtime plugins now mount before manifest routes so catch-all routes cannot shadow plugin endpoints such as `/.mcp` or `/.openapi`. **Migration note**: if a manifest route previously overlapped a plugin endpoint, move the plugin endpoint via its path option (`path`, `specPath`, `docsPath`) or disable the plugin with `enabled: false`.

- Updated dependencies [0d09e02]
  - @trelon/router@0.5.1
  - @trelon/cli@0.5.1
