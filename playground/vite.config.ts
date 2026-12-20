import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { dirname, join, normalize, resolve } from "pathe";
import { defineConfig, type Plugin } from "vite";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

interface PkgSpec {
  /** Name as trelon files import it. */
  name: string;
  /** Directory to search .d.ts files from. */
  root: string;
  /** Subdirectory containing the .d.ts files. */
  dir: string;
  /** Path to the type entry point, as written in the stub package.json. */
  types: string;
}

// Workspace packages resolve straight from the repo; nested dependencies are
// resolved relative to the package that imports them.
function pkg(specifier: string, fromDir: string): string {
  // Resolve via the package's "." entry (its exports map may not expose ./package.json),
  // then walk up to the directory that actually is the package root.
  const leaf = specifier.replace(/^@[^/]+\//, "");
  let dir = normalize(dirname(createRequire(join(fromDir, "noop.js")).resolve(specifier)));
  while (dir.split("/").pop() !== leaf && dir !== dirname(dir)) dir = dirname(dir);
  return dir;
}

const ROUTER_DIR = resolve(REPO, "packages", "router");

const SPECS: PkgSpec[] = [
  ...["router", "client", "utils"].map((leaf): PkgSpec => {
    const root = resolve(REPO, "packages", leaf);
    const real = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")) as {
      types?: string;
    };
    return {
      name: `@trelon/${leaf}`,
      root,
      dir: "dist",
      types: (real.types ?? "./dist/index.d.ts").replace("./dist/", "./"),
    };
  }),
  {
    name: "hono",
    root: pkg("hono", ROUTER_DIR),
    dir: join("dist", "types"),
    types: "./index.d.ts",
  },
  {
    name: "@standard-schema/spec",
    root: pkg("@standard-schema/spec", resolve(REPO, "packages", "router")),
    dir: ".",
    types: "./dist/index.d.ts",
  },
  {
    name: "zod",
    root: pkg("zod", resolve(REPO, "playground")),
    dir: ".",
    types: "./index.d.ts",
  },
];

function collectFiles(dir: string, ext: string): string[] {
  const files: string[] = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...collectFiles(full, ext));
    else if (full.endsWith(ext)) files.push(full);
  }
  return files;
}

function collectDts(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const spec of SPECS) {
    const prefix = `node_modules/${spec.name}/`;
    out[`${prefix}package.json`] = JSON.stringify({ name: spec.name, types: spec.types });
    const dir = join(spec.root, spec.dir);
    for (const file of collectFiles(dir, ".d.ts")) {
      const virtualRel = normalize(file)
        .slice(dir.length + 1)
        .replace(/^dist\//, "");
      out[`${prefix}${virtualRel}`] = readFileSync(file, "utf-8");
    }
  }
  return out;
}

function collectRuntime(): { exports: Record<string, string>; files: Record<string, string> } {
  const exportsMap: Record<string, string> = {};
  const files: Record<string, string> = {};

  for (const leaf of ["router", "client"]) {
    const root = resolve(REPO, "packages", leaf);
    const distDir = join(root, "dist");
    const pkgName = `@trelon/${leaf}`;
    const relFiles: string[] = [];

    for (const file of collectFiles(distDir, ".js")) {
      const rel = normalize(file).slice(distDir.length + 1);
      relFiles.push(rel);
      files[`/__trelon__/${leaf}/${rel}`] = readFileSync(file, "utf-8");
    }

    const pkgJson = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")) as {
      exports?: Record<string, string | { default?: string }>;
    };
    for (const [subpath, entry] of Object.entries(pkgJson.exports ?? {})) {
      if (subpath === "./package.json") continue;
      const target = typeof entry === "string" ? entry : entry?.default;
      if (!target || !target.endsWith(".js")) continue;
      const targetRel = target.replace(/^\.\/dist\//, "");

      if (subpath.includes("*") && targetRel.includes("*")) {
        const [subPrefix = "", subSuffix = ""] = subpath.slice(2).split("*");
        const [filePrefix = "", fileSuffix = ""] = targetRel.split("*");
        for (const rel of relFiles) {
          if (!rel.startsWith(filePrefix) || !rel.endsWith(fileSuffix)) continue;
          const stem = rel.slice(filePrefix.length, rel.length - fileSuffix.length);
          exportsMap[`${pkgName}/${subPrefix}${stem}${subSuffix}`] = `/__trelon__/${leaf}/${rel}`;
        }
        continue;
      }

      const specifier = subpath === "." ? pkgName : `${pkgName}/${subpath.slice(2)}`;
      exportsMap[specifier] = `/__trelon__/${leaf}/${targetRel}`;
    }
  }

  return { exports: exportsMap, files };
}

/** Exposes collected `.d.ts` files as `virtual:trelon-dts` and workspace runtime JS as `virtual:trelon-runtime`. */
function trelonVirtualPlugin(): Plugin {
  return {
    name: "trelon-virtual",
    resolveId(id) {
      if (id === "virtual:trelon-dts" || id === "virtual:trelon-runtime") return id;
    },
    load(id) {
      if (id === "virtual:trelon-dts") return `export default ${JSON.stringify(collectDts())};`;
      if (id === "virtual:trelon-runtime")
        return `export default ${JSON.stringify(collectRuntime())};`;
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [tailwindcss(), react(), trelonVirtualPlugin()],
});
