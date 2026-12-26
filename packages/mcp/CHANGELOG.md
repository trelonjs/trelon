# @trelon/mcp

## 0.5.2

### Patch Changes

- 4bc0049: Merge colliding object body properties from layered middleware, layout, and route schemas with `allOf` in MCP tool input schemas instead of overwriting earlier constraints, matching `@trelon/openapi`.
- 44c0cab: Refactor `@trelon/mcp` internals into separate compile and dispatch modules behind `McpRegistrar`, keeping public exports and runtime behavior unchanged.
- fb751ab: Disambiguate colliding public names (no backward-compatibility aliases) and type internal request-context handoff:

  - **Breaking (`@trelon/cli`, `@trelon/openapi`, `@trelon/mcp`):** Rename `TrelonPlugin` to `TrelonBuildPlugin` to distinguish build-time plugins from `TrelonRuntimePlugin`.
  - **Breaking (`@trelon/cli`, `@trelon/plugin`):** Rename the boolean `server` option in `trelon.config.ts` and `TrelonPluginOptions` to `serve` to distinguish it from `serverDir` and Nitro's `standalone`.
  - **Internal (`@trelon/router`):** Rename `src/server/context.ts` to `src/server/boot.ts` and type internal request-context handoff across `app.ts`, `pipeline.ts`, and `layout.ts` with `InternalRequestContext` while keeping all fast paths allocation-neutral.

- Updated dependencies [fea0090]
- Updated dependencies [07516b1]
- Updated dependencies [fb751ab]
- Updated dependencies [0c5a4d0]
  - @trelon/cli@0.5.2
  - @trelon/router@0.5.2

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
