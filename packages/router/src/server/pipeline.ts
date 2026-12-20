import type { Context } from "hono";

import { isProduction } from "../shared/env.js";
import { ValidationError, validateResponseSchema } from "../shared/schema.js";
import type {
  MiddlewareHandler,
  NextFunction,
  ResponseOptions,
  RouteHandler,
  RouteSchemas,
  TrelonRequest,
} from "../types.js";
import {
  hasSchemas,
  validateSchemas,
  validateSchemasResult,
  validationErrorResponse,
  type ValidationFailure,
} from "./validation.js";

export const EMPTY_STATE: Record<string, unknown> = Object.freeze({});
export const EMPTY_SERVICES: Record<string, unknown> = Object.freeze({});

function syncCtxState(
  ctx: Record<string, unknown>,
  state: Record<string, unknown>,
  services?: Record<string, unknown> | undefined,
): void {
  ctx.state = state;
  ctx.services = services ?? EMPTY_SERVICES;
}

function resetCtxState(ctx: Record<string, unknown>): void {
  if (ctx.state !== EMPTY_STATE || ctx.services !== EMPTY_SERVICES) {
    syncCtxState(ctx, EMPTY_STATE);
  }
}

function shouldValidateResponse(
  options?: ResponseOptions | undefined,
  schemas?: RouteSchemas | undefined,
): boolean {
  return Boolean(schemas?.returns) && !isProduction() && options?.validate !== false;
}

async function extractResponsePayload(res: Response): Promise<unknown> {
  if ("_data" in res && (res as { _data?: unknown })._data !== undefined) {
    return (res as { _data?: unknown })._data;
  }

  try {
    const cloned = res.clone();
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return await cloned.json();
    }
    return await cloned.text();
  } catch {
    return undefined;
  }
}

async function validateResponseContract(
  res: Response,
  schemas: RouteSchemas | undefined,
): Promise<Response> {
  const returns = schemas?.returns;
  if (!returns) return res;

  const status = res.status;
  const statusSchema = returns[status as keyof typeof returns];
  if (!statusSchema) return res;

  const payload = await extractResponsePayload(res);
  await validateResponseSchema(statusSchema, payload, status);
  return res;
}

/**
 * Answers a rejected input with the 422 envelope directly. Only valid where no middleware sits
 * between validation and the app, because middleware is documented to catch `ValidationError`.
 * Without a Hono context there is nothing to build the response with, so it throws instead.
 */
function rejectValidation(failure: ValidationFailure, honoContext: Context | undefined): Response {
  if (!honoContext) throw new ValidationError(failure.issues, failure.facet);
  return validationErrorResponse(honoContext, failure.issues);
}

function toPromise(value: Response | Promise<Response>): Promise<Response> {
  return value instanceof Promise ? value : Promise.resolve(value);
}

function requireMiddlewareResponse(res: unknown, index: number): Response {
  if (!(res instanceof Response)) {
    throw new TypeError(
      `Middleware at index ${index} must return a Response, received: ${typeof res}`,
    );
  }
  return res;
}

function ensureResponse(res: unknown): Response {
  if (!(res instanceof Response)) {
    throw new TypeError(`Route handler must return a Response, received: ${typeof res}`);
  }
  return res;
}

/**
 * Compiles a lean terminal execution function tailored to whether
 * response contract validation is active or inactive.
 */
function compileTerminalExecutor(
  terminalHandler: RouteHandler,
  schemas: RouteSchemas | undefined,
  validateResponse: boolean,
): (args: unknown) => Response | Promise<Response> {
  if (!validateResponse || !schemas?.returns) {
    return (args: unknown) => {
      const res = terminalHandler(args as any);
      return res instanceof Promise ? res.then(ensureResponse) : ensureResponse(res);
    };
  }

  return (args: unknown) => {
    const res = terminalHandler(args as any);
    if (res instanceof Promise) {
      return res
        .then(ensureResponse)
        .then((finalRes) => validateResponseContract(finalRes, schemas));
    }
    return validateResponseContract(ensureResponse(res), schemas);
  };
}

