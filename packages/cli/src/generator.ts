import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { dirname } from "pathe";

import type { PluginStartResult, ResolvedTrelonConfig, TrelonPlugin } from "./config-shared.js";
import { resolvePaths } from "./config-shared.js";
import { renderManifest } from "./render.js";
import { APP_STUB } from "./scaffold.js";
import type { ScanResult } from "./scan-types.js";
import { scanRoutes } from "./scanner.js";

export function writeIfChanged(filePath: string, content: string): boolean {
  if (existsSync(filePath) && readFileSync(filePath, "utf-8") === content) return false;
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf-8");
  return true;
}

export interface GenerateResult {
  manifestPath: string;
  manifestWritten: boolean;
  content: string;
}

export function generateManifest(
  scanResult: ScanResult,
  config: ResolvedTrelonConfig,
  cwd: string = process.cwd(),
  pluginResults?: readonly PluginStartResult[],
): GenerateResult {
  const { diagnostics } = scanResult;
  if (diagnostics.length > 0) {
    const errors = diagnostics.map((d) => `  - ${d.filePath}: ${d.message}`).join("\n");
    throw new Error(`Build failed with ${diagnostics.length} diagnostic error(s):\n${errors}`);
  }

  const content = renderManifest(scanResult, config, cwd, pluginResults);
  const { manifestFile } = resolvePaths(config, cwd);
  return {
    manifestPath: manifestFile,
    manifestWritten: writeIfChanged(manifestFile, content),
    content,
  };
}

export interface ExecuteGenerateOptions {
  cwd?: string | undefined;
  config: ResolvedTrelonConfig;
  /** Fill empty route and layout files with starter stubs (dev and watch mode). */
  scaffold?: boolean | undefined;
  /** Static manifest contributions collected from `TrelonPlugin.buildStart()`. */
  pluginResults?: readonly PluginStartResult[] | undefined;
  /** Whether generation is running in dev/watch mode. */
  watch?: boolean | undefined;
}

export interface ExecuteGenerateResult {
  scanResult: ScanResult;
  generateResult: GenerateResult;
}

/**
 * Scans routes and writes the manifest. Returns null (after warning) when the routes directory
 * is missing so callers never overwrite an existing manifest with an empty one.
 */
export function executeGenerate(options: ExecuteGenerateOptions): ExecuteGenerateResult | null {
  const { config, scaffold, pluginResults } = options;
  const cwd = options.cwd ?? process.cwd();
  const { routesDir, appFile } = resolvePaths(config, cwd);

  if (!existsSync(routesDir)) {
    console.warn(
      `[trelon] Routes directory not found: ${routesDir}. Skipping manifest generation.`,
    );
    return null;
  }

  if (!existsSync(appFile)) {
    mkdirSync(dirname(appFile), { recursive: true });
    writeFileSync(appFile, APP_STUB, "utf-8");
  }

  const scanResult = scanRoutes({ routesDir, cwd, scaffold });
  return {
    scanResult,
    generateResult: generateManifest(scanResult, config, cwd, pluginResults),
  };
}

/**
 * Runs configured `TrelonPlugin.buildStart()` hooks once per session before the first
 * `routes.gen.ts` is emitted, returning static manifest contributions.
 */
export async function executeStartPlugins(
  options: ExecuteGenerateOptions,
): Promise<PluginStartResult[]> {
  const { config } = options;
  if (config.plugins.length === 0) return [];

  const cwd = options.cwd ?? process.cwd();
  const paths = resolvePaths(config, cwd);
  const watch = Boolean(options.watch);
  const settled = await Promise.allSettled(
    config.plugins.map((plugin) =>
      Promise.resolve().then(() => plugin.buildStart?.({ config, paths, cwd, watch })),
    ),
  );
  const rejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (rejected) throw rejected.reason;

  return settled
    .map((r) => (r as PromiseFulfilledResult<PluginStartResult | void>).value)
    .filter((r): r is PluginStartResult => Boolean(r));
}

