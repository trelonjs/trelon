export { FastResponse, serve } from "srvx";

export type FetchHandler = (request: Request) => Response | Promise<Response>;

export interface TrelonEntryOptions {
  app: { fetch: FetchHandler };
  basePath?: string | undefined;
  serveStatic?:
    | ((request: Request) => Response | undefined | Promise<Response | undefined>)
    | undefined;
  ssr?: { fetch: FetchHandler } | FetchHandler | undefined;
  spaHtml?: (() => string | Promise<string>) | undefined;
}

export const TRELON_BASE_PATH = Symbol.for("trelon.basePath");

export const matchesBasePath = (pathname: string, basePath: string): boolean =>
  pathname === basePath || pathname.startsWith(`${basePath}/`);

/**
 * Composes a Trelon app with optional static assets, SSR service, and SPA HTML fallback
 * using pure Web Fetch APIs so standalone builds need no h3/rou3 or Node-only glue.
 */
export function createTrelonEntry(options: TrelonEntryOptions): { fetch: FetchHandler } {
  const { app, serveStatic, ssr, spaHtml } = options;
  const appBasePath = (app as Record<symbol, unknown>)[TRELON_BASE_PATH];
  const basePath = options.basePath || (typeof appBasePath === "string" ? appBasePath : undefined);
  const ssrFetch =
    ssr === undefined
      ? undefined
      : typeof ssr === "function"
        ? ssr
        : (request: Request) => ssr.fetch(request);
  const hasFallback = Boolean(serveStatic || ssrFetch || spaHtml);

  const runFallback = async (request: Request, miss?: Response): Promise<Response> => {
    if (serveStatic) {
      const staticRes = await serveStatic(request);
      if (staticRes) return staticRes;
    }
    if (ssrFetch) return ssrFetch(request);
    if (spaHtml && (request.method === "GET" || request.method === "HEAD")) {
      const html = await spaHtml();
      return new Response(request.method === "HEAD" ? null : html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return miss ?? new Response("Not Found", { status: 404 });
  };

  if (!hasFallback) return { fetch: (request) => app.fetch(request) };

  if (basePath) {
    return {
      fetch: (request) =>
        matchesBasePath(new URL(request.url).pathname, basePath)
          ? app.fetch(request)
          : runFallback(request),
    };
  }

  return {
    fetch: async (request) => {
      const response = await app.fetch(request);
      return response.status === 404 ? runFallback(request, response) : response;
    },
  };
}
