import { resolve } from "pathe";

import type { ScanResult } from "./scan-types.js";

export interface PluginStartContext {
  readonly config: ResolvedTrelonConfig;
  readonly paths: TrelonPaths;
  readonly cwd: string;
  readonly watch: boolean;
}

export interface PluginStartResult {
  /** Extra import statements emitted into `routes.gen.ts`. */
  readonly imports?: readonly string[] | undefined;
  /** Runtime plugin expressions passed into `createTrelonApp(routeManifest, trelon, { plugins })`. */
  readonly runtimePlugins?: readonly string[] | undefined;
}

export interface PluginGenerateContext {
  readonly scanResult: ScanResult;
  readonly config: ResolvedTrelonConfig;
  readonly paths: TrelonPaths;
  readonly cwd: string;
  readonly watch: boolean;
}

export interface TrelonPlugin {
  readonly name: string;
  /** Runs once per runner session before the first `routes.gen.ts` is emitted. */
  buildStart?(
    ctx: PluginStartContext,
  ): Promise<PluginStartResult | void> | PluginStartResult | void;
  /** Runs after `routes.gen.ts` is written to emit derived artifacts without mutating the manifest. */
  generate?(ctx: PluginGenerateContext): Promise<void> | void;
  /** Runs when the runner is disposed to release background workers or resources. */
  buildEnd?(): Promise<void> | void;
}

export interface TrelonConfig {
  server?: boolean | undefined;
  serverDir?: string | undefined;
  routesDir?: string | undefined;
  outputDir?: string | undefined;
  app?: string | undefined;
  /** Import suffix in generated code: `true` -> `.js`, `false` -> none, string -> custom. */
  extension?: boolean | string | undefined;
  plugins?: readonly TrelonPlugin[] | undefined;
}

export type TrelonConfigExport = TrelonConfig | (() => TrelonConfig | Promise<TrelonConfig>);

export interface ResolvedTrelonConfig {
  server?: boolean | undefined;
  serverDir: string;
  routesDir: string;
  outputDir: string;
  app: string;
  importExt: string;
  plugins: readonly TrelonPlugin[];
  configFile?: string | undefined;
}

export interface TrelonPaths {
  serverDir: string;
  routesDir: string;
  outputDir: string;
  appFile: string;
  manifestFile: string;
}

export function defineConfig<T extends TrelonConfigExport>(config: T): T {
  return config;
}

function toImportExt(extension: boolean | string = true): string {
  if (typeof extension === "boolean") return extension ? ".js" : "";
  const bare = extension.trim().replace(/^\.+/, "");
  return bare ? `.${bare}` : "";
}

export function resolveConfig(raw: TrelonConfig = {}, configFile?: string): ResolvedTrelonConfig {
  return {
    server: raw.server,
    serverDir: raw.serverDir ?? "src",
    routesDir: raw.routesDir ?? "routes",
    outputDir: raw.outputDir ?? ".trelon",
    app: raw.app ?? "trelon.ts",
    importExt: toImportExt(raw.extension),
    plugins: raw.plugins ?? [],
    configFile,
  };
}

/** `routesDir`, `outputDir` and `app` are relative to `serverDir` (absolute paths are kept). */
export function resolvePaths(
  config: ResolvedTrelonConfig,
  cwd: string = process.cwd(),
): TrelonPaths {
  const inServerDir = (sub: string) => resolve(cwd, config.serverDir, sub);
  const outputDir = inServerDir(config.outputDir);
  return {
    serverDir: resolve(cwd, config.serverDir),
    routesDir: inServerDir(config.routesDir),
    outputDir,
    appFile: inServerDir(config.app),
    manifestFile: resolve(outputDir, "routes.gen.ts"),
  };
}
