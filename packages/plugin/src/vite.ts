import { resolve } from "pathe";
import type { Plugin } from "vite";

import type { TrelonPluginOptions } from "./core.js";
import { trelonBuild } from "./vite/build.js";
import type { VitePluginContext } from "./vite/context.js";
import { trelonDev } from "./vite/dev.js";
import { trelonManifest } from "./vite/manifest.js";
import { trelonPreview } from "./vite/preview.js";

export function trelon(options: TrelonPluginOptions = {}): Plugin[] {
  const ctx: VitePluginContext = {
    options,
    root: resolve(options.cwd ?? process.cwd()),
    viteCommand: "serve",
    buildGenerated: false,
    usingBuildApp: false,
    nitroMode: false,
    codegenOnly: options.mode === "codegen",
    clientEnabled: false,
    buildOutDir: "dist",
  };

  return [trelonManifest(ctx), trelonBuild(ctx), trelonDev(ctx), trelonPreview(ctx)];
}

export default trelon;
export type { TrelonPluginOptions };
