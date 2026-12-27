import { trelonUnplugin, type TrelonPluginOptions } from "./core.js";
import { setupTrelonNitro, type NitroInstance } from "./nitro-setup.js";

/**
 * Trelon Nitro module.
 *
 * Use as a Nitro module (`modules: [trelon()]`) in `nitro.config.ts`,
 * or chain it as a rollup plugin.
 */
export function trelon(options: TrelonPluginOptions = {}) {
  return {
    ...trelonUnplugin.rollup(options),
    setup: (nitro: NitroInstance) => setupTrelonNitro(nitro, options),
  };
}

export default trelon;
export type { TrelonPluginOptions };
