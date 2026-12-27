import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";

import { join } from "pathe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createManifestSession,
  resolveConfig,
  resolvePaths,
  shouldRegenerateFile,
} from "../src/index.js";

const routeSource = (path: string) =>
  `import { t } from "@trelon/router";\nexport default t.get("${path}").handler(() => new Response("ok"));\n`;

describe("shouldRegenerateFile", () => {
  const paths = resolvePaths(resolveConfig(), "/work/app");

  it.each([
    ["/work/app/src/routes/users.get.ts", true],
    ["/work/app/src/routes/deep/er/$.ts", true],
    ["/work/app/src/routes/users-list.get.ts", true],
    ["/work/app/src/routes/..helpers.get.ts", true],
    ["/work/app/src/routes/-notes.ts", false],
    ["/work/app/src/routes/-shared/helper.ts", false],
    ["/work/app/src/routes", true],
    ["/work/app/src/context.ts", true],
    ["/work/app/src/.trelon/routes.gen.ts", false],
    ["/work/app/src/db.ts", false],
    ["/work/app/src/routes-other/x.ts", false],
    ["/-hyphenated-root/src/routes/users.get.ts", false],
  ])("%s -> %s", (file, expected) => {
    expect(shouldRegenerateFile(file, paths)).toBe(expected);
  });

  it("ignores hyphenated ancestor directories above routesDir", () => {
    const hyphenPaths = resolvePaths(resolveConfig(), "/-work/app");
    expect(shouldRegenerateFile("/-work/app/src/routes/users.get.ts", hyphenPaths)).toBe(true);
    expect(shouldRegenerateFile("/-work/app/src/routes/-shared/util.ts", hyphenPaths)).toBe(false);
  });

  it("compares Windows-style paths", () => {
    const windowsPaths = resolvePaths(resolveConfig(), "C:/Users/alice/project");

    expect(
      shouldRegenerateFile(
        "C:\\Users\\alice\\project\\src\\routes\\users\\$id.get.ts",
        windowsPaths,
      ),
    ).toBe(true);
    expect(
      shouldRegenerateFile("C:\\Users\\alice\\project\\src\\routes\\-shared\\u.ts", windowsPaths),
    ).toBe(false);
    expect(
      shouldRegenerateFile("C:\\Users\\alice\\project\\src\\.trelon\\routes.gen.ts", windowsPaths),
    ).toBe(false);
    expect(
      shouldRegenerateFile("D:\\Users\\alice\\project\\src\\routes\\users.get.ts", windowsPaths),
    ).toBe(false);
  });

  it("matches symlinked project roots against their real paths", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "trelon-session-sym-"));
    try {
      const routesDir = join(tempDir, "src", "routes");
      mkdirSync(routesDir, { recursive: true });
      const linked = join(tempDir, "linked");
      symlinkSync(tempDir, linked);
      const linkedPaths = resolvePaths(resolveConfig(), linked);

      expect(shouldRegenerateFile(join(routesDir, "real.get.ts"), linkedPaths)).toBe(true);
      expect(shouldRegenerateFile(join(routesDir, "-ignored.ts"), linkedPaths)).toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe("createManifestSession", () => {
  let tempDir: string;
  let routesDir: string;
  let contextFile: string;
  let manifestFile: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "trelon-session-test-"));
    routesDir = join(tempDir, "src", "routes");
    contextFile = join(tempDir, "src", "context.ts");
    manifestFile = join(tempDir, "src", ".trelon", "routes.gen.ts");
    mkdirSync(routesDir, { recursive: true });
    writeFileSync(join(routesDir, "index.get.ts"), routeSource("/"));
    writeFileSync(
      contextFile,
      'import { createContext } from "@trelon/router";\nexport const context = createContext({});\n',
    );
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("coalesces burst file events, ignores -prefixed files, and reacts to contextFile changes", async () => {
    const onChange = vi.fn();
    const onAfterRun = vi.fn();
    const session = createManifestSession({ cwd: tempDir, watch: true, watchDebounceMs: 60 });

    try {
      await session.generate();
      const watcher = await session.watch({ onChange, onAfterRun });
      if (!watcher) throw new Error("expected watcher");
      await new Promise<void>((resolve) => watcher.once("ready", () => resolve()));

      writeFileSync(join(routesDir, "-helper.ts"), "export const x = 1;\n");
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(onChange).not.toHaveBeenCalled();

      writeFileSync(join(routesDir, "a.get.ts"), routeSource("/a"));
      writeFileSync(join(routesDir, "b.get.ts"), routeSource("/b"));
      writeFileSync(join(routesDir, "c.get.ts"), routeSource("/c"));

      await vi.waitFor(() => expect(onAfterRun).toHaveBeenCalledTimes(1), { timeout: 5000 });
      const manifest = readFileSync(manifestFile, "utf-8");
      expect(manifest).toContain('"/a"');
      expect(manifest).toContain('"/b"');
      expect(manifest).toContain('"/c"');
      expect(onAfterRun.mock.calls[0]?.[1]).toBeGreaterThanOrEqual(0);

      writeFileSync(
        contextFile,
        'import { createContext } from "@trelon/router";\nexport const context = createContext({ boot: () => ({ ok: true }) });\n',
      );
      await vi.waitFor(() => expect(onAfterRun).toHaveBeenCalledTimes(2), { timeout: 5000 });
    } finally {
      await session.dispose();
    }
  });

  it("continues watching when initial generation fails and regenerates once fixed", async () => {
    const brokenRoute = join(routesDir, "index.get.ts");
    const validSource = readFileSync(brokenRoute, "utf-8");
    writeFileSync(brokenRoute, "export const broken = true;\n");

    const onError = vi.fn();
    const session = createManifestSession({ cwd: tempDir, watch: true, onError });

    try {
      const initial = await session.generate();
      expect(initial).toBeNull();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(existsSync(manifestFile)).toBe(false);

      const watcher = await session.watch({ poll: true, scaffold: true });
      if (!watcher) throw new Error("expected watcher");
      await new Promise<void>((resolve) => watcher.once("ready", () => resolve()));

      writeFileSync(brokenRoute, validSource);
      await vi.waitFor(() => expect(existsSync(manifestFile)).toBe(true), { timeout: 5000 });
    } finally {
      await session.dispose();
    }
  });

  it("cancels pending timers and runs buildEnd once on idempotent dispose and external watcher close", async () => {
    let generateCalls = 0;
    let endCalls = 0;
    const config = resolveConfig({
      plugins: [
        {
          name: "lifecycle-plugin",
          generate() {
            generateCalls++;
          },
          buildEnd() {
            endCalls++;
          },
        },
      ],
    });

    const session = createManifestSession({
      cwd: tempDir,
      config,
      watch: true,
      watchDebounceMs: 200,
      pluginDebounceMs: 200,
    });

    await session.generate();
    const watcher = await session.watch();
    if (!watcher) throw new Error("expected watcher");
    await new Promise<void>((resolve) => watcher.once("ready", () => resolve()));

    writeFileSync(join(routesDir, "pending.get.ts"), routeSource("/pending"));
    await Promise.all([session.dispose(), session.dispose()]);

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(generateCalls).toBe(0);
    expect(endCalls).toBe(1);

    let externalEndCalls = 0;
    const externalSession = createManifestSession({
      cwd: tempDir,
      config: resolveConfig({
        plugins: [
          {
            name: "external-close-plugin",
            buildEnd() {
              externalEndCalls++;
            },
          },
        ],
      }),
      watch: true,
    });

    await externalSession.generate();
    const externalWatcher = await externalSession.watch();
    if (!externalWatcher) throw new Error("expected watcher");
    await externalWatcher.close();
    await vi.waitFor(() => expect(externalEndCalls).toBe(1), { timeout: 5000 });
    await externalSession.dispose();
    expect(externalEndCalls).toBe(1);
  });

  it("waits for in-flight buildStart and plugin generate before running buildEnd", async () => {
    const events: string[] = [];
    let releaseStart!: () => void;
    let releaseGenerate!: () => void;
    let startEntered!: () => void;
    let generateEntered!: () => void;

    const startReady = new Promise<void>((resolve) => {
      startEntered = resolve;
    });
    const startGate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const generateReady = new Promise<void>((resolve) => {
      generateEntered = resolve;
    });
    const generateGate = new Promise<void>((resolve) => {
      releaseGenerate = resolve;
    });

    const startSession = createManifestSession({
      cwd: tempDir,
      config: resolveConfig({
        plugins: [
          {
            name: "slow-start",
            async buildStart() {
              events.push("start:begin");
              startEntered();
              await startGate;
              events.push("start:end");
            },
            buildEnd() {
              events.push("end:start-case");
            },
          },
        ],
      }),
      watch: false,
    });

    const startRun = startSession.generate();
    await startReady;
    const startDispose = startSession.dispose();
    releaseStart();
    await Promise.all([startRun, startDispose]);
    expect(events).toEqual(["start:begin", "start:end", "end:start-case"]);

    events.length = 0;
    const genSession = createManifestSession({
      cwd: tempDir,
      config: resolveConfig({
        plugins: [
          {
            name: "slow-gen",
            async generate() {
              events.push("gen:begin");
              generateEntered();
              await generateGate;
              events.push("gen:end");
            },
            buildEnd() {
              events.push("end:gen-case");
            },
          },
        ],
      }),
      watch: true,
      pluginDebounceMs: 10,
    });

    await genSession.generate();
    await generateReady;
    const genDispose = genSession.dispose();
    releaseGenerate();
    await genDispose;
    expect(events).toEqual(["gen:begin", "gen:end", "end:gen-case"]);
  });

  it("retries load() after a rejected config load", async () => {
    const configPath = join(tempDir, "missing.config.ts");
    const session = createManifestSession({ cwd: tempDir, configPath });

    await expect(session.load()).rejects.toThrow(/Config file not found/);

    writeFileSync(configPath, 'export default { outputDir: "custom-out" };\n');
    const loaded = await session.load();
    expect(loaded.config.outputDir).toBe("custom-out");
    await session.dispose();
  });
});
