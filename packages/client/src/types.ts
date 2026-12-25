import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { HttpMethodName, ResponseFormat } from "@trelon/utils";

import type { FormBody, FormBodyField, FormBodyInput } from "./form-body.js";
import type { HeaderValue } from "./url.js";

export type { FormBody, FormBodyField, FormBodyInput, HttpMethodName, HeaderValue };

export type ClientMethodName = Lowercase<HttpMethodName>;

export type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type SuccessStatusCode = 200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226;

export type InferSchemaInput<T> = T extends StandardSchemaV1
  ? StandardSchemaV1.InferInput<T>
  : unknown;

export type InferSchemaOutput<T> = T extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<T>
  : unknown;

type ClientTransportOptions = {
  fetch?: typeof fetch;
  onRequest?: (req: Request) => Request | Response | Promise<Request | Response | void> | void;
  onResponse?: (res: Response, req: Request) => Response | Promise<Response | void> | void;
  init?: Omit<RequestInit, "body" | "method" | "headers">;
};

export type ClientRequestOptions = ClientTransportOptions & {
  headers?: HeaderValue;
};

export type CreateClientOptions = Omit<ClientTransportOptions, "init"> & {
  baseUrl?: string;
  headers?: HeaderValue;
};

export type ClientResponseFormat = ResponseFormat;

type BaseClientResponse = Omit<Response, "json" | "text">;

export interface ClientResponse<
  TJson = unknown,
  TFormat extends ClientResponseFormat = "json",
> extends BaseClientResponse {
  readonly _data?: TJson;
  readonly _format?: TFormat;
  json: TFormat extends "json" ? () => Promise<TJson> : never;
  text(): TFormat extends "text" | "html"
    ? Promise<TJson extends string ? TJson : string>
    : Promise<string>;
}

type UnwrapPromise<T> =
  T extends Promise<infer U>
    ? U extends PromiseLike<any>
      ? Awaited<U>
      : U
    : T extends PromiseLike<any>
      ? Awaited<T>
      : T;

export type HasRequiredKeys<T> = [T] extends [never] ? false : {} extends T ? false : true;

type ExtractReturnsSuccess<TReturns> =
  TReturns extends Record<number, any>
    ? {
        [K in keyof TReturns & SuccessStatusCode]: InferSchemaOutput<TReturns[K]>;
      }[keyof TReturns & SuccessStatusCode]
    : never;

type ExtractSingleHandlerData<T> = T extends {
  readonly _data?: infer D;
  readonly _status?: infer S;
}
  ? S extends SuccessStatusCode
    ? D
    : never
  : T extends { readonly _data?: infer D }
    ? D
    : T extends { json(): Promise<infer D> }
      ? [D] extends [never]
        ? unknown
        : [unknown] extends [D]
          ? unknown
          : D
      : unknown;

type ExtractSingleHandlerFormat<T> = T extends {
  readonly _format?: infer F;
  readonly _status?: infer S;
}
  ? S extends SuccessStatusCode
    ? F extends ClientResponseFormat
      ? F
      : "json"
    : never
  : T extends { readonly _format?: infer F }
    ? F extends ClientResponseFormat
      ? F
      : "json"
    : "json";

type ExtractHandlerFormat<TReturn> =
  UnwrapPromise<TReturn> extends infer T
    ? [T] extends [never]
      ? "json"
      : [ExtractSingleHandlerFormat<T>] extends [never]
        ? "json"
        : ExtractSingleHandlerFormat<T>
    : "json";

type ExtractHandlerData<TReturn> =
  UnwrapPromise<TReturn> extends infer T
    ? [T] extends [never]
      ? unknown
      : [ExtractSingleHandlerData<T>] extends [never]
        ? unknown
        : ExtractSingleHandlerData<T>
    : unknown;

type RouteReturns<Route> = Route extends { readonly $Infer?: { readonly Returns?: infer R } }
  ? R
  : Route extends { readonly returns?: infer R }
    ? R
    : never;

type RouteHandlerReturn<Route> = Route extends {
  readonly $Infer?: { readonly HandlerReturn?: infer HR };
}
  ? HR
  : Route extends { readonly handler?: (...args: any[]) => infer R }
    ? R
    : unknown;

type ResolveReturnsData<Returns, Fallback> = [Returns] extends [undefined | never]
  ? Fallback
  : [ExtractReturnsSuccess<Returns>] extends [never]
    ? Fallback
    : ExtractReturnsSuccess<Returns>;

