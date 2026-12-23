# @trelon/mcp

## 0.5.1

### Patch Changes

- 0d09e02: Add `@trelon/mcp` to expose Trelon routes as Model Context Protocol (MCP) tools via `McpRegistrar`, `serveMcp()`, and the `@trelon/mcp/plugin` CLI plugin:

  - **`@trelon/mcp`**: `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY`, and metadata types (zero runtime dependency on `@modelcontextprotocol/server`).
  - **`@trelon/mcp/plugin`**: `mcp(options?)` `TrelonPlugin` that generates `.trelon/mcp.gen.ts` and mounts the MCP Streamable HTTP endpoint onto the generated app.
  - **`@trelon/mcp/runtime`**: `serveMcp(options?)` `TrelonRuntimePlugin` and `McpRegistrar` exposing opt-in routes annotated with `mcp.tool(...)`, with OpenAPI metadata fallback, HTTP method annotation defaults, flat/faceted input schemas, `$ref` rewriting to `$defs`, object-rooted `outputSchema` conversion (only when a single `2xx` status is declared; omitted for `204`/`304` or multi-`2xx`), header/trace forwarding, and `isError` result mapping.
  - **`@trelon/router/server`**: Pass `manifest` on `TrelonRuntimePluginContext` so runtime plugins can inspect routes without circular imports.
  - **`@trelon/router/server` (plugin precedence)**: Runtime plugins now mount before manifest routes so catch-all routes cannot shadow plugin endpoints such as `/.mcp` or `/.openapi`. **Migration note**: if a manifest route previously overlapped a plugin endpoint, move the plugin endpoint via its path option (`path`, `specPath`, `docsPath`) or disable the plugin with `enabled: false`.

- Updated dependencies [0d09e02]
  - @trelon/router@0.5.1
  - @trelon/cli@0.5.1
