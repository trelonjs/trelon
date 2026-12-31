# @trelon/router

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.

## 0.6.1

No changes in this release.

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

- fb751ab: Disambiguate colliding public names (no backward-compatibility aliases) and type internal request-context handoff:

  - **Breaking (`@trelon/cli`, `@trelon/openapi`, `@trelon/mcp`):** Rename `TrelonPlugin` to `TrelonBuildPlugin` to distinguish build-time plugins from `TrelonRuntimePlugin`.
  - **Breaking (`@trelon/cli`, `@trelon/plugin`):** Rename the boolean `server` option in `trelon.config.ts` and `TrelonPluginOptions` to `serve` to distinguish it from `serverDir` and Nitro's `standalone`.
  - **Internal (`@trelon/router`):** Rename `src/server/context.ts` to `src/server/boot.ts` and type internal request-context handoff across `app.ts`, `pipeline.ts`, and `layout.ts` with `InternalRequestContext` while keeping all fast paths allocation-neutral.

## 0.5.1

### Patch Changes

- 0d09e02: Add `@trelon/mcp` to expose Trelon routes as Model Context Protocol (MCP) tools via `McpRegistrar`, `serveMcp()`, and the `@trelon/mcp/plugin` CLI plugin:

  - **`@trelon/mcp`**: `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY`, and metadata types (zero runtime dependency on `@modelcontextprotocol/server`).
  - **`@trelon/mcp/plugin`**: `mcp(options?)` `TrelonPlugin` that generates `.trelon/mcp.gen.ts` and mounts the MCP Streamable HTTP endpoint onto the generated app.
  - **`@trelon/mcp/runtime`**: `serveMcp(options?)` `TrelonRuntimePlugin` and `McpRegistrar` exposing opt-in routes annotated with `mcp.tool(...)`, with OpenAPI metadata fallback, HTTP method annotation defaults, flat/faceted input schemas, `$ref` rewriting to `$defs`, object-rooted `outputSchema` conversion (only when a single `2xx` status is declared; omitted for `204`/`304` or multi-`2xx`), header/trace forwarding, and `isError` result mapping.
  - **`@trelon/router/server`**: Pass `manifest` on `TrelonRuntimePluginContext` so runtime plugins can inspect routes without circular imports.
  - **`@trelon/router/server` (plugin precedence)**: Runtime plugins now mount before manifest routes so catch-all routes cannot shadow plugin endpoints such as `/.mcp` or `/.openapi`. **Migration note**: if a manifest route previously overlapped a plugin endpoint, move the plugin endpoint via its path option (`path`, `specPath`, `docsPath`) or disable the plugin with `enabled: false`.

## 0.5.0

No changes in this release.

## 0.4.2

### Patch Changes

- 6d88b61: - Cut type-instantiation work in builder inference: decoupled `RouteBuilder` from the 12-parameter `RouteValidationBuilder` hierarchy via a shared non-generic runtime base, with `params`/`query`/`body`/`returns`/`handler` declared directly on `RouteBuilder`. Added `MergeNonEmpty`/`InferHandlerReturn` and tightened `SafeIntersect`, `Overwrite`, `MergeUnion`, `RouteDefaultParams`, and `InferEffectiveParams` to skip `Simplify`/`Omit`/intersection work for empty, static, and single-member facets; `RouteHandlerArgs` and `MiddlewareArgs` now share a common base shape.
  - Cut runtime work in dispatch: added a direct pipeline fast path for middleware-free routes with no schemas and no response validation, threaded the shared frozen empty state/services from app creation (reset only when changed), and merged layer args in place. Apps without a context definition now skip context resolution, wildcard/splat detection is precomputed per route with non-wildcard params read once via Hono's `c.req.param()`, query parsing delegates to Hono's `c.req.queries()` (flattened to single string/array values, still ignoring `__proto__`), and the `json`/`text`/`html` reply helpers gained a no-`ResponseInit` fast path.
  - Added `cookie-es` (3.1.1) for parsing request cookies and serializing `Set-Cookie` values in `CookieJar`, falling back to Hono's `generateCookie` for prefixed, prioritized, oversized-`maxAge`, and `__`-prefixed cookie names. Quoted cookie values are unquoted on read, single-name reads share the parsed cache, and the `cookie()` middleware now flushes via `.then()` instead of an `async` wrapper.

