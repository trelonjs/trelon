import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { staticMiddleware } from "srvx/static";

import { createFetchShell, type FetchApp } from "./fetch-shell.js";

export interface ClientHandlerOptions {
  basePath?: string | undefined;
  metaUrl: string;
}

const MISS = new Response(null, { status: 404 });

export function createClientHandler(app: FetchApp, options: ClientHandlerOptions) {
  const clientDir = fileURLToPath(new URL("../client", options.metaUrl));
  const indexHtmlUrl = new URL("../client/index.html", options.metaUrl);
  const serveStatic = staticMiddleware({ dir: clientDir });
  let cachedSpaHtml: string | undefined;

  return createFetchShell(app, {
    basePath: options.basePath,
    serveStatic: async (request) => {
      const response = await serveStatic(request, () => MISS);
      return response === MISS ? undefined : response;
    },
    spaHtml: () => (cachedSpaHtml ??= readFileSync(indexHtmlUrl, "utf8")),
  });
}
