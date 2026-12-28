---
"@trelon/plugin": patch
---

Align Nitro standalone static asset serving with `nitro@3.0.26122300` by reading `hasAsset` and `resolveAsset` from `#nitro/runtime/public-assets` alongside `isPublicAssetBaseURL` and `readAsset` from `#nitro/virtual/public-assets`, and skip wiring the static reader when `serveStatic` is disabled.
