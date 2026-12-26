import { existsSync, readFileSync } from "node:fs";

import { createManifestSession, shouldRegenerateFile } from "@trelon/cli";
import { createUnplugin } from "unplugin";

export interface TrelonPluginOptions {
  /** With Nitro: bypass Nitro's router/app (`true`, default) or mount as a fetch handler (`false`). */
  standalone?: boolean | undefined;
  serverEntry?: string | undefined;
  cwd?: string | undefined;
  config?: string | undefined;
}

const BASE_PATH_RE = /\.basePath\(\s*["'`]([^"'`]*)["'`]\s*\)/;

/** Reads `.basePath("...")` from `trelon.ts` without executing user app code. */
export function readBasePath(appFile: string): string {
  if (!existsSync(appFile)) return "";
  const raw = BASE_PATH_RE.exec(readFileSync(appFile, "utf-8"))?.[1]?.trim() ?? "";
  if (!raw || raw === "/") return "";
  const normalized = raw.startsWith("/") ? raw : `/${raw}`;
  return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
}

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
