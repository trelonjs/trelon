import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { createManifestSession, resolveConfig } from "@trelon/cli";
import { createContext, t } from "@trelon/router";
import { noContent, notFound, ok } from "@trelon/router/reply";
import { createTrelonApp, type RouteManifest } from "@trelon/router/server";
import { join } from "pathe";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { getMcpToolMeta, mcp as mcpMeta } from "../src/index.js";
import { mcp as mcpPlugin } from "../src/plugin-entry.js";
import { McpRegistrar, serveMcp, type McpFilter, type McpHeadersOption } from "../src/runtime.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function connectInMemory(
  manifest: RouteManifest,
  options?: {
    basePath?: string;
    trelon?: ReturnType<typeof t.app>;
    filter?: McpFilter;
    headers?: McpHeadersOption;
  },
) {
  const trelon =
    options?.trelon ?? (options?.basePath ? t.app({ basePath: options.basePath }) : undefined);
  const app = createTrelonApp(manifest, trelon);
  const registrar = new McpRegistrar(manifest, {
    dispatch: (request) => app.fetch(request),
    basePath: options?.basePath,
    filter: options?.filter,
    headers: options?.headers,
  });

  const server = new McpServer({ name: "test-server", version: "1.0.0" });
  const registered = await registrar.register(server);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    server,
    registered,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

function makeTempProject(basePath = "/api"): string {
  const dir = mkdtempSync(join(tmpdir(), "trelon-mcp-e2e-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "src/routes"), { recursive: true });

  writeFileSync(
    join(dir, "src/trelon.ts"),
    `import { createContext, t } from "@trelon/router";
export default t.app({ basePath: ${JSON.stringify(basePath)} });
`,
  );

  writeFileSync(
    join(dir, "src/routes/ping.get.ts"),
    `import { createContext, t } from "@trelon/router";
import { ok } from "@trelon/router/reply";
export default t.get("/ping").handler(() => ok({ pong: true }));
`,
  );

  return dir;
}

describe("@trelon/mcp metadata", () => {
  it("merges repeated mcp.tool() entries and supports resetting annotations", () => {
    const builder = t
      .delete("/planets/:id")
      .meta(
        mcpMeta.tool({
          name: "remove_planet",
          title: "Old title",
          annotations: { destructiveHint: true, openWorldHint: true },
        }),
      )
      .meta(
        mcpMeta.tool({
          title: "Delete planet",
          annotations: { openWorldHint: false },
        }),
      );
    const route = builder.handler(() => ok({ deleted: true }));

    expect(getMcpToolMeta(route)).toEqual({
      name: "remove_planet",
      title: "Delete planet",
      annotations: { destructiveHint: true, openWorldHint: false },
    });

    const reset = builder
      .meta(mcpMeta.tool({ annotations: undefined }))
      .handler(() => ok({ deleted: true }));
    expect(getMcpToolMeta(reset)).toEqual({
      name: "remove_planet",
      title: "Delete planet",
      annotations: undefined,
    });
  });

  it("derives name, title, description, and annotations from OpenAPI meta and HTTP method", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/planets": {
          GET: t
            .get("/planets")
            .meta(mcpMeta.tool())
            .meta({
              "@trelon/openapi": [
                {
                  operationId: "listPlanets",
                  summary: "List planets",
                  description: "Returns all known planets.",
                },
              ],
            })
            .handler(() => ok({ items: [] })),
        },
        "/planets/:id": {
          PUT: t
            .put("/planets/:id")
            .meta(mcpMeta.tool())
            .meta({
              "@trelon/openapi": [{ summary: "Replace planet" }],
            })
            .handler(() => ok({ updated: true })),
          DELETE: t
            .delete("/planets/:id")
            .meta(
              mcpMeta.tool({
                name: "delete_planet",
                description: "Delete a planet permanently.",
                annotations: { destructiveHint: true },
              }),
            )
            .handler(() => ok({ deleted: true })),
        },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const { tools } = await conn.client.listTools();
      const byName = new Map(tools.map((tool) => [tool.name, tool]));

      expect(byName.get("listPlanets")).toMatchObject({
        name: "listPlanets",
        title: "List planets",
        description: "Returns all known planets.",
        annotations: { readOnlyHint: true },
      });

      expect(byName.get("put_planets_id")).toMatchObject({
        title: "Replace planet",
        description: "Replace planet",
        annotations: { idempotentHint: true },
      });

      expect(byName.get("delete_planet")).toMatchObject({
        name: "delete_planet",
        description: "Delete a planet permanently.",
        annotations: { idempotentHint: true, destructiveHint: true },
      });
    } finally {
      await conn.close();
    }
  });
});