## 0.4.1

### Patch Changes

- a84d532: - Flattened `RouteManifest` so `routes` maps directly to `RouteDefinition`, moved layout chains into `routeLayouts`, and removed `RouteManifestEntry` from `@trelon/router/server`.
  - Simplified body, validation, layout, pipeline, and type internals, and moved shared object helpers into `@trelon/utils`.
  - Upgraded `hono` to `^5.0.3` (switched to `routePath(c)` from `hono/route`), bumped `srvx` to `^1.0.11`, and raised `engines.node` to `>=22.12.0`.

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
  - @trelon/utils@0.3.5

## 0.3.4

### Patch Changes

- c397216: Add `@trelon/tanstack-query`, a TanStack Query adapter for Trelon clients.

  `createQueryUtils()` builds the client and decorates it in one call, so `@trelon/client` no longer needs to be installed separately — it ships as a dependency:

  ```ts
  const api = createQueryUtils<AppManifest>({ baseUrl: "/api", keyPrefix: ["trelon"] });
  ```

  Every `createClient` option (`baseUrl`, `headers`, `fetch`, `onRequest`, `onResponse`) is accepted alongside `keyPrefix`. To decorate a client you already configured, pass it as `client` instead; the two forms are mutually exclusive and the supplied client is reused, not rebuilt.

  Helpers, all inferred from `AppManifest`:

  - `queryKey` and `queryOptions` on `$get` / `$query`, with inputs typed by the route's schemas (required path params make the argument mandatory).
  - `mutationOptions` on `$post` / `$put` / `$patch` / `$delete`, with variables typed as the method's input. An optional `mapInput` remaps caller variables; when supplied, the variables type is inferred from its parameter instead of the route input.
  - Response decoding follows the route's format, so `text()`, `blob()`, and `sse()` routes resolve with the matching payload rather than failing on `json()`.
  - `mutationKey()`, exposing the key `mutationOptions()` derives, for `useIsMutating`.
  - `key()`, a **partial-match** key at any level — root, branch, or leaf — for `invalidateQueries` / `useIsFetching` without hand-written array literals.
  - Deterministic keys — `[...keyPrefix, ...urlSegments, "$verb", [paramName, value], { query }, { body }]` — with object key order normalised, the verb kept as a discriminator, and bodies preserved whole so `{}`, `[]`, and array positions stay distinct.
  - Non-2xx responses reject with `TrelonQueryError`, since the client itself never throws on a status; transport failures (offline, abort) still reject the promise and surface unchanged.

  `@tanstack/query-core` is a peer dependency and is never imported at runtime: the returned objects are structural `queryKey` / `queryFn` shapes, so the adapter is framework-agnostic (React, Vue, Solid, Svelte).

  Companion changes in this release:

  - `ClientResponse.json` is a conditional **property**, so on a `text()` / `blob()` / stream route `res.json` is `never` and the call fails to compile instead of returning `never` from a callable method.
  - Reply helpers stamp `x-trelon-format` on the response, so the route's format survives serialization; `safe()` reads it before falling back to `Content-Type`. A JSON-typed `Blob` and a content-type-less `pipe()` stream now decode correctly.
  - `safe()` reads the body as text and only returns `undefined` when **parsing** fails; a failed body read rejects so callers see the transport error.
  - `ok()` / `created()` / `accepted()` / error helpers serialize numbers and booleans as JSON, matching the `json` format they are stamped with.
  - `InferRequestType` / `InferResponseType` accept any response format, so non-JSON routes no longer infer `never`.
  - `InferReturnsResponse` leaves the format open, so a `.returns()` route can answer with any reply helper — `text()` for a string schema, `blob()` for a Blob schema. Previously the target forced `"json"` and those handlers failed to type-check.
  - `InferredResponseFormat` takes the format from the handler's reply helper instead of forcing `"json"` whenever `.returns()` is present; the payload still comes from the schemas.
  - `ok(new URLSearchParams(…))` and `ok(new FormData())` report `"text"`, matching the form-urlencoded and multipart bodies `Response` sends. They declared `"json"` before, so `safe()` typed the result as the form object and then failed to parse it.
  - `sse()` infers its status from `init.status`, defaulting to the literal `200`, as `pipe()` already did.
  - A query that succeeds with an empty body resolves `null`: TanStack throws on `undefined` query data. Mutation results are unchanged.
  - `$`-prefixed path aliases such as `$well_known` stay traversable. They were treated as method leaves, so `$.$well_known.jwks.$get.queryOptions()` never resolved.
  - Query keys mirror the values the client puts in the URL, so `{ page: 1 }` and `{ page: "1" }` share a key while `null`, empty arrays, and empty objects key like an omitted query. Path params follow the same rule, so `param: { id: 1 }` and `param: { id: "1" }` are one entry.

