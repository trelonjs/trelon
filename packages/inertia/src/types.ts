import type { TypedResponse } from "@trelon/router/reply";

/** Augmented by the generated .trelon/inertia.ts. */
export interface InertiaRegister {}

export type RegisteredManifest = InertiaRegister extends { Manifest: infer M } ? M : never;

export type RegisteredPageName =
  | (InertiaRegister extends { Pages: infer P extends string } ? P : string)
  | (string & {});

export type PropResolver<T> = () => T | Promise<T>;

export interface InertiaOptionalProp<T = unknown> {
  readonly __inertiaProp: "optional";
  readonly resolve: PropResolver<T>;
}

export interface InertiaDeferredProp<T = unknown> {
  readonly __inertiaProp: "defer";
  readonly resolve: PropResolver<T>;
  readonly group: string;
}

export interface InertiaAlwaysProp<T = unknown> {
  readonly __inertiaProp: "always";
  readonly value: T;
}

export interface InertiaOnceProp<T = unknown> {
  readonly __inertiaProp: "once";
  readonly resolve: PropResolver<T>;
  readonly key?: string | undefined;
  readonly expiresAt?: number | null | undefined;
}

export interface InertiaMergeProp<T = unknown> {
  readonly __inertiaProp: "merge";
  readonly value: T;
  readonly deep: boolean;
  readonly prepend: boolean;
  readonly matchOn?: readonly string[] | undefined;
}

export interface ScrollPropMeta {
  readonly pageName: string;
  readonly previousPage: string | number | null;
  readonly nextPage: string | number | null;
  readonly currentPage: string | number | null;
  readonly reset: boolean;
}

export interface InertiaScrollProp<T = unknown> {
  readonly __inertiaProp: "scroll";
  readonly value: T;
  readonly meta: ScrollPropMeta;
  readonly prepend: boolean;
  readonly matchOn?: readonly string[] | undefined;
}

export type InertiaPropWrapper =
  | InertiaOptionalProp
  | InertiaDeferredProp
  | InertiaAlwaysProp
  | InertiaOnceProp
  | InertiaMergeProp
  | InertiaScrollProp;

type UnwrapInertiaProp<V> = V extends InertiaPropWrapper
  ? V extends { resolve: PropResolver<infer T> }
    ? T | undefined
    : V extends { value: infer T }
      ? T
      : never
  : V extends () => infer T
    ? Awaited<T>
    : Awaited<V>;

export type UnwrapInertiaProps<P> = {
  [K in keyof P]: UnwrapInertiaProp<P[K]>;
};

export interface InertiaOnceMeta {
  prop: string;
  expiresAt?: number | null | undefined;
}

export interface InertiaPageObject {
  component: string;
  props: Record<string, unknown>;
  url: string;
  version: string | null;
  clearHistory?: boolean | undefined;
  encryptHistory?: boolean | undefined;
  preserveFragment?: boolean | undefined;
  preserveBigIntegers?: boolean | undefined;
  deferredProps?: Record<string, string[]> | undefined;
  initialDeferredProps?: Record<string, string[]> | undefined;
  rescuedProps: string[];
  mergeProps?: string[] | undefined;
  prependProps?: string[] | undefined;
  deepMergeProps?: string[] | undefined;
  matchPropsOn?: string[] | undefined;
  sharedProps?: string[] | undefined;
  scrollProps?: Record<string, ScrollPropMeta> | undefined;
  flash: Record<string, unknown>;
  onceProps?: Record<string, InertiaOnceMeta> | undefined;
}

export interface InertiaRenderOptions {
  readonly status?: number | undefined;
  readonly clearHistory?: boolean | undefined;
  readonly encryptHistory?: boolean | undefined;
  readonly preserveFragment?: boolean | undefined;
}

export interface InertiaRenderPayload {
  readonly component: string;
  readonly props: Record<string, unknown>;
  readonly options: InertiaRenderOptions;
}

export interface InertiaResponse<
  TComponent extends string = string,
  TProps extends Record<string, unknown> = Record<string, unknown>,
> extends TypedResponse<TProps, 200, "html"> {
  readonly __inertia: {
    readonly component: TComponent;
    readonly props: TProps;
  };
}

export type FlashResponse<
  TFlash extends Record<string, unknown> = Record<string, unknown>,
  TRes extends Response = Response,
> = TRes & {
  readonly __inertiaFlash: TFlash;
};

export interface InertiaMountedServices {
  readonly __inertiaMounted: true;
}

type LayoutChain<Layouts, Ids extends readonly unknown[]> = {
  [I in keyof Ids]: Layouts[Ids[I] & keyof Layouts];
};

type Ancestors<Manifest, Path extends string, Method extends string> = Manifest extends {
  layouts: infer Layouts;
  routeLayouts: Record<Path, Record<Method, infer Ids extends readonly unknown[]>>;
}
  ? LayoutChain<Layouts, Ids>
  : [];

type HandlerReturn<Route> = Route extends { $Infer?: { HandlerReturn?: infer Result } }
  ? Awaited<Result>
  : never;

export type RouteEntries<Manifest> = Manifest extends { routes: infer Routes }
  ? {
      [Path in keyof Routes & string]: {
        [Method in keyof Routes[Path] & string]: {
          path: Path;
          method: Method;
          result: HandlerReturn<Routes[Path][Method]>;
          layouts: Ancestors<Manifest, Path, Method>;
        };
      }[keyof Routes[Path] & string];
    }[keyof Routes & string]
  : never;

type InvalidRoute<Entry> = Entry extends {
  method: infer Method extends string;
  path: infer Path extends string;
  result: infer Result;
  layouts: readonly (infer Layout)[];
}
  ? Extract<Result, { __inertia: unknown } | { __inertiaFlash: unknown }> extends never
    ? never
    : Extract<Layout, { _services?: InertiaMountedServices }> extends never
      ? `${Method} ${Path}`
      : never
  : never;

type InvalidInertiaRoutes<Manifest> = InvalidRoute<RouteEntries<Manifest>>;

/**
 * Compile-time assertion emitted in `.trelon/inertia.ts` to ensure every route returning
 * `render()` or `flash()` sits inside a layout mounting `inertia()` middleware.
 */
export type AssertInertiaMounted<TManifest> = [InvalidInertiaRoutes<TManifest>] extends [never]
  ? true
  : {
      readonly __error: "Routes calling render() or flash() must be inside a layout mounting inertia() middleware";
      readonly routes: InvalidInertiaRoutes<TManifest>;
    };

export interface InertiaSsrResult {
  readonly head: readonly string[];
  readonly body: string;
}

export interface ViteManifestChunk {
  readonly file: string;
  readonly name?: string | undefined;
  readonly src?: string | undefined;
  readonly isEntry?: boolean | undefined;
  readonly isDynamicEntry?: boolean | undefined;
  readonly imports?: readonly string[] | undefined;
  readonly dynamicImports?: readonly string[] | undefined;
  readonly css?: readonly string[] | undefined;
}

export type ViteManifest = Readonly<Record<string, ViteManifestChunk>>;
