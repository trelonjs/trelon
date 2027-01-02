import { t } from "@trelon/router";
import { redirect } from "@trelon/router/reply";
import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  always,
  defer,
  flash,
  href,
  inertia,
  merge,
  once,
  optional,
  render,
  scroll,
  share,
  type AssertInertiaMounted,
} from "../src/index.js";
import { definePage, type InferPageProps } from "../src/react.js";

const inertiaMw = inertia();
const rootShareA = share(() => ({ auth: { user: "Kazi" as string | null } }));
const rootShareB = share(() => ({ locale: "en", pageSize: "auto", settings: { theme: "dark" } }));
const adminShare = share(() => ({ section: "admin", pageSize: 20 }));

const postIndex = t
  .get("/posts")
  .query(z.object({ status: z.enum(["draft", "published"]).optional() }))
  .handler(({ req }) =>
    render("Post/Index", {
      filter: req.query.status ?? "all",
      tags: ["news", "ts"],
      stats: defer(() => ({ views: 10 })),
      secret: optional(() => "hidden"),
      countries: once(() => ["US", "IN"]),
      badge: always("PRO"),
      items: merge([1, 2, 3]),
      feed: scroll([{ id: 1 }]),
    }),
  );

const adminPanel = t.get("/admin/panel").handler(({ req }) =>
  render(req.headers.has("x-compact") ? "Admin/Compact" : "Admin/Panel", {
    total: Promise.resolve(5),
    settings: { density: "compact" },
  }),
);

const userNew = t
  .get("/users/new")
  .handler(() => render("Users/Form", { mode: "create" as const, defaults: { name: "" } }));

const userEdit = t
  .get("/users/:id/edit")
  .params(z.object({ id: z.coerce.number() }))
  .handler(({ req }) =>
    render("Users/Form", {
      mode: "edit" as const,
      user: { id: req.params.id, name: "Kazi" },
    }),
  );

const userCreate = t.post("/users").handler(() => flash(redirect("/users"), { toast: "Created!" }));
const userDelete = t
  .delete("/users/:id")
  .handler(() => flash(redirect("/users"), { toast: "Deleted!", deletedId: 1 }));

type MwServices<T> = T extends { readonly _services?: infer S } ? S : never;
type MwState<T> = T extends { readonly _state?: infer S } ? S : never;

type TestManifest = {
  readonly layouts: {
    readonly "/*": {
      readonly _services?: MwServices<typeof inertiaMw>;
      readonly _state?: MwState<typeof rootShareA> & MwState<typeof rootShareB>;
    };
    readonly "/admin/*": {
      readonly _state?: MwState<typeof adminShare>;
    };
  };
  readonly routes: {
    readonly "/posts": { readonly GET: typeof postIndex };
    readonly "/admin/panel": { readonly GET: typeof adminPanel };
    readonly "/users/new": { readonly GET: typeof userNew };
    readonly "/users/:id/edit": { readonly GET: typeof userEdit };
    readonly "/users": { readonly POST: typeof userCreate };
    readonly "/users/:id": { readonly DELETE: typeof userDelete };
  };
  readonly routeLayouts: {
    readonly "/posts": { readonly GET: readonly ["/*"] };
    readonly "/admin/panel": { readonly GET: readonly ["/*", "/admin/*"] };
    readonly "/users/new": { readonly GET: readonly ["/*"] };
    readonly "/users/:id/edit": { readonly GET: readonly ["/*", "/admin/*"] };
    readonly "/users": { readonly POST: readonly ["/*"] };
    readonly "/users/:id": { readonly DELETE: readonly ["/*"] };
  };
};

declare module "../src/index.js" {
  interface InertiaRegister {
    Manifest: TestManifest;
    Pages:
      | "Post/Index"
      | "Admin/Panel"
      | "Admin/Compact"
      | "Users/Form"
      | "Home"
      | "Big"
      | "Orphan";
  }
}

