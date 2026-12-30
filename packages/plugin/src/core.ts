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
   * `"auto"` (default) switches to codegen-only mode when a fullstack meta-framework owns the server/SSR.
   * `"codegen"` only generates the manifest, watches files, and triggers HMR.
   */
  mode?: "auto" | "codegen" | undefined;
  /**
   * Replace Nitro's H3/rou3 internals with Trelon directly (default `true` when no SSR service owns routing).
   * Set `false` to register Trelon as a standard Nitro middleware handler alongside Nitro routes and `routeRules`.
   */
  standalone?: boolean | undefined;
  /**
   * Serve `index.html` as a fallback for unmatched `GET`/`HEAD` requests (SPA mode).
   * Defaults to `false` when `"@inertiajs/vite"` or `"@trelon/inertia"` is present; otherwise `true` when `index.html` exists.
   */
  spa?: boolean | undefined;
}

export const INERTIA_BUILD_PLUGIN_NAME = "@trelon/inertia";

export const quoteModulePath = (file: string): string => JSON.stringify(file.replaceAll("\\", "/"));

export function resolveRuntimeModule(name: "nitro"): string {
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
