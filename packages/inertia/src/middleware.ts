import { middleware, ValidationError } from "@trelon/router";
import type { MiddlewareArgs, MiddlewareDefinition } from "@trelon/router";
import { redirect } from "@trelon/router/reply";
import type { Context as HonoContext } from "hono";
import { routePath } from "hono/route";

import { clearFlashSetCookie, createFlashSetCookie, readFlashCookie } from "./flash.js";
import { stringifyPage } from "./json.js";
import { location, resolveProps } from "./props.js";
import type {
  FlashResponse,
  InertiaMountedServices,
  InertiaPageObject,
  InertiaRenderOptions,
  InertiaRenderPayload,
  InertiaResponse,
  RegisteredPageName,
  UnwrapInertiaProps,
} from "./types.js";

const INERTIA_PAYLOAD_KEY = Symbol.for("trelon.inertia.payload");
const INERTIA_FLASH_KEY = Symbol.for("trelon.inertia.flash");
export const INERTIA_RUNTIME_KEY = "trelon.inertia.runtime";
const INERTIA_STATE_KEY = "trelon.inertia.state";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const REDIRECT_303_METHODS = new Set(["PUT", "PATCH", "DELETE", "QUERY"]);

type Props = Record<string, unknown>;
export type InertiaEnv = {
  Variables: {
    [INERTIA_RUNTIME_KEY]?: InertiaRuntimeAdapter;
    [INERTIA_STATE_KEY]?: Props;
  };
};

function contextOf(ctx: MiddlewareArgs["ctx"]) {
  return (ctx as { context: HonoContext<InertiaEnv> }).context;
}

interface PendingResponse extends Response {
  [INERTIA_PAYLOAD_KEY]?: InertiaRenderPayload;
  [INERTIA_FLASH_KEY]?: Props;
}

export interface InertiaRuntimeAdapter {
  readonly basePath: string;
  readonly version: () => string | null;
  readonly renderHtml: (page: InertiaPageObject) => Promise<string>;
}

export interface InertiaMiddlewareOptions {
  /** Override asset version string (defaults to the runtime plugin's manifest hash). */
  readonly version?: string | (() => string | null | undefined) | undefined;
  /** HMAC signing secret for flash/validation-error cookies. Defaults to `INERTIA_SECRET` or a random per-process key. */
  readonly secret?: string | undefined;
  /** Encrypt history state on the client by default. */
  readonly encryptHistory?: boolean | undefined;
  /** Force `Secure` attribute on flash cookies (defaults to `true` on HTTPS requests). */
  readonly secureCookie?: boolean | undefined;
  /** Custom formatter converting Standard Schema validation issues to Inertia `errors`. */
  readonly formatValidationError?:
    | ((issues: ValidationError["issues"]) => Record<string, unknown>)
    | undefined;
  /** Runtime adapter override (normally injected automatically by `defineInertiaPlugin`). */
  readonly runtime?: InertiaRuntimeAdapter | undefined;
}

function defaultFormatValidationError(issues: ValidationError["issues"]): Record<string, string> {
  const errors: Record<string, string> = Object.create(null);
  for (const issue of issues) {
    const key =
      issue.path && issue.path.length > 0
        ? issue.path
            .map((segment) => (typeof segment === "object" ? String(segment.key) : String(segment)))
            .join(".")
        : "_";
    if (!(key in errors)) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

function redirectBack(url: URL, referer: string | null): string {
  const target = referer && URL.parse(referer, url);
  if (!target || target.origin !== url.origin || target.pathname.startsWith("//")) return "/";
  return `${target.pathname}${target.search}${target.hash}`;
}

function appendVary(headers: Headers, value: string): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("vary", value);
    return;
  }
  const parts = existing.split(",").map((part) => part.trim().toLowerCase());
  if (!parts.includes(value.toLowerCase())) {
    headers.append("vary", value);
  }
}

export function render<
  TComponent extends RegisteredPageName,
  TProps extends Record<string, unknown> = {},
