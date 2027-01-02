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

import { executeGenerate, resolveConfig, resolvePaths } from "@trelon/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inertia } from "../src/plugin.js";

const renderImport = 'import { render } from "@trelon/inertia";\n';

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

  it.each(["deleted", "incomplete"])(
    "scaffolds other pages when a scanned route becomes %s",
    async (change) => {
      const config = resolveConfig({});
      const paths = resolvePaths(config, tempDir);
      const route = join(paths.routesDir, "draft.get.ts");
      writeFileSync(
        route,
        renderImport + 'export default t.get("/draft").handler(() => render("Draft"));',
      );
      writeFileSync(
        join(paths.routesDir, "index.get.ts"),
        renderImport + 'export default t.get("/").handler(() => render("Home"));',
      );
      const { scanResult } = executeGenerate({ config, cwd: tempDir })!;
      const context = { config, paths, cwd: tempDir, watch: true };
      const plugin = inertia();
      await plugin.buildStart?.(context);
      try {
        if (change === "deleted") unlinkSync(route);
        else
          writeFileSync(
            route,
            renderImport + 'export default t.get("/draft").handler(() => render("Draft"',
          );

        await plugin.generate?.({ ...context, scanResult });
        expect(existsSync(join(paths.serverDir, "pages", "Home.tsx"))).toBe(true);
        expect(existsSync(join(paths.serverDir, "pages", "Draft.tsx"))).toBe(false);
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

  it("emits .trelon/inertia.ts and auto-scaffolds missing pages in watch mode without overwriting existing files", async () => {
    const routeFile = join(tempDir, "src", "routes", "posts.get.ts");
    writeFileSync(
      routeFile,
      `import { render as page } from "@trelon/inertia";
      function render(view) { return view; }
      export default t.get("/posts").handler(() => {
        render("Unrelated");
        if (a) return page("Post/Index", {});
        if (b) return page(\`Users/Form\`, {});
        const dynamic = "IgnoreMe";
        if (c) return page(dynamic, {});
        return page("Existing", {});
      });`,
    );
    const existingPage = join(tempDir, "src", "pages", "Existing.tsx");
    writeFileSync(existingPage, "// keep me\n");

    const config = resolveConfig({});
    const paths = resolvePaths(config, tempDir);
    const { scanResult } = executeGenerate({ config, cwd: tempDir })!;

    const plugin = inertia({ debounceMs: 25 });
    await plugin.buildStart?.({ config, paths, cwd: tempDir, watch: true });
    await plugin.generate?.({ scanResult, config, paths, cwd: tempDir, watch: true });

    try {
      const scaffolded = join(tempDir, "src", "pages", "Post", "Index.tsx");
      expect(existsSync(scaffolded)).toBe(true);
      expect(readFileSync(scaffolded, "utf8")).toContain('definePage("Post/Index"');
      expect(readFileSync(existingPage, "utf8")).toBe("// keep me\n");

      const inertiaTsPath = join(paths.outputDir, "inertia.ts");
      const content = readFileSync(inertiaTsPath, "utf8");
      expect(content).toContain("Manifest: AppManifest;");
      expect(content).toContain("AssertInertiaMounted<AppManifest>");
      expect(content).toContain('| "Post/Index"');
      expect(content).toContain('| "Existing"');
      expect(content).toContain('| "Users/Form"');
      expect(content).not.toContain("IgnoreMe");
      expect(existsSync(join(tempDir, "src", "pages", "Unrelated.tsx"))).toBe(false);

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
    const routeFile = join(tempDir, "src", "routes", "index.get.ts");
    writeFileSync(
      routeFile,
      renderImport + `export default t.get("/").handler(() => render("Home", {}));`,
    );
    const emptyPage = join(tempDir, "src", "pages", "Empty.tsx");
    writeFileSync(emptyPage, "");
    const config = resolveConfig({});
    const paths = resolvePaths(config, tempDir);
    const { scanResult } = executeGenerate({ config, cwd: tempDir })!;

    const buildPlugin = inertia();
    await buildPlugin.buildStart?.({ config, paths, cwd: tempDir, watch: false });
    await buildPlugin.generate?.({ scanResult, config, paths, cwd: tempDir, watch: false });
    expect(existsSync(join(tempDir, "src", "pages", "Home.tsx"))).toBe(false);
    expect(readFileSync(emptyPage, "utf8")).toBe("");
    await buildPlugin.buildEnd?.();

    const optOutPlugin = inertia({ scaffold: false, debounceMs: 25 });
    await optOutPlugin.buildStart?.({ config, paths, cwd: tempDir, watch: true });
    await optOutPlugin.generate?.({ scanResult, config, paths, cwd: tempDir, watch: true });
    expect(existsSync(join(tempDir, "src", "pages", "Home.tsx"))).toBe(false);
    expect(readFileSync(emptyPage, "utf8")).toBe("");

    const emptyAdded = join(tempDir, "src", "pages", "OptOutAdded.tsx");
    writeFileSync(emptyAdded, "");
    await vi.waitFor(
      () =>
        expect(readFileSync(join(paths.outputDir, "inertia.ts"), "utf8")).toContain(
          '| "OptOutAdded"',
        ),
      { timeout: 3000 },
    );
    expect(readFileSync(emptyAdded, "utf8")).toBe("");
    await optOutPlugin.buildEnd?.();
  });
});
