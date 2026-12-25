import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeTrelonWatcher, createTrelon } from "../src/next.js";

describe("@trelon/plugin next adapter", () => {
  let tempDir: string;
  let manifestFile: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-next-test-"));
    const routesDir = join(tempDir, "src", "server", "routes");
    manifestFile = join(tempDir, "src", "server", ".trelon", "routes.gen.ts");
    mkdirSync(routesDir, { recursive: true });

    writeFileSync(
      join(tempDir, "trelon.config.ts"),
      'export default { serverDir: "src/server" };\n',
    );
    writeFileSync(
      join(routesDir, "ping.get.ts"),
      'import { t } from "@trelon/router";\nexport default t.get("/ping").handler(() => Response.json({ ping: "pong" }));\n',
    );
  });

  afterEach(async () => {
    await closeTrelonWatcher();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("generates the manifest on config load and keeps the user's config", async () => {
    const userWebpack = vi.fn((config: any) => ({ ...config, touched: true }));
    const enhanced: any = createTrelon({ cwd: tempDir })({
      reactStrictMode: true,
      webpack: userWebpack,
    });

    await vi.waitFor(() => expect(existsSync(manifestFile)).toBe(true));
    expect(enhanced.reactStrictMode).toBe(true);
    expect(enhanced.turbopack).toEqual({});

    const webpackConfig = enhanced.webpack({ plugins: ["existing"] }, { dev: true });
    expect(userWebpack).toHaveBeenCalledOnce();
    expect(webpackConfig.touched).toBe(true);
    expect(webpackConfig.plugins).toHaveLength(2);
  });

  describe("function configs", () => {
    const phase = "phase-development-server";

    it("keeps the settings a sync function config returns", async () => {
      const userWebpack = vi.fn((config: any) => ({ ...config, touched: true }));
      const enhanced = createTrelon({ cwd: tempDir })((receivedPhase: string) => ({
        reactStrictMode: receivedPhase === phase,
        webpack: userWebpack,
      }));

      expect(typeof enhanced).toBe("function");
      const config: any = await enhanced(phase, { defaultConfig: {} as any });

      expect(config.reactStrictMode).toBe(true);
      expect(config.turbopack).toEqual({});
      expect(config.webpack({ plugins: [] }, {}).touched).toBe(true);
      expect(userWebpack).toHaveBeenCalledOnce();
    });

    it("keeps the settings an async function config resolves to", async () => {
      const enhanced = createTrelon({ cwd: tempDir })(async () => ({
        reactStrictMode: true,
        turbopack: { root: "/" },
      }));

      const config: any = await enhanced(phase, { defaultConfig: {} as any });

      expect(config.reactStrictMode).toBe(true);
      expect(config.turbopack).toEqual({ root: "/" });
      expect(config.webpack({}, {}).plugins).toHaveLength(1);
    });

    it("passes Next's phase and default config through to the user's function", async () => {
      const userConfig = vi.fn(() => ({}));
      const defaultConfig = { reactStrictMode: false };

      await createTrelon({ cwd: tempDir })(userConfig)(phase, { defaultConfig });

      expect(userConfig).toHaveBeenCalledWith(phase, { defaultConfig });
    });

    it("still generates the manifest on config load", async () => {
      createTrelon({ cwd: tempDir })(() => ({}));

      await vi.waitFor(() => expect(existsSync(manifestFile)).toBe(true));
    });
  });

  it("keeps watching after a failed first generation so fixing the route regenerates", async () => {
    const brokenRoute = join(tempDir, "src", "server", "routes", "ping.get.ts");
    const validSource = readFileSync(brokenRoute, "utf-8");
    writeFileSync(brokenRoute, "export const notARoute = 1;\n");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    createTrelon({ cwd: tempDir })();
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(existsSync(manifestFile)).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 500));
    writeFileSync(brokenRoute, validSource);
    await vi.waitFor(() => expect(existsSync(manifestFile)).toBe(true), { timeout: 5000 });

    consoleError.mockRestore();
  });

  it("executes configured TrelonPlugins during config load", async () => {
    const artifact = join(tempDir, "src", "server", ".trelon", "plugin-ran.txt");
    writeFileSync(
      join(tempDir, "trelon.config.ts"),
      `import { writeFileSync } from "node:fs";
import { join } from "node:path";
export default {
  serverDir: "src/server",
  plugins: [
    {
      name: "test-plugin",
      buildStart() {
        return {
          imports: ['import testRuntime from "./test-runtime.js";'],
          runtimePlugins: ["testRuntime"],
        };
      },
      generate(ctx: any) {
        writeFileSync(join(ctx.paths.outputDir, "plugin-ran.txt"), "ok");
      },
    },
  ],
};
`,
    );

    createTrelon({ cwd: tempDir })();
    await vi.waitFor(() => expect(existsSync(artifact)).toBe(true), { timeout: 5000 });
    await vi.waitFor(() =>
      expect(readFileSync(manifestFile, "utf-8")).toContain("{ plugins: [testRuntime] }"),
    );
  });

  it("isolates sessions when invoked with a different cwd or config path in the same process", async () => {
    const otherDir = mkdtempSync(join(tmpdir(), "trelon-next-other-"));
    try {
      const otherRoutes = join(otherDir, "src", "routes");
      const otherManifest = join(otherDir, "src", ".trelon", "routes.gen.ts");
      mkdirSync(otherRoutes, { recursive: true });
      writeFileSync(
        join(otherRoutes, "health.get.ts"),
        'import { t } from "@trelon/router";\nexport default t.get("/health").handler(() => Response.json({ ok: true }));\n',
      );

      createTrelon({ cwd: tempDir })();
      createTrelon({ cwd: otherDir })();

      await vi.waitFor(
        () => {
          expect(readFileSync(manifestFile, "utf-8")).toContain('"/ping"');
          expect(readFileSync(otherManifest, "utf-8")).toContain('"/health"');
        },
        { timeout: 5000 },
      );
    } finally {
      await closeTrelonWatcher();
      rmSync(otherDir, { recursive: true, force: true });
    }
  });
});