describe("McpRegistrar filtering and errors", () => {
  it("is opt-in via mcp.tool(), honors mcp.hide(), skips unannotated ALL routes, and expands ANY", async () => {
    const optedLayout = t.layout("/group/*").meta(mcpMeta.tool());

    const manifest: RouteManifest = {
      layouts: { "/group/*": optedLayout },
      routes: {
        "/unannotated": {
          GET: t.get("/unannotated").handler(() => ok({ ok: true })),
        },
        "/group/public": {
          GET: t.get("/group/public").handler(() => ok({ ok: true })),
        },
        "/group/secret": {
          GET: t
            .get("/group/secret")
            .meta(mcpMeta.hide())
            .handler(() => ok({ ok: true })),
        },
        "/group/catch-all": {
          ALL: t.all("/group/catch-all").handler(() => ok({ ok: true })),
        },
        "/catch-all": {
          ALL: t.all("/catch-all").handler(() => ok({ ok: true })),
        },
        "/opted-all": {
          ALL: t
            .all("/opted-all")
            .meta(mcpMeta.tool({ name: "custom_all" }))
            .meta({ "@trelon/openapi": [{ operationId: "ignored_all" }] })
            .handler(() => ok({ ok: true })),
        },
        "/items": {
          ANY: t
            .any("/items", ["GET", "POST"])
            .meta(mcpMeta.tool({ name: "items" }))
            .handler(({ req }) => ok({ method: req.method })),
        },
        "/tasks": {
          ANY: t
            .any("/tasks", ["GET", "POST"])
            .meta(mcpMeta.tool())
            .meta({ "@trelon/openapi": [{ operationId: "tasks" }] })
            .handler(() => ok({ ok: true })),
        },
        "/deprecated": {
          GET: t
            .get("/deprecated")
            .meta(mcpMeta.tool())
            .meta({ "@trelon/openapi": [{ deprecated: true }] })
            .handler(() => ok({ old: true })),
        },
      },
      routeLayouts: {
        "/group/public": { GET: ["/group/*"] },
        "/group/secret": { GET: ["/group/*"] },
        "/group/catch-all": { ALL: ["/group/*"] },
      },
    };

    const conn = await connectInMemory(manifest, {
      filter: (route) => !route.openApi.deprecated,
    });
    try {
      const { tools } = await conn.client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual([
        "custom_all",
        "get_group_public",
        "items_get",
        "items_post",
        "tasks_get",
        "tasks_post",
      ]);
    } finally {
      await conn.close();
    }
  });

  it("throws a clear error when two routes share a tool name", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/a": {
          GET: t
            .get("/a")
            .meta(mcpMeta.tool({ name: "dup" }))
            .handler(() => ok({ a: 1 })),
        },
        "/b": {
          GET: t
            .get("/b")
            .meta(mcpMeta.tool({ name: "dup" }))
            .handler(() => ok({ b: 2 })),
        },
      },
    };

    await expect(connectInMemory(manifest)).rejects.toThrow(
      /Routes "GET \/a" and "GET \/b" share the tool name "dup"/,
    );
  });

  it("retries compilation after a failed register call", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/ping": {
          GET: t
            .get("/ping")
            .meta(mcpMeta.tool())
            .handler(() => ok({ pong: true })),
        },
      },
    };
    let fail = true;
    const registrar = new McpRegistrar(manifest, {
      dispatch: () => new Response(),
      filter: () => {
        if (fail) {
          fail = false;
          throw new Error("temporary filter failure");
        }
        return true;
      },
    });
    const server = new McpServer({ name: "retry-test", version: "1.0.0" });

    await expect(registrar.register(server)).rejects.toThrow("temporary filter failure");
    const registered = await registrar.register(server);
    expect(Object.keys(registered.tools)).toEqual(["get_ping"]);
  });
});

