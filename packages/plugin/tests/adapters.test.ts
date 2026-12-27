import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { trelon as esbuildTrelon } from "../src/esbuild.js";
import { trelon as nitroTrelon } from "../src/nitro.js";
import { trelon as rolldownTrelon } from "../src/rolldown.js";
import { trelon as rollupTrelon } from "../src/rollup.js";
import { trelon as rspackTrelon } from "../src/rspack.js";
import { trelon as viteTrelon } from "../src/vite.js";
import { trelon as webpackTrelon } from "../src/webpack.js";

const pluginName = (plugin: any) => (Array.isArray(plugin) ? plugin[0] : plugin).name;

describe("bundler subpath adapters", () => {
  it.each([
    ["vite", viteTrelon],
    ["rollup", rollupTrelon],
    ["rolldown", rolldownTrelon],
    ["esbuild", esbuildTrelon],
    ["nitro", nitroTrelon],
  ])("%s adapter creates a named plugin", (_bundler, trelon) => {
    expect(pluginName(trelon())).toBe("trelon:plugin");
  });

  it.each([
    ["webpack", webpackTrelon],
    ["rspack", rspackTrelon],
  ])("%s adapter creates an applicable plugin", (_bundler, trelon) => {
    expect(typeof trelon().apply).toBe("function");
  });

  it("vite plugin carries the Nitro hook, and the nitro module exposes setup", () => {
    const manifestPlugin = viteTrelon()[0] as any;
    expect(typeof manifestPlugin.nitro.setup).toBe("function");
    expect(typeof nitroTrelon().setup).toBe("function");
  });

  it("nitro setup fails loudly when server.ts is missing", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-missing-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      const nitroMock: any = {
        options: { rootDir: tempDir, dev: false },
        hooks: { hook: () => {} },
      };

      await expect(nitroTrelon().setup(nitroMock)).rejects.toThrow(/Server entry not found/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro setup executes configured TrelonBuildPlugins in build mode", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-plugin-"));
    try {
      const routesDir = join(tempDir, "src", "routes");
      mkdirSync(routesDir, { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      writeFileSync(
        join(routesDir, "ping.get.ts"),
        'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => new Response("ok"));\n',
      );
      writeFileSync(
        join(tempDir, "trelon.config.ts"),
        `import { writeFileSync } from "node:fs";
import { join } from "node:path";
export default {
  plugins: [
    {
      name: "nitro-test-plugin",
      generate(ctx: any) {
        writeFileSync(join(ctx.paths.outputDir, "nitro-plugin.json"), '{"ok":true}');
      },
      buildEnd() {
        writeFileSync(join(import.meta.dirname, "src", ".trelon", "nitro-ended.txt"), "ended");
      },
    },
  ],
};
`,
      );

      let closeHook: (() => Promise<void> | void) | undefined;
      const nitroMock: any = {
        options: { rootDir: tempDir, dev: false },
        hooks: {
          hook: (name: string, fn: () => Promise<void> | void) => {
            if (name === "close") closeHook = fn;
          },
        },
      };

      await nitroTrelon().setup(nitroMock);

      expect(existsSync(join(tempDir, "src", ".trelon", "nitro-plugin.json"))).toBe(true);
      const manifest = readFileSync(join(tempDir, "src", ".trelon", "routes.gen.ts"), "utf-8");
      expect(manifest).toContain('"/ping"');
      expect(manifest).not.toContain("createTrelonApp");
      expect(typeof closeHook).toBe("function");
      await closeHook!();
      expect(existsSync(join(tempDir, "src", ".trelon", "nitro-ended.txt"))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