/** Builds one layer's handler arguments; provided services spread last so they win name collisions. */
function layerArgs(
  req: TrelonRequest,
  ctx: Record<string, unknown>,
  state: Record<string, unknown>,
  services?: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const args: Record<string, unknown> = {
    req,
    ctx,
    state,
    params: req.params,
    query: req.query,
  };
  if (services) Object.assign(args, services);
  return args;
}

/** Wires `next`/`next.provide` over a layer's downstream dispatch, rejecting a second call. */
function makeNext(
  onNext: (state?: Record<string, unknown> | undefined) => Promise<Response>,
  onProvide: (
    services: Record<string, unknown>,
    state?: Record<string, unknown> | undefined,
  ) => Promise<Response>,
): NextFunction {
  let called = false;
  const next = ((state?: Record<string, unknown> | undefined) => {
    if (called) {
      return Promise.reject(new Error("next() called multiple times"));
    }
    called = true;
    return onNext(state);
  }) as unknown as NextFunction;

  next.provide = ((
    providedServices: Record<string, unknown>,
    nextState?: Record<string, unknown> | undefined,
  ) => {
    if (called) {
      return Promise.reject(new Error("next() called multiple times"));
    }
    called = true;
    return onProvide(providedServices, nextState);
  }) as NextFunction["provide"];

  return next;
}

