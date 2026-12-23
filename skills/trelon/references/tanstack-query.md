# TanStack Query (`@trelon/tanstack-query`)

Read when wiring a Trelon API into TanStack Query — `queryOptions`, `mutationOptions`, cache keys,
invalidation, prefetching, or SSR.

The adapter mirrors `@trelon/client` ([client.md](client.md)) with zero proxy: call
`api.<verb>(path)` to get helpers inferred from `AppManifest` — no hooks layer, no hand-written
cache keys, so a renamed route breaks `tsc` instead of a cache key.

---

## 1. Create the utils

Create the utils once in a lib module. The generic ties every helper to the generated manifest type:

```ts title="src/lib/api.ts"
import { createQueryUtils } from "@trelon/tanstack-query";

import type { AppManifest } from "../.trelon/routes.gen.js";

export const api = createQueryUtils<AppManifest>({ baseUrl: "/api" });
```

- Factory form accepts every `createClient` option (`baseUrl`, `headers`, `fetch`, `onRequest`,
  `onResponse`) plus `keyPrefix?: readonly unknown[]` for namespacing a shared `QueryClient`.
- Reusing a client you already built: pass `{ client, keyPrefix? }` instead — same identity, same
  interceptors. Factory options and `{ client }` are mutually exclusive.
- Scope helpers to a prefix (nestable, supports `:param` segments with params enforced at the call
  site): `const users = api.route("/users"); users.get("/:id").queryOptions({ param: { id } }); users.key()`.
  Passing a pre-scoped client (`createQueryUtils({ client: client.route("/users") })`) automatically
  preserves its prefix in query/mutation keys without double-prefixing URLs.

---

## 2. Queries

`get` and `query` return `{ key, queryKey, queryOptions }`. `queryOptions(input?, options?)` and
`queryKey(input?, options?)` take `options?: { scope?: readonly unknown[] }`
(`scope` segments append last, e.g. a tenant id):

```tsx
const { data } = useQuery(api.get("/users/:id").queryOptions({ param: { id } }));
```

The `input` argument is required exactly when the route schema requires `param`, `query`, or
`body`; input-free routes allow `queryOptions()` with nothing. `input.headers` overrides global
headers configured on `createQueryUtils()` / `createClient()`. `queryFn` forwards TanStack's
`AbortSignal` into `init.signal`, unwraps the response with `safe()`, and normalizes an `undefined`
success payload to `null` (`QueryValue<TData>`) — TanStack Query v5 rejects `undefined` as query
data.

---

## 3. Mutations

`post`, `put`, `patch`, and `delete` return `{ key, mutationKey, mutationOptions }`.
`mutationOptions(options?)` and `mutationKey(options?)` take
`options?: { mutationKey?, mapInput? }`. Default variables are the pure route input
(`{ param?, query?, body?, headers? }`, without transport options); with `mapInput`, variables are
inferred from its parameter instead. Default `mutationKey` is
`[...keyPrefix, ...pathSegments, "VERB"]`.

```tsx
const create = useMutation({
  ...api.post("/admin/reports").mutationOptions(),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: api.key("/admin") }),
});

create.mutate({ body: { title: "Q4 Metrics" } });
```

With a component-local variables shape, map it at the call site:

```ts
const create = useMutation(
  api.post("/admin/reports").mutationOptions({
    mapInput: (variables: { title: string }) => ({ body: variables }),
  }),
);

create.mutate({ title: "Q4 Metrics" });
```

---

## 4. Cache keys and invalidation

Query key shape:

```
[...keyPrefix, ...pathSegments, "VERB", [extraParamName, value]..., { query }?, { body }?, ...scope]
```

- Literal path segments are preserved verbatim — `/annual-report`, `/annual_report`,
  `/.well-known/jwks`, and `/_health` never collide or transform.
- Dynamic segments stay in place as `[paramName]` (unbound) or `[paramName, String(value)]`
  (bound); `*` splats use `_splat`. Params key in URL string form, so `{ id: 1 }` and `{ id: "1" }`
  share one key.
- `query` entries are sorted and keyed in URL form — `null`, `undefined`, empty arrays, and empty
  objects drop out, while `0`, `false`, and `""` stay. `body` objects are recursively key-sorted
  with `undefined` properties stripped; an absent body differs from `false`/`0`/`null`/`""`.
- `buildQueryKey(path, input?, method?)` and `buildBranchKey(path?)` are exported for custom key
  construction.

TanStack matches keys by prefix, so invalidate through `key(path?)` — never a hand-written array:

- `api.key()` → `[]` (or `[...keyPrefix]`)
- `api.key("/admin")` → `["admin"]`
- `api.get("/users/:id").key()` → `["users", ["id"]]`, prefixing every bound `id` variant

The segment slot keeps `/users/:id/posts` from colliding with `/users/posts`.

---

## 5. Errors

The typed client resolves non-2xx as a plain `Response`; the adapter converts it to a rejection.
`TrelonQueryError` carries `.status`, `.response`, and `.body` (the parsed payload, e.g. the
`{ errors: [...] }` envelope on `422`):

```ts
import { TrelonQueryError } from "@trelon/tanstack-query";

useQuery({
  ...api.get("/users/:id").queryOptions({ param: { id } }),
  retry: (failureCount, error) => {
    if (error instanceof TrelonQueryError && error.status < 500) return false;
    return failureCount < 2;
  },
});
```

Transport, abort, decoding, and interceptor failures reject with the underlying error — only an
HTTP response produces `TrelonQueryError`, which is the check that separates the two in `retry`,
`QueryCache.onError`, or an error boundary (`throwOnError`).

---

## 6. Prefetching, SSR, and `baseUrl`

`queryOptions` returns a plain object, so `prefetchQuery`, `setQueryData` (with `.queryKey()`), and
hydration all take it directly in server components, loaders, and tests.

Interceptors receive a constructed `Request`, and `new Request(input, init)` needs an absolute URL.
Any client with `onRequest`/`onResponse`, or a custom `fetch` that builds a `Request` (SSR,
in-process tests), takes an absolute `baseUrl` such as `"http://localhost:3000/api"`; a relative
`baseUrl` like `"/api"` throws `TypeError` outside the browser. When keeping a relative `baseUrl` —
the usual choice behind a proxy or in the browser — resolve before constructing:
`app.fetch(input instanceof Request ? input : new Request(new URL(input, origin), init))` in the `fetch` override.

---

## Verify

1. `tsc --noEmit` — `queryOptions` requires input exactly when the route schema does, and paths are restricted to the verb.
2. Invalidation goes through `api.key(path)` prefixes; keys in devtools follow the exact route path.
3. A `422` surfaces as `TrelonQueryError` with the `{ errors: [...] }` body, and a 4xx does not retry.