export type InferredJsonOutput<Route> = ResolveReturnsData<
  RouteReturns<Route>,
  ExtractHandlerData<RouteHandlerReturn<Route>>
>;

export type InferredResponseFormat<Route> = ExtractHandlerFormat<RouteHandlerReturn<Route>>;

type RouteParamsIn<Route> = Route extends {
  readonly $Infer?: { readonly ParamsIn?: infer P };
}
  ? P
  : Route extends { readonly $Infer?: { readonly Params?: infer P } }
    ? P
    : Route extends { readonly $Infer?: { readonly Input?: { readonly params?: infer P } } }
      ? P
      : Record<string, string>;

type RouteQueryIn<Route> = Route extends {
  readonly $Infer?: { readonly QueryIn?: infer Q };
}
  ? Q
  : Route extends { readonly $Infer?: { readonly Query?: infer Q } }
    ? Q
    : Route extends { readonly $Infer?: { readonly Input?: { readonly query?: infer Q } } }
      ? Q
      : Record<string, unknown>;

type RouteBodyIn<Route> = Route extends {
  readonly $Infer?: { readonly BodyIn?: infer B };
}
  ? B
  : Route extends { readonly $Infer?: { readonly Body?: infer B } }
    ? B
    : Route extends { readonly $Infer?: { readonly Input?: { readonly body?: infer B } } }
      ? B
      : unknown;

type ParamArgOf<P> = HasRequiredKeys<P> extends true ? { param: P } : { param?: P };

type QueryArgOf<Q> = [Q] extends [Record<string, unknown>]
  ? HasRequiredKeys<Q> extends true
    ? { query: Q }
    : { query?: Q }
  : { query?: Record<string, unknown> };

type BodyArgOf<B, Method> = Method extends "GET" | "HEAD" | "OPTIONS"
  ? {}
  : [unknown] extends [B]
    ? { body?: unknown }
    : [keyof B] extends [never]
      ? { body?: unknown }
      : B extends Record<string, FormBodyField>
        ? { body: FormBodyInput<B> }
        : HasRequiredKeys<B> extends true
          ? { body: B }
          : { body?: B };

type FastExtractSingle<T> = T extends {
  readonly _data?: infer D;
  readonly _status?: infer S;
  readonly _format?: infer F;
}
  ? S extends SuccessStatusCode
    ? {
        data: D;
        format: F extends ClientResponseFormat ? F : "json";
      }
    : never
  : {
      data: ExtractSingleHandlerData<T>;
      format: ExtractSingleHandlerFormat<T>;
    };

type ExtractResponseFromInfer<Returns, HR> =
  UnwrapPromise<HR> extends infer T
    ? [T] extends [never]
      ? ClientResponse<ResolveReturnsData<Returns, unknown>, "json">
      : FastExtractSingle<T> extends infer Pair
        ? [Pair] extends [never]
          ? ClientResponse<ResolveReturnsData<Returns, unknown>, "json">
          : [Pair] extends [{ data: any; format: ClientResponseFormat }]
            ? ClientResponse<ResolveReturnsData<Returns, Pair["data"]>, Pair["format"]>
            : ClientResponse<unknown, "json">
        : ClientResponse<unknown, "json">
    : ClientResponse<unknown, "json">;

export type RouteInput<Entry, Method> = Entry extends {
  readonly $Infer?: {
    readonly ParamsIn: infer P;
    readonly QueryIn: infer Q;
    readonly BodyIn: infer B;
  };
}
  ? Simplify<ParamArgOf<P> & QueryArgOf<Q> & BodyArgOf<B, Method> & { headers?: HeaderValue }>
  : Simplify<
      ParamArgOf<RouteParamsIn<Entry>> &
        QueryArgOf<RouteQueryIn<Entry>> &
        BodyArgOf<RouteBodyIn<Entry>, Method> & { headers?: HeaderValue }
    >;

export type RouteCallArgs<Entry, Method> = Simplify<
  RouteInput<Entry, Method> & ClientTransportOptions
>;

export type ClientResponseFor<Entry> = Entry extends {
  readonly $Infer?: {
    readonly Returns: infer Returns;
    readonly HandlerReturn: infer HR;
  };
}
  ? ExtractResponseFromInfer<Returns, HR>
  : ClientResponse<InferredJsonOutput<Entry>, InferredResponseFormat<Entry>>;

export type CallArgsTuple<Entry, Method> =
  HasRequiredKeys<RouteInput<Entry, Method>> extends true
    ? [args: RouteCallArgs<Entry, Method>]
    : [args?: RouteCallArgs<Entry, Method>];

