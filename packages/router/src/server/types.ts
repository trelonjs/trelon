import type { Hono } from "hono";

import type {
  ContextDefinition,
  LayoutDefinition,
  NotFoundHandler,
  OnErrorHandler,
  ResponseOptions,
  RouteDefinition,
  Simplify,
} from "../types.js";

export interface RouteManifest {
  readonly layouts?: Record<string, LayoutDefinition> | undefined;
  readonly routes: Record<string, Record<string, RouteDefinition>>;
  readonly routeLayouts?: Record<string, Record<string, readonly string[]>> | undefined;
}

export type TrelonApp = Hono;

export interface TrelonRuntimePluginContext {
  readonly basePath: string;
  readonly manifest?: RouteManifest | undefined;
}

export interface TrelonRuntimePlugin {
  readonly name: string;
  mount(app: Hono, ctx: TrelonRuntimePluginContext): void;
}

export interface DefineTrelonServerOptions<
  TBoot extends Record<string, unknown> = {},
  TRequest extends Record<string, unknown> = {},
> {
  readonly basePath?: string | undefined;
  readonly context?: ContextDefinition<TBoot, TRequest> | undefined;
  readonly response?: ResponseOptions | undefined;
  readonly plugins?: readonly TrelonRuntimePlugin[] | undefined;
  readonly notFound?: NotFoundHandler<Simplify<TBoot & TRequest>> | undefined;
  readonly onError?: OnErrorHandler | undefined;
}
