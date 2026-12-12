import { trelonPlugin, type TrelonPluginOptions } from "./plugin.js";

type VitePlugin = ReturnType<typeof trelonPlugin.vite>;

/** The Vite plugin also carries the Nitro hook that Nitro's Vite integration looks for. */
export const trelon = trelonPlugin.vite as (options?: TrelonPluginOptions) => VitePlugin & {
  nitro: { setup: (nitro: any) => Promise<void> | void };
};

export default trelon;
export type { TrelonPluginOptions };