export function createPipeline(
  middlewares: readonly MiddlewareHandler[],
  terminalHandler: RouteHandler,
  routeSchemas?: RouteSchemas | undefined,
  responseOptions?: ResponseOptions | undefined,
  onReject?: ((err: unknown) => Response) | undefined,
): (req: TrelonRequest, ctx: Record<string, unknown>) => Response | Promise<Response> {
  const hasRouteSchemas = hasSchemas(routeSchemas);
  const responseValidationEnabled = shouldValidateResponse(responseOptions, routeSchemas);
  const executeTerminal = compileTerminalExecutor(
    terminalHandler,
    routeSchemas,
    responseValidationEnabled,
  );

  // Fast-path: routes with 0 middlewares bypass onion dispatch closure allocations completely
  if (middlewares.length === 0) {
    if (!hasRouteSchemas && !responseValidationEnabled) {
      return function executeDirect(
        req: TrelonRequest,
        ctx: Record<string, unknown>,
      ): Response | Promise<Response> {
        resetCtxState(ctx);
        const res = terminalHandler(layerArgs(req, ctx, EMPTY_STATE) as any);
        if (res instanceof Promise) {
          const checked = res.then(ensureResponse);
          return onReject ? checked.catch(onReject) : checked;
        }
        return ensureResponse(res);
      };
    }

    if (!hasRouteSchemas) {
      return function executeDirectWithResponseValidation(
        req: TrelonRequest,
        ctx: Record<string, unknown>,
      ): Response | Promise<Response> {
        resetCtxState(ctx);
        const res = executeTerminal(layerArgs(req, ctx, EMPTY_STATE));
        return onReject && res instanceof Promise ? res.catch(onReject) : res;
      };
    }

    return function executeDirectWithSchemas(
      req: TrelonRequest,
      ctx: Record<string, unknown>,
    ): Response | Promise<Response> {
      const honoContext = ctx.context as Context | undefined;
      resetCtxState(ctx);
      const outcome = validateSchemasResult(routeSchemas, req, honoContext);
      if (outcome instanceof Promise) {
        const settled = outcome.then((failure) =>
          failure
            ? rejectValidation(failure, honoContext)
            : executeTerminal(layerArgs(req, ctx, EMPTY_STATE)),
        );
        return onReject ? settled.catch(onReject) : settled;
      }
      if (outcome) return rejectValidation(outcome, honoContext);
      const res = executeTerminal(layerArgs(req, ctx, EMPTY_STATE));
      return onReject && res instanceof Promise ? res.catch(onReject) : res;
    };
  }

  // Middleware chains `next().catch(...)`, so `next` must hand back a real Promise and a
  // synchronous throw must surface as a rejection. This replaces `async` wrappers that added extra
  // promise hops on every layer.
  const runTerminal = (args: unknown): Promise<Response> => {
    try {
      return toPromise(executeTerminal(args));
    } catch (error) {
      return Promise.reject(error);
    }
  };

  const checkMiddlewareResponses = middlewares.map(
    (_, index) => (res: unknown) => requireMiddlewareResponse(res, index),
  );

  // Fast-path: single middleware with no schemas bypasses recursive dispatch
  if (middlewares.length === 1 && !hasRouteSchemas && !responseValidationEnabled) {
    const middleware = middlewares[0]!;
    const checkResponse = checkMiddlewareResponses[0]!;
    return function executeSingleMiddleware(
      req: TrelonRequest,
      ctx: Record<string, unknown>,
    ): Promise<Response> {
      const next = makeNext(
        (nextState) => {
          const state = nextState ?? EMPTY_STATE;
          if (nextState) {
            (ctx as any).state = nextState;
          }
          return runTerminal(layerArgs(req, ctx, state));
        },
        (providedServices, nextState) => {
          const state = nextState ?? EMPTY_STATE;
          syncCtxState(ctx, state, providedServices);
          return runTerminal(layerArgs(req, ctx, state, providedServices));
        },
      );

      resetCtxState(ctx);
      try {
        const res = middleware(layerArgs(req, ctx, EMPTY_STATE) as any, next);
        return res instanceof Promise
          ? res.then(checkResponse, onReject)
          : Promise.resolve(checkResponse(res));
      } catch (error) {
        if (onReject) return Promise.resolve(onReject(error));
        return Promise.reject(error);
      }
    };
  }

  // Composed Onion Pipeline for multi-middleware routes
  return function executePipeline(
    req: TrelonRequest,
    ctx: Record<string, unknown>,
  ): Promise<Response> {
    let currentState: Record<string, unknown> = EMPTY_STATE;
    let currentServices: Record<string, unknown> = EMPTY_SERVICES;
    let hasServices = false;
    const honoContext = ctx.context as Context | undefined;

    function dispatch(
      index: number,
      state: Record<string, unknown>,
      services: Record<string, unknown>,
      servicesPresent: boolean,
    ): Promise<Response> {
      currentState = state;
      currentServices = services;
      hasServices = servicesPresent;
      syncCtxState(ctx, currentState, currentServices);

      try {
        if (index < middlewares.length) {
          return invokeMiddleware(index);
        }
        return dispatchTerminal();
      } catch (error) {
        return Promise.reject(error);
      }
    }

    function invokeMiddleware(index: number): Promise<Response> {
      const middleware = middlewares[index]!;

      const next = makeNext(
        (nextState) => {
          const mergedState = nextState ? { ...currentState, ...nextState } : currentState;
          return dispatch(index + 1, mergedState, currentServices, hasServices);
        },
        (providedServices, nextState) => {
          const mergedServices = hasServices
            ? { ...currentServices, ...providedServices }
            : providedServices;
          const mergedState = nextState ? { ...currentState, ...nextState } : currentState;
          return dispatch(index + 1, mergedState, mergedServices, true);
        },
      );

      const res = middleware(
        layerArgs(req, ctx, currentState, hasServices ? currentServices : undefined) as any,
        next,
      );
      const checkResponse = checkMiddlewareResponses[index]!;
      return res instanceof Promise ? res.then(checkResponse) : Promise.resolve(checkResponse(res));
    }

    function dispatchTerminal(): Promise<Response> {
      // Built after validation so the handler sees the validated params and query.
      const args = () =>
        layerArgs(req, ctx, currentState, hasServices ? currentServices : undefined);
      if (hasRouteSchemas) {
        const validation = validateSchemas(routeSchemas, req, honoContext);
        if (validation instanceof Promise) {
          return validation.then(() => runTerminal(args()));
        }
      }
      return runTerminal(args());
    }

    const result = dispatch(0, EMPTY_STATE, EMPTY_SERVICES, false);
    return onReject ? result.catch(onReject) : result;
  };
}
