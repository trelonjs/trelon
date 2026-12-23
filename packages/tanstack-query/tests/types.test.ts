import { createClient, type ClientResponse, type InferRequestType } from "@trelon/client";
import { describe, expectTypeOf, it } from "vitest";

import {
  createQueryUtils,
  type AdapterOutput,
  type AdapterQueryOutput,
  type TrelonQueryOptions,
} from "../src/index.js";
import type { AppManifest } from "./fixture/routes.gen.js";

const api = createClient<AppManifest>({ baseUrl: "http://api.test" });
const $ = createQueryUtils<AppManifest>({ baseUrl: "http://api.test" });

describe("queryOptions payloads", () => {
  it("carries the handler's response payload", () => {
    const options = $.get("/users").queryOptions();
    type Payload = Awaited<ReturnType<typeof options.queryFn>>;

    expectTypeOf<Payload>().toEqualTypeOf<{ users: { id: number; name: string }[] }>();
    expectTypeOf(options).toMatchTypeOf<TrelonQueryOptions<Payload>>();
  });

  it("stays available on a non-JSON route", () => {
    const options = $.get("/text").queryOptions({ query: { page: "1" } });
    type Payload = Awaited<ReturnType<typeof options.queryFn>>;

    expectTypeOf<Payload>().toEqualTypeOf<string>();
    expectTypeOf($.get("/text").queryKey).toBeCallableWith({ query: { page: "1" } });
  });

  it("derives decoded payload types for binary and empty routes", () => {
    type BufferRes = ClientResponse<ArrayBuffer | Uint8Array, "binary">;
    type EmptyRes = ClientResponse<null, "json">;
    type RedirectRes = ClientResponse<null, "redirect">;

    expectTypeOf<AdapterOutput<BufferRes>>().toEqualTypeOf<Blob>();
    expectTypeOf<AdapterOutput<EmptyRes>>().toEqualTypeOf<null | undefined>();
    expectTypeOf<AdapterOutput<RedirectRes>>().toEqualTypeOf<undefined>();
  });

  it("widens only empty query payloads to null", () => {
    type PlainRes = ClientResponse<{ ok: boolean }, "json">;
    type EmptyRes = ClientResponse<null, "json">;

    expectTypeOf<AdapterQueryOutput<EmptyRes>>().toEqualTypeOf<null>();
    expectTypeOf<AdapterQueryOutput<PlainRes>>().toEqualTypeOf<{ ok: boolean }>();
    expectTypeOf<AdapterOutput<EmptyRes>>().toEqualTypeOf<null | undefined>();
  });

  it("carries payloads through dynamic segments", () => {
    const options = $.get("/users/:id").queryOptions({ param: { id: "u1" } });
    type Payload = Awaited<ReturnType<typeof options.queryFn>>;

    expectTypeOf<Payload>().toEqualTypeOf<{ id: string; email: string }>();
    // @ts-expect-error - `email` is the only address field on this payload
    const wrong: Payload = { phone: "123" };
    void wrong;
  });
});

describe("input enforcement", () => {
  it("requires input when the route has required path params", () => {
    // @ts-expect-error - `param.id` is required for /users/:id
    $.get("/users/:id").queryKey();
  });

  it("accepts input that satisfies the route schemas", () => {
    expectTypeOf($.get("/users/:id").queryKey).toBeCallableWith({ param: { id: "u1" } });
    expectTypeOf($.get("/users").queryKey).toBeCallableWith({ query: { page: "2" } });
  });
});

describe("mutationOptions", () => {
  it("uses the route's pure input (without transport options) as the variables type", () => {
    const options = $.post("/users").mutationOptions();
    type Variables = Parameters<typeof options.mutationFn>[0];

    expectTypeOf<Variables>().toEqualTypeOf<InferRequestType<typeof api, "post", "/users">>();
    expectTypeOf<Variables>().not.toHaveProperty("init");
    expectTypeOf<Variables>().not.toHaveProperty("fetch");
  });

  it("carries the response type into the mutation result", () => {
    const options = $.post("/users").mutationOptions();
    type Payload = Awaited<ReturnType<typeof options.mutationFn>>;

    expectTypeOf<Payload>().toEqualTypeOf<{ created: boolean; name: string }>();
  });

  it("infers caller variables from mapInput", () => {
    const options = $.post("/users").mutationOptions({
      mapInput: (variables: { name: string }) => ({ body: variables }),
    });

    expectTypeOf(options.mutationFn).toBeCallableWith({ name: "Ann" }, {});
  });
});

describe("leaf shape", () => {
  it("has no query helpers on mutation verbs", () => {
    // @ts-expect-error - post is a mutation; queryOptions is not exposed
    void $.post("/users").queryOptions;
  });

  it("restricts paths by HTTP method", () => {
    // @ts-expect-error - /users/:id has no POST handler
    void $.post("/users/:id");
  });
});

describe("key() typing", () => {
  it("exists on root and leaves", () => {
    expectTypeOf($.key).toBeFunction();
    expectTypeOf($.get("/users").key).toBeFunction();
    expectTypeOf($.post("/users").key).toBeFunction();
  });

  it("returns a readonly key", () => {
    expectTypeOf($.key("/users")).toEqualTypeOf<readonly unknown[]>();
  });
});

describe("client factory form", () => {
  it("accepts a pre-built client and keeps its exact type", () => {
    const decorated = createQueryUtils({ client: api });
    const options = decorated.get("/users/:id").queryOptions({ param: { id: "u1" } });
    type Payload = Awaited<ReturnType<typeof options.queryFn>>;

    expectTypeOf<Payload>().toEqualTypeOf<{ id: string; email: string }>();
  });

  it("rejects mixing the two forms", () => {
    // @ts-expect-error - `baseUrl` belongs to the factory branch, not the client branch
    createQueryUtils({ client: api, baseUrl: "http://api.test" });
  });
});

describe("route() sub-clients", () => {
  it("slices route paths and enforces prefix params at the call site", () => {
    const user = $.route("/users/:id");
    // @ts-expect-error - prefix param `id` is required at call site
    void user.get("/").queryKey();
    const options = user.get("/").queryOptions({ param: { id: "u1" } });
    type Payload = Awaited<ReturnType<typeof options.queryFn>>;
    expectTypeOf<Payload>().toEqualTypeOf<{ id: string; email: string }>();

    const users = $.route("/users");
    expectTypeOf(users.post("/").mutationKey()).toEqualTypeOf<readonly unknown[]>();
    // @ts-expect-error - unknown prefix
    void $.route("/missing");
  });

  it("rejects transport options on untyped query and mutation helpers", () => {
    const untyped = createQueryUtils({ baseUrl: "http://api.test" });
    // @ts-expect-error - transport options are factory-only
    void untyped.get("/users").queryOptions({ fetch: globalThis.fetch });
    const mutation = untyped.post("/users").mutationOptions();
    type Variables = Parameters<typeof mutation.mutationFn>[0];
    expectTypeOf<Variables>().not.toHaveProperty("fetch");
    expectTypeOf<Variables>().not.toHaveProperty("init");
  });
});

describe("mutationKey() typing", () => {
  it("exists on mutation verbs only", () => {
    expectTypeOf($.post("/users").mutationKey).toBeFunction();
    // @ts-expect-error - get is a query; mutationKey is not exposed
    void $.get("/users").mutationKey;
  });

  it("returns a readonly key", () => {
    expectTypeOf($.post("/users").mutationKey()).toEqualTypeOf<readonly unknown[]>();
  });
});