describe("McpRegistrar schemas, dispatch, and responses", () => {
  it("flattens params/query/body, rewrites $ref to $defs, and returns structuredContent", async () => {
    const TagSchema = z.object({ label: z.string() }).meta({ ref: "Tag" });
    const PlanetSchema = z
      .object({
        id: z.string(),
        name: z.string(),
        includeMoons: z.boolean(),
        tag: TagSchema,
      })
      .meta({ ref: "Planet" });

    const manifest: RouteManifest = {
      routes: {
        "/planets/:id": {
          PATCH: t
            .patch("/planets/:id")
            .meta(mcpMeta.tool())
            .params(z.object({ id: z.string() }))
            .query(z.object({ includeMoons: z.coerce.boolean().optional() }))
            .body(z.object({ name: z.string(), tag: TagSchema }))
            .returns({ 200: PlanetSchema })
            .handler(({ req }) =>
              ok({
                id: req.params.id,
                name: req.body.name,
                includeMoons: Boolean(req.query.includeMoons),
                tag: req.body.tag,
              }),
            ),
        },
      },
    };

    const conn = await connectInMemory(manifest, { basePath: "/api" });
    try {
      const { tools } = await conn.client.listTools();
      const tool = tools[0]!;
      expect(tool.name).toBe("patch_planets_id");
      expect(tool.inputSchema).toMatchObject({
        type: "object",
        properties: {
          id: { type: "string" },
          includeMoons: { type: "boolean" },
          name: { type: "string" },
          tag: { $ref: "#/$defs/Tag" },
        },
        required: ["id", "name", "tag"],
        $defs: {
          Tag: {
            type: "object",
            properties: { label: { type: "string" } },
            required: ["label"],
          },
        },
      });
      expect(tool.outputSchema).toMatchObject({
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          includeMoons: { type: "boolean" },
          tag: { $ref: "#/$defs/Tag" },
        },
        $defs: {
          Tag: expect.objectContaining({ type: "object" }),
        },
      });
      const result = await conn.client.callTool({
        name: "patch_planets_id",
        arguments: {
          id: "earth",
          includeMoons: true,
          name: "Terra",
          tag: { label: "home" },
        },
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual({
        id: "earth",
        name: "Terra",
        includeMoons: true,
        tag: { label: "home" },
      });
      expect(result.content).toEqual([
        {
          type: "text",
          text: JSON.stringify({
            id: "earth",
            name: "Terra",
            includeMoons: true,
            tag: { label: "home" },
          }),
        },
      ]);
    } finally {
      await conn.close();
    }
  });

  it("merges colliding body properties from layered schemas with allOf", async () => {
    const tenantBodyMw = t
      .middleware()
      .body(z.object({ tenantId: z.string(), title: z.number() }))
      .handler(async (_cx, next) => next());

    const manifest: RouteManifest = {
      routes: {
        "/reports": {
          POST: t
            .post("/reports")
            .meta(mcpMeta.tool())
            .use(tenantBodyMw)
            .body(z.object({ title: z.string(), urgent: z.boolean().optional() }))
            .handler(() => ok({ created: true })),
        },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const { tools } = await conn.client.listTools();
      const tool = tools.find((candidate) => candidate.name === "post_reports");

      expect(tool?.inputSchema).toMatchObject({
        type: "object",
        properties: {
          tenantId: { type: "string" },
          title: { allOf: [{ type: "number" }, { type: "string" }] },
          urgent: { type: "boolean" },
        },
        required: ["tenantId", "title"],
      });
    } finally {
      await conn.close();
    }
  });

  it("merges layered layout and middleware metadata and schemas into tool specs", async () => {
    const layoutMiddleware = t
      .middleware()
      .query(z.object({ tenant: z.string() }))
      .handler(async (_cx, next) => next());
    const routeMiddleware = t
      .middleware()
      .query(z.object({ trace: z.string().optional() }))
      .handler(async (_cx, next) => next());
    const layout = t
      .layout("/*")
      .use(layoutMiddleware)
      .query(z.object({ locale: z.string().optional() }))
      .meta({ "@trelon/openapi": [{ summary: "List reports" }] });

    const manifest: RouteManifest = {
      layouts: { "/*": layout },
      routes: {
        "/reports/:year?/:month?": {
          GET: t
            .get("/reports/:year?/:month?")
            .meta(mcpMeta.tool())
            .meta({
              "@trelon/openapi": [{ operationId: "listReports", description: "Reports by month." }],
            })
            .use(routeMiddleware)
            .params(z.object({ year: z.string().optional(), month: z.string().optional() }))
            .handler(() => ok({ reports: [] })),
        },
        "/files/*": {
          GET: t
            .get("/files/*")
            .meta(mcpMeta.tool())
            .handler(() => ok({ files: [] })),
        },
      },
      routeLayouts: {
        "/reports/:year?/:month?": { GET: ["/*"] },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const { tools } = await conn.client.listTools();
      const byName = new Map(tools.map((tool) => [tool.name, tool]));

      expect([...byName.keys()].sort()).toEqual(["get_files_wildcard", "listReports"]);

      const reports = byName.get("listReports");
      expect(reports).toMatchObject({
        title: "List reports",
        description: "Reports by month.",
      });
      expect(reports?.inputSchema).toMatchObject({
        type: "object",
        properties: {
          year: { type: "string" },
          month: { type: "string" },
          tenant: { type: "string" },
          locale: { type: "string" },
          trace: { type: "string" },
        },
        required: ["tenant"],
      });

      expect(byName.get("get_files_wildcard")?.inputSchema).toMatchObject({
        type: "object",
        properties: { wildcard: { type: "string" } },
        required: ["wildcard"],
      });
    } finally {
      await conn.close();
    }
  });

  it("splits faceted arguments and wraps non-object bodies in dispatch", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/collide/:id": {
          PUT: t
            .put("/collide/:id")
            .meta(mcpMeta.tool())
            .params(z.object({ id: z.string() }))
            .body(z.object({ id: z.number(), label: z.string() }))
            .handler(({ req }) => ok({ pathId: req.params.id, bodyId: req.body.id })),
        },
        "/batch": {
          POST: t
            .post("/batch")
            .meta(mcpMeta.tool())
            .body(z.array(z.string()))
            .returns({ 200: z.array(z.string()) })
            .handler(({ req }) => ok(req.body.map((s) => s.toUpperCase()))),
        },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const { tools } = await conn.client.listTools();
      expect(tools.find((tool) => tool.name === "post_batch")?.outputSchema).toBeUndefined();

      const collideResult = await conn.client.callTool({
        name: "put_collide_id",
        arguments: { params: { id: "abc" }, body: { id: 42, label: "x" } },
      });
      expect(collideResult.structuredContent).toEqual({ pathId: "abc", bodyId: 42 });

      const batchResult = await conn.client.callTool({
        name: "post_batch",
        arguments: { body: ["a", "b"] },
      });
      expect(batchResult.structuredContent).toBeUndefined();
      expect(batchResult.content).toEqual([{ type: "text", text: JSON.stringify(["A", "B"]) }]);
    } finally {
      await conn.close();
    }
  });

  it("handles optional path params, the text body mode, binary and empty responses, and errors", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/files/:name?": {
          GET: t
            .get("/files/:name?")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ name: req.params.name ?? null })),
        },
        "/note": {
          POST: t
            .post("/note")
            .meta(mcpMeta.tool())
            .body(z.string(), "text")
            .handler(
              ({ req }) =>
                new Response(`echo:${req.body}`, { headers: { "content-type": "text/plain" } }),
            ),
        },
        "/icon": {
          GET: t
            .get("/icon")
            .meta(mcpMeta.tool())
            .handler(
              () =>
                new Response(new Uint8Array([137, 80, 78, 71]), {
                  headers: { "content-type": "image/png" },
                }),
            ),
        },
        "/empty": {
          DELETE: t
            .delete("/empty")
            .meta(mcpMeta.tool())
            .handler(() => noContent()),
        },
        "/fail": {
          POST: t
            .post("/fail")
            .meta(mcpMeta.tool())
            .body(z.object({ count: z.number().min(5) }))
            .handler(({ req }) =>
              req.body.count === 99
                ? notFound({ error: "missing" })
                : ok({ count: req.body.count }),
            ),
        },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const noParam = await conn.client.callTool({ name: "get_files_name", arguments: {} });
      expect(noParam.structuredContent).toEqual({ name: null });

      const withParam = await conn.client.callTool({
        name: "get_files_name",
        arguments: { name: "readme.md" },
      });
      expect(withParam.structuredContent).toEqual({ name: "readme.md" });

      const note = await conn.client.callTool({
        name: "post_note",
        arguments: { body: "hello" },
      });
      expect(note.content).toEqual([{ type: "text", text: "echo:hello" }]);

      const icon = await conn.client.callTool({ name: "get_icon", arguments: {} });
      expect(icon.content).toEqual([
        {
          type: "image",
          data: Buffer.from([137, 80, 78, 71]).toString("base64"),
          mimeType: "image/png",
        },
      ]);

      const empty = await conn.client.callTool({ name: "delete_empty", arguments: {} });
      expect(empty.content).toEqual([]);

      const invalid = await conn.client.callTool({ name: "post_fail", arguments: { count: 1 } });
      expect(invalid.isError).toBe(true);
      expect(JSON.stringify(invalid.content)).toContain("errors");

      const missing = await conn.client.callTool({ name: "post_fail", arguments: { count: 99 } });
      expect(missing.isError).toBe(true);
      expect(missing.content).toEqual([
        { type: "text", text: JSON.stringify({ error: "missing" }) },
      ]);
    } finally {
      await conn.close();
    }
  });

  it("runs middlewares, context hooks, and forwards configured headers", async () => {
    const trelon = t.app({
      context: createContext({
        request: (req) => ({ requestAuth: req.headers.get("authorization") }),
      }),
    });
    const layout = t.layout("/*").use(async (_args, next) => next.provide({ role: "admin" }));

    const manifest: RouteManifest = {
      layouts: { "/*": layout },
      routes: {
        "/whoami": {
          GET: t
            .get("/whoami")
            .meta(mcpMeta.tool())
            .handler(({ ctx, ...rest }) =>
              ok({
                auth: (ctx as { requestAuth?: string | null }).requestAuth,
                role: (rest as { role?: string }).role,
              }),
            ),
        },
      },
      routeLayouts: { "/whoami": { GET: ["/*"] } },
    };

    const conn = await connectInMemory(manifest, {
      trelon,
      headers: { authorization: "Bearer test-token" },
    });
    try {
      const result = await conn.client.callTool({ name: "get_whoami", arguments: {} });
      expect(result.structuredContent).toEqual({
        auth: "Bearer test-token",
        role: "admin",
      });
    } finally {
      await conn.close();
    }
  });

  it("encodes form, urlencoded, text, and raw request bodies before dispatch", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/upload": {
          POST: t
            .post("/upload")
            .meta(mcpMeta.tool())
            .body(z.object({ title: z.string(), attachment: z.any() }), "form")
            .handler(() => ok({ uploaded: true })),
        },
        "/form": {
          POST: t
            .post("/form")
            .meta(mcpMeta.tool())
            .body(z.object({ amount: z.coerce.number(), note: z.string() }), "urlencoded")
            .handler(() => ok({ saved: true })),
        },
        "/text": {
          POST: t
            .post("/text")
            .meta(mcpMeta.tool())
            .body(z.string(), "text")
            .handler(() => ok({ echoed: true })),
        },
        "/raw": {
          POST: t
            .post("/raw")
            .meta(mcpMeta.tool())
            .body(z.unknown(), "raw")
            .handler(() => ok({ raw: true })),
        },
      },
    };

    const observed: {
      upload?: {
        contentType: string | null;
        title: FormDataEntryValue | null;
        attachmentIsBlob: boolean;
        attachmentText: string | null;
      };
      urlencoded?: { contentType: string | null; text: string };
      text?: { contentType: string | null; text: string };
      raw: Array<{ bytes: number[] }>;
    } = { raw: [] };

    const registrar = new McpRegistrar(manifest, {
      dispatch: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === "/upload") {
          const form = await request.formData();
          const attachment = form.get("attachment");
          observed.upload = {
            contentType: request.headers.get("content-type"),
            title: form.get("title"),
            attachmentIsBlob: attachment instanceof Blob,
            attachmentText: attachment instanceof Blob ? await attachment.text() : null,
          };
        } else if (pathname === "/form") {
          observed.urlencoded = {
            contentType: request.headers.get("content-type"),
            text: await request.text(),
          };
        } else if (pathname === "/text") {
          observed.text = {
            contentType: request.headers.get("content-type"),
            text: await request.text(),
          };
        } else if (pathname === "/raw") {
          observed.raw.push({ bytes: [...new Uint8Array(await request.arrayBuffer())] });
        }
        return new Response(JSON.stringify({ dispatched: pathname }), {
          headers: { "content-type": "application/json" },
        });
      },
      forwardHeaders: ["content-type"],
    });

    const server = new McpServer({ name: "body-test", version: "1.0.0" });
    const { tools } = await registrar.register(server);
    // Direct execution preserves Blob and Uint8Array arguments that JSON-RPC would serialize away.
    const ctx = {
      http: {
        req: new Request("http://localhost/.mcp", {
          headers: { "content-type": "application/json" },
        }),
      },
      mcpReq: { signal: new AbortController().signal, _meta: undefined },
    } as unknown as ServerContext;

    const uploadResult = await tools.post_upload!.executor(
      { title: "quarterly report", attachment: new Blob(["report-bytes"], { type: "text/plain" }) },
      ctx,
    );
    expect(uploadResult).toMatchObject({
      content: [{ type: "text", text: JSON.stringify({ dispatched: "/upload" }) }],
      structuredContent: { dispatched: "/upload" },
    });
    expect(observed.upload?.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(observed.upload?.title).toBe("quarterly report");
    expect(observed.upload?.attachmentIsBlob).toBe(true);
    expect(observed.upload?.attachmentText).toBe("report-bytes");

    const urlencodedResult = await tools.post_form!.executor({ amount: 7, note: "hi" }, ctx);
    expect(urlencodedResult.structuredContent).toEqual({ dispatched: "/form" });
    expect(observed.urlencoded?.contentType).toBe("application/x-www-form-urlencoded");
    expect(observed.urlencoded?.text).toBe("amount=7&note=hi");

    const textResult = await tools.post_text!.executor({ body: 42 }, ctx);
    expect(textResult.structuredContent).toEqual({ dispatched: "/text" });
    expect(observed.text).toEqual({
      contentType: "text/plain; charset=utf-8",
      text: "42",
    });

    const rawBytesResult = await tools.post_raw!.executor(
      { body: new Uint8Array([104, 105]) },
      ctx,
    );
    expect(rawBytesResult.structuredContent).toEqual({ dispatched: "/raw" });
    const rawStringResult = await tools.post_raw!.executor({ body: "plain" }, ctx);
    expect(rawStringResult.structuredContent).toEqual({ dispatched: "/raw" });
    expect(observed.raw).toEqual([{ bytes: [104, 105] }, { bytes: [112, 108, 97, 105, 110] }]);
  });

  it("rewrites nested $ref entries to $defs when dereferencing named body, query, and param schemas", async () => {
    const Tag = z.object({ label: z.string() }).meta({ ref: "Tag" });
    const Planet = z.object({ id: z.string(), tag: Tag }).meta({ ref: "Planet" });
    const Filter = z.object({ tag: Tag }).meta({ ref: "Filter" });
    const Param = z.object({ slug: z.string().min(1) }).meta({ ref: "SlugParam" });

    const manifest: RouteManifest = {
      routes: {
        "/planets/:slug": {
          POST: t
            .post("/planets/:slug")
            .meta(mcpMeta.tool())
            .params(Param)
            .body(Planet)
            .handler(({ req }) => ok({ slug: req.params.slug, ...req.body })),
        },
        "/search": {
          GET: t
            .get("/search")
            .meta(mcpMeta.tool())
            .query(Filter)
            .handler(({ req }) => ok(req.query)),
        },
      },
    };

    const conn = await connectInMemory(manifest);
    try {
      const { tools } = await conn.client.listTools();
      const byName = new Map(tools.map((tool) => [tool.name, tool]));

      const postSchema = byName.get("post_planets_slug")!.inputSchema;
      expect(JSON.stringify(postSchema)).not.toContain("#/components/schemas/");
      expect(postSchema).toMatchObject({
        type: "object",
        properties: {
          slug: { type: "string", minLength: 1 },
          id: { type: "string" },
          tag: { $ref: "#/$defs/Tag" },
        },
        required: ["slug", "id", "tag"],
        $defs: {
          Tag: expect.objectContaining({ type: "object" }),
        },
      });

      const searchSchema = byName.get("get_search")!.inputSchema;
      expect(JSON.stringify(searchSchema)).not.toContain("#/components/schemas/");
      expect(searchSchema).toMatchObject({
        type: "object",
        properties: {
          tag: { $ref: "#/$defs/Tag" },
        },
        required: ["tag"],
        $defs: {
          Tag: expect.objectContaining({ type: "object" }),
        },
      });
    } finally {
      await conn.close();
    }
  });

  it("rejects path traversal dot segments and leading wildcard slashes before dispatch", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/secret": {
          GET: t.get("/secret").handler(() => ok({ secret: true })),
        },
        "/files/*": {
          GET: t
            .get("/files/*")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ splat: req.params._splat })),
        },
        "/*": {
          GET: t
            .get("/*")
            .meta(mcpMeta.tool({ name: "get_root_wildcard" }))
            .handler(({ req }) => ok({ splat: req.params._splat })),
        },
        "/users/:id": {
          GET: t
            .get("/users/:id")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ id: req.params.id })),
        },
      },
    };

    const dispatched: string[] = [];
    const app = createTrelonApp(manifest);
    const registrar = new McpRegistrar(manifest, {
      dispatch: (req) => {
        dispatched.push(new URL(req.url).pathname);
        return app.fetch(req);
      },
    });
    const server = new McpServer({ name: "traversal-test", version: "1.0.0" });
    await registrar.register(server);
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "traversal-client", version: "1.0.0" });
    await Promise.all([server.connect(st), client.connect(ct)]);

    try {
      const attempts = await Promise.all(
        (
          [
            ["get_files_wildcard", { wildcard: "../secret" }],
            ["get_files_wildcard", { wildcard: "a/../../secret" }],
            ["get_files_wildcard", { wildcard: "./secret" }],
            ["get_users_id", { id: ".." }],
            ["get_users_id", { id: "." }],
          ] as const
        ).map(([name, args]) => client.callTool({ name, arguments: args })),
      );
      for (const res of attempts) {
        expect(res.isError).toBe(true);
        expect(JSON.stringify(res.content)).toMatch(/path traversal segments are not allowed/);
      }

      const leadingSlashAttempts = await Promise.all(
        (
          [
            ["get_root_wildcard", { wildcard: "/ignored/secret" }],
            ["get_files_wildcard", { wildcard: "/x" }],
          ] as const
        ).map(([name, args]) => client.callTool({ name, arguments: args })),
      );
      for (const res of leadingSlashAttempts) {
        expect(res.isError).toBe(true);
        expect(JSON.stringify(res.content)).toMatch(/a leading .*is not allowed/);
      }
      expect(dispatched).toEqual([]);

      const okRes = await client.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "docs/a.txt" },
      });
      expect(okRes.isError).toBeFalsy();
      expect(okRes.structuredContent).toEqual({ splat: "docs/a.txt" });
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  });
});

