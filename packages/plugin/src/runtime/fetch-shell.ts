const TRELON_BASE_PATH = Symbol.for("trelon.basePath");

export interface FetchApp {
  fetch: (request: Request) => Response | Promise<Response>;
  [key: symbol]: unknown;
}

export type StaticHandler = (
  request: Request,
) => Response | undefined | Promise<Response | undefined>;

export interface FetchShellOptions {
  basePath?: string | undefined;
  serveStatic?: StaticHandler | undefined;
  spaHtml?: string | (() => string) | undefined;
  cloneProbe?: boolean | undefined;
}

export function resolveBasePath(app: FetchApp, explicitBasePath?: string): string | undefined {
  if (explicitBasePath) return explicitBasePath;
  const appBase = app[TRELON_BASE_PATH];
  return typeof appBase === "string" && appBase ? appBase : undefined;
}

export function matchesBasePath(pathname: string, basePath: string): boolean {
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

function createSpaResponse(request: Request, spaHtml: string | (() => string)): Response {
  const html = typeof spaHtml === "function" ? spaHtml() : spaHtml;
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export function createFetchShell(
  app: FetchApp,
  options: FetchShellOptions = {},
): { fetch: (request: Request) => Promise<Response>; [key: symbol]: unknown } {
  const basePath = resolveBasePath(app, options.basePath);
  const { serveStatic, spaHtml, cloneProbe } = options;

  const fetch = async (request: Request): Promise<Response> => {
    const isRead = request.method === "GET" || request.method === "HEAD";

    if (basePath) {
      const { pathname } = new URL(request.url);
      if (matchesBasePath(pathname, basePath)) return app.fetch(request);
      if (serveStatic) {
        const staticRes = await serveStatic(request);
        if (staticRes) return staticRes;
      }
      if (spaHtml && isRead) return createSpaResponse(request, spaHtml);
      return new Response("Not Found", { status: 404 });
    }

    if (serveStatic) {
      const staticRes = await serveStatic(request);
      if (staticRes) return staticRes;
    }

    if (spaHtml && isRead) {
      const target = cloneProbe
        ? new Request(request.url, { method: request.method, headers: request.headers })
        : request;
      const res = await app.fetch(target);
      return res.status === 404 ? createSpaResponse(request, spaHtml) : res;
    }

    return app.fetch(request);
  };

  return basePath ? { fetch, [TRELON_BASE_PATH]: basePath } : { fetch };
}
