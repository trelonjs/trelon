import type {
  LayoutDefinition,
  MiddlewareDefinition,
  MiddlewareHandler,
  NextFunction,
  ResponseOptions,
  RouteDefinition,
  RouteHandler,
  RouteSchemas,
  TrelonAppOptions,
  TrelonDefinition,
  TrelonHeaders,
  TrelonRequest,
} from "@trelon/router";
import type { Hono } from "hono";

export type {
  LayoutDefinition,
  MiddlewareDefinition,
  MiddlewareHandler,
  NextFunction,
  ResponseOptions,
  RouteDefinition,
  RouteHandler,
  RouteSchemas,
  TrelonAppOptions,
  TrelonDefinition,
  TrelonHeaders,
  TrelonRequest,
};

export interface RouteManifestEntry {
  readonly layouts?: readonly string[] | undefined;
  readonly route: RouteDefinition;
}

export interface RouteManifest {
  readonly layouts?: Record<string, LayoutDefinition> | undefined;
  readonly routes: Record<string, Record<string, RouteManifestEntry>>;
}

export type TrelonApp = Hono;

export interface TrelonRuntimePluginContext {
  readonly basePath: string;
  readonly trelon?: TrelonDefinition<any> | undefined;
}

export interface TrelonRuntimePlugin {
  readonly name: string;
  mount(app: Hono, ctx: TrelonRuntimePluginContext): void;
}

export interface CreateTrelonAppOptions {
  readonly plugins?: readonly TrelonRuntimePlugin[] | undefined;
}