- Updated dependencies [c397216]
  - @trelon/utils@0.3.4

## 0.3.3

### Patch Changes

- 4654998: chore: update deps
- 4654998: feat(router,runtime): perf improvements
- Updated dependencies [4654998]
  - @trelon/utils@0.3.3

## 0.3.2

### Patch Changes

- @trelon/utils@0.3.2

## 0.3.1

### Patch Changes

- 7ddf99a: tweak: Playground for making route generation node independent
- Updated dependencies [7ddf99a]
  - @trelon/utils@0.3.1

## 0.3.0

### Patch Changes

- @trelon/utils@0.3.0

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
  - @trelon/utils@0.2.8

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
  - @trelon/utils@0.2.7

## 0.2.6

### Patch Changes

- d7d2985: feat: Optional Path Params Support
  fix: Optimize router types and builder immutability
- Updated dependencies [d7d2985]
  - @trelon/utils@0.2.6

## 0.2.5

### Patch Changes

- ff53de8: Remove Duplicate and Unused Exports, use standard json in scaffold
- Updated dependencies [ff53de8]
  - @trelon/utils@0.2.5

## 0.2.4

### Patch Changes

- 66b4561: Smart Merge State, Service and Strict Return Types
- Updated dependencies [66b4561]
  - @trelon/utils@0.2.4

## 0.2.3

### Patch Changes

- 6333a73: feat: Support Breakout Segment Routing
- Updated dependencies [6333a73]
  - @trelon/utils@0.2.3

## 0.2.2

### Patch Changes

- c5fe1b6: Fix Vite Watch & HMR Create / Delete Routes
- Updated dependencies [c5fe1b6]
  - @trelon/utils@0.2.2

## 0.2.1

### Patch Changes

- 4516b29: Plugin & Runtime Fixes and Improvements
- Updated dependencies [4516b29]
  - @trelon/utils@0.2.1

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
  - @trelon/utils@0.2.0

## 0.1.13

### Patch Changes

- 0cf6eaa: fix: Windows Posix Path Resolve Error
- Updated dependencies [0cf6eaa]
  - @trelon/router-core@0.1.13
  - @trelon/router-utils@0.1.13

## 0.1.12

### Patch Changes

- e07eeb0: fix: Deterministic CLI Generate Command
- Updated dependencies [e07eeb0]
  - @trelon/router-core@0.1.12
  - @trelon/router-utils@0.1.12

## 0.1.11

### Patch Changes

- @trelon/router-core@0.1.11
  - @trelon/router-utils@0.1.11

## 0.1.10

### Patch Changes

- d35ce2f: feat: Performance improment and minor fixes
- Updated dependencies [d35ce2f]
  - @trelon/router-core@0.1.10
  - @trelon/router-utils@0.1.10

## 0.1.9

### Patch Changes

- 70cf32a: fix: Layout tree relationship
  feat: Added skills, install via `npx skills add trelonjs/trelon`
