---
"@trelon/plugin": patch
---

- Simplified entry and plugin wiring, and bumped `unplugin` to `^3.8.0`.
- Kept the Vite dev handler invalidated on watched file changes so edits to imported non-route helpers reload properly.