describe("@trelon/inertia type inference", () => {
  it("requires registered names for render() and definePage()", () => {
    const invalidCalls = (name: string) => {
      // @ts-expect-error misspelled page name
      render("Post/Indxe");
      // @ts-expect-error an arbitrary string is not a registered page name
      render(name);
      // @ts-expect-error misspelled page name
      definePage("Post/Indxe", () => null);
      // @ts-expect-error an arbitrary string is not a registered page name
      definePage(name, () => null);
    };
    void invalidCalls;
  });

  it("unwraps prop helpers, cascades share() props, and infers $flash across all routes", () => {
    const PostPage = definePage("Post/Index", (props) => {
      expectTypeOf(props.filter).toEqualTypeOf<string>();
      expectTypeOf(props.tags).toEqualTypeOf<string[]>();
      expectTypeOf(props.stats).toEqualTypeOf<{ views: number } | undefined>();
      expectTypeOf(props.secret).toEqualTypeOf<string | undefined>();
      expectTypeOf(props.countries).toEqualTypeOf<string[] | undefined>();
      expectTypeOf(props.badge).toEqualTypeOf<string>();
      expectTypeOf(props.items).toEqualTypeOf<number[]>();
      expectTypeOf(props.feed).toEqualTypeOf<{ id: number }[]>();
      expectTypeOf(props.auth).toEqualTypeOf<{ user: string | null }>();
      expectTypeOf(props.locale).toEqualTypeOf<string>();
      expectTypeOf(props.$flash.toast).toEqualTypeOf<string | undefined>();
      expectTypeOf(props.$flash.deletedId).toEqualTypeOf<number | undefined>();
      // @ts-expect-error unknown flash key
      void props.$flash.missing;
      // @ts-expect-error /posts is NOT under /admin/* so section must not exist
      void props.section;
      return null;
    });

    expectTypeOf(PostPage.layout).toBeUnknown();
  });

  it("cascades nested layout share() props as required on child routes", () => {
    definePage("Admin/Panel", (props) => {
      expectTypeOf(props.total).toEqualTypeOf<number>();
      expectTypeOf(props.pageSize).toEqualTypeOf<number>();
      expectTypeOf(props.settings).toEqualTypeOf<{ density: string }>();
      expectTypeOf(props.auth).toEqualTypeOf<{ user: string | null }>();
      expectTypeOf(props.locale).toEqualTypeOf<string>();
      expectTypeOf(props.section).toEqualTypeOf<string>();
      return null;
    });
  });

  it("narrows multi-route $page discriminated unions and branch-scoped shared props", () => {
    definePage("Users/Form", (props) => {
      if (props.$page === "/users/:id/edit") {
        expectTypeOf(props.mode).toEqualTypeOf<"edit">();
        expectTypeOf(props.user.id).toEqualTypeOf<number>();
        expectTypeOf(props.section).toEqualTypeOf<string>();
        return null;
      }
      expectTypeOf(props.mode).toEqualTypeOf<"create">();
      expectTypeOf(props.defaults.name).toEqualTypeOf<string>();
      expectTypeOf(props.auth).toEqualTypeOf<{ user: string | null }>();
      // @ts-expect-error /users/new is NOT under /admin/*
      void props.section;
      return null;
    });

    type SingleProps = InferPageProps<"Post/Index">;
    expectTypeOf<SingleProps["$page"]>().toEqualTypeOf<"/posts" | undefined>();
  });

  it("catches routes calling render() or flash() outside an inertia() layout via AssertInertiaMounted", () => {
    expectTypeOf<AssertInertiaMounted<TestManifest>>().toEqualTypeOf<true>();

    const mixed = t
      .get("/mixed")
      .handler(({ req }) => (req.headers.has("x-inertia") ? render("Post/Index") : redirect("/")));
    type BadManifest = {
      readonly layouts: {};
      readonly routes: {
        readonly "/mixed": { readonly GET: typeof mixed };
        readonly "/bad-render": { readonly GET: typeof adminPanel };
        readonly "/bad-flash": { readonly POST: typeof userCreate };
      };
      readonly routeLayouts: {
        readonly "/mixed": { readonly GET: readonly [] };
        readonly "/bad-render": { readonly GET: readonly [] };
        readonly "/bad-flash": { readonly POST: readonly [] };
      };
    };

    expectTypeOf<AssertInertiaMounted<BadManifest>["routes"]>().toEqualTypeOf<
      "GET /bad-render" | "POST /bad-flash" | "GET /mixed"
    >();
  });

  it("auto-binds href() to GET routes with typed param and query inputs", () => {
    const u1 = href("/posts");
    const u2 = href("/posts", { query: { status: "published" }, hash: "top" });
    const u3 = href("/users/:id/edit", { param: { id: 42 } });
    const _invalidChecks = () => {
      // @ts-expect-error POST-only route cannot be passed to GET href()
      href("/users");
      // @ts-expect-error missing required param
      href("/users/:id/edit");
    };
    void _invalidChecks;

    expectTypeOf(u1).toEqualTypeOf<string>();
    expectTypeOf(u2).toEqualTypeOf<string>();
    expectTypeOf(u3).toEqualTypeOf<string>();
  });
});
