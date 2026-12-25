import { existsSync, realpathSync } from "node:fs";

import { watch, type FSWatcher } from "chokidar";
import { basename, dirname, isAbsolute, join, relative, resolve } from "pathe";

import type { ResolvedTrelonConfig, TrelonPaths, TrelonBuildPlugin } from "./config-shared.js";
import { loadConfig, resolvePaths } from "./config.js";
import {
  executeGenerate,
  executeGeneratePlugins,
  executeStartPlugins,
  type ExecuteGenerateResult,
} from "./generator.js";
import { isIgnoredPath } from "./paths.js";

const WATCH_DEBOUNCE_MS = 50;
const PLUGIN_DEBOUNCE_MS = 250;

const defaultWarning = (error: unknown): void => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[trelon] Route generation warning: ${message}`);
};

function toRealPath(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    // Deleted files have no realpath, but their directory still does.
    const parent = dirname(absolute);
    return parent === absolute ? absolute : join(toRealPath(parent), basename(absolute));
  }
}

function relativeInside(file: string, parent: string): string | null {
  const check = (child: string, base: string) => {
    const rel = relative(base, child);
    return rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel) ? rel : null;
  };
  return check(resolve(file), resolve(parent)) ?? check(toRealPath(file), toRealPath(parent));
}

export function shouldRegenerateFile(file: string, paths: TrelonPaths): boolean {
  if (relativeInside(file, paths.outputDir) !== null) return false;
  if (relativeInside(file, paths.appFile) !== null) return true;
  const routeRel = relativeInside(file, paths.routesDir);
  return routeRel !== null && !isIgnoredPath(routeRel);
}

export interface LoadedProject {
  readonly config: ResolvedTrelonConfig;
  readonly paths: TrelonPaths;
}

export interface ManifestSessionOptions {
  readonly cwd?: string | undefined;
  readonly configPath?: string | undefined;
  readonly config?: ResolvedTrelonConfig | undefined;
  readonly watch?: boolean | undefined;
  readonly watchDebounceMs?: number | undefined;
  readonly pluginDebounceMs?: number | undefined;
  /** Handles errors from `generate()` and watch-triggered regenerations instead of throwing. */
  readonly onError?: ((error: unknown) => void) | undefined;
  readonly onPluginError?: ((error: unknown) => void) | undefined;
}

export interface GenerateOptions {
  readonly scaffold?: boolean | undefined;
  readonly fix?: boolean | undefined;
  readonly watch?: boolean | undefined;
}

export interface WatchSessionOptions {
  readonly scaffold?: boolean | undefined;
  readonly fix?: boolean | undefined;
  readonly poll?: boolean | undefined;
  readonly onChange?: ((changedPath: string) => void) | undefined;
  readonly onAfterRun?:
    | ((result: ExecuteGenerateResult | null, elapsedMs: number) => void)
    | undefined;
  readonly onError?: ((error: unknown) => void) | undefined;
}

export interface ManifestSession {
  load(): Promise<LoadedProject>;
  generate(options?: GenerateOptions): Promise<ExecuteGenerateResult | null>;
  watch(options?: WatchSessionOptions): Promise<FSWatcher | undefined>;
  dispose(): Promise<void>;
}

export function createManifestSession(
  sessionOptions: ManifestSessionOptions = {},
): ManifestSession {
  const cwd = sessionOptions.cwd ?? process.cwd();
  const defaultWatch = Boolean(sessionOptions.watch);
  const watchDebounceMs = sessionOptions.watchDebounceMs ?? WATCH_DEBOUNCE_MS;
  const pluginDebounceMs = sessionOptions.pluginDebounceMs ?? PLUGIN_DEBOUNCE_MS;
  const handlePluginError = sessionOptions.onPluginError ?? defaultWarning;

  let projectPromise: Promise<LoadedProject> | undefined;
  let startPromise: Promise<Awaited<ReturnType<typeof executeStartPlugins>>> | undefined;
  let startedPlugins: readonly TrelonBuildPlugin[] = [];
  let running: Promise<void> = Promise.resolve();
  let generation = 0;
  let pluginTimer: NodeJS.Timeout | undefined;
  let watchTimer: NodeJS.Timeout | undefined;
  let watcher: FSWatcher | undefined;
  let closeWatcher: (() => Promise<void>) | undefined;
  let watchPromise: Promise<FSWatcher | undefined> | undefined;
  let disposed = false;
  let disposePromise: Promise<void> | undefined;

  function load(): Promise<LoadedProject> {
    if (!projectPromise) {
      projectPromise = (
        sessionOptions.config
          ? Promise.resolve(sessionOptions.config)
          : loadConfig(cwd, sessionOptions.configPath)
      )
        .then((config) => ({ config, paths: resolvePaths(config, cwd) }))
        .catch((error: unknown) => {
          projectPromise = undefined;
          throw error;
        });
    }
    return projectPromise;
  }

  function ensureStarted(project: LoadedProject, isWatch: boolean) {
    if (!startPromise) {
      startPromise = executeStartPlugins({ cwd, config: project.config, watch: isWatch })
        .then((results) => {
          startedPlugins = project.config.plugins;
          return results;
        })
        .catch((error: unknown) => {
          startPromise = undefined;
          throw error;
        });
    }
    return startPromise;
  }

  async function runGenerate(
    callOptions: GenerateOptions = {},
  ): Promise<ExecuteGenerateResult | null> {
    if (disposed) return null;

    const project = await load();
    if (disposed) return null;

    const isWatch = callOptions.watch ?? defaultWatch;
    const runOptions = {
      cwd,
      config: project.config,
      scaffold: callOptions.scaffold,
      fix: callOptions.fix,
      watch: isWatch,
    };
    const startResults =
      project.config.plugins.length > 0 ? await ensureStarted(project, isWatch) : [];
    if (disposed) return null;

    const baseResult = executeGenerate({
      ...runOptions,
      pluginResults: startResults.length > 0 ? startResults : undefined,
    });
    if (!baseResult || project.config.plugins.length === 0) return baseResult;

    if (!isWatch) {
      const pending = executeGeneratePlugins(runOptions, baseResult);
      running = running.then(() => pending.catch(() => {}));
      await pending;
      return baseResult;
    }

    const runGeneration = ++generation;
    clearTimeout(pluginTimer);
    pluginTimer = setTimeout(() => {
      running = running.then(async () => {
        if (disposed || runGeneration !== generation) return;
        try {
          await executeGeneratePlugins(runOptions, baseResult);
        } catch (error) {
          handlePluginError(error);
        }
      });
    }, pluginDebounceMs);

    return baseResult;
  }

  async function generate(callOptions?: GenerateOptions): Promise<ExecuteGenerateResult | null> {
    try {
      return await runGenerate(callOptions);
    } catch (error) {
      if (!sessionOptions.onError) throw error;
      sessionOptions.onError(error);
      return null;
    }
  }

  function startWatch(watchOptions: WatchSessionOptions = {}): Promise<FSWatcher | undefined> {
    if (disposed) return Promise.resolve(undefined);
    if (watcher) return Promise.resolve(watcher);
    if (watchPromise) return watchPromise;

    const reportError = watchOptions.onError ?? sessionOptions.onError ?? defaultWarning;

    watchPromise = load()
      .then(({ paths }) => {
        if (disposed) return undefined;

        const activeWatcher = watch([paths.routesDir, paths.appFile].filter(existsSync), {
          ignoreInitial: true,
          ignored: (file) => !shouldRegenerateFile(file, paths),
          ...(watchOptions.poll ? { backend: "polling", pollingInterval: 100 } : {}),
        });
        watcher = activeWatcher;
        closeWatcher = activeWatcher.close.bind(activeWatcher);
        // chokidar v6 calls removeAllListeners() inside close() and never emits a "close" event.
        activeWatcher.close = () => dispose();

        activeWatcher.on("all", (_event, changedPath) => {
          clearTimeout(watchTimer);
          watchTimer = setTimeout(() => {
            if (disposed) return;
            watchOptions.onChange?.(changedPath);
            const startTime = Date.now();
            void runGenerate({
              scaffold: watchOptions.scaffold,
              fix: watchOptions.fix,
              watch: true,
            })
              .then((result) => {
                if (!disposed) watchOptions.onAfterRun?.(result, Date.now() - startTime);
              })
              .catch(reportError);
          }, watchDebounceMs);
        });

        return activeWatcher;
      })
      .catch((error: unknown) => {
        watchPromise = undefined;
        throw error;
      });

    return watchPromise;
  }

  function dispose(): Promise<void> {
    if (disposePromise) return disposePromise;
    disposed = true;
    clearTimeout(watchTimer);
    clearTimeout(pluginTimer);

    disposePromise = (async () => {
      const close = closeWatcher;
      watcher = undefined;
      closeWatcher = undefined;
      await close?.();

      await startPromise?.catch(() => {});
      await running;

      const plugins = startedPlugins;
      startedPlugins = [];
      const settled = await Promise.allSettled(
        plugins.map((plugin) => Promise.resolve().then(() => plugin.buildEnd?.())),
      );
      for (const result of settled) {
        if (result.status === "rejected") handlePluginError(result.reason);
      }
    })();

    return disposePromise;
  }

  return { load, generate, watch: startWatch, dispose };
}
