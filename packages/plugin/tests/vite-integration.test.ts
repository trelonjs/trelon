import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  build,
  createBuilder,
  createServer,
  preview,
  type InlineConfig,
  type ViteDevServer,
} from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trelon } from "../src/vite.js";

const WATCHER_SETTLE_MS = 500;

const SERVER_ENTRY = (extra = "") => `import { defineTrelon } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";
${extra}
export default defineTrelon(routeManifest);
`;

async function importFetchApp(
  entryPath: string,
): Promise<{ fetch: (req: Request) => Response | Promise<Response> }> {
  const mod: unknown = await import(`${pathToFileURL(entryPath).href}?t=${Date.now()}`);
  const app: unknown = mod && typeof mod === "object" && "default" in mod ? mod.default : mod;
  if (!app || typeof app !== "object" || !("fetch" in app) || typeof app.fetch !== "function") {
    throw new Error(`Expected ${entryPath} to export a default Fetch handler.`);
  }
  return app as { fetch: (req: Request) => Response | Promise<Response> };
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
    resolve: {
      alias: {
        "@trelon/router/server": resolve(process.cwd(), "../router/src/server/index.ts"),
        "@trelon/router": resolve(process.cwd(), "../router/src/index.ts"),
      },
    },
    server: { port: 0 },
    logLevel: "silent",
    ...extra,
  });

  const serverPort = (viteServer: ViteDevServer): number => {
    const address = viteServer.httpServer?.address();
    if (!address || typeof address !== "object") throw new Error("expected listening server");
    return address.port;
  };

  it("fails loudly when src/server.ts is missing in API-only build", async () => {
    unlinkSync(join(tempDir, "src", "server.ts"));

    await expect(
      build(
        getViteConfig({
          plugins: [trelon({ cwd: tempDir })],
          build: { outDir: join(tempDir, "dist") },
        }),
      ),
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
    const clientStyle = join(tempDir, "src", "styles.css");
    writeFileSync(clientStyle, "body { color: black; }\n", "utf-8");

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    const r1 = await fetch(`http://localhost:${port}/greet`);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ version: "v1" });

    // Editing a client-only file must not reload the server module graph.
    const ssrLoadSpy = vi.spyOn(server, "ssrLoadModule");
    writeFileSync(clientStyle, "body { color: blue; }\n", "utf-8");
    server.watcher.emit("change", clientStyle);
    const rClient = await fetch(`http://localhost:${port}/greet`);
    expect(await rClient.json()).toEqual({ version: "v1" });
    expect(ssrLoadSpy).not.toHaveBeenCalled();

    writeFileSync(helperPath, 'export const greeting = () => "v2";\n', "utf-8");
    server.watcher.emit("change", helperPath);
    await vi.waitFor(
      async () => {
        const r2 = await fetch(`http://localhost:${port}/greet`);
        expect(await r2.json()).toEqual({ version: "v2" });
      },
      { timeout: 5000 },
    );
    expect(ssrLoadSpy).toHaveBeenCalled();
    ssrLoadSpy.mockRestore();

    const route2 = join(tempDir, "src", "routes", "two.get.ts");
    writeFileSync(
      route2,
      'import { t } from "@trelon/router";\nexport default t.get("/two").handler(() => Response.json({ two: true }));',
      "utf-8",
    );
    server.watcher.emit("add", route2);
    await vi.waitFor(
      async () => {
        const r = await fetch(`http://localhost:${port}/two`);
        expect(r.status).toBe(200);
        expect(await r.json()).toEqual({ two: true });
      },
      { timeout: 5000 },
    );

    unlinkSync(route1);
    server.watcher.emit("unlink", route1);
    await vi.waitFor(
      async () => {
        const r = await fetch(`http://localhost:${port}/greet`);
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

    expect(await (await fetch(`http://localhost:${port}/api/hello`)).json()).toEqual({
      from: "trelon",
    });
    expect(await (await fetch(`http://localhost:${port}/host`)).json()).toEqual({ from: "host" });
    expect((await fetch(`http://localhost:${port}/api/missing`)).status).toBe(404);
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

    const ok = await fetch(`http://localhost:${port}/api/hello`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ hello: "world" });

    const missing = await fetch(`http://localhost:${port}/api/missing`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toContain("application/json");
    expect(await missing.json()).toEqual({ error: "api-not-found" });

    const root = await fetch(`http://localhost:${port}/`);
    expect(root.status).toBe(200);
    expect(root.headers.get("content-type")).toContain("text/html");
    expect(await root.text()).toContain("SPA Root");
  });

  it("builds API-only dist/server/index.mjs without a serve.ts shim and answers HTTP requests", async () => {
    writeFileSync(
      join(tempDir, "src", "routes", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => Response.json({ pong: true }));',
      "utf-8",
    );

    await build(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: join(tempDir, "dist") },
      }),
    );

    const distEntryPath = join(tempDir, "dist", "server", "index.mjs");
    expect(existsSync(distEntryPath)).toBe(true);
    expect(existsSync(join(tempDir, "src", ".trelon", "serve.ts"))).toBe(false);

    const app = await importFetchApp(distEntryPath);
    const response = await app.fetch(new Request("http://localhost/ping"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ pong: true });
  });

  it("builds both dist/client/index.html and dist/server/index.mjs for Vite SPA apps via createBuilder", async () => {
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

    const builder = await createBuilder(
      getViteConfig({
        configFile: false,
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: "dist" },
      }),
    );
    await builder.buildApp();

    const clientHtmlPath = join(tempDir, "dist", "client", "index.html");
    const serverEntryPath = join(tempDir, "dist", "server", "index.mjs");
    expect(existsSync(clientHtmlPath)).toBe(true);
    expect(existsSync(serverEntryPath)).toBe(true);
    expect(existsSync(join(tempDir, "dist", "server", "_trelon"))).toBe(false);
    expect(existsSync(join(serverDir, ".trelon", "serve.ts"))).toBe(false);

    const app = await importFetchApp(serverEntryPath);
    const apiRes = await app.fetch(new Request("http://localhost/api/status"));
    expect(apiRes.status).toBe(200);
    expect(await apiRes.json()).toEqual({ ok: true });

    const apiMissing = await app.fetch(new Request("http://localhost/api/missing"));
    expect(apiMissing.status).toBe(404);
    expect(apiMissing.headers.get("content-type")).not.toContain("text/html");

    const rootRes = await app.fetch(new Request("http://localhost/"));
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("content-type")).toContain("text/html");
    expect(await rootRes.text()).toContain("Client App");

    const deepLinkRes = await app.fetch(new Request("http://localhost/about"));
    expect(deepLinkRes.status).toBe(200);
    expect(deepLinkRes.headers.get("content-type")).toContain("text/html");
    expect(await deepLinkRes.text()).toContain("Client App");

    const previewServer = await preview(
      getViteConfig({
        configFile: false,
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: "dist" },
        preview: { port: 0 },
      }),
    );
    try {
      const address = previewServer.httpServer.address();
      if (!address || typeof address !== "object") throw new Error("expected preview server");
      const baseUrl = `http://localhost:${address.port}`;

      const prevApi = await fetch(`${baseUrl}/api/status`);
      expect(prevApi.status).toBe(200);
      expect(await prevApi.json()).toEqual({ ok: true });

      const prevMissing = await fetch(`${baseUrl}/api/missing`);
      expect(prevMissing.status).toBe(404);
      expect(prevMissing.headers.get("content-type")).not.toContain("text/html");

      const prevDeep = await fetch(`${baseUrl}/about`);
      expect(prevDeep.status).toBe(200);
      expect(prevDeep.headers.get("content-type")).toContain("text/html");
      expect(await prevDeep.text()).toContain("Client App");

      const prevHead = await fetch(`${baseUrl}/about`, { method: "HEAD" });
      expect(prevHead.status).toBe(200);
      expect(prevHead.headers.get("content-type")).toContain("text/html");
      expect(await prevHead.text()).toBe("");
    } finally {
      await previewServer.close();
    }
  });

  it("runs codegen-only mode without requiring server.ts or intercepting dev/build", async () => {
    unlinkSync(join(tempDir, "src", "server.ts"));
    writeFileSync(
      join(tempDir, "index.html"),
      "<!doctype html><html><body><div>Codegen App</div></body></html>\n",
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "items.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/items").handler(() => Response.json([]));',
      "utf-8",
    );

    server = await createServer(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir, mode: "codegen" })],
      }),
    );
    await server.listen();
    const port = serverPort(server);

    const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");
    expect(readFileSync(manifestPath, "utf-8")).toContain('"/items"');
    const html = await fetch(`http://localhost:${port}/items`);
    expect(html.headers.get("content-type")).toContain("text/html");
    await server.close();
    server = null;

    await build(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir, mode: "codegen" })],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    expect(existsSync(join(tempDir, "dist", "index.html"))).toBe(true);
    expect(existsSync(join(tempDir, "dist", "server", "index.mjs"))).toBe(false);
  });

  it("auto-detects meta-framework plugins and stays in codegen-only mode", async () => {
    unlinkSync(join(tempDir, "src", "server.ts"));
    writeFileSync(
      join(tempDir, "index.html"),
      "<!doctype html><html><body><div>Meta App</div></body></html>\n",
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "meta.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/meta").handler(() => Response.json({ meta: true }));',
      "utf-8",
    );

    const fakeMetaFrameworkPlugin = { name: "tanstack-start:config" };

    server = await createServer(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), fakeMetaFrameworkPlugin],
      }),
    );
    await server.listen();
    const port = serverPort(server);

    const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");
    expect(readFileSync(manifestPath, "utf-8")).toContain('"/meta"');
    const html = await fetch(`http://localhost:${port}/meta`);
    expect(html.headers.get("content-type")).toContain("text/html");
    await server.close();
    server = null;

    await build(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), fakeMetaFrameworkPlugin],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    expect(existsSync(join(tempDir, "dist", "index.html"))).toBe(true);
    expect(existsSync(join(tempDir, "dist", "server", "index.mjs"))).toBe(false);
  });
});
