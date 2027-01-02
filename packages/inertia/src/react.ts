import type { ErrorBag, Errors, InertiaConfig, SharedPageProps } from "@inertiajs/core";
import { usePage } from "@inertiajs/react";
import { createElement, type ComponentType, type ReactNode } from "react";

import type {
  InertiaResponse,
  RegisteredManifest,
  RegisteredPageName,
  RouteEntries,
  UnwrapInertiaProps,
} from "./types.js";

type AllUnionKeys<T> = T extends unknown ? keyof T : never;
type ExtractUnionKey<U, K extends PropertyKey> = U extends unknown
  ? K extends keyof U
    ? U[K]
    : never
  : never;

// The default index signature would allow shared props from unrelated layouts.
type CustomSharedProps = "sharedPageProps" extends keyof InertiaConfig ? SharedPageProps : {};

type Override<Base, Next> = Omit<Base, keyof Next> & Next;

type SharedProps<Layouts, Props = {}> = Layouts extends readonly [infer Layout, ...infer Rest]
  ? Layout extends { _state?: { __inertiaShared: infer Shared } }
    ? SharedProps<Rest, Override<Props, Shared>>
    : SharedProps<Rest, Props>
  : Props;

type ExtractFlash<Result> = Result extends { __inertiaFlash: infer Flash } ? Flash : never;
type RouteFlashUnion<Manifest> = ExtractFlash<RouteEntries<Manifest>["result"]>;

/** Normalized union of all `flash(response, data)` payloads returned across `TManifest`. */
export type AppFlash<TManifest = RegisteredManifest> = [RouteFlashUnion<TManifest>] extends [never]
  ? Record<string, unknown>
  : {
      [K in AllUnionKeys<RouteFlashUnion<TManifest>>]?:
        | ExtractUnionKey<RouteFlashUnion<TManifest>, K>
        | undefined;
    };

type PageEntry<Entry, Name extends string> = Entry extends {
  path: infer Path;
  result: infer Result;
  layouts: infer Layouts;
}
  ? Result extends InertiaResponse<infer Component, infer Props>
    ? Name extends Component
      ? {
          readonly path: Path;
          readonly props: Override<SharedProps<Layouts>, UnwrapInertiaProps<Props>>;
        }
      : never
    : never
  : never;

type EntriesFor<Manifest, Name extends string> = PageEntry<RouteEntries<Manifest>, Name>;

type IsUnion<T, U = T> = [T] extends [never]
  ? false
  : T extends unknown
    ? [U] extends [T]
      ? false
      : true
    : never;

type BuiltinInertiaProps<TManifest> = {
  errors: Errors & ErrorBag;
  readonly $flash: AppFlash<TManifest>;
};

type FormatEntry<E, Multi extends boolean, TManifest> = E extends {
  readonly props: infer TProps;
  readonly path: infer TPath;
}
  ? TProps &
      CustomSharedProps &
      BuiltinInertiaProps<TManifest> &
      (Multi extends true ? { readonly $page: TPath } : { readonly $page?: TPath | undefined })
  : never;

export type InferPageProps<TName extends string, TManifest = RegisteredManifest> = [
  EntriesFor<TManifest, TName>,
] extends [never]
  ? Record<string, unknown> & CustomSharedProps & BuiltinInertiaProps<TManifest>
  : FormatEntry<
      EntriesFor<TManifest, TName>,
      IsUnion<EntriesFor<TManifest, TName>["path"]>,
      TManifest
    >;

export type InertiaPageComponent<TProps> = ((props: TProps) => ReactNode) & {
  layout?: unknown;
};

export function definePage<TName extends RegisteredPageName>(
  _name: TName,
  component: (props: InferPageProps<TName>) => ReactNode,
): InertiaPageComponent<InferPageProps<TName>> {
  return function TrelonInertiaPage(props: InferPageProps<TName>) {
    const page = usePage();
    return createElement(component as ComponentType<Record<string, unknown>>, {
      ...props,
      $flash: page.flash ?? {},
    });
  };
}
