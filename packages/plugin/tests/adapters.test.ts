import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { trelon as esbuildTrelon } from "../src/esbuild.js";
import type { NitroInstance } from "../src/nitro-setup.js";
import { trelon as nitroTrelon } from "../src/nitro.js";
import { trelon as rolldownTrelon } from "../src/rolldown.js";
import { trelon as rollupTrelon } from "../src/rollup.js";
import { trelon as rspackTrelon } from "../src/rspack.js";
import { trelon as viteTrelon } from "../src/vite.js";
import type { TrelonVitePlugin } from "../src/vite/manifest.js";
import { trelon as webpackTrelon } from "../src/webpack.js";

const pluginName = (plugin: unknown) => {
  const first = Array.isArray(plugin) ? plugin[0] : plugin;
  return first && typeof first === "object" && "name" in first ? first.name : undefined;
};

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

  it("attaches Nitro setup unless mode is codegen", () => {
    const defaultManifest = viteTrelon()[0] as TrelonVitePlugin;
    expect(typeof defaultManifest.nitro?.setup).toBe("function");
    expect(typeof nitroTrelon().setup).toBe("function");

    const codegenManifest = viteTrelon({ mode: "codegen" })[0] as TrelonVitePlugin;
    expect(codegenManifest.nitro).toBeUndefined();
  });

  it("nitro setup fails loudly when server.ts is missing", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-missing-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      const nitro: NitroInstance = {
        options: { rootDir: tempDir, dev: false },
        hooks: { hook: () => {} },
      };

      await expect(nitroTrelon().setup(nitro)).rejects.toThrow(/Server entry not found/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro setup defaults to standalone mode overriding virtual app and routing without handlers", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-standalone-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const nitro: NitroInstance = {
        options: { rootDir: tempDir, dev: false, virtual: {}, handlers: [] },
        hooks: { hook: () => {} },
      };

      await nitroTrelon().setup(nitro);

      expect(nitro.options.handlers).toEqual([]);
      expect(nitro.options.virtual?.["#trelon/virtual/nitro-handler"]).toBeUndefined();

      const appRender = nitro.options.virtual?.["#nitro/virtual/app"];
      const routingRender = nitro.options.virtual?.["#nitro/virtual/routing"];
      expect(typeof appRender).toBe("function");
      expect(typeof routingRender).toBe("function");

      const appSource = typeof appRender === "function" ? await appRender() : "";
      expect(appSource).toContain("export function createNitroApp()");
      expect(appSource).toContain("export function initNitroPlugins(nitroApp)");
      expect(appSource).toContain("fetch: (req) => app.fetch(req)");
      expect(appSource).not.toContain("#nitro/virtual/public-assets");
      expect(appSource).not.toContain("#trelon/virtual/spa-html");
      expect(appSource).not.toContain("#nitro/virtual/renderer-template");
      expect(appSource).not.toContain("\\");

      const routingSource = typeof routingRender === "function" ? await routingRender() : "";
      expect(routingSource).toContain("export const findRouteRules = () => [];");
      expect(routingSource).toContain("export const findRoute = () => undefined;");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro standalone wires public-assets and spa-html without importing Nitro renderer-template", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-standalone-spa-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const nitro: NitroInstance = {
        options: {
          rootDir: tempDir,
          dev: false,
          publicAssets: [{ dir: "./public" }],
          virtual: {},
          handlers: [],
        },
        hooks: { hook: () => {} },
        _pageTemplate: { html: async () => "<!doctype html><html><body>SPA</body></html>" },
      };

      await nitroTrelon({ basePath: "api/" }).setup(nitro);

      const appRender = nitro.options.virtual?.["#nitro/virtual/app"];
      const htmlRender = nitro.options.virtual?.["#trelon/virtual/spa-html"];
      const appSource = typeof appRender === "function" ? await appRender() : "";
      const htmlSource = typeof htmlRender === "function" ? await htmlRender() : "";

      expect(appSource).toContain('const explicitBase = "/api";');
      expect(appSource).toContain("#nitro/virtual/public-assets");
      expect(appSource).toContain('import spaHtml from "#trelon/virtual/spa-html";');
      expect(appSource).not.toContain("#nitro/virtual/renderer-template");
      expect(htmlSource).toContain("<body>SPA</body>");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro setup with standalone: false registers a virtual middleware handler without overriding virtual app or routing", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-handler-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const nitro: NitroInstance = {
        options: { rootDir: tempDir, dev: false, virtual: {}, handlers: [] },
        hooks: { hook: () => {} },
      };

      await nitroTrelon({ basePath: "api/", standalone: false }).setup(nitro);

      expect(nitro.options.virtual?.["#nitro/virtual/app"]).toBeUndefined();
      expect(nitro.options.virtual?.["#nitro/virtual/routing"]).toBeUndefined();
      expect(nitro.options.handlers).toEqual([
        {
          route: "/**",
          middleware: true,
          lazy: false,
          handler: "#trelon/virtual/nitro-handler",
        },
      ]);

      const render = nitro.options.virtual?.["#trelon/virtual/nitro-handler"];
      expect(typeof render).toBe("function");
      const source = typeof render === "function" ? await render() : "";
      expect(source).toContain('const explicitBase = "/api";');
      expect(source).toContain("app.fetch(event.req)");
      expect(source).not.toContain("\\");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro setup skips handler and virtual overrides when an SSR service owns routing", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-ssr-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      const nitro: NitroInstance = {
        options: {
          rootDir: tempDir,
          dev: false,
          services: { ssr: "./ssr.mjs" },
          virtual: {},
          handlers: [],
        },
        hooks: { hook: () => {} },
      };

      await nitroTrelon().setup(nitro);

      expect(nitro.options.handlers).toEqual([]);
      expect(nitro.options.virtual?.["#trelon/virtual/nitro-handler"]).toBeUndefined();
      expect(nitro.options.virtual?.["#nitro/virtual/app"]).toBeUndefined();
      expect(nitro.options.virtual?.["#nitro/virtual/routing"]).toBeUndefined();
      expect(existsSync(join(tempDir, "src", ".trelon", "routes.gen.ts"))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro setup executes configured TrelonBuildPlugins and disposes on close", async () => {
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
      generate(ctx: { paths: { outputDir: string } }) {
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
      const nitro: NitroInstance = {
        options: { rootDir: tempDir, dev: false },
        hooks: {
          hook: (name, fn) => {
            if (name === "close") closeHook = fn;
          },
        },
      };

      await nitroTrelon().setup(nitro);

      expect(existsSync(join(tempDir, "src", ".trelon", "nitro-plugin.json"))).toBe(true);
      const manifest = readFileSync(join(tempDir, "src", ".trelon", "routes.gen.ts"), "utf-8");
      expect(manifest).toContain('"/ping"');
      expect(typeof closeHook).toBe("function");
      await closeHook!();
      expect(existsSync(join(tempDir, "src", ".trelon", "nitro-ended.txt"))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
