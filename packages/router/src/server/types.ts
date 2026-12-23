import type { Hono } from "hono";

import type { LayoutDefinition, RouteDefinition, TrelonDefinition } from "../types.js";

export interface RouteManifest {
  readonly layouts?: Record<string, LayoutDefinition> | undefined;
  readonly routes: Record<string, Record<string, RouteDefinition>>;
  readonly routeLayouts?: Record<string, Record<string, readonly string[]>> | undefined;
}

export type TrelonApp = Hono;

export interface TrelonRuntimePluginContext {
  readonly basePath: string;
  readonly trelon?: TrelonDefinition<any> | undefined;
  readonly manifest?: RouteManifest | undefined;
}

export interface TrelonRuntimePlugin {
  readonly name: string;
  mount(app: Hono, ctx: TrelonRuntimePluginContext): void;
}

export interface CreateTrelonAppOptions {
  readonly plugins?: readonly TrelonRuntimePlugin[] | undefined;
}
