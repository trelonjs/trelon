import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { dirname } from "pathe";

import type { PluginStartResult, ResolvedTrelonConfig } from "./config-shared.js";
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
  /** Auto-fix mismatched route/layout paths and HTTP verbs. */
  fix?: boolean | undefined;
  /** Static manifest contributions collected from `TrelonBuildPlugin.buildStart()`. */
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
  const { config, scaffold, fix, pluginResults } = options;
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

  const scanResult = scanRoutes({ routesDir, cwd, scaffold, fix });
  return {
    scanResult,
    generateResult: generateManifest(scanResult, config, cwd, pluginResults),
  };
}

/**
 * Runs configured `TrelonBuildPlugin.buildStart()` hooks once per session before the first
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
 * Runs configured `TrelonBuildPlugin.generate()` hooks after `routes.gen.ts` has been written.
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
