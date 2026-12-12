import type { Context } from "hono";

import { isPlainObject } from "../shared/object.js";
import { executeSchema, ValidationError, type ValidationFacet } from "../shared/schema.js";
import type { RouteSchemas, TrelonRequest } from "../types.js";
import { extractBody } from "./body.js";
import { getRawRequestFacets, type RawRequestFacets } from "./request.js";

type AnyTrelonRequest = TrelonRequest<any, any, any>;
type ValidationIssues = ValidationError["issues"];
type BodySchema = NonNullable<RouteSchemas["body"]>["schema"];

/** A rejected input facet. Returned instead of thrown so callers can skip the unwind. */
export interface ValidationFailure {
  readonly issues: ValidationIssues;
  readonly facet: ValidationFacet;
}

type ValidationOutcome = ValidationFailure | undefined;

export function hasSchemas(schemas?: RouteSchemas | undefined): boolean {
  return Boolean(schemas && (schemas.params || schemas.query || schemas.body));
}

function mergeValidated(original: unknown, validated: unknown): unknown {
  return isPlainObject(validated) && isPlainObject(original)
    ? { ...original, ...validated }
    : validated;
}

function failure(issues: ValidationIssues, facet: ValidationFacet): ValidationFailure {
  return { issues, facet };
}

function finishFacet(
  req: AnyTrelonRequest,
  facet: ValidationFacet,
  result: { readonly issues?: ValidationIssues | undefined; readonly value?: unknown },
): ValidationOutcome {
  if (result.issues) return failure(result.issues, facet);
  (req as Record<ValidationFacet, unknown>)[facet] = mergeValidated(req[facet], result.value);
  return undefined;
}

async function validateBodyFacet(
  schema: BodySchema,
  req: AnyTrelonRequest,
  raw: RawRequestFacets,
): Promise<ValidationOutcome> {
  return finishFacet(req, "body", await executeSchema(schema, raw.body));
}

const FACET_ORDER = ["params", "query"] as const;

/**
 * Validates params, query and body against internal raw inputs in that order,
 * shallow-merging validated outputs onto `req`.
 *
 * Resolves to the first failing facet instead of throwing, and stays synchronous when every
 * schema validates synchronously. Failures of the input itself (for example an unsupported media
 * type) still throw.
 */
export function validateSchemasResult(
  schemas: RouteSchemas | undefined,
  req: AnyTrelonRequest,
  c?: Context,
): ValidationOutcome | Promise<ValidationOutcome> {
  if (!hasSchemas(schemas)) return undefined;
  const s = schemas!;
  const raw = getRawRequestFacets(req);

  const runFacet = (index: number): ValidationOutcome | Promise<ValidationOutcome> => {
    if (index < FACET_ORDER.length) {
      const facet = FACET_ORDER[index]!;
      const schema = s[facet];
      if (!schema) return runFacet(index + 1);
      const result = executeSchema(schema, raw[facet]);
      if (result instanceof Promise) {
        return result.then((settled) => finishFacet(req, facet, settled) ?? runFacet(index + 1));
      }
      return finishFacet(req, facet, result) ?? runFacet(index + 1);
    }

    if (!s.body) return undefined;
    if (raw.body === undefined && c) {
      return extractBody(c, s.body.mode).then((body) => {
        raw.body = body;
        return validateBodyFacet(s.body!.schema, req, raw);
      });
    }

    const result = executeSchema(s.body.schema, raw.body);
    if (result instanceof Promise) {
      return result.then((settled) => finishFacet(req, "body", settled));
    }
    return finishFacet(req, "body", result);
  };

  return runFacet(0);
}

/** The 422 envelope for rejected input, shared by the direct path and `app.onError`. */
export function validationErrorResponse(c: Context, issues: ValidationIssues): Response {
  return c.json({ errors: issues }, 422);
}

function throwIfFailed(outcome: ValidationOutcome): void {
  if (outcome) throw new ValidationError(outcome.issues, outcome.facet);
}

/**
 * Same validation as {@link validateSchemasResult}, but a failing facet throws a
 * `ValidationError` so enclosing middleware can catch it.
 */
export function validateSchemas(
  schemas: RouteSchemas | undefined,
  req: AnyTrelonRequest,
  c?: Context,
): void | Promise<void> {
  const outcome = validateSchemasResult(schemas, req, c);
  if (outcome instanceof Promise) return outcome.then(throwIfFailed);
  throwIfFailed(outcome);
}
