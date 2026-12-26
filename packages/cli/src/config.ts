import { existsSync } from "node:fs";

import { createJiti } from "jiti";
import { resolve } from "pathe";

import type { ResolvedTrelonConfig, TrelonConfig } from "./config-shared.js";
import { resolveConfig } from "./config-shared.js";

export {
  defineConfig,
  resolveConfig,
  resolvePaths,
  type PluginGenerateContext,
  type PluginStartContext,
  type PluginStartResult,
  type ResolvedTrelonConfig,
  type TrelonConfig,
  type TrelonConfigExport,
  type TrelonPaths,
  type TrelonBuildPlugin,
} from "./config-shared.js";

const CONFIG_FILE_NAMES = [
  "trelon.config.ts",
  "trelon.config.js",
  "trelon.config.mjs",
  "trelon.config.cjs",
];

export async function loadConfig(
  cwd: string = process.cwd(),
  customConfigPath?: string,
): Promise<ResolvedTrelonConfig> {
  const configFile = customConfigPath
    ? resolve(cwd, customConfigPath)
    : CONFIG_FILE_NAMES.map((name) => resolve(cwd, name)).find(existsSync);

  if (customConfigPath && !existsSync(configFile!)) {
    throw new Error(`Config file not found: ${customConfigPath}`);
  }
  if (!configFile) return resolveConfig();

  try {
    const jiti = createJiti(cwd, { interopDefault: true });
    let loaded = await jiti.import<unknown>(configFile, { default: true });
    if (typeof loaded === "function") loaded = await loaded();
    return resolveConfig(
      loaded && typeof loaded === "object" ? (loaded as TrelonConfig) : {},
      configFile,
    );
  } catch (err) {
    throw new Error(`Failed to load config file ${configFile}: ${(err as Error).message}`, {
      cause: err,
    });
  }
}
