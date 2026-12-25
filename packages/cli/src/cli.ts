import { parseArgs, styleText } from "node:util";

import type { FSWatcher } from "chokidar";

import { version } from "../package.json" with { type: "json" };
import type { ExecuteGenerateResult } from "./generator.js";
import { createManifestSession } from "./session.js";

const HELP = `Usage: trelon generate [options]

Scan routes and generate the static route manifest.

Options:
  -c, --config <path>  Path to trelon.config.ts
  -w, --watch          Watch routes and regenerate on change
  -f, --fix            Auto-fix mismatched route paths and HTTP verbs
  -h, --help           Show help
  -v, --version        Show version`;

function printResult(result: ExecuteGenerateResult | null, elapsedMs: number): void {
  if (!result) return;
  const { routes, layouts } = result.scanResult;
  console.log(
    result.generateResult.manifestWritten
      ? `${styleText("green", "✔")} Manifest generated in ${styleText("cyan", `${elapsedMs}ms`)} ` +
          styleText("dim", `(${routes.length} routes, ${layouts.length} layouts)`)
      : styleText("dim", `Manifest up to date (${elapsedMs}ms)`),
  );
}

export async function runGenerate(options: {
  cwd?: string | undefined;
  config?: string | undefined;
  watch?: boolean | undefined;
  fix?: boolean | undefined;
}): Promise<FSWatcher | undefined> {
  const cwd = options.cwd ?? process.cwd();
  const watch = Boolean(options.watch);
  const fix = watch || Boolean(options.fix);
  const session = createManifestSession({
    cwd,
    configPath: options.config,
    watch,
    onError(err) {
      console.error(styleText("red", "✖ Generation failed:"));
      console.error(err instanceof Error ? err.message : String(err));
      if (!watch) process.exitCode = 1;
    },
  });

  const { paths } = await session.load();
  try {
    const startTime = Date.now();
    printResult(await session.generate({ scaffold: watch, fix }), Date.now() - startTime);
  } finally {
    if (!watch) await session.dispose();
  }
  if (!watch) return undefined;

  console.log(styleText("cyan", `\nWatching for route changes in ${paths.routesDir}...`));
  let watcher: FSWatcher | undefined;
  try {
    watcher = await session.watch({
      scaffold: true,
      fix: true,
      onChange(changedPath) {
        console.log(styleText("dim", `Change detected in ${changedPath}, regenerating...`));
      },
      onAfterRun: printResult,
    });
  } catch (err) {
    await session.dispose();
    throw err;
  }
  watcher?.on("error", (err) => {
    console.error(
      styleText("red", "Watcher error:"),
      err instanceof Error ? err.message : String(err),
    );
  });
  return watcher;
}

export async function run(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      watch: { type: "boolean", short: "w" },
      fix: { type: "boolean", short: "f" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });

  if (values.version) return console.log(version);
  if (values.help) return console.log(HELP);
  if (positionals[0] !== "generate") {
    throw new Error(`You must provide a valid command.\n\n${HELP}`);
  }

  await runGenerate({ watch: values.watch, fix: values.fix, config: values.config });
}
