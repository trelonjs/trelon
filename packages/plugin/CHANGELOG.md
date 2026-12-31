# @trelon/plugin

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.
- 7c04623: `@trelon/plugin/vite` now includes Nitro 3 out of the box, so API-only and Vite SPA apps only need `plugins: [trelon()]` (no separate `nitro()` plugin or `nitro.config.ts`). Pass preset overrides via `trelon({ nitro: { preset: "..." } })`. When you add your own `nitro()` plugin or a fullstack framework, Trelon steps back and lets it own the server (and ignores `trelon({ nitro })`). API-only apps with explicit `nitro()` mount `src/server.ts` automatically; apps with a frontend or fullstack framework mount `app.fetch(request)` on an API route.

  Removed the `standalone` option, non-Nitro Vite server plumbing, and the direct `srvx` dependency. Simplified `create-trelon` API-only and Vite SPA scaffolds to use built-in Nitro directly.

- Updated dependencies [7c04623]
  - @trelon/router@0.6.2
  - @trelon/cli@0.6.2

## 0.6.1

### Patch Changes

- e9166c3: Align Nitro standalone static asset serving with `nitro@3.0.26122300` by reading `hasAsset` and `resolveAsset` from `#nitro/runtime/public-assets` alongside `isPublicAssetBaseURL` and `readAsset` from `#nitro/virtual/public-assets`, and skip wiring the static reader when `serveStatic` is disabled.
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

- fea0090: Auto-fix mismatched route/layout paths, HTTP verbs, and `t.any` methods arguments in watch/dev mode and via `trelon generate --fix`. Replaces dynamic path expressions with a warning in fix mode, and leaves non-route builders (such as `t.middleware` and `t.hono`) unchanged with a diagnostic.
- 07516b1: Collapse manifest lifecycle orchestration into `createManifestSession()` and `shouldRegenerateFile()` in `@trelon/cli`:

  - **Breaking (`@trelon/cli`)**: Replace `createManifestRunner()` / `ManifestRunner` and `watchRoutes()` / `WatchRoutesOptions` with `createManifestSession()` (owning config loading, plugin `buildStart`/`generate`/`buildEnd` barriers, watch/plugin debouncing, chokidar watching, and deterministic idempotent `dispose()`) and `shouldRegenerateFile()`.
  - **Fix (`@trelon/cli`)**: Route external `watcher.close()` through `dispose()` because `chokidar` v6 calls `removeAllListeners()` inside `close()` and never emits a `"close"` event. Ensure `dispose()` waits for in-flight `buildStart` and plugin `generate()` work before invoking `buildEnd()`, and dispose on CLI watch startup failures.
  - **Fix (`@trelon/plugin`)**: Reuse `shouldRegenerateFile()` across Vite/unplugin so `-`-prefixed paths inside `routesDir` no longer trigger regeneration. Register Nitro's `close` hook before initial generation so `buildEnd()` runs if initial generation fails after `buildStart()`.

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

- 19e78b0: Remove `onManifestUpdated` wiring and await `runner.dispose()` on Vite/unplugin `buildEnd`, Nitro `close`, and Next.js `closeTrelonWatcher` so plugin workers shut down cleanly.
- Updated dependencies [19e78b0]
- Updated dependencies [6d88b61]
  - @trelon/cli@0.4.2
  - @trelon/router@0.4.2

## 0.4.1

### Patch Changes

- a84d532: - Simplified entry and plugin wiring, and bumped `unplugin` to `^3.8.0`.
  - Kept the Vite dev handler invalidated on watched file changes so edits to imported non-route helpers reload properly.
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

## 0.3.4

### Patch Changes

- @trelon/cli@0.3.4
  - @trelon/runtime@0.3.4

## 0.3.3

### Patch Changes

- 4654998: chore: update deps
- Updated dependencies [4654998]
- Updated dependencies [4654998]
  - @trelon/cli@0.3.3
  - @trelon/runtime@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies [ced93fa]
- Updated dependencies [948ce8d]
  - @trelon/runtime@0.3.2
  - @trelon/cli@0.3.2

## 0.3.1

### Patch Changes

- 7ddf99a: tweak: Playground for making route generation node independent
- Updated dependencies [7ddf99a]
  - @trelon/cli@0.3.1
  - @trelon/runtime@0.3.1

## 0.3.0

### Patch Changes