/**
 * Runs configured `TrelonPlugin.generate()` hooks after `routes.gen.ts` has been written.
 * Plugins own their own derived artifacts and never mutate `routes.gen.ts`.
 */
export async function executeGeneratePlugins(
  options: ExecuteGenerateOptions,
  baseResult: ExecuteGenerateResult,
): Promise<void> {
  const { config } = options;
  if (config.plugins.length === 0) return;

  const cwd = options.cwd ?? process.cwd();
  const paths = resolvePaths(config, cwd);
  const watch = Boolean(options.watch);
  const settled = await Promise.allSettled(
    config.plugins.map((plugin) =>
      Promise.resolve().then(() =>
        plugin.generate?.({
          scanResult: baseResult.scanResult,
          config,
          paths,
          cwd,
          watch,
        }),
      ),
    ),
  );
  const rejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (rejected) throw rejected.reason;
}

export interface ManifestRunnerOptions {
  readonly debounceMs?: number | undefined;
  readonly onPluginError?: ((error: unknown) => void) | undefined;
}

export interface ManifestRunner {
  /**
   * Runs `TrelonPlugin.buildStart()` once before the first manifest write, emits `routes.gen.ts`
   * immediately with those static contributions, then runs `TrelonPlugin.generate()` hooks
   * synchronously in build mode or debounced in the background in watch mode.
   */
  run(
    options: ExecuteGenerateOptions & { watch?: boolean | undefined },
  ): Promise<ExecuteGenerateResult | null>;
  dispose(): Promise<void>;
}

export function createManifestRunner(runnerOptions: ManifestRunnerOptions = {}): ManifestRunner {
  const delayMs = runnerOptions.debounceMs ?? 250;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let startPromise: Promise<PluginStartResult[]> | undefined;
  let sessionPlugins: readonly TrelonPlugin[] = [];
  let generation = 0;
  let disposed = false;

  const handlePluginError =
    runnerOptions.onPluginError ??
    ((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[trelon] Plugin generation warning: ${message}`);
    });

  const ensureStarted = (options: ExecuteGenerateOptions): Promise<PluginStartResult[]> => {
    if (!startPromise) {
      sessionPlugins = options.config.plugins;
      startPromise = executeStartPlugins(options).catch((error: unknown) => {
        startPromise = undefined;
        sessionPlugins = [];
        throw error;
      });
    }
    return startPromise;
  };

  return {
    async run(options) {
      if (disposed) return null;

      const hasPlugins = options.config.plugins.length > 0;
      const startResults =
        hasPlugins || sessionPlugins.length > 0 ? await ensureStarted(options) : [];
      if (disposed) return null;

      const runConfig =
        sessionPlugins.length > 0 ? { ...options.config, plugins: sessionPlugins } : options.config;
      const runOptions = { ...options, config: runConfig };

      const baseResult = executeGenerate({
        ...runOptions,
        pluginResults: startResults.length > 0 ? startResults : undefined,
      });
      if (!baseResult || sessionPlugins.length === 0) return baseResult;

      if (!options.watch) {
        await executeGeneratePlugins(runOptions, baseResult);
        return baseResult;
      }

      const runGeneration = ++generation;
      clearTimeout(timer);
      timer = setTimeout(() => {
        running = running.then(async () => {
          if (disposed || runGeneration !== generation) return;
          try {
            await executeGeneratePlugins(runOptions, baseResult);
          } catch (error) {
            handlePluginError(error);
          }
        });
      }, delayMs);

      return baseResult;
    },

    async dispose() {
      disposed = true;
      clearTimeout(timer);
      const plugins = sessionPlugins;
      sessionPlugins = [];
      const settled = await Promise.allSettled(
        plugins.map((plugin) => Promise.resolve().then(() => plugin.buildEnd?.())),
      );
      for (const result of settled) {
        if (result.status === "rejected") handlePluginError(result.reason);
      }
    },
  };
}
