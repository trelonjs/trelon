---
"@trelon/router": minor
"@trelon/cli": minor
"@trelon/plugin": minor
"@trelon/client": minor
"@trelon/openapi": minor
"@trelon/tanstack-query": minor
"create-trelon": minor
---

First Trelon release: the framework has been renamed from Taser.js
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
