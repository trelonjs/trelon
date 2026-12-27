import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readBasePath, trelonUnplugin } from "../src/core.js";
import {
  nitroHandlerSource,
  nitroStandaloneAppSource,
  relativeHostImport,
  serveShimSource,
} from "../src/entries.js";
import { trelon as esbuildTrelon } from "../src/esbuild.js";
import { detectHostServer } from "../src/host.js";
import { trelon as nitroTrelon } from "../src/nitro.js";
import { trelon as rolldownTrelon } from "../src/rolldown.js";
import { trelon as rollupTrelon } from "../src/rollup.js";
import { trelon as rspackTrelon } from "../src/rspack.js";
import { hasNitroPlugin, trelon as viteTrelon } from "../src/vite.js";
import { trelon as webpackTrelon } from "../src/webpack.js";

const ROUTE_SOURCE = (path: string) =>
  `import { t } from "@trelon/router";\nexport default t.get("${path}").handler(() => Response.json({ ok: true }));`;

describe("@trelon/plugin core & adapters", () => {
  let tempDir: string;
  let routesDir: string;
  let outputDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-plugin-core-"));
    routesDir = join(tempDir, "src", "routes");
    outputDir = join(tempDir, "src", ".trelon");
    mkdirSync(routesDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  const createRollupPlugin = (options: Record<string, unknown> = {}) => {
    const raw = trelonUnplugin.raw({ cwd: tempDir, ...options }, { framework: "rollup" } as any);
    return (Array.isArray(raw) ? raw[0] : raw) as any;
  };
  const buildStart = (plugin: any) => plugin.buildStart.call({});
  const watchChange = (plugin: any, file: string) => plugin.watchChange.call({}, file, {});

  it("unplugin core generates manifest on buildStart, auto-fixes on watchChange, and ignores output/-prefixed files", async () => {
    writeFileSync(join(routesDir, "users.get.ts"), ROUTE_SOURCE("/users"));
    const plugin = createRollupPlugin();

    await buildStart(plugin);
    const manifestPath = join(outputDir, "routes.gen.ts");
    expect(readFileSync(manifestPath, "utf-8")).toContain('"/users"');

    const added = join(routesDir, "articles.get.ts");
    writeFileSync(added, ROUTE_SOURCE("/old-articles"));
    await watchChange(plugin, added);

    expect(readFileSync(added, "utf-8")).toContain('t.get("/articles")');
    expect(readFileSync(manifestPath, "utf-8")).toContain('"/articles"');

    const beforeIgnored = readFileSync(manifestPath, "utf-8");
    writeFileSync(join(routesDir, "late.get.ts"), ROUTE_SOURCE("/late"));
    await watchChange(plugin, manifestPath);
    expect(readFileSync(manifestPath, "utf-8")).toBe(beforeIgnored);

    const privateFile = join(routesDir, "-shared", "helper.ts");
    mkdirSync(join(routesDir, "-shared"), { recursive: true });
    writeFileSync(privateFile, "export const helper = true;\n");
    await watchChange(plugin, privateFile);
    expect(readFileSync(manifestPath, "utf-8")).toBe(beforeIgnored);

    await plugin.buildEnd.call({});
  });

  it("reads basePath from trelon.ts and detects Nitro plugins", () => {
    const appFile = join(tempDir, "src", "trelon.ts");
    expect(readBasePath(appFile)).toBe("");

    writeFileSync(
      appFile,
      'import { defineTrelon } from "@trelon/router";\nexport default defineTrelon().basePath("/api/");\n',
    );
    expect(readBasePath(appFile)).toBe("/api");

    writeFileSync(appFile, 'export default defineTrelon().basePath("/");\n');
    expect(readBasePath(appFile)).toBe("");

    expect(hasNitroPlugin({ plugins: [{ name: "nitro:init" }] })).toBe(true);
    expect(hasNitroPlugin({ nitro: {} })).toBe(true);
    expect(hasNitroPlugin({ plugins: [{ name: "other" }] })).toBe(false);
    expect(hasNitroPlugin(undefined)).toBe(false);
  });

  it.each([
    ["vite", viteTrelon],
    ["rollup", rollupTrelon],
    ["rolldown", rolldownTrelon],
    ["esbuild", esbuildTrelon],
    ["nitro", nitroTrelon],
  ])("%s subpath exports a named plugin", (_bundler, factory) => {
    const instance: any = factory();
    expect((Array.isArray(instance) ? instance[0] : instance).name).toBe("trelon:plugin");
  });

  it.each([
    ["webpack", webpackTrelon],
    ["rspack", rspackTrelon],
  ])("%s subpath exports an applicable plugin", (_bundler, factory) => {
    expect(typeof factory().apply).toBe("function");
  });

  it("detects node/fetch host servers with node precedence and explicit entries", () => {
    const serverDir = join(tempDir, "src");
    expect(detectHostServer(serverDir)).toBeNull();

    const fetchPath = join(serverDir, "server.ts");
    writeFileSync(fetchPath, "export default () => {};");
    expect(detectHostServer(serverDir)).toEqual({ type: "fetch", path: fetchPath });

    const nodePath = join(serverDir, "server.node.ts");
    writeFileSync(nodePath, "export default () => {};");
    expect(detectHostServer(serverDir)).toEqual({ type: "node", path: nodePath });

    const customNode = join(tempDir, "custom.node.ts");
    const customFetch = join(tempDir, "custom-fetch.ts");
    writeFileSync(customNode, "export default () => {};");
    writeFileSync(customFetch, "export default () => {};");
    expect(detectHostServer(serverDir, tempDir, "custom.node.ts")).toEqual({
      type: "node",
      path: customNode,
    });
    expect(detectHostServer(serverDir, tempDir, customFetch)).toEqual({
      type: "fetch",
      path: customFetch,
    });
  });

  describe("generated entries", () => {
    const manifest = "./routes.gen.js";

    it("renders API-only serve shim without serve/node or staticMiddleware imports", () => {
      const code = serveShimSource(manifest);
      expect(code).toContain('import { FastResponse, serve } from "@trelon/router/server/serve";');
      expect(code).toContain("export default handler;");
      expect(code).toContain("serve(handler);");
      expect(code).toContain("pathToFileURL(resolve(process.argv[1])).href === import.meta.url");
      expect(code).not.toContain("serve/node");
      expect(code).not.toContain("staticMiddleware");
    });

    it("renders full-stack serve shim with staticMiddleware and host mounts", () => {
      const nodeHost = relativeHostImport(
        { type: "node", path: join(tempDir, "src", "server.node.ts") },
        outputDir,
        ".js",
      );
      const code = serveShimSource(manifest, { host: nodeHost, staticClient: true });
      expect(code).toContain('import { fileURLToPath, pathToFileURL } from "node:url";');
      expect(code).toContain("staticMiddleware, mountNodeHost");
      expect(code).toContain('new URL("../client", import.meta.url)');
      expect(code).toContain("mountNodeHost(trelonApp, hostEntry);");
      expect(code).toContain("createTrelonEntry({ app: trelonApp, serveStatic })");

      const fetchHost = relativeHostImport(
        { type: "fetch", path: join(tempDir, "src", "server.ts") },
        outputDir,
        ".js",
      );
      const fetchCode = serveShimSource(manifest, { host: fetchHost });
      expect(fetchCode).toContain("mountFetchHost(trelonApp, hostEntry);");
      expect(fetchCode).not.toContain("serve/node");

      const ssrCode = serveShimSource(manifest, {
        staticClient: true,
        ssrEntry: "./_ssr/server.js",
        basePath: "/api",
      });
      expect(ssrCode).toContain('import ssrEntry from "./_ssr/server.js";');
      expect(ssrCode).toContain(
        'createTrelonEntry({ app: trelonApp, basePath: "/api", serveStatic, ssr: ssrEntry })',
      );

      const spaCode = serveShimSource(manifest, {
        staticClient: true,
        spaHtml: true,
        basePath: "/api",
      });
      expect(spaCode).toContain('import { readFileSync } from "node:fs";');
      expect(spaCode).toContain("spaHtml");

      const nitroFull = nitroStandaloneAppSource(manifest, undefined, {
        basePath: "/api",
        staticAssets: true,
        ssr: true,
        spaHtml: false,
      });
      expect(nitroFull).toContain('from "#nitro/virtual/public-assets"');
      expect(nitroFull).toContain('from "#nitro/virtual/services"');
      expect(nitroFull).toContain("ssr: services.ssr");
      expect(nitroFull).not.toContain('from "h3"');
      expect(nitroFull).not.toContain('from "rou3"');

      const nitroSpa = nitroStandaloneAppSource(manifest, undefined, {
        basePath: "/api",
        staticAssets: true,
        spaHtml: true,
      });
      expect(nitroSpa).toContain('from "#trelon/virtual/spa-html"');
      expect(nitroSpa).not.toContain("renderer-template");
      expect(nitroSpa).not.toContain('from "h3"');
    });

    it.each([
      ["standalone app", nitroStandaloneAppSource],
      ["handler", nitroHandlerSource],
    ])("nitro %s normalizes Windows-style paths and mounts the host", (_name, render) => {
      const code = render("C:\\Users\\alice\\project\\src\\.trelon\\routes.gen.ts", {
        type: "fetch",
        specifier: "C:\\Users\\alice\\project\\src\\server.ts",
      });

      expect(code).toContain('from "C:/Users/alice/project/src/.trelon/routes.gen.ts"');
      expect(code).toContain('import hostEntry from "C:/Users/alice/project/src/server.ts";');
      expect(code).toContain("mountFetchHost(trelonApp, hostEntry);");
      expect(code).not.toContain("\\");
    });
  });

  it("nitro module runs TrelonBuildPlugin lifecycle and disposes on close", async () => {
    writeFileSync(join(routesDir, "ping.get.ts"), ROUTE_SOURCE("/ping"));
    writeFileSync(
      join(tempDir, "trelon.config.ts"),
      `import { writeFileSync } from "node:fs";
import { join } from "node:path";
export default {
  plugins: [
    {
      name: "nitro-test-plugin",
      buildStart() {
        return {
          imports: ['import nitroRuntime from "./nitro-runtime.js";'],
          runtimePlugins: ["nitroRuntime"],
        };
      },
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

    const nitroPlugin = nitroTrelon();
    expect(typeof nitroPlugin.setup).toBe("function");
    expect(typeof viteTrelon()[0].nitro.setup).toBe("function");
    await nitroPlugin.setup(nitroMock);

    expect(existsSync(join(outputDir, "nitro-plugin.json"))).toBe(true);
    expect(readFileSync(join(outputDir, "routes.gen.ts"), "utf-8")).toContain(
      "{ plugins: [nitroRuntime] }",
    );
    await closeHook!();
    expect(existsSync(join(outputDir, "nitro-ended.txt"))).toBe(true);
  });
});
