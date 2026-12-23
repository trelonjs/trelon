import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";
import { describe, expectTypeOf, it } from "vitest";

import { createClient, type InferRequestType, type InferResponseType } from "../src/index.js";
import { mockSchema } from "./helpers.js";

describe("client type inference tests", () => {
  const userSchema = mockSchema<{ name: string; age?: number }, { name: string; age: number }>({
    name: "Alice",
    age: 30,
  });

  const querySchema = mockSchema<{ page?: string }, { page: number }>({
    page: 1,
  });

  const paramSchema = mockSchema<{ id: string }, { id: number }>({
    id: 123,
  });

  const returnSchema = mockSchema<{ success: boolean; user: { name: string } }>({
    success: true,
    user: { name: "Alice" },
  });

  const getUsersRoute = t
    .get("/users")
    .query(querySchema)
    .handler(async () => json({ users: [{ id: 1, name: "Alice" }] }));

  const getUserByIdRoute = t
    .get("/users/:id")
    .params(paramSchema)
    .returns({ 200: returnSchema })
    .handler(async () => json({ success: true, user: { name: "Alice" } }));

  const userPostsRoute = t
    .get("/users/:id/posts")
    .params(paramSchema)
    .handler(async () => json({ posts: ["hello"] }));

  const usersArchiveRoute = t.get("/users-archive").handler(async () => json({ archived: true }));

  const createUserRoute = t
    .post("/users")
    .body(userSchema)
    .handler(async ({ req }) => json({ created: true, name: req.body?.name ?? "" }));

  const rootRoute = t.get("/").handler(async () => json({ version: "1.0.0" }));
  const hyphenRoute = t
    .get("/annual-report")
    .handler(async () => json({ kind: "hyphen" as const }));
  const underscoreRoute = t
    .get("/annual_report")
    .handler(async () => json({ kind: "underscore" as const }));

  const manifest = {
    layouts: {},
    routes: {
      "/": { GET: rootRoute },
      "/users": { GET: getUsersRoute, POST: createUserRoute },
      "/users/:id": { GET: getUserByIdRoute },
      "/users/:id/posts": { GET: userPostsRoute },
      "/users-archive": { GET: usersArchiveRoute },
      "/annual-report": { GET: hyphenRoute },
      "/annual_report": { GET: underscoreRoute },
    },
  } as const;

  it("verifies compile-time type validation of client methods", () => {
    const api = createClient<typeof manifest>({ baseUrl: "http://localhost:3000" });

    // 1. Root route inference
    type RootReturn = InferResponseType<typeof api, "get", "/">;
    expectTypeOf<RootReturn>().toEqualTypeOf<{ version: string }>();

    // 2. /users GET route with query and json() return inference
    type GetUsersReturn = InferResponseType<typeof api, "get", "/users">;
    expectTypeOf<GetUsersReturn>().toEqualTypeOf<{ users: { id: number; name: string }[] }>();

    type GetUsersArgs = InferRequestType<typeof api, "get", "/users">;
    expectTypeOf<{ page?: string }>().toMatchTypeOf<NonNullable<GetUsersArgs>["query"]>();

    // 3. /users POST route with typed body input
    type CreateUserArgs = InferRequestType<typeof api, "post", "/users">;
    expectTypeOf<{ name: string; age?: number }>().toMatchTypeOf<CreateUserArgs["body"]>();

    type CreateUserReturn = InferResponseType<typeof api, "post", "/users">;
    expectTypeOf<CreateUserReturn>().toEqualTypeOf<{ created: boolean; name: string }>();

    // 4. /users/:id GET route with .returns({ 200 }) schema override
    type GetUserByIdReturn = InferResponseType<typeof api, "get", "/users/:id">;
    expectTypeOf<GetUserByIdReturn>().toEqualTypeOf<{ success: boolean; user: { name: string } }>();

    type GetUserByIdArgs = InferRequestType<typeof api, "get", "/users/:id">;
    expectTypeOf<{ id: string }>().toMatchTypeOf<GetUserByIdArgs["param"]>();

    // 5. Distinct types for hyphenated vs underscored routes
    expectTypeOf<InferResponseType<typeof api, "get", "/annual-report">>().toEqualTypeOf<{
      kind: "hyphen";
    }>();
    expectTypeOf<InferResponseType<typeof api, "get", "/annual_report">>().toEqualTypeOf<{
      kind: "underscore";
    }>();

    // 6. InferRequestType excludes transport options
    expectTypeOf<GetUserByIdArgs>().not.toHaveProperty("init");
    expectTypeOf<GetUserByIdArgs>().not.toHaveProperty("fetch");
    expectTypeOf<GetUserByIdArgs>().not.toHaveProperty("onRequest");
    expectTypeOf<GetUserByIdArgs>().not.toHaveProperty("onResponse");

    // 7. Works directly against the manifest type too
    expectTypeOf<InferResponseType<typeof manifest, "get", "/annual_report">>().toEqualTypeOf<{
      kind: "underscore";
    }>();

    // 8. Required input guards and verb filtering still hold
    const check = () => {
      // @ts-expect-error - missing required param
      void api.get("/users/:id");
      // @ts-expect-error - transport options do not satisfy required param
      void api.get("/users/:id", { init: { cache: "no-store" } });
      // @ts-expect-error - /users/:id has no POST handler
      void api.post("/users/:id", { param: { id: "1" } });
      // @ts-expect-error - GET does not accept a body
      void api.get("/users", { body: { nope: true } });
      // Valid: required param + transport options merged in one 2nd arg
      void api.get("/users/:id", { param: { id: "1" }, init: { cache: "no-store" } });
      // Valid: optional input route accepts transport options alone or no 2nd arg
      void api.get("/users");
      void api.get("/users", { init: { cache: "no-store" } });

      // 9. Sub-clients slice prefixes, reject unknown prefixes, and keep prefix params required
      const users = api.route("/users");
      void users.get("/");
      void users.get("/:id", { param: { id: "1" } });
      // @ts-expect-error - /users-archive must not match /users prefix
      void users.get("-archive");
      // @ts-expect-error - unknown prefix
      void api.route("/missing");

      const user = api.route("/users/:id");
      // @ts-expect-error - prefix param `id` is required at call site
      void user.get("/posts");
      void user.get("/posts", { param: { id: "1" } });

      const userPosts = user.route("/posts");
      // @ts-expect-error - prefix param `id` stays required across nested route()
      void userPosts.get("/");
      void userPosts.get("/", { param: { id: "1" } });
    };
    void check;

    expectTypeOf<InferResponseType<typeof api, "get", "/users/:id/posts">>().toEqualTypeOf<{
      posts: string[];
    }>();
  });
});
