# OpenAPI (`@trelon/openapi`)

Read when documenting a Trelon API as an OpenAPI 3.1 spec, configuring the OpenAPI plugin, annotating
routes/layouts/middleware, or serving Scalar API docs.

The plugin generates the spec from the same route manifest the app runs on — no separate spec file
to keep in sync. Annotations (`openapi()`) supply what types cannot say; everything else is inferred
from the route chain.

---

## 1. Enable the plugin

Add `@trelon/openapi/plugin` to `trelon.config.ts`. It writes `openapi.json` and an `openapi.gen.ts`
factory into `outputDir` (`.trelon` under `serverDir`). Call `openapiPlugin({ specPath, docsPath, scalar })`
inside `src/server.ts` so runtime options stay fully typed (including function-valued `scalar` options).
Config changes (including `enabled`) require a restart.

```ts title="trelon.config.ts"
import { defineConfig } from "@trelon/cli";
import { openapi } from "@trelon/openapi/plugin";

export default defineConfig({
  plugins: [
    openapi({
      pathPrefix: "/api",
      title: "My API",
      version: "1.0.0",
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
    }),
  ],
});
```

```ts title="src/server.ts"
import { defineTrelonServer } from "@trelon/router/server";

import openapiPlugin from "./.trelon/openapi.gen.js";
import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

export default defineTrelonServer(routeManifest, {
  basePath: "/api",
  context,
  plugins: [openapiPlugin({ specPath: "/.openapi.json", docsPath: "/.openapi" })],
});
```

Options that change the build output:

- `enabled` defaults to `true` and is evaluated on startup; `false` (or a function returning `false`)
  deletes `openapi.json` / `openapi.gen.ts`. Pass `enabled: process.env.NODE_ENV !== "production"`
  to keep spec generation out of production.
- `pathPrefix` prefixes generated OpenAPI paths unless every `server.url` already ends with it.
- `hasOnError` documents a default `500` error response when `server.ts` configures `onError`.
- `title`, `version`, `description` override the matching `info` fields (defaults `"Trelon API"`,
  `"1.0.0"`); `info`, `servers`, `security`, and `tsconfigPath` cover the rest.

Subpath exports: `@trelon/openapi` carries the annotation helper, `@trelon/openapi/plugin` the
config plugin and `generateOpenApi()`, `@trelon/openapi/runtime` `serveOpenApi()` and `defineOpenApiPlugin()`.

---

## 2. Annotate routes, layouts, middleware

Attach `.meta(openapi({ ... }))` from `@trelon/openapi` at the layer that owns the fact: security on
the shared middleware, tags on the layout, summary/operationId on the route.

```ts title="src/middleware/auth.ts"
import { openapi } from "@trelon/openapi";
import { t } from "@trelon/router";

export const requireAuth = t
  .middleware(async (_cx, next) => next())
  .meta(openapi({ security: [{ bearerAuth: [] }] }));
```

```ts title="src/routes/admin/reports.post.ts"
import { openapi } from "@trelon/openapi";
import { t } from "@trelon/router";

export default t
  .post("/admin/reports")
  .meta(openapi({ summary: "Create report", tags: ["Admin"] }))
  .use(requireAuth)
  .handler(async (cx) => {
    // ...
  });
```

- `.meta()` on middleware returns a new instance; the original stays unchanged, so a use-site
  `.meta()` affects only that route.
- `openapi.hide()` omits the route, or every route under a layout.
- `.all.ts` routes are omitted unless the route itself carries `.meta(openapi(...))`; they expand to
  `GET`, `POST`, `PUT`, `DELETE`, `PATCH`. `.any.ts` routes expand to their configured `methods`,
  or the same five when empty.
- `operationId` gains `_<method>` and/or `_<variantIndex>` (0-based) suffixes on multi-method or
  multi-variant routes.
- `QUERY` operations are skipped with a warning: OpenAPI 3.1.0 has no `QUERY` method.

### Cascade and merge

