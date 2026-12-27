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

import { build, createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { trelon } from "../src/vite.js";

const WATCHER_SETTLE_MS = 500;

const SERVER_ENTRY = (extra = "") => `import { defineTrelonServer } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";
${extra}
export default defineTrelonServer(routeManifest);
`;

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

  const getViteConfig = (extra: Record<string, any> = {}) => ({
    root: tempDir,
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

  it("fails loudly when src/server.ts is missing", async () => {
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

    server = await createServer(getViteConfig({ plugins: [trelon({ cwd: tempDir })] }));
    await server.listen();
    const port = serverPort(server);

    const r1 = await fetch(`http://localhost:${port}/greet`);
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ version: "v1" });

    writeFileSync(helperPath, 'export const greeting = () => "v2";\n', "utf-8");
    server.watcher.emit("change", helperPath);
    await vi.waitFor(
      async () => {
        const r2 = await fetch(`http://localhost:${port}/greet`);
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
      `import { defineTrelonServer } from "@trelon/router/server";
import { routeManifest } from "./.trelon/routes.gen.js";

const api = defineTrelonServer(routeManifest, { basePath: "/api" });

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

  it("builds API-only production serve.mjs wrapping user src/server.ts", async () => {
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

    const distServePath = join(tempDir, "dist", "server", "serve.mjs");
    expect(existsSync(distServePath)).toBe(true);
    const content = readFileSync(distServePath, "utf-8");
    expect(content).toContain("serve");
    expect(content).toContain("/ping");
  });

  it("registers standalone Nitro virtual app by default and scoped handler when standalone is false", async () => {
    const standalonePlugins = trelon({ cwd: tempDir }) as any[];
    const standaloneNitro: any = {
      options: { rootDir: tempDir, virtual: {}, routes: {}, handlers: [] },
      hooks: { hook: () => {} },
    };
    await standalonePlugins[0].nitro.setup(standaloneNitro);
    expect(typeof standaloneNitro.options.virtual["#nitro/virtual/app"]).toBe("function");
    expect(standaloneNitro.options.routes["/**"]).toBe("#trelon/virtual/nitro-handler");

    const handlerPlugins = trelon({
      cwd: tempDir,
      standalone: false,
      basePath: "/api",
    }) as any[];
    const handlerNitro: any = {
      options: { rootDir: tempDir, virtual: {}, routes: {}, handlers: [] },
      hooks: { hook: () => {} },
    };
    await handlerPlugins[0].nitro.setup(handlerNitro);
    expect(handlerNitro.options.virtual["#nitro/virtual/app"]).toBeUndefined();
    expect(handlerNitro.options.handlers.map((h: any) => h.route)).toEqual(["/api", "/api/**"]);
  });
});
