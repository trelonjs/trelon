# @trelon/tanstack-query

## 0.6.2

### Patch Changes

- 7c04623: Raise minimum supported Node.js engine version (`engines.node`) to `>=22.22.0` to align with Nitro 3.
- Updated dependencies [7c04623]
  - @trelon/client@0.6.2

## 0.6.1

### Patch Changes

- @trelon/client@0.6.1

## 0.6.0

### Patch Changes

- 847a7c1: Narrow `@trelon/client/internal` to a dedicated `src/internal.ts` entrypoint exporting only what `@trelon/tanstack-query` consumes (`CLIENT_PREFIX_KEY`, `buildQueryEntries`, `decodeResponse`, `isDynamicSegment`, `segmentParamName`, `splitPath`, `HeaderValue`, and `HasRequiredKeys`).

  Remove the unused `AdapterInput` type alias from `@trelon/tanstack-query`, reuse `HasRequiredKeys` and `decodeResponse` directly (dropping the `Promise.resolve(response)` wrapper), enforce exhaustive HTTP verb partitioning against `Exclude<HttpMethodName, "OPTIONS">`, and replace the per-package `bundled-utils.test.ts` files with a single check in `.github/workflows/publish-check.yml`.

- Updated dependencies [847a7c1]
  - @trelon/client@0.6.0

## 0.5.1

### Patch Changes

- @trelon/client@0.5.1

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

### Patch Changes

- Updated dependencies [4e2ab10]
  - @trelon/client@0.5.0

## 0.4.2

### Patch Changes

- Updated dependencies [6d88b61]
  - @trelon/client@0.4.2

## 0.4.1

### Patch Changes

- a84d532: - Updated runtime and type helpers for the flattened `RouteManifest` shape and shared primitives via `@trelon/utils`.
- Updated dependencies [a84d532]
  - @trelon/client@0.4.1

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
  - @trelon/client@0.4.0

## 0.3.5

### Patch Changes

- @trelon/client@0.3.5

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
  - @trelon/client@0.3.4
