import {
  createFetchShell,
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
  hasAsset: (id: string) => boolean;
  isPublicAssetURL: (id: string) => boolean;
  getAsset: (id: string) => NitroPublicAsset | null | undefined;
  getPublicAssetMeta: (id: string) => { maxAge?: number | undefined } | null | undefined;
  readAsset: (id: string) => Promise<BodyInit | null | undefined>;
}

export interface NitroEvent {
  url: URL;
  req: Request;
}

export interface NitroStandaloneAppOptions {
  basePath?: string | undefined;
  assets?: NitroPublicAssets | undefined;
  spaHtml?: string | undefined;
}

export interface NitroHandlerOptions {
  basePath?: string | undefined;
  hasSpaRenderer?: boolean | undefined;
}

export function createNitroStaticReader(assets: NitroPublicAssets): StaticHandler {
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

    const indexId = id === "/" ? "/index.html" : `${id}/index.html`;
    if (!assets.hasAsset(id) && !assets.hasAsset(indexId) && !assets.isPublicAssetURL(id)) {
      return undefined;
    }

    const assetId = assets.getAsset(id) ? id : assets.getAsset(indexId) ? indexId : undefined;
    const asset = assetId ? assets.getAsset(assetId) : undefined;
    if (!assetId || !asset) {
      return assets.isPublicAssetURL(id)
        ? new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } })
        : undefined;
    }

    const headers = new Headers();
    if (asset.type) headers.set("content-type", asset.type);
    if (asset.etag) headers.set("etag", asset.etag);
    if (asset.mtime) headers.set("last-modified", asset.mtime);
    if (asset.encoding) headers.set("content-encoding", asset.encoding);
    const meta = assets.getPublicAssetMeta(assetId);
    if (meta?.maxAge) headers.set("cache-control", `public, max-age=${meta.maxAge}, immutable`);

    if (asset.etag && request.headers.get("if-none-match") === asset.etag) {
      return new Response(null, { status: 304, headers });
    }

    const data = await assets.readAsset(assetId);
    if (data == null) return undefined;
    return new Response(request.method === "HEAD" ? null : data, { status: 200, headers });
  };
}

export function createNitroStandaloneApp(app: FetchApp, options: NitroStandaloneAppOptions = {}) {
  const hasFallback = Boolean(options.assets || options.spaHtml);
  const fetch = hasFallback
    ? createFetchShell(app, {
        basePath: options.basePath,
        serveStatic: options.assets ? createNitroStaticReader(options.assets) : undefined,
        spaHtml: options.spaHtml,
        cloneProbe: true,
      }).fetch
    : (request: Request) => app.fetch(request);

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
  const basePath = resolveBasePath(app, options.basePath);
  const hasSpaRenderer = Boolean(options.hasSpaRenderer);

  return async (event: NitroEvent): Promise<Response | undefined> => {
    if (basePath) {
      if (!matchesBasePath(event.url.pathname, basePath)) return undefined;
      return app.fetch(event.req);
    }

    const isProbe = hasSpaRenderer && (event.req.method === "GET" || event.req.method === "HEAD");
    // Clone GET/HEAD probes as plain Web Requests so Node hosts (e.g. Express via srvx) do not flush a 404 onto Nitro's live socket before SPA fallback.
    const request = isProbe
      ? new Request(event.req.url, { method: event.req.method, headers: event.req.headers })
      : event.req;
    const response = await app.fetch(request);
    return isProbe && response.status === 404 ? undefined : response;
  };
}
