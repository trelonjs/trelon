import type { QueryKey, MutationOptions, QueryOptions } from "@tanstack/query-core";
import { describe, expectTypeOf, it } from "vitest";

import { createQueryUtils } from "../src/index.js";
import type { AppManifest } from "./fixture/routes.gen.js";

const $ = createQueryUtils<AppManifest>({ baseUrl: "http://api.test" });

describe("@tanstack/query-core compatibility", () => {
  it("queryOptions satisfies QueryOptions", () => {
    const options = $.get("/users").queryOptions({ query: { page: "1" } });

    const typed: QueryOptions<{ users: { id: number; name: string }[] }> = options;
    void typed;

    expectTypeOf<typeof options.queryKey>().toMatchTypeOf<QueryKey>();
  });

  it("queryOptions satisfies QueryOptions for dynamic segments", () => {
    const options = $.get("/users/:id").queryOptions({ param: { id: "u1" } });

    const typed: QueryOptions<{ id: string; email: string }> = options;
    void typed;
  });

  it("mutationOptions satisfies MutationOptions", () => {
    const options = $.post("/users").mutationOptions();

    const typed: MutationOptions<
      { created: boolean; name: string },
      Error,
      { body: { name: string } }
    > = options;
    void typed;

    expectTypeOf<typeof options.mutationKey>().toMatchTypeOf<QueryKey>();
  });

  it("works as a queryClient.fetchQuery options bag", () => {
    const options = $.get("/users").queryOptions();
    type Context = Parameters<typeof options.queryFn>[0];

    expectTypeOf<Context>().toHaveProperty("signal");
  });
});
