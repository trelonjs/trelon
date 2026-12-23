---
"@trelon/client": minor
"@trelon/tanstack-query": minor
---

Breaking: rewrite `@trelon/client` and `@trelon/tanstack-query` around a verb-first REST API with exact literal paths and no proxy or segment rewriting:

- Replace proxy chaining (`api.users._id.$get(input, options)`) with plain HTTP verb methods (`api.get("/users/:id", args?)`, `post`, `put`, `patch`, `delete`, `options`, `query`).
- Merge route input (`param`, `query`, `body`) and per-request transport overrides (`headers`, `fetch`, `onRequest`, `onResponse`, `init`) into a single second argument, removing the duplicate `headers` field while keeping required route inputs mandatory.
- Remove segment rewriting (`decodeClientSegment`, `_`→`-`, `$`→`.`, leading-`_` dynamic detection) so `/annual-report`, `/annual_report`, `/.well-known/jwks`, and `/_health` resolve verbatim without collisions.
- Update `InferRequestType`, `InferResponseType`, and `InferResponseFormat` to take `(TApp, TMethod, TPath)` against either a client instance or `AppManifest`; keep `InferRequestType` free of transport options.
- Add nestable `route(prefix)` sub-clients to both `@trelon/client` and `@trelon/tanstack-query` (plus `RoutePrefixes` and `SubRoutes` types), reusing `joinRoutePath` from `@trelon/utils`; parameterized prefixes keep required params enforced at the call site.
- Rewrite `createQueryUtils()` without a `Proxy`: `api.get(path)` / `api.query(path)` return `{ key, queryKey, queryOptions }`, `api.post(path)` / `put` / `patch` / `delete` return `{ key, mutationKey, mutationOptions }`, and `api.key(path?)` builds prefix keys for invalidation.
- Update `buildQueryKey(path, input?, method?)` and `buildBranchKey(path?)` to take literal path strings and uppercase HTTP methods (`"GET"`, `"POST"`, etc.), drop `options.request` from `queryOptions()` / `mutationOptions()` (transport config lives on `createQueryUtils()` / `createClient()`, while `input.headers` overrides global headers), and project only `param`/`query`/`body`/`headers` plus TanStack's `AbortSignal`.
- Remove the `"*"` wildcard param alias so only `_splat` is accepted, and pass the dispatched request metadata to `onResponse` when `onRequest` returns `void`.
- Remove obsolete proxy/segment helpers and types (`ClientMethods`, `ClientMethodFn`, `ClientMethodReturn`, `ClientArgsFor`, `TanStackQueryBranch`, `TanStackQueryLeaf`, `TanStackMutationLeaf`, `isClientMethod`, `clientMethodToHttp`, `clientSegmentParam`, `decodeClientSegment`, `joinUrl`).
