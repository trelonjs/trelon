import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { assertServerEntry, trelonUnplugin } from "../src/core.js";
import { nitroHandlerSource, nitroStandaloneAppSource, serveShimSource } from "../src/entries.js";

const ROUTE_SOURCE = (path: string) =>
  `import { t } from "@trelon/router";\nexport default t.get("${path}").handler(() => Response.json({ ok: true }));`;

describe("@trelon/plugin core", () => {
  let tempDir: string;
  let routesDir: string;
  let outputDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-plugin-test-"));
    routesDir = join(tempDir, "src", "routes");
    outputDir = join(tempDir, "src", ".trelon");
    mkdirSync(routesDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  const createPlugin = (options: Record<string, unknown> = {}) => {
    const raw = trelonUnplugin.raw({ cwd: tempDir, ...options }, { framework: "rollup" } as any);
    return (Array.isArray(raw) ? raw[0] : raw) as any;
  };
  const buildStart = (plugin: any) => plugin.buildStart.call({});
  const watchChange = (plugin: any, file: string) => plugin.watchChange.call({}, file, {});

  it("buildStart generates a pure manifest without createTrelonApp or serve shim", async () => {
    writeFileSync(join(routesDir, "users.get.ts"), ROUTE_SOURCE("/users"));

    await buildStart(createPlugin());

    const manifest = readFileSync(join(outputDir, "routes.gen.ts"), "utf-8");
    expect(manifest).toContain('"/users"');
    expect(manifest).not.toContain("createTrelonApp");
    expect(manifest).not.toContain("defineTrelonServer");
  });

  describe("watchChange", () => {
    it("regenerates and auto-fixes mismatched route paths while ignoring output and -prefixed files", async () => {
      const plugin = createPlugin();
      await buildStart(plugin);

      const added = join(routesDir, "posts.get.ts");
      writeFileSync(added, ROUTE_SOURCE("/posts"));
      await watchChange(plugin, added);
      expect(readFileSync(join(outputDir, "routes.gen.ts"), "utf-8")).toContain('"/posts"');

      const renamed = join(routesDir, "articles.get.ts");
      writeFileSync(renamed, ROUTE_SOURCE("/old-articles"));
      await watchChange(plugin, renamed);
      expect(readFileSync(renamed, "utf-8")).toContain('t.get("/articles")');
      expect(readFileSync(join(outputDir, "routes.gen.ts"), "utf-8")).toContain('"/articles"');

      const manifest = join(outputDir, "routes.gen.ts");
      const before = readFileSync(manifest, "utf-8");
      writeFileSync(join(routesDir, "late.get.ts"), ROUTE_SOURCE("/late"));
      await watchChange(plugin, manifest);
      expect(readFileSync(manifest, "utf-8")).toBe(before);

      const ignored = join(routesDir, "-shared", "helper.ts");
      mkdirSync(join(routesDir, "-shared"), { recursive: true });
      writeFileSync(ignored, "export const helper = true;\n");
      await watchChange(plugin, ignored);
      expect(readFileSync(manifest, "utf-8")).toBe(before);
    });
  });

  it("assertServerEntry fails loudly with actionable guidance when missing", () => {
    const missing = join(tempDir, "src", "server.ts");
    expect(() => assertServerEntry(missing)).toThrow(/defineTrelonServer/);

    writeFileSync(missing, "export default { fetch: () => new Response('ok') };\n");
    expect(() => assertServerEntry(missing)).not.toThrow();
  });

  describe("generated entries", () => {
    const serverImport = "../server.js";

    it("serve shim wraps user server.ts with srvx serve()", () => {
      const code = serveShimSource(serverImport);

      expect(code).toContain('import { FastResponse, serve } from "srvx";');
      expect(code).toContain('import trelonApp from "../server.js";');
      expect(code).toContain("serve({ fetch });");
      expect(code).not.toContain("@trelon/router/server/serve");
      expect(code).not.toContain("process.argv[1]");
    });

    it("serve shim wires static client, spa fallback, and ssr entry via inline createEntry", () => {
      const code = serveShimSource(serverImport, {
        staticClient: true,
        spaHtml: true,
        basePath: "/api",
      });
      expect(code).toContain('import { staticMiddleware } from "srvx/static";');
      expect(code).toContain("createEntry(");
      expect(code).toContain('basePath: "/api"');
      expect(code).toContain("spaHtml");

      const ssrCode = serveShimSource(serverImport, {
        staticClient: true,
        ssrEntry: "./_ssr/server.js",
      });
      expect(ssrCode).toContain('import ssrEntry from "./_ssr/server.js";');
      expect(ssrCode).toContain("ssr: ssrEntry");
    });

    it.each([
      ["standalone app", nitroStandaloneAppSource],
      ["handler", nitroHandlerSource],
    ])("nitro %s normalizes Windows-style paths and imports user server.ts", (_name, render) => {
      const code = render("C:\\Users\\alice\\project\\src\\server.ts");
      expect(code).toContain('import trelonApp from "C:/Users/alice/project/src/server.ts";');
      expect(code).not.toContain("\\");
    });

    it("nitro standalone uses zero h3/rou3 imports for static assets, SSR, and SPA HTML", () => {
      const code = nitroStandaloneAppSource("/app/src/server.ts", {
        staticAssets: true,
        ssr: true,
        spaHtml: true,
      });
      expect(code).toContain('from "#nitro/virtual/public-assets"');
      expect(code).toContain('from "#nitro/virtual/services"');
      expect(code).toContain('from "#trelon/virtual/spa-html"');
      expect(code).not.toContain("h3");
      expect(code).not.toContain("rou3");
    });
  });
});
