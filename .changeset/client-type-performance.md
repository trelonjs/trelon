---
"@trelon/client": patch
---

- Reworked client type inference for performance: `ClientResponse` is now an interface over a shared base, handler returns unwrap via `UnwrapPromise` instead of `Awaited`, and required-key checks use a direct `{} extends T` test.
- Added fast paths for `$Infer` routes that extract response data/format in a single pass, and factored param/query/body argument inference into reusable helpers to avoid repeated route-shape probing.
- Restructured path-chain construction around a reusable chain node intersected with direct per-path methods, and only expand hyphen replacement for hyphenated path segments.
