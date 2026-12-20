import type { Context } from "hono";
import { routePath } from "hono/route";

import type { TrelonHeaders, TrelonRequest } from "../types.js";
import { readQuery, type ParsedQuery } from "./query.js";

const EMPTY_PARAMS: Record<string, string> = Object.freeze({});
const EMPTY_SPLAT_PARAMS: Record<string, string> = Object.freeze({ _splat: "" });
const EMPTY_QUERY: ParsedQuery = Object.freeze({});
const RAW_FACETS: unique symbol = Symbol("trelon.rawFacets");

export interface CompiledMount {
  readonly prefix: string;
  readonly hasParams: boolean;
}

export function compileMountPath(mountPath: string): CompiledMount | null {
  const starIdx = mountPath.indexOf("*");
  if (starIdx === -1) return null;
  const prefix = mountPath.slice(0, starIdx);
  return { prefix, hasParams: prefix.includes(":") };
}

/** Internal unexposed raw facets used as the input to every `validateSchemas` step. */
export interface RawRequestFacets {
  readonly params: Record<string, string>;
  readonly query: ParsedQuery;
  body: unknown;
}

class RawFacetsView implements RawRequestFacets {
  readonly _req: TrelonRequestImpl;

  constructor(req: TrelonRequestImpl) {
    this._req = req;
  }

  get params(): Record<string, string> {
    return this._req._rawParams;
  }

  get query(): ParsedQuery {
    return (this._req._rawQuery ??= readQuery(this._req._c!));
  }

  get body(): unknown {
    return this._req._rawBody;
  }

  set body(val: unknown) {
    this._req._rawBody = val;
  }
}

/**
 * The one request type. A root instance wraps the Hono context; a middleware view
 * names a base instance and overlays its own `_splat` param, delegating every
 * other facet to the base so validation coercion still propagates.
 */
class TrelonRequestImpl implements TrelonRequest {
  readonly _base: TrelonRequestImpl | undefined;
  readonly _c: Context | undefined;
  readonly _rawParams: Record<string, string>;
  _rawQuery: ParsedQuery | undefined = undefined;
  _rawBody: unknown = undefined;
  _rawFacets: RawRequestFacets | undefined = undefined;
  _params: Record<string, string>;
  _query: ParsedQuery = EMPTY_QUERY;
  _body: unknown = undefined;
  _headers: TrelonHeaders | undefined = undefined;
  readonly _splat: string | undefined;
  _paramsViewSource: Record<string, string> | undefined = undefined;
  _paramsView: Record<string, string> | undefined = undefined;

  constructor(
    c: Context | undefined,
    rawParams: Record<string, string>,
    splat: string | undefined,
    base?: TrelonRequestImpl | undefined,
  ) {
    this._base = base;
    this._c = c;
    this._rawParams = rawParams;
    this._params = rawParams;
    this._splat = splat;
  }

  get [RAW_FACETS](): RawRequestFacets | undefined {
    return this._base ? this._base[RAW_FACETS] : (this._rawFacets ??= new RawFacetsView(this));
  }

  get raw(): Request {
    return this._base ? this._base.raw : this._c!.req.raw;
  }

  get method(): string {
    return this._base ? this._base.method : this._c!.req.method;
  }

  get url(): string {
    return this._base ? this._base.url : this._c!.req.url;
  }

  get path(): string {
    return this._base ? this._base.path : this._c!.req.path;
  }

  get headers(): TrelonHeaders {
    return this._base
      ? this._base.headers
      : (this._headers ??= this._c!.req.raw.headers as unknown as TrelonHeaders);
  }

  get query(): ParsedQuery {
    return this._base ? this._base.query : this._query;
  }

  set query(val: ParsedQuery) {
    if (this._base) {
      this._base.query = val;
    } else {
      this._query = val;
    }
  }

  get body(): unknown {
    return this._base ? this._base.body : this._body;
  }

  set body(val: unknown) {
    if (this._base) {
      this._base.body = val;
    } else {
      this._body = val;
    }
  }

  get params(): Record<string, string> {
    if (this._base) {
      const baseParams = this._base.params;
      if (baseParams === EMPTY_PARAMS && this._splat === "") return EMPTY_SPLAT_PARAMS;
      if (this._paramsViewSource !== baseParams) {
        this._paramsViewSource = baseParams;
        this._paramsView = { ...baseParams, _splat: this._splat! };
      }
      return this._paramsView!;
    }
    if (this._splat === undefined) return this._params;
    if (this._paramsViewSource !== this._params) {
      this._paramsViewSource = this._params;
      this._paramsView = { ...this._params, _splat: this._splat };
    }
    return this._paramsView!;
  }

