import { DEFAULT_HTTP_METHODS, joinRoutePath, normalizeBasePath } from "@trelon/utils";
import { Hono } from "hono";
import type { Context } from "hono";

import { UnsupportedMediaTypeError } from "../shared/media.js";
import { ResponseValidationError, ValidationError } from "../shared/schema.js";
import type { MiddlewareHandler, Simplify, TrelonRequest } from "../types.js";
import { createBootManager } from "./boot.js";
import { resolveMiddlewares } from "./layout.js";
import { createPipeline, EMPTY_SERVICES, EMPTY_STATE } from "./pipeline.js";
import { assignMiddlewareRequest, type InternalRequestContext } from "./request-context.js";
import {
  compileMountPath,
  createMiddlewareRequest,
  createTrelonRequest,
  isStaticRoutePath,
} from "./request.js";
import type { DefineTrelonOptions, RouteManifest, TrelonApp } from "./types.js";
import { validationErrorResponse } from "./validation.js";

export const TRELON_BASE_PATH = Symbol.for("trelon.basePath");

function catchResponse(err: unknown): Response {
  if (err instanceof Response) {
    return err;
  }
  throw err;
}

function withMiddlewareRequest(handler: MiddlewareHandler, mountPath: string): MiddlewareHandler {
  const compiledMount = compileMountPath(mountPath);
  return (cx, next) => {
    assignMiddlewareRequest(cx, createMiddlewareRequest(cx.req, compiledMount));
    return handler(cx, next);
  };
}

export function defineTrelon<
  TBoot extends Record<string, unknown> = {},
  TRequest extends Record<string, unknown> = {},
>(manifest: RouteManifest, options: DefineTrelonOptions<TBoot, TRequest> = {}): TrelonApp {
  const basePath = normalizeBasePath(options.basePath);
  const app = new Hono();
  const contextDef = options.context;
  const customNotFound = options.notFound;
  const customOnError = options.onError;
  const bootManager = createBootManager(contextDef);

  const hasContext = Boolean(contextDef);
  const hasRequestHook = Boolean(contextDef?.request);

  function resolveContextSync(c: Context): InternalRequestContext | null {
    if (!hasContext) {
      return { context: c, state: EMPTY_STATE, services: EMPTY_SERVICES };
    }
    if (!hasRequestHook) {
      const boot = bootManager.getBootSync();
      if (boot) {
        return { state: EMPTY_STATE, services: EMPTY_SERVICES, ...boot, context: c };
      }
    }
    return null;
  }

  async function resolveContext(c: Context, req: TrelonRequest): Promise<InternalRequestContext> {
    const syncResult = resolveContextSync(c);
    if (syncResult) return syncResult;

    const bootData = bootManager.getBootSync() ?? (await bootManager.getBoot());
    const reqData = contextDef?.request ? await contextDef.request(req) : {};
    return {
      state: EMPTY_STATE,
      services: EMPTY_SERVICES,
      ...bootData,
      ...reqData,
      context: c,
    };
  }

  app.onError(async (err: unknown, c: Context) => {
    if (err instanceof ValidationError) {
      return validationErrorResponse(c, err.issues);
    }

    if (err instanceof ResponseValidationError) {
      return c.json(
        {
          message: "Response Validation Failed",
          status: err.status,
          issues: err.issues,
          data: err.data,
        },
        500,
      );
    }

    if (err instanceof UnsupportedMediaTypeError) {
      return err.response;
    }

    if (err instanceof Response) {
      return err;
    }

    if (customOnError) {
      const req = createTrelonRequest(c);
      return await customOnError(err, req);
    }

    return c.text((err as Error)?.message || "Internal Server Error", 500);
  });

  if (options.plugins) {
    for (const plugin of options.plugins) {
      plugin.mount(app, { basePath, manifest });
    }
  }

  for (const [routePath, methods] of Object.entries(manifest.routes)) {
    for (const [methodKey, routeDefinition] of Object.entries(methods)) {
      const layoutIds = manifest.routeLayouts?.[routePath]?.[methodKey];
      const method = (routeDefinition.method || methodKey).toUpperCase();
      const rawTargetPath = routeDefinition.path || routePath;
      const targetPath = joinRoutePath(basePath, rawTargetPath);
      const isStatic = isStaticRoutePath(targetPath);
      const hasSplat = targetPath.includes("*") || targetPath.includes("_splat");

      const middlewares = resolveMiddlewares(routeDefinition, manifest, layoutIds).map(
        ({ handler, mountPath }) =>
          withMiddlewareRequest(
            handler,
            mountPath === undefined ? targetPath : joinRoutePath(basePath, mountPath),
          ),
      );
      const pipeline = createPipeline(
        middlewares,
        routeDefinition.handler,
        routeDefinition.schemas,
        options.response,
        catchResponse,
      );

      const routeHandler = !hasContext
        ? (c: Context) => {
            try {
              const req = createTrelonRequest(c, targetPath, isStatic, hasSplat);
              return pipeline(req, { context: c, state: EMPTY_STATE, services: EMPTY_SERVICES });
            } catch (err) {
              return catchResponse(err);
            }
          }
        : (c: Context) => {
            try {
              const req = createTrelonRequest(c, targetPath, isStatic, hasSplat);
              const syncCtx = resolveContextSync(c);
              if (syncCtx) {
                return pipeline(req, syncCtx);
              }

              return resolveContext(c, req)
                .then((asyncCtx) => pipeline(req, asyncCtx))
                .catch(catchResponse);
            } catch (err) {
              return catchResponse(err);
            }
          };

      if (method === "ALL") {
        app.all(targetPath, routeHandler);
      } else if (method === "ANY") {
        const methodsToMount =
          routeDefinition.methods && routeDefinition.methods.length > 0
            ? routeDefinition.methods.map((m) => m.toUpperCase())
            : [...DEFAULT_HTTP_METHODS];
        app.on(methodsToMount, targetPath, routeHandler);
      } else {
        app.on(method, targetPath, routeHandler);
      }
    }
  }

  if (customNotFound) {
    const notFoundHandler = async (c: Context) => {
      const req = createTrelonRequest(c);
      const ctx = resolveContextSync(c) ?? (await resolveContext(c, req));
      return await customNotFound({ req, ctx: ctx as unknown as Simplify<TBoot & TRequest> });
    };

    if (basePath) {
      app.all(`${basePath}/*`, notFoundHandler);
      app.all(basePath, notFoundHandler);
    } else {
      app.notFound(notFoundHandler);
    }
  }

  if (basePath) {
    (app as unknown as Record<symbol, unknown>)[TRELON_BASE_PATH] = basePath;
  }

  return app;
}
