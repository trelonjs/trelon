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
import { createBuilder } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { trelon } from "../src/vite.js";
import { startBuiltServer } from "./helpers.js";

describe("E2E Scaffolding Engine, Build, and Request Serving", { timeout: 30000 }, () => {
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

  // The scaffolder adds an explicit Nitro plugin; this test exercises @trelon/plugin/vite's built-in Nitro directly.
  function usePluginOnlyViteConfig(projectDir: string): void {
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

  async function expectGeneratedApp(projectDir: string): Promise<void> {
    const manifestPath = join(projectDir, "src", ".trelon", "routes.gen.ts");
    const entryOutPath = join(projectDir, ".output", "server", "index.mjs");
    expect(existsSync(manifestPath)).toBe(true);
    expect(existsSync(join(projectDir, "src", ".trelon", "serve.ts"))).toBe(false);
    expect(existsSync(entryOutPath)).toBe(true);
    expect(existsSync(join(projectDir, ".output", "nitro.json"))).toBe(true);
    expect(readFileSync(entryOutPath, "utf-8")).not.toMatch(/from\s+["']hono["']/);

    const live = await startBuiltServer(entryOutPath);
    try {
      const response = await fetch(`${live.baseUrl}/`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: "Welcome to Trelon! /" });
    } finally {
      live.stop();
    }
  }

  it("scaffolds a complete project structure, runs Vite build, and emits Nitro output cleanly", async () => {
    const projectDir = join(tempDir, "sample-app");

    await runCreateCommand({
      targetDir: projectDir,
      projectName: "sample-app",
      skipInstall: true,
      interactive: false,
    });

    setupLocalWorkspaceLinks(projectDir);

    expect(existsSync(join(projectDir, "trelon.config.ts"))).toBe(true);
    expect(existsSync(join(projectDir, "vite.config.ts"))).toBe(true);
    expect(existsSync(join(projectDir, "src", "server.ts"))).toBe(true);
    expect(existsSync(join(projectDir, "src", "routes", "index.get.ts"))).toBe(true);
    expect(existsSync(join(projectDir, "src", "routes", "$.ts"))).toBe(true);
    expect(existsSync(join(projectDir, "src", "trelon.ts"))).toBe(false);
    expect(existsSync(join(projectDir, "src", "context.ts"))).toBe(true);
    expect(existsSync(join(projectDir, ".gitignore"))).toBe(true);
    expect(readFileSync(join(projectDir, "vite.config.ts"), "utf-8")).toContain(
      "@trelon/plugin/vite",
    );

    const builder = await createBuilder({
      root: projectDir,
      configFile: false,
      plugins: [trelon({ cwd: projectDir })],
      logLevel: "silent",
    });
    await builder.buildApp();

    await expectGeneratedApp(projectDir);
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
    usePluginOnlyViteConfig(projectDir);

    const pkgJsonPath = join(projectDir, "package.json");
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf-8"));
    pkg.dependencies = {
      "@trelon/router": `link:${resolve(monorepoRoot, "packages/router")}`,
    };
    pkg.devDependencies = {
      "@trelon/cli": `link:${resolve(monorepoRoot, "packages/cli")}`,
      "@trelon/plugin": `link:${resolve(monorepoRoot, "packages/plugin")}`,
      typescript: "~6.0.3",
      vite: "^8.4.4",
    };
    writeFileSync(pkgJsonPath, JSON.stringify(pkg, null, 2));

    execSync("pnpm install --offline", { cwd: projectDir, stdio: "pipe" });
    execSync("pnpm run build", { cwd: projectDir, stdio: "pipe" });

    await expectGeneratedApp(projectDir);
  });
});
