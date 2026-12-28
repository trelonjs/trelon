import { trelonUnplugin, type TrelonManifestOptions } from "./core.js";

export const trelon = trelonUnplugin.esbuild;
export default trelon;
export type { TrelonManifestOptions };
