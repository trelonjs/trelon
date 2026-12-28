import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createManifestSession, shouldRegenerateFile, type TrelonPaths } from "@trelon/cli";
import { resolve } from "pathe";
import { createUnplugin } from "unplugin";

export interface TrelonPluginOptions {
  /** Override project root directory. */
  cwd?: string | undefined;
  /** Path to `trelon.config.*`. */
  config?: string | undefined;
  /** Override the server entry file path (defaults to `trelon.config`'s `server`, i.e. `src/server.ts`). */
  server?: string | undefined;
  /** Explicit route prefix for matching requests or overriding the app's `basePath`. */
  basePath?: string | undefined;
  /**
   * `"auto"` (default) switches to codegen-only mode when a fullstack meta-framework owns the server/SSR.
   * `"codegen"` only generates the manifest, watches files, and triggers HMR.
   */
  mode?: "auto" | "codegen" | undefined;
  /**
   * Nitro only: replace Nitro's H3/rou3 internals with Trelon directly (default `true` when no SSR service owns routing).
   * Set `false` to register Trelon as a standard Nitro middleware handler alongside Nitro routes and `routeRules`.
   */
  standalone?: boolean | undefined;
}

export function resolveRuntimeModule(name: "nitro" | "vite-client"): string {
  const jsPath = fileURLToPath(new URL(`./runtime/${name}.js`, import.meta.url));
  if (existsSync(jsPath)) return jsPath;
  return fileURLToPath(new URL(`./runtime/${name}.ts`, import.meta.url));
}

export function normalizeBasePath(basePath?: string): string {
  if (!basePath) return "";
  const trimmed = basePath.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function resolveServerFile(
  paths: TrelonPaths,
  cwd: string,
  options: TrelonPluginOptions,
): string {
  return options.server ? resolve(cwd, options.server) : paths.serverFile;
}

export function assertServerEntry(serverFile: string): void {
  if (existsSync(serverFile)) return;
  throw new Error(
    `[trelon] Server entry not found: ${serverFile}\n` +
      `Create ${serverFile} exporting a Fetch handler:\n\n` +
      `  import { defineTrelon } from "@trelon/router/server";\n` +
      `  import { routeManifest } from "./.trelon/routes.gen.js";\n\n` +
      `  export default defineTrelon(routeManifest);\n`,
  );
}

/** Shared unplugin for manifest generation in non-Vite bundlers (Rollup, Rolldown, Webpack, Rspack, esbuild, Next). */
export const trelonUnplugin = createUnplugin((options: TrelonPluginOptions | undefined = {}) => {
  const session = createManifestSession({ cwd: options.cwd, configPath: options.config });

  return {
    name: "trelon:plugin",

    async buildStart() {
      await session.generate({ scaffold: false, fix: false, watch: false });
    },

    async watchChange(file) {
      const { paths } = await session.load();
      if (!shouldRegenerateFile(file, paths)) return;
      await session.generate({ scaffold: true, fix: true, watch: true });
    },

    async buildEnd() {
      await session.dispose();
    },
  };
});
