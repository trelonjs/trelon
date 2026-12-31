# @trelon/openapi

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.
- Updated dependencies [7c04623]
  - @trelon/router@0.6.2
  - @trelon/cli@0.6.2

## 0.6.1

### Patch Changes

- @trelon/cli@0.6.1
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

- 4bc0049: Share route-spec derivation primitives with `@trelon/mcp` through `@trelon/utils` while preserving OpenAPI path expansion, method expansion, layered input schema merging, and no-content response handling.
- fb751ab: Disambiguate colliding public names (no backward-compatibility aliases) and type internal request-context handoff:

  - **Breaking (`@trelon/cli`, `@trelon/openapi`, `@trelon/mcp`):** Rename `TrelonPlugin` to `TrelonBuildPlugin` to distinguish build-time plugins from `TrelonRuntimePlugin`.
  - **Breaking (`@trelon/cli`, `@trelon/plugin`):** Rename the boolean `server` option in `trelon.config.ts` and `TrelonPluginOptions` to `serve` to distinguish it from `serverDir` and Nitro's `standalone`.
  - **Internal (`@trelon/router`):** Rename `src/server/context.ts` to `src/server/boot.ts` and type internal request-context handoff across `app.ts`, `pipeline.ts`, and `layout.ts` with `InternalRequestContext` while keeping all fast paths allocation-neutral.

- Updated dependencies [fea0090]
- Updated dependencies [f38924a]
- Updated dependencies [07516b1]
- Updated dependencies [fb751ab]
- Updated dependencies [0c5a4d0]
  - @trelon/cli@0.6.0
  - @trelon/router@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [0d09e02]
  - @trelon/router@0.5.1
  - @trelon/cli@0.5.1

## 0.5.0

### Patch Changes

- @trelon/cli@0.5.0
  - @trelon/router@0.5.0

## 0.4.2

### Patch Changes

- 19e78b0: Adopt the `buildStart` / `generate` / `buildEnd` plugin lifecycle, lazy-load `openapi.json`, and offload watch-mode spec generation to a worker thread:

  - Emit `openapi.gen.ts` once in `buildStart()` using a lazy `() => import("./openapi.json", { with: { type: "json" } })` loader (with `// @ts-nocheck` and aligned formatting). Config changes (including `enabled`) require a restart.
  - Scope `generate()` to writing `openapi.json`: awaited in-process in build mode, and run in a persistent `worker_threads` worker (reusing `ts.Program` with latest-wins coalescing) in watch mode. Terminate the worker in `buildEnd()`.
  - Update `serveOpenApi(document | loader, options)` to accept `OpenApiDocumentLoader`, logging and returning `503` if loading fails.

- Updated dependencies [19e78b0]
- Updated dependencies [6d88b61]
  - @trelon/cli@0.4.2
  - @trelon/router@0.4.2

## 0.4.1

### Patch Changes

- a84d532: - Updated generation for the flattened `RouteManifest` + `routeLayouts` shape and removed redundant internal helpers.
  - Rooted the TypeScript response analyzer at `routes.gen.ts` plus ambient `.d.ts` files instead of every file in `tsconfig.json` to speed up OpenAPI generation.
  - Bumped `@scalar/hono-api-reference` to `^0.12.34`.
- Updated dependencies [a84d532]
- Updated dependencies [a84d532]
  - @trelon/cli@0.4.1
  - @trelon/router@0.4.1

## 0.4.0

### Minor Changes

- f04b50a: First Trelon release: the framework has been renamed from Taser.js
  (`@taserjs/*`) to Trelon (`@trelon/*`). The runtime is now part of
  `@trelon/router` — `createTrelonApp` ships as `@trelon/router/server`, with
  `FastResponse`/`serve`/`mountFetchHost` at `@trelon/router/server/serve` and
  `mountNodeHost`/`toNodeHandler` at `@trelon/router/server/serve/node`.
  Generated manifests and plugin entries import the new subpaths, so apps only
  install `@trelon/router`.

  The error classes, reply helpers, stream helpers, and schema execution
  formerly in utils now live in `@trelon/router` (same public specifiers: root
  error exports, `@trelon/router/reply`, `@trelon/router/stream`). The
  route-path helpers and response-format wire values shared by `@trelon/router`,
  `@trelon/openapi`, and `@trelon/client` are internal and bundled into each.

  All packages are ESM-only and require Node.js >= 22; the former CommonJS
  builds are dropped (apps are bundled by Vite or Nitro even when legacy).

### Patch Changes

- Updated dependencies [f04b50a]
  - @trelon/router@0.4.0
  - @trelon/cli@0.4.0

## 0.3.5

### Patch Changes

- 1e3e1ef: Add `@trelon/openapi` for OpenAPI 3.1.0 specification generation and Scalar API reference serving, backed by a `TrelonPlugin` / `TrelonRuntimePlugin` ecosystem:

  - **`@trelon/openapi`**:
    - Root (`@trelon/openapi`): `openapi(...)` and `openapi.hide()` metadata helpers for `.meta()` on routes, layouts, and middlewares with field-aware outer-to-inner cascade merging.
    - Plugin (`@trelon/openapi/plugin`): `openapi(options?)` `TrelonPlugin` (enabled by default) and `generateOpenApi()` programmatic generator with Standard Schema input/output conversion, TypeScript `HandlerReturn` / `MiddlewareReturn` / layout `_responses` inference, `anyOf` response unions, automatic `422` (`ValidationError`) and `500` (`onError`) responses, `:param?` prefix expansion, and `.body()` shallow-merging.
    - Runtime (`@trelon/openapi/runtime`): `serveOpenApi()` runtime plugin serving `/.openapi.json` and the Scalar UI at `/.openapi` under `basePath`.
  - **`@trelon/router`**: Add immutable, variadic `.meta(...entries)` on `MiddlewareBuilder`, `MiddlewareDefinition`, `LayoutBuilder`, and `RouteBuilder`, plus `TrelonMetaEntry` and `metadata` fields on route/layout/middleware definitions.
  - **`@trelon/cli`**: Add `plugins` (`TrelonPlugin[]`) support to `trelon.config.ts`, `createManifestRunner()` with watch-mode plugin debouncing, `Promise.allSettled` hook barriers, stale-generation guarding, and `trelon` export in `routes.gen.ts`.
  - **`@trelon/runtime`**: Add `TrelonRuntimePlugin` support (`createTrelonApp(..., { plugins })`) mounted under `basePath`.
  - **`@trelon/plugin`**: Wire `createManifestRunner()` across Vite/Nitro/Next/unplugin builds and reset the runner cleanly on `buildEnd()` for watch rebuilds.
  - **`@trelon/utils`**: Export `DEFAULT_HTTP_METHODS`, `joinRoutePath`, and `normalizeBasePath`.

- Updated dependencies [1e3e1ef]
  - @trelon/cli@0.3.5
  - @trelon/runtime@0.3.5
  - @trelon/utils@0.3.5
