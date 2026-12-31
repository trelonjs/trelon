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
import {
  createNitroStandaloneApp,
  type NitroPublicAssetLookup,
  type NitroPublicAssets,
} from "../src/runtime/nitro.js";
import { trelon as viteTrelon, type TrelonVitePlugin } from "../src/vite.js";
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

  it("nitro setup overrides virtual app and routing with a minimal pass-through for API-only builds", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-standalone-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const nitro: NitroInstance = {
        options: { rootDir: tempDir, dev: false, virtual: {} },
        hooks: { hook: () => {} },
      };

      await nitroTrelon().setup(nitro);

      expect(nitro.options.virtual?.["#trelon/virtual/nitro-handler"]).toBeUndefined();

      const appRender = nitro.options.virtual?.["#nitro/virtual/app"];
      const routingRender = nitro.options.virtual?.["#nitro/virtual/routing"];
      const appSource = typeof appRender === "function" ? await appRender() : "";
      expect(appSource).toContain("createNitroStandaloneApp");
      expect(appSource).toContain("createNitroApp, initNitroPlugins");
      expect(appSource).not.toContain("#nitro/virtual/public-assets");
      expect(appSource).not.toContain("#trelon/virtual/html-template");
      expect(appSource).not.toContain("#nitro/virtual/renderer-template");
      expect(appSource).not.toContain("\\");

      const routingSource = typeof routingRender === "function" ? await routingRender() : "";
      expect(routingSource).toContain("export const findRouteRules = () => [];");
      expect(routingSource).toContain("export const findRoute = () => undefined;");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro standalone wires public-assets and html-template without importing Nitro renderer-template", async () => {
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
          publicAssets: [
            { baseURL: "/" },
            { baseURL: "/assets", maxAge: 3600 },
            { baseURL: "/downloads" },
            { baseURL: "/fallthrough", maxAge: 600, fallthrough: true },
          ],
          virtual: {},
        },
        hooks: { hook: () => {} },
        _pageTemplate: { html: async () => "<!doctype html><html><body>SPA</body></html>" },
      };

      await nitroTrelon().setup(nitro);

      const appRender = nitro.options.virtual?.["#nitro/virtual/app"];
      const htmlRender = nitro.options.virtual?.["#trelon/virtual/html-template"];
      const appSource = typeof appRender === "function" ? await appRender() : "";
      const htmlSource = typeof htmlRender === "function" ? await htmlRender() : "";

      expect(appSource).toContain("createNitroStandaloneApp");
      expect(appSource).toContain("#nitro/virtual/public-assets");
      expect(appSource).toContain("#nitro/runtime/public-assets");
      expect(appSource).toContain('assetCache: [{"base":"/assets/","maxAge":3600}]');
      expect(appSource).toContain('import spaHtml from "#trelon/virtual/html-template";');
      expect(appSource).not.toContain("#nitro/virtual/renderer-template");
      expect(htmlSource).toContain("<body>SPA</body>");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("omits spaHtml fallback when spa is false or @trelon/inertia build plugin is present while keeping #trelon/virtual/html-template", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-no-spa-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const makeNitro = (): NitroInstance => ({
        options: { rootDir: tempDir, dev: false, virtual: {} },
        hooks: { hook: () => {} },
        _pageTemplate: { html: async () => "<!doctype html><html><body>Template</body></html>" },
      });

      const readVirtual = async (instance: NitroInstance, id: string): Promise<string> => {
        const entry = instance.options.virtual?.[id];
        return typeof entry === "function" ? await entry() : "";
      };

      const explicit = makeNitro();
      await nitroTrelon({ spa: false }).setup(explicit);
      const explicitApp = await readVirtual(explicit, "#nitro/virtual/app");
      const explicitHtml = await readVirtual(explicit, "#trelon/virtual/html-template");
      expect(explicitApp).not.toContain("spaHtml");
      expect(explicitHtml).toContain("<body>Template</body>");

      writeFileSync(
        join(tempDir, "trelon.config.ts"),
        'export default { plugins: [{ name: "@trelon/inertia" }] };\n',
      );
      const inferred = makeNitro();
      await nitroTrelon().setup(inferred);
      const inferredApp = await readVirtual(inferred, "#nitro/virtual/app");
      expect(inferredApp).not.toContain("spaHtml");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("detects public assets from the built output dir in production instead of the always-present publicAssets entry", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-nitro-assets-"));
    try {
      mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
      writeFileSync(
        join(tempDir, "src", "server.ts"),
        'export default { fetch: () => new Response("ok") };\n',
      );
      const publicDir = join(tempDir, ".output", "public");
      mkdirSync(publicDir, { recursive: true });

      const readAppSource = async (nitro: NitroInstance): Promise<string> => {
        await nitroTrelon().setup(nitro);
        const render = nitro.options.virtual?.["#nitro/virtual/app"];
        return typeof render === "function" ? await render() : "";
      };
      const makeNitro = (options: NitroInstance["options"]): NitroInstance => ({
        options: { rootDir: tempDir, virtual: {}, ...options },
        hooks: { hook: () => {} },
      });

      // Production builds always carry a publicAssets entry, but the output dir is empty for API-only apps.
      const apiOnly = await readAppSource(
        makeNitro({ dev: false, output: { publicDir }, publicAssets: [{ baseURL: "/" }] }),
      );
      expect(apiOnly).not.toContain("#nitro/virtual/public-assets");
      expect(apiOnly).not.toContain("#nitro/runtime/public-assets");
      expect(apiOnly).not.toContain("#trelon/virtual/html-template");
      expect(apiOnly).toContain("createNitroStandaloneApp(app)");

      writeFileSync(join(publicDir, "hello.txt"), "hello\n");
      const withAssets = await readAppSource(
        makeNitro({ dev: false, output: { publicDir }, publicAssets: [{ baseURL: "/" }] }),
      );
      expect(withAssets).toContain("#nitro/virtual/public-assets");
      expect(withAssets).toContain("#nitro/runtime/public-assets");

      const staticDisabled = await readAppSource(
        makeNitro({
          dev: false,
          output: { publicDir },
          publicAssets: [{ baseURL: "/" }],
          serveStatic: false,
        }),
      );
      expect(staticDisabled).not.toContain("#nitro/virtual/public-assets");

      // Dev (and instances without `output.publicDir`) fall back to the publicAssets list.
      const dev = await readAppSource(makeNitro({ dev: true, publicAssets: [{ baseURL: "/" }] }));
      expect(dev).toContain("#nitro/virtual/public-assets");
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
        },
        hooks: { hook: () => {} },
      };

      await nitroTrelon().setup(nitro);

      expect(nitro.options.virtual?.["#trelon/virtual/nitro-handler"]).toBeUndefined();
      expect(nitro.options.virtual?.["#nitro/virtual/app"]).toBeUndefined();
      expect(nitro.options.virtual?.["#nitro/virtual/routing"]).toBeUndefined();
      expect(existsSync(join(tempDir, "src", ".trelon", "routes.gen.ts"))).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("nitro runtime helpers handle basePath, static ETags, and SPA fallback", async () => {
    const apiApp = {
      [Symbol.for("trelon.basePath")]: "/api",
      fetch: (req: Request) =>
        new URL(req.url).pathname === "/api/ping"
          ? Response.json({ ok: true })
          : Response.json({ error: "missing" }, { status: 404 }),
    };

    const files = new Map([
      ["/assets/app.js", "console.log(1);"],
      ["/assets/app.js:gzip", "gzip-bytes"],
      ["/downloads/a.txt", "mutable"],
    ]);
    const assets: NitroPublicAssets = {
      isPublicAssetBaseURL: (id) => id.startsWith("/assets/") || id.startsWith("/downloads/"),
      readAsset: async (id, opts) => files.get(opts?.encoding ? `${id}:${opts.encoding}` : id),
    };
    const assetLookup: NitroPublicAssetLookup = {
      hasAsset: (id) => (id === "/assets/app.js.gz" ? true : files.has(id)),
      resolveAsset: (id) => {
        if (id === "/assets/app.js.gz") {
          return {
            id: "/assets/app.js",
            asset: { type: "text/javascript", etag: '"v1-gz"', encoding: "gzip" },
          };
        }
        return files.has(id) ? { id, asset: { type: "text/javascript", etag: '"v1"' } } : undefined;
      },
    };

    const { createNitroApp, initNitroPlugins } = createNitroStandaloneApp(apiApp, {
      assets,
      assetLookup,
      assetCache: [{ base: "/assets/", maxAge: 3600 }],
      spaHtml: "<html>SPA</html>",
    });
    const nitroApp = initNitroPlugins(createNitroApp());

    const ping = await nitroApp.fetch(new Request("http://localhost/api/ping"));
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ ok: true });

    const missingApi = await nitroApp.fetch(new Request("http://localhost/api/missing"));
    expect(missingApi.status).toBe(404);
    expect(await missingApi.json()).toEqual({ error: "missing" });

    const asset = await nitroApp.fetch(new Request("http://localhost/assets/app.js"));
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe("public, max-age=3600, immutable");
    expect(await asset.text()).toBe("console.log(1);");

    const gzipAsset = await nitroApp.fetch(new Request("http://localhost/assets/app.js.gz"));
    expect(gzipAsset.status).toBe(200);
    expect(gzipAsset.headers.get("content-encoding")).toBe("gzip");
    expect(await gzipAsset.text()).toBe("gzip-bytes");

    const mutableAsset = await nitroApp.fetch(new Request("http://localhost/downloads/a.txt"));
    expect(mutableAsset.status).toBe(200);
    expect(mutableAsset.headers.get("cache-control")).toBeNull();
    expect(await mutableAsset.text()).toBe("mutable");

    const notModified = await nitroApp.fetch(
      new Request("http://localhost/assets/app.js", { headers: { "if-none-match": '"v1"' } }),
    );
    expect(notModified.status).toBe(304);

    const missingAsset = await nitroApp.fetch(new Request("http://localhost/assets/missing.js"));
    expect(missingAsset.status).toBe(404);
    expect(missingAsset.headers.get("cache-control")).toBe("no-store");

    const spa = await nitroApp.fetch(new Request("http://localhost/about"));
    expect(spa.status).toBe(200);
    expect(await spa.text()).toBe("<html>SPA</html>");

    const unnormalizedStandalone = createNitroStandaloneApp(
      {
        [Symbol.for("trelon.basePath")]: "api/",
        fetch: (req: Request) =>
          new URL(req.url).pathname === "/api/ping"
            ? Response.json({ ok: true })
            : new Response("missing", { status: 404 }),
      },
      { spaHtml: "<html>SPA</html>" },
    ).createNitroApp();
    expect(
      (await unnormalizedStandalone.fetch(new Request("http://localhost/api/ping"))).status,
    ).toBe(200);
    expect(
      await (await unnormalizedStandalone.fetch(new Request("http://localhost/about"))).text(),
    ).toBe("<html>SPA</html>");

    // Without static assets or SPA html the standalone fetch is a direct pass-through to the app.
    const direct = createNitroStandaloneApp({
      fetch: (req: Request) => Response.json({ path: new URL(req.url).pathname }),
    }).createNitroApp();
    const directRes = await direct.fetch(new Request("http://localhost/anything"));
    expect(directRes.status).toBe(200);
    expect(await directRes.json()).toEqual({ path: "/anything" });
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
