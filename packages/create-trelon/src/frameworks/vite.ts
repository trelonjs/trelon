import type { ResolvedScaffold } from "../core/types.js";
import { patchViteConfig } from "./config-patch.js";
import type { ConfigPatch } from "./types.js";

const VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
];

/** Packages every UI project adds on top of what its framework generator installs. */
export const UI_TRELON_DEPENDENCIES = ["@trelon/router", "@trelon/runtime", "@trelon/client"];
export const UI_TRELON_DEV_DEPENDENCIES = ["@trelon/cli", "@trelon/plugin"];

function manualViteStep(
  trelonOptions: Record<string, unknown> | undefined,
  nitro: boolean,
): string {
  const args = trelonOptions ? JSON.stringify(trelonOptions) : "";
  const lines = [
    `import { trelon } from "@trelon/plugin/vite";`,
    ...(nitro ? [`import { nitro } from "nitro/vite";`] : []),
    `plugins: [trelon(${args}), /* ...your plugins */${nitro ? " nitro()" : ""}]`,
  ];
  return `Add Trelon to your Vite config:\n${lines.map((line) => `  ${line}`).join("\n")}`;
}

/** Adds `trelon()` first and `nitro()` last (unless the framework deploys itself) to the generated Vite config. */
export function viteConfigPatch(
  scaffold: ResolvedScaffold,
  trelonOptions?: Record<string, unknown>,
): ConfigPatch {
  const nitro = scaffold.preset !== undefined;
  return {
    candidates: VITE_CONFIG_FILES,
    patch: (source) => patchViteConfig(source, { trelonOptions, nitro }),
    manualStep: manualViteStep(trelonOptions, nitro),
  };
}
