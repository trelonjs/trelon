import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { nitro } from "nitro/vite";
import {
  build,
  createBuilder,
  createServer,
  resolveConfig,
  type InlineConfig,
  type Plugin,
  type ViteDevServer,
} from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trelon } from "../src/vite.js";
import { startBuiltServer } from "./helpers.js";

const WATCHER_SETTLE_MS = 500;

const SERVER_ENTRY = (extra = "") => `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";
${extra}
export default defineTrelon(routeManifest);
`;

function serverBundleText(outputServerDir: string): string {
  const chunks: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".mjs") || entry.name.endsWith(".js")) {
        chunks.push(readFileSync(full, "utf-8"));
      }
    }
  };
  walk(outputServerDir);
  return chunks.join("\n");
}

describe("vite integration with @trelon/plugin/vite", () => {
  let tempDir: string;
  let server: ViteDevServer | null = null;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-vite-int-"));
    mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
    writeFileSync(join(tempDir, "src", "server.ts"), SERVER_ENTRY(), "utf-8");
  });

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  });

  const getViteConfig = (extra: InlineConfig = {}): InlineConfig => ({
    root: tempDir,
    configFile: false,
    resolve: {
      alias: {
        "@trelon/router/server": resolve(process.cwd(), "../router/src/server/index.ts"),
        "@trelon/router": resolve(process.cwd(), "../router/src/index.ts"),
      },
    },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
    ...extra,
  });

  const serverPort = (viteServer: ViteDevServer): number => {
    const address = viteServer.httpServer?.address();
    if (!address || typeof address !== "object") throw new Error("expected listening server");
    return address.port;
  };

  it("fails loudly when src/server.ts is missing in API-only dev/build", async () => {
    unlinkSync(join(tempDir, "src", "server.ts"));

    await expect(
      createBuilder(getViteConfig({ plugins: [trelon({ cwd: tempDir })] })),
    ).rejects.toThrow(/Server entry not found/);
  });

  it("loads config, generates pure manifest, and watches routes outside Vite root", async () => {
    const appRoot = join(tempDir, "app");
    mkdirSync(appRoot, { recursive: true });
    writeFileSync(
      join(tempDir, "trelon.config.ts"),
      'export default { serverDir: "src", routesDir: "routes", outputDir: ".trelon" };\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "one.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/one").handler(() => Response.json(1));',
      "utf-8",
    );

    server = await createServer(
      getViteConfig({
        root: appRoot,
        plugins: [trelon({ cwd: tempDir })],
      }),
    );
    await server.listen();

    const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");
    expect(readFileSync(manifestPath, "utf-8")).toContain('"/one"');
    expect(readFileSync(manifestPath, "utf-8")).not.toContain("createTrelonApp");

    await new Promise((r) => setTimeout(r, WATCHER_SETTLE_MS));
    writeFileSync(
      join(tempDir, "src", "routes", "two.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/two").handler(() => Response.json(2));',
      "utf-8",
    );

    await vi.waitFor(() => expect(readFileSync(manifestPath, "utf-8")).toContain('"/two"'), {
      timeout: 5000,
    });
  });

  it("serves added/removed routes and updated imported modules in dev without restart", async () => {
    mkdirSync(join(tempDir, "src", "services"), { recursive: true });
    const helperPath = join(tempDir, "src", "services", "greeting.ts");
    writeFileSync(helperPath, 'export const greeting = () => "v1";\n', "utf-8");
    const route1 = join(tempDir, "src", "routes", "greet.get.ts");
    writeFileSync(
      route1,
      `import { t } from "@trelon/router";
import { greeting } from "../services/greeting.js";
export default t.get("/greet").handler(() => Response.json({ version: greeting() }));
`,
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    const r1 = await fetch(`http://127.0.0.1:${port}/greet`);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ version: "v1" });

    writeFileSync(helperPath, 'export const greeting = () => "v2";\n', "utf-8");
    await vi.waitFor(
      async () => {
        const r2 = await fetch(`http://127.0.0.1:${port}/greet`);
        expect(await r2.json()).toEqual({ version: "v2" });
      },
      { timeout: 5000 },
    );

    const route2 = join(tempDir, "src", "routes", "two.get.ts");
    writeFileSync(
      route2,
      'import { t } from "@trelon/router";\nexport default t.get("/two").handler(() => Response.json({ two: true }));',
      "utf-8",
    );
    server.watcher.emit("add", route2);
    await vi.waitFor(
      async () => {
        const r = await fetch(`http://127.0.0.1:${port}/two`);
        expect(r.status).toBe(200);
        expect(await r.json()).toEqual({ two: true });
      },
      { timeout: 5000 },
    );

    unlinkSync(route1);
    server.watcher.emit("unlink", route1);
    await vi.waitFor(
      async () => {
        const r = await fetch(`http://127.0.0.1:${port}/greet`);
        expect(r.status).toBe(404);
      },
      { timeout: 5000 },
    );
  });

  it("supports custom Fetch host composition directly inside src/server.ts in dev", async () => {
    writeFileSync(
      join(tempDir, "src", "routes", "hello.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/hello").handler(() => Response.json({ from: "trelon" }));',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "server.ts"),
      `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";

const api = defineTrelon(routeManifest, { basePath: "/api" });

export default {
  fetch(req: Request) {
    const url = new URL(req.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return api.fetch(req);
    }
    if (url.pathname === "/host") {
      return Response.json({ from: "host" });
    }
    return new Response("Not Found", { status: 404 });
  },
};
`,
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    expect(await (await fetch(`http://127.0.0.1:${port}/api/hello`)).json()).toEqual({
      from: "trelon",
    });
    expect(await (await fetch(`http://127.0.0.1:${port}/host`)).json()).toEqual({ from: "host" });
    expect((await fetch(`http://127.0.0.1:${port}/api/missing`)).status).toBe(404);
  });

  it("keeps 404s under basePath from falling through to the SPA in dev", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><body><div id="root">SPA Root</div></body></html>\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "hello.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/hello").handler(() => Response.json({ hello: "world" }));',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "server.ts"),
      `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";

export default defineTrelon(routeManifest, {
  basePath: "/api",
  notFound: () => Response.json({ error: "api-not-found" }, { status: 404 }),
});
`,
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    const ok = await fetch(`http://127.0.0.1:${port}/api/hello`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ hello: "world" });

    const missing = await fetch(`http://127.0.0.1:${port}/api/missing`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toContain("application/json");
    expect(await missing.json()).toEqual({ error: "api-not-found" });

    const root = await fetch(`http://127.0.0.1:${port}/`);
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toContain("text/html");
    expect(await root.text()).toContain("SPA Root");
  });

  it("builds API-only .output/server/index.mjs without h3 or rou3 via internal Nitro", async () => {
    writeFileSync(
      join(tempDir, "src", "routes", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => Response.json({ pong: true }));',
      "utf-8",
    );

    const builder = await createBuilder(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await builder.buildApp();

    const entryPath = join(tempDir, ".output", "server", "index.mjs");
    expect(existsSync(entryPath)).toBe(true);
    const bundled = serverBundleText(join(tempDir, ".output", "server"));
    expect(bundled).not.toContain('"h3"');
    expect(bundled).not.toContain('"rou3"');
    expect(bundled).not.toContain("H3Core");

    const live = await startBuiltServer(entryPath);
    try {
      const response = await fetch(`${live.baseUrl}/ping`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ pong: true });
      const missing = await fetch(`${live.baseUrl}/missing`);
      expect(missing.status).toBe(404);
    } finally {
      live.stop();
    }
  });

  it("builds SPA apps via internal Nitro with static fallback and real API 404s", async () => {
    const serverDir = join(tempDir, "src", "server");
    const routesDir = join(serverDir, "routes");
    mkdirSync(routesDir, { recursive: true });
    writeFileSync(
      join(tempDir, "trelon.config.ts"),
      'export default { serverDir: "src/server", routesDir: "routes", outputDir: ".trelon" };\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><body><div id="app">Client App</div></body></html>\n',
      "utf-8",
    );
    writeFileSync(
      join(routesDir, "status.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/status").handler(() => Response.json({ ok: true }));',
      "utf-8",
    );
    writeFileSync(
      join(serverDir, "server.ts"),
      `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";

export default defineTrelon(routeManifest, { basePath: "/api" });
`,
      "utf-8",
    );

    const builder = await createBuilder(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await builder.buildApp();

    const entryPath = join(tempDir, ".output", "server", "index.mjs");
    expect(existsSync(entryPath)).toBe(true);
    expect(existsSync(join(tempDir, ".output", "public", "index.html"))).toBe(false);

    const live = await startBuiltServer(entryPath);
    try {
      const apiRes = await fetch(`${live.baseUrl}/api/status`);
      expect(apiRes.status).toBe(200);
      expect(await apiRes.json()).toEqual({ ok: true });

      const apiMissing = await fetch(`${live.baseUrl}/api/missing`);
      expect(apiMissing.status).toBe(404);
      expect(apiMissing.headers.get("content-type")).not.toContain("text/html");

      const rootRes = await fetch(`${live.baseUrl}/`);
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get("content-type")).toContain("text/html");
      expect(await rootRes.text()).toContain("Client App");

      const deepLinkRes = await fetch(`${live.baseUrl}/about`);
      expect(deepLinkRes.status).toBe(200);
      expect(await deepLinkRes.text()).toContain("Client App");

      const headRes = await fetch(`${live.baseUrl}/about`, { method: "HEAD" });
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get("content-type")).toContain("text/html");
      expect(await headRes.text()).toBe("");
    } finally {
      live.stop();
    }
  });

  it("auto-infers spa: false and build.manifest: true when @inertiajs/vite is present", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><head><!--head--></head><body><div id="app"></div></body></html>\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "index.get.ts"),
      `import { t } from "@trelon/router";
import tpl from "#trelon/virtual/html-template";
export default t.get("/").handler(() =>
  new Response(tpl.replace("<!--head-->", "<title>SSR Home</title>"), {
    headers: { "content-type": "text/html; charset=utf-8" },
  })
);
`,
      "utf-8",
    );
    const fakeInertiaVite = { name: "@inertiajs/vite" };

    const resolved = await resolveConfig(
      getViteConfig({ plugins: [trelon({ cwd: tempDir }), fakeInertiaVite] }),
      "build",
    );
    expect(resolved.build.manifest).toBe(true);

    const builder = await createBuilder(
      getViteConfig({ plugins: [trelon({ cwd: tempDir }), fakeInertiaVite] }),
    );
    await builder.buildApp();

    expect(existsSync(join(tempDir, ".output", "public", ".vite", "manifest.json"))).toBe(true);
    const live = await startBuiltServer(join(tempDir, ".output", "server", "index.mjs"));
    try {
      const root = await fetch(`${live.baseUrl}/`);
      expect(root.status).toBe(200);
      expect(await root.text()).toContain("<title>SSR Home</title>");

      const missing = await fetch(`${live.baseUrl}/does-not-exist`);
      expect(missing.status).toBe(404);
      const htmlFile = await fetch(`${live.baseUrl}/index.html`);
      expect(htmlFile.status).toBe(404);
    } finally {
      live.stop();
    }
  });

  it("deduplicates internal nitro() when user passes an explicit nitro() plugin in either order and applies Trelon settings", async () => {
    const userNitro = nitro({ preset: "bun" }) as unknown as InlineConfig["plugins"];
    const cfgUserFirst = await resolveConfig(
      getViteConfig({
        plugins: [userNitro, trelon({ cwd: tempDir, nitro: { baseURL: "/custom" } })],
      }),
      "build",
    );
    expect(cfgUserFirst.plugins.filter((p) => p.name === "nitro:init")).toHaveLength(1);
    expect((cfgUserFirst as { nitro?: { baseURL?: string } }).nitro?.baseURL).toBe("/custom");

    const cfgTrelonFirst = await resolveConfig(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir, spa: false, nitro: { baseURL: "/custom" } }), userNitro],
      }),
      "build",
    );
    expect(cfgTrelonFirst.plugins.filter((p) => p.name === "nitro:init")).toHaveLength(1);
    expect((cfgTrelonFirst as { nitro?: { baseURL?: string } }).nitro?.baseURL).toBe("/custom");
  });

  it.each([
    {
      label: "explicit mode: 'codegen'",
      routePath: "/items",
      routeFile: "items.get.ts",
      extraPlugins: () => [] as InlineConfig["plugins"],
      mode: "codegen" as const,
    },
    {
      label: "auto-detected meta-framework plugin",
      routePath: "/meta",
      routeFile: "meta.get.ts",
      extraPlugins: () => [{ name: "tanstack-start:config" }],
      mode: undefined,
    },
  ])(
    "stays in codegen-only mode without server.ts or Nitro ($label)",
    async ({ routePath, routeFile, extraPlugins, mode }) => {
      unlinkSync(join(tempDir, "src", "server.ts"));
      writeFileSync(
        join(tempDir, "index.html"),
        "<!doctype html><html><body><div>Codegen App</div></body></html>\n",
        "utf-8",
      );
      writeFileSync(
        join(tempDir, "src", "routes", routeFile),
        `import { t } from "@trelon/router";\nexport default t.get("${routePath}").handler(() => Response.json([]));`,
        "utf-8",
      );

      const plugins = () => [
        trelon({ cwd: tempDir, ...(mode ? { mode } : {}) }),
        ...(extraPlugins() ?? []),
      ];

      server = await createServer(getViteConfig({ plugins: plugins() }));
      await server.listen();
      const port = serverPort(server);

      expect(server.config.plugins.filter((p) => p.name === "nitro:init")).toHaveLength(0);
      const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");
      expect(readFileSync(manifestPath, "utf-8")).toContain(`"${routePath}"`);
      const html = await fetch(`http://127.0.0.1:${port}${routePath}`);
      expect(html.headers.get("content-type")).toContain("text/html");
      await server.close();
      server = null;

      await build(
        getViteConfig({
          plugins: plugins(),
          build: { outDir: join(tempDir, "dist") },
        }),
      );
      expect(existsSync(join(tempDir, "dist", "index.html"))).toBe(true);
      expect(existsSync(join(tempDir, ".output", "server", "index.mjs"))).toBe(false);
    },
  );

  it("handles promised plugins (e.g. async sveltekit(), promised @inertiajs/vite, promised nitro())", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      "<!doctype html><html><body><div>Async App</div></body></html>\n",
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "async.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/async").handler(() => Response.json({ ok: true }));',
      "utf-8",
    );

    const promisedInertia = Promise.resolve({ name: "@inertiajs/vite" });
    const inertiaResolved = await resolveConfig(
      getViteConfig({ plugins: [trelon({ cwd: tempDir }), promisedInertia] }),
      "build",
    );
    expect(inertiaResolved.build.manifest).toBe(true);

    const promisedSvelteKit = Promise.resolve({ name: "vite-plugin-sveltekit-setup" });
    await build(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), promisedSvelteKit],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    expect(existsSync(join(tempDir, "dist", "index.html"))).toBe(true);
    expect(existsSync(join(tempDir, ".output", "server", "index.mjs"))).toBe(false);
    expect(existsSync(join(tempDir, "node_modules", ".nitro"))).toBe(false);

    const promisedNitro = Promise.resolve(nitro({ preset: "bun" }) as unknown as Plugin);
    const nitroResolved = await resolveConfig(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir, nitro: { baseURL: "/custom" } }), promisedNitro],
      }),
      "build",
    );
    expect((nitroResolved as { nitro?: { baseURL?: string } }).nitro?.baseURL).toBe("/custom");
  });
});
