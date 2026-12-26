# @trelon/openapi

OpenAPI 3.1 generation and Scalar API reference plugin for Trelon.

## Installation

```bash
npm install @trelon/openapi
# or
pnpm add @trelon/openapi
```

## Usage

Enable the plugin in `trelon.config.ts` to generate `.trelon/openapi.json` and serve the Scalar UI at `/.openapi`:

```ts
import { defineConfig } from "@trelon/cli";
import { openapi } from "@trelon/openapi/plugin";

export default defineConfig({
  plugins: [
    openapi({
      title: "My API",
      version: "1.0.0",
    }),
  ],
});
```

Annotate routes, layouts, and middlewares with `openapi()` (or `openapi.hide()`) from `@trelon/openapi`:

```ts
import { openapi } from "@trelon/openapi";
import { t } from "@trelon/router";
import { ok } from "@trelon/router/reply";

export default t
  .get("/users")
  .meta(openapi({ summary: "List users", tags: ["Users"] }))
  .handler(() => ok({ users: [] }));
```

Subpath exports:

- `@trelon/openapi` — `openapi`, `openapi.hide()`, and metadata types
- `@trelon/openapi/plugin` — `openapi(options?)` `TrelonBuildPlugin` and `generateOpenApi()`
- `@trelon/openapi/runtime` — `serveOpenApi(document, options?)` for manual runtime mounting

## Documentation

Guides and API reference: [trelon.dev](https://trelon.dev/docs/reference/openapi)

## License

[ISC](https://github.com/trelonjs/trelon/blob/main/LICENSE)
