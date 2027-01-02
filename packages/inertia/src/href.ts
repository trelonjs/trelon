import type { InferRoutes, PathsForMethod, RouteInput } from "@trelon/client";
import { buildUrl } from "@trelon/client/internal";

import type { RegisteredManifest } from "./types.js";

type Routes = InferRoutes<RegisteredManifest>;
type GetPath = [Routes] extends [never] ? string : PathsForMethod<Routes, "GET">;

interface HrefOptions {
  baseUrl?: string | undefined;
  hash?: string | undefined;
  param?: Record<string, unknown> | undefined;
  query?: Record<string, unknown> | undefined;
}

type Options<P extends string> = [Routes] extends [never]
  ? HrefOptions
  : Routes[P & keyof Routes] extends { GET: infer Entry }
    ? Omit<RouteInput<Entry, "GET">, "headers"> & Pick<HrefOptions, "baseUrl" | "hash">
    : never;

export function href<P extends GetPath>(
  path: P,
  ...args: {} extends Options<P> ? [options?: Options<P>] : [options: Options<P>]
): string;
export function href(path: string, options: HrefOptions = {}): string {
  const url = buildUrl(options.baseUrl ?? "", path, options.param, options.query);
  const hash = options.hash?.trim();
  return hash ? url + (hash.startsWith("#") ? hash : `#${hash}`) : url;
}
