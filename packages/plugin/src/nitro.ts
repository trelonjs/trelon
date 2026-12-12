import { setupTrelonNitro } from "./nitro-setup.js";
import { trelonPlugin, type TrelonPluginOptions } from "./plugin.js";

/**
 * Trelon Nitro module.
 *
 * Use as a Nitro module (`modules: [trelon()]`) in `nitro.config.ts`,
 * or chain it as a rollup plugin.
 */
export function trelon(options: TrelonPluginOptions = {}) {
  return {
    ...trelonPlugin.rollup(options),
    name: "trelon:plugin",
    setup: (nitro: any) => setupTrelonNitro(nitro, options),
  };
}

export default trelon;
export type { TrelonPluginOptions };
