import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";

import { app } from "../src/.trelon/routes.gen.js";

async function connectMcp(headers?: Record<string, string>) {
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/.mcp"), {
    requestInit: headers ? { headers } : undefined,
    fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
  });
  const client = new Client({ name: "basic-app-e2e", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

describe("basic-app MCP endpoint", () => {
  it("exposes routes as MCP tools with OpenAPI metadata and hides file uploads", async () => {
    const client = await connectMcp();
    try {
      expect(client.getServerVersion()).toEqual({
        name: "Trelon Basic App",
        version: "0.0.1",
      });

      const { tools } = await client.listTools();
      const byName = new Map(tools.map((tool) => [tool.name, tool]));

      expect(byName.has("post_avatars")).toBe(false);
      expect(byName.has("get_well-known")).toBe(true);
      expect(byName.get("get_users")).toMatchObject({
        title: "List users",
        annotations: { readOnlyHint: true },
      });
      expect(byName.get("post_admin_reports")).toMatchObject({
        title: "Create an admin report",
      });
    } finally {
      await client.close();
    }
  });

  it("dispatches public and protected tool calls through the full app pipeline", async () => {
    const anon = await connectMcp();
    try {
      const users = await anon.callTool({ name: "get_users", arguments: {} });
      expect(users.isError).toBeFalsy();
      expect(users.structuredContent).toEqual({ ok: true });

      const posts = await anon.callTool({
        name: "get_posts_category",
        arguments: { category: "news" },
      });
      expect(posts.structuredContent).toEqual({ category: "news" });

      const file = await anon.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "docs/a.txt", foo: "bar" },
      });
      expect(file.structuredContent).toMatchObject({
        splat: "docs/a.txt",
        q: { foo: "bar" },
      });

      // Unauthenticated call hits the /admin layout auth middleware (401 -> isError).
      const denied = await anon.callTool({
        name: "post_admin_reports",
        arguments: { title: "Q4 Metrics" },
      });
      expect(denied.isError).toBe(true);
    } finally {
      await anon.close();
    }

    const authed = await connectMcp({ Authorization: "Bearer token-alice" });
    try {
      const created = await authed.callTool({
        name: "post_admin_reports",
        arguments: { title: "Q4 Metrics" },
      });
      expect(created.isError).toBeFalsy();
      expect(created.structuredContent).toMatchObject({
        createdBy: "alice@acme.dev",
        tier: "pro",
        title: "Q4 Metrics",
      });
    } finally {
      await authed.close();
    }
  });
});
