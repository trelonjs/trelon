import { describe, it, expect } from "vitest";

import { createContext, t } from "../../src/index.js";
import { json } from "../../src/reply.js";
import { defineTrelon } from "../../src/server/index.js";

describe("createContext & context resolution", () => {
  it("evaluates boot singleton once and resolves request context per request", async () => {
    let bootCalls = 0;
    let requestCalls = 0;

    const context = createContext({
      boot: async () => {
        bootCalls++;
        return {
          db: { connected: true, instanceId: "db-1" },
        };
      },
      request: (req) => {
        requestCalls++;
        return {
          requestId: req.headers.get("x-request-id") ?? "default-id",
        };
      },
    });

    type ContextType = typeof context.$Infer;
    const _assertContextType: ContextType = {
      db: { connected: true, instanceId: "db-1" },
      requestId: "req-1",
    };
    expect(_assertContextType.requestId).toBe("req-1");

    const route = t.get("/test").handler(({ ctx }) => {
      return json({
        db: (ctx as any).db,
        requestId: (ctx as any).requestId,
      });
    });

    const app = defineTrelon(
      {
        routes: {
          "/test": { GET: route },
        },
      },
      { context },
    );

    const res1 = await app.request("/test", {
      headers: { "x-request-id": "req-1" },
    });
    expect(res1.status).toBe(200);
    const data1 = await res1.json();
    expect(data1).toEqual({
      db: { connected: true, instanceId: "db-1" },
      requestId: "req-1",
    });

    const res2 = await app.request("/test", {
      headers: { "x-request-id": "req-2" },
    });
    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    expect(data2).toEqual({
      db: { connected: true, instanceId: "db-1" },
      requestId: "req-2",
    });

    expect(bootCalls).toBe(1);
    expect(requestCalls).toBe(2);
  });

  it("preserves boot and request state/services for typed custom notFound handlers", async () => {
    const syncApp = defineTrelon(
      { routes: {} },
      {
        context: createContext({ boot: () => ({ state: "boot-state", services: "boot-svc" }) }),
        notFound: ({ ctx }) => json({ state: ctx.state, services: ctx.services }, { status: 404 }),
      },
    );

    const syncRes = await syncApp.request("/missing");
    expect(syncRes.status).toBe(404);
    expect(await syncRes.json()).toEqual({ state: "boot-state", services: "boot-svc" });

    const asyncApp = defineTrelon(
      { routes: {} },
      {
        context: createContext({
          boot: async () => ({ state: "boot-state", services: "boot-svc" }),
          request: async () => ({ state: "req-state" }),
        }),
        notFound: ({ ctx }) => json({ state: ctx.state, services: ctx.services }, { status: 404 }),
      },
    );

    const asyncRes = await asyncApp.request("/missing");
    expect(asyncRes.status).toBe(404);
    expect(await asyncRes.json()).toEqual({ state: "req-state", services: "boot-svc" });
  });
});
