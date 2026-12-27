# MCP (`@trelon/mcp`)

Read when exposing a Trelon API as Model Context Protocol (MCP) tools, configuring the MCP CLI or
runtime plugin, annotating or hiding routes for AI agents, or connecting an MCP client (such as
OpenCode, Claude Code, or MCP Inspector).

The plugin registers tools directly from the live `routeManifest` and dispatches tool calls through
`app.fetch(request)` — reusing validation, middleware, context hooks, and OpenAPI metadata without
duplicating handlers.

---

## 1. Install & enable the plugin

Install `@trelon/mcp` and its peer `@modelcontextprotocol/server`:

```bash
pnpm add @trelon/mcp @modelcontextprotocol/server
```

On TypeScript 6+, ensure `"types": ["node"]` is in `tsconfig.json` `compilerOptions`
(`@modelcontextprotocol/server`'s `.d.mts` references `Buffer`).

Mount `serveMcp()` from `@trelon/mcp/runtime` inside `src/server.ts`. It mounts the Streamable HTTP
endpoint at `/.mcp` (relative to `basePath`) with full TypeScript types for `filter`, dynamic
`headers`, and all other runtime options.

```ts title="src/server.ts"
import { serveMcp } from "@trelon/mcp/runtime";
import { defineTrelonServer } from "@trelon/router/server";

import { routeManifest } from "./.trelon/routes.gen.js";
import { context } from "./context.js";

export default defineTrelonServer(routeManifest, {
  context,
  plugins: [
    serveMcp({
      name: "My API",
      version: "1.0.0",
    }),
  ],
});
```

Key options (`ServeMcpOptions`):

- `path` (default `"/.mcp"`): endpoint path relative to `basePath`.
- `name` (default `"trelon-api"`), `version` (default `"1.0.0"`), `instructions`.
- `filter`, `headers`, `forwardHeaders` (default `["authorization", "cookie", "accept-language"]`).
- `legacy` (`"stateless" | "reject"`), `responseMode` (`"auto" | "sse" | "json"`).

Subpath exports:

- `@trelon/mcp` — `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY` (zero runtime dependency on `@modelcontextprotocol/server`).
- `@trelon/mcp/runtime` — `serveMcp(options?)` runtime plugin and `McpRegistrar` for manual HTTP or stdio servers.

---

## 2. Annotate or hide routes

Metadata is optional when routes already use `@trelon/openapi`:

| Tool field    | Fallback order                                                                                                                            |
| :------------ | :---------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | `mcp.name` → OpenAPI `operationId` → sanitized `<method>_<path>` (`GET /users/:id` → `get_users_id`)                                      |
| `title`       | `mcp.title` → OpenAPI `summary`                                                                                                           |
| `description` | `mcp.description` → OpenAPI `description` → OpenAPI `summary`                                                                             |
| `annotations` | HTTP method defaults (`GET`/`HEAD`/`QUERY` → `readOnlyHint: true`, `PUT`/`DELETE` → `idempotentHint: true`) merged with `mcp.annotations` |

MCP tools are **opt-in**: only routes carrying `mcp.tool(...)` (directly or via a parent
layout/middleware) are exposed. Use `mcp.hide()` to opt a specific route back out of a
layout/middleware opt-in (for example, `multipart/form-data` `File` uploads):

```ts
import { mcp } from "@trelon/mcp";
import { t } from "@trelon/router";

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
  .handler(/* ... */);
```

```ts
export default t.post("/avatars").meta(mcp.hide()).body(avatarSchema, "form").handler(/* ... */);
```

Rules:

- Opt-in by default: routes without `mcp.tool(...)` in their chain are not exposed as MCP tools.
- Cascade order: outer layout middleware → outer layout → inner layout middleware → inner layout → route middleware → route.
- Scalars (`name`, `title`, `description`, `icons`, `_meta`, `hide`): last writer wins.
- `annotations`: merged per hint; passing `annotations: undefined` resets instead of merging.
- `mcp.hide()` on a layout or route omits it from the MCP server (useful to exclude routes under an opted-in layout).
- `.all.ts` routes are skipped unless explicitly annotated with `mcp.tool(...)` on the route itself (registers as a single `POST` tool).
- `.any.ts` routes expand to one tool per method with `_<method>` suffixes.
- Duplicate tool names throw a `TypeError` naming both conflicting routes.

---

## 3. Schemas, dispatch, and errors

- Non-colliding `params`, `query`, and plain-object `body` fields flatten into one `inputSchema` object; key collisions fall back to `{ params, query, body }`.
- Non-object bodies wrap under `body` (when it doesn't collide).
- `#/components/schemas/*` refs are rewritten to self-contained `#/$defs/*`.
- `outputSchema` is an object-rooted schema emitted only when a single `2xx` object `.returns()` schema is declared (omitted for `204`/`304`, non-object, or multi-`2xx` routes).
- Schemas use passthrough Standard Schema wrappers so Trelon's own validation runs untouched.
- Responses map cleanly: JSON objects return `content` + `structuredContent`; JSON arrays/primitives and `text/*` return `content` only; `image/*`, `audio/*`, and binary return typed content/resource blocks; `204`/`304` return `{ content: [] }`.
- HTTP `>= 400` (including `422` validation and `401`/`403` auth) and thrown errors return `{ content: [...], isError: true }`.
- W3C trace meta keys (`traceparent`, `tracestate`, `baggage`) and configured `forwardHeaders` are passed to dispatched routes.
- `Set-Cookie` response headers are not propagated back to MCP clients; do not expose cookie-based login/logout routes with `mcp.tool()`, and use header-based auth (`Authorization` or pre-set `Cookie`).
- Responses are buffered into a single `CallToolResult` (avoid unbounded SSE/streaming routes), and `3xx` redirects (`Location`) are not propagated (prefer `401`/`403` for auth denials).

---

## 4. Manual runtime & custom servers

Use `@trelon/mcp/runtime` for `filter`, dynamic `headers`, or stdio/custom `McpServer` setups (including custom MCP resources/prompts registered directly on `McpServer`):

```ts
import { McpServer } from "@modelcontextprotocol/server";
import { McpRegistrar } from "@trelon/mcp/runtime";

import { routeManifest } from "./.trelon/routes.gen.js";
import app from "./server.js";

const registrar = new McpRegistrar(routeManifest, {
  dispatch: (request) => app.fetch(request),
  filter: (route) => !route.openApi.deprecated,
});

const server = new McpServer({ name: "my-api", version: "1.0.0" });
await registrar.register(server);
```

---

## 5. Verify

1. Start `pnpm dev` (or build and run `node dist/server/serve.mjs` / `node .output/server/index.mjs`).
2. Connect with MCP Inspector (`npx @modelcontextprotocol/inspector`, Streamable HTTP → `http://localhost:<port>/.mcp`) or `@modelcontextprotocol/client`'s `StreamableHTTPClientTransport`.
3. Confirm `tools/list` shows expected names, descriptions, and annotations (with `mcp.hide()` routes absent), and test both a public call and a protected call with/without `Authorization`.

Example OpenCode config (`opencode.json`; drop the `servers` wrapper on OpenCode 1.x):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "my-api": {
        "type": "remote",
        "url": "http://localhost:3000/.mcp",
        "oauth": false,
        "headers": {
          "Authorization": "Bearer {env:API_TOKEN}"
        }
      }
    }
  }
}
```
