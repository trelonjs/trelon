import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createManifestRunner,
  executeGenerate,
  executeGeneratePlugins,
  executeStartPlugins,
  resolveConfig,
} from "../src/index.js";

const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "trelon-cli-plugins-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "src/routes"), { recursive: true });
  writeFileSync(
    join(dir, "src/trelon.ts"),
    'import { t } from "@trelon/router"; export default t.app();\n',
  );
  writeFileSync(
    join(dir, "src/routes/index.get.ts"),
    'import { t } from "@trelon/router"; export default t.get("/").handler(() => new Response("ok"));\n',
  );
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("TrelonPlugin execution", () => {
  it("runs buildStart before routes.gen.ts and runs generate after without rewriting routes.gen.ts", async () => {
    const cwd = makeTempProject();
    const order: string[] = [];
    let seenRouteCount = 0;

    const config = resolveConfig({
      plugins: [
        {
          name: "mock-openapi",
          buildStart() {
            order.push("buildStart");
            return {
              imports: ['import openapiPlugin from "./openapi.gen.js";'],
              runtimePlugins: ["openapiPlugin"],
            };
          },
          generate(ctx) {
            order.push("generate");
            seenRouteCount = ctx.scanResult.routes.length;
            writeFileSync(join(ctx.paths.outputDir, "openapi.json"), '{"openapi":"3.1.0"}');
          },
        },
      ],
    });

    const startResults = await executeStartPlugins({ cwd, config });
    const base = executeGenerate({ cwd, config, pluginResults: startResults });
    expect(base).not.toBeNull();
    expect(base!.generateResult.content).toContain('import openapiPlugin from "./openapi.gen.js";');
    expect(base!.generateResult.content).toContain(
      "createTrelonApp(routeManifest, trelon, { plugins: [openapiPlugin] });",
    );

    await executeGeneratePlugins({ cwd, config }, base!);
    expect(order).toEqual(["buildStart", "generate"]);
    expect(seenRouteCount).toBe(1);
    expect(readFileSync(join(cwd, "src/.trelon/openapi.json"), "utf-8")).toBe(
      '{"openapi":"3.1.0"}',
    );
  });

  it("calls buildStart once per runner session, preserves wiring on re-scans, and calls buildEnd on dispose", async () => {
    const cwd = makeTempProject();
    let startCalls = 0;
    let generateCalls = 0;
    let endCalls = 0;

    const config = resolveConfig({
      plugins: [
        {
          name: "mock-openapi",
          buildStart() {
            startCalls++;
            return {
              imports: ['import openApiRuntimePlugin from "./openapi.gen.js";'],
              runtimePlugins: ["openApiRuntimePlugin"],
            };
          },
          generate() {
            generateCalls++;
          },
          buildEnd() {
            endCalls++;
          },
        },
      ],
    });

    const runner = createManifestRunner({ debounceMs: 20 });

    const first = await runner.run({ cwd, config, watch: true });
    expect(first!.generateResult.content).toContain(
      "createTrelonApp(routeManifest, trelon, { plugins: [openApiRuntimePlugin] });",
    );
    await vi.waitFor(() => expect(generateCalls).toBe(1));
    expect(startCalls).toBe(1);

    writeFileSync(
      join(cwd, "src/routes/health.get.ts"),
      'import { t } from "@trelon/router"; export default t.get("/health").handler(() => new Response("ok"));\n',
    );

    const second = await runner.run({ cwd, config, watch: true });
    expect(second!.generateResult.content).toContain(
      "createTrelonApp(routeManifest, trelon, { plugins: [openApiRuntimePlugin] });",
    );
    expect(second!.generateResult.content).toContain('"/health"');
    expect(startCalls).toBe(1);

    await vi.waitFor(() => expect(generateCalls).toBe(2));
    await runner.dispose();
    expect(endCalls).toBe(1);
  });

  it("omits runtimePlugins when buildStart returns nothing", async () => {
    const cwd = makeTempProject();
    const config = resolveConfig({
      plugins: [
        {
          name: "disabled",
          buildStart() {},
          generate() {},
        },
      ],
    });

    const runner = createManifestRunner();
    const result = await runner.run({ cwd, config, watch: false });
    expect(result!.generateResult.content).toContain("createTrelonApp(routeManifest, trelon);");
    await runner.dispose();
  });

  it("recovers cleanly when a plugin throws during watch mode instead of poisoning the queue", async () => {
    const cwd = makeTempProject();
    let shouldFail = true;
    let succeeded = 0;
    const onPluginError = vi.fn();

    const config = resolveConfig({
      plugins: [
        {
          name: "flaky",
          buildStart() {
            return {
              imports: ['import okPlugin from "./ok.js";'],
              runtimePlugins: ["okPlugin"],
            };
          },
          generate() {
            if (shouldFail) throw new Error("syntax error mid-edit");
            succeeded++;
          },
        },
      ],
    });

    const runner = createManifestRunner({ debounceMs: 20, onPluginError });

    await runner.run({ cwd, config, watch: true });
    await vi.waitFor(() => expect(onPluginError).toHaveBeenCalledTimes(1));
    expect(succeeded).toBe(0);

    shouldFail = false;
    await runner.run({ cwd, config, watch: true });
    await vi.waitFor(() => expect(succeeded).toBe(1));

    const manifestPath = join(cwd, "src/.trelon/routes.gen.ts");
    expect(readFileSync(manifestPath, "utf-8")).toContain("{ plugins: [okPlugin] }");
    await runner.dispose();
  });

  it("keeps buildEnd bound to the started plugin instances and reports buildEnd rejections", async () => {
    const cwd = makeTempProject();
    const ended: string[] = [];
    const onPluginError = vi.fn();

    const firstPlugin = {
      name: "first",
      buildEnd() {
        ended.push("first");
        throw new Error("cleanup boom");
      },
    };
    const replacementPlugin = {
      name: "replacement",
      buildEnd() {
        ended.push("replacement");
      },
    };

    const runner = createManifestRunner({ onPluginError });
    await runner.run({ cwd, config: resolveConfig({ plugins: [firstPlugin] }), watch: false });
    await runner.run({
      cwd,
      config: resolveConfig({ plugins: [replacementPlugin] }),
      watch: false,
    });
    await runner.dispose();

    expect(ended).toEqual(["first"]);
    expect(onPluginError).toHaveBeenCalledTimes(1);
  });
});
