import { isPlainObject } from "@trelon/utils";
import type { Context } from "hono";

import { executeSchema, ValidationError, type ValidationFacet } from "../shared/schema.js";
import type { RouteSchemas, TrelonRequest } from "../types.js";
import { extractBody } from "./body.js";
import { getRawRequestFacets } from "./request.js";

type AnyTrelonRequest = TrelonRequest<any, any, any>;
type ValidationIssues = ValidationError["issues"];

/** Rejected input facet. Returned instead of thrown on direct routes to skip stack unwinding. */
export interface ValidationFailure {
  readonly issues: ValidationIssues;
  readonly facet: ValidationFacet;
}

type ValidationOutcome = ValidationFailure | undefined;

export function hasSchemas(schemas?: RouteSchemas | undefined): boolean {
  return Boolean(schemas && (schemas.params || schemas.query || schemas.body));
}

function finishFacet(
  req: AnyTrelonRequest,
  facet: ValidationFacet,
  result: { readonly issues?: ValidationIssues | undefined; readonly value?: unknown },
): ValidationOutcome {
  if (result.issues) return { issues: result.issues, facet };
  const original = req[facet];
  (req as Record<ValidationFacet, unknown>)[facet] =
    isPlainObject(result.value) && isPlainObject(original)
      ? { ...original, ...result.value }
      : result.value;
  return undefined;
}

function runSchema(
  schema: NonNullable<RouteSchemas["params"]>,
  value: unknown,
  req: AnyTrelonRequest,
  facet: ValidationFacet,
): ValidationOutcome | Promise<ValidationOutcome> {
  const result = executeSchema(schema, value);
  return result instanceof Promise
    ? result.then((settled) => finishFacet(req, facet, settled))
    : finishFacet(req, facet, result);
}

const INPUT_ORDER = ["params", "query"] as const;

/**
 * Validates params, query, and body against raw inputs in order, shallow-merging
 * validated outputs onto `req`. Stays synchronous when all schemas are synchronous.
 */
export function validateSchemasResult(
  schemas: RouteSchemas | undefined,
  req: AnyTrelonRequest,
  c?: Context,
): ValidationOutcome | Promise<ValidationOutcome> {
  if (!hasSchemas(schemas)) return undefined;
  const s = schemas!;
  const raw = getRawRequestFacets(req);

  const step = (index: number): ValidationOutcome | Promise<ValidationOutcome> => {
    if (index < INPUT_ORDER.length) {
      const facet = INPUT_ORDER[index]!;
      const schema = s[facet];
      if (!schema) return step(index + 1);
      const outcome = runSchema(schema, raw[facet], req, facet);
      return outcome instanceof Promise
        ? outcome.then((failure) => failure ?? step(index + 1))
        : (outcome ?? step(index + 1));
    }

    if (!s.body) return undefined;
    const bodySchema = s.body.schema;
    if (raw.body === undefined && c) {
      return extractBody(c, s.body.mode).then((body) => {
        raw.body = body;
        return runSchema(bodySchema, body, req, "body");
      });
    }
    return runSchema(bodySchema, raw.body, req, "body");
  };

  return step(0);
}

/** Shared 422 envelope for rejected input (direct path and `app.onError`). */
export function validationErrorResponse(c: Context, issues: ValidationIssues): Response {
  return c.json({ errors: issues }, 422);
}

function throwIfFailed(outcome: ValidationOutcome): void {
  if (outcome) throw new ValidationError(outcome.issues, outcome.facet);
}

/** Same as {@link validateSchemasResult}, but throws `ValidationError` so middleware can catch it. */
export function validateSchemas(
  schemas: RouteSchemas | undefined,
  req: AnyTrelonRequest,
  c?: Context,
): void | Promise<void> {
  const outcome = validateSchemasResult(schemas, req, c);
  if (outcome instanceof Promise) return outcome.then(throwIfFailed);
  throwIfFailed(outcome);
}
