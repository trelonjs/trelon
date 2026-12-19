/**
 * Hand-written stand-in for `src/.trelon/routes.gen.ts`.
 *
 * Mirrors the generator's output shape, including the `declare module`
 * augmentation. That augmentation is what makes the router's builders carry
 * types — without it every `t.<verb>()` is untyped and client inference
 * degrades to `any`, which would make type assertions below vacuous.
 */
import routeUserList from "./routes/users.get.js";
import routeUserCreate from "./routes/users.post.js";
import routeUserById from "./routes/users/$id.get.js";
import routeText from "./routes/text.get.js";

const layoutParents = {} as const;

const routeLayouts = {
  "/users": { GET: [], POST: [] },
  "/users/:id": { GET: [] },
  "/text": { GET: [] },
} as const;

export const routeManifest = {
  layouts: {},
  routes: {
    "/users": { GET: routeUserList, POST: routeUserCreate },
    "/users/:id": { GET: routeUserById },
    "/text": { GET: routeText },
  },
  routeLayouts,
} as const;

export type RouteManifest = typeof routeManifest;
export type AppManifest = RouteManifest;

declare module "@trelon/router" {
  interface RouterRegister {
    LayoutTree: {};
    LayoutHierarchy: typeof layoutParents;
    RouteByPathMethod: typeof routeLayouts;
    RoutePath: keyof typeof routeLayouts;
  }
}