>(
  component: TComponent,
  props: TProps = {} as TProps,
  options: InertiaRenderOptions = {},
): InertiaResponse<TComponent, TProps> {
  const response: PendingResponse = new Response(
    "[trelon/inertia] Missing inertia() middleware on this route. Mount inertia() on an ancestor layout.",
    { status: 500 },
  );
  response[INERTIA_PAYLOAD_KEY] = {
    component,
    props,
    options,
  };
  return response as InertiaResponse<TComponent, TProps>;
}

/**
 * Attaches typed one-time flash data to any `Response` (`redirect()`, `render()`, etc.).
 * `definePage()` infers `props.$flash` automatically across all route returns in `AppManifest`.
 */
export function flash<TRes extends Response, TFlash extends Record<string, unknown>>(
  response: TRes,
  data: TFlash,
): FlashResponse<TFlash, TRes> {
  const target: PendingResponse = response;
  const existing = target[INERTIA_FLASH_KEY];
  target[INERTIA_FLASH_KEY] = existing ? { ...existing, ...data } : { ...data };
  return response as FlashResponse<TFlash, TRes>;
}

function finalizeResponse(
  res: PendingResponse,
  status: number,
  vary: boolean,
  cookie?: string,
): Response {
  if (res.status === status && !vary && !cookie) return res;

  function update(headers: Headers) {
    if (vary) appendVary(headers, "X-Inertia");
    if (cookie) headers.append("set-cookie", cookie);
  }

  if (status === res.status) {
    try {
      update(res.headers);
      return res;
    } catch (error) {
      // Native redirects can have immutable headers.
      if (!(error instanceof TypeError)) throw error;
    }
  }

  const response = new Response(res.body, {
    status,
    headers: res.headers,
    statusText: status === res.status ? res.statusText : "",
  });
  update(response.headers);
  for (const key of ["_data", "_status", "_format", INERTIA_FLASH_KEY]) {
    if (key in res) Reflect.set(response, key, Reflect.get(res, key));
  }
  return response;
}