describe("serveMcp runtime plugin", () => {
  it("mounts Streamable HTTP MCP endpoint under basePath and executes routes via app.fetch", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/hello/:name": {
          GET: t
            .get("/hello/:name")
            .meta(mcpMeta.tool({ name: "greet", description: "Greet someone" }))
            .params(z.object({ name: z.string() }))
            .returns({ 200: z.object({ message: z.string() }) })
            .handler(({ req }) =>
              ok({
                message: `Hello ${req.params.name}`,
              }),
            ),
        },
      },
    };

    const trelon = t.app({
      basePath: "/api",
      notFound: () => new Response("custom-404", { status: 404 }),
    });
    const app = createTrelonApp(manifest, trelon, {
      plugins: [serveMcp({ name: "demo-mcp", version: "2.0.0" })],
    });

    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/api/.mcp"), {
      fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
    });
    const client = new Client({ name: "http-client", version: "1.0.0" });

    await client.connect(transport);
    try {
      expect(client.getServerVersion()).toEqual({ name: "demo-mcp", version: "2.0.0" });
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(["greet"]);

      const result = await client.callTool({ name: "greet", arguments: { name: "Trelon" } });
      expect(result.structuredContent).toEqual({ message: "Hello Trelon" });
    } finally {
      await client.close();
    }

    const notFoundRes = await app.request("/api/does-not-exist");
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.text()).toBe("custom-404");
  });

  it("throws when mounted without a route manifest", () => {
    const plugin = serveMcp();
    const fakeApp = createTrelonApp({ routes: {} });
    expect(() => plugin.mount(fakeApp, { basePath: "" })).toThrow(/Missing route manifest/);
  });

  it("forwards instructions, invokes opted-in ALL routes as POST, and avoids catch-all shadowing", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/hook": {
          ALL: t
            .all("/hook")
            .meta(mcpMeta.tool({ name: "run_hook" }))
            .handler(({ req }) => ok({ method: req.method })),
        },
        "/*": {
          ALL: t.all("/*").handler(() => ok({ caught: true })),
        },
      },
    };

    const app = createTrelonApp(manifest, undefined, {
      plugins: [serveMcp({ name: "shadow-test", version: "1.0.0", instructions: "Use carefully" })],
    });

    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/.mcp"), {
      fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
    });
    const client = new Client({ name: "shadow-client", version: "1.0.0" });

    await client.connect(transport);
    try {
      expect(client.getInstructions()).toBe("Use carefully");
      const res = await client.callTool({ name: "run_hook", arguments: {} });
      expect(res.structuredContent).toEqual({ method: "POST" });
    } finally {
      await client.close();
    }

    const fallback = await app.request("/other");
    expect(fallback.status).toBe(200);
    expect(await fallback.json()).toEqual({ caught: true });
  });

  it("blocks collisions by router registration order and handles empty segments and percent decoding", async () => {
    const manifest: RouteManifest = {
      routes: {
        "/users/admin": {
          GET: t.get("/users/admin").handler(() => ok({ handler: "hidden_admin" })),
        },
        "/users/:id": {
          GET: t
            .get("/users/:id")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ handler: "users_param", id: req.params.id })),
        },
        "/items/:id": {
          GET: t
            .get("/items/:id")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ handler: "items_param", id: req.params.id })),
        },
        "/items/special": {
          GET: t.get("/items/special").handler(() => ok({ handler: "hidden_special" })),
        },
        "/files/internal/keys": {
          GET: t.get("/files/internal/keys").handler(() => ok({ handler: "hidden_keys" })),
        },
        "/files/docs/a": {
          GET: t.get("/files/docs/a").handler(() => ok({ handler: "hidden_doc_a" })),
        },
        "/files/*": {
          GET: t
            .get("/files/*")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ handler: "files_splat", splat: req.params._splat })),
        },
        "/discounts/50%": {
          GET: t
            .get("/discounts/50%")
            .meta(mcpMeta.tool({ name: "get_discount_50" }))
            .handler(() => ok({ handler: "discount_50" })),
        },
        "/names/a%2Fb": {
          GET: t.get("/names/a%2Fb").handler(() => ok({ handler: "hidden_encoded" })),
        },
        "/names/bad%zé": {
          GET: t.get("/names/bad%zé").handler(() => ok({ handler: "hidden_multibyte" })),
        },
        "/names/:name": {
          GET: t
            .get("/names/:name")
            .meta(mcpMeta.tool())
            .handler(({ req }) => ok({ handler: "names_param", name: req.params.name })),
        },
      },
    };

    const app = createTrelonApp(manifest, undefined, {
      plugins: [serveMcp({ name: "collision-test", version: "1.0.0" })],
    });
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/.mcp"), {
      fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
    });
    const client = new Client({ name: "collision-client", version: "1.0.0" });

    await client.connect(transport);
    try {
      const adminCollision = await client.callTool({
        name: "get_users_id",
        arguments: { id: "admin" },
      });
      expect(adminCollision.isError).toBe(true);
      expect(JSON.stringify(adminCollision.content)).toContain("GET /users/admin");

      const itemsWinner = await client.callTool({
        name: "get_items_id",
        arguments: { id: "special" },
      });
      expect(itemsWinner.isError).toBeFalsy();
      expect(itemsWinner.structuredContent).toEqual({ handler: "items_param", id: "special" });

      const fileCollision = await client.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "internal/keys" },
      });
      expect(fileCollision.isError).toBe(true);
      expect(JSON.stringify(fileCollision.content)).toContain("GET /files/internal/keys");

      const docCollision = await client.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "docs/a" },
      });
      expect(docCollision.isError).toBe(true);
      expect(JSON.stringify(docCollision.content)).toContain("GET /files/docs/a");

      const doubleSlashOk = await client.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "docs//a" },
      });
      expect(doubleSlashOk.isError).toBeFalsy();
      expect(doubleSlashOk.structuredContent).toEqual({ handler: "files_splat", splat: "docs//a" });

      const percentOk = await client.callTool({ name: "get_discount_50", arguments: {} });
      expect(percentOk.isError).toBeFalsy();
      expect(percentOk.structuredContent).toEqual({ handler: "discount_50" });

      const encodedCollision = await client.callTool({
        name: "get_names_name",
        arguments: { name: "a/b" },
      });
      expect(encodedCollision.isError).toBe(true);
      expect(JSON.stringify(encodedCollision.content)).toContain("GET /names/a%2Fb");

      const multiByteCollision = await client.callTool({
        name: "get_names_name",
        arguments: { name: "bad%zé" },
      });
      expect(multiByteCollision.isError).toBe(true);
      expect(JSON.stringify(multiByteCollision.content)).toContain("GET /names/bad%zé");

      const okUser = await client.callTool({
        name: "get_users_id",
        arguments: { id: "alice" },
      });
      expect(okUser.isError).toBeFalsy();
      expect(okUser.structuredContent).toEqual({ handler: "users_param", id: "alice" });

      const okFile = await client.callTool({
        name: "get_files_wildcard",
        arguments: { wildcard: "docs/a.txt" },
      });
      expect(okFile.isError).toBeFalsy();
      expect(okFile.structuredContent).toEqual({ handler: "files_splat", splat: "docs/a.txt" });
    } finally {
      await client.close();
    }
  });
});

