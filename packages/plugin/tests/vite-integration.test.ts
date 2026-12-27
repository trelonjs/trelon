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

import { build, createBuilder, createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trelon } from "../src/vite.js";

const WATCHER_SETTLE_MS = 500;

describe("vite Environment API integration with @trelon/plugin/vite", () => {
  let tempDir: string;
  let server: ViteDevServer | null = null;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-vite-int-"));
    mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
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

  const getViteConfig = (extra: Record<string, any> = {}) => ({
    root: tempDir,
    configFile: false as const,
    resolve: {
      alias: {
        "@trelon/router/server/serve/node": resolve(
          process.cwd(),
          "../router/src/server/serve-node.ts",
        ),
        "@trelon/router/server/serve": resolve(process.cwd(), "../router/src/server/serve.ts"),
        "@trelon/router/server": resolve(process.cwd(), "../router/src/server/index.ts"),
        "@trelon/router": resolve(process.cwd(), "../router/src/index.ts"),
      },
    },
    server: { port: 0 },
    logLevel: "silent" as const,
    ...extra,
  });

  const serverPort = (viteServer: ViteDevServer): number => {
    const address = viteServer.httpServer?.address();
    if (!address || typeof address !== "object") throw new Error("expected listening server");
    return address.port;
  };

  it("loads trelon.config.ts, watches routes outside Vite root, and hot-reloads routes & helpers", async () => {
    const helperDir = join(tempDir, "src", "services");
    mkdirSync(helperDir, { recursive: true });
    const helperPath = join(helperDir, "greeting.ts");
    writeFileSync(helperPath, 'export const greeting = () => "v1";\n', "utf-8");

    const oneRoute = join(tempDir, "src", "routes", "one.get.ts");
    writeFileSync(
      oneRoute,
      `import { t } from "@trelon/router";
import { greeting } from "../services/greeting.js";
export default t.get("/one").handler(() => Response.json({ version: greeting() }));
`,
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);
    const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");

    const res1 = await fetch(`http://localhost:${port}/one`);
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ version: "v1" });

    // Helper edit invalidates cached SSR handler
    writeFileSync(helperPath, 'export const greeting = () => "v2";\n', "utf-8");
    server.watcher.emit("change", helperPath);
    await vi.waitFor(
      async () => {
        const res2 = await fetch(`http://localhost:${port}/one`);
        expect(await res2.json()).toEqual({ version: "v2" });
      },
      { timeout: 5000 },
    );

    // Route add & remove updates manifest and live server without restart
    const twoRoute = join(tempDir, "src", "routes", "two.get.ts");
    writeFileSync(
      twoRoute,
      'import { t } from "@trelon/router";\nexport default t.get("/two").handler(() => Response.json({ two: true }));',
      "utf-8",
    );
    server.watcher.emit("add", twoRoute);
    await vi.waitFor(
      async () => {
        const res = await fetch(`http://localhost:${port}/two`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ two: true });
      },
      { timeout: 5000 },
    );

    unlinkSync(oneRoute);
    server.watcher.emit("unlink", oneRoute);
    await vi.waitFor(
      () => {
        const manifestCode = readFileSync(manifestPath, "utf-8");
        expect(manifestCode).not.toContain('"/one"');
        expect(manifestCode).toContain('"/two"');
      },
      { timeout: 5000 },
    );
  });

  it("watches routes living outside the Vite root (e.g. Nuxt app/ root)", async () => {
    const appRoot = join(tempDir, "app");
    mkdirSync(appRoot, { recursive: true });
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
    await new Promise((r) => setTimeout(r, WATCHER_SETTLE_MS));

    writeFileSync(
      join(tempDir, "src", "routes", "two.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/two").handler(() => Response.json(2));',
      "utf-8",
    );

    const manifestPath = join(tempDir, "src", ".trelon", "routes.gen.ts");
    await vi.waitFor(() => expect(readFileSync(manifestPath, "utf-8")).toContain('"/two"'), {
      timeout: 5000,
    });
  });

  it("hands off dev serving and builds to Nitro when nitro:init is present", async () => {
    writeFileSync(
      join(tempDir, "src", "routes", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => Response.json({ pong: true }));',
      "utf-8",
    );

    server = await createServer(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), { name: "nitro:init" }],
      }),
    );
    await server.listen();

    expect(existsSync(join(tempDir, "src", ".trelon", "routes.gen.ts"))).toBe(true);
    expect(existsSync(join(tempDir, "src", ".trelon", "serve.ts"))).toBe(false);
    const res = await fetch(`http://localhost:${serverPort(server)}/ping`);
    expect(res.status).toBe(404);
  });

  it("ignores non-runnable SSR environments without crashing", async () => {
    writeFileSync(
      join(tempDir, "src", "routes", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => Response.json({ pong: true }));',
      "utf-8",
    );

    const mockFetchablePlugin = {
      name: "mock-fetchable-env-plugin",
      configureServer(s: any) {
        if (!s.environments?.ssr) return;
        s.environments.ssr = {
          dispatchFetch: async () => new Response("env"),
          moduleGraph: { onFileChange: () => {} },
          listen: async () => {},
          close: async () => {},
        };
      },
    };

    server = await createServer(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), mockFetchablePlugin],
      }),
    );
    await server.listen();

    const res = await fetch(`http://localhost:${serverPort(server)}/ping`);
    expect(res.status).not.toBe(500);
  });

  it("dev server serves Trelon routes and falls through unmatched GET requests to index.html", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><body><div id="app">SPA Shell</div></body></html>',
      "utf-8",
    );
    mkdirSync(join(tempDir, "src", "routes", "api"), { recursive: true });
    writeFileSync(
      join(tempDir, "src", "routes", "api", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/api/ping").handler(() => Response.json({ ok: true }));',
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    const apiRes = await fetch(`http://localhost:${port}/api/ping`);
    expect(apiRes.status).toBe(200);
    expect(await apiRes.json()).toEqual({ ok: true });

    const pageRes = await fetch(`http://localhost:${port}/`);
    expect(pageRes.status).toBe(200);
    expect(await pageRes.text()).toContain("SPA Shell");
  });

  it("falls through unmatched requests to node and fetch host servers including basePath", async () => {
    writeFileSync(
      join(tempDir, "src", "trelon.ts"),
      'import { defineTrelon } from "@trelon/router";\nexport default defineTrelon().basePath("/api");\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "hello.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/hello").handler(() => Response.json({ from: "trelon" }));',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "server.ts"),
      `export default {
  async fetch(req: Request) {
    const url = new URL(req.url);
    if (url.pathname === "/host-info") {
      const body = req.method === "POST" ? await req.json() : null;
      return Response.json({ host: "fetch", method: req.method, body });
    }
    return new Response("Not Found", { status: 404 });
  },
};`,
      "utf-8",
    );

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    expect(await (await fetch(`http://localhost:${port}/api/hello`)).json()).toEqual({
      from: "trelon",
    });

    const postRes = await fetch(`http://localhost:${port}/host-info`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deploy" }),
    });
    expect(postRes.status).toBe(200);
    expect(await postRes.json()).toEqual({
      host: "fetch",
      method: "POST",
      body: { action: "deploy" },
    });

    await server.close();
    server = null;

    // Node listener takes precedence over fetch host
    writeFileSync(
      join(tempDir, "src", "server.node.ts"),
      `export default function (req: any, res: any) {
  let body = "";
  req.on("data", (chunk: any) => { body += chunk; });
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ host: "node", method: req.method, body: body ? JSON.parse(body) : null }));
  });
}`,
      "utf-8",
    );
    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const nodePort = serverPort(server);

    const nodeRes = await fetch(`http://localhost:${nodePort}/legacy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updated: true }),
    });
    expect(nodeRes.status).toBe(200);
    expect(await nodeRes.json()).toEqual({
      host: "node",
      method: "PUT",
      body: { updated: true },
    });
  });

  it("builds API-only standalone server into dist/server/serve.mjs without client output", async () => {
    mkdirSync(join(tempDir, "src", "routes", "api"), { recursive: true });
    writeFileSync(
      join(tempDir, "src", "routes", "api", "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/api/ping").handler(() => Response.json({ pong: true }));',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "server.node.ts"),
      'export default function (_req: any, res: any) { res.end("legacy"); }',
      "utf-8",
    );

    const builder = await createBuilder(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    await builder.buildApp();

    const serveShim = readFileSync(join(tempDir, "src", ".trelon", "serve.ts"), "utf-8");
    expect(serveShim).toContain("mountNodeHost(trelonApp, hostEntry);");
    expect(serveShim).not.toContain("staticMiddleware");

    const distServePath = join(tempDir, "dist", "server", "serve.mjs");
    expect(existsSync(distServePath)).toBe(true);
    expect(readFileSync(distServePath, "utf-8")).toContain("mountNodeHost");
    expect(existsSync(join(tempDir, "dist", "client"))).toBe(false);
  });

  it("builds full-stack client + SSR bundles together via Vite 8 Environment API", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>',
      "utf-8",
    );
    writeFileSync(join(tempDir, "src", "main.ts"), 'console.log("client-ready");\n', "utf-8");
    mkdirSync(join(tempDir, "src", "routes", "api"), { recursive: true });
    writeFileSync(
      join(tempDir, "src", "routes", "api", "hello.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/api/hello").handler(() => Response.json({ ok: true }));',
      "utf-8",
    );

    const builder = await createBuilder(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    expect(builder.environments.trelon).toBeDefined();
    expect(builder.environments.ssr?.config.build.ssr).toBeFalsy();
    await builder.buildApp();

    expect(existsSync(join(tempDir, "dist", "client", "index.html"))).toBe(true);
    expect(existsSync(join(tempDir, "dist", "client", ".vite", "manifest.json"))).toBe(true);
    expect(existsSync(join(tempDir, "dist", "server", "serve.mjs"))).toBe(true);

    const serveShim = readFileSync(join(tempDir, "src", ".trelon", "serve.ts"), "utf-8");
    expect(serveShim).toContain("staticMiddleware");
    expect(serveShim).toContain('new URL("../client", import.meta.url)');
  });

  it("isolates a built SSR environment into dist/ssr, preserves client -> ssr -> trelon build order, and wires fallback into serve.mjs", async () => {
    writeFileSync(
      join(tempDir, "index.html"),
      '<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>',
      "utf-8",
    );
    writeFileSync(join(tempDir, "src", "main.ts"), 'console.log("client");\n', "utf-8");
    writeFileSync(
      join(tempDir, "src", "trelon.ts"),
      'import { defineTrelon } from "@trelon/router";\nexport default defineTrelon().basePath("/api");\n',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "routes", "hello.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/hello").handler(() => Response.json({ ok: true }));',
      "utf-8",
    );
    writeFileSync(
      join(tempDir, "src", "ssr-entry.ts"),
      'export default { fetch: () => new Response("ssr-ok") };\n',
      "utf-8",
    );

    const events: string[] = [];
    const mockFramework = {
      name: "mock-meta-framework",
      config() {
        return {
          environments: {
            ssr: {
              consumer: "server" as const,
              build: {
                outDir: join(tempDir, "dist", "server"),
                rolldownOptions: {
                  input: join(tempDir, "src", "ssr-entry.ts"),
                  output: { entryFileNames: "server.js" },
                },
              },
            },
          },
          builder: {
            async buildApp(b: any) {
              events.push("framework:buildApp");
              await b.build(b.environments.client);
              await b.build(b.environments.ssr);
            },
          },
        };
      },
      buildStart(this: { environment: { name: string } }) {
        events.push(`start:${this.environment.name}`);
      },
      closeBundle(this: { environment: { name: string } }) {
        events.push(`end:${this.environment.name}`);
      },
    };

    const builder = await createBuilder(
      getViteConfig({
        plugins: [trelon({ cwd: tempDir }), mockFramework],
        build: { outDir: join(tempDir, "dist") },
      }),
    );
    await builder.buildApp();

    expect(events).toEqual([
      "framework:buildApp",
      "start:client",
      "end:client",
      "start:ssr",
      "end:ssr",
      "start:trelon",
      "end:trelon",
    ]);

    const ssrOut = join(tempDir, "dist", "server", "_ssr", "server.js");
    const serveOut = join(tempDir, "dist", "server", "serve.mjs");
    expect(existsSync(ssrOut)).toBe(true);
    expect(existsSync(serveOut)).toBe(true);
    const serveCode = readFileSync(serveOut, "utf-8");
    expect(serveCode).toContain('"./_ssr/server.js"');
    expect(serveCode).toContain('"/api"');
    expect(serveCode).toContain("createTrelonEntry");
    expect(serveCode).toContain("handler as default");
  });

  it("serves built dist/server/serve.mjs in vite preview", async () => {
    const serverOutDir = join(tempDir, "dist", "server");
    mkdirSync(serverOutDir, { recursive: true });
    writeFileSync(
      join(serverOutDir, "serve.mjs"),
      `export default {
  fetch(req) {
    return Response.json({ preview: true, path: new URL(req.url).pathname });
  },
};\n`,
      "utf-8",
    );

    const { preview } = await import("vite");
    const previewServer = await preview({
      ...getViteConfig({
        plugins: [trelon({ cwd: tempDir })],
        build: { outDir: join(tempDir, "dist") },
        preview: { port: 0 },
      }),
    });
    try {
      const address = previewServer.httpServer.address();
      if (!address || typeof address !== "object") throw new Error("expected preview server");
      const res = await fetch(`http://localhost:${address.port}/api/check`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ preview: true, path: "/api/check" });
    } finally {
      previewServer.httpServer.close();
    }
  });

  it("still works with plain vite build() for standalone API apps", async () => {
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

    expect(existsSync(join(tempDir, "dist", "server", "serve.mjs"))).toBe(true);
  });

  it("mounts Nitro standalone app or basePath/host-scoped fetch handlers", async () => {
    const createMockNitro = () => ({
      options: {
        rootDir: tempDir,
        virtual: {} as Record<string, any>,
        routes: {} as Record<string, any>,
        handlers: [] as any[],
      },
      hooks: { hookOnce: (_name: string, fn: any) => fn(), hook: () => {} },
    });

    const standaloneNitro = createMockNitro();
    await trelon({ cwd: tempDir })[0].nitro.setup(standaloneNitro);
    expect(typeof standaloneNitro.options.virtual["#nitro/virtual/app"]).toBe("function");
    expect(standaloneNitro.options.routes["/**"]).toBe("#trelon/virtual/nitro-handler");

    writeFileSync(
      join(tempDir, "src", "trelon.ts"),
      'import { defineTrelon } from "@trelon/router";\nexport default defineTrelon().basePath("/api");\n',
      "utf-8",
    );
    const scopedNitro = createMockNitro();
    await trelon({ cwd: tempDir, standalone: false })[0].nitro.setup(scopedNitro);
    expect(scopedNitro.options.virtual["#nitro/virtual/app"]).toBeUndefined();
    expect(scopedNitro.options.handlers.map((h) => h.route)).toEqual(["/api", "/api/**"]);

    writeFileSync(join(tempDir, "src", "server.ts"), "export default () => new Response('host');");
    const hostNitro = createMockNitro();
    await trelon({ cwd: tempDir, standalone: false })[0].nitro.setup(hostNitro);
    expect(hostNitro.options.handlers.map((h) => h.route)).toEqual(["/**"]);
  });
});
