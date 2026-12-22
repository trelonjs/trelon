---
"@trelon/mcp": patch
"@trelon/router": patch
---

Add `@trelon/mcp` to expose Trelon routes as Model Context Protocol (MCP) tools via `McpRegistrar`, `serveMcp()`, and the `@trelon/mcp/plugin` CLI plugin:

- **`@trelon/mcp`**: `mcp.tool(...)`, `mcp.hide()`, `getMcpToolMeta()`, `MCP_META_KEY`, and metadata types (zero runtime dependency on `@modelcontextprotocol/server`).
- **`@trelon/mcp/plugin`**: `mcp(options?)` `TrelonPlugin` that generates `.trelon/mcp.gen.ts` and mounts the MCP Streamable HTTP endpoint onto the generated app.
- **`@trelon/mcp/runtime`**: `serveMcp(options?)` `TrelonRuntimePlugin` and `McpRegistrar` with OpenAPI metadata fallback, HTTP method annotation defaults, flat/faceted input schemas, `$ref` rewriting to `$defs`, `outputSchema` conversion, header/trace forwarding, and `isError` result mapping.
- **`@trelon/router/server`**: Pass `manifest` on `TrelonRuntimePluginContext` so runtime plugins can inspect routes without circular imports.
