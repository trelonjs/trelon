---
"@trelon/client": patch
"@trelon/tanstack-query": patch
---

Narrow `@trelon/client/internal` to a dedicated `src/internal.ts` entrypoint exporting only what `@trelon/tanstack-query` consumes (`CLIENT_PREFIX_KEY`, `buildQueryEntries`, `decodeResponse`, `isDynamicSegment`, `segmentParamName`, `splitPath`, `HeaderValue`, and `HasRequiredKeys`).

Remove the unused `AdapterInput` type alias from `@trelon/tanstack-query`, reuse `HasRequiredKeys` and `decodeResponse` directly (dropping the `Promise.resolve(response)` wrapper), enforce exhaustive HTTP verb partitioning against `Exclude<HttpMethodName, "OPTIONS">`, and replace the per-package `bundled-utils.test.ts` files with a single check in `.github/workflows/publish-check.yml`.
