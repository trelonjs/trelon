import { t } from "@trelon/router";
import { cors } from "@trelon/router/middleware/cors";
import { secureHeaders } from "@trelon/router/middleware/secure-headers";
import { json, redirect } from "@trelon/router/reply";
import { defineTrelon } from "@trelon/router/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  always,
  deepMerge,
  defer,
  defineInertiaPlugin,
  flash,
  href,
  inertia,
  inertiaRedirect,
  location,
  matchOn,
  merge,
  once,
  optional,
  prepend,
  render,
  scroll,
  share,
} from "../src/index.js";

const TEMPLATE =
  '<!doctype html><html><head><!--inertia-head--></head><body><div id="app"></div></body></html>';

function createTestApp(version = "v1") {
  const secret = "test-inertia-secret";
  const inertiaMw = inertia({ secret, version });
  const rootLayout = t
    .layout("/*")
    .use(cors({ origin: "https://example.com" }))
    .use(secureHeaders())
    .use(inertiaMw)
    .use(share(() => ({ app: "Trelon", user: { name: "Kazi" } })));

  const adminLayout = t.layout("/admin/*").use(share(() => ({ section: "admin" })));

  const home = t.get("/").handler(() =>
    render("Home", {
      title: "Welcome",
      profile: { name: "Ada", contact: { email: "ada@example.com", city: "London" } },
      total: Promise.resolve(7),
      count: 42,
      secret: optional(() => "only-on-demand"),
      stats: defer(async () => ({ views: 100 }), "metrics"),
      badge: always("NEW"),
      countries: once(async () => ["US", "IN"], { until: 9999999999999 }),
      items: merge([1, 2]),
      nested: deepMerge({ a: 1 }),
      top: prepend(["first"]),
      rows: matchOn([{ id: 1 }], "id"),
      feed: scroll([{ id: 1 }], { nextPage: 2, currentPage: 1 }),
    }),
  );

  const admin = t.get("/admin/panel").handler(() => render("Admin/Panel", { ok: true }));
  const bigIntRoute = t.get("/bigint").handler(() => render("Big", { id: 9007199254740993n }));

  const usersPost = t
    .post("/users")
    .body(z.object({ email: z.string().email(), name: z.string().min(2) }))
    .handler(() => flash(redirect("/admin/panel"), { toast: "Created!" }));

  const usersPut = t.put("/users/:id").handler(() => {
    throw redirect("/admin/panel");
  });

  const usersPatch = t
    .patch("/users/:id")
    .handler(() => Response.redirect("https://example.com/admin/panel", 302));

  const usersDelete = t.delete("/users/:id").handler(() => redirect("/admin/panel"));
  const externalLoc = t.get("/external").handler(() => location("https://trelon.dev"));
  const clientRedirect = t.get("/client-redirect").handler(() => inertiaRedirect("/admin/panel"));
  const apiRoute = t.get("/api/ping").handler(() => json({ pong: true }));
  const missingMwRoute = t.get("/no-mw").handler(() => render("Orphan", {}));

  return defineTrelon(
    {
      layouts: { "/*": rootLayout, "/admin/*": adminLayout },
      routes: {
        "/": { GET: home },
        "/admin/panel": { GET: admin },
        "/bigint": { GET: bigIntRoute },
        "/users": { POST: usersPost },
        "/users/:id": { PUT: usersPut, PATCH: usersPatch, DELETE: usersDelete },
        "/external": { GET: externalLoc },
        "/client-redirect": { GET: clientRedirect },
        "/api/ping": { GET: apiRoute },
        "/no-mw": { GET: missingMwRoute },
      },
      routeLayouts: {
        "/": { GET: ["/*"] },
        "/admin/panel": { GET: ["/*", "/admin/*"] },
        "/bigint": { GET: ["/*"] },
        "/users": { POST: ["/*"] },
        "/users/:id": { PUT: ["/*"], PATCH: ["/*"], DELETE: ["/*"] },
        "/external": { GET: ["/*"] },
        "/client-redirect": { GET: ["/*"] },
        "/api/ping": { GET: [] },
        "/no-mw": { GET: [] },
      },
    },
    {
      plugins: [defineInertiaPlugin({ template: TEMPLATE, ssr: false, version })],
    },
  );
}

