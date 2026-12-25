import { createClient } from "@trelon/client";
import type {
  ClientResponse,
  ClientResponseFor,
  CreateClientOptions,
  HttpMethodName,
  InferRoutes,
  PathsForMethod,
  RouteInput,
  RoutePrefixes,
  SafeData,
  SubRoutes,
  UntypedClientArgs,
} from "@trelon/client";
import { CLIENT_PREFIX_KEY, type HasRequiredKeys } from "@trelon/client/internal";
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

type ExpectedHookMethod = Exclude<HttpMethodName, "OPTIONS">;
type AssertTrue<T extends true> = T;
type _MethodPartitionIsExhaustive = AssertTrue<
  [ExpectedHookMethod] extends [QueryHttpMethod | MutationHttpMethod]
    ? [QueryHttpMethod | MutationHttpMethod] extends [ExpectedHookMethod]
      ? true
      : false
    : false
>;

export type QueryMethodKey = Lowercase<QueryHttpMethod>;
export type MutationMethodKey = Lowercase<MutationHttpMethod>;

export type AdapterOutput<TResponse> = SafeData<Promise<TResponse>>;

export type AdapterQueryOutput<TResponse> = QueryValue<AdapterOutput<TResponse>>;

export type QueryArgs<TInput> =
  HasRequiredKeys<TInput> extends true
    ? [input: TInput, options?: QueryCallOptions]
    : [input?: TInput, options?: QueryCallOptions];

export type QueryCallOptions = {
  scope?: readonly unknown[];
};

export type MutationArgs<TVariables> = [options?: MutationCallOptions<TVariables>];

export type MutationCallOptions<TVariables = ClientInput> = {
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

type UntypedQueryMethod = (path: string) => QueryLeaf<ClientInput, ClientResponse<unknown>>;
type UntypedMutationMethod = (path: string) => MutationLeaf<ClientInput, ClientResponse<unknown>>;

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
  baseRoutePrefix: string,
  prefix: string,
): Record<string, unknown> {
  const fullPrefix = baseRoutePrefix ? joinRoutePath(baseRoutePrefix, prefix) : prefix;
  const utils: Record<string, unknown> = {
    key: (path?: string) => [
      ...keyPrefix,
      ...buildBranchKey(path ? joinRoutePath(fullPrefix, path) : fullPrefix),
    ],
    route: (nextPrefix: string) =>
      createScopedUtils(client, keyPrefix, baseRoutePrefix, joinRoutePath(prefix, nextPrefix)),
  };

  for (const method of QUERY_METHODS) {
    const verb = method.toLowerCase() as QueryMethodKey;
    utils[verb] = (path: string) => {
      const clientPath = joinRoutePath(prefix, path);
      const keyPath = baseRoutePrefix ? joinRoutePath(baseRoutePrefix, clientPath) : clientPath;
      const baseKey = [...keyPrefix, ...buildBranchKey(keyPath)];
      const queryKey = (input?: ClientInput, callOpts?: QueryCallOptions): readonly unknown[] => [
        ...keyPrefix,
        ...buildQueryKey(keyPath, input, method),
        ...(callOpts?.scope ?? []),
      ];

      return {
        key: () => [...baseKey],
        queryKey,
        queryOptions: (input?: ClientInput, callOpts?: QueryCallOptions) => ({
          queryKey: queryKey(input, callOpts),
          queryFn: createQueryFn((args) => client[verb](clientPath, args), input),
        }),
      };
    };
  }

  for (const method of MUTATION_METHODS) {
    const verb = method.toLowerCase() as MutationMethodKey;
    utils[verb] = (path: string) => {
      const clientPath = joinRoutePath(prefix, path);
      const keyPath = baseRoutePrefix ? joinRoutePath(baseRoutePrefix, clientPath) : clientPath;
      const baseKey = [...keyPrefix, ...buildBranchKey(keyPath)];
      const mutationKey = (callOpts?: Pick<MutationCallOptions, "mutationKey">) =>
        callOpts?.mutationKey ?? [...baseKey, method];

      return {
        key: () => [...baseKey],
        mutationKey,
        mutationOptions: (callOpts?: MutationCallOptions<unknown>) => ({
          mutationKey: mutationKey(callOpts),
          mutationFn: createMutationFn(
            (args) => client[verb](clientPath, args),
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
  ) as RawClient & { [CLIENT_PREFIX_KEY]?: string };
  const clientRoutePrefix = client[CLIENT_PREFIX_KEY] ?? "";

  return createScopedUtils(client, keyPrefix, clientRoutePrefix, "") as TanStackQueryUtils;
}
