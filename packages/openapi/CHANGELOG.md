# @trelon/openapi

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