describe("@trelon/inertia protocol & middleware", () => {
  it("renders initial HTML visits with v3 <script data-page> payload and omits optional/deferred props", async () => {
    const app = createTestApp();
    const res = await app.request("/");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("vary")).toContain("X-Inertia");
    expect(res.headers.get("vary")).toContain("Origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const html = await res.text();
    const match = html.match(/<script data-page="app" type="application\/json">(.*?)<\/script>/);
    expect(match).not.toBeNull();
    const page = JSON.parse(match![1]!.replaceAll("\\/", "/").replaceAll("\\u003c", "<"));

    expect(page.component).toBe("Home");
    expect(page.url).toBe("/");
    expect(page.version).toBe("v1");
    expect(page.rescuedProps).toEqual([]);
    expect(page.flash).toEqual({});
    expect(page.props.app).toBe("Trelon");
    expect(page.props.title).toBe("Welcome");
    expect(page.props.total).toBe(7);
    expect(page.props.$page).toBe("/");
    expect(page.props.secret).toBeUndefined();
    expect(page.props.stats).toBeUndefined();
    expect(page.deferredProps).toEqual({ metrics: ["stats"] });
    expect(page.initialDeferredProps).toEqual({ metrics: ["stats"] });
    expect(page.sharedProps).toEqual(["app", "user"]);
    expect(page.mergeProps).toEqual(["items", "rows", "feed"]);
    expect(page.deepMergeProps).toEqual(["nested"]);
    expect(page.prependProps).toEqual(["top"]);
    expect(page.matchPropsOn).toEqual(["rows.id"]);
    expect(page.scrollProps).toEqual({
      feed: { pageName: "page", previousPage: null, nextPage: 2, currentPage: 1, reset: false },
    });
    expect(page.onceProps).toEqual({
      countries: { prop: "countries", expiresAt: 9999999999999 },
    });
  });

  it("handles nested layout share(), partial reloads, onceProps exclusion, reset, and scroll intent", async () => {
    const app = createTestApp();

    const adminRes = await app.request("/admin/panel", {
      headers: { "x-inertia": "true", "x-inertia-version": "v1" },
    });
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get("x-inertia")).toBe("true");
    const adminPage = await adminRes.json();
    expect(adminPage.props).toMatchObject({ app: "Trelon", section: "admin", ok: true });
    expect(adminPage.sharedProps).toEqual(["app", "user", "section"]);

    const partialRes = await app.request("/", {
      headers: {
        "x-inertia": "true",
        "x-inertia-version": "v1",
        "x-inertia-partial-component": "Home",
        "x-inertia-partial-data": "secret,stats,feed",
        "x-inertia-except-once-props": "countries",
        "x-inertia-infinite-scroll-merge-intent": "prepend",
      },
    });
    const partial = await partialRes.json();
    expect(partial.props.secret).toBe("only-on-demand");
    expect(partial.props.stats).toEqual({ views: 100 });
    expect(partial.props.badge).toBe("NEW");
    expect(partial.props.title).toBeUndefined();
    expect(partial.props.countries).toBeUndefined();
    expect(partial.prependProps).toEqual(["feed"]);

    const reset = await app.request("/", {
      headers: {
        "x-inertia": "true",
        "x-inertia-version": "v1",
        "x-inertia-reset": "feed, countries, rows",
        "x-inertia-except-once-props": "countries",
      },
    });
    const page = await reset.json();
    expect(page.props.countries).toEqual(["US", "IN"]);
    expect(page.scrollProps.feed.reset).toBe(true);
    expect(page.mergeProps).toEqual(["items"]);
    expect(page.matchPropsOn).toBeUndefined();
  });

  it("selects nested fields and refreshes selected lazy and cached props on partial visits", async () => {
    const app = createTestApp();
    const reload = async (selection: Record<string, string>) => {
      const res = await app.request("/", {
        headers: {
          "x-inertia": "true",
          "x-inertia-version": "v1",
          "x-inertia-partial-component": "Home",
          "x-inertia-except-once-props": "countries",
          ...selection,
        },
      });
      return (await res.json()).props;
    };
    const only = await reload({ "x-inertia-partial-data": "profile.contact.city,countries" });
    expect(only.profile).toEqual({ contact: { city: "London" } });
    expect(only.countries).toEqual(["US", "IN"]);
    const except = await reload({ "x-inertia-partial-except": "profile.contact.email,title" });
    expect(except.profile).toEqual({ name: "Ada", contact: { city: "London" } });
    expect(except.title).toBeUndefined();
    expect(except.stats).toEqual({ views: 100 });
    expect(except.secret).toBe("only-on-demand");
  });

  it("observes pending rejections when a sibling resolver throws", async () => {
    const route = t
      .get("/")
      .use(inertia())
      .handler(() =>
        render("Home", {
          first: () => Promise.reject(new Error("async")),
          second: () => {
            throw new Error("sync");
          },
        }),
      );
    const app = defineTrelon({ routes: { "/": { GET: route } } });
    const res = await app.request("/", { headers: { "x-inertia": "true" } });
    expect(res.status).toBe(500);
  });

  it("returns 409 conflict on version mismatch, location(), and inertiaRedirect()", async () => {
    const app = createTestApp("v2");

    const mismatch = await app.request("/", {
      headers: { "x-inertia": "true", "x-inertia-version": "v1" },
    });
    expect(mismatch.status).toBe(409);
    expect(mismatch.headers.get("x-inertia-location")).toBe("http://localhost/");

    const ext = await app.request("/external", {
      headers: { "x-inertia": "true", "x-inertia-version": "v2" },
    });
    expect(ext.status).toBe(409);
    expect(ext.headers.get("x-inertia-location")).toBe("https://trelon.dev");

    const cli = await app.request("/client-redirect", {
      headers: { "x-inertia": "true", "x-inertia-version": "v2" },
    });
    expect(cli.status).toBe(409);
    expect(cli.headers.get("x-inertia-redirect")).toBe("/admin/panel");
  });

  it("promotes 302 -> 303 on PUT/PATCH/DELETE only (Laravel parity) and persists flash() cookies across POST 302", async () => {
    const app = createTestApp();

    const putRes = await app.request("/users/1", {
      method: "PUT",
      headers: { "x-inertia": "true" },
    });
    expect(putRes.status).toBe(303);
    expect(putRes.headers.get("location")).toBe("/admin/panel");
    expect(putRes.headers.get("vary")).toContain("X-Inertia");

    const patchRes = await app.request("/users/1", {
      method: "PATCH",
      headers: { "x-inertia": "true" },
    });
    expect(patchRes.status).toBe(303);
    expect(patchRes.headers.get("location")).toBe("https://example.com/admin/panel");

    const deleteRes = await app.request("/users/1", {
      method: "DELETE",
      headers: { "x-inertia": "true" },
    });
    expect(deleteRes.status).toBe(303);

    const postRes = await app.request("/users", {
      method: "POST",
      headers: { "content-type": "application/json", "x-inertia": "true" },
      body: JSON.stringify({ email: "a@b.com", name: "Kazi" }),
    });
    expect(postRes.status).toBe(302);
    const setCookie = postRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("__trelon_inertia_flash=");

    const followUp = await app.request("/admin/panel", {
      headers: {
        "x-inertia": "true",
        "x-inertia-version": "v1",
        cookie: setCookie.split(";")[0]!,
      },
    });
    const followUpPage = await followUp.json();
    expect(followUpPage.flash).toEqual({ toast: "Created!" });
    expect(followUp.headers.get("set-cookie")).toContain("Max-Age=0");

    const tampered = await app.request("/", {
      headers: {
        "x-inertia": "true",
        "x-inertia-version": "v1",
        cookie: setCookie.split(";")[0]!.replace("=", "=invalid"),
      },
    });
    expect((await tampered.json()).flash).toEqual({});
  });

  it("handles ValidationError with same-origin 303 redirect, error bags, and preserves non-Inertia 422", async () => {
    const app = createTestApp();

    const inertiaErr = await app.request("/users", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-inertia": "true",
        "x-inertia-error-bag": "profile",
        referer: "http://localhost/users/new",
      },
      body: JSON.stringify({ email: "bad", name: "a" }),
    });
    expect(inertiaErr.status).toBe(303);
    expect(inertiaErr.headers.get("location")).toBe("/users/new");
    const cookiePair = (inertiaErr.headers.get("set-cookie") ?? "").split(";")[0]!;

    const backRes = await app.request("/admin/panel", {
      headers: { "x-inertia": "true", "x-inertia-version": "v1", cookie: cookiePair },
    });
    const backPage = await backRes.json();
    expect(backPage.props.errors.profile.email).toBeTypeOf("string");
    expect(backPage.props.errors.profile.name).toBeTypeOf("string");

    const crossOrigin = await app.request("/users", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-inertia": "true",
        referer: "https://evil.example/steal",
      },
      body: JSON.stringify({ email: "bad", name: "a" }),
    });
    expect(crossOrigin.headers.get("location")).toBe("/");

    const apiErr = await app.request("/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bad", name: "a" }),
    });
    expect(apiErr.status).toBe(422);
    expect(await apiErr.json()).toHaveProperty("errors");
  });

  it("fails loudly with 500 if render() runs without inertia() middleware", async () => {
    const app = createTestApp();
    const res = await app.request("/no-mw");
    expect(res.status).toBe(500);
    expect(await res.text()).toContain("Missing inertia() middleware");
  });

  it.each(["flash", "errors", "bag"])(
    "keeps oversized %s within the signed cookie limit",
    async (kind) => {
      const fields = {
        first: "😀",
        huge: "x".repeat(5000),
        ...Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`omitted_${i}`, undefined])),
        ...Object.fromEntries(
          Array.from({ length: 500 }, (_, i) => [`field_${i}`, "This field is required."]),
        ),
      };
      const layout = t.layout("/*").use(inertia({ formatValidationError: () => fields }));
      const app = defineTrelon({
        layouts: { "/*": layout },
        routes: {
          "/": {
            POST: t
              .post("/")
              .body(z.object({ name: z.string() }))
              .handler(() => flash(redirect("/"), fields)),
            GET: t.get("/").handler(() => render("Home")),
          },
        },
        routeLayouts: { "/": { GET: ["/*"], POST: ["/*"] } },
      });
      const res = await app.request("https://example.com/", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-inertia": "true",
          "x-inertia-error-bag": kind === "bag" ? "profile" : "",
        },
        body: kind === "flash" ? '{"name":"Kazi"}' : "{}",
      });
      const cookie = res.headers.get("set-cookie")!;
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("HttpOnly");
      expect(Buffer.byteLength(cookie)).toBeLessThanOrEqual(4096);

      const followUp = await app.request("https://example.com/", {
        headers: { "x-inertia": "true", cookie: cookie.split(";")[0]! },
      });
      const { props, flash: data } = await followUp.json();
      const kept = kind === "flash" ? data : kind === "bag" ? props.errors.profile : props.errors;
      expect(kept).toMatchObject({ first: "😀", field_0: "This field is required." });
      expect(kept).not.toHaveProperty("huge");
      expect(Object.keys(kept).length).toBeLessThan(500);
    },
  );

  it("serializes BigInt values with preserveBigIntegers and leaves non-Inertia breakout routes untouched", async () => {
    const app = createTestApp();

    const bigRes = await app.request("/bigint", {
      headers: { "x-inertia": "true", "x-inertia-version": "v1" },
    });
    const bigPage = await bigRes.json();
    expect(bigPage.preserveBigIntegers).toBe(true);
    expect(bigPage.props.id).toEqual({ $bigint: "9007199254740993" });

    const pingRes = await app.request("/api/ping");
    expect(pingRes.status).toBe(200);
    expect(pingRes.headers.get("vary")).toBeNull();
    expect(await pingRes.json()).toEqual({ pong: true });
  });

  it("builds URLs with href() using param, query, hash, and baseUrl", () => {
    expect(
      href("/users/:id/edit", {
        param: { id: "a/b" },
        query: { tab: "bio", empty: undefined },
        hash: "top",
      }),
    ).toBe("/users/a%2Fb/edit?tab=bio#top");
    expect(
      href("/posts", {
        baseUrl: "https://trelon.dev/",
        query: { status: "published" },
      }),
    ).toBe("https://trelon.dev/posts?status=published");
  });
});
