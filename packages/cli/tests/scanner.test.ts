import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scanRoutes, validateAst } from "../src/scanner.js";

describe("route scanner and AST validation", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-scanner-test-"));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  it("scans valid routes and layouts (.ts and .tsx) and ignores files with '-' prefix", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(routesDir, { recursive: true });
    mkdirSync(join(routesDir, "admin"), { recursive: true });
    mkdirSync(join(routesDir, "-shared"), { recursive: true });

    // Root layout
    writeFileSync(
      join(routesDir, "$.ts"),
      'import { t } from "@trelon/router";\nexport default t.layout("/*").use(async (_c, next) => next());',
    );

    // Root route (.tsx)
    writeFileSync(
      join(routesDir, "index.get.tsx"),
      'import { t } from "@trelon/router";\nexport default t.get("/").handler(() => new Response("home"));',
    );

    // Child route (.ts)
    writeFileSync(
      join(routesDir, "admin", "users.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/admin/users").handler(() => new Response("users"));',
    );

    // Ignored files
    writeFileSync(join(routesDir, "-types.ts"), "export type User = { id: string };");
    writeFileSync(join(routesDir, "-shared", "utils.ts"), "export const noop = () => {};");

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(0);
    expect(result.routes).toHaveLength(2);
    expect(result.layouts).toHaveLength(1);

    expect(result.layouts[0]?.layoutId).toBe("/*");
    expect(result.routes.map((r) => r.canonicalPath).sort()).toEqual(["/", "/admin/users"]);
  });

  it("flags diagnostic when route file is missing default export", () => {
    const diags = validateAst("users.get.ts", "export const foo = 1;", {
      kind: "route",
      verb: "get",
      canonicalPath: "/users",
    });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/Missing default export/);
  });

  it("flags diagnostic when layout file is missing default export", () => {
    const diags = validateAst("admin.ts", "export const adminRole = 'admin';", {
      kind: "layout",
      layoutId: "/*",
    });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/Missing default export/);
  });

  it("flags diagnostic when route HTTP verb mismatches filename verb", () => {
    const code =
      'import { t } from "@trelon/router";\nexport default t.post("/users").handler(() => new Response("ok"));';
    const diags = validateAst("users.get.ts", code, {
      kind: "route",
      verb: "get",
      canonicalPath: "/users",
    });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/Mismatched HTTP method/);
  });

  it("flags diagnostic when route builder path argument mismatches canonical URL", () => {
    const code =
      'import { t } from "@trelon/router";\nexport default t.get("/different").handler(() => new Response("ok"));';
    const diags = validateAst("users.get.ts", code, {
      kind: "route",
      verb: "get",
      canonicalPath: "/users",
    });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/Mismatched route path/);
  });

  it("flags diagnostic when route builder passes filesystem tokens like $param", () => {
    const code =
      'import { t } from "@trelon/router";\nexport default t.get("/users/$id").handler(() => new Response("ok"));';
    const diags = validateAst("users.$id.get.ts", code, {
      kind: "route",
      verb: "get",
      canonicalPath: "/users/:id",
    });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/contains filesystem tokens/);
  });

  it("flags diagnostic when a non-verb file does not export a layout", () => {
    const code =
      'import { t } from "@trelon/router";\nexport default t.get("/users").handler(() => new Response("ok"));';
    const diags = validateAst("helpers.ts", code, { kind: "layout", layoutId: "/helpers/*" });
    expect(diags).toHaveLength(1);
    expect(diags[0]?.message).toMatch(/Layout files must export default "t\.layout\(\.\.\.\)"/);
  });

  it("detects route collision between different files resolving to identical path and method", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(join(routesDir, "posts", "$id"), { recursive: true });

    // File 1: posts.$id.get.ts -> GET /posts/:id
    writeFileSync(
      join(routesDir, "posts.$id.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/posts/:id").handler(() => new Response("ok"));',
    );

    // File 2: posts/$id/index.get.ts -> GET /posts/:id
    writeFileSync(
      join(routesDir, "posts", "$id", "index.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/posts/:id").handler(() => new Response("ok"));',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(/Route collision detected/);
    expect(result.diagnostics[0]?.message).toMatch(/GET \/posts\/:id/);
  });

  it("detects layout collision between sibling and nested layouts", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(join(routesDir, "admin"), { recursive: true });

    // Sibling layout: admin.ts
    writeFileSync(
      join(routesDir, "admin.ts"),
      'import { t } from "@trelon/router";\nexport default t.layout("/admin/*");',
    );

    // Nested layout: admin/$.ts
    writeFileSync(
      join(routesDir, "admin", "$.ts"),
      'import { t } from "@trelon/router";\nexport default t.layout("/admin/*");',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(/Layout collision detected/);
    expect(result.diagnostics[0]?.message).toMatch(/admin/);
  });

  it("reports diagnostic error for missing layout path argument", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(routesDir, { recursive: true });

    writeFileSync(
      join(routesDir, "$.ts"),
      'import { t } from "@trelon/router";\nexport default t.layout();',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(
      /Layout definition in ".*" must provide a static string path argument/,
    );
    expect(result.diagnostics[0]?.message).toMatch(/canonical layout pattern "\/\*"/);
  });

  it("reports diagnostic error for invalid bracket escaping like [...slug]", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(routesDir, { recursive: true });

    writeFileSync(
      join(routesDir, "[...slug].get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/:slug").handler(() => new Response("ok"));',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(/and "\[\.\.\.slug\]" is not supported/);
  });

  it("reports diagnostic error for mismatched layout path argument", () => {
    const routesDir = join(tempDir, "routes");
    mkdirSync(join(routesDir, "admin"), { recursive: true });

    writeFileSync(
      join(routesDir, "admin.ts"),
      'import { t } from "@trelon/router";\nexport default t.layout("/wrong/*");',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(/Mismatched layout path/);
    expect(result.diagnostics[0]?.message).toMatch(/Expected path pattern "\/admin\/\*"/);
  });

  it("discovers .all, .any, .query, and .options route files and verifies AST", () => {
    const routesDir = join(tempDir, "routes-multimethod");
    mkdirSync(routesDir, { recursive: true });

    writeFileSync(
      join(routesDir, "proxy.$.all.ts"),
      'import { t } from "@trelon/router";\nexport default t.all("/proxy/*").handler(() => new Response("all"));',
    );
    writeFileSync(
      join(routesDir, "webhook.any.ts"),
      'import { t } from "@trelon/router";\nexport default t.any("/webhook", ["GET", "POST"]).handler(() => new Response("any"));',
    );
    writeFileSync(
      join(routesDir, "search.query.ts"),
      'import { t } from "@trelon/router";\nexport default t.query("/search").handler(() => new Response("query"));',
    );
    writeFileSync(
      join(routesDir, "cors.options.ts"),
      'import { t } from "@trelon/router";\nexport default t.options("/cors").handler(() => new Response("options"));',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(0);
    expect(result.routes).toHaveLength(4);

    const allRoute = result.routes.find((r) => r.method === "ALL");
    expect(allRoute).toBeDefined();
    expect(allRoute?.canonicalPath).toBe("/proxy/*");

    const anyRoute = result.routes.find((r) => r.method === "ANY");
    expect(anyRoute).toBeDefined();
    expect(anyRoute?.canonicalPath).toBe("/webhook");

    const queryRoute = result.routes.find((r) => r.method === "QUERY");
    expect(queryRoute).toBeDefined();
    expect(queryRoute?.canonicalPath).toBe("/search");

    const optionsRoute = result.routes.find((r) => r.method === "OPTIONS");
    expect(optionsRoute).toBeDefined();
    expect(optionsRoute?.canonicalPath).toBe("/cors");
  });

  it("reports diagnostic error when t.any is missing methods array argument", () => {
    const routesDir = join(tempDir, "routes-missing-any-args");
    mkdirSync(routesDir, { recursive: true });

    writeFileSync(
      join(routesDir, "events.any.ts"),
      'import { t } from "@trelon/router";\nexport default t.any("/events").handler(() => new Response("ok"));',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(
      /must provide an array of HTTP methods as the second argument/,
    );
  });

  it("does not scaffold invalid layout files with trailing underscores and emits diagnostic", () => {
    const routesDir = join(tempDir, "routes-scaffold-invalid-layout");
    mkdirSync(routesDir, { recursive: true });

    const layoutFile = join(routesDir, "admin_.ts");
    writeFileSync(layoutFile, "");

    const result = scanRoutes({ routesDir, cwd: tempDir, scaffold: true });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toMatch(/Layout files cannot have trailing underscores/);
    expect(result.diagnostics[0]?.message).toMatch(/_auth\.ts/);
    expect(result.layouts).toHaveLength(0);

    // Ensure the file was not scaffolded
    const content = readFileSync(layoutFile, "utf-8");
    expect(content).toBe("");
  });

  it("auto-fixes mismatched route and layout paths using double quotes and preserves unicode offsets", () => {
    const routesDir = join(tempDir, "routes-fix-paths");
    mkdirSync(routesDir, { recursive: true });

    const doubleQuoted = join(routesDir, "posts.get.ts");
    const singleQuoted = join(routesDir, "users.$id.get.ts");
    const templateQuoted = join(routesDir, "items.get.ts");
    const layoutFile = join(routesDir, "admin.ts");

    writeFileSync(
      doubleQuoted,
      '// 🚀 café\nimport { t } from "@trelon/router";\nexport default t.get("/old-posts").handler(() => new Response("ok"));\n',
    );
    writeFileSync(
      singleQuoted,
      `import { t } from "@trelon/router";\nexport default t.get('/users/$id').handler(() => new Response("ok"));\n`,
    );
    writeFileSync(
      templateQuoted,
      'import { t } from "@trelon/router";\nexport default t.get(`/old-items`).handler(() => new Response("ok"));\n',
    );
    writeFileSync(
      layoutFile,
      'import { t } from "@trelon/router";\nexport default t.layout("/old/*");\n',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir, fix: true });
    expect(result.diagnostics).toHaveLength(0);
    expect(readFileSync(doubleQuoted, "utf-8")).toContain('t.get("/posts")');
    expect(readFileSync(doubleQuoted, "utf-8")).toContain("// 🚀 café");
    expect(readFileSync(singleQuoted, "utf-8")).toContain('t.get("/users/:id")');
    expect(readFileSync(templateQuoted, "utf-8")).toContain('t.get("/items")');
    expect(readFileSync(layoutFile, "utf-8")).toContain('t.layout("/admin/*")');
  });

  it("auto-fixes HTTP verb mismatches and t.any methods arguments", () => {
    const routesDir = join(tempDir, "routes-fix-verbs");
    mkdirSync(routesDir, { recursive: true });

    const verbSwap = join(routesDir, "users.post.ts");
    const toAny = join(routesDir, "webhook.any.ts");
    const fromAny = join(routesDir, "items.delete.ts");
    const missingAnyArgs = join(routesDir, "events.any.ts");

    writeFileSync(
      verbSwap,
      'import { t } from "@trelon/router";\nexport default t.get("/old").handler(() => new Response("ok"));\n',
    );
    writeFileSync(
      toAny,
      'import { t } from "@trelon/router";\nexport default t.put("/old-hook").handler(() => new Response("ok"));\n',
    );
    writeFileSync(
      fromAny,
      'import { t } from "@trelon/router";\nexport default t.any("/old-items", ["GET", "POST"],).handler(() => new Response("ok"));\n',
    );
    writeFileSync(
      missingAnyArgs,
      'import { t } from "@trelon/router";\nexport default t.any("/old-events").handler(() => new Response("ok"));\n',
    );

    const result = scanRoutes({ routesDir, cwd: tempDir, fix: true });
    expect(result.diagnostics).toHaveLength(0);
    expect(readFileSync(verbSwap, "utf-8")).toContain('t.post("/users")');
    expect(readFileSync(toAny, "utf-8")).toContain('t.any("/webhook", ["PUT"])');
    expect(readFileSync(fromAny, "utf-8")).toContain('t.delete("/items")');
    expect(readFileSync(missingAnyArgs, "utf-8")).toContain('t.any("/events", ["GET", "POST"])');
  });

  it("replaces dynamic paths with a warning and leaves non-route builders unfixed", () => {
    const routesDir = join(tempDir, "routes-unfixable");
    mkdirSync(routesDir, { recursive: true });

    const dynamicPath = join(routesDir, "dyn.get.ts");
    const layoutMismatch = join(routesDir, "helpers.ts");
    const middlewareRoute = join(routesDir, "users.get.ts");
    const dynamicSource =
      'import { t } from "@trelon/router";\nconst p = "/dyn";\nexport default t.post(p).handler(() => new Response("ok"));\n';
    const layoutSource =
      'import { t } from "@trelon/router";\nexport default t.get("/helpers").handler(() => new Response("ok"));\n';
    const middlewareSource =
      'import { t } from "@trelon/router";\nexport default t.middleware(async (_ctx, next) => next());\n';

    writeFileSync(dynamicPath, dynamicSource);
    writeFileSync(layoutMismatch, layoutSource);
    writeFileSync(middlewareRoute, middlewareSource);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = scanRoutes({ routesDir, cwd: tempDir, fix: true });
      expect(result.diagnostics).toHaveLength(2);
      expect(readFileSync(dynamicPath, "utf-8")).toContain('t.get("/dyn")');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("Replaced dynamic route path"));
      expect(readFileSync(layoutMismatch, "utf-8")).toBe(layoutSource);
      expect(readFileSync(middlewareRoute, "utf-8")).toBe(middlewareSource);
    } finally {
      warn.mockRestore();
    }
  });
});
