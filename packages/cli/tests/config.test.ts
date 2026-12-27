import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadConfig, resolveConfig, resolvePaths } from "../src/config.js";

describe("cli config", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-config-test-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("resolveConfig fills defaults once", () => {
    expect(resolveConfig()).toEqual({
      serverDir: "src",
      routesDir: "routes",
      outputDir: ".trelon",
      context: "context.ts",
      server: "server.ts",
      importExt: ".js",
      plugins: [],
    });
  });

  it.each([
    [true, ".js"],
    [false, ""],
    ["mjs", ".mjs"],
    [".mjs", ".mjs"],
    ["  ", ""],
  ])("extension %j becomes import suffix %j", (extension, importExt) => {
    expect(resolveConfig({ extension }).importExt).toBe(importExt);
  });

  it("loads defaults when no config file exists", async () => {
    expect(await loadConfig(tempDir)).toEqual({
      serverDir: "src",
      routesDir: "routes",
      outputDir: ".trelon",
      context: "context.ts",
      server: "server.ts",
      importExt: ".js",
      plugins: [],
    });
  });

  it.each([
    ["trelon.config.ts", "export default { routesDir: 'ts-routes', server: 'entry.ts' };"],
    ["trelon.config.js", "export default { routesDir: 'ts-routes', server: 'entry.ts' };"],
    ["trelon.config.mjs", "export default { routesDir: 'ts-routes', server: 'entry.ts' };"],
    ["trelon.config.cjs", "module.exports = { routesDir: 'ts-routes', server: 'entry.ts' };"],
    [
      "trelon.config.ts",
      "export default async () => ({ routesDir: 'ts-routes', server: 'entry.ts' });",
    ],
  ])("loads %s", async (fileName, source) => {
    writeFileSync(join(tempDir, fileName), source, "utf-8");

    const loaded = await loadConfig(tempDir);
    expect(loaded).toMatchObject({
      routesDir: "ts-routes",
      server: "entry.ts",
      outputDir: ".trelon",
      configFile: join(tempDir, fileName),
    });
  });

  it("throws when a specified config file is missing", async () => {
    await expect(loadConfig(tempDir, "./nonexistent.config.ts")).rejects.toThrow(
      /Config file not found/,
    );
  });

  it("wraps errors thrown while evaluating the config", async () => {
    writeFileSync(join(tempDir, "trelon.config.ts"), "throw new Error('boom');", "utf-8");
    await expect(loadConfig(tempDir)).rejects.toThrow(/Failed to load config file .*boom/);
  });

  describe("resolvePaths", () => {
    it("resolves everything relative to serverDir", () => {
      expect(resolvePaths(resolveConfig(), tempDir)).toEqual({
        serverDir: join(tempDir, "src"),
        routesDir: join(tempDir, "src", "routes"),
        outputDir: join(tempDir, "src", ".trelon"),
        contextFile: join(tempDir, "src", "context.ts"),
        serverFile: join(tempDir, "src", "server.ts"),
        manifestFile: join(tempDir, "src", ".trelon", "routes.gen.ts"),
      });
    });

    it("keeps absolute Windows-style overrides and normalizes backslashes", () => {
      const cwd = "C:/Users/alice/project";
      const paths = resolvePaths(
        resolveConfig({
          routesDir: "D:\\custom\\routes",
          outputDir: "gen\\out",
          context: "D:\\custom\\context.ts",
          server: "D:\\custom\\server.ts",
        }),
        cwd,
      );

      expect(paths.routesDir).toBe("D:/custom/routes");
      expect(paths.outputDir).toBe("C:/Users/alice/project/src/gen/out");
      expect(paths.contextFile).toBe("D:/custom/context.ts");
      expect(paths.serverFile).toBe("D:/custom/server.ts");
    });
  });
});
