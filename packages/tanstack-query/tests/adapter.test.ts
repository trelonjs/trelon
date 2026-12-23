import { createClient } from "@trelon/client";
import { describe, expect, it, vi } from "vitest";

import { TrelonQueryError, buildQueryKey, createQueryUtils } from "../src/index.js";

type Captured = { url: string; init: RequestInit | undefined };

const manifest = {
  routes: {
    "/": { GET: {} },
    "/users": { GET: {}, POST: {} },
    "/users/:id": { GET: {} },
    "/files/*": { GET: {} },
    "/search": { GET: {}, QUERY: {} },
    "/.well-known/jwks": { GET: {} },
    "/_health": { GET: {} },
    "/annual-report": { GET: {} },
    "/annual_report": { GET: {} },
  },
} as const;

function makeClient(responder: (url: string) => Response, captured: Captured[] = []) {
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    captured.push({ url, init });
    return responder(url);
  });

  const client = createClient<typeof manifest>({
    baseUrl: "http://api.test",
    fetch: fetchImpl as unknown as typeof fetch,
  });

  return { client, captured, fetchImpl };
}

const jsonOk = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("buildQueryKey", () => {
  it("uses literal path segments", () => {
    expect(buildQueryKey("/users")).toEqual(["users"]);
  });

  it("keeps dynamic segments in place instead of appending them at the end", () => {
    expect(buildQueryKey("/users/:id/posts")).toEqual(["users", ["id"], "posts"]);
    expect(buildQueryKey("/users/:id/posts", { param: { id: "u1" } })).toEqual([
      "users",
      ["id", "u1"],
      "posts",
    ]);
  });

  it("keeps dynamic segments in place and appends extra params in sorted order", () => {
    const key = buildQueryKey("/users/:id", { param: { zeta: 1, id: "u1" } });
    expect(key).toEqual(["users", ["id", "u1"], ["zeta", "1"]]);
  });

  it("keeps the splat segment in place with its bound _splat value", () => {
    expect(buildQueryKey("/files/*", { param: { _splat: "a/b.txt" } })).toEqual([
      "files",
      ["_splat", "a/b.txt"],
    ]);
    expect(buildQueryKey("/files/*", { param: { "*": "a/b.txt" } })).toEqual([
      "files",
      ["_splat"],
      ["*", "a/b.txt"],
    ]);
  });

  it("keeps underscores, hyphens, dots, and leading underscores distinct", () => {
    expect(buildQueryKey("/annual-report")).toEqual(["annual-report"]);
    expect(buildQueryKey("/annual_report")).toEqual(["annual_report"]);
    expect(buildQueryKey("/.well-known/jwks")).toEqual([".well-known", "jwks"]);
    expect(buildQueryKey("/_health")).toEqual(["_health"]);
  });

  it("is stable regardless of object key order", () => {
    const a = buildQueryKey("/users", { query: { page: 1, sort: "name" } });
    const b = buildQueryKey("/users", { query: { sort: "name", page: 1 } });
    expect(a).toEqual(b);
  });

  it("includes body for mutation-shaped key segments", () => {
    expect(buildQueryKey("/users", { body: { name: "Ann" } })).toEqual([
      "users",
      { body: { name: "Ann" } },
    ]);
  });

  it("keeps distinct JSON bodies distinct", () => {
    expect(buildQueryKey("/search", { body: [[], 1] })).not.toEqual(
      buildQueryKey("/search", { body: [1] }),
    );
    expect(buildQueryKey("/search", { body: {} })).not.toEqual(
      buildQueryKey("/search", { body: [] }),
    );
  });

  it("preserves the object-body key representation", () => {
    expect(buildQueryKey("/search", { body: { b: 1, a: 2 } })).toEqual([
      "search",
      { body: { a: 2, b: 1 } },
    ]);
  });

  it("keys the query facet as the client serializes it", () => {
    const withoutQuery = buildQueryKey("/search");

    expect(buildQueryKey("/search", { query: {} })).toEqual(withoutQuery);
    expect(buildQueryKey("/search", { query: { page: undefined } })).toEqual(withoutQuery);
    expect(buildQueryKey("/search", { query: { page: null } })).toEqual(withoutQuery);
    expect(buildQueryKey("/search", { query: { tags: [] } })).toEqual(withoutQuery);

    for (const query of [{ page: 0 }, { flag: false }, { q: "" }]) {
      expect(buildQueryKey("/search", { query })).not.toEqual(withoutQuery);
    }
  });

  it("never disagrees with the URL the client actually sends", async () => {
    const when = new Date("2024-01-01T00:00:00.000Z");
    const inputs: Record<string, unknown>[] = [
      { query: { page: 1 } },
      { query: { page: "1" } },
      { query: { since: when } },
      { query: { since: when.toISOString() } },
      { query: { page: null } },
      { query: { page: undefined } },
      { query: {} },
      { query: { tags: [] } },
      { query: { tags: ["a"] } },
      { query: { flag: false } },
      { query: { q: "" } },
      { query: { obj: {} } },
      {},
    ];

    const rows = await Promise.all(
      inputs.map(async (input) => {
        const { client, captured } = makeClient(() => jsonOk({}));
        await client.get("/search", input);
        return {
          input: JSON.stringify(input),
          key: JSON.stringify(buildQueryKey("/search", input, "GET")),
          url: captured[0]?.url ?? "",
        };
      }),
    );

    const mismatches: string[] = [];
    for (const a of rows) {
      for (const b of rows) {
        if ((a.url === b.url) !== (a.key === b.key)) {
          mismatches.push(
            `sameUrl=${a.url === b.url} sameKey=${a.key === b.key}: ${a.input} vs ${b.input}`,
          );
        }
      }
    }

    expect(mismatches).toEqual([]);
  });
});

