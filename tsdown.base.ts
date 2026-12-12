import { defineConfig } from "tsdown";

interface PackageBuildOptions {
  entry: string[];
}

// Every package ships ESM only; output files keep plain `.js`/`.d.ts` names so
// package.json exports stay readable.
export const definePackageBuild = ({ entry }: PackageBuildOptions) =>
  defineConfig({
    entry,
    format: ["esm"],
    dts: true,
    clean: true,
    publint: true,
    outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  });
