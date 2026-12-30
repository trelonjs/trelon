import type { FetchApp } from "./nitro.js";

type StandaloneFetch = (request: Request) => Response | Promise<Response>;

/** Shared Nitro app shape for standalone runtimes; kept in its own module so API-only builds shake out the static reader. */
export function createStandaloneApp(fetch: StandaloneFetch) {
  return {
    createNitroApp: () => ({
      fetch,
      captureError: (error: unknown) => console.error(error),
      hooks: undefined,
    }),
    initNitroPlugins: <T>(nitroApp: T): T => nitroApp,
  };
}

export function createNitroStandaloneApp(app: FetchApp) {
  return createStandaloneApp((request) => app.fetch(request));
}
