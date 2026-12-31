# @trelon/client

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.

## 0.6.1

No changes in this release.

## 0.6.0

### Patch Changes

- 847a7c1: Narrow `@trelon/client/internal` to a dedicated `src/internal.ts` entrypoint exporting only what `@trelon/tanstack-query` consumes (`CLIENT_PREFIX_KEY`, `buildQueryEntries`, `decodeResponse`, `isDynamicSegment`, `segmentParamName`, `splitPath`, `HeaderValue`, and `HasRequiredKeys`).

  Remove the unused `AdapterInput` type alias from `@trelon/tanstack-query`, reuse `HasRequiredKeys` and `decodeResponse` directly (dropping the `Promise.resolve(response)` wrapper), enforce exhaustive HTTP verb partitioning against `Exclude<HttpMethodName, "OPTIONS">`, and replace the per-package `bundled-utils.test.ts` files with a single check in `.github/workflows/publish-check.yml`.

## 0.5.1

No changes in this release.

## 0.5.0

### Minor Changes

- 4e2ab10: Breaking: rewrite `@trelon/client` and `@trelon/tanstack-query` around a verb-first REST API with exact literal paths and no proxy or segment rewriting:

  - Replace proxy chaining (`api.users._id.$get(input, options)`) with plain HTTP verb methods (`api.get("/users/:id", args?)`, `post`, `put`, `patch`, `delete`, `options`, `query`).
  - Merge route input (`param`, `query`, `body`) and per-request transport overrides (`headers`, `fetch`, `onRequest`, `onResponse`, `init`) into a single second argument, removing the duplicate `headers` field while keeping required route inputs mandatory.
  - Remove segment rewriting (`decodeClientSegment`, `_`→`-`, `$`→`.`, leading-`_` dynamic detection) so `/annual-report`, `/annual_report`, `/.well-known/jwks`, and `/_health` resolve verbatim without collisions.
  - Update `InferRequestType`, `InferResponseType`, and `InferResponseFormat` to take `(TApp, TMethod, TPath)` against either a client instance or `AppManifest`; keep `InferRequestType` free of transport options.
  - Add nestable `route(prefix)` sub-clients to both `@trelon/client` and `@trelon/tanstack-query` (plus `RoutePrefixes` and `SubRoutes` types), reusing `joinRoutePath` from `@trelon/utils`; parameterized prefixes keep required params enforced at the call site.
  - Rewrite `createQueryUtils()` without a `Proxy`: `api.get(path)` / `api.query(path)` return `{ key, queryKey, queryOptions }`, `api.post(path)` / `put` / `patch` / `delete` return `{ key, mutationKey, mutationOptions }`, and `api.key(path?)` builds prefix keys for invalidation.
  - Update `buildQueryKey(path, input?, method?)` and `buildBranchKey(path?)` to take literal path strings and uppercase HTTP methods (`"GET"`, `"POST"`, etc.), drop `options.request` from `queryOptions()` / `mutationOptions()` (transport config lives on `createQueryUtils()` / `createClient()`, while `input.headers` overrides global headers), and project only `param`/`query`/`body`/`headers` plus TanStack's `AbortSignal`.
  - Remove the `"*"` wildcard param alias so only `_splat` is accepted, and pass the dispatched request metadata to `onResponse` when `onRequest` returns `void`.
  - Remove obsolete proxy/segment helpers and types (`ClientMethods`, `ClientMethodFn`, `ClientMethodReturn`, `ClientArgsFor`, `TanStackQueryBranch`, `TanStackQueryLeaf`, `TanStackMutationLeaf`, `isClientMethod`, `clientMethodToHttp`, `clientSegmentParam`, `decodeClientSegment`, `joinUrl`).

## 0.4.2

### Patch Changes

- 6d88b61: - Reworked client type inference for performance: `ClientResponse` is now an interface over a shared base, handler returns unwrap via `UnwrapPromise` instead of `Awaited`, and required-key checks use a direct `{} extends T` test.
  - Added fast paths for `$Infer` routes that extract response data/format in a single pass, and factored param/query/body argument inference into reusable helpers to avoid repeated route-shape probing.
  - Restructured path-chain construction around a reusable chain node intersected with direct per-path methods, and only expand hyphen replacement for hyphenated path segments.

## 0.4.1

### Patch Changes

- a84d532: - Simplified client types for the flattened `RouteManifest` shape, trimmed redundant URL/form-body/safe helpers, and shared primitives via `@trelon/utils`.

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

No changes in this release.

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

## 0.3.3

### Patch Changes

- 4654998: chore: update deps

## 0.3.2

No changes in this release.

## 0.3.1

### Patch Changes

- 7ddf99a: tweak: Playground for making route generation node independent

## 0.3.0

No changes in this release.

## 0.2.8

### Patch Changes

- 31995f1: refactor: Clean refactor of the dev tooling (cli, plugin, utils)

  - cli: drop the `formatting` option, always scaffold `trelon.ts`, replace `yargs`/`picocolors` with Node built-ins, export `watchRoutes`, ESM-only with a dedicated `dist/bin.js`.
  - plugin: split into focused modules, one `shouldRegenerate` check, one route watcher shared with the CLI, realpath-aware Vite invalidation (newly added routes are served without a restart), no package root export, remove `withTrelon` and `runNextTrelonGeneration`.
  - runtime: add `mountFetchHost` (`@trelon/runtime/serve`) and `mountNodeHost` (`@trelon/runtime/serve/node`), and re-export `toNodeHandler`.
  - utils: one typed-response core, shared header defaults, shared zero-trace error base, lazy 415 response, remove `validateStandardSchema`.

- f98ff9d: fix (client): remove trailing slash causing 404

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

## 0.2.6

### Patch Changes

- d7d2985: feat: Optional Path Params Support
  fix: Optimize router types and builder immutability

## 0.2.5

### Patch Changes

- ff53de8: Remove Duplicate and Unused Exports, use standard json in scaffold

## 0.2.4

### Patch Changes

- 66b4561: Smart Merge State, Service and Strict Return Types

## 0.2.3

### Patch Changes

- 6333a73: feat: Support Breakout Segment Routing

## 0.2.2

### Patch Changes

- c5fe1b6: Fix Vite Watch & HMR Create / Delete Routes

## 0.2.1

### Patch Changes

- 4516b29: Plugin & Runtime Fixes and Improvements

## 0.2.0

### Minor Changes

- 06b544f: 0.2.0: Architectural Rewrite

  - Refactored the entire routing system to be more modular and flexible.
  - Renamed packages to be more consistent and descriptive.
  - Segregated ctx and state into request, state, and context facets.
  - Trelon is now a Router-Only package and can have many runtimes.
  - It is not trying to be a Backend Framework beyond the scope of the router.
