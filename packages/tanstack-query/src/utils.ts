import { createClient } from "@trelon/client";
import type {
  ClientRequestOptions,
  ClientResponse,
  ClientResponseFor,
  CreateClientOptions,
  InferRoutes,
  PathsForMethod,
  RouteInput,
  RoutePrefixes,
  SafeData,
  SubRoutes,
  UntypedClientArgs,
} from "@trelon/client";
import { joinRoutePath } from "@trelon/utils";

import {
  buildBranchKey,
  buildQueryKey,
  createMutationFn,
  createQueryFn,
  type ClientInput,
  type QueryValue,
  type TrelonMutationOptions,
  type TrelonQueryOptions,
} from "./runtime.js";

const QUERY_METHODS = ["GET", "QUERY"] as const;
const MUTATION_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;

export type QueryHttpMethod = (typeof QUERY_METHODS)[number];
export type MutationHttpMethod = (typeof MUTATION_METHODS)[number];

export type QueryMethodKey = Lowercase<QueryHttpMethod>;
export type MutationMethodKey = Lowercase<MutationHttpMethod>;

type HasRequiredKeys<T> = [T] extends [never] ? false : {} extends T ? false : true;

export type AdapterInput<Entry, Method> = RouteInput<Entry, Method>;

export type AdapterOutput<TResponse> = SafeData<Promise<TResponse>>;

export type AdapterQueryOutput<TResponse> = QueryValue<AdapterOutput<TResponse>>;

export type QueryArgs<TInput> =
  HasRequiredKeys<TInput> extends true
    ? [input: TInput, options?: QueryCallOptions]
    : [input?: TInput, options?: QueryCallOptions];

export type QueryCallOptions = {
  request?: ClientRequestOptions;
  scope?: readonly unknown[];
};

export type MutationArgs<TVariables> = [options?: MutationCallOptions<TVariables>];

export type MutationCallOptions<TVariables = ClientInput> = {
  request?: ClientRequestOptions;
  mutationKey?: readonly unknown[];
  mapInput?: (variables: TVariables) => ClientInput;
};

export type KeyLeaf = {
  key: () => readonly unknown[];
};

export type QueryLeaf<TInput, TResponse> = KeyLeaf & {
  queryKey: (...args: QueryArgs<TInput>) => readonly unknown[];
  queryOptions: (...args: QueryArgs<TInput>) => TrelonQueryOptions<AdapterQueryOutput<TResponse>>;
};

export type MutationLeaf<TInput, TResponse> = KeyLeaf & {
  mutationOptions: <TVariables = TInput>(
    ...args: MutationArgs<TVariables>
  ) => TrelonMutationOptions<AdapterOutput<TResponse>, TVariables>;
  mutationKey: (options?: Pick<MutationCallOptions, "mutationKey">) => readonly unknown[];
};

type UntypedQueryMethod = (path: string) => QueryLeaf<UntypedClientArgs, ClientResponse<unknown>>;
type UntypedMutationMethod = (
  path: string,
) => MutationLeaf<UntypedClientArgs, ClientResponse<unknown>>;

type TypedQueryMethod<Routes extends Record<string, any>, Method extends QueryHttpMethod> = <
  P extends PathsForMethod<Routes, Method>,
>(
  path: P,
) => QueryLeaf<RouteInput<Routes[P][Method], Method>, ClientResponseFor<Routes[P][Method]>>;

type TypedMutationMethod<Routes extends Record<string, any>, Method extends MutationHttpMethod> = <
  P extends PathsForMethod<Routes, Method>,
>(
  path: P,
) => MutationLeaf<RouteInput<Routes[P][Method], Method>, ClientResponseFor<Routes[P][Method]>>;

type BaseQueryUtils = {
  key: (path?: string) => readonly unknown[];
};

type UntypedQueryUtils = BaseQueryUtils & {
  route: (prefix: string) => UntypedQueryUtils;
} & Record<QueryMethodKey, UntypedQueryMethod> &
  Record<MutationMethodKey, UntypedMutationMethod>;