describe("createQueryUtils", () => {
  it("exposes queryKey and queryOptions on get", () => {
    const { client } = makeClient(() => jsonOk({ users: [] }));
    const $ = createQueryUtils({ client });

    expect($.get("/users").queryKey({ query: { page: 1 } })).toEqual([
      "users",
      "GET",
      { query: { page: "1" } },
    ]);
    expect(typeof $.get("/users").queryOptions).toBe("function");
  });

  it("does not expose query helpers on mutation verbs", () => {
    const { client } = makeClient(() => jsonOk({}));
    const $ = createQueryUtils({ client });

    const leaf = $.post("/users") as unknown as Record<string, unknown>;
    expect(leaf.queryKey).toBeUndefined();
    expect(leaf.queryOptions).toBeUndefined();
    expect(typeof leaf.mutationKey).toBe("function");
    expect(typeof leaf.mutationOptions).toBe("function");
  });

  it("keeps GET and QUERY cache keys distinct on the same path", () => {
    const { client } = makeClient(() => jsonOk({}));
    const $ = createQueryUtils({ client });
    const input = { query: { q: "x" } };

    const get = $.get("/search").queryKey(input);
    const query = $.query("/search").queryKey(input);

    expect(get).not.toEqual(query);
    expect(get.slice(0, 1)).toEqual(["search"]);
    expect(query.slice(0, 1)).toEqual(["search"]);
  });

  it("distinguishes /annual-report, /annual_report, /.well-known/jwks, and /_health", async () => {
    const { client, captured } = makeClient(() => jsonOk({ ok: true }));
    const $ = createQueryUtils({ client });

    expect($.get("/annual-report").queryKey()).toEqual(["annual-report", "GET"]);
    expect($.get("/annual_report").queryKey()).toEqual(["annual_report", "GET"]);
    expect($.get("/.well-known/jwks").queryKey()).toEqual([".well-known", "jwks", "GET"]);
    expect($.get("/_health").queryKey()).toEqual(["_health", "GET"]);

    await $.get("/annual-report").queryOptions().queryFn({});
    await $.get("/annual_report").queryOptions().queryFn({});
    await $.get("/.well-known/jwks").queryOptions().queryFn({});
    await $.get("/_health").queryOptions().queryFn({});

    expect(captured.map((c) => c.url)).toEqual([
      "http://api.test/annual-report",
      "http://api.test/annual_report",
      "http://api.test/.well-known/jwks",
      "http://api.test/_health",
    ]);
  });

  it("distinguishes an absent body from false, 0, null, empty string, and empty containers", () => {
    const { client } = makeClient(() => jsonOk({}));
    const $ = createQueryUtils({ client });

    const absent = $.query("/search").queryKey();
    const keys = [false, 0, null, "", {}, []].map((body) => $.query("/search").queryKey({ body }));

    for (const key of keys) expect(key).not.toEqual(absent);
    expect(new Set(keys.map((key) => JSON.stringify(key))).size).toBe(keys.length);
    expect($.query("/search").queryKey({ body: { q: "x" } })).toContainEqual({
      body: { q: "x" },
    });
  });

  it("returns the parsed JSON payload from queryFn", async () => {
    const { client, captured } = makeClient(() => jsonOk({ users: [{ id: 1 }] }));
    const $ = createQueryUtils({ client });

    const options = $.get("/users").queryOptions({ query: { page: 2 } });
    await expect(options.queryFn({})).resolves.toEqual({ users: [{ id: 1 }] });
    expect(captured[0]?.url).toBe("http://api.test/users?page=2");
  });

  it("lets input headers override global client headers and preserves globals when undefined", async () => {
    const captured: Captured[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      captured.push({ url, init });
      return jsonOk({ ok: true });
    });
    const $ = createQueryUtils<typeof manifest>({
      baseUrl: "http://api.test",
      headers: { "x-global": "1", "x-shared": "from-global" },
      fetch: fetchImpl as unknown as typeof fetch,
    });
    const controller = new AbortController();

    await $.get("/users")
      .queryOptions({ headers: { "x-input": "2", "x-shared": "from-input" } })
      .queryFn({ signal: controller.signal });

    expect(captured[0]?.init?.signal).toBe(controller.signal);
    expect(captured[0]?.init?.headers).toEqual({
      "x-global": "1",
      "x-input": "2",
      "x-shared": "from-input",
    });

    await $.post("/users")
      .mutationOptions()
      .mutationFn({ body: { name: "Ann" }, headers: undefined } as any, {});
    expect(captured[1]?.init?.headers).toMatchObject({
      "x-global": "1",
      "x-shared": "from-global",
    });
  });

  it("preserves getter-backed input fields and drops stray transport keys", async () => {
    const { client, captured } = makeClient(() => jsonOk({ ok: true }));
    const $ = createQueryUtils({ client });
    const strayFetch = vi.fn(async () => jsonOk({ wrong: true }));

    class UserInput {
      get param() {
        return { id: "u1" };
      }
    }

    await $.get("/users/:id").queryOptions(new UserInput()).queryFn({});
    expect(captured[0]?.url).toBe("http://api.test/users/u1");

    await $.post("/users")
      .mutationOptions()
      .mutationFn({ body: { name: "Ann" }, fetch: strayFetch } as any, {});
    expect(strayFetch).not.toHaveBeenCalled();
    expect(captured[1]?.url).toBe("http://api.test/users");
  });

  it("throws TrelonQueryError on a non-2xx status", async () => {
    const { client } = makeClient(
      () =>
        new Response(JSON.stringify({ errors: [{ path: ["id"] }] }), {
          status: 422,
          headers: { "content-type": "application/json" },
        }),
    );
    const $ = createQueryUtils({ client });

    const options = $.get("/users/:id").queryOptions({ param: { id: "nope" } });
    await expect(options.queryFn({})).rejects.toBeInstanceOf(TrelonQueryError);

    try {
      await options.queryFn({});
    } catch (error) {
      const err = error as TrelonQueryError;
      expect(err.status).toBe(422);
      expect(err.body).toEqual({ errors: [{ path: ["id"] }] });
      expect(err.response).toBeInstanceOf(Response);
    }
  });

  it("maps mutation variables through mapInput and lets mapped headers override global headers", async () => {
    const captured: Captured[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      captured.push({ url, init });
      return jsonOk({ id: "u1" });
    });
    const $ = createQueryUtils<typeof manifest>({
      baseUrl: "http://api.test",
      headers: { "x-default": "1", "x-shared": "default" },
      fetch: fetchImpl as unknown as typeof fetch,
    });

    const options = $.post("/users").mutationOptions({
      mapInput: (variables: { name: string }) => ({
        body: variables,
        headers: { "x-shared": "override" },
      }),
    });

    await options.mutationFn({ name: "Ann" }, {});
    expect(captured[0]?.url).toBe("http://api.test/users");
    expect(captured[0]?.init?.body).toBe(JSON.stringify({ name: "Ann" }));
    expect(captured[0]?.init?.headers).toMatchObject({
      "x-default": "1",
      "x-shared": "override",
    });
  });

  it("applies keyPrefix and per-call scope", () => {
    const { client } = makeClient(() => jsonOk({}));
    const $ = createQueryUtils({ client, keyPrefix: ["trelon"] });

    expect($.get("/users").queryKey({}, { scope: ["tenant-1"] })).toEqual([
      "trelon",
      "users",
      "GET",
      "tenant-1",
    ]);
  });

  it("resolves an empty success to null so TanStack does not reject it", async () => {
    const { client } = makeClient(() => new Response(null, { status: 204 }));
    const $ = createQueryUtils({ client });

    await expect($.get("/search").queryOptions().queryFn({})).resolves.toBeNull();
  });

  it("leaves mutation results untouched when they are empty", async () => {
    const { client } = makeClient(() => new Response(null, { status: 204 }));
    const $ = createQueryUtils({ client });

    await expect($.post("/users").mutationOptions().mutationFn({}, {})).resolves.toBeUndefined();
  });

  it("decodes text routes as text instead of failing on json()", async () => {
    const { client } = makeClient(
      () => new Response("hello", { headers: { "content-type": "text/plain" } }),
    );
    const $ = createQueryUtils({ client });

    await expect($.get("/users").queryOptions().queryFn({})).resolves.toBe("hello");
  });

  it("rejects with the parsed body on a non-2xx text response", async () => {
    const { client } = makeClient(
      () => new Response("boom", { status: 500, headers: { "content-type": "text/plain" } }),
    );
    const $ = createQueryUtils({ client });

    const error = (await $.get("/users")
      .queryOptions()
      .queryFn({})
      .catch((e: unknown) => e)) as TrelonQueryError;
    expect(error).toBeInstanceOf(TrelonQueryError);
    expect(error.status).toBe(500);
    expect(error.body).toBeUndefined();
  });
  it("scopes queryKey, mutationKey, key(), and requests through route(prefix)", async () => {
    const { client, captured } = makeClient(() => jsonOk({ ok: true }));
    const $ = createQueryUtils({ client, keyPrefix: ["api"] });

    const users = $.route("/users");
    expect(users.key()).toEqual(["api", "users"]);
    expect(users.get("/:id").queryKey({ param: { id: "u1" } })).toEqual([
      "api",
      "users",
      ["id", "u1"],
      "GET",
    ]);
    expect(users.post("/").mutationKey()).toEqual(["api", "users", "POST"]);

    const user = users.route("/:id");
    expect(user.key()).toEqual(["api", "users", ["id"]]);
    await user
      .get("/")
      .queryOptions({ param: { id: "u1" } })
      .queryFn({});
    expect(captured[0]?.url).toBe("http://api.test/users/u1");
  });

  it("includes a pre-scoped client's route prefix in keys without double-prefixing URLs", async () => {
    const { client, captured } = makeClient(() => jsonOk({ ok: true }));
    const users = createQueryUtils({ client: client.route("/users"), keyPrefix: ["api"] });

    expect(users.key()).toEqual(["api", "users"]);
    expect(users.get("/:id").queryKey({ param: { id: "u1" } })).toEqual([
      "api",
      "users",
      ["id", "u1"],
      "GET",
    ]);
    await users
      .get("/:id")
      .queryOptions({ param: { id: "u1" } })
      .queryFn({});
    expect(captured[0]?.url).toBe("http://api.test/users/u1");
  });
});

describe("client factory form", () => {
  it("builds a client from the same options", async () => {
    const fetchImpl = vi.fn(async () => jsonOk({ users: [{ id: 1 }] }));
    const $ = createQueryUtils<typeof manifest>({
      baseUrl: "http://api.test",
      fetch: fetchImpl as unknown as typeof fetch,
    });

    await expect($.get("/users").queryOptions().queryFn({})).resolves.toEqual({
      users: [{ id: 1 }],
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("normalises baseUrl the same way createClient does", async () => {
    const captured: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      captured.push(typeof input === "string" ? input : input.toString());
      return jsonOk({});
    });

    const $ = createQueryUtils<typeof manifest>({
      baseUrl: "http://api.test/",
      fetch: fetchImpl as unknown as typeof fetch,
    });

    await $.get("/users").queryOptions().queryFn({});
    expect(captured).toEqual(["http://api.test/users"]);
  });
});
