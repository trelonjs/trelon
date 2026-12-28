import {
  cloneReadProbe,
  createFetchShell,
  isReadRequest,
  matchesBasePath,
  resolveBasePath,
  type FetchApp,
  type StaticHandler,
} from "./fetch-shell.js";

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

export interface NitroEvent {
  url: URL;
  req: Request;
}

export interface NitroStandaloneAppOptions {
  assets?: NitroPublicAssets | undefined;
  assetLookup?: NitroPublicAssetLookup | undefined;
  assetCache?: readonly NitroAssetCacheRule[] | undefined;
  spaHtml?: string | undefined;
}

export interface NitroHandlerOptions {
  hasSpaRenderer?: boolean | undefined;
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

export function createNitroStaticReader(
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
  let serveStatic: StaticHandler | undefined;
  if (assets && assetLookup && assets.readAsset) {
    serveStatic = createNitroStaticReader(assets, assetLookup, assetCache);
  }

  if (!serveStatic && !spaHtml) return (request) => app.fetch(request);

  return createFetchShell(app, { serveStatic, spaHtml, cloneProbe: true }).fetch;
}

export function createNitroStandaloneApp(app: FetchApp, options: NitroStandaloneAppOptions = {}) {
  const fetch = resolveStandaloneFetch(app, options);

  return {
    createNitroApp: () => ({
      fetch,
      captureError: (error: unknown) => console.error(error),
      hooks: undefined,
    }),
    initNitroPlugins: <T>(nitroApp: T): T => nitroApp,
  };
}

export function createNitroHandler(app: FetchApp, options: NitroHandlerOptions = {}) {
  const basePath = resolveBasePath(app);
  const hasSpaRenderer = Boolean(options.hasSpaRenderer);

  return async (event: NitroEvent): Promise<Response | undefined> => {
    if (basePath) {
      if (!matchesBasePath(event.url.pathname, basePath)) return undefined;
      return app.fetch(event.req);
    }

    const isProbe = hasSpaRenderer && isReadRequest(event.req.method);
    // Clone GET/HEAD probes as plain Web Requests so Node hosts (e.g. Express via srvx) do not flush a 404 onto Nitro's live socket before SPA fallback.
    const request = isProbe ? cloneReadProbe(event.req) : event.req;
    const response = await app.fetch(request);
    return isProbe && response.status === 404 ? undefined : response;
  };
}
