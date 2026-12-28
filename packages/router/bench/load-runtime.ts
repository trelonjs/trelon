import type { DefineTrelon } from "./scenarios.ts";

const BUILT_RUNTIME_URL = new URL("../dist/server/index.js", import.meta.url).href;

/**
 * Benchmarks must measure the shipped build. Importing `src` through vite-node costs roughly 18%
 * throughput and changes how V8 optimizes the hot path, which made the relative numbers
 * misleading. The URL is held in a variable so TypeScript does not require `dist` to exist at
 * typecheck time.
 */
export async function loadBuiltDefineTrelon(): Promise<DefineTrelon> {
  try {
    const runtime = (await import(BUILT_RUNTIME_URL)) as { defineTrelon: DefineTrelon };
    return runtime.defineTrelon;
  } catch (error) {
    throw new Error(
      "Could not load packages/router/dist/server. Run `pnpm --filter @trelon/router... build` first.",
      { cause: error },
    );
  }
}
