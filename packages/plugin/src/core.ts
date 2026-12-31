import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createManifestSession, shouldRegenerateFile } from "@trelon/cli";
import { createUnplugin } from "unplugin";

export interface TrelonManifestOptions {
  /** Override project root directory. */
  cwd?: string | undefined;
  /** Path to `trelon.config.*`. */
  config?: string | undefined;
}

export interface TrelonPluginOptions extends TrelonManifestOptions {
  /**
   * `"auto"` (default): wraps Nitro 3 internally (bypassing H3/rou3). When an explicit `nitro()`
   * plugin, a meta-framework plugin, or `build.ssr` is present, yields server ownership: with an
   * explicit `nitro()` and no `index.html`, meta-framework, or existing `environments.ssr` input,
   * auto-registers your `server` entry as `environments.ssr`; otherwise stays codegen-only.
   * `"codegen"`: forces pure codegen, watcher, and HMR without Nitro.
   */
  mode?: "auto" | "codegen" | undefined;
  /**
   * Serve `index.html` as a fallback for unmatched `GET`/`HEAD` requests (SPA mode).
   * Defaults to `false` when `"@inertiajs/vite"` or `"@trelon/inertia"` is present; otherwise `true` when `index.html` exists.
   */
  spa?: boolean | undefined;
}

export const INERTIA_BUILD_PLUGIN_NAME = "@trelon/inertia";

export const quoteModulePath = (file: string): string => JSON.stringify(file.replaceAll("\\", "/"));

export function resolveRuntimeModule(name: string): string {
  const jsPath = fileURLToPath(new URL(`./runtime/${name}.js`, import.meta.url));
  if (existsSync(jsPath)) return jsPath;
  return fileURLToPath(new URL(`./runtime/${name}.ts`, import.meta.url));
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
export const trelonUnplugin = createUnplugin((options: TrelonManifestOptions | undefined = {}) => {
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
