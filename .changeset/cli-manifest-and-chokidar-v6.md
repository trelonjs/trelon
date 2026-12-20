---
"@trelon/cli": patch
---

- Reshaped generated `routes.gen.ts` (`layoutParents`, `routeLayouts`, `routeManifest = { layouts, routes, routeLayouts }`, and inline `RouterRegister` without redundant top-level exports).
- Simplified path, render, and generator internals using `@trelon/utils`.
- Upgraded `chokidar` to `^6.0.1` (`backend: "polling"` / `pollingInterval: 100`), bumped `oxc-parser` to `^0.163.0`, and raised `engines.node` to `>=22.12.0`.
