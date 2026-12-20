---
"@trelon/router": patch
---

- Flattened `RouteManifest` so `routes` maps directly to `RouteDefinition`, moved layout chains into `routeLayouts`, and removed `RouteManifestEntry` from `@trelon/router/server`.
- Simplified body, validation, layout, pipeline, and type internals, and moved shared object helpers into `@trelon/utils`.
- Upgraded `hono` to `^5.0.3` (switched to `routePath(c)` from `hono/route`), bumped `srvx` to `^1.0.11`, and raised `engines.node` to `>=22.12.0`.
