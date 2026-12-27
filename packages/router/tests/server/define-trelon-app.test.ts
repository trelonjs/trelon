// oxlint-disable no-await-in-loop
import { describe, expect, it, vi } from "vitest";

import { createContext, t, UnsupportedMediaTypeError, ValidationError } from "../../src/index.js";
import { defineTrelonServer, TRELON_BASE_PATH } from "../../src/server/index.js";

describe("defineTrelonServer options and error boundaries", () => {
  it("scopes routes and custom notFound to basePath with typed context while leaving outside paths to host fallback", async () => {
    const context = createContext({
      boot: async () => ({ db: "pg-pool" }),
      request: (req) => ({ requestId: req.headers.get("x-request-id") ?? "default-id" }),
    });

    const notFoundSpy = vi.fn(({ req, ctx }: { req: { path: string }; ctx: { db: string } }) =>
      Response.json({ error: "Custom Not Found", path: req.path, db: ctx.db }, { status: 404 }),
    );

    const app = defineTrelonServer(
      {
        routes: {
          "/": {
            GET: t.get("/").handler(() => Response.json({ api: true })),
          },
          "/users": {
            GET: t.get("/users").handler(({ ctx }) => Response.json({ db: (ctx as any).db })),
          },
        },
      },
      {
        basePath: "/api/v1",
        context,
        notFound: ({ req, ctx }) => notFoundSpy({ req, ctx: { db: ctx.db } }),
      },
    );

    app.all("*", (c) =>
      new URL(c.req.url).pathname === "/host"
        ? Response.json({ host: true })
        : new Response("Host 404", { status: 404 }),
    );

    expect((app as unknown as Record<symbol, unknown>)[TRELON_BASE_PATH]).toBe("/api/v1");
    expect(await (await app.request("/api/v1")).json()).toEqual({ api: true });
    expect(await (await app.request("/api/v1/users")).json()).toEqual({ db: "pg-pool" });

    const apiMiss = await app.request("/api/v1/missing");
    expect(apiMiss.status).toBe(404);
    expect(await apiMiss.json()).toEqual({
      error: "Custom Not Found",
      path: "/api/v1/missing",
      db: "pg-pool",
    });
    expect(notFoundSpy).toHaveBeenCalledTimes(1);

    expect(await (await app.request("/host")).json()).toEqual({ host: true });
    const hostMiss = await app.request("/other");
    expect(hostMiss.status).toBe(404);
    expect(await hostMiss.text()).toBe("Host 404");
  });

  it("handles protocol errors without invoking custom onError", async () => {
    const onErrorSpy = vi.fn(() => Response.json({ unhandled: true }, { status: 500 }));

    const app = defineTrelonServer(
      {
        routes: {
          "/validation-error": {
            GET: t.get("/validation-error").handler(() => {
              throw new ValidationError(
                [{ message: "Field 'name' is required", path: ["name"] }],
                "body",
              );
            }),
          },
          "/unsupported-media-type": {
            POST: t.post("/unsupported-media-type").handler(() => {
              throw new UnsupportedMediaTypeError("Expected application/json");
            }),
          },
          "/thrown-response": {
            GET: t.get("/thrown-response").handler(() => {
              throw new Response("Custom Forbidden", { status: 403 });
            }),
          },
          "/thrown-response-with-schema": {
            GET: t
              .get("/thrown-response-with-schema")
              .query({
                "~standard": {
                  version: 1,
                  vendor: "test",
                  validate: (value: unknown) => ({ value: value as Record<string, unknown> }),
                },
              })
              .handler(() => {
                throw new Response("Schema Forbidden", { status: 403 });
              }),
          },
          "/crash": {
            GET: t.get("/crash").handler(() => {
              throw new Error("Database crashed unexpectedly");
            }),
          },
        },
      },
      { onError: onErrorSpy },
    );

    const valRes = await app.request("/validation-error");
    expect(valRes.status).toBe(422);
    expect((await valRes.json()).errors).toEqual([
      { message: "Field 'name' is required", path: ["name"] },
    ]);

    const umtRes = await app.request("/unsupported-media-type", { method: "POST" });
    expect(umtRes.status).toBe(415);
    expect((await umtRes.json()).message).toBe("Expected application/json");

    const thrownRes = await app.request("/thrown-response");
    expect(thrownRes.status).toBe(403);
    expect(await thrownRes.text()).toBe("Custom Forbidden");

    const thrownSchemaRes = await app.request("/thrown-response-with-schema");
    expect(thrownSchemaRes.status).toBe(403);
    expect(await thrownSchemaRes.text()).toBe("Schema Forbidden");

    expect(onErrorSpy).not.toHaveBeenCalled();

    const crashRes = await app.request("/crash");
    expect(crashRes.status).toBe(500);
    expect(await crashRes.json()).toEqual({ unhandled: true });
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect((onErrorSpy.mock.calls[0] as unknown[])[0]).toBeInstanceOf(Error);
    expect(((onErrorSpy.mock.calls[0] as unknown[])[1] as { path: string }).path).toBe("/crash");
  });

  it("normalizes trailing and missing leading slashes in basePath", async () => {
    for (const prefix of ["/api/v1", "/api/v1/", "api/v1"]) {
      const app = defineTrelonServer(
        { routes: { "/ping": { GET: t.get("/ping").handler(() => Response.json({ ok: true })) } } },
        { basePath: prefix },
      );

      expect(await (await app.request("/api/v1/ping")).json()).toEqual({ ok: true });
    }
  });
});
