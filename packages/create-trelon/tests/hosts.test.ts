import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { HostId } from "../src/core/types.js";
import { run, scaffoldProject } from "../src/index.js";
import { fixtureGenerator } from "./helpers.js";

type RealHost = Exclude<HostId, "none">;

describe("create-trelon host frameworks", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "create-trelon-host-test-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  const scaffold = (options: Partial<Parameters<typeof scaffoldProject>[0]> = {}) => {
    const targetDir = join(tempDir, "host-app");
    return scaffoldProject({
      projectName: "host-app",
      targetDir,
      agent: "pnpm",
      skipInstall: true,
      ...options,
    }).then((result) => ({
      result,
      targetDir,
      read: (file: string) => readFileSync(join(targetDir, file), "utf-8"),
      exists: (file: string) => existsSync(join(targetDir, file)),
    }));
  };

  it("writes standard defineTrelon entry by default", async () => {
    const { read, exists, result } = await scaffold();

    expect(result.host).toBe("none");
    expect(read("src/server.ts")).toContain("defineTrelon");
    expect(exists("src/server.node.ts")).toBe(false);
  });

  describe.each<[RealHost, string, string[], string[]]>([
    [
      "express",
      "toFetchHandler((request: IncomingMessage, response: ServerResponse) => host(request, response))",
      ["express", "srvx"],
      ["@types/express"],
    ],
    ["fastify", "toFetchHandler(host.routing)", ["fastify", "srvx"], []],
    ["hono", "export default host;", ["hono"], []],
    ["elysia", "new Elysia()", ["elysia"], []],
  ])("%s", (host, marker, dependencies, devDependencies) => {
    it("composes the host directly inside src/server.ts and adds its packages", async () => {
      const { read, exists, result } = await scaffold({ host });

      expect(result.host).toBe(host);
      expect(read("src/server.ts")).toContain(marker);
      expect(read("src/server.ts")).toContain("defineTrelon");
      expect(read("src/server.ts")).toContain("/host-info");
      expect(read("src/server.ts")).toContain('declare module "@trelon/router"');
      expect(read("src/server.ts")).toContain("AppContext: typeof context.$Infer;");
      expect(exists("src/server.node.ts")).toBe(false);
      expect(result.dependencies).toEqual(expect.arrayContaining(dependencies));
      expect(result.devDependencies).toEqual(expect.arrayContaining(devDependencies));
    });

    it("generates an index test that calls /api via app.fetch", async () => {
      const { read } = await scaffold({ host });
      const testFile = read("tests/routes/index.get.test.ts");

      expect(testFile).toContain('app.fetch(new Request("http://localhost/api"))');
      expect(testFile).toContain('app.fetch(new Request("http://localhost/api/nope"))');
      expect(testFile).toContain('message: "Welcome to Trelon! /api"');
      expect(testFile).not.toContain("app.request(");
    });
  });

  it("awaits Fastify readiness before creating hostFetch", async () => {
    const { read } = await scaffold({ host: "fastify" });

    expect(read("src/server.ts")).toMatch(/await host\.ready\(\);[\s\S]*host\.routing/);
  });

  it("places the host entry in the server directory of a Vite SPA", async () => {
    const targetDir = join(tempDir, "host-app");
    const { read, result } = await scaffold({
      framework: "vite",
      host: "hono",
      generator: fixtureGenerator("vite", targetDir, []),
    });

    expect(read("src/server/server.ts")).toContain("new Hono()");
    expect(result.dependencies).toContain("hono");
  });

  it("rejects a host for frameworks that own the server", async () => {
    await expect(
      scaffold({
        framework: "nextjs",
        host: "hono",
        generator: fixtureGenerator("nextjs", join(tempDir, "host-app"), []),
      }),
    ).rejects.toThrow(/owns its server/);
  });

  it("rejects Node hosts on Cloudflare Workers but allows fetch hosts", async () => {
    await expect(scaffold({ host: "express", preset: "cloudflare-module" })).rejects.toThrow(
      /cannot run on the "cloudflare-module" preset/,
    );

    const { result } = await scaffold({ host: "hono", preset: "cloudflare-module" });
    expect(result.host).toBe("hono");
  });

  it("rejects an unknown host at the CLI", async () => {
    await expect(
      run([join(tempDir, "cli-app"), "--host", "koa", "--yes", "--skip-install"]),
    ).rejects.toThrow();
  });

  it("accepts --host at the CLI", async () => {
    const targetDir = join(tempDir, "cli-app");
    await run([targetDir, "--host", "fastify", "--yes", "--skip-install", "--no-skill"]);

    expect(existsSync(join(targetDir, "src/server.ts"))).toBe(true);
    expect(readFileSync(join(targetDir, "src/server.ts"), "utf-8")).toContain("Fastify()");
  });
});
