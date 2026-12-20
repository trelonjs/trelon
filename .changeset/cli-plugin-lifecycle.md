---
"@trelon/cli": patch
---

Split `TrelonPlugin` into Vite-style lifecycle hooks (`buildStart`, `generate`, `buildEnd`) so derived artifact generation no longer blocks route manifest writes or rewrites `routes.gen.ts`:

- Replace `PluginGenerateResult` with `PluginStartContext` and `PluginStartResult`.
- `buildStart?(ctx)` runs once per session before the first `routes.gen.ts` and returns `{ imports?, runtimePlugins? }`.
- `generate?(ctx)` receives `watch: boolean`, returns `Promise<void> | void`, and never mutates `routes.gen.ts`.
- `buildEnd?()` runs during `ManifestRunner.dispose()`, which now returns `Promise<void>`.
- Add `executeStartPlugins()`, update `executeGeneratePlugins()` to skip re-rendering `routes.gen.ts`, and remove `onManifestUpdated` from `ManifestRunnerOptions`.
