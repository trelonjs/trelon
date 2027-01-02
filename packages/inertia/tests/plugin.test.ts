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
import { join } from "node:path";

import { executeGenerate, executeGeneratePlugins, resolveConfig, resolvePaths } from "@trelon/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inertia } from "../src/plugin.js";

describe("@trelon/inertia/plugin", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-inertia-plugin-"));
    mkdirSync(join(tempDir, "src", "routes"), { recursive: true });
    mkdirSync(join(tempDir, "src", "pages"), { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it.each([false, true])(
    "does not create or register pages from render() calls with watch=%s",
    async (watch) => {
      const plugin = inertia({ scaffold: true });
      const config = resolveConfig({ plugins: [plugin] });
      const paths = resolvePaths(config, tempDir);
      writeFileSync(
        join(paths.routesDir, "index.get.ts"),
        `import { t } from "@trelon/router";
import { render } from "@trelon/inertia";
export default t.get("/").handler(() => render("Post/Index"));`,
      );
      const options = { config, cwd: tempDir, watch };
      await plugin.buildStart?.({ ...options, paths });
      try {
        await executeGeneratePlugins(options, executeGenerate(options)!);

        expect(existsSync(join(paths.serverDir, "pages", "Post"))).toBe(false);
        const declaration = readFileSync(join(paths.outputDir, "inertia.ts"), "utf8");
        expect(declaration).toContain("Pages: never;");
        expect(declaration).toContain("Manifest: AppManifest;");
        expect(declaration).toContain("AssertInertiaMounted<AppManifest>");
      } finally {
        await plugin.buildEnd?.();
      }
    },
  );

  it.each([false, true])(
    "only registers files inside page-like directories with scaffold=%s",
    async (scaffold) => {
      const config = resolveConfig({});
      const paths = resolvePaths(config, tempDir);
      const dir = join(paths.serverDir, "pages", "Foo.tsx");
      mkdirSync(dir);
      writeFileSync(join(dir, "Child.tsx"), "export default () => null;");

      const plugin = inertia({ scaffold });
      await plugin.buildStart?.({ config, paths, cwd: tempDir, watch: false });
      const declaration = readFileSync(join(paths.outputDir, "inertia.ts"), "utf8");
      expect(declaration).toContain('| "Foo.tsx/Child"');
      expect(declaration).not.toContain('| "Foo"');
    },
  );

  it("updates the page union when files are added or removed in watch mode", async () => {
    const config = resolveConfig({});
    const paths = resolvePaths(config, tempDir);
    const plugin = inertia({ debounceMs: 25 });
    await plugin.buildStart?.({ config, paths, cwd: tempDir, watch: true });

    try {
      const inertiaTsPath = join(paths.outputDir, "inertia.ts");

      const added = join(tempDir, "src", "pages", "About.tsx");
      writeFileSync(added, "export default () => null;\n");
      await vi.waitFor(() => expect(readFileSync(inertiaTsPath, "utf8")).toContain('| "About"'), {
        timeout: 3000,
      });
      expect(readFileSync(added, "utf8")).toBe("export default () => null;\n");

      const emptyNested = join(tempDir, "src", "pages", "Marketing", "Pricing.tsx");
      mkdirSync(join(tempDir, "src", "pages", "Marketing"), { recursive: true });
      writeFileSync(emptyNested, "");
      await vi.waitFor(
        () => expect(readFileSync(emptyNested, "utf8")).toContain('definePage("Marketing/Pricing"'),
        { timeout: 3000 },
      );
      expect(readFileSync(inertiaTsPath, "utf8")).toContain('| "Marketing/Pricing"');

      unlinkSync(added);
      await vi.waitFor(
        () => expect(readFileSync(inertiaTsPath, "utf8")).not.toContain('| "About"'),
        { timeout: 3000 },
      );
    } finally {
      await plugin.buildEnd?.();
    }
  });

  it("scaffolds pre-existing empty page files on startup in watch mode", async () => {
    mkdirSync(join(tempDir, "src", ".pages"));
    const emptyPage = join(tempDir, "src", ".pages", "About.tsx");
    writeFileSync(emptyPage, "   \n");
    const nonEmptyPage = join(tempDir, "src", ".pages", "Contact.tsx");
    writeFileSync(nonEmptyPage, "export default () => null;\n");

    const config = resolveConfig({});
    const paths = resolvePaths(config, tempDir);
    const plugin = inertia({ pagesDir: ".pages" });
    await plugin.buildStart?.({ config, paths, cwd: tempDir, watch: true });
    try {
      expect(readFileSync(emptyPage, "utf8")).toContain('definePage("About"');
      expect(readFileSync(nonEmptyPage, "utf8")).toBe("export default () => null;\n");
      expect(readFileSync(join(paths.outputDir, "inertia.ts"), "utf8")).toContain('| "About"');
    } finally {
      await plugin.buildEnd?.();
    }
  });

  it("skips auto-scaffolding in non-watch builds by default and respects scaffold: false", async () => {
    const emptyPage = join(tempDir, "src", "pages", "Empty.tsx");
    writeFileSync(emptyPage, "");
    const config = resolveConfig({});
    const paths = resolvePaths(config, tempDir);
    const inertiaTsPath = join(paths.outputDir, "inertia.ts");

    const buildPlugin = inertia();
    await buildPlugin.buildStart?.({ config, paths, cwd: tempDir, watch: false });
    expect(readFileSync(emptyPage, "utf8")).toBe("");
    expect(readFileSync(inertiaTsPath, "utf8")).toContain('| "Empty"');
    await buildPlugin.buildEnd?.();

    const optOutPlugin = inertia({ scaffold: false, debounceMs: 25 });
    await optOutPlugin.buildStart?.({ config, paths, cwd: tempDir, watch: true });
    try {
      expect(readFileSync(emptyPage, "utf8")).toBe("");

      const emptyAdded = join(tempDir, "src", "pages", "OptOutAdded.tsx");
      writeFileSync(emptyAdded, "");
      await vi.waitFor(
        () => expect(readFileSync(inertiaTsPath, "utf8")).toContain('| "OptOutAdded"'),
        { timeout: 3000 },
      );
      expect(readFileSync(emptyAdded, "utf8")).toBe("");
    } finally {
      await optOutPlugin.buildEnd?.();
    }
  });
});
