import { describe, expect, it, vi } from "vitest";

import { createClient } from "../src/client.js";
import { formBody } from "../src/form-body.js";

type FetchCall = [input: RequestInfo | URL, init?: RequestInit];

describe("createClient unit tests", () => {
  it("exposes plain HTTP verb methods and route() with no proxy", () => {
    const client = createClient({ baseUrl: "http://localhost:3000/api" });

    expect(Object.keys(client).sort()).toEqual([
      "delete",
      "get",
      "options",
      "patch",
      "post",
      "put",
      "query",
      "route",
    ]);
  });

  it("scopes requests through route(prefix) including nested and parameterized prefixes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const client = createClient({
      baseUrl: "http://localhost:3000/api",
      fetch: fetchMock,
    });

    const users = client.route("/users");
    await users.get("/");
    await users.get("/active");

    const posts = client.route("/users/:id").route("/posts");
    await posts.get("/:postId", { param: { id: "u1", postId: "p9" } });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:3000/api/users",
      "http://localhost:3000/api/users/active",
      "http://localhost:3000/api/users/u1/posts/p9",
    ]);
  });

  it("preserves underscores, hyphens, leading dots, and leading underscores verbatim", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const client = createClient({
      baseUrl: "http://localhost:3000",
      fetch: fetchMock,
    });

    await client.get("/annual-report");
    await client.get("/annual_report");
    await client.get("/.well-known/jwks");
    await client.get("/_health");

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:3000/annual-report",
      "http://localhost:3000/annual_report",
      "http://localhost:3000/.well-known/jwks",
      "http://localhost:3000/_health",
    ]);
  });

  it("sends JSON payloads and sets Content-Type header", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const client = createClient({
      baseUrl: "http://localhost:3000/api",
      fetch: fetchMock,
    });

    await client.post("/users", { body: { name: "Alice", age: 30 } });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as FetchCall;
    expect(url).toBe("http://localhost:3000/api/users");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ name: "Alice", age: 30 }));
    expect((init?.headers as Record<string, string>)?.["Content-Type"]).toBe("application/json");
  });

  it("substitutes path parameters, query strings, and per-call init in one 2nd arg", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ id: "123" }));
    const controller = new AbortController();
    const client = createClient({
      baseUrl: "http://localhost:3000/api",
      fetch: fetchMock,
    });

    await client.get("/users/:id", {
      param: { id: "user_42" },
      query: { detail: true },
      headers: { "X-Call": "1" },
      init: { signal: controller.signal },
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as FetchCall;
    expect(url).toBe("http://localhost:3000/api/users/user_42?detail=true");
    expect(init?.method).toBe("GET");
    expect(init?.signal).toBe(controller.signal);
    expect((init?.headers as Record<string, string>)?.["X-Call"]).toBe("1");
  });

  it("supports root endpoint calls", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ status: "alive" }));
    const client = createClient({
      baseUrl: "http://localhost:3000",
      fetch: fetchMock,
    });

    await client.get("/");

    const [url] = fetchMock.mock.calls[0] as unknown as FetchCall;
    expect(url).toBe("http://localhost:3000");
  });

  it("handles FormData and formBody helper without forcing application/json", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ received: true }));
    const client = createClient({
      baseUrl: "http://localhost:3000",
      fetch: fetchMock,
    });

    const fd = formBody({ title: "My Title", count: 5 });
    await client.post("/upload", { body: fd });

    const [, init] = fetchMock.mock.calls[0] as unknown as FetchCall;
    expect(init?.body).toBe(fd);
    expect((init?.headers as Record<string, string>)?.["Content-Type"]).toBeUndefined();
  });

  it("resolves dynamic async auth headers on every request", async () => {
    let token = "token-1";
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const client = createClient({
      baseUrl: "http://localhost:3000",
      headers: async () => ({ Authorization: `Bearer ${token}` }),
      fetch: fetchMock,
    });

    await client.get("/profile");
    let [, init] = fetchMock.mock.calls[0] as unknown as FetchCall;
    expect((init?.headers as Record<string, string>)?.["Authorization"]).toBe("Bearer token-1");

    token = "token-2";
    await client.get("/profile");
    [, init] = fetchMock.mock.calls[1] as unknown as FetchCall;
    expect((init?.headers as Record<string, string>)?.["Authorization"]).toBe("Bearer token-2");
  });

  it("executes onRequest and onResponse interceptors", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (req) => {
      const url = typeof req === "string" ? req : req instanceof Request ? req.url : String(req);
      return new Response(JSON.stringify({ interceptedUrl: url }), {
        headers: { "x-custom-res": "123" },
      });
    });

    const onRequest = vi.fn((req: Request) => {
      req.headers.set("x-intercepted", "true");
    });

    const onResponse = vi.fn((res: Response, req: Request) => {
      expect(res.headers.get("x-custom-res")).toBe("123");
      expect(req.headers.get("x-intercepted")).toBeNull();
    });

    const client = createClient({
      baseUrl: "http://localhost:3000",
      fetch: fetchMock,
      onRequest,
      onResponse,
    });

    await client.get("/status");

    expect(onRequest).toHaveBeenCalledOnce();
    expect(onResponse).toHaveBeenCalledOnce();
  });
});