  set params(value: Record<string, string>) {
    if (this._base) {
      this._base.params = value;
      return;
    }
    // `_splat` is a per-view overlay, so it must never persist in the shared facet.
    this._params = stripSplat(value);
  }
}

export function getRawRequestFacets(req: TrelonRequest): RawRequestFacets {
  const facets = (req as { [RAW_FACETS]?: RawRequestFacets })[RAW_FACETS];
  if (facets) return facets;
  // Fallback for hand-rolled mock requests in unit tests.
  return {
    get params() {
      return req.params;
    },
    get query() {
      return req.query;
    },
    get body() {
      return req.body;
    },
    set body(val: unknown) {
      req.body = val;
    },
  };
}

export function isStaticRoutePath(path: string | undefined): boolean {
  return Boolean(path && !path.includes(":") && !path.includes("*") && !path.includes("?"));
}

function resolveRoutePath(c: Context, targetPath: string | undefined): string | undefined {
  if (targetPath !== undefined) return targetPath;
  try {
    return routePath(c);
  } catch {
    return undefined;
  }
}

/** Extracts the splat remainder of `currentPath` relative to a mount path, resolving `:params`. */
function resolveCompiledSplat(
  currentPath: string,
  mount: CompiledMount,
  getParams: () => Record<string, string>,
): string {
  let prefix = mount.prefix;
  if (mount.hasParams) {
    for (const [key, val] of Object.entries(getParams())) {
      prefix = prefix.replace(`:${key}`, val);
    }
  }
  return currentPath.startsWith(prefix) ? currentPath.slice(prefix.length) : "";
}

function resolveSplat(
  currentPath: string,
  mountPath: string,
  params: Record<string, string>,
): string | undefined {
  const compiled = compileMountPath(mountPath);
  if (!compiled) return undefined;
  return resolveCompiledSplat(currentPath, compiled, () => params);
}

function stripSplat(params: Record<string, string>): Record<string, string> {
  const next = { ...params };
  delete next._splat;
  return next;
}

function resolveInitialParams(c: Context, targetPath: string | undefined): Record<string, string> {
  if (isStaticRoutePath(targetPath)) {
    return EMPTY_PARAMS;
  }
  try {
    const raw = c.req.param();
    // Hono owns the wire-level params. `_splat` is always a Trelon view overlay.
    return "_splat" in raw ? stripSplat(raw) : raw;
  } catch {
    return {};
  }
}

export function createTrelonRequest(
  c: Context,
  targetPath?: string,
  isStatic?: boolean,
  hasSplat?: boolean,
): TrelonRequest {
  if (isStatic) {
    return new TrelonRequestImpl(c, EMPTY_PARAMS, undefined);
  }
  if (hasSplat === false) {
    // Parse all route params once via Hono's native `c.req.param()`.
    return new TrelonRequestImpl(c, c.req.param(), undefined);
  }
  const rawParams = resolveInitialParams(c, targetPath);
  let splat: string | undefined;
  if (targetPath === undefined || targetPath.includes("*")) {
    const routePath = resolveRoutePath(c, targetPath);
    if (routePath) {
      splat = resolveSplat(c.req.path, routePath, rawParams);
    }
  }
  return new TrelonRequestImpl(c, rawParams, splat);
}

/**
 * Creates a request view for a single middleware layer. It shares params, query and body with the
 * route request so validation coercion still propagates, but exposes `_splat` relative to the
 * middleware's own mount path. Non-wildcard mounts expose `""`, matching the middleware type
 * contract, without leaking `_splat` into the terminal route handler.
 */
export function createMiddlewareRequest(
  req: TrelonRequest,
  mount: CompiledMount | string | null,
): TrelonRequest {
  const base = req as TrelonRequestImpl;
  const view = (splat: string) => new TrelonRequestImpl(undefined, EMPTY_PARAMS, splat, base);
  if (mount === null) return view("");
  if (typeof mount === "string") {
    return view(resolveSplat(req.path, mount, req.params) ?? "");
  }
  return view(resolveCompiledSplat(req.path, mount, () => req.params));
}
