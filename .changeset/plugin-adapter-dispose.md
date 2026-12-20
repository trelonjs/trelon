---
"@trelon/plugin": patch
---

Remove `onManifestUpdated` wiring and await `runner.dispose()` on Vite/unplugin `buildEnd`, Nitro `close`, and Next.js `closeTrelonWatcher` so plugin workers shut down cleanly.
