---
"@trelon/cli": patch
"@trelon/plugin": patch
---

Collapse manifest lifecycle orchestration into `createManifestSession()` and `shouldRegenerateFile()` in `@trelon/cli`:

- **Breaking (`@trelon/cli`)**: Replace `createManifestRunner()` / `ManifestRunner` and `watchRoutes()` / `WatchRoutesOptions` with `createManifestSession()` (owning config loading, plugin `buildStart`/`generate`/`buildEnd` barriers, watch/plugin debouncing, chokidar watching, and deterministic idempotent `dispose()`) and `shouldRegenerateFile()`.
- **Fix (`@trelon/cli`)**: Route external `watcher.close()` through `dispose()` because `chokidar` v6 calls `removeAllListeners()` inside `close()` and never emits a `"close"` event. Ensure `dispose()` waits for in-flight `buildStart` and plugin `generate()` work before invoking `buildEnd()`, and dispose on CLI watch startup failures.
- **Fix (`@trelon/plugin`)**: Reuse `shouldRegenerateFile()` across Vite/unplugin so `-`-prefixed paths inside `routesDir` no longer trigger regeneration. Register Nitro's `close` hook before initial generation so `buildEnd()` runs if initial generation fails after `buildStart()`.
