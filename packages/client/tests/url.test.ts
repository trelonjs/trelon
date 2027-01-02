import { describe, expect, it } from "vitest";

import {
  applyPathParams,
  buildQueryEntries,
  buildSearchParams,
  buildUrl,
  isDynamicSegment,
  resolveHeaders,
  segmentParamName,
  splitPath,
} from "../src/url.js";

describe("url utils", () => {
  it("splits paths into non-empty segments without transforming characters", () => {
    expect(splitPath("/")).toEqual([]);
    expect(splitPath("/users/:id")).toEqual(["users", ":id"]);
    expect(splitPath("/annual_report")).toEqual(["annual_report"]);
    expect(splitPath("/annual-report")).toEqual(["annual-report"]);
    expect(splitPath("/.well-known/jwks")).toEqual([".well-known", "jwks"]);
    expect(splitPath("/_health")).toEqual(["_health"]);
  });

  it("classifies dynamic segments strictly as :param or *", () => {
    for (const segment of ["*", ":id", ":slug"]) {
      expect(isDynamicSegment(segment)).toBe(true);
    }
    for (const segment of [
      "users",
      "_health",
      "_id",
      "_splat",
      ".well-known",
      "annual_report",
      "",
    ]) {
      expect(isDynamicSegment(segment)).toBe(false);
    }
  });

  it("maps dynamic segment names", () => {
    expect(segmentParamName(":id")).toBe("id");
    expect(segmentParamName("*")).toBe("_splat");
  });

  it("substitutes path parameters with URL encoding while preserving literal segments", () => {
    expect(applyPathParams("/users/:id", { id: "123" })).toEqual(["users", "123"]);
    expect(applyPathParams("/users/:id", { id: "a/b" })).toEqual(["users", "a%2Fb"]);
    expect(applyPathParams("/files/*", { _splat: "images/cat.png" })).toEqual([
      "files",
      "images%2Fcat.png",
    ]);
    expect(applyPathParams("/.well-known/jwks", undefined)).toEqual([".well-known", "jwks"]);
    expect(applyPathParams("/annual_report", undefined)).toEqual(["annual_report"]);
    expect(applyPathParams("/annual-report", undefined)).toEqual(["annual-report"]);
    expect(applyPathParams("/_health", undefined)).toEqual(["_health"]);
  });

  it("throws descriptive error when required path params are missing", () => {
    expect(() => applyPathParams("/users/:id", {})).toThrow('Missing path param "id"');
    expect(() => applyPathParams("/files/*", {})).toThrow('Missing path param "_splat"');
    expect(() => applyPathParams("/files/*", { "*": "file.txt" })).toThrow(
      'Missing path param "_splat"',
    );
  });

  it("builds full URLs from baseUrl, path, params, and query", () => {
    expect(buildUrl("http://localhost:3000/api", "/")).toBe("http://localhost:3000/api");
    expect(buildUrl("http://localhost:3000/api/", "/")).toBe("http://localhost:3000/api");
    expect(
      buildUrl("http://localhost:3000/api/", "/users/:id", { id: "42" }, { detail: true }),
    ).toBe("http://localhost:3000/api/users/42?detail=true");
    expect(buildUrl("http://localhost:3000", "/annual_report")).toBe(
      "http://localhost:3000/annual_report",
    );
    expect(buildUrl("http://localhost:3000", "/annual-report")).toBe(
      "http://localhost:3000/annual-report",
    );
    expect(buildUrl("http://localhost:3000", "/.well-known/jwks")).toBe(
      "http://localhost:3000/.well-known/jwks",
    );
    expect(buildUrl("", "/posts/:category?")).toBe("/posts");
    expect(buildUrl("", "/posts/:category?", { category: "a/b" })).toBe("/posts/a%2Fb");
    const archive = "/posts/:year?/:month?";
    expect(buildUrl("", archive, { year: 2026 })).toBe("/posts/2026");
    expect(buildUrl("", archive, { year: 2026, month: 12 })).toBe("/posts/2026/12");
    expect(() => buildUrl("", archive, { month: 12 })).toThrow(
      'Cannot supply "month" without "year"',
    );
    expect(buildUrl("", "/users")).toBe("/users");
    expect(buildUrl("", "/")).toBe("/");
  });

  it("builds query strings properly", () => {
    expect(buildSearchParams(undefined)).toBe("");
    expect(buildSearchParams({})).toBe("");
    expect(buildSearchParams({ search: "hello world" })).toBe("?search=hello+world");
    expect(buildSearchParams({ page: 2, active: true })).toBe("?page=2&active=true");
    expect(buildSearchParams({ tags: ["a", "b"] })).toBe("?tags=a&tags=b");
    expect(buildSearchParams({ empty: null, undef: undefined, keep: 1 })).toBe("?keep=1");
  });

  it("exposes the query entries a URL will actually carry", () => {
    expect(buildQueryEntries(undefined)).toEqual([]);
    expect(buildQueryEntries({})).toEqual([]);
    expect(buildQueryEntries({ keep: 1, drop: null, gone: undefined })).toEqual([["keep", "1"]]);
    expect(buildQueryEntries({ page: 0, flag: false, q: "" })).toEqual([
      ["page", "0"],
      ["flag", "false"],
      ["q", ""],
    ]);
    expect(buildQueryEntries({ tags: ["a", null, "b"] })).toEqual([["tags", ["a", "b"]]]);
    expect(buildQueryEntries({ tags: [] })).toEqual([]);

    const when = new Date("2024-01-01T00:00:00.000Z");
    expect(buildQueryEntries({ since: when })).toEqual([["since", when.toISOString()]]);
  });

  it("resolves static and async headers", async () => {
    const syncResult = resolveHeaders({ "X-Static": "1" }, { "X-Another": "2" });
    expect(syncResult).toEqual({ "X-Static": "1", "X-Another": "2" });

    const asyncResult = await resolveHeaders(
      { "X-Static": "1" },
      async () => ({ Authorization: "Bearer token-123" }),
      undefined,
      { "X-Per-Request": "true" },
    );
    expect(asyncResult).toEqual({
      "X-Static": "1",
      Authorization: "Bearer token-123",
      "X-Per-Request": "true",
    });

    const rejected = resolveHeaders(
      async () => ({ "X-Async": "1" }),
      () => {
        throw new Error("sync header failure");
      },
    );
    expect(rejected).toBeInstanceOf(Promise);
    await expect(rejected).rejects.toThrow("sync header failure");
  });
});