- fa1f828: fix: `createTrelon` from `@trelon/plugin/next` now supports function-style `next.config` (sync or async). Previously the wrapper spread the function and silently dropped every setting it returned.
- 82a5bcb: fix(vite): recognise frameworks whose plugins are returned as a promise (SvelteKit's `sveltekit()`), so Trelon no longer switches to server mode and replaces the framework's server build, and watch routes that live outside the Vite root (Nuxt runs Vite from `app/`).
- @trelon/cli@0.3.0
  - @trelon/runtime@0.3.0

## 0.2.8

### Patch Changes

- 31995f1: refactor: Clean refactor of the dev tooling (cli, plugin, utils)

  - cli: drop the `formatting` option, always scaffold `trelon.ts`, replace `yargs`/`picocolors` with Node built-ins, export `watchRoutes`, ESM-only with a dedicated `dist/bin.js`.
  - plugin: split into focused modules, one `shouldRegenerate` check, one route watcher shared with the CLI, realpath-aware Vite invalidation (newly added routes are served without a restart), no package root export, remove `withTrelon` and `runNextTrelonGeneration`.
  - runtime: add `mountFetchHost` (`@trelon/runtime/serve`) and `mountNodeHost` (`@trelon/runtime/serve/node`), and re-export `toNodeHandler`.
  - utils: one typed-response core, shared header defaults, shared zero-trace error base, lazy 415 response, remove `validateStandardSchema`.

- f98ff9d: fix (client): remove trailing slash causing 404
- Updated dependencies [31995f1]
- Updated dependencies [f98ff9d]
  - @trelon/cli@0.2.8
  - @trelon/runtime@0.2.8

## 0.2.7

### Patch Changes

- 9b61c25: perf: Runtime performance pass

  - Benchmark: replace the vitest bench with a node harness that runs against the built `dist` and reports paired Trelon/Hono ratios, with `bench:node`, `bench:check` (fails on a >25% ratio regression against `bench/baseline.json`) and `bench:update`
  - Cookies: rewrite the cookie jar on top of the request's `Cookie` header and a single flush of `Set-Cookie` headers instead of routing every read and write through Hono's `Context`. `cookies.get()` always reflects the request header and returns a copy. Cookie scenario went from ~2.1x to ~1.35x of Hono
  - Cookies: `cookie()` writes `Set-Cookie` to returned and thrown `Response`s and to the default error response (500, or 422 for validation failures). A custom `onError` owns its own cookies. Documented in the cookies guide
  - Cookies: `hono()` middleware adapter re-adds downstream cookies only when both sides have some, instead of merging on every `next()`
  - Query: add a single-pass query string parser that matches Hono's decoding (`+` as space, empty names skipped, `#` fragment stripped, repeated keys become arrays, `__proto__` ignored) and share one frozen empty object for requests without a query string
  - Validation: report failures as a result instead of throwing on routes without middleware, so the 422 rejection no longer pays for an exception unwind. Invalid-body requests went from ~1.35x to ~1.05x of Hono. `ValidationError` is still thrown to middleware that wraps `next()`
  - Validation: stages that validate a subset keep the input later stages need. Each stage writes back its validated values merged over the original `params`, `query` and `body`
  - Pipeline: remove redundant promise hops from dispatch, `next`, `next.provide` and middleware execution, and build handler arguments only after validation. Middleware routes are 0.3 to 1.0 us faster
  - Context: create the boot promise once and reuse it, with a shared resolved result for apps without a boot
  - Prune dead code: unreachable branches in the pipeline, body parsing, `hono()` response handling and env detection, plus unused internal helpers
  - Remove unused exports: `mergeResponseCookies` from `@trelon/utils`, the unused `Extract*FromLayout` and `ExtractServices/StateFromMiddleware` type helpers from `@trelon/router`, and the unused type re-exports from `@trelon/runtime`. Internal helpers (`isStandardSchema`, `JsonResponse`, `createReply`, `createTypedResponse`) are removed or made module-private
  - Remove `LayoutBuilder.schemas` and `LayoutDefinition.schemas`. Layout schemas already travel as a schema middleware in `middlewares`, so validation behavior is unchanged
  - Export `executeSchema` from `@trelon/utils`

- Updated dependencies [9b61c25]
  - @trelon/cli@0.2.7

## 0.2.6

### Patch Changes

- d7d2985: feat: Optional Path Params Support
  fix: Optimize router types and builder immutability
- Updated dependencies [d7d2985]
  - @trelon/cli@0.2.6

## 0.2.5

### Patch Changes

- ff53de8: Remove Duplicate and Unused Exports, use standard json in scaffold
- Updated dependencies [ff53de8]
  - @trelon/cli@0.2.5

## 0.2.4

### Patch Changes

- 66b4561: Smart Merge State, Service and Strict Return Types
- Updated dependencies [66b4561]
  - @trelon/cli@0.2.4

## 0.2.3

### Patch Changes

- 6333a73: feat: Support Breakout Segment Routing
- Updated dependencies [6333a73]
  - @trelon/cli@0.2.3

## 0.2.2

### Patch Changes

- c5fe1b6: Fix Vite Watch & HMR Create / Delete Routes
- Updated dependencies [c5fe1b6]
  - @trelon/cli@0.2.2

## 0.2.1

### Patch Changes

- 4516b29: Plugin & Runtime Fixes and Improvements
- Updated dependencies [4516b29]
  - @trelon/cli@0.2.1

## 0.2.0

### Minor Changes

- 06b544f: 0.2.0: Architectural Rewrite

  - Refactored the entire routing system to be more modular and flexible.
  - Renamed packages to be more consistent and descriptive.
  - Segregated ctx and state into request, state, and context facets.
  - Trelon is now a Router-Only package and can have many runtimes.
  - It is not trying to be a Backend Framework beyond the scope of the router.

### Patch Changes

- Updated dependencies [06b544f]
  - @trelon/cli@0.2.0
