import { describe, expect, it } from "vitest";

import {
  expandRouteMethods,
  extractRouteParamSlots,
  parseRouteSegments,
  trailingOptionalCount,
} from "../src/route-spec.js";
import {
  collectRouteChain,
  DEFAULT_HTTP_METHODS,
  HTTP_METHODS,
  joinRoutePath,
  normalizeBasePath,
} from "../src/route.js";

describe("normalizeBasePath", () => {
  it("returns empty for missing or root base paths", () => {
    expect(normalizeBasePath()).toBe("");
    expect(normalizeBasePath("")).toBe("");
    expect(normalizeBasePath("/")).toBe("");
  });

  it("adds a leading slash and strips a trailing slash", () => {
    expect(normalizeBasePath("api")).toBe("/api");
    expect(normalizeBasePath("/api/")).toBe("/api");
    expect(normalizeBasePath(" /api/v1/ ")).toBe("/api/v1");
  });
});

describe("joinRoutePath", () => {
  it("joins base and route paths", () => {
    expect(joinRoutePath("", "/users")).toBe("/users");
    expect(joinRoutePath("/api", "/users")).toBe("/api/users");
    expect(joinRoutePath("/api/", "users")).toBe("/api/users");
    expect(joinRoutePath("/api", "/")).toBe("/api");
  });
});

describe("HTTP_METHODS", () => {
  it("lists every routable method, including OPTIONS and QUERY", () => {
    expect(HTTP_METHODS).toEqual(["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "QUERY"]);
  });
});

describe("DEFAULT_HTTP_METHODS", () => {
  it("lists the default methods used for ANY routes without an explicit list", () => {
    expect(DEFAULT_HTTP_METHODS).toEqual(["GET", "POST", "PUT", "DELETE", "PATCH"]);
  });
});

describe("collectRouteChain", () => {
  it("orders outer layout middlewares and layouts before inner layers, then route middlewares and route", () => {
    const outerLayoutMiddleware = { id: "outer-layout-middleware" };
    const outerLayout = { id: "outer-layout", middlewares: [outerLayoutMiddleware] };
    const innerLayoutMiddleware = { id: "inner-layout-middleware" };
    const innerLayout = { id: "inner-layout", middlewares: [innerLayoutMiddleware] };
    const routeMiddleware = { id: "route-middleware" };
    const route = { id: "route", middlewares: [routeMiddleware] };

    const chain = collectRouteChain({ "/outer/*": outerLayout, "/inner/*": innerLayout }, route, [
      "/outer/*",
      "/inner/*",
    ]);

    expect(chain).toEqual([
      outerLayoutMiddleware,
      outerLayout,
      innerLayoutMiddleware,
      innerLayout,
      routeMiddleware,
      route,
    ]);
  });

  it("skips unknown layout ids and layout lookups when no layouts are provided", () => {
    const layout = { id: "layout" };
    const route = { id: "route" };

    const chain = collectRouteChain({ "/layout/*": layout }, route, ["/missing/*", "/layout/*"]);
    expect(chain).toEqual([layout, route]);

    expect(collectRouteChain(undefined, route, ["/layout/*"])).toEqual([route]);
  });
});

describe("parseRouteSegments", () => {
  it("classifies literals, required and optional params, and wildcards", () => {
    expect(parseRouteSegments("/posts/:year?/:month?/files/:name/*")).toEqual([
      { kind: "literal", value: "posts" },
      { kind: "param", name: "year", optional: true },
      { kind: "param", name: "month", optional: true },
      { kind: "literal", value: "files" },
      { kind: "param", name: "name", optional: false },
      { kind: "wildcard" },
    ]);
  });
});

describe("trailingOptionalCount", () => {
  it("counts only consecutive optional params at the end", () => {
    const segments = (path: string) => parseRouteSegments(path);

    expect(trailingOptionalCount(segments("/posts/:year?/:month?"))).toBe(2);
    expect(trailingOptionalCount(segments("/posts/:year?/edit/:id?"))).toBe(1);
    expect(trailingOptionalCount(segments("/posts/:year?/edit"))).toBe(0);
    expect(trailingOptionalCount(segments("/files/*"))).toBe(0);
  });
});

describe("extractRouteParamSlots", () => {
  it("extracts path slots in segment order with wildcard aliases", () => {
    expect(extractRouteParamSlots(parseRouteSegments("/posts/:year?/:month?/files/*"))).toEqual([
      { name: "year", sourceName: "year", optional: true, wildcard: false },
      { name: "month", sourceName: "month", optional: true, wildcard: false },
      { name: "wildcard", sourceName: "*", optional: false, wildcard: true },
    ]);
  });
});

describe("expandRouteMethods", () => {
  it("expands ANY from explicit methods or defaults, and ALL from the adapter policy", () => {
    expect(expandRouteMethods("ANY", undefined, ["POST"])).toEqual([
      "GET",
      "POST",
      "PUT",
      "DELETE",
      "PATCH",
    ]);
    expect(expandRouteMethods("any", ["get", "post"], ["POST"])).toEqual(["GET", "POST"]);
    expect(expandRouteMethods("ALL", undefined, ["POST"])).toEqual(["POST"]);
    expect(expandRouteMethods("all", undefined, ["GET", "POST"])).toEqual(["GET", "POST"]);
    expect(expandRouteMethods("get", undefined, ["POST"])).toEqual(["GET"]);
  });
});
