/** Every HTTP method Trelon can route. The single verb table all packages derive from. */
export const HTTP_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "QUERY"] as const;

export type HttpMethodName = (typeof HTTP_METHODS)[number];

/** Methods `.any`/`.all` routes expand to when no explicit list is given. */
export const DEFAULT_HTTP_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH"] as const;

export function toPosix(path: string): string {
  return path.replaceAll("\\", "/");
}

export function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

export function normalizeBasePath(basePath?: string): string {
  if (!basePath || basePath === "/") return "";
  let base = basePath.trim();
  if (!base.startsWith("/")) base = `/${base}`;
  if (base.endsWith("/")) base = base.slice(0, -1);
  return base;
}

export function joinRoutePath(basePath: string, routePath: string): string {
  const normalizedBase = normalizeBasePath(basePath);
  const normalizedRoute = routePath.startsWith("/") ? routePath : `/${routePath}`;
  if (!normalizedBase) return normalizedRoute;
  if (normalizedRoute === "/") return normalizedBase;
  return `${normalizedBase}${normalizedRoute}`;
}

export interface ChainLayer<T = unknown> {
  readonly middlewares?: readonly T[] | undefined;
}

/**
 * Collects a route's execution chain in outer-to-inner order:
 * outer layout middlewares -> outer layout -> ... -> route middlewares -> route.
 */
export function collectRouteChain<T>(
  layouts: Readonly<Record<string, ChainLayer<T> & T>> | undefined,
  route: ChainLayer<T> & T,
  layoutIds: readonly string[],
): T[] {
  const chain: T[] = [];
  for (const layoutId of layoutIds) {
    const layout = layouts?.[layoutId];
    if (!layout) continue;
    for (const mw of layout.middlewares ?? []) {
      chain.push(mw);
    }
    chain.push(layout);
  }
  for (const mw of route.middlewares ?? []) {
    chain.push(mw);
  }
  chain.push(route);
  return chain;
}
