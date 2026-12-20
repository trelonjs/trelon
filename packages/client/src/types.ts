import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ResponseFormat } from "@trelon/utils";

import type { HttpMethodName } from "./constants.js";
import type { FormBody, FormBodyField, FormBodyInput } from "./form-body.js";
import type { HeaderValue } from "./url.js";

export type { FormBody, FormBodyField, FormBodyInput, HttpMethodName, HeaderValue };

export type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type SuccessStatusCode = 200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226;

export type InferSchemaInput<T> = T extends StandardSchemaV1
  ? StandardSchemaV1.InferInput<T>
  : unknown;

export type InferSchemaOutput<T> = T extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<T>
  : unknown;

type SharedClientOptions = {
  headers?: HeaderValue;
  fetch?: typeof fetch;
  onRequest?: (req: Request) => Request | Response | Promise<Request | Response | void> | void;
  onResponse?: (res: Response, req: Request) => Response | Promise<Response | void> | void;
};

export type ClientRequestOptions = SharedClientOptions & { init?: RequestInit };

export type CreateClientOptions = SharedClientOptions & { baseUrl?: string };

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

type HasRequiredKeys<T> = [T] extends [never] ? false : {} extends T ? false : true;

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

type ParamArg<Route> = ParamArgOf<RouteParamsIn<Route>>;

type QueryArg<Route> = QueryArgOf<RouteQueryIn<Route>>;

type BodyArg<Route, Method> = BodyArgOf<RouteBodyIn<Route>, Method>;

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

type MethodFn<Args, Res> =
  HasRequiredKeys<Args> extends true
    ? (args: Args, options?: ClientRequestOptions) => Promise<Res>
    : (args?: Args, options?: ClientRequestOptions) => Promise<Res>;

export type ClientArgsFor<Route, Method> = ParamArg<Route> &
  QueryArg<Route> &
  BodyArg<Route, Method> & { headers?: HeaderValue };

export type ClientMethodReturn<Route> = Promise<
  ClientResponse<InferredJsonOutput<Route>, InferredResponseFormat<Route>>
>;

type FastClientMethodFn<P, Q, B, Returns, HR, Method> =
  Simplify<
    ParamArgOf<P> & QueryArgOf<Q> & BodyArgOf<B, Method> & { headers?: HeaderValue }
  > extends infer Args
    ? MethodFn<Args, ExtractResponseFromInfer<Returns, HR>>
    : never;

export type ClientMethodFn<Entry, Method> = Entry extends {
  readonly $Infer?: {
    readonly ParamsIn: infer P;
    readonly QueryIn: infer Q;
    readonly BodyIn: infer B;
    readonly Returns: infer Returns;
    readonly HandlerReturn: infer HR;
  };
}
  ? FastClientMethodFn<P, Q, B, Returns, HR, Method>
  : ClientArgsFor<Entry, Method> extends infer Args
    ? MethodFn<Args, ClientResponse<InferredJsonOutput<Entry>, InferredResponseFormat<Entry>>>
    : never;

type MethodToClientKey = {
  [K in HttpMethodName]: `$${Lowercase<K>}`;
};

export type ClientMethods<Methods> = {
  [M in keyof Methods & HttpMethodName as MethodToClientKey[M]]: ClientMethodFn<Methods[M], M>;
};

type ReplaceHyphens<S extends string> = S extends `${infer A}-${infer B}`
  ? `${A}_${ReplaceHyphens<B>}`
  : S;

type SegmentKey<Segment extends string> = Segment extends `:${infer Name}`
  ? `_${Name}` | `:${Name}`
  : Segment extends "*"
    ? "_splat" | "*"
    : Segment extends `.${infer DotName}`
      ? `$${ReplaceHyphens<DotName>}` | Segment
      : Segment extends `${string}-${string}`
        ? ReplaceHyphens<Segment> | Segment
        : Segment;

type ChainNode<Remaining extends string, Leaf> = Remaining extends ""
  ? Leaf
  : Remaining extends `${infer Segment}/${infer Rest}`
    ? Segment extends ""
      ? ChainNode<Rest, Leaf>
      : { [K in SegmentKey<Segment>]: ChainNode<Rest, Leaf> }
    : { [K in SegmentKey<Remaining>]: Leaf };

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (
  value: infer I,
) => void
  ? I
  : never;

export type InferRoutes<TApp> = TApp extends { routes: infer R }
  ? R extends { routes: infer NestedR }
    ? NestedR
    : R
  : TApp extends { routeManifest: { routes: infer R } }
    ? R
    : TApp extends Record<string, any>
      ? TApp
      : never;

type ClientFromRoutes<Routes extends Record<string, any>> = {
  [Path in keyof Routes & string]: ClientMethods<Routes[Path]>;
} & UnionToIntersection<
  {
    [Path in keyof Routes & string]: ChainNode<
      Path extends `/${infer R}` ? R : Path,
      ClientMethods<Routes[Path]>
    >;
  }[keyof Routes & string]
>;

export type Client<TApp = never> = [TApp] extends [never]
  ? Record<string, any>
  : InferRoutes<TApp> extends infer Routes
    ? [Routes] extends [never]
      ? Record<string, any>
      : Routes extends Record<string, any>
        ? ClientFromRoutes<Routes>
        : Record<string, any>
    : Record<string, any>;

type AnyClientResponse = ClientResponse<any, ClientResponseFormat>;

export type InferRequestType<T> = T extends (
  args: infer R,
  options?: ClientRequestOptions,
) => Promise<AnyClientResponse>
  ? R
  : T extends (args?: infer R, options?: ClientRequestOptions) => Promise<AnyClientResponse>
    ? R
    : never;

export type InferResponseType<T> = T extends (
  ...args: any[]
) => Promise<ClientResponse<infer O, any>>
  ? O
  : T extends (...args: any[]) => Promise<Response>
    ? unknown
    : never;

/** The wire format a client method resolves to — `"json"` for ordinary routes. */
export type InferResponseFormat<T> = T extends (
  ...args: any[]
) => Promise<ClientResponse<any, infer F extends ClientResponseFormat>>
  ? F
  : never;
