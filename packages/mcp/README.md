# @trelon/mcp

Model Context Protocol (MCP) integration and plugin for Trelon. Expose your file-based Trelon routes as MCP tools without duplicating validation schemas, middleware, or handlers.

## Installation

```bash
npm install @trelon/mcp @modelcontextprotocol/server
# or
pnpm add @trelon/mcp @modelcontextprotocol/server
```

## Usage

Mount `serveMcp()` directly in `src/server.ts` to expose an MCP Streamable HTTP endpoint at `/.mcp` (under your app's `basePath`):

```ts
import { serveMcp } from "@trelon/mcp/runtime";
import { defineTrelonServer } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

export default defineTrelonServer(routeManifest, {
  context,
  plugins: [
    serveMcp({
      name: "my-api",
      version: "1.0.0",
    }),
  ],
});
```

MCP tools are **opt-in**: only routes (or layouts/middlewares) annotated with `mcp.tool(...)` from `@trelon/mcp` are exposed, and `mcp.hide()` opts a specific route back out. Unspecified fields fall back to `@trelon/openapi` metadata when present:

```ts
import { mcp } from "@trelon/mcp";
import { t } from "@trelon/router";
import { ok } from "@trelon/router/reply";
import { z } from "zod";

export default t
  .delete("/planets/:id")
  .meta(
    mcp.tool({
      name: "delete_planet",
      title: "Delete planet",
      description: "Permanently deletes a planet.",
      annotations: { destructiveHint: true, openWorldHint: false },
    }),
  )
  .params(z.object({ id: z.string() }))
  .returns({ 200: z.object({ deleted: z.boolean() }) })
  .handler(() => ok({ deleted: true }));
```

Subpath exports:

- `@trelon/mcp` — `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY`, and metadata types
- `@trelon/mcp/runtime` — `serveMcp(options?)` runtime plugin and `McpRegistrar` for custom HTTP or stdio servers

## License

[ISC](https://github.com/trelonjs/trelon/blob/main/LICENSE)
