import { describe, expect, it } from "vitest";

import { t } from "../../src/index.js";
import { ok } from "../../src/reply.js";
import { createTrelonApp } from "../../src/server/index.js";

describe("createTrelonApp runtime plugins", () => {
  it("mounts plugins with normalized basePath before customNotFound and outside root layout", async () => {
    const trelon = t.app({
      basePath: "/api/",
      notFound: ({ req }) => new Response(`Custom 404: ${req.path}`, { status: 404 }),
    });

    const rootLayout = t.layout("/*").use(async () => {
      throw new Error("Root layout should not run on runtime plugin routes");
    });

    const app = createTrelonApp(
      {
        layouts: { "/*": rootLayout },
        routes: {
          "/ping": {
            GET: t.get("/ping").handler(() => ok({ pong: true })),
          },
        },
        routeLayouts: { "/ping": { GET: ["/*"] } },
      },
      trelon,
      {
        plugins: [
          {
            name: "test-openapi",
            mount(honoApp, ctx) {
              honoApp.get(`${ctx.basePath}/.openapi.json`, (c) =>
                c.json({
                  basePath: ctx.basePath,
                  routeCount: Object.keys(ctx.manifest?.routes ?? {}).length,
                }),
              );
            },
          },
        ],
      },
    );

    const res = await app.request("/api/.openapi.json");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ basePath: "/api", routeCount: 1 });

    const notFoundRes = await app.request("/api/missing");
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.text()).toBe("Custom 404: /api/missing");
  });

  it("mounts plugin endpoints before catch-all manifest routes", async () => {
    const app = createTrelonApp(
      {
        routes: {
          "/*": {
            ALL: t.all("/*").handler(() => ok({ caught: true })),
          },
        },
      },
      undefined,
      {
        plugins: [
          {
            name: "test-mcp",
            mount(honoApp) {
              honoApp.all("/.mcp", (c) => c.json({ plugin: true }));
            },
          },
        ],
      },
    );

    const pluginRes = await app.request("/.mcp", { method: "POST" });
    expect(pluginRes.status).toBe(200);
    expect(await pluginRes.json()).toEqual({ plugin: true });

    const catchAllRes = await app.request("/other");
    expect(catchAllRes.status).toBe(200);
    expect(await catchAllRes.json()).toEqual({ caught: true });
  });
});