- Updated dependencies [70cf32a]
  - @trelon/router-core@0.1.9
  - @trelon/router-utils@0.1.9

## 0.1.8

### Patch Changes

- e4aa72d: fix: Layout Type Inference Cyclic Reference Issue
- Updated dependencies [e4aa72d]
  - @trelon/router-core@0.1.8
  - @trelon/router-utils@0.1.8

## 0.1.7

### Patch Changes

- c31d57a: feat: Strict handler middleware registration
  feat: Add `QUERY` http handler
- Updated dependencies [c31d57a]
  - @trelon/router-core@0.1.7
  - @trelon/router-utils@0.1.7

## 0.1.6

### Patch Changes

- 8ff9b40: fix: State inference from stateless middlewares from layout
- Updated dependencies [8ff9b40]
  - @trelon/router-core@0.1.6
  - @trelon/router-utils@0.1.6

## 0.1.5

### Patch Changes

- 80b24e4: feat: Unified Fluent Architecture

  - Should reduce friction of adoption, ambient types for everything, less manual setup
  - All trelon routes and app now explicitly export default instead of named export
  - Avoid mistakes of inferring context from Route named export
  - Clear difference between layout and middleware
  - Fluent middleware syntax with validation only pattern
  - Client supports multiple service instances
  - Better docs

- Updated dependencies [80b24e4]
  - @trelon/router-core@0.1.5
  - @trelon/router-utils@0.1.5

## 0.1.4

### Patch Changes

- 90091a4: feat: Performance Improvements in watcher and router
  feat: Consistent middleware fluent API
  feat: Short middleware syntax with `.use(callback)`
  remove: Unnecessary defineHandler API
  fix: `stream.file()` path traversal protection
- Updated dependencies [90091a4]
  - @trelon/router-core@0.1.4
  - @trelon/router-utils@0.1.4

## 0.1.3

### Patch Changes

- 73bd632: fix: Next.js dev phase detection and add auto-scaffolding for new
  routes
- Updated dependencies [73bd632]
  - @trelon/router-core@0.1.3
  - @trelon/router-utils@0.1.3

## 0.1.2

### Patch Changes

- bcea945: fix: Next.js Plugin
- Updated dependencies [bcea945]
  - @trelon/router-core@0.1.2
  - @trelon/router-utils@0.1.2

## 0.1.1

### Patch Changes

- e5609c2: Minor fixes and Feature Additions
- Updated dependencies [e5609c2]
  - @trelon/router-core@0.1.1
  - @trelon/router-utils@0.1.1

## 0.1.0

### Minor Changes

- b5eab15: Fluent API, Nitro Deployments, Vite Base. All New Trelon

### Patch Changes

- Updated dependencies [b5eab15]
  - @trelon/router-core@0.1.0
  - @trelon/router-utils@0.1.0

## 0.0.5

### Patch Changes

- fa0f18c: feat: Perf Improvements and Web Standard Response
- Updated dependencies [fa0f18c]
  - @trelon/router-core@0.0.5
  - @trelon/router-utils@0.0.5

## 0.0.4

### Patch Changes

- a0c7c58: feat: Additional Replies and Scoped Middlewares
- Updated dependencies [a0c7c58]
  - @trelon/router-core@0.0.4
  - @trelon/router-utils@0.0.4

## 0.0.3

### Patch Changes

- c6790d4: Generator Fixes & Performance Improvements with Rou3 Matcher
- Updated dependencies [c6790d4]
  - @trelon/router-core@0.0.3
  - @trelon/router-utils@0.0.3

## 0.0.2

### Patch Changes

- c8d2b57: Create trelon fix and bundle size optimization
- Updated dependencies [c8d2b57]
  - @trelon/router-core@0.0.2
  - @trelon/router-utils@0.0.2

## 0.0.1

### Patch Changes

- ae450cf: Fix Internal var exposure and add validator picker while create
  trelon project
- Updated dependencies [ae450cf]
  - @trelon/router-core@0.0.1
  - @trelon/router-utils@0.0.1
