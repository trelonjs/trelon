import { partialMatchKey } from "@tanstack/query-core";
import { createClient } from "@trelon/client";
import { describe, expect, it, vi } from "vitest";

import { createQueryUtils } from "../src/index.js";
import type { AppManifest } from "./fixture/routes.gen.js";

const partialMatch = (full: readonly unknown[], prefix: readonly unknown[]): boolean =>
  partialMatchKey(full as never[], prefix as never[]);

function makeClient() {
  const fetchImpl = vi.fn(
    async () =>
      new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      }),
  );
  return createClient<AppManifest>({
    baseUrl: "http://api.test",
    fetch: fetchImpl as unknown as typeof fetch,
  });
}

describe("key()", () => {
  it("returns the branch path as a partial key", () => {
    const $ = createQueryUtils({ client: makeClient() });

    expect($.key("/users")).toEqual(["users"]);
    expect($.key("/")).toEqual([]);
    expect($.key()).toEqual([]);
  });

  it("prefixes with keyPrefix", () => {
    const $ = createQueryUtils({ client: makeClient(), keyPrefix: ["trelon"] });

    expect($.key("/users")).toEqual(["trelon", "users"]);
    expect($.key()).toEqual(["trelon"]);
  });

  it("is a prefix of every full key beneath the branch", () => {
    const $ = createQueryUtils({ client: makeClient() });

    const prefix = $.key("/users");
    const full = $.get("/users").queryKey({ query: { page: "1" } });

    expect(partialMatch(full, prefix)).toBe(true);
  });

  it("works on the leaf too, matching its query key", () => {
    const $ = createQueryUtils({ client: makeClient() });

    const leafPrefix = $.get("/users").key();
    const full = $.get("/users").queryKey();

    expect(partialMatch(full, leafPrefix)).toBe(true);
  });

  it("keeps a dynamic segment's position so the branch key prefixes its query key", () => {
    const $ = createQueryUtils({ client: makeClient() });

    const prefix = $.get("/users/:id").key();
    const full = $.get("/users/:id").queryKey({ param: { id: "u1" } });

    expect(prefix).toEqual(["users", ["id"]]);
    expect(partialMatch(full, prefix)).toBe(true);
    expect(full).toEqual(["users", ["id", "u1"], "GET"]);
  });

  it("handles routes with a literal `key` segment without collision", async () => {
    const captured: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      captured.push(typeof input === "string" ? input : input.toString());
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      });
    });
    const manifest = {
      routes: {
        "/key": { GET: {} },
        "/users/key": { GET: {} },
      },
    } as const;
    const $ = createQueryUtils<typeof manifest>({
      baseUrl: "http://api.test",
      fetch: fetchImpl as unknown as typeof fetch,
    });

    expect($.key("/key")).toEqual(["key"]);
    expect($.get("/key").queryKey()).toEqual(["key", "GET"]);
    expect($.key("/users/key")).toEqual(["users", "key"]);
    expect($.get("/users/key").queryKey()).toEqual(["users", "key", "GET"]);

    await expect($.get("/users/key").queryOptions().queryFn({})).resolves.toEqual({ ok: true });
    expect(captured).toEqual(["http://api.test/users/key"]);
  });
});

describe("mutationKey()", () => {
  it("returns the default key mutationOptions uses", () => {
    const $ = createQueryUtils({ client: makeClient() });

    expect($.post("/users").mutationKey()).toEqual(["users", "POST"]);
    expect($.post("/users").mutationOptions().mutationKey).toEqual($.post("/users").mutationKey());
  });

  it("honours an explicit override", () => {
    const $ = createQueryUtils({ client: makeClient() });

    expect($.post("/users").mutationKey({ mutationKey: ["custom"] })).toEqual(["custom"]);
  });

  it("is undefined on query verbs", () => {
    const $ = createQueryUtils({ client: makeClient() });

    expect(($.get("/users") as unknown as Record<string, unknown>).mutationKey).toBeUndefined();
  });

  it("prefixes dynamic mutationKey() with key(path)", () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          headers: { "content-type": "application/json" },
        }),
    );
    const dynamicManifest = {
      routes: { "/users/:id": { DELETE: {} } },
    } as const;
    const $ = createQueryUtils<typeof dynamicManifest>({
      baseUrl: "http://api.test",
      fetch: fetchImpl as unknown as typeof fetch,
    });

    const prefix = $.key("/users/:id");
    const key = $.delete("/users/:id").mutationKey();

    expect(key).toEqual(["users", ["id"], "DELETE"]);
    expect(partialMatch(key, prefix)).toBe(true);
  });
});
