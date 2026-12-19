import { execSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

import { runCreateCommand, scaffoldProject } from "create-trelon";
import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { trelon } from "../src/vite.js";

describe(
  "E2E Scaffolding Engine, Nitro Plugin, Build, and Request Serving",
  { timeout: 30000 },
  () => {
    let tempDir: string;
    const monorepoRoot = resolve(__dirname, "../../..");

    beforeEach(() => {
      const scratchDir = join(monorepoRoot, ".scratch");
      if (!existsSync(scratchDir)) {
        mkdirSync(scratchDir, { recursive: true });
      }
      tempDir = mkdtempSync(join(scratchDir, "scaffold-e2e-"));
    });

    afterEach(() => {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    });

    function setupLocalWorkspaceLinks(projectDir: string): void {
      const trelonDir = join(projectDir, "node_modules", "@trelon");
      mkdirSync(trelonDir, { recursive: true });

      const pkgs = ["cli", "plugin", "router", "utils"];
      for (const pkg of pkgs) {
        const target = resolve(monorepoRoot, "packages", pkg);
        const linkPath = join(trelonDir, pkg);
        if (!existsSync(linkPath)) {
          symlinkSync(target, linkPath, "dir");
        }
      }

      const viteTarget = resolve(monorepoRoot, "packages/plugin/node_modules/vite");
      if (existsSync(viteTarget)) {
        const viteLink = join(projectDir, "node_modules", "vite");
        if (!existsSync(viteLink)) {
          symlinkSync(viteTarget, viteLink, "dir");
        }
      }

      const binTarget = resolve(monorepoRoot, "packages/plugin/node_modules/.bin");
      if (existsSync(binTarget)) {
        const binLink = join(projectDir, "node_modules", ".bin");
        if (!existsSync(binLink)) {
          symlinkSync(binTarget, binLink, "dir");
        }
      }
    }

    // The scaffolder always adds Nitro, which these tests do not install. They exercise the plugin's
    // standalone serve shim, so the generated Vite config is replaced by a plugin-only one.
    function useStandaloneViteConfig(projectDir: string): void {
      writeFileSync(
        join(projectDir, "vite.config.ts"),
        [
          'import { defineConfig } from "vite";',
          'import { trelon } from "@trelon/plugin/vite";',
          "",
          "export default defineConfig({ plugins: [trelon()] });",
          "",
        ].join("\n"),
      );
    }

    it("scaffolds a complete project structure, runs Vite build, and serves requests cleanly", async () => {
      const projectDir = join(tempDir, "sample-app");

      // 1. Scaffold project via runCreateCommand
      await runCreateCommand({
        targetDir: projectDir,
        projectName: "sample-app",
        skipInstall: true,
        interactive: false,
      });

      setupLocalWorkspaceLinks(projectDir);

      // 2. Verify all expected files were generated
      expect(existsSync(join(projectDir, "trelon.config.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "vite.config.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "src", "server.ts"))).toBe(false);
      expect(existsSync(join(projectDir, "src", "routes", "index.get.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "src", "routes", "$.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "src", "trelon.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "src", "context.ts"))).toBe(true);
      expect(existsSync(join(projectDir, ".gitignore"))).toBe(true);

      const viteConfig = readFileSync(join(projectDir, "vite.config.ts"), "utf-8");
      expect(viteConfig).toContain("@trelon/plugin/vite");

      // 3. Run Vite build on the scaffolded project (pure plugin-driven SSR build)
      await build({
        root: projectDir,
        configFile: false,
        plugins: [trelon({ cwd: projectDir })],
        logLevel: "silent",
      });

      // 4. Verify generated manifest, serve shim in .trelon/, and compiled output in dist/
      const manifestPath = join(projectDir, "src", ".trelon", "routes.gen.ts");
      expect(existsSync(manifestPath)).toBe(true);
      expect(existsSync(join(projectDir, "src", ".trelon", "serve.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "dist", "serve.mjs"))).toBe(true);

      const serveContent = readFileSync(join(projectDir, "dist", "serve.mjs"), "utf-8");
      expect(serveContent).not.toMatch(/from\s+["']hono["']/);

      // 5. Import compiled serve bundle or routes manifest and verify request dispatch
      const routesModule = await import(join(projectDir, "src", ".trelon", "routes.gen.ts"));
      const app = routesModule.app ?? routesModule.default;
      expect(app).toBeDefined();

      const response = await app.request("http://localhost/");
      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toEqual({ message: "Welcome to Trelon! /" });
    });

    it("scaffolded project can run pnpm install and pnpm build cleanly", async () => {
      const projectDir = join(tempDir, "pnpm-install-app");

      await scaffoldProject({
        targetDir: projectDir,
        projectName: "pnpm-install-app",
        packageVersions: {
          "@trelon/cli": `link:${resolve(monorepoRoot, "packages/cli")}`,
          "@trelon/plugin": `link:${resolve(monorepoRoot, "packages/plugin")}`,
          "@trelon/router": `link:${resolve(monorepoRoot, "packages/router")}`,
        },
        skipInstall: true,
      });

      setupLocalWorkspaceLinks(projectDir);
      useStandaloneViteConfig(projectDir);

      const pkgJsonPath = join(projectDir, "package.json");
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf-8"));
      pkg.dependencies = {
        "@trelon/router": `link:${resolve(monorepoRoot, "packages/router")}`,
      };
      pkg.devDependencies = {
        "@trelon/cli": `link:${resolve(monorepoRoot, "packages/cli")}`,
        "@trelon/plugin": `link:${resolve(monorepoRoot, "packages/plugin")}`,
        typescript: "^5.9.3",
        vite: "^8.2.2",
      };
      writeFileSync(pkgJsonPath, JSON.stringify(pkg, null, 2));

      // Verify pnpm install runs cleanly
      execSync("pnpm install --offline", {
        cwd: projectDir,
        stdio: "pipe",
      });

      // Run build via pnpm run build
      execSync("pnpm run build", {
        cwd: projectDir,
        stdio: "pipe",
      });

      expect(existsSync(join(projectDir, "src", ".trelon", "serve.ts"))).toBe(true);
      expect(existsSync(join(projectDir, "dist", "serve.mjs"))).toBe(true);

      const serveContent = readFileSync(join(projectDir, "dist", "serve.mjs"), "utf-8");
      expect(serveContent).not.toMatch(/from\s+["']hono["']/);

      const routesModule = await import(join(projectDir, "src", ".trelon", "routes.gen.ts"));
      const app = routesModule.app ?? routesModule.default;
      expect(app).toBeDefined();

      const response = await app.request("http://localhost/");
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({ message: "Welcome to Trelon! /" });
    });
  },
);
