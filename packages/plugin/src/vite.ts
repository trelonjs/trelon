import type { Plugin } from "vite";

import type { TrelonPluginOptions } from "./core.js";
import { trelonBuild } from "./vite/build.js";
import { createViteContext, hasNitroPlugin } from "./vite/context.js";
import { trelonDev } from "./vite/dev.js";
import { trelonEnv } from "./vite/env.js";
import { trelonManifest, type TrelonVitePlugin } from "./vite/manifest.js";
import { trelonPreview } from "./vite/preview.js";
import { trelonSsrEntry } from "./vite/ssr-entry.js";

export function trelon(options: TrelonPluginOptions = {}): [TrelonVitePlugin, ...Plugin[]] {
  const ctx = createViteContext(options);
  return [
    trelonManifest(ctx),
    trelonEnv(ctx),
    trelonSsrEntry(ctx),
    trelonBuild(ctx),
    trelonDev(ctx),
    trelonPreview(),
  ];
}

export { hasNitroPlugin };
export type { TrelonPluginOptions, TrelonVitePlugin };
export default trelon;
