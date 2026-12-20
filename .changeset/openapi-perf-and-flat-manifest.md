---
"@trelon/openapi": patch
---

- Updated generation for the flattened `RouteManifest` + `routeLayouts` shape and removed redundant internal helpers.
- Rooted the TypeScript response analyzer at `routes.gen.ts` plus ambient `.d.ts` files instead of every file in `tsconfig.json` to speed up OpenAPI generation.
- Bumped `@scalar/hono-api-reference` to `^0.12.34`.