export type PathsForMethod<Routes, Method extends HttpMethodName> =
  Routes extends Record<string, any>
    ? {
        [P in keyof Routes & string]: Method extends keyof Routes[P] ? P : never;
      }[keyof Routes & string]
    : never;

export type InferRoutes<TApp> = TApp extends { readonly routes: infer R }
  ? R extends { readonly routes: infer NestedR }
    ? NestedR
    : R
  : TApp extends { readonly routeManifest: { readonly routes: infer R } }
    ? R
    : "~routes" extends keyof TApp
      ? NonNullable<TApp["~routes"]> extends Record<string, any>
        ? NonNullable<TApp["~routes"]>
        : never
      : TApp extends Record<string, any>
        ? TApp
        : never;

type PathPrefixes<P extends string> = P extends `${infer Head}/${infer Tail}`
  ? Head extends ""
    ? Tail extends ""
      ? "/"
      : PathPrefixes<Tail> extends infer Rest extends string
        ? `/${Rest}`
        : never
    : Head | `${Head}/${PathPrefixes<Tail>}`
  : P;

export type RoutePrefixes<Routes> =
  Routes extends Record<string, any> ? PathPrefixes<keyof Routes & string> : never;

export type SubRoutes<
  Routes extends Record<string, any>,
  Prefix extends string,
> = Prefix extends "/"
  ? Routes
  : {
      [
        P in keyof Routes & string as P extends Prefix
          ? "/"
          : P extends `${Prefix}/${infer Rest}`
            ? `/${Rest}`
            : never
      ]: Routes[P];
    };

type RouteMethod<Routes extends Record<string, any>, Method extends HttpMethodName> = <
  P extends PathsForMethod<Routes, Method>,
>(
  path: P,
  ...args: CallArgsTuple<Routes[P][Method], Method>
) => Promise<ClientResponseFor<Routes[P][Method]>>;

export type UntypedClientArgs = ClientRequestOptions & {
  param?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
};

type UntypedClient = {
  readonly "~routes"?: never;
  route: (prefix: string) => UntypedClient;
} & Record<
  ClientMethodName,
  (path: string, args?: UntypedClientArgs) => Promise<ClientResponse<unknown>>
>;

type TypedClient<Routes extends Record<string, any>> = {
  readonly "~routes"?: Routes;
  route: <Prefix extends RoutePrefixes<Routes>>(
    prefix: Prefix,
  ) => TypedClient<SubRoutes<Routes, Prefix>>;
} & {
  [M in HttpMethodName as Lowercase<M>]: RouteMethod<Routes, M>;
};

export type Client<TApp = never> = [TApp] extends [never]
  ? UntypedClient
  : InferRoutes<TApp> extends infer Routes
    ? [Routes] extends [never]
      ? UntypedClient
      : Routes extends Record<string, any>
        ? TypedClient<Routes>
        : UntypedClient
    : UntypedClient;

type MethodEntry<TApp, TMethod extends ClientMethodName, TPath extends string> =
  InferRoutes<TApp> extends infer Routes
    ? Routes extends Record<string, any>
      ? TPath extends keyof Routes
        ? Uppercase<TMethod> extends keyof Routes[TPath]
          ? Routes[TPath][Uppercase<TMethod>]
          : never
        : never
      : never
    : never;

export type InferRequestType<
  TApp,
  TMethod extends ClientMethodName,
  TPath extends PathsForMethod<InferRoutes<TApp>, Uppercase<TMethod>>,
> = RouteInput<MethodEntry<TApp, TMethod, TPath>, Uppercase<TMethod>>;

export type InferResponseType<
  TApp,
  TMethod extends ClientMethodName,
  TPath extends PathsForMethod<InferRoutes<TApp>, Uppercase<TMethod>>,
> =
  ClientResponseFor<MethodEntry<TApp, TMethod, TPath>> extends ClientResponse<infer O, any>
    ? O
    : never;

/** The wire format a client call resolves to — `"json"` for ordinary routes. */
export type InferResponseFormat<
  TApp,
  TMethod extends ClientMethodName,
  TPath extends PathsForMethod<InferRoutes<TApp>, Uppercase<TMethod>>,
> =
  ClientResponseFor<MethodEntry<TApp, TMethod, TPath>> extends ClientResponse<
    any,
    infer F extends ClientResponseFormat
  >
    ? F
    : never;
