import { resolve } from "pathe";
import type { Plugin } from "vite";

import type { TrelonPluginOptions } from "./core.js";
import { trelonBuild } from "./vite/build.js";
import type { VitePluginContext } from "./vite/context.js";
import { trelonDev } from "./vite/dev.js";
import { trelonEnv } from "./vite/env.js";
import { trelonManifest } from "./vite/manifest.js";
import { trelonPreview } from "./vite/preview.js";
import { trelonSsrEntry } from "./vite/ssr-entry.js";

export function trelon(options: TrelonPluginOptions = {}): Plugin[] {
  const ctx: VitePluginContext = {
    options,
    root: resolve(options.cwd ?? process.cwd()),
    viteCommand: "serve",
    buildGenerated: false,
    nitroMode: false,
    clientEnabled: false,
    apiOnly: true,
    buildOutDir: "dist",
    builtServerEntries: new Map(),
  };

  return [
    trelonManifest(ctx),
    trelonEnv(ctx),
    trelonSsrEntry(ctx),
    trelonBuild(ctx),
    trelonDev(ctx),
    trelonPreview(),
  ];
}

export default trelon;
export type { TrelonPluginOptions };
