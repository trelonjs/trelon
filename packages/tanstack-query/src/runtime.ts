import {
  safe,
  type ClientRequestOptions,
  type HttpMethodName,
  type UntypedClientArgs,
} from "@trelon/client";
import {
  buildQueryEntries,
  isDynamicSegment,
  resolveHeaders,
  segmentParamName,
  splitPath,
  type HeaderValue,
} from "@trelon/client/internal";
import { isPlainObject } from "@trelon/utils";

// Structural shapes so `@tanstack/query-core` is never imported at runtime.
export type TrelonQueryOptions<TData> = {
  queryKey: readonly unknown[];
  queryFn: (context: QueryFunctionContext) => Promise<TData>;
};

export type TrelonMutationOptions<TData, TVariables> = {
  mutationKey: readonly unknown[];
  mutationFn: (variables: TVariables, context?: MutationFunctionContext) => Promise<TData>;
};

export type QueryFunctionContext = {
  signal?: AbortSignal;
  [key: string]: unknown;
};

export type MutationFunctionContext = {
  [key: string]: unknown;
};

export type ClientInput = {
  param?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: HeaderValue;
};

/** TanStack rejects `undefined` query data, so empty successes normalize to `null`. */
export type QueryValue<TData> =
  | Exclude<TData, undefined>
  | (undefined extends TData ? null : never);

const SPLAT_SEGMENT = "*";
const SPLAT_PARAM = "_splat";

const byKey = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) =>
  a < b ? -1 : a > b ? 1 : 0;

function normalizeBody(value: unknown): unknown {
  if (Array.isArray(value)) {
    return Array.from(value, (item) => (item === undefined ? null : normalizeBody(item)));
  }
  if (value instanceof Date || !isPlainObject(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(byKey)
      .map(([key, item]) => [key, normalizeBody(item)]),
  );
}

function resolvePath(
  path: string,
  param: Record<string, unknown> | undefined,
): { pathKey: unknown[]; bound: Set<string> } {
  const pathKey: unknown[] = [];
  const bound = new Set<string>();

  for (const segment of splitPath(path)) {
    if (!isDynamicSegment(segment)) {
      pathKey.push(segment);
      continue;
    }

    const name = segmentParamName(segment);
    const raw = param?.[name] ?? (name === SPLAT_PARAM ? param?.[SPLAT_SEGMENT] : undefined);

    if (raw === undefined || raw === null) {
      pathKey.push([name]);
      continue;
    }

    pathKey.push([name, String(raw)]);
    bound.add(name);
    if (name === SPLAT_PARAM) bound.add(SPLAT_SEGMENT);
  }

  return { pathKey, bound };
}

export function buildBranchKey(path = ""): readonly unknown[] {
  return resolvePath(path, undefined).pathKey;
}

export function buildQueryKey(
  path: string,
  input: ClientInput = {},
  method?: HttpMethodName,
): readonly unknown[] {
  const { pathKey, bound } = resolvePath(path, input.param);
  const key: unknown[] = [...pathKey];

  if (method) key.push(method);

  if (input.param) {
    const extras = Object.entries(input.param)
      .filter(([name, value]) => !bound.has(name) && value !== undefined && value !== null)
      .sort(byKey);
    for (const [name, value] of extras) key.push([name, String(value)]);
  }

  const query = buildQueryEntries(input.query).sort(byKey);
  if (query.length > 0) key.push({ query: Object.fromEntries(query) });

  if ("body" in input && input.body !== undefined) {
    key.push({ body: normalizeBody(input.body) });
  }

  return key;
}

export class TrelonQueryError<TBody = unknown> extends Error {
  readonly response: Response;
  readonly status: number;
  readonly body: TBody | undefined;

  constructor(response: Response, body: TBody | undefined) {
    super(`Request failed with status ${response.status}`);
    this.name = "TrelonQueryError";
    this.response = response;
    this.status = response.status;
    this.body = body;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function mergeCallArgs(
  base: UntypedClientArgs | undefined,
  override: UntypedClientArgs | undefined,
  signal?: AbortSignal,
): UntypedClientArgs | undefined {
  if (!base && !override && !signal) return undefined;

  const merged: UntypedClientArgs = { ...base, ...override };

  if (base?.headers && override?.headers) {
    merged.headers = () => resolveHeaders(base.headers, override.headers);
  }

  if (base?.init || override?.init || signal) {
    merged.init = {
      ...base?.init,
      ...override?.init,
      ...(signal ? { signal } : {}),
    };
  }

  return merged;
}

async function unwrap(response: Response): Promise<unknown> {
  const result = await safe(Promise.resolve(response));
  if (!result.isSuccess) throw new TrelonQueryError(response, result.error);
  return result.data;
}

export function createQueryFn<TData>(
  request: (args?: UntypedClientArgs) => Promise<unknown>,
  input: ClientInput | undefined,
  baseOptions?: ClientRequestOptions,
): (context: QueryFunctionContext) => Promise<QueryValue<TData>> {
  return async ({ signal }) => {
    const response = (await request(mergeCallArgs(input, baseOptions, signal))) as Response;
    const data = await unwrap(response);
    return (data === undefined ? null : data) as QueryValue<TData>;
  };
}

export function createMutationFn<TData, TVariables>(
  request: (args?: UntypedClientArgs) => Promise<unknown>,
  baseOptions?: ClientRequestOptions,
  mapInput?: (variables: TVariables) => ClientInput,
): (variables: TVariables, context?: MutationFunctionContext) => Promise<TData> {
  return async (variables) => {
    const input = mapInput ? mapInput(variables) : (variables as ClientInput | undefined);
    const response = (await request(mergeCallArgs(baseOptions, input))) as Response;
    return (await unwrap(response)) as TData;
  };
}
