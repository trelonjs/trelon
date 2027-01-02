import { createStandaloneApp } from "./direct.js";

const TRELON_BASE_PATH = Symbol.for("trelon.basePath");
const TRELON_VITE_ASSETS = Symbol.for("trelon.viteAssets");

export interface FetchApp {
  fetch: (request: Request) => Response | Promise<Response>;
  [key: symbol]: unknown;
}

type StaticHandler = (request: Request) => Response | undefined | Promise<Response | undefined>;

export interface NitroPublicAsset {
  type?: string | undefined;
  etag?: string | undefined;
  mtime?: string | undefined;
  encoding?: string | undefined;
}

export interface NitroPublicAssets {
  isPublicAssetBaseURL: (id: string) => boolean;
  readAsset?: (id: string, opts?: { encoding?: string }) => Promise<BodyInit | null | undefined>;
}

export interface NitroPublicAssetLookup {
  hasAsset: (id: string) => boolean;
  resolveAsset: (
    id: string,
    encodings: readonly string[],
  ) => { id: string; asset: NitroPublicAsset } | undefined;
}

export interface NitroAssetCacheRule {
  base: string;
  maxAge: number;
}

export interface NitroStandaloneAppOptions {
  assets?: NitroPublicAssets | undefined;
  assetLookup?: NitroPublicAssetLookup | undefined;
  assetCache?: readonly NitroAssetCacheRule[] | undefined;
  spaHtml?: string | undefined;
  htmlTemplate?: string | undefined;
  viteManifest?: Record<string, unknown> | undefined;
  assetBase?: string | undefined;
}

function normalizeBasePath(basePath?: string): string {
  if (!basePath) return "";
  const trimmed = basePath.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function resolveBasePath(app: unknown): string | undefined {
  if (app && typeof app === "object" && TRELON_BASE_PATH in app) {
    const appBase = (app as Record<symbol, unknown>)[TRELON_BASE_PATH];
    if (typeof appBase === "string") return normalizeBasePath(appBase) || undefined;
  }
  return undefined;
}

function matchesBasePath(pathname: string, basePath: string): boolean {
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

function isReadRequest(method: string | undefined): boolean {
  return method === "GET" || method === "HEAD";
}

function createSpaResponse(request: Request, spaHtml: string): Response {
  return new Response(request.method === "HEAD" ? null : spaHtml, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

interface FetchShellOptions {
  serveStatic?: StaticHandler | undefined;
  spaHtml?: string | undefined;
}

function createFetchShell(
  app: FetchApp,
  { serveStatic, spaHtml }: FetchShellOptions,
): { fetch: (request: Request) => Promise<Response> } {
  const basePath = resolveBasePath(app);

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
      // Probe with a plain Web Request so Node hosts do not flush a 404 onto the live socket before the SPA fallback.
      const probe = new Request(request.url, { method: request.method, headers: request.headers });
      const res = await app.fetch(probe);
      return res.status === 404 ? createSpaResponse(request, spaHtml) : res;
    }

    return app.fetch(request);
  };

  return { fetch };
}

function resolveCacheControl(
  id: string,
  rules: readonly NitroAssetCacheRule[] | undefined,
): string | undefined {
  if (!rules?.length) return undefined;
  for (const rule of rules) {
    if (id.startsWith(rule.base)) return `public, max-age=${rule.maxAge}, immutable`;
  }
  return undefined;
}

function createNitroStaticReader(
  assets: NitroPublicAssets,
  assetLookup: NitroPublicAssetLookup,
  assetCache?: readonly NitroAssetCacheRule[],
): StaticHandler {
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return undefined;

    let id = new URL(request.url).pathname;
    if (id.length > 1 && id.endsWith("/")) id = id.slice(0, -1);
    if (id.includes("%")) {
      try {
        id = decodeURIComponent(id);
      } catch {
        return new Response("Bad Request", { status: 400 });
      }
    }

    const isBaseUrl = assets.isPublicAssetBaseURL(id);
    if (!assetLookup.hasAsset(id) && !isBaseUrl) return undefined;

    const served = assetLookup.resolveAsset(id, [""]);
    if (!served) {
      return isBaseUrl
        ? new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } })
        : undefined;
    }

    const { id: assetId, asset } = served;
    const headers = new Headers();
    if (asset.type) headers.set("content-type", asset.type);
    if (asset.etag) headers.set("etag", asset.etag);
    if (asset.mtime) headers.set("last-modified", asset.mtime);
    if (asset.encoding) headers.set("content-encoding", asset.encoding);
    const cacheControl = resolveCacheControl(id, assetCache);
    if (cacheControl) headers.set("cache-control", cacheControl);

    if (asset.etag && request.headers.get("if-none-match") === asset.etag) {
      return new Response(null, { status: 304, headers });
    }

    const data = await assets.readAsset?.(
      assetId,
      asset.encoding ? { encoding: asset.encoding } : undefined,
    );
    if (data == null) return undefined;
    return new Response(request.method === "HEAD" ? null : data, { status: 200, headers });
  };
}

function resolveStandaloneFetch(
  app: FetchApp,
  options: NitroStandaloneAppOptions,
): (request: Request) => Response | Promise<Response> {
  const { assets, assetLookup, assetCache, spaHtml } = options;
  const serveStatic =
    assets && assetLookup && assets.readAsset
      ? createNitroStaticReader(assets, assetLookup, assetCache)
      : undefined;

  if (!serveStatic && !spaHtml) return (request) => app.fetch(request);

  return createFetchShell(app, { serveStatic, spaHtml }).fetch;
}

export function createNitroStandaloneApp(app: FetchApp, options: NitroStandaloneAppOptions = {}) {
  if (options.htmlTemplate !== undefined || options.viteManifest !== undefined) {
    app[TRELON_VITE_ASSETS] = {
      template: options.htmlTemplate,
      manifest: options.viteManifest,
      base: options.assetBase,
    };
  }
  return createStandaloneApp(resolveStandaloneFetch(app, options));
}
