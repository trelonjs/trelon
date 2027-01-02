import type {
  InertiaAlwaysProp,
  InertiaDeferredProp,
  InertiaMergeProp,
  InertiaOnceProp,
  InertiaOptionalProp,
  InertiaPageObject,
  InertiaPropWrapper,
  InertiaScrollProp,
  PropResolver,
  ScrollPropMeta,
} from "./types.js";

const INERTIA_PROP_TAGS = new Set(["optional", "defer", "always", "once", "merge", "scroll"]);

function isInertiaPropWrapper(value: unknown): value is InertiaPropWrapper {
  return (
    typeof value === "object" &&
    value !== null &&
    "__inertiaProp" in value &&
    typeof value.__inertiaProp === "string" &&
    INERTIA_PROP_TAGS.has(value.__inertiaProp)
  );
}

/** Excluded on initial visits and evaluated when selected by a partial reload. */
export function optional<T>(resolve: PropResolver<T>): InertiaOptionalProp<T> {
  return { __inertiaProp: "optional", resolve };
}

/** Excluded on initial visits and advertised in `deferredProps` for automatic client follow-up. */
export function defer<T>(resolve: PropResolver<T>, group = "default"): InertiaDeferredProp<T> {
  return { __inertiaProp: "defer", resolve, group };
}

/** Always included in responses, even during partial reloads. */
export function always<T>(value: T): InertiaAlwaysProp<T> {
  return { __inertiaProp: "always", value };
}

export interface OnceOptions {
  /** Custom key advertised in `onceProps` (defaults to the prop name). */
  readonly as?: string | undefined;
  /** Expiration timestamp as epoch milliseconds or a `Date`. */
  readonly until?: number | Date | null | undefined;
}

/** Cached client-side across subsequent visits until expired or explicitly reset. */
export function once<T>(resolve: PropResolver<T>, options?: OnceOptions): InertiaOnceProp<T> {
  const expiresAt =
    options?.until instanceof Date ? options.until.getTime() : (options?.until ?? null);

  return {
    __inertiaProp: "once",
    resolve,
    key: options?.as,
    expiresAt,
  };
}

export interface MergeOptions {
  readonly deep?: boolean | undefined;
  readonly prepend?: boolean | undefined;
  readonly matchOn?: string | readonly string[] | undefined;
}

function normalizeMatchOn(
  matchOn: string | readonly string[] | undefined,
): readonly string[] | undefined {
  if (!matchOn) return undefined;
  return typeof matchOn === "string" ? [matchOn] : matchOn;
}

/** Appends items onto the existing client prop during reloads instead of replacing it. */
export function merge<T>(value: T, options?: MergeOptions): InertiaMergeProp<T> {
  return {
    __inertiaProp: "merge",
    value,
    deep: Boolean(options?.deep),
    prepend: Boolean(options?.prepend),
    matchOn: normalizeMatchOn(options?.matchOn),
  };
}

/** Recursively merges nested objects/arrays during reloads. */
export function deepMerge<T>(value: T, options?: Omit<MergeOptions, "deep">): InertiaMergeProp<T> {
  return merge(value, { ...options, deep: true });
}

/** Prepends items onto the existing client prop during reloads. */
export function prepend<T>(value: T, options?: Omit<MergeOptions, "prepend">): InertiaMergeProp<T> {
  return merge(value, { ...options, prepend: true });
}

/** Deduplicates merged array entries by one or more key paths (e.g. `"id"`). */
export function matchOn<T>(
  value: T,
  keys: string | readonly string[],
  options?: Omit<MergeOptions, "matchOn">,
): InertiaMergeProp<T> {
  return merge(value, { ...options, matchOn: keys });
}

export interface ScrollOptions {
  readonly pageName?: string | undefined;
  readonly previousPage?: string | number | null | undefined;
  readonly nextPage?: string | number | null | undefined;
  readonly currentPage?: string | number | null | undefined;
  readonly reset?: boolean | undefined;
  readonly prepend?: boolean | undefined;
  readonly matchOn?: string | readonly string[] | undefined;
}

/** Marks a prop as infinite-scroll paginated data with `scrollProps` metadata. */
export function scroll<T>(value: T, options: ScrollOptions = {}): InertiaScrollProp<T> {
  const meta: ScrollPropMeta = {
    pageName: options.pageName ?? "page",
    previousPage: options.previousPage ?? null,
    nextPage: options.nextPage ?? null,
    currentPage: options.currentPage ?? 1,
    reset: Boolean(options.reset),
  };

  return {
    __inertiaProp: "scroll",
    value,
    meta,
    prepend: Boolean(options.prepend),
    matchOn: normalizeMatchOn(options.matchOn),
  };
}

