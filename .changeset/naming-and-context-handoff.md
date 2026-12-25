---
"@trelon/cli": patch
"@trelon/plugin": patch
"@trelon/openapi": patch
"@trelon/mcp": patch
"@trelon/router": patch
---

Disambiguate colliding public names (no backward-compatibility aliases) and type internal request-context handoff:

- **Breaking (`@trelon/cli`, `@trelon/openapi`, `@trelon/mcp`):** Rename `TrelonPlugin` to `TrelonBuildPlugin` to distinguish build-time plugins from `TrelonRuntimePlugin`.
- **Breaking (`@trelon/cli`, `@trelon/plugin`):** Rename the boolean `server` option in `trelon.config.ts` and `TrelonPluginOptions` to `serve` to distinguish it from `serverDir` and Nitro's `standalone`.
- **Internal (`@trelon/router`):** Rename `src/server/context.ts` to `src/server/boot.ts` and type internal request-context handoff across `app.ts`, `pipeline.ts`, and `layout.ts` with `InternalRequestContext` while keeping all fast paths allocation-neutral.