type TypedQueryUtils<Routes extends Record<string, any>> = BaseQueryUtils & {
  route: <Prefix extends RoutePrefixes<Routes>>(
    prefix: Prefix,
  ) => TypedQueryUtils<SubRoutes<Routes, Prefix>>;
} & {
  [M in QueryHttpMethod as Lowercase<M>]: TypedQueryMethod<Routes, M>;
} & {
  [M in MutationHttpMethod as Lowercase<M>]: TypedMutationMethod<Routes, M>;
};

export type TanStackQueryUtils<TApp = never> = [TApp] extends [never]
  ? UntypedQueryUtils
  : InferRoutes<TApp> extends infer Routes
    ? [Routes] extends [never]
      ? UntypedQueryUtils
      : Routes extends Record<string, any>
        ? TypedQueryUtils<Routes>
        : UntypedQueryUtils
    : UntypedQueryUtils;

export interface QueryUtilsOptions {
  keyPrefix?: readonly unknown[];
}

export type ClientFactoryOptions = QueryUtilsOptions & CreateClientOptions;

export type ExistingClientOptions<TClient> = QueryUtilsOptions & {
  client: TClient;
};

type RawClient = Record<
  QueryMethodKey | MutationMethodKey,
  (path: string, args?: UntypedClientArgs) => Promise<unknown>
>;

function createScopedUtils(
  client: RawClient,
  keyPrefix: readonly unknown[],
  prefix: string,
): Record<string, unknown> {
  const utils: Record<string, unknown> = {
    key: (path?: string) => [
      ...keyPrefix,
      ...buildBranchKey(path ? joinRoutePath(prefix, path) : prefix),
    ],
    route: (nextPrefix: string) =>
      createScopedUtils(client, keyPrefix, joinRoutePath(prefix, nextPrefix)),
  };

  for (const method of QUERY_METHODS) {
    const verb = method.toLowerCase() as QueryMethodKey;
    utils[verb] = (path: string) => {
      const fullPath = joinRoutePath(prefix, path);
      const baseKey = [...keyPrefix, ...buildBranchKey(fullPath)];
      const queryKey = (input?: ClientInput, callOpts?: QueryCallOptions): readonly unknown[] => [
        ...keyPrefix,
        ...buildQueryKey(fullPath, input, method),
        ...(callOpts?.scope ?? []),
      ];

      return {
        key: () => [...baseKey],
        queryKey,
        queryOptions: (input?: ClientInput, callOpts?: QueryCallOptions) => ({
          queryKey: queryKey(input, callOpts),
          queryFn: createQueryFn((args) => client[verb](fullPath, args), input, callOpts?.request),
        }),
      };
    };
  }

  for (const method of MUTATION_METHODS) {
    const verb = method.toLowerCase() as MutationMethodKey;
    utils[verb] = (path: string) => {
      const fullPath = joinRoutePath(prefix, path);
      const baseKey = [...keyPrefix, ...buildBranchKey(fullPath)];
      const mutationKey = (callOpts?: Pick<MutationCallOptions, "mutationKey">) =>
        callOpts?.mutationKey ?? [...baseKey, method];

      return {
        key: () => [...baseKey],
        mutationKey,
        mutationOptions: (callOpts?: MutationCallOptions<unknown>) => ({
          mutationKey: mutationKey(callOpts),
          mutationFn: createMutationFn(
            (args) => client[verb](fullPath, args),
            callOpts?.request,
            callOpts?.mapInput,
          ),
        }),
      };
    };
  }

  return utils;
}

export function createQueryUtils<TClient extends { readonly "~routes"?: Record<string, any> }>(
  options: ExistingClientOptions<TClient>,
): TanStackQueryUtils<TClient>;
export function createQueryUtils<TApp = never>(
  options?: ClientFactoryOptions,
): TanStackQueryUtils<TApp>;
export function createQueryUtils(
  options: ClientFactoryOptions | ExistingClientOptions<unknown> = {},
): TanStackQueryUtils {
  const { keyPrefix = [], ...rest } = options;
  const client = (
    "client" in options ? options.client : createClient(rest as CreateClientOptions)
  ) as RawClient;

  return createScopedUtils(client, keyPrefix, "") as TanStackQueryUtils;
}
