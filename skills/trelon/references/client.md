# Typed Client (`@trelon/client`)

Read when calling a Trelon API from a frontend, a Node/Edge service, or a test suite with the
manifest-inferred typed REST client.

The client is a lightweight `fetch` wrapper driven by the generated `AppManifest` type. There is no
codegen step beyond the manifest the plugin already writes, and no proxy or path-segment rewriting.

---

## 1. Create the Client

```ts title="src/lib/api.ts"
import { createClient } from "@trelon/client";

import type { AppManifest } from "../server/.trelon/routes.gen.js"; // "../.trelon/routes.gen.js" in a standalone API

export const api = createClient<AppManifest>({
  baseUrl: "/api",
  headers: () => {
    const token = globalThis.localStorage?.getItem("token");
    // Build the record explicitly: a ternary widens to `{ Authorization?: undefined }`, which
    // does not satisfy the option's `Record<string, string>` type.
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  },
});
```

| Option       | Type                                                                                          | Notes                                                         |
| :----------- | :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| `baseUrl`    | `string`                                                                                      | Prefix for every request; defaults to `""` (same origin)      |
| `headers`    | `Record<string, string> \| (() => Record<string, string> \| Promise<Record<string, string>>)` | Static or async resolver                                      |
| `fetch`      | `typeof fetch`                                                                                | Defaults to `globalThis.fetch`; override for in-process tests |
| `onRequest`  | `(req: Request) => Request \| Response \| void \| Promise<…>`                                 | Mutate or short-circuit before dispatch                       |
| `onResponse` | `(res: Response, req: Request) => Response \| void \| Promise<…>`                             | Inspect or replace the response                               |

Per-call overrides (`headers`, `fetch`, `onRequest`, `onResponse`, and `init`) live in the same
second argument alongside `param`, `query`, and `body`.

---

## 2. Calling Routes

Call `api.<verb>(path, args?)` with the exact route pattern from your manifest. Verbs are `get`,
`post`, `put`, `patch`, `delete`, `options`, and `query`.

```ts
// GET /reports                    → list
const res = await api.get("/reports", { query: { page: 2, limit: 20 } });
const page = await res.json();

// GET /reports/:id                → pass path params in `param`
const one = await api.get("/reports/:id", { param: { id: "rep_123" } });

// POST /reports                   → create
const created = await api.post("/reports", { body: { title: "Q4 Metrics" } });

// PATCH /reports/:id              → combine input and RequestInit in one object
await api.patch("/reports/:id", {
  param: { id: "rep_123" },
  body: { title: "Q4" },
  init: { signal },
});

// DELETE /reports/:id
await api.delete("/reports/:id", { param: { id: "rep_123" } });
```

Paths are passed **verbatim** — hyphens, underscores, leading dots, and leading underscores never
collide or get transformed:

| URL                 | Call                                                    |
| :------------------ | :------------------------------------------------------ |
| `/`                 | `api.get("/")`                                          |
| `/admin/reports`    | `api.get("/admin/reports")`                             |
| `/reports/:id`      | `api.get("/reports/:id", { param: { id } })`            |
| `/files/*`          | `api.get("/files/*", { param: { _splat: "a/b.txt" } })` |
| `/.well-known/jwks` | `api.get("/.well-known/jwks")`                          |
| `/_health`          | `api.get("/_health")`                                   |
| `/annual-report`    | `api.get("/annual-report")`                             |
| `/annual_report`    | `api.get("/annual_report")`                             |

The second argument is required whenever the route schema requires `param`, `query`, or `body` —
passing `{ init: { signal } }` alone will not satisfy a required param.

Use `api.route(prefix)` to create nestable sub-clients sharing the same client config. Prefixes
may include `:param` segments; required params remain enforced at the call site:

```ts
const users = api.route("/users");
await users.get("/active"); // GET /users/active

const user = api.route("/users/:id");
await user.get("/posts", { param: { id: "u1" } }); // GET /users/u1/posts
```

---

## 3. Typed Responses

`res.json()` is typed from the route: `.returns()` schemas win when declared, otherwise the union of the
handler's successful reply helpers. Both are inferred, so a backend change surfaces as a frontend type
error on the next `tsc` run.

```ts
import type { InferRequestType, InferResponseType } from "@trelon/client";

type ReportPage = InferResponseType<typeof api, "get", "/reports">;
type CreateReportInput = InferRequestType<typeof api, "post", "/reports">;
```

Both helpers accept either `typeof api` or `AppManifest`. `InferRequestType` contains only
`param`, `query`, `body`, and `headers` (never transport options like `fetch` or `init`).

Use `res.ok`/`res.status` for control flow — the client returns a real `Response`, so it never throws on
`4xx`/`5xx` by itself.

```ts title="src/lib/use-report.ts"
import { useQuery } from "@tanstack/react-query";

import { api } from "./api.js";

export function useReport(id: string) {
  return useQuery({
    queryKey: ["report", id],
    queryFn: async () => {
      const res = await api.get("/reports/:id", { param: { id } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Failed to load report: ${res.status}`);
      return res.json();
    },
  });
}
```

---

## 4. Form Uploads

Server side declares `"form"`; client side uses `formBody()` so the payload stays typed:

```ts
import { formBody } from "@trelon/client";

await api.post("/avatars", {
  body: formBody({ label: "Profile", file: fileInput.files![0] }),
});
```

---

## 5. Testing In-Process

Point `fetch` at the compiled `app` with an absolute `baseUrl` — see
[testing.md](testing.md#7-typed-client-in-tests) for the full Vitest pattern and `app.request()`
shortcut.

---

## 6. Interceptors

```ts
export const api = createClient<AppManifest>({
  baseUrl: "/api",
  onRequest(request) {
    request.headers.set("x-request-id", crypto.randomUUID());
  },
  async onResponse(response) {
    if (response.status === 401) globalThis.location?.assign("/login");
  },
});
```

Return a `Response` from `onRequest` to short-circuit dispatch (useful for caching), and return a new
`Response` from `onResponse` to replace the payload.

---

## Verify

1. `tsc --noEmit` — every call site's verb, path, `param`, `query`, and `body` typecheck against the manifest.
2. `res.json()` autocompletes the payload fields; a backend field rename breaks the frontend build.
3. In-process test: the same call returns the status the server route produces.
