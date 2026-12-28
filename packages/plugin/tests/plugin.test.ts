import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { trelonUnplugin } from "../src/core.js";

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

  it("buildStart generates a pure manifest without createTrelonApp or defineTrelon", async () => {
    writeFileSync(join(routesDir, "users.get.ts"), ROUTE_SOURCE("/users"));

    await buildStart(createPlugin());

    const manifest = readFileSync(join(outputDir, "routes.gen.ts"), "utf-8");
    expect(manifest).toContain('"/users"');
    expect(manifest).not.toContain("createTrelonApp");
    expect(manifest).not.toContain("defineTrelon");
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
});
