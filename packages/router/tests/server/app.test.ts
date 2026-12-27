import { Hono } from "hono";
// oxlint-disable no-await-in-loop
import { getQueryParams } from "hono/utils/url";
import { describe, it, expect } from "vitest";

import { t } from "../../src/index.js";
import { created, json } from "../../src/reply.js";
import { defineTrelonServer } from "../../src/server/index.js";

declare module "../../src/types.js" {
  interface RouterRegister {
    LayoutTree: {
      "/*": any;
      "/_auth/*": any;
      "/admin/*": any;
    };
  }
}

describe("defineTrelonServer and Hono runtime dispatch", () => {
  it("returns a native Hono app instance", () => {
    const app = defineTrelonServer({
      routes: {},
    });
    expect(app).toBeInstanceOf(Hono);
  });

  it("dispatches GET request to registered route handler and returns JSON response", async () => {
    const helloRoute = t
      .get("/hello")
      .handler(({ req }) => json({ message: "hello world", method: req.method }));

    const app = defineTrelonServer({
      routes: {
        "/hello": {
          GET: helloRoute,
        },
      },
    });

    const res = await app.request("/hello");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    const data = await res.json();
    expect(data).toEqual({ message: "hello world", method: "GET" });
  });

  it("extracts req.params from canonical route path and keeps unvalidated req.query empty", async () => {
    const userRoute = t.get("/users/:id").handler(({ req }) => {
      return json({
        userId: req.params.id,
        filter: (req.query as any).filter,
      });
    });

    const app = defineTrelonServer({
      routes: {
        "/users/:id": {
          GET: userRoute,
        },
      },
    });

    const res = await app.request("/users/42?filter=active");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ userId: "42" });
  });

  describe("query string parsing at the app boundary", () => {
    const identityQuerySchema = {
      "~standard": {
        version: 1 as const,
        vendor: "test",
        validate: (value: unknown) => ({ value }),
      },
    } as any;

    const queryEchoApp = defineTrelonServer({
      routes: {
        "/*": {
          GET: t
            .get("/*")
            .query(identityQuerySchema)
            .handler(({ req }) => json(req.query)),
        },
      },
    });

    function parseWithHono(url: string): Record<string, string | string[]> {
      const query: Record<string, string | string[]> = {};
      for (const [key, values] of Object.entries(getQueryParams(url) ?? {})) {
        if (values.length === 1) query[key] = values[0]!;
        else if (values.length > 1) query[key] = values;
      }
      return query;
    }

    const QUERY_BASE = "http://localhost/path";
    const CORPUS = [
      "",
      "?",
      "?a=1",
      "?a=1&b=2",
      "?a",
      "?a=",
      "?=x",
      "?&&a=1&&",
      "?a=1&a=2",
      "?a=1&a=2&a=3",
      "?a=&a=",
      "?a=1&b",
      "?a=1=2",
      "?a==",
      "?a=%20b",
      "?a=b+c",
      "?a%20b=c",
      "?a+b=c",
      "?a=%26b%3Dc",
      "?a=%E0%A4%A",
      "?a=%zz",
      "?a=%",
      "?a=100%&b=%41",
      "?name=%E4%BD%A0%E5%A5%BD",
      "?name=你好&emoji=😀",
      "?a[]=1&a[]=2",
      "?a[b]=1",
      "?toString=1",
      "?constructor=a&constructor=b",
      "?hasOwnProperty=1",
      "?2=b&1=a&x=c",
      "?a=1#fragment",
      "?a=1&b=2#c=3&d=4",
      "#a=1",
      "#?a=1",
      "?a=1?b=2",
      "?a=%23hash",
    ];

    it("matches the Hono parser across corpus and generated query strings", async () => {
      const assertSameAsHono = async (url: string) => {
        const res = await queryEchoApp.request(url);
        expect(res.status, url).toBe(200);
        const actual = (await res.json()) as Record<string, string | string[]>;
        const expected = parseWithHono(new Request(url).url);
        expect(actual, url).toEqual(expected);
        expect(Object.keys(actual), url).toEqual(Object.keys(expected));
      };

      for (const search of CORPUS) {
        await assertSameAsHono(QUERY_BASE + search);
      }

      for (const path of ["/p%20q", "/p+q", "/p%"]) {
        await assertSameAsHono(`http://localhost${path}?a=b+c&d=%20`);
      }

      const alphabet = ["a", "b", "1", "=", "&", "%", "+", "#", "?", "2", "E", "0", " ", "-"];
      let seed = 42;
      const nextIndex = (limit: number) => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed % limit;
      };
      for (let round = 0; round < 2000; round++) {
        let search = "";
        const length = nextIndex(24);
        for (let position = 0; position < length; position++) {
          search += alphabet[nextIndex(alphabet.length)];
        }
        await assertSameAsHono(`${QUERY_BASE}?${search}`);
      }
    }, 30_000);

    it("ignores __proto__ keys and keeps Object.prototype method names as ordinary keys", async () => {
      const protoRes = await queryEchoApp.request(
        "http://localhost/path?__proto__=x&__proto__=y&a=1",
      );
      expect(protoRes.status).toBe(200);
      const protoBody = (await protoRes.json()) as Record<string, unknown>;
      expect(protoBody).toEqual({ a: "1" });
      expect(Object.keys(protoBody)).toEqual(["a"]);

      const methodRes = await queryEchoApp.request(
        "http://localhost/path?toString=1&hasOwnProperty=a&hasOwnProperty=b",
      );
      expect(methodRes.status).toBe(200);
      expect(await methodRes.json()).toEqual({
        toString: "1",
        hasOwnProperty: ["a", "b"],
      });
    });
  });

  it("handles optional path parameters with :category? syntax derived from {-$category} route file", async () => {
    const postsRoute = t.get("/posts/:category?").handler(({ req }) => {
      return json({
        category: (req.params as any).category ?? null,
      });
    });

    const app = defineTrelonServer({
      routes: {
        "/posts/:category?": {
          GET: postsRoute,
        },
      },
    });

    // Case 1: Param is present
    const resWithCategory = await app.request("/posts/tech");
    expect(resWithCategory.status).toBe(200);
    expect(await resWithCategory.json()).toEqual({ category: "tech" });

    // Case 2: Param is omitted
    const resWithoutCategory = await app.request("/posts");
    expect(resWithoutCategory.status).toBe(200);
    expect(await resWithoutCategory.json()).toEqual({ category: null });
  });

  it("extracts req.params._splat for wildcard routes", async () => {
    const fileRoute = t.get("/files/*").handler(({ req }) => {
      return json({
        splat: req.params._splat,
      });
    });

    const app = defineTrelonServer({
      routes: {
        "/files/*": {
          GET: fileRoute,
        },
      },
    });

    const res = await app.request("/files/docs/2026/spec.pdf");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ splat: "docs/2026/spec.pdf" });
  });

  it("does not leak req.params._splat to non-wildcard routes when mounting scoped middleware", async () => {
    const useRole = t.middleware("/admin/*", async (_, next) => {
      return next({ role: "admin" });
    });

    const adminMeRoute = t
      .get("/admin/me")
      .use(useRole)
      .handler(({ req, state }) => {
        return json({
          role: state.role,
          splat: (req.params as Record<string, string>)._splat,
        });
      });

    const app = defineTrelonServer({
      routes: {
        "/admin/me": {
          GET: adminMeRoute,
        },
      },
    });

    const res = await app.request("/admin/me");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ role: "admin", splat: undefined });
  });

  it("gives each layout middleware its own relative _splat without leaking it to the route handler", async () => {
    const seen: Array<{ layer: string; params: Record<string, string> }> = [];

    const rootLayout = t.layout("/*").use(async ({ req }, next) => {
      seen.push({ layer: "root", params: req.params });
      return next();
    });
    const authLayout = t.layout("/_auth/*").use(async ({ req }, next) => {
      seen.push({ layer: "auth", params: req.params });
      return next();
    });

    const route = t.get("/_auth/me").handler(({ req }) => json({ params: req.params }));

    const app = defineTrelonServer({
      layouts: {
        "/*": rootLayout,
        "/_auth/*": authLayout,
      },
      routes: {
        "/_auth/me": {
          GET: route,
        },
      },
      routeLayouts: { "/_auth/me": { GET: ["/*", "/_auth/*"] } },
    });

    const res = await app.request("/_auth/me");
    expect(await res.json()).toEqual({ params: {} });
    expect(seen).toEqual([
      { layer: "root", params: { _splat: "_auth/me" } },
      { layer: "auth", params: { _splat: "me" } },
    ]);
  });

  it("gives scoped route middleware its declared _splat when no layout entry exists", async () => {
    let seen: Record<string, string> | undefined;

    const useRole = t.middleware("/_auth/*", async ({ req }, next) => {
      seen = req.params;
      return next();
    });

    const route = t
      .get("/_auth/me")
      .use(useRole)
      .handler(({ req }) => json({ params: req.params }));

    const app = defineTrelonServer({
      routes: {
        "/_auth/me": {
          GET: route,
        },
      },
    });

    const res = await app.request("/_auth/me");
    expect(seen).toEqual({ _splat: "me" });
    expect(await res.json()).toEqual({ params: {} });
  });

  it("applies basePath to middleware mount paths", async () => {
    let seen: Record<string, string> | undefined;

    const useRole = t.middleware("/_auth/*", async ({ req }, next) => {
      seen = req.params;
      return next();
    });

    const route = t
      .get("/_auth/me")
      .use(useRole)
      .handler(({ req }) => json({ params: req.params }));

    const app = defineTrelonServer(
      {
        routes: {
          "/_auth/me": {
            GET: route,
          },
        },
      },
      { basePath: "/api" },
    );

    const res = await app.request("/api/_auth/me");
    expect(seen).toEqual({ _splat: "me" });
    expect(await res.json()).toEqual({ params: {} });
  });

  it("exposes an empty _splat to unscoped middleware on a non-wildcard route", async () => {
    let seen: Record<string, string> | undefined;

    const route = t
      .get("/plain")
      .use(async ({ req }, next) => {
        seen = req.params;
        return next();
      })
      .handler(({ req }) => json({ params: req.params }));

    const app = defineTrelonServer({
      routes: {
        "/plain": {
          GET: route,
        },
      },
    });

    const res = await app.request("/plain");
    expect(seen).toEqual({ _splat: "" });
    expect(await res.json()).toEqual({ params: {} });
  });

  it("computes middleware splats from their mount path and handler splat from the route path", async () => {
    let middlewareSplat: string | undefined;

    const adminLayout = t.layout("/admin/*").use(async ({ req }, next) => {
      middlewareSplat = req.params._splat;
      return next();
    });

    const route = t.get("/admin/assets/*").handler(({ req }) => json({ splat: req.params._splat }));

    const app = defineTrelonServer({
      layouts: {
        "/admin/*": adminLayout,
      },
      routes: {
        "/admin/assets/*": {
          GET: route,
        },
      },
      routeLayouts: { "/admin/assets/*": { GET: ["/admin/*"] } },
    });

    const res = await app.request("/admin/assets/a.txt");
    expect(middlewareSplat).toBe("assets/a.txt");
    expect(await res.json()).toEqual({ splat: "a.txt" });
  });

  it("supports multiple HTTP methods on different paths", async () => {
    const postRoute = t.post("/items").handler(({ req }) => {
      return created({ created: true, path: req.url });
    });

    const app = defineTrelonServer({
      routes: {
        "/items": {
          POST: postRoute,
        },
      },
    });

    const res = await app.request("/items", { method: "POST" });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.created).toBe(true);
  });

  it("exposes Hono context on ctx.context escape hatch", async () => {
    let capturedHonoContext: unknown = null;

    const route = t.get("/escape-hatch").handler(({ ctx }) => {
      capturedHonoContext = (ctx as any).context;
      return json({ ok: true });
    });

    const app = defineTrelonServer({
      routes: {
        "/escape-hatch": {
          GET: route,
        },
      },
    });

    const res = await app.request("/escape-hatch");
    expect(res.status).toBe(200);
    expect(capturedHonoContext).toBeDefined();
    expect(typeof (capturedHonoContext as { req?: unknown }).req).toBe("object");
  });

  describe("Multi-method and catch-all route execution (app.all and app.on)", () => {
    it("dispatches requests of any HTTP method to t.all() handler via app.all", async () => {
      const allRoute = t.all("/proxy/*").handler(({ req }) => {
        return json({ method: req.method, path: req.path });
      });

      const app = defineTrelonServer({
        routes: {
          "/proxy/*": {
            ALL: allRoute,
          },
        },
      });

      const methods = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"];
      for (const method of methods) {
        const res = await app.request("/proxy/service", { method });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.method).toBe(method);
      }
    });

    it("dispatches only specified methods for t.any() and returns 404 for other methods", async () => {
      const webhookRoute = t.any("/webhook", ["GET", "POST"]).handler(({ req }) => {
        return json({ webhookReceived: true, method: req.method });
      });

      const app = defineTrelonServer({
        routes: {
          "/webhook": {
            ANY: webhookRoute,
          },
        },
      });

      // Allowed methods
      const getRes = await app.request("/webhook", { method: "GET" });
      expect(getRes.status).toBe(200);
      expect((await getRes.json()).method).toBe("GET");

      const postRes = await app.request("/webhook", { method: "POST" });
      expect(postRes.status).toBe(200);
      expect((await postRes.json()).method).toBe("POST");

      // Disallowed method
      const deleteRes = await app.request("/webhook", { method: "DELETE" });
      expect(deleteRes.status).toBe(404);
    });

    it("dispatches HTTP QUERY and OPTIONS requests", async () => {
      const queryRoute = t.query("/search").handler(({ req }) => {
        return json({ queryExecuted: true, method: req.method });
      });

      const optionsRoute = t.options("/cors").handler(() => {
        return new Response(null, {
          status: 204,
          headers: { allow: "GET, POST, OPTIONS" },
        });
      });

      const app = defineTrelonServer({
        routes: {
          "/search": {
            QUERY: queryRoute,
          },
          "/cors": {
            OPTIONS: optionsRoute,
          },
        },
      });

      const qRes = await app.request("/search", { method: "QUERY" });
      expect(qRes.status).toBe(200);
      expect((await qRes.json()).method).toBe("QUERY");

      const optRes = await app.request("/cors", { method: "OPTIONS" });
      expect(optRes.status).toBe(204);
      expect(optRes.headers.get("allow")).toBe("GET, POST, OPTIONS");
    });

    it("executes layout-scoped middleware and injects state and services into ctx.state and ctx.services", async () => {
      const adminLayout = t.layout("/admin/*").use(async (_cx, next) => {
        return await next.provide(
          { authService: { getRole: () => "superadmin" } },
          { user: "admin-1" },
        );
      });

      const adminMw = t.middleware("/admin/*").handler(async ({ ctx }, next) => {
        // ctx.state and ctx.services are accessible
        expect((ctx as any).state).toBeDefined();
        expect((ctx as any).state.user).toBe("admin-1");
        expect((ctx as any).services).toBeDefined();
        expect((ctx as any).services.authService).toBeDefined();

        const authService = (ctx as any).services.authService;
        return await next({ role: authService.getRole() });
      });

      const adminRoute = t
        .get("/admin/users")
        .use(adminMw)
        .handler(({ ctx, state }) => {
          expect((ctx as any).state.role).toBe("superadmin");
          expect((ctx as any).services.authService).toBeDefined();
          return json({
            user: (ctx as any).state.user,
            role: state.role,
            fromService: (ctx as any).services.authService.getRole(),
          });
        });

      const app = defineTrelonServer({
        layouts: {
          "/admin/*": adminLayout,
        },
        routes: {
          "/admin/users": {
            GET: adminRoute,
          },
        },
        routeLayouts: { "/admin/users": { GET: ["/admin/*"] } },
      });

      const res = await app.request("/admin/users");
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual({
        user: "admin-1",
        role: "superadmin",
        fromService: "superadmin",
      });
    });
    it("automatically answers HEAD requests via GET routes stripping response body", async () => {
      const getRoute = t.get("/api/items").handler(() => {
        return json({ type: "get-items" }, { headers: { "x-route": "get" } });
      });

      const app = defineTrelonServer({
        layouts: {},
        routes: {
          "/api/items": {
            GET: getRoute,
          },
        },
      });

      const headRes = await app.request("/api/items", { method: "HEAD" });
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get("x-route")).toBe("get");
      expect(await headRes.text()).toBe("");

      const getRes = await app.request("/api/items", { method: "GET" });
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("x-route")).toBe("get");
      expect(await getRes.json()).toEqual({ type: "get-items" });
    });
  });
});
