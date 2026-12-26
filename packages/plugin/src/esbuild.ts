import { trelonUnplugin, type TrelonPluginOptions } from "./core.js";

export const trelon = trelonUnplugin.esbuild;
export default trelon;
export type { TrelonPluginOptions };
