---
"@trelon/openapi": patch
---

Adopt the `buildStart` / `generate` / `buildEnd` plugin lifecycle, lazy-load `openapi.json`, and offload watch-mode spec generation to a worker thread:

- Emit `openapi.gen.ts` once in `buildStart()` using a lazy `() => import("./openapi.json", { with: { type: "json" } })` loader (with `// @ts-nocheck` and aligned formatting). Config changes (including `enabled`) require a restart.
- Scope `generate()` to writing `openapi.json`: awaited in-process in build mode, and run in a persistent `worker_threads` worker (reusing `ts.Program` with latest-wins coalescing) in watch mode. Terminate the worker in `buildEnd()`.
- Update `serveOpenApi(document | loader, options)` to accept `OpenApiDocumentLoader`, logging and returning `503` if loading fails.