describe("@trelon/mcp/plugin CLI plugin", () => {
  it("generates mcp.gen.ts and registers the runtime plugin in routes.gen.ts", async () => {
    const cwd = makeTempProject("/api");
    const config = resolveConfig({
      plugins: [mcpPlugin({ name: "my-api", version: "1.2.3", path: "/mcp" })],
    });
    const session = createManifestSession({ cwd, config });

    await session.generate();
    await session.dispose();

    const genFile = join(cwd, "src/.trelon/mcp.gen.ts");
    const manifestFile = join(cwd, "src/.trelon/routes.gen.ts");

    expect(existsSync(genFile)).toBe(true);
    const genContent = readFileSync(genFile, "utf-8");
    expect(genContent).toContain('import { serveMcp } from "@trelon/mcp/runtime"');
    expect(genContent).toContain('"path": "/mcp"');
    expect(genContent).toContain('"name": "my-api"');
    expect(genContent).toContain('"version": "1.2.3"');

    const manifestContent = readFileSync(manifestFile, "utf-8");
    expect(manifestContent).toContain('import mcpRuntimePlugin from "./mcp.gen.js";');
    expect(manifestContent).toContain("{ plugins: [mcpRuntimePlugin] }");
  });

  it("removes mcp.gen.ts when disabled", async () => {
    const cwd = makeTempProject("/api");
    const genFile = join(cwd, "src/.trelon/mcp.gen.ts");

    const session1 = createManifestSession({
      cwd,
      config: resolveConfig({ plugins: [mcpPlugin()] }),
    });
    await session1.generate();
    await session1.dispose();
    expect(existsSync(genFile)).toBe(true);

    const session2 = createManifestSession({
      cwd,
      config: resolveConfig({ plugins: [mcpPlugin({ enabled: () => false })] }),
    });
    await session2.generate();
    await session2.dispose();
    expect(existsSync(genFile)).toBe(false);
    expect(readFileSync(join(cwd, "src/.trelon/routes.gen.ts"), "utf-8")).not.toContain(
      "mcpRuntimePlugin",
    );
  });

  it("rejects non-serializable function options clearly", async () => {
    const cwd = makeTempProject("/api");
    const badOptions = {
      name: "bad",
      filter: () => true,
    } as unknown as Parameters<typeof mcpPlugin>[0];
    const session = createManifestSession({
      cwd,
      config: resolveConfig({ plugins: [mcpPlugin(badOptions)] }),
    });

    await expect(session.generate()).rejects.toThrow(
      /cannot contain function-valued options.*filter/,
    );
    await session.dispose();
  });
});
