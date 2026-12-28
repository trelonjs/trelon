export const TRELON_BASE_PATH = Symbol.for("trelon.basePath");
export const TRELON_FETCH_SHELL = Symbol.for("trelon.fetchShell");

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

export function normalizeBasePath(basePath?: string): string {
  if (!basePath) return "";
  const trimmed = basePath.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function resolveBasePath(app: unknown, explicitBasePath?: string): string | undefined {
  const normalizedExplicit = normalizeBasePath(explicitBasePath);
  if (normalizedExplicit) return normalizedExplicit;
  if (app && typeof app === "object" && TRELON_BASE_PATH in app) {
    const appBase = (app as Record<symbol, unknown>)[TRELON_BASE_PATH];
    if (typeof appBase === "string") return normalizeBasePath(appBase) || undefined;
  }
  return undefined;
}

export function matchesBasePath(pathname: string, basePath: string): boolean {
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

export function isReadRequest(method: string | undefined): method is "GET" | "HEAD" {
  return method === "GET" || method === "HEAD";
}

export function cloneReadProbe(request: Request): Request {
  return new Request(request.url, { method: request.method, headers: request.headers });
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
    const isRead = isReadRequest(request.method);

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
      const target = cloneProbe ? cloneReadProbe(request) : request;
      const res = await app.fetch(target);
      return res.status === 404 ? createSpaResponse(request, spaHtml) : res;
    }

    return app.fetch(request);
  };

  return basePath
    ? { fetch, [TRELON_BASE_PATH]: basePath, [TRELON_FETCH_SHELL]: true }
    : { fetch, [TRELON_FETCH_SHELL]: true };
}