/** Forces a full browser redirect (`409 Conflict` + `X-Inertia-Location`) on Inertia requests. */
export function location(url: string | URL): Response {
  return new Response(null, {
    status: 409,
    headers: { "x-inertia-location": String(url), vary: "X-Inertia" },
  });
}

function readKeys(headers: Headers, name: string) {
  const keys = headers
    .get(name)
    ?.split(",")
    .map((key) => key.trim())
    .filter(Boolean);
  return keys?.length ? keys : undefined;
}

type Props = Record<string, unknown>;

function selectProps(props: Props, only?: string[], except?: string[], prefix = ""): Props {
  if (!only && !except) return props;
  const selected: Props = Object.create(null);
  for (const [key, value] of Object.entries(props)) {
    const wrapper = isInertiaPropWrapper(value);
    if (wrapper && value.__inertiaProp === "always") {
      selected[key] = value;
      continue;
    }
    const path = prefix + key;
    if (except?.includes(path)) continue;
    const nested = path + ".";
    const children = only?.includes(path) ? undefined : only;
    if (children && !children.some((name) => name.startsWith(nested))) continue;

    selected[key] = value;
    if (wrapper || !value || typeof value !== "object") continue;
    if (!children && !except?.some((name) => name.startsWith(nested))) continue;
    if (Object.getPrototypeOf(value) === Object.prototype) {
      selected[key] = selectProps(value as Props, children, except, nested);
    }
  }
  return selected;
}

export function resolveProps(
  page: InertiaPageObject,
  headers: Headers,
  shared: Props,
  props: Props,
): Promise<unknown> | undefined {
  const partial = headers.get("x-inertia-partial-component") === page.component;
  const only = partial ? readKeys(headers, "x-inertia-partial-data") : undefined;
  const except = partial ? readKeys(headers, "x-inertia-partial-except") : undefined;
  const reset = readKeys(headers, "x-inertia-reset");
  const cached = readKeys(headers, "x-inertia-except-once-props");
  const intent = headers.get("x-inertia-infinite-scroll-merge-intent");
  const sharedKeys = Object.keys(shared);
  if (sharedKeys.length) page.sharedProps = sharedKeys;
  const combined = sharedKeys.length ? Object.assign(shared, props) : props;
  let pending: Promise<void>[] | undefined;

  function resolve(key: string, value: unknown) {
    if (typeof value === "function") {
      try {
        value = value();
      } catch (error) {
        value = Promise.reject(error);
      }
    }
    if (value instanceof Promise) {
      (pending ??= []).push(
        value.then((result) => {
          page.props[key] = result;
        }),
      );
    } else {
      page.props[key] = value;
    }
  }

  for (const [key, prop] of Object.entries(selectProps(combined, only, except))) {
    if (!isInertiaPropWrapper(prop)) {
      resolve(key, prop);
      continue;
    }

    switch (prop.__inertiaProp) {
      case "always":
        page.props[key] = prop.value;
        break;
      case "optional":
      case "defer":
        if (partial) {
          resolve(key, prop.resolve);
        } else if (prop.__inertiaProp === "defer") {
          const groups = (page.deferredProps ??= {});
          (groups[prop.group] ??= []).push(key);
          page.initialDeferredProps = groups;
        }
        break;
      case "once": {
        const id = prop.key ?? key;
        (page.onceProps ??= {})[id] = { prop: key, expiresAt: prop.expiresAt };
        if (partial || !cached?.includes(id) || reset?.includes(key)) resolve(key, prop.resolve);
        break;
      }
      case "merge":
      case "scroll": {
        page.props[key] = prop.value;
        const isReset = reset?.includes(key) ?? false;
        let prepend = prop.prepend;
        if (prop.__inertiaProp === "scroll") {
          (page.scrollProps ??= {})[key] = isReset ? { ...prop.meta, reset: true } : prop.meta;
          if (intent === "prepend" || intent === "append") prepend = intent === "prepend";
        }
        if (isReset) break;
        if (prop.__inertiaProp === "merge" && prop.deep) (page.deepMergeProps ??= []).push(key);
        else if (prepend) (page.prependProps ??= []).push(key);
        else (page.mergeProps ??= []).push(key);
        if (prop.matchOn) {
          const matches = (page.matchPropsOn ??= []);
          for (const field of prop.matchOn) {
            const path = `${key}.${field}`;
            if (!matches.includes(path)) matches.push(path);
          }
        }
        break;
      }
    }
  }

  return pending && Promise.all(pending);
}