Meta collects outer layout middleware → outer layout → inner layout middleware → inner layout →
route middleware → route, then merges field by field:

- Scalars (`summary`, `description`, `operationId`, `deprecated`, `externalDocs`, `hide`): last
  writer wins.
- `tags`, `security`, `servers`: unioned and deduplicated.
- `responses`: merged per status; `headers`/`links` shallow-merge, `description` overwrites, and
  providing `schema` replaces `content` (and vice versa).
- `extensions`: shallow-merged per `x-*` key.

---

## 3. Responses: `.returns()`, inference, automatic errors

Response schemas layer — lower layers fill only statuses higher layers left undefined:

1. **`.returns({ status: schema })`** — output semantics; `204`/`304` emit no `content`.
2. **TypeScript return analysis** — unwraps handler and middleware `TypedResponse` unions; same-
   status/media-type branches merge via `anyOf`, `redirect` emits `{ description: "Redirect (<status>)" }`.
   Plain handler returns fall back to bare `200`; middleware `next()` returns are ignored.
3. **Automatic `422`** — when any layer defines `.params()`, `.query()`, or `.body()`; references
   `#/components/schemas/ValidationError`. A user schema holding that name pushes the envelope to
   `TrelonValidationError`, `TrelonValidationError2`, … A typed `422` unions with the envelope via
   `anyOf`; `.returns({ 422 })` or a `.meta()` `422` with `schema`/`content` suppresses it.
4. **`.meta(openapi({ responses }))`** — enriches existing statuses (`description`, `headers`,
   `links`, and `content` only when missing) and adds new ones. Reach for `.returns()` or typed
   reply helpers to set body schemas on inferred statuses.
5. **Automatic `500`** — plain description, when `hasOnError: true` is passed.
6. **Fallback `200`** — `{ description: "OK" }` when nothing else is known.

---

## 4. Paths, parameters, requestBody

- `:param` → `{param}` (`required: true`); `*` → `{wildcard}` (`required: true`).
- Trailing `:param?` segments expand to one path variant per prefix (`/posts/:year?/:month?` →
  `/posts`, `/posts/{year}`, `/posts/{year}/{month}`); a mid-path optional stays present.
- `.params()`/`.query()` convert with input semantics; inner layers override outer per property,
  except query `required` stays set when any layer requires the field.
- `.body(schema, mode)` emits `requestBody` (`required: true`). Plain-object bodies across layers
  shallow-merge per property (conflicting properties emit `allOf`); otherwise the inner body wins.
  The earliest layer owns the wire format: `form` → multipart + urlencoded, `urlencoded`,
  `text` → `text/plain`, `raw` → `application/octet-stream`, default `application/json`.

---

## 5. Serve the docs, or generate directly

Call the generated `openapiPlugin({ specPath, docsPath, scalar })` factory in `src/server.ts` to
serve `/.openapi.json` (the spec) and `/.openapi` (Scalar UI) under `basePath`.

Hand-wiring: `serveOpenApi(document | loader, { specPath, docsPath, scalar })` from `@trelon/openapi/runtime`
mounts the same two endpoints (returning `503` if a lazy loader fails); `scalar` takes any `ApiReferenceConfiguration` except `url`.

Programmatic generation: `generateOpenApi({ manifest, pathPrefix, hasOnError, routesGenPath, cwd, ... })` from
`@trelon/openapi/plugin` resolves to `{ document, tsProgram }` for scripts and CI checks.
TypeScript response inference runs only when both `routesGenPath` and `cwd` are set; without them,
responses come from `.returns()`, `.meta()` annotations, and the automatic `422`/`500` rules.

---

## Verify

1. `trelon generate` (or `pnpm dev`) writes `openapi.json` and `openapi.gen.ts` into `outputDir`.
2. `GET /.openapi.json` returns the document; every operation carries the intended summary, tags,
   and security.
3. `GET /.openapi` renders Scalar, and validation failures document the automatic `422` envelope.