export function inertia(
  options: InertiaMiddlewareOptions = {},
): MiddlewareDefinition<InertiaMountedServices> {
  const secret = options.secret ?? process.env.INERTIA_SECRET ?? globalThis.crypto.randomUUID();
  const formatError = options.formatValidationError ?? defaultFormatValidationError;

  return middleware(async ({ req, ctx }, next) => {
    const context = contextOf(ctx);
    const runtime = options.runtime ?? context.get(INERTIA_RUNTIME_KEY);
    const { headers, method } = req.raw;
    const isInertia = headers.get("x-inertia") === "true";
    const isPageVisit = method === "GET" || method === "HEAD";
    const version =
      (typeof options.version === "function" ? options.version() : options.version) ??
      runtime?.version() ??
      "";

    if (isInertia && method === "GET" && (headers.get("x-inertia-version") ?? "") !== version) {
      const response = location(req.url);
      response.headers.set("x-inertia-version", version);
      return response;
    }

    const shared: Props = Object.create(null);
    context.set(INERTIA_STATE_KEY, shared);
    const url = new URL(req.url);
    const secure = options.secureCookie ?? url.protocol === "https:";

    let res: PendingResponse;
    let cookie: string | undefined;
    try {
      res = (await next()) as unknown as PendingResponse;
    } catch (error) {
      if (error instanceof ValidationError && isInertia) {
        const bag = headers.get("x-inertia-error-bag")?.trim();
        const incoming = await readFlashCookie(headers, secret);
        cookie = await createFlashSetCookie(
          { errors: formatError(error.issues), flash: incoming?.flash },
          secret,
          secure,
          bag,
        );
        res = redirect(redirectBack(url, headers.get("referer")), { status: 303 });
      } else {
        if (!(error instanceof Response)) throw error;
        res = error;
      }
    }

    const payload = res[INERTIA_PAYLOAD_KEY];
    const data = res[INERTIA_FLASH_KEY];
    if (!payload) {
      const target = REDIRECT_STATUSES.has(res.status) ? res.headers.get("location") : null;
      const external = res.status === 409 ? res.headers.get("x-inertia-location") : null;
      const hasRedirect = target !== null || external !== null;
      const hasFlash = hasRedirect && data && Object.keys(data).length > 0;
      const clearErrors = !isPageVisit && (hasRedirect || res.ok);

      if (!cookie && (hasFlash || clearErrors)) {
        const incoming = await readFlashCookie(headers, secret);
        if (hasFlash || incoming?.errors) {
          const flash = hasFlash ? { ...incoming?.flash, ...data } : incoming?.flash;
          cookie = flash
            ? await createFlashSetCookie(
                { errors: clearErrors ? undefined : incoming?.errors, flash },
                secret,
                secure,
              )
            : clearFlashSetCookie(secure);
        }
      }

      if (external !== null && !isInertia) {
        const redirectHeaders = new Headers(res.headers);
        redirectHeaders.delete("x-inertia-location");
        if (cookie) redirectHeaders.append("set-cookie", cookie);
        return redirect(external, {
          headers: redirectHeaders,
          status: isPageVisit ? 302 : 303,
        });
      }
      if (isInertia && target?.includes("#") && headers.get("purpose") !== "prefetch") {
        const redirectHeaders = new Headers(res.headers);
        redirectHeaders.delete("location");
        redirectHeaders.delete("x-inertia");
        redirectHeaders.delete("content-length");
        redirectHeaders.set("x-inertia-redirect", target);
        return finalizeResponse(
          new Response(null, { status: 409, headers: redirectHeaders }),
          409,
          true,
          cookie,
        );
      }
      const promote = isInertia && res.status === 302 && REDIRECT_303_METHODS.has(method);
      return finalizeResponse(res, promote ? 303 : res.status, isInertia, cookie);
    }

    const { component, props, options: pageOptions } = payload;
    const incoming = await readFlashCookie(headers, secret);
    const page: InertiaPageObject = {
      component,
      props: {},
      url: url.pathname + url.search,
      version,
    };
    const flash = data ? { ...incoming?.flash, ...data } : incoming?.flash;
    if (flash && Object.keys(flash).length) page.flash = flash;
    if (pageOptions.clearHistory) page.clearHistory = true;
    if (pageOptions.encryptHistory ?? options.encryptHistory) page.encryptHistory = true;
    if (pageOptions.preserveFragment) page.preserveFragment = true;

    const pending = resolveProps(page, headers, shared, props);
    if (pending) await pending;
    page.props.errors = (isPageVisit ? incoming?.errors : undefined) ?? page.props.errors ?? {};
    const path = routePath(context);
    const base = runtime?.basePath;
    page.props.$page ??=
      base && (path === base || path.startsWith(`${base}/`))
        ? path.slice(base.length) || "/"
        : path;

    const responseHeaders = new Headers(res.headers);
    appendVary(responseHeaders, "X-Inertia");
    if (incoming) responseHeaders.append("set-cookie", clearFlashSetCookie(secure));
    const status = pageOptions.status ?? 200;
    if (isInertia) {
      responseHeaders.set("x-inertia", "true");
      responseHeaders.set("content-type", "application/json; charset=utf-8");
      return new Response(stringifyPage(page), { status, headers: responseHeaders });
    }

    if (!runtime) {
      throw new Error(
        "[trelon/inertia] Missing Inertia runtime adapter. Mount defineInertiaPlugin() or pass runtime to inertia().",
      );
    }
    responseHeaders.set("content-type", "text/html; charset=utf-8");
    return new Response(await runtime.renderHtml(page), { status, headers: responseHeaders });
  }) as unknown as MiddlewareDefinition<InertiaMountedServices>;
}

type SharedState<T> = { readonly __inertiaShared: UnwrapInertiaProps<T> };

export function share<T extends Props>(
  fn: (args: MiddlewareArgs) => T | Promise<T>,
): MiddlewareDefinition<{}, SharedState<T>> {
  return middleware(async (args, next) => {
    const shared = contextOf(args.ctx).get(INERTIA_STATE_KEY);
    if (!shared) {
      throw new Error(
        "[trelon/inertia] Missing inertia() middleware in share(). Mount inertia() on an ancestor layout first.",
      );
    }
    Object.assign(shared, await fn(args));
    return next();
  }) as unknown as MiddlewareDefinition<{}, SharedState<T>>;
}
